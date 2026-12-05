//! Durable, per-user Windows tasks. The worker exits before Tauri initializes.
use serde::{Deserialize,Serialize};
use serde_json::{Value,json};
use sha2::{Digest,Sha256};
use std::{collections::HashMap,fs,io::Write,path::{Path,PathBuf},time::{SystemTime,UNIX_EPOCH,Duration}};
const GRACE:u64=5*60*1000;
const LIMIT:usize=256*1024;
const PREFIX:&str="DiscordAsistan-Webhook-";
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Create {title:String,due:u64,address:String,payload:Value}
#[derive(Serialize,Deserialize)]
struct Job {id:String,title:String,due:u64,webhook:String,address:String,payload:Value,state:String,detail:String,message:Option<String>}
#[derive(Serialize)]
pub struct Summary {id:String,title:String,due:u64,webhook:String,state:String,detail:String,message:Option<String>}
impl Job {fn summary(&self)->Summary{Summary{id:self.id.clone(),title:self.title.clone(),due:self.due,webhook:self.webhook.clone(),state:self.state.clone(),detail:self.detail.clone(),message:self.message.clone()}}}
fn now()->u64{SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64}
fn valid_id(id:&str)->bool{id.len()==64&&id.bytes().all(|b|b.is_ascii_hexdigit())}
fn directory()->Result<PathBuf,String>{
    let root=std::env::var_os("LOCALAPPDATA").ok_or("Windows kullanıcı veri dizini bulunamadı.")?;
    let dir=PathBuf::from(root).join("com.discordasistan.studio").join("scheduled-webhooks-v1");
    fs::create_dir_all(&dir).map_err(|_|"Zamanlama deposu oluşturulamadı.")?;Ok(dir)
}
fn lock(dir:&Path,name:&str)->Result<fs::File,String>{
    let file=fs::OpenOptions::new().read(true).write(true).create(true).truncate(false).open(dir.join(format!("{name}.lock"))).map_err(|_|"Zamanlama kilidi açılamadı.")?;
    file.try_lock().map_err(|_|"Bu zamanlama şu anda çalışıyor veya başka pencerede değiştiriliyor.")?;Ok(file)
}
#[cfg(windows)]
fn crypt(bytes:&[u8],encrypt:bool)->Result<Vec<u8>,String>{
    use windows_sys::Win32::{Foundation::LocalFree,Security::Cryptography::{CryptProtectData,CryptUnprotectData,CRYPT_INTEGER_BLOB,CRYPTPROTECT_UI_FORBIDDEN}};
    if bytes.is_empty()||bytes.len()>LIMIT+16384{return Err("Zamanlama boyutu geçersiz.".into());}
    let input=CRYPT_INTEGER_BLOB{cbData:bytes.len() as u32,pbData:bytes.as_ptr() as *mut u8};let key=b"DiscordAsistanStudio.WebhookSchedule.v1";
    let entropy=CRYPT_INTEGER_BLOB{cbData:key.len() as u32,pbData:key.as_ptr() as *mut u8};let mut output=CRYPT_INTEGER_BLOB{cbData:0,pbData:std::ptr::null_mut()};
    unsafe{let result=if encrypt{CryptProtectData(&input,std::ptr::null(),&entropy,std::ptr::null(),std::ptr::null(),CRYPTPROTECT_UI_FORBIDDEN,&mut output)}else{CryptUnprotectData(&input,std::ptr::null_mut(),&entropy,std::ptr::null(),std::ptr::null(),CRYPTPROTECT_UI_FORBIDDEN,&mut output)};
        if result==0{return Err("Zamanlama bu Windows kullanıcısı için şifrelenemedi veya açılamadı.".into());}
        let result=std::slice::from_raw_parts(output.pbData,output.cbData as usize).to_vec();for i in 0..output.cbData as usize{std::ptr::write_volatile(output.pbData.add(i),0);}LocalFree(output.pbData as *mut _);Ok(result)}
}
#[cfg(not(windows))]
fn crypt(_:&[u8],_:bool)->Result<Vec<u8>,String>{Err("Zamanlama Windows sürümünde kullanılabilir.".into())}
fn read(dir:&Path,id:&str)->Result<Job,String>{
    if !valid_id(id){return Err("Zamanlama kimliği geçersiz.".into());}let path=dir.join(format!("{id}.dat"));
    if fs::metadata(&path).map_err(|_|"Zamanlama bulunamadı.")?.len()> (LIMIT+16384) as u64{return Err("Zamanlama boyutu geçersiz.".into());}
    let bytes=fs::read(path).map_err(|_|"Zamanlama okunamadı.")?;let mut plain=crypt(&bytes,false)?;let parsed=serde_json::from_slice::<Job>(&plain);plain.fill(0);
    let job=parsed.map_err(|_|"Zamanlama biçimi geçersiz.")?;if job.id!=id{return Err("Zamanlama kimliği eşleşmiyor.".into());}Ok(job)
}
fn write(dir:&Path,job:&Job)->Result<(),String>{
    if !valid_id(&job.id){return Err("Zamanlama kimliği geçersiz.".into());}let mut plain=serde_json::to_vec(job).map_err(|_|"Zamanlama hazırlanamadı.")?;
    if plain.len()>LIMIT{return Err("Zamanlama en fazla 256 KB olabilir.".into());}let protected=crypt(&plain,true);plain.fill(0);let bytes=protected?;
    let path=dir.join(format!("{}-{}.tmp",job.id,now()));let mut file=fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(|_|"Zamanlama dosyası oluşturulamadı.")?;
    let result=file.write_all(&bytes).and_then(|_|file.sync_all());drop(file);
    if result.is_err(){let _=fs::remove_file(path);return Err("Zamanlama kaydedilemedi.".into());}
    if let Err(error)=fs::rename(&path,dir.join(format!("{}.dat",job.id))){let _=fs::remove_file(path);return Err(format!("Zamanlama güncellenemedi (Windows hata kodu {}).",error.raw_os_error().unwrap_or(0)));}Ok(())
}
fn validate_payload(payload:&mut Value)->Result<(),String>{
    let map=payload.as_object_mut().ok_or("Duyuru bir JSON nesnesi olmalı.")?;
    if map.keys().any(|k|!["content","username","avatar_url","tts","embeds","allowed_mentions"].contains(&k.as_str())){return Err("Yalnızca klasik metin ve embed duyuruları zamanlanabilir.".into());}
    // Scheduled announcements never mention users, roles or @everyone.
    map.insert("allowed_mentions".into(),json!({"parse":[]}));
    if map.get("content").is_some_and(|v|v.as_str().is_none_or(|s|s.chars().count()>2000))||map.get("username").is_some_and(|v|v.as_str().is_none_or(|s|s.chars().count()>80))||map.get("tts").is_some_and(|v|!v.is_boolean()){return Err("Duyuru metni geçersiz.".into());}
    if map.get("avatar_url").is_some_and(|v|v.as_str().is_none_or(|s|!valid_link(s))){return Err("Avatar adresi geçersiz.".into());}
    let mut text=0;let mut visible=map.get("content").and_then(Value::as_str).is_some_and(|s|!s.trim().is_empty());
    if let Some(embeds)=map.get("embeds"){
        let list=embeds.as_array().filter(|v|v.len()<=10).ok_or("En fazla 10 embed kullanılabilir.")?;
        for embed in list{
            let e=embed.as_object().ok_or("Embed biçimi geçersiz.")?;
            if e.keys().any(|k|!["title","description","url","color","timestamp","author","footer","image","thumbnail","fields"].contains(&k.as_str())){return Err("Desteklenmeyen embed alanı.".into());}
            for (k,max) in [("title",256),("description",4096)]{if let Some(value)=e.get(k){let value=value.as_str().filter(|s|s.chars().count()<=max).ok_or("Embed metni çok uzun veya geçersiz.")?;text+=value.chars().count();visible|=!value.trim().is_empty();}}
            if e.get("color").is_some_and(|v|v.as_u64().is_none_or(|n|n>0xffffff)){return Err("Embed rengi geçersiz.".into());}
            if e.get("url").is_some_and(|v|v.as_str().is_none_or(|s|!valid_link(s))){return Err("Embed bağlantısı geçersiz.".into());}
            for (k,field,max) in [("author","name",256),("footer","text",2048)]{if let Some(v)=e.get(k){let obj=v.as_object().ok_or("Embed alt alanı geçersiz.")?;let s=obj.get(field).and_then(Value::as_str).filter(|s|!s.trim().is_empty()&&s.chars().count()<=max).ok_or("Embed alt metni geçersiz.")?;text+=s.chars().count();visible=true;for key in ["url","icon_url"]{if obj.get(key).is_some_and(|v|v.as_str().is_none_or(|s|!valid_link(s))){return Err("Embed alt bağlantısı geçersiz.".into());}}}}
            for k in ["image","thumbnail"]{if let Some(v)=e.get(k){if !v.get("url").and_then(Value::as_str).is_some_and(valid_link){return Err("Embed görseli geçersiz.".into());}visible=true;}}
            if let Some(fields)=e.get("fields"){for field in fields.as_array().filter(|v|v.len()<=25).ok_or("En fazla 25 embed alanı kullanılabilir.")?{for (k,max) in [("name",256),("value",1024)]{let s=field.get(k).and_then(Value::as_str).filter(|s|!s.trim().is_empty()&&s.chars().count()<=max).ok_or("Embed alanı geçersiz.")?;text+=s.chars().count();visible=true;}}}
        }
    }
    if !visible||text>6000||payload.to_string().len()>LIMIT-4096{return Err("Duyuru boş veya embed metni 6000 karakter sınırını aşıyor.".into());}Ok(())
}
fn valid_link(s:&str)->bool{reqwest::Url::parse(s).is_ok_and(|u|["http","https"].contains(&u.scheme())&&u.host_str().is_some()&&u.username().is_empty()&&u.password().is_none())}
fn target(address:&str,payload:&Value)->Result<String,String>{
    let request=crate::network::NativeRequest{url:address.into(),method:"POST".into(),headers:HashMap::from([("content-type".into(),"application/json".into())]),body:Some(payload.to_string())};
    let (url,_,_)=crate::network::validate(&request)?;
    if url.host_str()!=Some("discord.com")||!url.path().starts_with("/api/v10/webhooks/"){return Err("Discord webhook adresi bekleniyor.".into());}
    url.path().split('/').nth(4).map(str::to_string).ok_or("Webhook kimliği bulunamadı.".into())
}
fn escape(s:&str)->String{s.replace('&',"&amp;").replace('<',"&lt;").replace('>',"&gt;").replace('"',"&quot;").replace('\'',"&apos;")}
fn utc(ms:u64)->String{
    // Gregorian civil date from days since 1970, no local timezone or DST ambiguity.
    let seconds=ms/1000;let z=(seconds/86400) as i64+719468;let era=z/146097;let doe=z-era*146097;let yoe=(doe-doe/1460+doe/36524-doe/146096)/365;let mut year=yoe+era*400;let doy=doe-(365*yoe+yoe/4-yoe/100);let mp=(5*doy+2)/153;let day=doy-(153*mp+2)/5+1;let month=mp+if mp<10{3}else{-9};year+=if month<=2{1}else{0};
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",seconds/3600%24,seconds/60%60,seconds%60)
}
fn xml(job:&Job,exe:&Path,user:&str)->String{format!(r#"<?xml version="1.0" encoding="UTF-16"?><Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task"><RegistrationInfo><Description>DiscordAsistan zamanlanmış webhook duyurusu</Description></RegistrationInfo><Triggers><TimeTrigger><StartBoundary>{}</StartBoundary><Enabled>true</Enabled></TimeTrigger></Triggers><Principals><Principal id="Author"><UserId>{}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals><Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><AllowHardTerminate>true</AllowHardTerminate><Enabled>true</Enabled><Hidden>true</Hidden><WakeToRun>false</WakeToRun><ExecutionTimeLimit>PT3M</ExecutionTimeLimit></Settings><Actions Context="Author"><Exec><Command>{}</Command><Arguments>--scheduled-webhook {}</Arguments></Exec></Actions></Task>"#,utc(job.due),escape(user),escape(&exe.to_string_lossy()),job.id)}
fn system_exe(name:&str)->PathBuf{PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(||"C:\\Windows".into())).join("System32").join(name)}
fn command(exe:PathBuf)->std::process::Command{let mut c=std::process::Command::new(exe);#[cfg(windows)]{use std::os::windows::process::CommandExt;c.creation_flags(0x08000000);}c}
fn delete_task(id:&str)->Result<(),String>{
    if !valid_id(id){return Err("Zamanlama kimliği geçersiz.".into());}
    let result=command(system_exe("schtasks.exe")).args(["/Delete","/TN",&format!("{PREFIX}{id}"),"/F"]).output().map_err(|_|"Windows görevi silinemedi.")?;
    if result.status.success(){Ok(())}else{
        // An already removed task is safe to cancel; do not hide access errors.
        let query=command(system_exe("schtasks.exe")).args(["/Query","/TN",&format!("{PREFIX}{id}")]).output().map_err(|_|"Windows görev durumu okunamadı.")?;
        if !query.status.success()&&result.stderr.windows(10).any(|w|w==b"0x80070002"){Ok(())}else{Err("Windows görevi silinemedi. Görev Zamanlayıcısı'ndan durumu kontrol et.".into())}
    }
}
fn worker_exe(dir:&Path)->Result<PathBuf,String>{
    let current=std::env::current_exe().map_err(|_|"Uygulama dosyası bulunamadı.")?;let bytes=fs::read(&current).map_err(|_|"Zamanlayıcı kopyası hazırlanamadı.")?;
    let hash=format!("{:x}",Sha256::digest(&bytes));let target=dir.join(format!("DiscordAsistanScheduler-{}.exe",&hash[..16]));
    if !target.exists(){let temp=dir.join(format!("worker-{}.tmp",now()));fs::write(&temp,&bytes).map_err(|_|"Zamanlayıcı dosyası yazılamadı.")?;fs::rename(&temp,&target).map_err(|_|"Zamanlayıcı dosyası yerleştirilemedi.")?;}
    else if fs::read(&target).map_err(|_|"Zamanlayıcı okunamadı.")?!=bytes{return Err("Zamanlayıcı dosyası değişmiş; görev oluşturulmadı.".into());}Ok(target)
}
fn register(dir:&Path,job:&Job)->Result<(),String>{
    let exe=worker_exe(dir)?;let who=command(system_exe("whoami.exe")).args(["/user","/fo","csv","/nh"]).output().map_err(|_|"Windows kullanıcı kimliği alınamadı.")?;
    let user=regex::Regex::new(r"S-1-[0-9-]+").unwrap().find(&String::from_utf8_lossy(&who.stdout)).map(|m|m.as_str().to_owned()).ok_or("Windows kullanıcı kimliği bulunamadı.")?;
    let document=xml(job,&exe,&user);let bytes:Vec<u8>=[0xfeffu16].into_iter().chain(document.encode_utf16()).flat_map(u16::to_le_bytes).collect();let path=dir.join(format!("{}.xml",job.id));
    fs::write(&path,bytes).map_err(|_|"Windows görev tanımı yazılamadı.")?;
    let output=command(system_exe("schtasks.exe")).args(["/Create","/TN",&format!("{PREFIX}{}",job.id),"/XML"]).arg(&path).output();let _=fs::remove_file(path);
    if output.is_ok_and(|o|o.status.success()){Ok(())}else{Err("Windows Görev Zamanlayıcısı görevi oluşturamadı. Görev Zamanlayıcısı hizmetini ve kullanıcı izinlerini kontrol et.".into())}
}
fn create(mut request:Create)->Result<Summary,String>{
    request.due=request.due.saturating_add(999)/1000*1000;
    let current=now();if request.due<current+30000||request.due>current+366*86400000{return Err("Zamanı en az 30 saniye, en fazla 1 yıl sonrası olarak seç.".into());}
    request.title=request.title.trim().into();if request.title.is_empty()||request.title.chars().count()>120||request.title.chars().any(char::is_control){return Err("Duyuru başlığı 1–120 karakter olmalı.".into());}
    validate_payload(&mut request.payload)?;let webhook=target(&request.address,&request.payload)?;let dir=directory()?;let _global=lock(&dir,"index")?;
    if fs::read_dir(&dir).map_err(|_|"Zamanlama deposu okunamadı.")?.flatten().filter(|e|e.path().extension().is_some_and(|x|x=="dat")).count()>=1000{return Err("Zamanlama deposu 1000 kayıt sınırına ulaştı.".into());}
    let id=format!("{:x}",Sha256::digest(format!("{}:{}:{}",current,std::process::id(),SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos()).as_bytes()));
    let job=Job{id,title:request.title,due:request.due,webhook,address:request.address,payload:request.payload,state:"scheduled".into(),detail:"Windows görevi oluşturuldu.".into(),message:None};write(&dir,&job)?;
    if let Err(error)=register(&dir,&job){let _=fs::remove_file(dir.join(format!("{}.dat",job.id)));return Err(error);}Ok(job.summary())
}
fn clear(job:&mut Job){job.address.clear();job.payload=Value::Null;}
fn overdue(job:&Job,current:u64)->bool{current>job.due.saturating_add(GRACE)}
fn list()->Result<Vec<Summary>,String>{
    let dir=directory()?;let mut out=Vec::new();for entry in fs::read_dir(&dir).map_err(|_|"Zamanlamalar okunamadı.")?.flatten(){let p=entry.path();if p.extension().is_none_or(|x|x!="dat"){continue;}let Some(id)=p.file_stem().and_then(|x|x.to_str()).filter(|x|valid_id(x))else{continue;};
        match read(&dir,id){Ok(mut job)=>{if job.state=="sending"||job.state=="scheduled"&&overdue(&job,now()){if let Ok(_guard)=lock(&dir,id){job=read(&dir,id)?;if job.state=="sending"{job.state="unknown".into();job.detail="Gönderim yarıda kesildi. Tekrar göndermeden önce Discord kanalını kontrol et.".into();clear(&mut job);write(&dir,&job)?;}else if job.state=="scheduled"&&overdue(&job,now()){job.state="missed".into();job.detail="5 dakikalık gecikme sınırı aşıldı; duyuru gönderilmedi.".into();clear(&mut job);write(&dir,&job)?;let _=delete_task(id);}}}out.push(job.summary());},Err(_)=>out.push(Summary{id:id.into(),title:"Okunamayan zamanlama".into(),due:0,webhook:String::new(),state:"unavailable".into(),detail:"Aynı Windows kullanıcısıyla aç veya Görev Zamanlayıcısı'nı kontrol et.".into(),message:None})}
        if out.len()>1000{return Err("Zamanlama kayıt sınırı aşıldı.".into());}}
    out.sort_by_key(|j|std::cmp::Reverse(j.due));Ok(out)
}
fn cancel(id:String)->Result<(),String>{
    let dir=directory()?;if !valid_id(&id){return Err("Zamanlama kimliği geçersiz.".into());}
    let _lock=lock(&dir,&id)?;let mut job=read(&dir,&id)?;
    if job.state!="scheduled"{return Err("Yalnızca bekleyen zamanlama iptal edilebilir.".into());}
    // Cancel durably first: even if Windows refuses to remove its task, the worker cannot send.
    job.state="cancelled".into();job.detail="Duyuru iptal edildi.".into();clear(&mut job);write(&dir,&job)?;
    if delete_task(&id).is_err(){job.detail="Duyuru iptal edildi ve gönderilmeyecek. Windows görev kaydı silinemedi; Görev Zamanlayıcısı'ndan kaldırabilirsin.".into();write(&dir,&job)?;}Ok(())
}
#[tauri::command]
pub async fn schedule_create(request:Create)->Result<Summary,String>{tauri::async_runtime::spawn_blocking(move||create(request)).await.map_err(|_|"Zamanlama işlemi kesildi.")?}
#[tauri::command]
pub async fn schedule_list()->Result<Vec<Summary>,String>{tauri::async_runtime::spawn_blocking(list).await.map_err(|_|"Zamanlamalar okunamadı.")?}
#[tauri::command]
pub async fn schedule_cancel(id:String)->Result<(),String>{tauri::async_runtime::spawn_blocking(move||cancel(id)).await.map_err(|_|"İptal işlemi kesildi.")?}
async fn deliver(job:&mut Job){
    let client=match crate::network::Network::new(){Ok(client)=>client.0,Err(_)=>{job.state="failed".into();job.detail="Ağ istemcisi başlatılamadı; gönderilmedi.".into();return;}};
    let result=client.post(&job.address).header("Content-Type","application/json").body(job.payload.to_string()).timeout(Duration::from_secs(30)).send().await;
    match result{Ok(response)=>{let status=response.status();if status.is_success(){
        match response.bytes().await.ok().filter(|b|b.len()<=1024*1024).and_then(|b|serde_json::from_slice::<Value>(&b).ok()){Some(body) if body.get("webhook_id").and_then(Value::as_str)==Some(&job.webhook)&&body.get("id").and_then(Value::as_str).is_some_and(|s|crate::archive_index::valid_id(s).is_ok())=>{job.state="sent".into();job.message=body["id"].as_str().map(str::to_string);job.detail="Duyuru Discord mesaj kimliğiyle doğrulandı.".into();},_=>{job.state="unknown".into();job.detail="Yanıt doğrulanamadı. Discord kanalını kontrol et; otomatik tekrar yapılmadı.".into();}}
    }else if status.is_client_error(){job.state="failed".into();job.detail=format!("Discord isteği reddetti (HTTP {}). Otomatik tekrar yapılmadı.",status.as_u16());}else{job.state="unknown".into();job.detail="Teslim sonucu belirsiz. Discord kanalını kontrol et; otomatik tekrar yapılmadı.".into();}},Err(_)=>{job.state="unknown".into();job.detail="Ağ kesildi veya zaman aşımı oldu. Discord kanalını kontrol et; otomatik tekrar yapılmadı.".into();}}
}
fn execute_job(dir:&Path,id:&str,current:u64,send:impl FnOnce(&mut Job))->Result<(),String>{
    if !valid_id(id){return Err("Geçersiz görev kimliği.".into());}let _lock=lock(dir,id)?;let mut job=read(dir,id)?;
    if job.state!="scheduled"{return Ok(());}if current<job.due{return Ok(());}
    if overdue(&job,current){job.state="missed".into();job.detail="5 dakikalık gecikme sınırı aşıldı; gönderilmedi.".into();clear(&mut job);write(dir,&job)?;return Ok(());}
    target(&job.address,&job.payload)?;validate_payload(&mut job.payload)?;
    // Persist before the request. A crash or duplicate process cannot send twice.
    job.state="sending".into();job.detail="Gönderim başladı.".into();write(dir,&job)?;
    send(&mut job);clear(&mut job);write(dir,&job)
}
fn run_worker(id:&str)->Result<(),String>{
    let dir=directory()?;
    let runtime=tokio::runtime::Builder::new_current_thread().enable_all().build().map_err(|_|"Zamanlayıcı başlatılamadı.")?;
    execute_job(&dir,id,now(),|job|runtime.block_on(deliver(job)))?;
    if read(&dir,id).is_ok_and(|j|j.state!="scheduled"){let _=delete_task(id);}Ok(())
}
pub fn handle_worker()->bool{
    let args:Vec<_>=std::env::args().collect();if args.get(1).map(String::as_str)!=Some("--scheduled-webhook"){return false;}
    if args.len()==3{let _=run_worker(&args[2]);}true
}
#[cfg(test)]
mod tests{
    use super::*;
    #[cfg(windows)]#[test]#[ignore="Explicit Windows scheduler registration probe; registers then deletes only its own future fixture task"]
    fn windows_task_registration_probe(){
        let path=std::env::var_os("STUDIO_SCHEDULE_PROBE_DIR").expect("Set STUDIO_SCHEDULE_PROBE_DIR to a workspace QA directory");let dir=PathBuf::from(path);fs::create_dir_all(&dir).unwrap();
        let mut job=fixture();job.id=format!("{:x}",Sha256::digest(format!("probe-{}-{}",now(),std::process::id())));job.due=now()+86400000;
        let result=register(&dir,&job);let removed=delete_task(&job.id);assert!(result.is_ok(),"{:?}",result);assert!(removed.is_ok(),"{:?}",removed);
    }
    fn fixture()->Job{Job{id:"a".repeat(64),title:"Fixture".into(),due:1794733200000,webhook:"123".into(),address:"https://discord.com/api/v10/webhooks/123/test-only?wait=true".into(),payload:json!({"content":"fixture"}),state:"scheduled".into(),detail:String::new(),message:None}}
    #[test]fn date_xml_and_grace(){assert_eq!(utc(0),"1970-01-01T00:00:00Z");assert_eq!(utc(951782400000),"2000-02-29T00:00:00Z");let j=fixture();let document=xml(&j,Path::new("C:\\A&B\\test.exe"),"S-1-5-21-1");assert!(document.contains("A&amp;B"));assert!(!document.contains("test-only"));assert!(!overdue(&j,j.due+GRACE));assert!(overdue(&j,j.due+GRACE+1));assert!(!valid_id("../escape"));}
    #[test]fn target_and_payload_are_restricted(){let mut p=json!({"content":"hello","allowed_mentions":{"parse":["everyone"]}});validate_payload(&mut p).unwrap();assert_eq!(p["allowed_mentions"],json!({"parse":[]}));assert_eq!(target(&fixture().address,&p).unwrap(),"123");assert!(target("https://evil.com/api/v10/webhooks/123/x?wait=true",&p).is_err());assert!(target("https://discord.com/api/v10/webhooks/123/x?wait=false",&p).is_err());assert!(validate_payload(&mut json!({"components":[]})).is_err());assert!(validate_payload(&mut json!({"content":"x".repeat(2001)})).is_err());assert!(validate_payload(&mut json!({"embeds":[{"description":"x".repeat(4097)}]})).is_err());}
    #[cfg(windows)]#[test]fn worker_does_not_repeat_cancelled_late_or_uncertain_deliveries(){
        let dir=std::env::temp_dir().join(format!("scheduler-dispatch-{}",now()));fs::create_dir(&dir).unwrap();
        let mut j=fixture();write(&dir,&j).unwrap();let mut calls=0;
        execute_job(&dir,&j.id,j.due,|job|{calls+=1;assert_eq!(read(&dir,&job.id).unwrap().state,"sending");job.state="unknown".into();}).unwrap();
        execute_job(&dir,&j.id,j.due,|_|calls+=1).unwrap();assert_eq!(calls,1);assert!(read(&dir,&j.id).unwrap().address.is_empty());
        j.state="cancelled".into();write(&dir,&j).unwrap();execute_job(&dir,&j.id,j.due,|_|panic!("cancelled job sent")).unwrap();
        j.state="scheduled".into();write(&dir,&j).unwrap();execute_job(&dir,&j.id,j.due+GRACE+1,|_|panic!("late job sent")).unwrap();assert_eq!(read(&dir,&j.id).unwrap().state,"missed");
        j.state="sending".into();write(&dir,&j).unwrap();execute_job(&dir,&j.id,j.due,|_|panic!("crashed job repeated")).unwrap();
        let _=fs::remove_dir_all(dir);
    }
    #[cfg(windows)]#[test]fn encrypted_storage_binds_id_and_clears_secret(){let dir=std::env::temp_dir().join(format!("studio-scheduler-test-{}",now()));fs::create_dir(&dir).unwrap();let mut j=fixture();write(&dir,&j).unwrap();let bytes=fs::read(dir.join(format!("{}.dat",j.id))).unwrap();assert!(!String::from_utf8_lossy(&bytes).contains("test-only"));assert_eq!(read(&dir,&j.id).unwrap().address,j.address);let a=lock(&dir,&j.id).unwrap();assert!(lock(&dir,&j.id).is_err());drop(a);clear(&mut j);j.state="sent".into();write(&dir,&j).unwrap();assert!(read(&dir,&j.id).unwrap().address.is_empty());let _=fs::remove_dir_all(dir);}
}
