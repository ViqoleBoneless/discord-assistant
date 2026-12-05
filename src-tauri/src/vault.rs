use serde::{Serialize,Deserialize};
use sha2::{Digest,Sha256};
use std::{fs,path::{Path,PathBuf},time::{SystemTime,UNIX_EPOCH}};
use tauri::Manager;
#[derive(Default)]
pub struct Vault(tokio::sync::Mutex<()>);
#[derive(Serialize,Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Credential {pub user_id:String,pub name:String,pub kind:String,pub token:String}
#[derive(Serialize)]
pub struct Profile {key:String,user_id:String,name:String,kind:String,unavailable:bool}
fn validate(c:&Credential)->Result<(),String>{
    if c.user_id.is_empty()||c.user_id.len()>20||c.user_id.starts_with('0')||!c.user_id.bytes().all(|b|b.is_ascii_digit())
        ||!["user","bot"].contains(&c.kind.as_str())||c.name.is_empty()||c.name.len()>256||c.name.chars().any(char::is_control)
        ||c.token.trim()!=c.token||c.token.is_empty()||c.token.len()>4096||!c.token.bytes().all(|b|b>=33&&b<=126){
        return Err("Hesap kaydı biçimi geçersiz.".into());
    }Ok(())
}
fn key(c:&Credential)->String{format!("{:x}",Sha256::digest(format!("{}:{}",c.kind,c.user_id).as_bytes()))}
fn key_valid(key:&str)->bool{key.len()==64&&key.bytes().all(|b|b.is_ascii_hexdigit())}
fn crypt(bytes:&[u8],encrypt:bool)->Result<Vec<u8>,String>{
    protect(bytes,encrypt,b"DiscordAsistanStudio.AccountVault.v1")
}
pub(crate) fn wipe(bytes: &mut [u8]) {
    for byte in bytes { unsafe { std::ptr::write_volatile(byte, 0); } }
}
#[cfg(windows)]
pub(crate) fn protect(bytes:&[u8],encrypt:bool,entropy_bytes:&[u8])->Result<Vec<u8>,String>{
    use windows_sys::Win32::{Foundation::LocalFree,Security::Cryptography::{CryptProtectData,CryptUnprotectData,CRYPT_INTEGER_BLOB,CRYPTPROTECT_UI_FORBIDDEN}};
    if bytes.is_empty()||bytes.len()>16384{return Err("Şifreli hesap kaydı boyutu geçersiz.".into());}
    let input=CRYPT_INTEGER_BLOB{cbData:bytes.len() as u32,pbData:bytes.as_ptr() as *mut u8};
    let entropy=CRYPT_INTEGER_BLOB{cbData:entropy_bytes.len() as u32,pbData:entropy_bytes.as_ptr() as *mut u8};
    let mut output=CRYPT_INTEGER_BLOB{cbData:0,pbData:std::ptr::null_mut()};
    unsafe{
        let ok=if encrypt{CryptProtectData(&input,std::ptr::null(),&entropy,std::ptr::null(),std::ptr::null(),CRYPTPROTECT_UI_FORBIDDEN,&mut output)}
            else{CryptUnprotectData(&input,std::ptr::null_mut(),&entropy,std::ptr::null(),std::ptr::null(),CRYPTPROTECT_UI_FORBIDDEN,&mut output)};
        if ok==0{return Err("Windows bu hesap kaydını şifreleyemedi veya çözemedi. Aynı Windows kullanıcı profilini kullan.".into());}
        let result=std::slice::from_raw_parts(output.pbData,output.cbData as usize).to_vec();
        // Clear the native allocation before releasing it.
        for i in 0..output.cbData as usize{std::ptr::write_volatile(output.pbData.add(i),0);}
        LocalFree(output.pbData as *mut _);
        Ok(result)
    }
}
#[cfg(not(windows))]
pub(crate) fn protect(_:&[u8],_:bool,_:&[u8])->Result<Vec<u8>,String>{Err("Şifreli yerel kayıt Windows sürümünde kullanılabilir.".into())}
fn directory(app:&tauri::AppHandle)->Result<PathBuf,String>{
    let dir=app.path().app_data_dir().map_err(|_|"Uygulama veri dizini bulunamadı.")?.join("accounts-v1");
    fs::create_dir_all(&dir).map_err(|_|"Hesap kasası oluşturulamadı.")?;Ok(dir)
}
fn guard(dir:&Path)->Result<fs::File,String>{
    let file=fs::OpenOptions::new().read(true).write(true).create(true).truncate(false).open(dir.join("vault.lock")).map_err(|_|"Hesap kasası kilidi açılamadı.")?;
    file.try_lock().map_err(|_|"Hesap kasası başka bir pencerede kullanılıyor.")?;Ok(file)
}
fn read(dir:&Path,key_value:&str)->Result<Credential,String>{
    if !key_valid(key_value){return Err("Hesap kayıt kimliği geçersiz.".into());}
    let path=dir.join(format!("{key_value}.dat"));
    if fs::metadata(&path).map_err(|_|"Kayıtlı hesap bulunamadı.")?.len()>16384{return Err("Hesap kaydı boyutu geçersiz.".into());}
    let bytes=fs::read(path).map_err(|_|"Hesap kaydı okunamadı.")?;
    let mut plain=crypt(&bytes,false)?;
    let parsed=serde_json::from_slice::<Credential>(&plain);
    wipe(&mut plain);
    let c=parsed.map_err(|_|"Hesap kaydı çözüldü ancak biçimi geçersiz.")?;validate(&c)?;
    if key(&c)!=key_value{return Err("Hesap kaydı kimliği eşleşmiyor.".into());}Ok(c)
}
fn write(dir:&Path,c:&Credential)->Result<(),String>{
    use std::io::Write;
    validate(c)?;let target=dir.join(format!("{}.dat",key(c)));
    if !target.exists() && fs::read_dir(dir).map_err(|_|"Hesap kasası okunamadı.")?.filter_map(Result::ok).filter(|e|e.path().extension().is_some_and(|x|x=="dat")).count()>=20{return Err("En fazla 20 kayıtlı hesap tutulabilir.".into());}
    let mut plain=serde_json::to_vec(c).map_err(|_|"Hesap kaydı hazırlanamadı.")?;
    let protected=crypt(&plain,true);
    wipe(&mut plain);
    let bytes=protected?;
    let temp=dir.join(format!("account-{}.tmp",SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos()));
    let mut file=fs::OpenOptions::new().write(true).create_new(true).open(&temp).map_err(|_|"Şifreli hesap dosyası oluşturulamadı.")?;
    let result=file.write_all(&bytes).and_then(|_|file.sync_all());drop(file);
    if result.is_err(){let _=fs::remove_file(&temp);return Err("Şifreli hesap kaydı yazılamadı.".into());}
    if fs::rename(&temp,&target).is_err(){let _=fs::remove_file(&temp);return Err("Şifreli hesap kaydı değiştirilemedi.".into());}Ok(())
}
#[tauri::command]
pub async fn vault_list(app:tauri::AppHandle,state:tauri::State<'_,Vault>)->Result<Vec<Profile>,String>{
    let _guard=state.0.lock().await;let dir=directory(&app)?;let _file=guard(&dir)?;
    let mut profiles=vec![];
    for entry in fs::read_dir(&dir).map_err(|_|"Hesap kasası okunamadı.")?.filter_map(Result::ok){
        let path=entry.path();if path.extension().is_none_or(|e|e!="dat"){continue;}
        let Some(k)=path.file_stem().and_then(|s|s.to_str()).filter(|k|key_valid(k))else{continue;};
        let profile=match read(&dir,k){Ok(c)=>Profile{key:k.into(),user_id:c.user_id,name:c.name,kind:c.kind,unavailable:false},Err(_)=>Profile{key:k.into(),user_id:String::new(),name:"Okunamayan hesap kaydı".into(),kind:"user".into(),unavailable:true}};
        profiles.push(profile);if profiles.len()>100{return Err("Hesap kasası kayıt sınırını aşıyor.".into());}
    }
    profiles.sort_by(|a,b|a.name.cmp(&b.name));Ok(profiles)
}
#[tauri::command]
pub async fn vault_save(app:tauri::AppHandle,credential:Credential,state:tauri::State<'_,Vault>)->Result<(),String>{
    let _guard=state.0.lock().await;let dir=directory(&app)?;let _file=guard(&dir)?;write(&dir,&credential)
}
#[tauri::command]
pub async fn vault_open(app:tauri::AppHandle,key:String,state:tauri::State<'_,Vault>)->Result<Credential,String>{
    let _guard=state.0.lock().await;let dir=directory(&app)?;let _file=guard(&dir)?;read(&dir,&key)
}
#[tauri::command]
pub async fn vault_remove(app:tauri::AppHandle,key:String,state:tauri::State<'_,Vault>)->Result<(),String>{
    let _guard=state.0.lock().await;let dir=directory(&app)?;let _file=guard(&dir)?;
    if !key_valid(&key){return Err("Hesap kayıt kimliği geçersiz.".into());}
    fs::remove_file(dir.join(format!("{key}.dat"))).map_err(|_|"Hesap kaydı silinemedi.".into())
}
#[cfg(all(test,windows))]
mod tests{
    use super::*;
    #[test]
    fn dpapi_roundtrip_and_corruption_detection(){
        let plain=b"test-only-not-a-real-token";let encrypted=crypt(plain,true).unwrap();
        assert!(!encrypted.windows(plain.len()).any(|w|w==plain));assert_eq!(crypt(&encrypted,false).unwrap(),plain);
        let mut bad=encrypted;let last=bad.len()-1;bad[last]^=1;assert!(crypt(&bad,false).is_err());
    }
    #[test]
    fn encrypted_store_updates_without_plaintext_and_binds_identity(){
        let dir=std::env::temp_dir().join(format!("studio-vault-test-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir(&dir).unwrap();let mut c=Credential{user_id:"123".into(),name:"Fixture".into(),kind:"user".into(),token:"test-only-secret-value".into()};
        write(&dir,&c).unwrap();let bytes=fs::read(dir.join(format!("{}.dat",key(&c)))).unwrap();assert!(!String::from_utf8_lossy(&bytes).contains(&c.token));
        assert_eq!(read(&dir,&key(&c)).unwrap().token,c.token);c.token="updated-test-only-token".into();write(&dir,&c).unwrap();assert_eq!(read(&dir,&key(&c)).unwrap().token,c.token);
        let other="b".repeat(64);fs::copy(dir.join(format!("{}.dat",key(&c))),dir.join(format!("{other}.dat"))).unwrap();assert!(read(&dir,&other).is_err());
        assert!(read(&dir,"../escape").is_err());fs::remove_dir_all(dir).unwrap();
    }
}
