use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tokio::{io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt}, sync::{mpsc, oneshot, Mutex}, task::JoinHandle};
const LIMIT: usize = 64 * 1024;
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Activity {
    details: String, state: String, large_image: String, large_text: String,
    small_image: String, small_text: String, elapsed: bool, buttons: Vec<Button>,
    #[serde(default)] name: String,
    #[serde(default)] activity_type: u8,
    #[serde(default)] start_timestamp: u64,
    #[serde(default)] end_timestamp: u64,
    #[serde(default)] party_id: String,
    #[serde(default)] party_current: u32,
    #[serde(default)] party_max: u32,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Button { label: String, url: String }
fn activity_value(activity: Activity) -> Result<Value, String> {
    for field in [&activity.details, &activity.state, &activity.large_image, &activity.large_text, &activity.small_image, &activity.small_text] {
        if field.chars().count() > 128 || field.chars().any(char::is_control) { return Err("Etkinlik alanları en fazla 128 karakter olmalı.".into()); }
    }
    if activity.buttons.len() > 2 { return Err("En fazla iki düğme eklenebilir.".into()); }
    for button in &activity.buttons {
        let url = reqwest::Url::parse(&button.url).map_err(|_| "Düğme adresi geçersiz.")?;
        if button.label.trim().is_empty() || button.label.chars().count() > 32 || button.label.chars().any(char::is_control)
            || url.scheme() != "https" || url.host_str().is_none() || !url.username().is_empty() || url.password().is_some() || button.url.len() > 512 {
            return Err("Düğmelerde 1–32 karakter başlık ve HTTPS adresi kullan.".into());
        }
    }
    if ![0,2,3,5].contains(&activity.activity_type)||activity.name.chars().count()>128||activity.name.chars().any(char::is_control)||activity.party_id.len()>128||activity.party_current>activity.party_max||activity.party_max>1000||activity.start_timestamp>4102444800||activity.end_timestamp>4102444800||activity.end_timestamp>0&&activity.start_timestamp>0&&activity.end_timestamp<=activity.start_timestamp { return Err("Etkinlik türü, süre veya grup alanları geçersiz.".into()); }
    let mut value = json!({"type":activity.activity_type,"instance":false});
    if !activity.name.trim().is_empty(){value["name"]=json!(activity.name);}
    if activity.party_max>0 {value["party"]=json!({"id":activity.party_id,"size":[activity.party_current,activity.party_max]});}
    if !activity.details.trim().is_empty() { value["details"] = json!(activity.details); }
    if !activity.state.trim().is_empty() { value["state"] = json!(activity.state); }
    let mut assets = serde_json::Map::new();
    for (image, text, key) in [(activity.large_image, activity.large_text, "large"), (activity.small_image, activity.small_text, "small")] {
        if !image.trim().is_empty() {
            assets.insert(format!("{key}_image"), json!(image));
            if !text.trim().is_empty() { assets.insert(format!("{key}_text"), json!(text)); }
        }
    }
    if !assets.is_empty() { value["assets"] = Value::Object(assets); }
    if !activity.buttons.is_empty() { value["buttons"] = json!(activity.buttons); }
    if activity.elapsed {
        value["timestamps"] = json!({"start":std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|_| "Sistem saati geçersiz.")?.as_secs()});
    }
    if activity.start_timestamp>0{value["timestamps"]["start"]=json!(activity.start_timestamp);}
    if activity.end_timestamp>0{value["timestamps"]["end"]=json!(activity.end_timestamp);}
    Ok(value)
}
async fn read_frame<R: AsyncRead + Unpin>(reader: &mut R) -> Result<(u32, Vec<u8>), String> {
    let op = reader.read_u32_le().await.map_err(|_| "Discord bağlantısı kapandı.")?;
    let len = reader.read_u32_le().await.map_err(|_| "Discord çerçevesi okunamadı.")? as usize;
    if len > LIMIT { return Err("Discord yanıtı boyut sınırını aşıyor.".into()); }
    let mut body = vec![0;len];
    reader.read_exact(&mut body).await.map_err(|_| "Discord yanıtı yarım kaldı.")?;
    Ok((op,body))
}
async fn write_frame<W: AsyncWrite + Unpin>(writer: &mut W, op:u32, body:&[u8]) -> Result<(),String> {
    if body.len() > LIMIT { return Err("RPC isteği çok büyük.".into()); }
    tokio::time::timeout(Duration::from_secs(5), async {
        writer.write_u32_le(op).await?;
        writer.write_u32_le(body.len() as u32).await?;
        writer.write_all(body).await?;
        writer.flush().await
    }).await.map_err(|_| "Discord yazma zaman aşımı.")?.map_err(|_| "Discord bağlantısına yazılamadı.".into())
}
struct Command { activity:Value, reply:oneshot::Sender<Result<(),String>> }
struct AbortOnDrop(tokio::task::AbortHandle);
impl Drop for AbortOnDrop { fn drop(&mut self) { self.0.abort(); } }
async fn serve<S: AsyncRead + AsyncWrite + Unpin + Send + 'static>(stream:S, mut commands:mpsc::Receiver<Command>) {
    let (mut reader,mut writer)=tokio::io::split(stream);
    let (tx,mut frames)=mpsc::channel(16);
    let reader_task=tokio::spawn(async move {
        loop { let frame=read_frame(&mut reader).await; let failed=frame.is_err(); if tx.send(frame).await.is_err() || failed { break; } }
    });
    let _guard=AbortOnDrop(reader_task.abort_handle());
    let mut nonce=0u64;
    loop {
        tokio::select! {
            frame=frames.recv()=>{
                match frame {
                    Some(Ok((3,body)))=>if write_frame(&mut writer,4,&body).await.is_err(){break;},
                    Some(Ok((2,_)))|Some(Err(_))|None=>break,
                    _=>{}
                }
            }
            command=commands.recv()=>{
                let Some(command)=command else {break};
                nonce+=1;
                let key=nonce.to_string();
                let payload=json!({"cmd":"SET_ACTIVITY","args":{"pid":std::process::id(),"activity":command.activity},"nonce":key});
                let result=async {
                    write_frame(&mut writer,1,&serde_json::to_vec(&payload).unwrap()).await?;
                    tokio::time::timeout(Duration::from_secs(6),async {
                        loop {
                            match frames.recv().await {
                                Some(Ok((3,body)))=>write_frame(&mut writer,4,&body).await?,
                                Some(Ok((1,body)))=>{
                                    let value:Value=serde_json::from_slice(&body).map_err(|_| "Discord yanıtı geçersiz.")?;
                                    if value["nonce"]==key {
                                        if value["evt"]=="ERROR" { return Err("Discord etkinliği reddetti. Uygulama kimliğini ve görsel anahtarlarını kontrol et.".into()); }
                                        if value["cmd"]!="SET_ACTIVITY" { return Err("Discord beklenmeyen yanıt verdi.".into()); }
                                        return Ok(());
                                    }
                                }
                                Some(Ok((2,_)))|Some(Err(_))|None=>return Err("Discord bağlantısı kapandı.".into()),
                                _=>{}
                            }
                        }
                    }).await.map_err(|_| "Discord etkinliği onaylamadı; bağlantı kapatıldı.")?
                }.await;
                let failed=result.is_err();
                let _=command.reply.send(result);
                if failed {break;}
            }
        }
    }
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PublishedGame {
    application_id: String,
    name: String,
    started_at: u64,
}
struct Session { id:String, tx:mpsc::Sender<Command>, task:JoinHandle<()>, updated:Option<Instant>, game:Option<PublishedGame> }
impl Drop for Session {fn drop(&mut self){self.task.abort();}}
#[derive(Default)]
pub struct Presence(Mutex<Option<Session>>);
#[derive(Serialize)]
pub struct Status { connected:bool, application_id:Option<String>, game:Option<PublishedGame> }
#[tauri::command]
pub async fn presence_status(state:tauri::State<'_,Presence>)->Result<Status,String> {
    let mut lock=state.0.lock().await;
    if lock.as_ref().is_some_and(|s|s.task.is_finished()) {*lock=None;}
    Ok(Status {
        connected: lock.is_some(),
        application_id: lock.as_ref().map(|s| s.id.clone()),
        game: lock.as_ref().and_then(|s| s.game.clone()),
    })
}
#[cfg(windows)]
async fn connect(id:&str)->Result<Session,String>{
    let mut pipe=None;
    for n in 0..10 {
        if let Ok(candidate)=tokio::net::windows::named_pipe::ClientOptions::new().open(format!(r"\\?\pipe\discord-ipc-{n}")) {pipe=Some(candidate);break;}
    }
    let mut pipe=pipe.ok_or("Discord masaüstü uygulamasına ulaşılamadı. Discord'u açıp tekrar dene.")?;
    handshake(&mut pipe,id).await?;
    let (tx,rx)=mpsc::channel(2);
    Ok(Session{id:id.into(),tx,task:tokio::spawn(serve(pipe,rx)),updated:None,game:None})
}
async fn handshake<S:AsyncRead+AsyncWrite+Unpin>(pipe:&mut S,id:&str)->Result<(),String>{
    let payload=json!({"v":1,"client_id":id});
    write_frame(pipe,0,&serde_json::to_vec(&payload).unwrap()).await?;
    tokio::time::timeout(Duration::from_secs(6),async {
        loop {
            let (op,body)=read_frame(pipe).await?;
            if op==3 {write_frame(pipe,4,&body).await?;continue;}
            let ready:Value=serde_json::from_slice(&body).map_err(|_| "Discord el sıkışması geçersiz.")?;
            if op!=1 || ready["evt"]!="READY" {return Err("Discord uygulama kimliğini kabul etmedi.".to_string());}
            return Ok(());
        }
    }).await.map_err(|_| "Discord bağlantısı zaman aşımına uğradı.")?
}
#[cfg(not(windows))]
async fn connect(_: &str)->Result<Session,String>{Err("Bu sürüm Windows Discord IPC bağlantısını destekliyor.".into())}
#[tauri::command]
pub async fn presence_publish(application_id:String, activity:Activity, as_game:Option<bool>, state:tauri::State<'_,Presence>)->Result<(),String>{
    if application_id.len()<2 || application_id.len()>20 || application_id.starts_with('0') || !application_id.bytes().all(|c|c.is_ascii_digit()) {return Err("Geçerli Discord Application ID gir.".into());}
    let game = if as_game.unwrap_or(false) {
        if activity.activity_type != 0 || activity.start_timestamp == 0 || activity.name.trim().is_empty() {
            return Err("Oyun etkinliği için oyun adı ve başlangıç zamanı gerekli.".into());
        }
        Some(PublishedGame { application_id: application_id.clone(), name: activity.name.clone(), started_at: activity.start_timestamp })
    } else { None };
    let value=activity_value(activity)?;
    let mut lock=state.0.lock().await;
    if lock.as_ref().is_some_and(|s|s.task.is_finished() || s.id!=application_id) {*lock=None;}
    if lock.is_none() {*lock=Some(connect(&application_id).await?);}
    let session=lock.as_mut().unwrap();
    if session.updated.is_some_and(|last|last.elapsed()<Duration::from_secs(5)){return Err("Güncellemeler arasında en az 5 saniye bekle.".into());}
    let (reply,answer)=oneshot::channel();
    let result=async {
        session.tx.send(Command{activity:value,reply}).await.map_err(|_|"Discord bağlantısı kapandı.".to_string())?;
        answer.await.map_err(|_|"Discord bağlantısı kapandı.".to_string())?
    }.await;
    if result.is_err() {
        *lock = None;
    } else {
        session.updated = Some(Instant::now());
        session.game = game;
    }
    result
}
#[tauri::command]
pub async fn presence_clear(state:tauri::State<'_,Presence>)->Result<(),String>{
    let mut lock=state.0.lock().await;
    let Some(session)=lock.take() else{return Ok(());};
    if session.task.is_finished(){return Ok(());}
    let (reply,answer)=oneshot::channel();
    session.tx.send(Command{activity:Value::Null,reply}).await.map_err(|_|"Discord bağlantısı kapandı.".to_string())?;
    answer.await.map_err(|_|"Discord bağlantısı kapandı.".to_string())?
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn handshake_requires_ready_and_sends_only_app_id(){
        tauri::async_runtime::block_on(async {
            let (mut client,mut server)=tokio::io::duplex(4096);
            let task=tokio::spawn(async move {handshake(&mut client,"123").await});
            let (op,body)=read_frame(&mut server).await.unwrap();
            assert_eq!(op,0);
            assert_eq!(serde_json::from_slice::<Value>(&body).unwrap(),json!({"v":1,"client_id":"123"}));
            write_frame(&mut server,3,b"hello").await.unwrap();
            assert_eq!(read_frame(&mut server).await.unwrap(),(4,b"hello".to_vec()));
            write_frame(&mut server,1,br#"{"evt":"READY"}"#).await.unwrap();
            assert!(task.await.unwrap().is_ok());
        });
    }
    #[test]
    fn rpc_acknowledges_nonce_and_answers_ping(){
        tauri::async_runtime::block_on(async {
            let (client,mut server)=tokio::io::duplex(4096);
            let (tx,rx)=mpsc::channel(2);
            let task=tokio::spawn(serve(client,rx));
            let (reply,answer)=oneshot::channel();
            tx.send(Command{activity:json!({"details":"test"}),reply}).await.unwrap();
            let (_,request)=read_frame(&mut server).await.unwrap();
            let request:Value=serde_json::from_slice(&request).unwrap();
            assert_eq!(request["args"]["activity"]["details"],"test");
            write_frame(&mut server,3,b"ping").await.unwrap();
            assert_eq!(read_frame(&mut server).await.unwrap(),(4,b"ping".to_vec()));
            write_frame(&mut server,1,&serde_json::to_vec(&json!({"cmd":"SET_ACTIVITY","nonce":request["nonce"]})).unwrap()).await.unwrap();
            assert!(answer.await.unwrap().is_ok());
            drop(tx);task.await.unwrap();
        });
    }
    #[test]
    fn malformed_frames_are_bounded(){
        tauri::async_runtime::block_on(async {
            let (mut a,mut b)=tokio::io::duplex(32);
            a.write_u32_le(1).await.unwrap();a.write_u32_le((LIMIT+1) as u32).await.unwrap();
            assert!(read_frame(&mut b).await.is_err());
        });
    }
    #[test]
    fn invalid_buttons_are_rejected(){
        let raw=json!({"details":"","state":"","large_image":"","large_text":"","small_image":"","small_text":"","elapsed":false,"buttons":[{"label":"test","url":"javascript:alert(1)"}]});
        assert!(activity_value(serde_json::from_value(raw).unwrap()).is_err());
    }
    #[test]
    fn game_clock_uses_the_supplied_start_without_resetting_it() {
        let game = json!({
            "name":"Counter-Strike 2", "activity_type":0, "details":"Counter-Strike 2",
            "state":"", "large_image":"", "large_text":"", "small_image":"", "small_text":"",
            "elapsed":false, "buttons":[], "start_timestamp":1770000000
        });
        let value = activity_value(serde_json::from_value(game).unwrap()).unwrap();
        assert_eq!(value["type"], 0);
        assert_eq!(value["timestamps"], json!({"start":1770000000}));
    }
    #[test]
    fn clear_sends_null_and_rpc_errors_are_not_success(){
        tauri::async_runtime::block_on(async {
            let (client,mut server)=tokio::io::duplex(4096);
            let (tx,rx)=mpsc::channel(2);
            let task=tokio::spawn(serve(client,rx));
            let (reply,answer)=oneshot::channel();
            tx.send(Command{activity:Value::Null,reply}).await.unwrap();
            let (_,request)=read_frame(&mut server).await.unwrap();
            let request:Value=serde_json::from_slice(&request).unwrap();
            assert!(request["args"]["activity"].is_null());
            write_frame(&mut server,1,&serde_json::to_vec(&json!({"cmd":"SET_ACTIVITY","evt":"ERROR","nonce":request["nonce"]})).unwrap()).await.unwrap();
            assert!(answer.await.unwrap().is_err());
            task.await.unwrap();
            assert!(tx.is_closed());
        });
    }
}
