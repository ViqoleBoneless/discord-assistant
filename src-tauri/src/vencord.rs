use serde::{Deserialize,Serialize};
use serde_json::{json,Value};
use sha2::{Digest,Sha256};
use std::{fs,path::{Path,PathBuf},time::{SystemTime,UNIX_EPOCH}};
use tauri::Manager;
#[derive(Default)]
pub struct Vencord(tokio::sync::Mutex<()>);
fn root()->Result<PathBuf,String>{
    if let Some(path)=std::env::var_os("VENCORD_USER_DATA_DIR"){return Ok(PathBuf::from(path));}
    if let Some(path)=std::env::var_os("DISCORD_USER_DATA_DIR"){return PathBuf::from(path).parent().map(|p|p.join("VencordData")).ok_or("Vencord veri yolu geçersiz.".into());}
    Ok(PathBuf::from(std::env::var_os("APPDATA").ok_or("Windows uygulama veri dizini bulunamadı.")?).join("Vencord"))
}
fn profile_root(profile:Option<&str>)->Result<PathBuf,String>{
 let Some(profile)=profile.filter(|p|*p!="auto")else{return root()};
 let base=PathBuf::from(std::env::var_os("APPDATA").ok_or("Windows uygulama veri dizini bulunamadı.")?);
 let name=match profile{"vencord"=>"Vencord","equicord"=>"Equicord","vencord-data"=>"VencordData","equicord-data"=>"EquicordData",_=>return Err("Ayar profili geçersiz.".into())};Ok(base.join(name))
}
#[derive(Serialize)]
pub struct Profile{id:String,name:String,root:String,exists:bool}
#[tauri::command]
pub fn vencord_profiles()->Result<Vec<Profile>,String>{let mut out=vec![];for (id,name)in [("auto","Ortam / varsayılan"),("vencord","Vencord"),("equicord","Equicord"),("vencord-data","VencordData"),("equicord-data","EquicordData")]{let path=profile_root(Some(id))?;out.push(Profile{id:id.into(),name:name.into(),exists:path.join("settings/settings.json").is_file(),root:path.to_string_lossy().into_owned()});}Ok(out)}
fn read(path:&Path)->Result<Vec<u8>,String>{
    if fs::metadata(path).map_err(|_|"Vencord dosyasına ulaşılamadı.")?.len()>2*1024*1024{return Err("Vencord dosyası 2 MB sınırını aşıyor.".into());}
    fs::read(path).map_err(|_|"Vencord dosyası okunamadı.".into())
}
fn digest(bytes:&[u8])->String{format!("{:x}",Sha256::digest(bytes))}
fn stamp()->String{SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos().to_string()}
fn settings(root:&Path)->Result<(Vec<u8>,Value),String>{
    let bytes=read(&root.join("settings/settings.json"))?;
    let value:Value=serde_json::from_slice(&bytes).map_err(|_|"Vencord ayar JSON dosyası bozuk.")?;
    if !value.is_object(){return Err("Vencord ayar yapısı geçersiz.".into());}
    Ok((bytes,value))
}
#[cfg(windows)]
pub(crate) fn discord_closed()->Result<(),String>{
    use windows_sys::Win32::{Foundation::{CloseHandle,INVALID_HANDLE_VALUE},System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot,Process32FirstW,Process32NextW,PROCESSENTRY32W,TH32CS_SNAPPROCESS}};
    unsafe{
        let snapshot=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);
        if snapshot==INVALID_HANDLE_VALUE{return Err("Discord süreç durumu doğrulanamadı.".into());}
        let mut entry:PROCESSENTRY32W=std::mem::zeroed();entry.dwSize=std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut more=Process32FirstW(snapshot,&mut entry);
        if more==0 {CloseHandle(snapshot);return Err("Discord süreç durumu okunamadı.".into());}
        let mut running=false;
        while more!=0{
            let len=entry.szExeFile.iter().position(|c|*c==0).unwrap_or(entry.szExeFile.len());
            let name=String::from_utf16_lossy(&entry.szExeFile[..len]).to_ascii_lowercase();
            if ["discord.exe","discordcanary.exe","discordptb.exe","discorddevelopment.exe","vesktop.exe"].contains(&name.as_str())||name.starts_with("vencord-source-")||name.starts_with("equicord-source-"){running=true;break;}
            more=Process32NextW(snapshot,&mut entry);
        }
        CloseHandle(snapshot);
        if running{Err("İşlemden önce Discord/Vesktop ve kaynak kurulum aracını kapat (sistem tepsisi dahil).".into())}else{Ok(())}
    }
}
#[cfg(not(windows))]
pub(crate) fn discord_closed()->Result<(),String>{Err("Vencord yönetimi bu sürümde Windows gerektiriyor.".into())}
#[derive(Serialize)]
pub struct Plugin{name:String,enabled:bool}
#[derive(Serialize)]
pub struct Theme{name:String,enabled:bool}
#[derive(Serialize)]
pub struct View{exists:bool,root:String,hash:String,plugins:Vec<Plugin>,themes:Vec<Theme>,links:Vec<String>,use_quick_css:bool,backups:Vec<String>}
fn snapshots(app:&tauri::AppHandle)->Result<PathBuf,String>{
    Ok(app.path().app_data_dir().map_err(|_|"Studio veri dizini bulunamadı.")?.join("vencord-backups"))
}
fn backup_ids(dir:&Path)->Vec<String>{
    let mut names:Vec<_>=fs::read_dir(dir).into_iter().flatten().filter_map(Result::ok).filter(|e|e.path().join("settings.json").is_file()).filter_map(|e|e.file_name().into_string().ok()).collect();
    names.sort_by(|a,b|b.cmp(a));names.truncate(50);names
}
#[tauri::command]
pub async fn vencord_view(profile:Option<String>,app:tauri::AppHandle,state:tauri::State<'_,Vencord>)->Result<View,String>{
    let _guard=state.0.lock().await;let root=profile_root(profile.as_deref())?;
    let mut view=View{exists:root.join("settings/settings.json").is_file(),root:root.to_string_lossy().into(),hash:String::new(),plugins:vec![],themes:vec![],links:vec![],use_quick_css:false,backups:backup_ids(&snapshots(&app)?)};
    if !view.exists{return Ok(view);}
    let (bytes,value)=settings(&root)?;view.hash=digest(&bytes);
    view.plugins=value["plugins"].as_object().into_iter().flatten().filter_map(|(name,v)|Some(Plugin{name:name.clone(),enabled:v["enabled"].as_bool()?})).collect();
    view.plugins.sort_by(|a,b|a.name.cmp(&b.name));
    let enabled:Vec<&str>=value["enabledThemes"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
    view.themes=fs::read_dir(root.join("themes")).into_iter().flatten().filter_map(Result::ok).filter(|e|e.path().is_file()).filter_map(|e|e.file_name().into_string().ok()).filter(|n|n.ends_with(".css")).map(|name|Theme{enabled:enabled.contains(&name.as_str()),name}).collect();
    view.themes.sort_by(|a,b|a.name.cmp(&b.name));
    view.links=value["themeLinks"].as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_string).collect();
    view.use_quick_css=value["useQuickCss"].as_bool().unwrap_or(true);
    Ok(view)
}
#[derive(Deserialize)]
#[serde(tag="kind",rename_all="snake_case",deny_unknown_fields)]
pub enum Patch{
    Plugins{updates:Vec<PluginUpdate>},
    Themes{enabled:Vec<String>,links:Vec<String>},
    QuickCss{css:String,enabled:bool,expected_css_hash:String},
    DisableThemes,
    Restore{backup:String},
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PluginUpdate{name:String,enabled:bool}
fn patch_settings(value:&mut Value,patch:&Patch,root:&Path)->Result<(),String>{
    match patch{
        Patch::Plugins{updates}=>{
            if updates.len()>500{return Err("Eklenti değişikliği sınırı aşıldı.".into());}
            for update in updates{
                if update.name.starts_with('_') || update.name=="Settings"{return Err("Çekirdek eklentiler Studio üzerinden değiştirilemez.".into());}
                let plugin=value["plugins"].as_object_mut().and_then(|p|p.get_mut(&update.name)).filter(|p|p.is_object()).ok_or("Eklenti ayar dosyasında bulunamadı.")?;
                plugin["enabled"]=json!(update.enabled);
            }
        }
        Patch::Themes{enabled,links}=>{
            if enabled.len()>100 || links.len()>100{return Err("En fazla 100 tema seçilebilir.".into());}
            for name in enabled{
                if name.contains(['/', '\\', ':']) || !name.ends_with(".css") || !root.join("themes").join(name).is_file(){return Err("Seçilen yerel tema bulunamadı.".into());}
            }
            for link in links{
                let url=reqwest::Url::parse(link).map_err(|_|"Tema adresi geçersiz.")?;
                if url.scheme()!="https" || url.host_str().is_none() || !url.username().is_empty() || url.password().is_some() || link.len()>2048{return Err("Temalar için geçerli HTTPS adresi kullan.".into());}
            }
            value["enabledThemes"]=json!(enabled);value["themeLinks"]=json!(links);
        }
        Patch::QuickCss{css,enabled,..}=>{if css.len()>512*1024{return Err("CSS 512 KB sınırını aşıyor.".into());}value["useQuickCss"]=json!(enabled);}
        Patch::DisableThemes=>{value["enabledThemes"]=json!([]);value["themeLinks"]=json!([]);value["useQuickCss"]=json!(false);}
        Patch::Restore{..}=>return Err("Geri alma ayrı bir akış gerektiriyor.".into()),
    }Ok(())
}
fn atomic(path:&Path,bytes:&[u8])->Result<(),String>{
    let temporary=path.with_extension(format!("studio-{}.tmp",stamp()));
    let mut file=fs::OpenOptions::new().write(true).create_new(true).open(&temporary).map_err(|_|"Geçici ayar dosyası oluşturulamadı.")?;
    use std::io::Write;
    if file.write_all(bytes).and_then(|_|file.sync_all()).is_err(){drop(file);let _=fs::remove_file(&temporary);return Err("Ayar verisi diske yazılamadı.".into());}
    drop(file);
    if fs::rename(&temporary,path).is_err(){let _=fs::remove_file(&temporary);return Err("Ayar dosyası değiştirilemedi.".into());}
    Ok(())
}
fn apply_at(root:&Path,backup_dir:&Path,expected:&str,patch:Patch)->Result<String,String>{
    let lock_path=root.join("settings/studio-edit.lock");
    let lock_file=fs::OpenOptions::new().read(true).write(true).create(true).truncate(false).open(&lock_path).map_err(|_|"Vencord ayar kilidi açılamadı.")?;
    lock_file.try_lock().map_err(|_|"Vencord ayarları başka bir Studio işleminde açık.")?;
    let (old,mut value)=settings(root)?;
    if digest(&old)!=expected{return Err("Vencord ayarları değişti. Önce yeniden oku.".into());}
    if value["cloud"]["settingsSync"]==true{return Err("Vencord bulut ayar eşitlemesi açık. Değişikliği Vencord içinden yap veya önce oradan eşitlemeyi durdur.".into());}
    let css_path=root.join("settings/quickCss.css");
    let old_css=if css_path.exists(){Some(read(&css_path)?)}else{None};
    let restoring=matches!(&patch,Patch::Restore{..});
    if let Patch::QuickCss{expected_css_hash,..}=&patch{if expected_css_hash!=&digest(old_css.as_deref().unwrap_or_default()){return Err("Quick CSS değişti. Önce yeniden oku.".into());}}
    let css;
    if let Patch::Restore{backup}=patch{
        if backup.is_empty() || !backup.bytes().all(|b|b.is_ascii_digit() || b==b'-' || (b'a'..=b'f').contains(&b)){return Err("Yedek kimliği geçersiz.".into());}
        let dir=backup_dir.join(backup);
        let metadata:Value=serde_json::from_slice(&read(&dir.join("snapshot.json"))?).map_err(|_|"Yedek bilgisi okunamadı.")?;
        if metadata["root"]!=root.to_string_lossy().as_ref(){return Err("Yedek başka Vencord veri klasörüne ait.".into());}
        let restored=read(&dir.join("settings.json"))?;
        value=serde_json::from_slice(&restored).map_err(|_|"Yedek JSON geçersiz.")?;
        if !value.is_object(){return Err("Yedek ayar yapısı geçersiz.".into());}
        css=if metadata["has_css"]==true{Some(read(&dir.join("quickCss.css"))?)}else{None};
    }else{
        patch_settings(&mut value,&patch,root)?;
        css=match patch{Patch::QuickCss{css,..}=>Some(css.into_bytes()),_=>old_css.clone()};
    }
    fs::create_dir_all(backup_dir).map_err(|_|"Vencord yedek klasörü oluşturulamadı.")?;
    let backup=stamp()+"-"+&digest(&old)[..12];let target=backup_dir.join(&backup);
    fs::create_dir(&target).map_err(|_|"Değişiklik yedeği oluşturulamadı.")?;
    fs::write(target.join("settings.json"),&old).map_err(|_|"Ayar yedeği yazılamadı.")?;
    if let Some(bytes)=&old_css{fs::write(target.join("quickCss.css"),bytes).map_err(|_|"CSS yedeği yazılamadı.")?;}
    fs::write(target.join("snapshot.json"),serde_json::to_vec(&json!({"root":root.to_string_lossy(),"has_css":old_css.is_some()})).unwrap()).map_err(|_|"Yedek bilgisi yazılamadı.")?;
    if digest(&read(&root.join("settings/settings.json"))?)!=expected{return Err("Vencord ayarları bu sırada değişti; işlem uygulanmadı.".into());}
    let output=serde_json::to_vec_pretty(&value).map_err(|_|"Ayar JSON oluşturulamadı.")?;
    // CSS is disabled through settings when an old snapshot had no CSS file.
    let output=if restoring && css.is_none(){value["useQuickCss"]=json!(false);serde_json::to_vec_pretty(&value).unwrap()}else{output};
    let current_css=if css_path.exists(){Some(read(&css_path)?)}else{None};
    if current_css!=old_css{return Err("Quick CSS bu sırada değişti; işlem uygulanmadı.".into());}
    if css!=old_css{if let Some(bytes)=&css{atomic(&css_path,bytes)?;}}
    if let Err(error)=atomic(&root.join("settings/settings.json"),&output){
        if css!=old_css{
            if let Some(bytes)=old_css{let _=atomic(&css_path,&bytes);}else{let _=fs::remove_file(&css_path);}
        }
        return Err(error+" Değişiklik öncesi yedek: "+&backup);
    }
    Ok(backup)
}
#[tauri::command]
pub async fn vencord_apply(profile:Option<String>,app:tauri::AppHandle,expected_hash:String,patch:Patch,state:tauri::State<'_,Vencord>)->Result<String,String>{
    let _guard=state.0.lock().await;discord_closed()?;
    apply_at(&profile_root(profile.as_deref())?,&snapshots(&app)?,&expected_hash,patch)
}
#[tauri::command]
pub async fn vencord_css(profile:Option<String>,state:tauri::State<'_,Vencord>)->Result<Value,String>{
    let _guard=state.0.lock().await;let path=profile_root(profile.as_deref())?.join("settings/quickCss.css");
    let bytes=if path.exists(){read(&path)?}else{vec![]};
    let hash=digest(&bytes);let css=String::from_utf8(bytes).map_err(|_|"CSS metni UTF-8 biçiminde değil.")?;
    Ok(json!({"css":css,"hash":hash}))
}
#[tauri::command]
pub async fn vencord_add_theme(profile:Option<String>,name:String,css:String,state:tauri::State<'_,Vencord>)->Result<(),String>{
    let _guard=state.0.lock().await;discord_closed()?;
    if name.len()>100 || !name.ends_with(".css") || !name.bytes().all(|b|b.is_ascii_alphanumeric() || b"._-".contains(&b)) || name.starts_with('.') || css.len()>512*1024{return Err("Tema adı .css uzantılı olmalı; yalnızca harf, sayı, nokta, - ve _ kullan. Dosya sınırı 512 KB.".into());}
    let root=profile_root(profile.as_deref())?;settings(&root)?;
    let dir=root.join("themes");fs::create_dir_all(&dir).map_err(|_|"Tema klasörü oluşturulamadı.")?;
    use std::io::Write;
    let target=dir.join(name);
    let mut file=fs::OpenOptions::new().create_new(true).write(true).open(&target).map_err(|_|"Aynı adlı tema var veya klasöre yazılamıyor.")?;
    if file.write_all(css.as_bytes()).and_then(|_|file.sync_all()).is_err(){drop(file);let _=fs::remove_file(target);return Err("Tema dosyası yazılamadı.".into());}
    Ok(())
}
#[cfg(test)]
mod tests{
    use super::*;
    fn fixture()->(PathBuf,PathBuf){
        let root=std::env::temp_dir().join("studio-vencord-test-".to_owned()+&stamp());fs::create_dir_all(root.join("settings")).unwrap();
        fs::write(root.join("settings/settings.json"),br#"{"plugins":{"PinDMs":{"enabled":false,"other":7},"Settings":{"enabled":true}},"themeLinks":[],"enabledThemes":[],"unknown":{"keep":true},"useQuickCss":true}"#).unwrap();
        fs::write(root.join("settings/quickCss.css"),"old css").unwrap();
        let backup=root.join("backups");(root,backup)
    }
    #[test]
    fn changes_preserve_unknown_settings_and_restore_snapshots(){
        let (root,backup)=fixture();let (bytes,_)=settings(&root).unwrap();
        let id=apply_at(&root,&backup,&digest(&bytes),Patch::Plugins{updates:vec![PluginUpdate{name:"PinDMs".into(),enabled:true}]}).unwrap();
        let (edited,v)=settings(&root).unwrap();assert_eq!(v["plugins"]["PinDMs"]["enabled"],true);assert_eq!(v["plugins"]["PinDMs"]["other"],7);assert_eq!(v["unknown"]["keep"],true);
        apply_at(&root,&backup,&digest(&edited),Patch::Restore{backup:id}).unwrap();
        let (_,restored)=settings(&root).unwrap();assert_eq!(restored["plugins"]["PinDMs"]["enabled"],false);
        assert_eq!(fs::read_to_string(root.join("settings/quickCss.css")).unwrap(),"old css");
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn stale_hash_core_plugins_and_cloud_sync_reject_without_mutation(){
        let (root,backup)=fixture();let (bytes,_)=settings(&root).unwrap();
        assert!(apply_at(&root,&backup,"stale",Patch::DisableThemes).is_err());
        assert!(apply_at(&root,&backup,&digest(&bytes),Patch::Plugins{updates:vec![PluginUpdate{name:"Settings".into(),enabled:false}]}).is_err());
        assert_eq!(read(&root.join("settings/settings.json")).unwrap(),bytes);
        let mut value:Value=serde_json::from_slice(&bytes).unwrap();value["cloud"]=json!({"settingsSync":true});let cloud=serde_json::to_vec(&value).unwrap();fs::write(root.join("settings/settings.json"),&cloud).unwrap();
        assert!(apply_at(&root,&backup,&digest(&cloud),Patch::DisableThemes).is_err());
        assert_eq!(read(&root.join("settings/settings.json")).unwrap(),cloud);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn quick_css_has_a_reversible_backup(){
        let (root,backup)=fixture();let (bytes,_)=settings(&root).unwrap();
        let id=apply_at(&root,&backup,&digest(&bytes),Patch::QuickCss{css:"new css".into(),enabled:true,expected_css_hash:digest(b"old css")}).unwrap();
        assert_eq!(fs::read_to_string(root.join("settings/quickCss.css")).unwrap(),"new css");
        let (changed,_)=settings(&root).unwrap();apply_at(&root,&backup,&digest(&changed),Patch::Restore{backup:id}).unwrap();
        assert_eq!(fs::read_to_string(root.join("settings/quickCss.css")).unwrap(),"old css");
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn unchanged_css_and_settings_flags_survive_unrelated_plugin_edit(){
        let (root,backup)=fixture();fs::remove_file(root.join("settings/quickCss.css")).unwrap();let (bytes,_)=settings(&root).unwrap();
        apply_at(&root,&backup,&digest(&bytes),Patch::Plugins{updates:vec![PluginUpdate{name:"PinDMs".into(),enabled:true}]}).unwrap();
        assert_eq!(settings(&root).unwrap().1["useQuickCss"],true);
        assert!(fs::OpenOptions::new().read(true).write(true).open(root.join("settings/studio-edit.lock")).unwrap().try_lock().is_ok());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn stale_css_and_unsafe_theme_url_are_rejected(){
        let (root,backup)=fixture();let (bytes,_)=settings(&root).unwrap();
        assert!(apply_at(&root,&backup,&digest(&bytes),Patch::QuickCss{css:"draft".into(),enabled:true,expected_css_hash:"stale".into()}).is_err());
        assert!(apply_at(&root,&backup,&digest(&bytes),Patch::Themes{enabled:vec![],links:vec!["javascript:bad".into()]}).is_err());
        assert_eq!(read(&root.join("settings/settings.json")).unwrap(),bytes);
        assert_eq!(fs::read_to_string(root.join("settings/quickCss.css")).unwrap(),"old css");
        fs::remove_dir_all(root).unwrap();
    }
}

