use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    io::{Read, Write},
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
#[derive(Clone, Deserialize, Serialize, PartialEq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Setup,
    Update,
    Clone,
    Dependencies,
    Build,
    LoginPlugin,
    AddPlugin,
    AddPlugins,
    RemovePlugin,
    RestorePlugin,
    Inject,
    InjectBranch,
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PluginFile {
    path: String,
    text: String,
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    #[serde(default)]
    login_plugin: bool,
    #[serde(default)]
    channel: Option<String>,
    root: String,
    variant: String,
    action: Action,
    plugin: Option<String>,
    files: Option<Vec<PluginFile>>,
    restore: Option<String>,
    batch: Option<Vec<PluginBatch>>,
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PluginBatch {
    name: String,
    files: Vec<PluginFile>,
}
fn validate_batch(batch: &[PluginBatch], existing: &[String]) -> Result<usize, String> {
    if batch.is_empty() || batch.len() > 30 {
        return Err("1–30 eklenti seç.".into());
    }
    let mut names = std::collections::HashSet::new();
    let mut bytes = 0;
    let mut count = 0;
    for p in batch {
        name(&p.name)?;
        if !names.insert(p.name.to_ascii_lowercase())
            || existing.iter().any(|n| n.eq_ignore_ascii_case(&p.name))
        {
            return Err("Aynı adlı eklenti var; kaynaklar korunur.".into());
        }
        bytes += files(&p.files)?;
        count += p.files.len();
    }
    if bytes > 32 * 1024 * 1024 || count > 2000 {
        return Err("Toplu kaynak 32 MB / 2.000 dosya sınırını aşıyor.".into());
    }
    Ok(bytes)
}
#[derive(Clone, Serialize)]
pub struct Plan {
    ticket: String,
    root: String,
    variant: String,
    action: Action,
    hash: String,
    commands: Vec<String>,
    plugins: Vec<String>,
    files: usize,
    bytes: usize,
    script: String,
    node: String,
    pnpm: String,
    git: String,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Artifact {
    name: String,
    sha256: String,
    bytes: u64,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Receipt {
    id: String,
    root: String,
    variant: String,
    action: Action,
    plugin: Option<String>,
    state: String,
    phase: String,
    logs: Vec<String>,
    message: String,
    backup: Option<String>,
    artifacts: Vec<Artifact>,
}
struct Prepared {
    request: Request,
    plan: Plan,
    at: Instant,
    tools: Tools,
}
#[derive(Clone)]
struct Tools {
    node: PathBuf,
    pnpm: PathBuf,
    pnpm_node: bool,
    git: PathBuf,
    installer: Option<(PathBuf, String)>,
}
struct Job {
    receipt: Mutex<Receipt>,
    cancel: AtomicBool,
    path: PathBuf,
}
#[derive(Default)]
struct State {
    prepared: HashMap<String, Prepared>,
    active: Option<Arc<Job>>,
}
#[derive(Default)]
pub struct SourceBuild(Mutex<State>);
fn stamp() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
        .to_string()
}
fn err() -> String {
    "Kaynak yolu, dosya veya işlem kapsamı geçersiz.".into()
}
fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn plain(path: &Path) -> Result<fs::Metadata, String> {
    let m = fs::symlink_metadata(path).map_err(|_| err())?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if m.file_attributes() & 0x400 != 0 {
            return Err("Bağlantı/junction içeren kaynak kullanılamaz.".into());
        }
    }
    if m.file_type().is_symlink() {
        return Err(err());
    }
    Ok(m)
}
fn absolute(value: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(value);
    if value.len() > 240
        || !p.is_absolute()
        || value.starts_with("\\\\")
        || p.components()
            .any(|c| matches!(c, Component::ParentDir | Component::CurDir))
    {
        return Err(err());
    }
    let mut current = p.as_path();
    while !current.exists() {
        current = current.parent().ok_or_else(err)?;
    }
    for a in current.ancestors() {
        plain(a)?;
    }
    Ok(p)
}
fn safe_mkdir(path: &Path, root: &Path) -> Result<(), String> {
    if !path.starts_with(root) {
        return Err(err());
    }
    for p in path.ancestors().take_while(|p| p.starts_with(root)) {
        if p.exists() {
            plain(p)?;
        }
    }
    fs::create_dir_all(path).map_err(|_| err())?;
    for p in path.ancestors().take_while(|p| p.starts_with(root)) {
        plain(p)?;
    }
    Ok(())
}
fn bounded(path: &Path, max: u64) -> Result<Vec<u8>, String> {
    let m = plain(path)?;
    if !m.is_file() || m.len() > max {
        return Err("Kaynak dosyası boyut/tür sınırını aşıyor.".into());
    }
    fs::read(path).map_err(|_| err())
}
fn name(value: &str) -> Result<(), String> {
    if !regex::Regex::new(r"^[A-Za-z][A-Za-z0-9_-]{0,63}$")
        .unwrap()
        .is_match(value)
        || [
            "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7",
            "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
        ]
        .contains(&value.to_ascii_uppercase().as_str())
    {
        return Err("Eklenti adı geçersiz.".into());
    }
    Ok(())
}
fn relative(value: &str) -> Result<PathBuf, String> {
    if value.len() > 180 || value.contains(['\\', ':']) || value.split('/').count() > 8 {
        return Err(err());
    }
    for part in value.split('/') {
        if part.is_empty()
            || part.starts_with('.')
            || part.ends_with(['.', ' '])
            || part.contains(['<', '>', '|', '"', '?', '*'])
            || part.chars().any(|c| c.is_control())
        {
            return Err(err());
        }
        name(part.split('.').next().unwrap_or(""))?;
    }
    let p = PathBuf::from(value);
    if ![
        "ts", "tsx", "js", "jsx", "json", "css", "scss", "md", "txt", "svg",
    ]
    .contains(&p.extension().and_then(|s| s.to_str()).unwrap_or(""))
    {
        return Err("Eklenti yalnız metin kaynak dosyaları içerebilir.".into());
    }
    Ok(p)
}
fn files(files: &[PluginFile]) -> Result<usize, String> {
    if files.is_empty() || files.len() > 200 {
        return Err("1–200 eklenti dosyası seç.".into());
    }
    let mut seen = std::collections::HashSet::new();
    let mut size = 0;
    for f in files {
        relative(&f.path)?;
        if !seen.insert(f.path.to_ascii_lowercase()) || f.text.len() > 2 * 1024 * 1024 {
            return Err("Yinelenen veya çok büyük eklenti dosyası.".into());
        }
        size += f.text.len();
    }
    if size > 8 * 1024 * 1024
        || !files
            .iter()
            .any(|f| f.path == "index.ts" || f.path == "index.tsx")
    {
        return Err("Eklenti index.ts/index.tsx içermeli ve toplam 8 MB altında olmalı.".into());
    }
    Ok(size)
}
fn tree(
    path: &Path,
    h: &mut Sha256,
    count: &mut usize,
    size: &mut u64,
    depth: usize,
) -> Result<(), String> {
    if depth > 32 {
        return Err(err());
    }
    let m = plain(path)?;
    if m.is_dir() {
        h.update(b"directory");
        let mut entries = fs::read_dir(path)
            .map_err(|_| err())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| err())?;
        entries.sort_by_key(|e| e.file_name());
        for e in entries {
            if e.file_name() == "node_modules" || e.file_name() == ".git" {
                continue;
            }
            let filename = e.file_name();
            let filename = filename.to_str().ok_or_else(err)?;
            h.update((filename.len() as u64).to_le_bytes());
            h.update(filename.as_bytes());
            tree(&e.path(), h, count, size, depth + 1)?;
        }
    } else if m.is_file() {
        *count += 1;
        *size += m.len();
        if *count > 50000 || *size > 256 * 1024 * 1024 || m.len() > 16 * 1024 * 1024 {
            return Err("Kaynak incelemesi 50.000 dosya / 256 MB sınırını aşıyor.".into());
        }
        h.update(b"file");
        h.update(m.len().to_le_bytes());
        h.update(bounded(path, 16 * 1024 * 1024)?);
    } else {
        return Err(err());
    }
    Ok(())
}
fn tree_hash(path: &Path) -> Result<String, String> {
    let mut h = Sha256::new();
    tree(path, &mut h, &mut 0, &mut 0, 0)?;
    Ok(format!("{:x}", h.finalize()))
}
fn plugins(root: &Path) -> Result<Vec<String>, String> {
    let p = root.join("src/userplugins");
    if !p.exists() {
        return Ok(vec![]);
    }
    plain(&p)?;
    let mut out = vec![];
    for e in fs::read_dir(p).map_err(|_| err())? {
        let p = e.map_err(|_| err())?.path();
        let m = plain(&p)?;
        let n = if m.is_dir() {
            p.file_name()
        } else if matches!(p.extension().and_then(|s| s.to_str()), Some("ts" | "tsx")) {
            p.file_stem()
        } else {
            continue;
        };
        let n = n.and_then(|n| n.to_str()).ok_or_else(err)?;
        name(n)?;
        out.push(n.to_string());
    }
    out.sort();
    out.dedup();
    Ok(out)
}
fn plugin_path(root: &Path, n: &str) -> Result<PathBuf, String> {
    name(n)?;
    let paths = [
        root.join("src/userplugins").join(n),
        root.join("src/userplugins").join(format!("{n}.ts")),
        root.join("src/userplugins").join(format!("{n}.tsx")),
    ];
    let found: Vec<_> = paths.into_iter().filter(|p| p.exists()).collect();
    if found.len() != 1 {
        return Err("Eklenti bulunamadı veya aynı adlı birden fazla kaynak var.".into());
    }
    plain(&found[0])?;
    Ok(found[0].clone())
}
fn package(root: &Path, variant: &str) -> Result<Value, String> {
    if !["vencord", "equicord"].contains(&variant) {
        return Err(err());
    }
    let value: Value =
        serde_json::from_slice(&bounded(&root.join("package.json"), 2 * 1024 * 1024)?)
            .map_err(|_| err())?;
    if value["name"] != variant
        || !root.join("scripts/build/build.mjs").is_file()
        || !root.join("src").is_dir()
        || !root.join("pnpm-lock.yaml").is_file()
    {
        return Err("Seçili kaynak Vencord/Equicord yapısıyla eşleşmiyor.".into());
    }
    Ok(value)
}
fn artifacts(root: &Path, variant: &str) -> Result<Vec<Artifact>, String> {
    let base = if variant == "equicord" && root.join("dist/desktop").is_dir() {
        root.join("dist/desktop")
    } else {
        root.join("dist")
    };
    plain(&base)?;
    let mut out = vec![];
    for n in ["patcher.js", "renderer.js", "preload.js"] {
        let bytes = bounded(&base.join(n), 64 * 1024 * 1024)?;
        if bytes.is_empty() {
            return Err("Derleme çıktısı boş.".into());
        }
        out.push(Artifact {
            name: base
                .join(n)
                .strip_prefix(root)
                .map_err(|_| err())?
                .to_string_lossy()
                .into_owned(),
            sha256: hash(&bytes),
            bytes: bytes.len() as u64,
        });
    }
    Ok(out)
}
fn fingerprint(req: &Request) -> Result<String, String> {
    let root = absolute(&req.root)?;
    if req.action == Action::Setup && root.exists() {
        package(&root, &req.variant)?;
    } else if matches!(req.action, Action::Clone | Action::Setup) {
        if root.exists()
            || !root.parent().is_some_and(Path::is_dir)
            || !["vencord", "equicord"].contains(&req.variant.as_str())
        {
            return Err(
                "Klon için mevcut bir üst dizin ve kullanılmayan tam hedef yol seç.".into(),
            );
        }
        return Ok(hash(format!("{}:{}", req.root, req.variant).as_bytes()));
    }
    package(&root, &req.variant)?;
    let mut h = Sha256::new();
    let (mut count, mut size) = (0, 0);
    for n in [
        "package.json",
        "pnpm-lock.yaml",
        "pnpm-workspace.yaml",
        "tsconfig.json",
        "src",
        "scripts",
        "packages",
    ] {
        let p = root.join(n);
        if p.exists() {
            h.update(n.as_bytes());
            tree(&p, &mut h, &mut count, &mut size, 0)?;
        }
    }
    if req.action == Action::RestorePlugin {
        let restore = req
            .restore
            .as_deref()
            .filter(|s| !s.is_empty() && s.len() <= 40 && s.bytes().all(|b| b.is_ascii_digit()))
            .ok_or_else(err)?;
        let backup = root
            .join(".studio-source")
            .join(restore)
            .join("removed-plugin");
        for p in backup.ancestors().take_while(|p| p.starts_with(&root)) {
            plain(p)?;
        }
        h.update(b"restore-source");
        tree(&backup, &mut h, &mut count, &mut size, 0)?;
    }
    if matches!(req.action, Action::Inject | Action::InjectBranch) {
        let outputs=artifacts(&root, &req.variant).map_err(|error| if req.action==Action::InjectBranch {"Kaynak bulundu ancak derleme çıktıları eksik. Önce Özel derleme bölümünden kaynağı derle.".to_string()} else {error})?;
        for a in outputs {
            h.update(a.sha256.as_bytes());
        }
    }
    Ok(format!("{:x}", h.finalize()))
}
fn tool_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Registry::*;
        for (key, subkey) in [(HKEY_CURRENT_USER, "Environment"), (HKEY_LOCAL_MACHINE, "SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment")] {
            let key_name: Vec<u16> = subkey.encode_utf16().chain(Some(0)).collect();
            let value_name: Vec<u16> = "Path".encode_utf16().chain(Some(0)).collect();
            let mut data = vec![0u16; 32768]; let mut len = (data.len() * 2) as u32;
            if RegGetValueW(key, key_name.as_ptr(), value_name.as_ptr(), RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ, std::ptr::null_mut(), data.as_mut_ptr() as _, &mut len) == 0 {
                let text = String::from_utf16_lossy(&data[..(len as usize / 2).saturating_sub(1)]);
                dirs.extend(std::env::split_paths(text.trim_end_matches('\0')));
            }
        }
    }
    for (key, suffix) in [("ProgramFiles", "nodejs"), ("ProgramFiles", "Git/cmd"), ("LOCALAPPDATA", "Programs/Git/cmd"), ("LOCALAPPDATA", "Programs/nodejs"), ("LOCALAPPDATA", "pnpm"), ("LOCALAPPDATA", "Microsoft/WindowsApps"), ("APPDATA", "npm"), ("PNPM_HOME", "")] {
        if let Some(base) = std::env::var_os(key) { dirs.push(PathBuf::from(base).join(suffix)); }
    }
    dirs.retain(|p| p.is_absolute() && !p.to_string_lossy().contains('\0')); dirs.dedup(); dirs
}
fn locate(n: &str) -> Option<PathBuf> {
    tool_dirs().into_iter()
        .map(|p| p.join(n))
        .find(|p| p.is_file())
}
fn tools() -> Tools {
    let node = locate("node.exe").unwrap_or_default();
    let git = locate("git.exe").unwrap_or_default();
    if let Some(p) = locate("pnpm.exe") {
        return Tools {
            node,
            pnpm: p,
            pnpm_node: false,
            git,
            installer: None,
        };
    }
    let mut dirs = tool_dirs();
    if let Some(p) = node.parent() {
        dirs.push(p.into());
    }
    for dir in dirs {
        for rel in [
            "node_modules/pnpm/bin/pnpm.cjs",
            "node_modules/corepack/dist/pnpm.js",
            "pnpm.cjs",
        ] {
            let p = dir.join(rel);
            if p.is_file() {
                return Tools {
                    node,
                    pnpm: p,
                    pnpm_node: true,
                    git,
                    installer: None,
                };
            }
        }
        let shim = dir.join("pnpm.cmd");
        if let Ok(s) = fs::read_to_string(shim) {
            if let Some(c) = regex::Regex::new(r#"(?i)"%~dp0([^"\r\n]+pnpm\.exe)""#)
                .unwrap()
                .captures(&s)
            {
                if let Ok(p) = dir.join(&c[1]).canonicalize() {
                    if p.is_file() {
                        return Tools {
                            node,
                            pnpm: p,
                            pnpm_node: false,
                            git,
                            installer: None,
                        };
                    }
                }
            }
        }
    }
    Tools {
        node,
        pnpm: PathBuf::new(),
        pnpm_node: false,
        git,
        installer: None,
    }
}
fn configure(c: &mut Command) {
    c.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env_clear();
    for k in [
        "PATH",
        "SystemRoot",
        "WINDIR",
        "TEMP",
        "TMP",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "ComSpec",
        "PATHEXT",
        "SystemDrive",
        "USERNAME",
        "PROCESSOR_ARCHITECTURE",
        "PNPM_HOME",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "HTTPS_PROXY",
        "HTTP_PROXY",
        "NO_PROXY",
        "NODE_EXTRA_CA_CERTS",
        "SSL_CERT_FILE",
    ] {
        if let Some(v) = std::env::var_os(k) {
            c.env(k, v);
        }
    }
    c.env("CI", "1")
        .env("PATH", std::env::join_paths(tool_dirs()).unwrap_or_default())
        .env("COREPACK_ENABLE_DOWNLOAD_PROMPT", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_CONFIG_GLOBAL", "NUL")
        .env("GIT_CONFIG_NOSYSTEM", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000);
    }
}
fn bootstrap_tools(job: &Arc<Job>, root: Option<&Path>, need_git: bool) -> Result<Tools, String> {
    phase(job, "Git aletleri ve Node.js kontrol ediliyor");
    let mut command = Command::new(PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into())).join("System32/WindowsPowerShell/v1.0/powershell.exe"));
    configure(&mut command);
    command.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", include_str!("bootstrap-source.ps1")]);
    command.env("STUDIO_NEED_GIT", if need_git { "1" } else { "0" });
    if let Some(root) = root {
        let manifest: Value = serde_json::from_slice(&bounded(&root.join("package.json"), 2 * 1024 * 1024)?).map_err(|_| err())?;
        let version = manifest["packageManager"].as_str().and_then(|s| s.strip_prefix("pnpm@")).and_then(|s| s.split('+').next()).filter(|s| regex::Regex::new(r"^\d+\.\d+\.\d+$").unwrap().is_match(s)).ok_or("Kaynağın pnpm sürümü belirlenemedi.")?;
        command.env("STUDIO_PNPM_VERSION", version);
    }
    process(command, job)?;
    let mut found = tools();
    // Prefer the exact repository version installed above over an older PATH shim.
    if root.is_some() {
        let pnpm = PathBuf::from(std::env::var_os("APPDATA").ok_or_else(err)?).join("npm/node_modules/pnpm/bin/pnpm.cjs");
        if pnpm.is_file() { found.pnpm = pnpm; found.pnpm_node = true; }
    }
    if !found.node.is_file() || need_git && !found.git.is_file() || root.is_some() && !found.pnpm.is_file() { return Err("Gerekli araç kurulamadı. İşlem günlüğünü inceleyip yeniden dene.".into()); }
    Ok(found)
}
fn pnpm(t: &Tools, args: &[&str], root: &Path) -> Result<Command, String> {
    if t.pnpm.as_os_str().is_empty() || t.pnpm_node && t.node.as_os_str().is_empty() {
        return Err("pnpm ve Node.js bulunamadı. PATH kurulumunu kontrol et.".into());
    }
    let mut c = if t.pnpm_node {
        let mut c = Command::new(&t.node);
        c.arg(&t.pnpm);
        c
    } else {
        Command::new(&t.pnpm)
    };
    c.args(args).current_dir(root);
    configure(&mut c);
    Ok(c)
}
fn branch_inject_command(tools: &Tools, root: &Path, variant: &str, channel: &str) -> Result<Command, String> {
    if !matches!(channel, "stable" | "ptb" | "canary") { return Err("Discord sürümünü Stable, PTB veya Canary olarak seç.".into()); }
    let manifest=package(root,variant)?;
    if manifest["scripts"]["inject"].as_str().is_none_or(|script|script.is_empty()) { return Err("Kaynakta inject betiği bulunamadı.".into()); }
    artifacts(root,variant).map_err(|_| "Kaynak bulundu ancak derleme çıktıları eksik. Önce Özel derleme bölümünden kaynağı derle.".to_string())?;
    let mut command=pnpm(tools,&["inject","-branch",channel],root)?;
    if variant=="equicord" {command.env("EQUICORD_USER_DATA_DIR",root).env("EQUICORD_DIRECTORY",root.join("dist/desktop")).env("EQUICORD_DEV_INSTALL","1");}
    else {command.env("VENCORD_USER_DATA_DIR",root).env("VENCORD_DEV_INSTALL","1");}
    Ok(command)
}
fn folder(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let p = app
        .path()
        .app_data_dir()
        .map_err(|_| err())?
        .join("source-builds");
    fs::create_dir_all(&p).map_err(|_| err())?;
    Ok(p)
}
fn persist(job: &Job) {
    if let Ok(r) = job.receipt.lock() {
        persist_receipt(&job.path, &r);
    }
}
fn persist_receipt(path: &Path, receipt: &Receipt) {
    if let Ok(bytes) = serde_json::to_vec(receipt) {
        let temp = path.with_extension("tmp");
        if fs::write(&temp, bytes).is_ok() {
            let _ = fs::rename(temp, path);
        }
    }
}
fn log(job: &Job, text: &str) {
    if let Ok(mut r) = job.receipt.lock() {
        r.logs.push(text.chars().take(2000).collect());
        while r.logs.len() > 1000 || r.logs.iter().map(String::len).sum::<usize>() > 256 * 1024 {
            r.logs.remove(0);
        }
    }
}
fn phase(job: &Job, s: &str) {
    if let Ok(mut r) = job.receipt.lock() {
        r.phase = s.into();
    }
    persist(job);
}
#[cfg(windows)]
struct ProcessTree(windows_sys::Win32::Foundation::HANDLE);
#[cfg(windows)]
impl ProcessTree {
    fn attach(child: &std::process::Child) -> Result<Self, String> {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::{Foundation::CloseHandle, System::JobObjects::*};
        unsafe {
            let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if handle.is_null() {
                return Err("Alt süreç koruması oluşturulamadı.".into());
            }
            let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                &limits as *const _ as *const _,
                std::mem::size_of_val(&limits) as u32,
            ) == 0
                || AssignProcessToJobObject(handle, child.as_raw_handle() as _) == 0
            {
                CloseHandle(handle);
                return Err("Alt süreç koruması atanamadı.".into());
            }
            Ok(Self(handle))
        }
    }
}
#[cfg(windows)]
impl Drop for ProcessTree {
    fn drop(&mut self) {
        unsafe {
            windows_sys::Win32::Foundation::CloseHandle(self.0);
        }
    }
}
fn capture(mut input: impl Read + Send + 'static, job: Arc<Job>) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        loop {
            match input.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => log(&job, &String::from_utf8_lossy(&buf[..n])),
            }
        }
    })
}
fn process(mut command: Command, job: &Arc<Job>) -> Result<(), String> {
    if job.cancel.load(Ordering::Relaxed) {
        return Err("Durduruldu.".into());
    }
    let mut child = command.spawn().map_err(|error| {
        format!("Derleme aracı başlatılamadı. Node.js, pnpm veya Git kurulumunu kontrol et. Windows: {error}")
    })?;
    #[cfg(windows)]
    let guard = match ProcessTree::attach(&child) {
        Ok(g) => g,
        Err(e) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(e);
        }
    };
    let out = capture(child.stdout.take().ok_or_else(err)?, job.clone());
    let error = capture(child.stderr.take().ok_or_else(err)?, job.clone());
    let start = Instant::now();
    let result = loop {
        if job.cancel.load(Ordering::Relaxed)
            || start.elapsed()
                > Duration::from_secs(if job.receipt.lock().unwrap().variant == "plugin" {
                    90
                } else {
                    1200
                })
        {
            let _ = child.kill();
            let _ = child.wait();
            break Err(if job.cancel.load(Ordering::Relaxed) {
                "Durduruldu."
            } else {
                "İşlem 20 dakika sınırını aştı."
            }
            .into());
        }
        match child.try_wait() {
            Ok(Some(s)) => {
                break if s.success() {
                    Ok(())
                } else {
                    Err(format!("Araç çıkış kodu: {}", s.code().unwrap_or(-1)))
                }
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(_) => {
                let _ = child.kill();
                break Err("Alt süreç sonucu okunamadı.".into());
            }
        }
    };
    #[cfg(windows)]
    drop(guard);
    let _ = out.join();
    let _ = error.join();
    result
}
fn load_receipt(dir: &Path, id: &str) -> Result<Receipt, String> {
    if id.is_empty() || id.len() > 40 || !id.bytes().all(|b| b.is_ascii_digit()) {
        return Err(err());
    }
    serde_json::from_slice(&bounded(&dir.join(format!("{id}.json")), 1024 * 1024)?)
        .map_err(|_| err())
}
struct Changes {
    plugin: Option<(PathBuf, PathBuf, String)>,
    batch: Vec<(PathBuf, PathBuf, String)>,
    old_dist: Option<PathBuf>,
    dist_started: bool,
}
fn move_safe(from: &Path, to: &Path, root: &Path) -> Result<(), String> {
    if !from.starts_with(root) || !to.starts_with(root) || to.exists() {
        return Err("Geri alma hedefi dolu veya kapsam dışında; dosyalar korundu.".into());
    }
    plain(from)?;
    if let Some(parent) = to.parent() {
        safe_mkdir(parent, root)?;
    }
    fs::rename(from, to).map_err(|error| format!(
        "Kaynak taşınamadı: {} → {}. Windows: {error}. Dosyayı kullanan Discord veya kaynak klasöründeki diğer işlemleri kapatıp yeniden dene. Kurtarma klasörü: {}",
        from.display(), to.display(), root.join(".studio-source").display()
    ))
}
fn prepare_build_client(
    request: &Request,
    restart_clients: &mut Vec<String>,
    source_clients: &[String],
    mut close: impl FnMut(&str) -> Result<(), String>,
) -> Result<(), String> {
    if request.action == Action::LoginPlugin || request.action == Action::Setup && request.channel.is_some() {
        let channel=request.channel.as_deref().ok_or("Discord sürümünü seç.")?;
        // A loaded source/ASAR can deny renaming dist on Windows. Close before
        // changing either the plugin or its output, and reopen after rollback too.
        let mut channels=vec![channel.to_string()];
        for other in source_clients {
            if !matches!(other.as_str(),"stable"|"ptb"|"canary") { return Err("Ortak kaynak istemci listesi geçersiz.".into()); }
            if !channels.contains(other) { channels.push(other.clone()); }
        }
        for channel in channels {
            restart_clients.push(channel.clone());
            close(&channel)?;
        }
    }
    Ok(())
}
fn rollback(root: &Path, stage: &Path, c: &Changes) -> Result<(), String> {
    if c.dist_started {
        safe_mkdir(&root.join("src/userplugins"), &root)?;
        let dist = root.join("dist");
        if dist.exists() {
            move_safe(&dist, &stage.join("failed-dist"), root)?;
        }
        if let Some(old) = &c.old_dist {
            move_safe(old, &dist, root)?;
        }
    }
    if let Some((from, to, expected)) = &c.plugin {
        if tree_hash(from)? != *expected {
            return Err("Eklenti derleme sırasında değişti. Otomatik geri alma yapılmadı; kurtarma klasörünü incele.".into());
        }
        move_safe(from, to, root)?;
    }
    for (from, to, expected) in c.batch.iter().rev() {
        if tree_hash(from)? != *expected {
            return Err(
                "Toplu eklenti derleme sırasında değişti; kurtarma klasörünü incele.".into(),
            );
        }
        move_safe(from, to, root)?;
    }
    Ok(())
}
fn worker(prepared: Prepared, job: Arc<Job>, records: PathBuf) {
    worker_inner(prepared, job, records, true)
}
fn worker_inner(prepared: Prepared, job: Arc<Job>, records: PathBuf, check_desktop: bool) {
    let req = prepared.request;
    let mut tools = prepared.tools;
    let with_login = req.action == Action::LoginPlugin || req.login_plugin;
    let root = PathBuf::from(&req.root);
    let existing_source = root.exists();
    let id = job.receipt.lock().unwrap().id.clone();
    let stage = root.join(".studio-source").join(&id);
    let mut changes = Changes {
        plugin: None,
        batch: vec![],
        old_dist: None,
        dist_started: false,
    };
    let mut restart_clients: Vec<String> = Vec::new();
    let mut previous_login: Vec<(PathBuf, PathBuf)> = vec![];
    let mut lock_file = None;
    let result = (|| -> Result<String, String> {
        if fingerprint(&req)? != prepared.plan.hash {
            return Err("Kaynak onaydan sonra değişti. Yeniden incele.".into());
        }
        if check_desktop && req.action != Action::Inject {
            let installer = tools.installer.clone();
            tools = bootstrap_tools(&job, if root.exists() { Some(&root) } else { None }, true)?;
            tools.installer = installer;
        }
        if matches!(req.action, Action::Clone | Action::Setup) && !root.exists() {
            if tools.git.as_os_str().is_empty() {
                return Err("Git PATH üzerinde bulunamadı.".into());
            }
            phase(&job, "Resmi kaynak klonlanıyor");
            let url = if req.variant == "vencord" {
                "https://github.com/Vendicated/Vencord.git"
            } else {
                "https://github.com/Equicord/Equicord.git"
            };
            let mut c = Command::new(&tools.git);
            c.args([
                "-c",
                "protocol.file.allow=never",
                "-c",
                "protocol.ext.allow=never",
                "-c",
                "core.hooksPath=NUL",
                "clone",
                "--depth",
                "1",
                "--single-branch",
                "--no-recurse-submodules",
                "--",
                url,
            ])
            .arg(&root)
            .current_dir(root.parent().ok_or_else(err)?);
            configure(&mut c);
            process(c, &job)?;
            package(&root, &req.variant)?;
            safe_mkdir(&root.join("src/userplugins"), &root)?;
            if req.action == Action::Clone {
            return Ok(
                "Resmi kaynak hazır. Bağımlılık ve derleme adımlarını ayrıca incele.".into(),
            );
            }
            if check_desktop { let installer = tools.installer.clone(); tools = bootstrap_tools(&job, Some(&root), true)?; tools.installer = installer; }
        }
        let f = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(root.join(".studio-build.lock"))
            .map_err(|_| err())?;
        f.try_lock()
            .map_err(|_| "Bu kaynak başka Studio işleminde açık.")?;
        lock_file = Some(f);
        if (req.action != Action::Setup || existing_source) && fingerprint(&req)? != prepared.plan.hash {
            return Err("Kaynak kilit alınırken değişti. Yeniden incele.".into());
        }
        if matches!(req.action, Action::Dependencies | Action::Setup | Action::LoginPlugin) {
            phase(&job, "Bağımlılıklar kuruluyor");
            process(
                pnpm(&tools, &["install", "--frozen-lockfile"], &root)?,
                &job,
            )?;
            if req.action == Action::Dependencies { return Ok("Bağımlılık komutu tamamlandı. Derlemeyi ayrıca başlat.".into()); }
        }
        if check_desktop && !matches!(req.action, Action::LoginPlugin | Action::Setup) {
            crate::vencord::discord_closed()?;
        }
        if req.action == Action::Update {
            let expected = if req.variant == "vencord" {
                "https://github.com/Vendicated/Vencord"
            } else {
                "https://github.com/Equicord/Equicord"
            };
            let mut inspect = Command::new(&tools.git);
            inspect.args(["-C", &req.root, "config", "--get", "remote.origin.url"]);
            configure(&mut inspect);
            let output = inspect.output().map_err(|_| "Kaynak deposu okunamadı.")?;
            if !output.status.success()
                || String::from_utf8_lossy(&output.stdout)
                    .trim()
                    .trim_end_matches(".git")
                    != expected
            {
                return Err("Güncelleme yalnız resmî kaynak deposunda yapılabilir. Mevcut kaynak korunuyor.".into());
            }
            phase(&job, "Resmî kaynak güncelleniyor");
            let mut c = Command::new(&tools.git);
            c.args([
                "-c",
                "core.hooksPath=NUL",
                "-c",
                "protocol.file.allow=never",
                "-c",
                "protocol.ext.allow=never",
                "pull",
                "--ff-only",
                "--no-rebase",
            ])
            .current_dir(&root);
            configure(&mut c);
            process(c, &job)?;
            package(&root, &req.variant)?;
            phase(&job, "Bağımlılıklar güncelleniyor");
            process(
                pnpm(&tools, &["install", "--frozen-lockfile"], &root)?,
                &job,
            )?;
        }
        if req.action == Action::InjectBranch {
            let channel=req.channel.as_deref().ok_or("Discord sürümünü seç.")?;
            if check_desktop && crate::client_tools::installed_modification(channel)? != "Tespit edilmedi" {
                return Err("Seçili Discord'da zaten bir mod algılandı. İstemci listesini yenile.".into());
            }
            phase(&job,&format!("pnpm inject -branch {channel} çalışıyor"));
            process(branch_inject_command(&tools,&root,&req.variant,channel)?,&job)?;
            if check_desktop {
                let expected=if req.variant=="equicord" {"Equicord"} else {"Vencord"};
                if crate::client_tools::installed_modification(channel)? != expected {
                    return Err("Inject komutu tamamlandı ancak seçili Discord'da kurulum doğrulanamadı. İşlem günlüğünü incele.".into());
                }
            }
            job.receipt.lock().unwrap().artifacts=artifacts(&root,&req.variant)?;
            return Ok(format!("{} kaynağı Discord {channel} sürümüne inject edildi.",req.variant));
        }
        if req.action == Action::Inject && req.channel.is_some() {
            install_selected(&req, &tools, &root, &job)?;
            return Ok("Özel kaynak seçili Discord sürümüne uygulandı.".into());
        }
        if req.action == Action::Inject {
            phase(&job, "Kaynak kurulum aracı");
            let (path, expected) = tools
                .installer
                .as_ref()
                .ok_or("Kurulum aracı hazırlanmadı.")?;
            if hash(&bounded(path, 32 * 1024 * 1024)?) != *expected {
                return Err("Kurulum aracı onaydan sonra değişti.".into());
            }
            let mut c = Command::new(path);
            configure(&mut c);
            c.stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            if req.variant == "vencord" {
                c.env("VENCORD_USER_DATA_DIR", &root)
                    .env("VENCORD_DEV_INSTALL", "1");
            } else {
                c.env("EQUICORD_USER_DATA_DIR", &root)
                    .env("EQUICORD_DIRECTORY", root.join("dist/desktop"))
                    .env("EQUICORD_DEV_INSTALL", "1");
            }
            c.spawn()
                .map_err(|_| "Kaynak kurulum penceresi açılamadı.")?;
            return Ok("Resmi kaynak kurulum penceresi açıldı. Discord hedefini orada seç; kurulumun tamamlandığı varsayılmadı.".into());
        }
        if check_desktop && (req.action == Action::LoginPlugin || req.action == Action::Setup && req.channel.is_some()) {
            let source_clients=crate::client_tools::running_source_clients(&root,&req.variant)?;
            prepare_build_client(&req, &mut restart_clients, &source_clients, |channel| {
                phase(&job, &format!("Derleme öncesi Discord {channel} kapatılıyor"));
                crate::client_tools::close_selected(channel)
            })?;
        }
        safe_mkdir(&stage, &root)?;
        if with_login {
            let target = root.join("src/userplugins/discordasistan");
            safe_mkdir(&root.join("src/userplugins"), &root)?;
            for entry in fs::read_dir(root.join("src/userplugins")).map_err(|_| err())? {
                let legacy = entry.map_err(|_| err())?.path();
                if legacy == target { continue; }
                let source_file = if legacy.is_dir() {legacy.join("index.tsx")} else {legacy.clone()};
                let Ok(bytes) = bounded(&source_file, 32 * 1024) else { continue; };
                let text = String::from_utf8_lossy(&bytes);
                if text.contains("name: \"DiscordAsistanLogin\"") && text.contains("127.0.0.1:48231") {
                    if legacy.is_dir() { verify_login_plugin(&legacy)?; }
                    else {
                        let bytes = bounded(&legacy, 32 * 1024)?;
                        let text = String::from_utf8_lossy(&bytes);
                        if !text.contains("name: \"DiscordAsistanLogin\"") || !text.contains("127.0.0.1:48231") { return Err("Eski giriş eklentisi doğrulanamadı; mevcut kaynak korundu.".into()); }
                    }
                    let old = stage.join("previous-aliases").join(legacy.file_name().ok_or_else(err)?);
                    move_safe(&legacy, &old, &root)?;
                    previous_login.push((old, legacy));
                }
            }
            let fresh = stage.join("new-login-plugin");
            safe_mkdir(&fresh, &root)?;
            fs::write(fresh.join("index.tsx"), include_str!("../../public/plugins/DiscordAsistanLogin/index.tsx")).map_err(|_| err())?;
            fs::write(fresh.join("native.ts"), include_str!("../../public/plugins/DiscordAsistanLogin/native.ts")).map_err(|_| err())?;
            let expected = tree_hash(&fresh)?;
            if target.exists() {
                verify_login_plugin(&target)?;
                let old = stage.join("previous-login-plugin");
                move_safe(&target, &old, &root)?;
                job.receipt.lock().unwrap().backup = Some(old.to_string_lossy().into_owned());
                previous_login.push((old, target.clone()));
            }
            phase(&job, "Giriş eklentisi kuruluyor");
            move_safe(&fresh, &target, &root)?;
            changes.plugin = Some((target, stage.join("failed-login-plugin"), expected));
        }
        if req.action == Action::AddPlugins {
            let batch = req.batch.as_deref().ok_or_else(err)?;
            validate_batch(batch, &plugins(&root)?)?;
            for item in batch {
                let target = root.join("src/userplugins").join(&item.name);
                let source = stage.join("batch").join(&item.name);
                safe_mkdir(&source, &root)?;
                for f in &item.files {
                    let p = source.join(relative(&f.path)?);
                    safe_mkdir(p.parent().ok_or_else(err)?, &root)?;
                    let mut output = fs::OpenOptions::new()
                        .create_new(true)
                        .write(true)
                        .open(p)
                        .map_err(|_| err())?;
                    output.write_all(f.text.as_bytes()).map_err(|_| err())?;
                }
                let expected = tree_hash(&source)?;
                move_safe(&source, &target, &root)?;
                changes.batch.push((target, source, expected));
            }
        }
        if req.action == Action::AddPlugin {
            let n = req.plugin.as_deref().ok_or_else(err)?;
            let target = root.join("src/userplugins").join(n);
            if target.exists()
                || root
                    .join("src/userplugins")
                    .join(format!("{n}.ts"))
                    .exists()
                || root
                    .join("src/userplugins")
                    .join(format!("{n}.tsx"))
                    .exists()
            {
                return Err("Aynı adlı eklenti var; mevcut kaynak korundu.".into());
            }
            let source = stage.join("new-plugin");
            safe_mkdir(&source, &root)?;
            for f in req.files.as_ref().ok_or_else(err)? {
                let p = source.join(relative(&f.path)?);
                safe_mkdir(p.parent().ok_or_else(err)?, &root)?;
                let mut out = fs::OpenOptions::new()
                    .create_new(true)
                    .write(true)
                    .open(p)
                    .map_err(|_| err())?;
                out.write_all(f.text.as_bytes()).map_err(|_| err())?;
            }
            let expected = tree_hash(&source)?;
            move_safe(&source, &target, &root)?;
            changes.plugin = Some((target, source, expected));
        }
        if req.action == Action::RemovePlugin {
            let target = plugin_path(&root, req.plugin.as_deref().ok_or_else(err)?)?;
            let backup = stage
                .join("removed-plugin")
                .join(target.file_name().ok_or_else(err)?);
            let expected = tree_hash(&target)?;
            move_safe(&target, &backup, &root)?;
            job.receipt.lock().unwrap().backup = Some(backup.to_string_lossy().into_owned());
            changes.plugin = Some((backup, target, expected));
        }
        if req.action == Action::RestorePlugin {
            let old = load_receipt(&records, req.restore.as_deref().ok_or_else(err)?)?;
            if old.root != req.root
                || old.variant != req.variant
                || old.action != Action::RemovePlugin
                || old.state != "succeeded"
            {
                return Err("Geri alma kaydı bu kaynağa ait değil.".into());
            }
            let backup = absolute(&old.backup.ok_or_else(err)?)?;
            let n = old.plugin.ok_or_else(err)?;
            name(&n)?;
            let filename = backup
                .file_name()
                .and_then(|s| s.to_str())
                .ok_or_else(err)?;
            if ![n.clone(), format!("{n}.ts"), format!("{n}.tsx")].contains(&filename.to_string()) {
                return Err(err());
            }
            let target = root.join("src/userplugins").join(filename);
            if backup
                != root
                    .join(".studio-source")
                    .join(req.restore.as_deref().ok_or_else(err)?)
                    .join("removed-plugin")
                    .join(filename)
            {
                return Err(err());
            }
            let expected = tree_hash(&backup)?;
            move_safe(&backup, &target, &root)?;
            changes.plugin = Some((target, backup, expected));
        }
        safe_mkdir(&root.join("src/userplugins"), &root)?;
        let dist = root.join("dist");
        if dist.exists() {
            plain(&dist)?;
            let old = stage.join("previous-dist");
            move_safe(&dist, &old, &root)?;
            changes.old_dist = Some(old);
        }
        changes.dist_started = true;
        phase(&job, "Kaynak derleniyor");
        process(pnpm(&tools, &["build", "--dev"], &root)?, &job)?;
        job.receipt.lock().unwrap().artifacts = artifacts(&root, &req.variant)?;
        if req.action == Action::LoginPlugin || req.action == Action::Setup && req.channel.is_some() {
            if check_desktop {
                phase(&job, "Discord kapanışı yeniden doğrulanıyor");
                for client in &restart_clients { crate::client_tools::close_selected(client)?; }
                // Reopen after rollback when apply/cancellation fails.
                let applied = (|| {
                    install_selected(&req, &tools, &root, &job)?;
                    if with_login {
                        phase(&job, "Giriş eklentisi etkinleştiriliyor");
                        enable_login_for_variant(&req.variant, &stage)?;
                    }
                    Ok::<(), String>(())
                })();
                applied?;
            }
            return Ok(if with_login {"Özel kaynak ve giriş eklentisi hazır. Eklenti etkinleştirildi ve seçili Discord yeniden başlatıldı. Bağlantı kur ile devam edebilirsin."} else {"Özel kaynak derlendi, seçili Discord’a uygulandı ve Discord yeniden başlatıldı."}.into());
        }
        Ok("Kaynak ve özel eklentiler derlendi. Çıktı özetleri kaydedildi; Discord kurulumunu ayrıca incele.".into())
    })();
    let mut failed = result.is_err();
    let mut message = match result {
        Ok(s) => s,
        Err(e) => e,
    };
    if failed && req.action != Action::Clone {
        if let Err(e) = rollback(&root, &stage, &changes) {
            message.push_str(&format!(" Geri alma uyarısı: {e}"));
        } else if changes.dist_started || changes.plugin.is_some() || !changes.batch.is_empty() {
            message.push_str(" Önceki etkin eklenti ve derleme çıktısı geri alındı.");
        }
    }
    if failed {
        for (old, target) in previous_login.into_iter().rev() {
            if !target.exists() {
                if let Err(error) = move_safe(&old, &target, &root) { message.push_str(&format!(" Eski giriş eklentisi geri alınamadı: {error}")); }
            }
        }
    }
    for channel in restart_clients {
        phase(&job, &format!("Discord {channel} yeniden açılıyor"));
        if let Err(error) = crate::client_tools::client_open(channel) {
            failed = true;
            message.push_str(&format!(" Discord otomatik açılamadı: {error}"));
        }
    }
    if let Ok(mut r) = job.receipt.lock() {
        r.state = if job.cancel.load(Ordering::Relaxed) {
            "cancelled"
        } else if failed {
            "failed"
        } else {
            "succeeded"
        }
        .into();
        r.phase = "Bitti".into();
        r.logs.push(message.clone());
        r.message = message;
        persist_receipt(&job.path, &r);
    }
    drop(lock_file);
}
fn install_selected(
    req: &Request,
    tools: &Tools,
    root: &Path,
    job: &Arc<Job>,
) -> Result<(), String> {
    let channel = req.channel.as_deref().ok_or("Discord sürümünü seç.")?;
    let target = crate::client_tools::source_target(channel)?;
    let (path, expected) = tools
        .installer
        .as_ref()
        .ok_or("Kurulum aracı hazırlanmadı.")?;
    if hash(&bounded(path, 32 * 1024 * 1024)?) != *expected {
        return Err("Kurulum aracı değişti.".into());
    }
    let mut c = Command::new(path);
    configure(&mut c);
    c.arg("-install").arg("-location").arg(target);
    if req.variant == "vencord" {
        c.env("VENCORD_USER_DATA_DIR", root)
            .env("VENCORD_DEV_INSTALL", "1");
    } else {
        c.env("EQUICORD_USER_DATA_DIR", root)
            .env("EQUICORD_DIRECTORY", root.join("dist/desktop"))
            .env("EQUICORD_DEV_INSTALL", "1");
    }
    phase(job, "Seçili Discord sürümüne uygulanıyor");
    process(c, job)?;
    if !crate::client_tools::source_applied(channel, root, &req.variant)? { return Err("Kurulum aracı tamamlandı ancak seçili Discord’un bu özel kaynağı kullandığı doğrulanamadı. İşlem günlüğünü incele.".into()); }
    Ok(())
}
#[tauri::command]
pub async fn source_prepare(
    request: Request,
    app: tauri::AppHandle,
    state: tauri::State<'_, SourceBuild>,
) -> Result<Plan, String> {
    if request.action != Action::AddPlugins && request.batch.is_some() {
        return Err("Toplu eklenti alanı seçili işleme ait değil.".into());
    }
    if request.login_plugin && request.action != Action::Setup { return Err("Giriş eklentisi seçeneği yalnız özel kuruluma ait.".into()); }
    if request.action != Action::AddPlugin && request.files.is_some()
        || !matches!(request.action, Action::AddPlugin | Action::RemovePlugin)
            && request.plugin.is_some()
        || request.action != Action::RestorePlugin && request.restore.is_some()
    {
        return Err("İşlem alanları seçilen eylemle eşleşmiyor.".into());
    }
    {
        let s = state.0.lock().map_err(|_| err())?;
        if s.active
            .as_ref()
            .is_some_and(|j| j.receipt.lock().unwrap().state == "running")
        {
            return Err("Bir kaynak işlemi zaten çalışıyor.".into());
        }
    }
    if request.action == Action::LoginPlugin {
        let workspace = source_workspace(request.variant.clone(), Some(false), app.clone()).await?;
        if request.root != workspace.root || !workspace.valid { return Err("Geçerli varsayılan Vencord/Equicord kaynağını seç.".into()); }
        if request.channel.is_none() { return Err("Yeniden başlatılacak Discord sürümünü seç.".into()); }
        let target = Path::new(&request.root).join("src/userplugins/discordasistan");
        if target.exists() { verify_login_plugin(&target)?; }
    }
    let records = folder(&app)?;
    if let Some(channel) = &request.channel {
        crate::client_tools::source_target(channel)?;
    }
    let req = request.clone();
    let (hash, entries, script) = tauri::async_runtime::spawn_blocking(move || {
        let h = fingerprint(&req)?;
        let root = PathBuf::from(&req.root);
        if let Some(n) = &req.plugin {
            name(n)?;
        }
        let entries = if matches!(req.action, Action::Clone | Action::Setup) {
            vec![]
        } else {
            plugins(&root)?
        };
        if req.action == Action::AddPlugin {
            files(req.files.as_deref().ok_or_else(err)?)?;
            if entries.contains(req.plugin.as_ref().ok_or_else(err)?) {
                return Err("Aynı adlı eklenti var.".into());
            }
        }
        if req.action == Action::AddPlugins {
            validate_batch(req.batch.as_deref().ok_or_else(err)?, &entries)?;
        }
        if req.action == Action::RemovePlugin {
            plugin_path(&root, req.plugin.as_deref().ok_or_else(err)?)?;
        }
        if req.action == Action::RestorePlugin {
            let old = load_receipt(&records, req.restore.as_deref().ok_or_else(err)?)?;
            if old.root != req.root
                || old.variant != req.variant
                || old.state != "succeeded"
                || old.action != Action::RemovePlugin
                || !old.backup.as_ref().is_some_and(|p| Path::new(p).exists())
            {
                return Err("Geçerli kaldırma yedeği bulunamadı.".into());
            }
        }
        let script = if matches!(req.action, Action::Clone | Action::Setup) {
            String::new()
        } else {
            let p = package(&root, &req.variant)?;
            p["scripts"][if matches!(req.action, Action::Inject | Action::InjectBranch) {
                "inject"
            } else {
                "build"
            }]
            .as_str()
            .filter(|s| s.len() <= 1000)
            .ok_or("Kaynak betiği eksik.")?
            .to_string()
        };
        Ok::<_, String>((h, entries, script))
    })
    .await
    .map_err(|_| err())??;
    let mut tools = tools();
    if request.action == Action::InjectBranch {
        let channel=request.channel.as_deref().ok_or("Discord sürümünü seç.")?;
        if crate::client_tools::installed_modification(channel)? != "Tespit edilmedi" { return Err("Seçili Discord'da zaten bir mod algılandı. İstemci listesini yenile.".into()); }
        artifacts(Path::new(&request.root), &request.variant)?;
    }
    if matches!(request.action, Action::Inject | Action::LoginPlugin)
        || request.action == Action::Setup && request.channel.is_some()
    {
        tools.installer = Some(
            crate::installer::source_tool(
                &request.variant,
                &folder(&app)?.join("installers"),
                request.channel.is_some(),
            )
            .await?,
        );
    }
    let mut commands = match request.action {
        Action::InjectBranch => vec![format!("pnpm inject -branch {}",request.channel.as_deref().ok_or("Discord sürümünü seç.")?)],
        Action::LoginPlugin => vec!["Seçili Discord’u ve aynı kaynağı kullanan açık sürümleri kapat; dosya kilitlerinin kalkmasını bekle".into(), "Giriş eklentisini yedekle ve yeniden kur".into(), "pnpm build --dev".into(), "Seçili Discord’a uygula ve kapatılan sürümleri yeniden başlat".into()],
        Action::Update => vec![
            "Resmî kaynakta git pull --ff-only".into(),
            "pnpm install --frozen-lockfile".into(),
            "pnpm build --dev".into(),
        ],
        Action::Setup => vec![
            "Eksik Git, Node.js ve kaynağın pnpm sürümünü kur".into(),
            format!(
                "git clone https://github.com/{}",
                if request.variant == "vencord" {
                    "Vendicated/Vencord"
                } else {
                    "Equicord/Equicord"
                }
            ),
            "src/userplugins klasörünü hazırla".into(),
            "pnpm install --frozen-lockfile".into(),
        ],
        Action::Clone => vec![format!(
            "git clone https://github.com/{}",
            if request.variant == "vencord" {
                "Vendicated/Vencord"
            } else {
                "Equicord/Equicord"
            }
        )],
        Action::Dependencies => vec!["pnpm install --frozen-lockfile".into()],
        Action::Inject => vec![format!(
            "Resmi {} GUI kurulum aracını kaynak ortamıyla aç",
            request.variant
        )],
        _ => vec!["pnpm build --dev".into()],
    };
    if request.action == Action::Setup && request.channel.is_some() { commands.push("Seçili Discord’u ve aynı kaynağı kullanan açık sürümleri dosya değişikliklerinden önce kapat".into()); }
    if request.action == Action::Setup && request.login_plugin { commands.push("DiscordAsistan giriş eklentisini kur ve etkinleştir".into()); }
    if let Some(channel) = &request.channel {
        if request.action == Action::Setup {
            commands.push("pnpm build --dev".into());
        }
        if matches!(request.action, Action::Setup | Action::Inject) {
            commands.push(format!("Özel kaynağı Discord {channel} sürümüne uygula"));
        }
    }
    let plan = Plan {
        ticket: stamp(),
        root: request.root.clone(),
        variant: request.variant.clone(),
        action: request.action.clone(),
        hash,
        commands,
        plugins: entries,
        files: request.files.as_ref().map(Vec::len).unwrap_or(0)
            + request
                .batch
                .as_ref()
                .map(|b| b.iter().map(|p| p.files.len()).sum::<usize>())
                .unwrap_or(0),
        bytes: request
            .files
            .as_ref()
            .map(|f| f.iter().map(|f| f.text.len()).sum())
            .unwrap_or(0)
            + request
                .batch
                .as_ref()
                .map(|b| {
                    b.iter()
                        .flat_map(|p| &p.files)
                        .map(|f| f.text.len())
                        .sum::<usize>()
                })
                .unwrap_or(0),
        script: if let Some((path, digest)) = &tools.installer {
            format!("Resmi GUI: {} / SHA-256: {digest}", path.display())
        } else {
            script
        },
        node: tools.node.to_string_lossy().into_owned(),
        pnpm: tools.pnpm.to_string_lossy().into_owned(),
        git: tools.git.to_string_lossy().into_owned(),
    };
    let mut s = state.0.lock().map_err(|_| err())?;
    s.prepared.clear();
    s.prepared.insert(
        plan.ticket.clone(),
        Prepared {
            request,
            plan: plan.clone(),
            at: Instant::now(),
            tools,
        },
    );
    Ok(plan)
}
#[tauri::command]
pub fn source_execute(
    ticket: String,
    app: tauri::AppHandle,
    state: tauri::State<'_, SourceBuild>,
) -> Result<String, String> {
    let mut s = state.0.lock().map_err(|_| err())?;
    if s.active
        .as_ref()
        .is_some_and(|j| j.receipt.lock().unwrap().state == "running")
    {
        return Err("Kaynak işlemi zaten çalışıyor.".into());
    }
    let p = s
        .prepared
        .remove(&ticket)
        .ok_or("İnceleme kaydı bulunamadı; tekrar hazırla.")?;
    if p.at.elapsed() > Duration::from_secs(600) {
        return Err("İnceleme süresi doldu; yeniden hazırla.".into());
    }
    let records = folder(&app)?;
    let id = stamp();
    let receipt = Receipt {
        id: id.clone(),
        root: p.request.root.clone(),
        variant: p.request.variant.clone(),
        action: p.request.action.clone(),
        plugin: p.request.plugin.clone(),
        state: "running".into(),
        phase: "Ön kontrol".into(),
        logs: vec![],
        message: "".into(),
        backup: None,
        artifacts: vec![],
    };
    let path = records.join(format!("{id}.json"));
    let bytes = serde_json::to_vec(&receipt).map_err(|_| err())?;
    fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&path)
        .and_then(|mut f| f.write_all(&bytes))
        .map_err(|_| "İşlem kaydı yazılamadı; hiçbir komut başlamadı.")?;
    let job = Arc::new(Job {
        receipt: Mutex::new(receipt),
        cancel: AtomicBool::new(false),
        path,
    });
    s.active = Some(job.clone());
    std::thread::spawn(move || worker(p, job, records));
    Ok(id)
}
#[tauri::command]
pub async fn source_status(
    id: String,
    app: tauri::AppHandle,
    state: tauri::State<'_, SourceBuild>,
) -> Result<Receipt, String> {
    let job = state.0.lock().map_err(|_| err())?.active.clone();
    if let Some(job) = job {
        let receipt = job.receipt.lock().map_err(|_| err())?;
        if receipt.id == id {
            return Ok(receipt.clone());
        }
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut r = load_receipt(&folder(&app)?, &id)?;
        if r.state == "running" {
            r.state = "interrupted".into();
            r.message="Önceki işlem kesildi veya başka Studio penceresinde. Otomatik devam yok; kaynak ve kurtarma klasörünü kontrol et.".into();
        }
        Ok(r)
    }).await.map_err(|_| err())?
}
#[tauri::command]
pub fn source_cancel(id: String, state: tauri::State<'_, SourceBuild>) -> Result<(), String> {
    let s = state.0.lock().map_err(|_| err())?;
    let j = s.active.as_ref().ok_or("Etkin kaynak işlemi yok.")?;
    if j.receipt.lock().unwrap().id != id {
        return Err("İşlem kimliği eşleşmiyor.".into());
    }
    j.cancel.store(true, Ordering::Relaxed);
    Ok(())
}
#[tauri::command]
pub async fn source_history(app: tauri::AppHandle) -> Result<Vec<Receipt>, String> {
    tauri::async_runtime::spawn_blocking(move || read_source_history(&app))
        .await.map_err(|_| err())?
}

fn read_source_history(app: &tauri::AppHandle) -> Result<Vec<Receipt>, String> {
    let dir = folder(app)?;
    let mut paths = fs::read_dir(&dir)
        .map_err(|_| err())?
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .collect::<Vec<_>>();
    paths.sort();
    paths.reverse();
    let mut out = vec![];
    for p in paths.into_iter().take(20) {
        if let Some(id) = p.file_stem().and_then(|s| s.to_str()) {
            if let Ok(mut r) = load_receipt(&dir, id) {
                if r.state == "running" {
                    r.state = "interrupted".into();
                    r.message =
                        "Önceki işlem kaydı. Durumunu açarak denetle; otomatik devam yapılmaz."
                            .into();
                }
                out.push(r);
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn auto_apply_closes_only_selected_client_before_source_changes() {
        let f=Fixture::new("ok");
        for action in [Action::LoginPlugin,Action::Setup] {
            let mut request=f.req(action); request.channel=Some("stable".into());
            let original=tree_hash(&f.root.join("dist")).unwrap();
            let mut restart=vec![]; let mut closed=Vec::new();
            prepare_build_client(&request,&mut restart,&[],|channel| {
                assert_eq!(tree_hash(&f.root.join("dist")).unwrap(),original);
                closed.push(channel.to_string()); Ok(())
            }).unwrap();
            assert_eq!(closed,vec!["stable"]); assert_eq!(restart,vec!["stable"]);
        }
        for action in [Action::Build,Action::Dependencies,Action::Inject,Action::Setup] {
            let request=f.req(action);let mut restart=vec![];
            prepare_build_client(&request,&mut restart,&[],|_|panic!("unselected client must not be closed")).unwrap();
            assert!(restart.is_empty());
        }
    }
    #[test]
    fn failed_early_shutdown_preserves_sources_and_remembers_client_for_recovery() {
        let f=Fixture::new("ok");let mut request=f.req(Action::LoginPlugin);request.channel=Some("ptb".into());
        let before=fingerprint(&request).unwrap();let dist=tree_hash(&f.root.join("dist")).unwrap();let mut restart=vec![];
        assert!(prepare_build_client(&request,&mut restart,&[],|_|Err("close denied".into())).unwrap_err().contains("close denied"));
        assert_eq!(restart,vec!["ptb"]);assert_eq!(fingerprint(&request).unwrap(),before);assert_eq!(tree_hash(&f.root.join("dist")).unwrap(),dist);
    }
    #[cfg(windows)]
    #[test]
    fn windows_locked_dist_is_released_before_backup_rename() {
        use std::os::windows::fs::OpenOptionsExt;
        let f=Fixture::new("ok");let dist=f.root.join("dist");let backup=f.root.join(".studio-source/locked/previous-dist");
        // A directory handle without FILE_SHARE_DELETE reproduces Windows error 5.
        let mut handle=Some(fs::OpenOptions::new().read(true).share_mode(3).custom_flags(0x02000000).open(&dist).unwrap());
        let error=move_safe(&dist,&backup,&f.root).unwrap_err();assert!(error.contains(&dist.display().to_string()),"{error}");
        assert!(dist.is_dir());assert!(!backup.exists());
        let mut request=f.req(Action::LoginPlugin);request.channel=Some("stable".into());let mut restart=vec![];
        prepare_build_client(&request,&mut restart,&[],|_| {drop(handle.take());Ok(())}).unwrap();
        move_safe(&dist,&backup,&f.root).unwrap();assert!(!dist.exists());assert_eq!(fs::read_to_string(backup.join("patcher.js")).unwrap(),"old-output");
        move_safe(&backup,&dist,&f.root).unwrap();
    }
    #[test]
    fn shared_source_clients_close_and_restart_without_touching_unrelated_clients() {
        let f=Fixture::new("ok");let mut request=f.req(Action::LoginPlugin);request.channel=Some("stable".into());
        let mut restart=vec![];let mut closed=vec![];
        prepare_build_client(&request,&mut restart,&["ptb".into(),"stable".into()],|channel|{closed.push(channel.to_string());Ok(())}).unwrap();
        assert_eq!(closed,vec!["stable","ptb"]);assert_eq!(restart,closed);assert!(!restart.iter().any(|c|c=="canary"));
        let mut restart=vec![];
        prepare_build_client(&request,&mut restart,&["ptb".into(),"canary".into()],|channel|if channel=="ptb"{Err("locked".into())}else{Ok(())}).unwrap_err();
        assert_eq!(restart,vec!["stable","ptb"],"Recovery reopens attempted clients; Canary was never touched");
        let mut restart=vec![];
        assert!(prepare_build_client(&request,&mut restart,&["other".into()],|_|panic!("Invalid list must not close any client")).is_err());
        assert!(restart.is_empty());
    }
    #[test]
    fn equicord_dev_activation_preserves_production_settings_and_css() {
        let f = Fixture::new("ok");
        let stage = f.root.join(".studio-source/profile-test");
        fs::create_dir_all(&stage).unwrap(); fs::create_dir_all(f.root.join("settings")).unwrap();
        fs::write(f.root.join("settings/settings.json"), br#"{"plugins":{"Other":{"enabled":false}},"theme":"keep"}"#).unwrap();
        fs::write(f.root.join("settings/quickCss.css"), "/* keep css */").unwrap();
        let dev = f.root.join("dev");
        enable_login_profile(&dev, true, &stage).unwrap();
        let value: Value = serde_json::from_slice(&fs::read(dev.join("settings/settings.json")).unwrap()).unwrap();
        assert_eq!(value["plugins"]["DiscordAsistanLogin"]["enabled"], true);
        assert_eq!(value["plugins"]["Other"]["enabled"], false);
        assert_eq!(value["theme"], "keep");
        assert_eq!(fs::read_to_string(dev.join("settings/migration")).unwrap(), "migrated");
        assert_eq!(fs::read_to_string(dev.join("settings/quickCss.css")).unwrap(), "/* keep css */");
    }
    #[test]
    fn manually_copied_login_alias_is_migrated_and_restored_when_build_fails() {
        for mode in ["ok", "fail"] {
            let f = Fixture::new(mode);
            let legacy = f.root.join("src/userplugins/discordAsistanLoginStudio");
            fs::create_dir_all(&legacy).unwrap();
            fs::write(legacy.join("index.tsx"), "name: \"DiscordAsistanLogin\"; // http://127.0.0.1:48231").unwrap();
            let result = f.run(f.req(Action::LoginPlugin), None);
            assert_eq!(result.state, if mode == "ok" {"succeeded"} else {"failed"}, "{}", result.message);
            assert_eq!(legacy.exists(), mode == "fail");
            assert_eq!(f.root.join("src/userplugins/discordasistan/native.ts").exists(), mode == "ok");
        }
    }
    #[test]
    fn setup_reuses_valid_source_and_builds_with_optional_login_plugin() {
        for with_login in [false, true] {
            let f = Fixture::new("ok");
            let mut req = f.req(Action::Setup); req.login_plugin = with_login;
            let result = f.run(req, None);
            assert_eq!(result.state, "succeeded", "{}", result.message);
            assert_eq!(result.artifacts.len(), 3);
            assert_eq!(fs::read_to_string(f.root.join("dist/renderer.js")).unwrap(), "new-output");
            assert_eq!(f.root.join("src/userplugins/discordasistan/native.ts").is_file(), with_login);
        }
    }
    #[test]
    fn login_plugin_installs_only_into_verified_source_without_overwrite() {
        let f = Fixture::new("ok");
        let installed = install_login_plugin_at(&f.root, "vencord", "export const DiscordAsistanLogin = true;").unwrap();
        assert_eq!(PathBuf::from(installed), f.root.join("src/userplugins/discordasistan/index.tsx"));
        let file = f.root.join("src/userplugins/discordasistan/index.tsx");
        assert_eq!(fs::read_to_string(&file).unwrap(), "export const DiscordAsistanLogin = true;");
        assert!(install_login_plugin_at(&f.root, "vencord", "DiscordAsistanLogin second").is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "export const DiscordAsistanLogin = true;");
        assert!(install_login_plugin_at(&f.root, "wrong", "DiscordAsistanLogin").is_err());
    }
    #[test]
    fn owned_login_plugin_update_preserves_previous_source_and_adds_native_bridge() {
        let f = Fixture::new("ok");
        let original = "name: \"DiscordAsistanLogin\"; // http://127.0.0.1:48231";
        install_login_plugin_at(&f.root, "vencord", original).unwrap();
        let updated = format!("{original} // updated");
        let installed = install_login_plugin_at(&f.root, "vencord", &updated).unwrap();
        assert_eq!(fs::read_to_string(installed).unwrap(), updated);
        let target = f.root.join("src/userplugins/discordasistan");
        assert!(fs::read_to_string(target.join("native.ts")).unwrap().contains("bridgeRequest"));
        let saved = fs::read_dir(target).unwrap().filter_map(Result::ok).find(|entry| entry.file_name().to_string_lossy().ends_with(".bak")).unwrap();
        assert_eq!(fs::read_to_string(saved.path()).unwrap(), original);
    }
    #[test]
    fn login_automation_replaces_complete_plugin_folder_and_keeps_old_backup() {
        let f = Fixture::new("ok");
        let original = "name: \"DiscordAsistanLogin\"; // http://127.0.0.1:48231";
        install_login_plugin_at(&f.root, "vencord", original).unwrap();
        let target = f.root.join("src/userplugins/discordasistan");
        fs::write(target.join("legacy.ts"), "old-only").unwrap();
        let result = f.run(f.req(Action::LoginPlugin), None);
        assert_eq!(result.state, "succeeded", "{}", result.message);
        assert!(!target.join("legacy.ts").exists());
        assert!(fs::read_to_string(target.join("index.tsx")).unwrap().contains("definePlugin"));
        assert_eq!(fs::read_to_string(PathBuf::from(result.backup.unwrap()).join("legacy.ts")).unwrap(), "old-only");
    }
    #[test]
    fn failed_or_cancelled_login_build_restores_plugin_and_dist() {
        for mode in ["fail", "wait"] {
            let f = Fixture::new(mode);
            let original = "name: \"DiscordAsistanLogin\"; // http://127.0.0.1:48231";
            install_login_plugin_at(&f.root, "vencord", original).unwrap();
            let before = tree_hash(&f.root.join("src/userplugins/discordasistan")).unwrap();
            let result = f.run(f.req(Action::LoginPlugin), if mode == "wait" {Some(Duration::from_millis(500))} else {None});
            assert_ne!(result.state, "succeeded");
            assert_eq!(before, tree_hash(&f.root.join("src/userplugins/discordasistan")).unwrap());
            assert_eq!(fs::read_to_string(f.root.join("dist/patcher.js")).unwrap(), "old-output");
        }
    }
    #[test]
    fn login_enable_preserves_other_plugins_and_settings_with_backup() {
        let f = Fixture::new("ok");
        let stage = f.root.join(".studio-source/settings-test");
        fs::create_dir_all(&stage).unwrap();fs::create_dir_all(f.root.join("settings")).unwrap();
        let original = r#"{"theme":"dark","plugins":{"Other":{"enabled":false},"DiscordAsistanLogin":{"enabled":false,"keep":7}}}"#;
        fs::write(f.root.join("settings/settings.json"), original).unwrap();
        enable_login_plugin(&f.root, &stage).unwrap();
        let settings: Value = serde_json::from_slice(&fs::read(f.root.join("settings/settings.json")).unwrap()).unwrap();
        assert_eq!(settings["plugins"]["DiscordAsistanLogin"]["enabled"], true);
        assert_eq!(settings["plugins"]["DiscordAsistanLogin"]["keep"], 7);
        assert_eq!(settings["plugins"]["Other"]["enabled"], false);
        assert_eq!(settings["theme"], "dark");
        assert_eq!(fs::read_to_string(stage.join("previous-settings.json")).unwrap(), original);
    }
    struct Fixture {
        base: PathBuf,
        root: PathBuf,
        records: PathBuf,
        tools: Tools,
    }
    impl Fixture {
        fn new(mode: &str) -> Self {
            let base = std::env::temp_dir().join(format!("studio-source-test-{}", stamp()));
            let root = base.join("source with spaces & apostrophe'");
            let records = base.join("records");
            fs::create_dir_all(root.join("src/userplugins")).unwrap();
            fs::create_dir_all(root.join("scripts/build")).unwrap();
            fs::create_dir_all(root.join("dist")).unwrap();
            fs::create_dir_all(&records).unwrap();
            fs::write(root.join("package.json"),r#"{"name":"vencord","scripts":{"build":"node scripts/build/build.mjs","inject":"node scripts/runInstaller.mjs"}}"#).unwrap();
            fs::write(root.join("pnpm-lock.yaml"), "lockfileVersion: '9.0'").unwrap();
            fs::write(root.join("scripts/build/build.mjs"), "// fixture").unwrap();
            fs::write(root.join("src/index.ts"), "export const test=1").unwrap();
            for n in ["patcher.js", "renderer.js", "preload.js"] {
                fs::write(root.join("dist").join(n), "old-output").unwrap();
            }
            fs::write(root.join("mode.txt"), mode).unwrap();
            let cli = base.join("fake-pnpm.cjs");
            fs::write(&cli,r#"if(process.argv.includes('install')){console.log('fixture install');process.exit(0);}const fs=require('node:fs');const cp=require('node:child_process');const mode=fs.readFileSync('mode.txt','utf8');fs.mkdirSync('dist',{recursive:true});for(const n of ['patcher.js','renderer.js','preload.js'])fs.writeFileSync('dist/'+n,'new-output');console.log('fixture build');if(mode==='fail')process.exit(3);if(mode==='wait'){cp.spawn(process.execPath,['-e',`setTimeout(()=>require('node:fs').writeFileSync('descendant-marker','alive'),1500)`],{stdio:'ignore'});setInterval(()=>{},1000);}"#).unwrap();
            let node = locate("node.exe").expect("Node.js required for source process tests");
            let tools = Tools {
                node,
                pnpm: cli,
                pnpm_node: true,
                git: PathBuf::new(),
                installer: None,
            };
            Self {
                base,
                root,
                records,
                tools,
            }
        }
        fn req(&self, action: Action) -> Request {
            Request {
                login_plugin: false,
                channel: None,
                root: self.root.to_string_lossy().into_owned(),
                variant: "vencord".into(),
                action,
                plugin: None,
                files: None,
                restore: None,
                batch: None,
            }
        }
        fn run(&self, request: Request, cancel_after: Option<Duration>) -> Receipt {
            let hash = fingerprint(&request).unwrap();
            let id = stamp();
            let plan = Plan {
                ticket: id.clone(),
                root: request.root.clone(),
                variant: request.variant.clone(),
                action: request.action.clone(),
                hash,
                commands: vec![],
                plugins: vec![],
                files: 0,
                bytes: 0,
                script: "fixture".into(),
                node: String::new(),
                pnpm: String::new(),
                git: String::new(),
            };
            let receipt = Receipt {
                id: id.clone(),
                root: request.root.clone(),
                variant: request.variant.clone(),
                action: request.action.clone(),
                plugin: request.plugin.clone(),
                state: "running".into(),
                phase: "fixture".into(),
                logs: vec![],
                message: String::new(),
                backup: None,
                artifacts: vec![],
            };
            let job = Arc::new(Job {
                receipt: Mutex::new(receipt),
                cancel: AtomicBool::new(false),
                path: self.records.join(format!("{id}.json")),
            });
            if let Some(delay) = cancel_after {
                let j = job.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(delay);
                    j.cancel.store(true, Ordering::Relaxed);
                });
            }
            worker_inner(
                Prepared {
                    request,
                    plan,
                    at: Instant::now(),
                    tools: self.tools.clone(),
                },
                job.clone(),
                self.records.clone(),
                false,
            );
            let result = job.receipt.lock().unwrap().clone();
            result
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            if self.base.starts_with(std::env::temp_dir())
                && self
                    .base
                    .file_name()
                    .unwrap()
                    .to_string_lossy()
                    .starts_with("studio-source-test-")
            {
                let _ = fs::remove_dir_all(&self.base);
            }
        }
    }
    #[test]
    fn branch_inject_runs_exact_pnpm_args_in_selected_source_for_each_mod_and_channel() {
        for variant in ["vencord", "equicord"] {
            for channel in ["stable", "ptb", "canary"] {
                let f=Fixture::new("ok");
                fs::write(f.root.join("package.json"),format!(r#"{{"name":"{variant}","scripts":{{"build":"node scripts/build/build.mjs","inject":"node scripts/runInstaller.mjs -- --install"}}}}"#)).unwrap();
                if variant=="equicord" {
                    fs::create_dir_all(f.root.join("dist/desktop")).unwrap();
                    for name in ["patcher.js","renderer.js","preload.js"] {fs::copy(f.root.join("dist").join(name),f.root.join("dist/desktop").join(name)).unwrap();}
                }
                fs::write(&f.tools.pnpm,r#"require('node:fs').writeFileSync('inject-command.json',JSON.stringify({args:process.argv.slice(2),cwd:process.cwd(),data:process.env.EQUICORD_USER_DATA_DIR||process.env.VENCORD_USER_DATA_DIR}));"#).unwrap();
                let before=tree_hash(&f.root.join("dist")).unwrap();
                let mut request=f.req(Action::InjectBranch);request.variant=variant.into();request.channel=Some(channel.into());
                let receipt=f.run(request,None);
                assert_eq!(receipt.state,"succeeded","{}",receipt.message);
                let recorded:Value=serde_json::from_slice(&fs::read(f.root.join("inject-command.json")).unwrap()).unwrap();
                assert_eq!(recorded["args"],serde_json::json!(["inject","-branch",channel]));
                assert_eq!(PathBuf::from(recorded["cwd"].as_str().unwrap()),f.root);
                assert_eq!(PathBuf::from(recorded["data"].as_str().unwrap()),f.root);
                assert_eq!(before,tree_hash(&f.root.join("dist")).unwrap(),"Inject must not rebuild or replace source outputs");
            }
        }
    }
    #[test]
    fn branch_inject_rejects_invalid_branch_and_missing_build_outputs() {
        let f=Fixture::new("ok");
        for channel in ["", "stable;echo unsafe", "../canary", "auto"] {assert!(branch_inject_command(&f.tools,&f.root,"vencord",channel).is_err());}
        fs::remove_file(f.root.join("dist/patcher.js")).unwrap();
        assert!(branch_inject_command(&f.tools,&f.root,"vencord","stable").unwrap_err().contains("derleme çıktıları eksik"));
    }
    #[test]
    fn source_fingerprint_binds_code_and_plugin_files() {
        let f = Fixture::new("ok");
        let q = f.req(Action::Build);
        let a = fingerprint(&q).unwrap();
        fs::write(f.root.join("src/index.ts"), "changed").unwrap();
        assert_ne!(a, fingerprint(&q).unwrap());
        let mut wrong = q.clone();
        wrong.variant = "equicord".into();
        assert!(fingerprint(&wrong).is_err());
        let mut clone = q;
        clone.action = Action::Clone;
        assert!(fingerprint(&clone).is_err());
    }
    #[test]
    fn plugin_paths_and_entry_files_are_scoped() {
        for p in [
            "../index.ts",
            "a/../../index.ts",
            "C:/index.ts",
            "a\\index.ts",
            ".git/index.ts",
            "CON.ts",
            "bad.exe",
        ] {
            assert!(relative(p).is_err(), "{p}");
        }
        assert!(files(&[PluginFile {
            path: "index.ts".into(),
            text: "export default {}".into()
        }])
        .is_ok());
        assert!(files(&[PluginFile {
            path: "helper.ts".into(),
            text: "".into()
        }])
        .is_err());
    }
    #[test]
    #[ignore = "Explicit read-only compatibility check against separately built official sources"]
    fn official_source_outputs_match_studio_adapter() {
        let base = PathBuf::from(
            std::env::var_os("STUDIO_VALIDATION_SOURCES")
                .expect("STUDIO_VALIDATION_SOURCES required"),
        );
        let tools = tools();
        assert!(tools.node.is_file());
        assert!(tools.pnpm.is_file());
        assert!(tools.git.is_file());
        for variant in ["vencord", "equicord"] {
            let root = base.join(variant);
            let q = Request {
                login_plugin: false,
                channel: None,
                root: root.to_string_lossy().into_owned(),
                variant: variant.into(),
                action: Action::Build,
                plugin: None,
                files: None,
                restore: None,
                batch: None,
            };
            let p = package(&root, variant).expect("official package structure");
            assert!(p["scripts"]["build"].as_str().is_some());
            assert_eq!(
                fingerprint(&q).expect("official source fingerprint").len(),
                64
            );
            let outputs = artifacts(&root, variant).expect("official desktop outputs");
            assert_eq!(outputs.len(), 3);
            assert!(outputs.iter().all(|a| a.bytes > 0 && a.sha256.len() == 64));
            plugins(&root).expect("official userplugin discovery");
            println!(
                "{} {}: {}",
                variant,
                p["version"],
                serde_json::to_string(&outputs).unwrap()
            );
        }
    }
    #[test]
    fn successful_build_records_real_process_outputs_and_no_shell_expansion() {
        let f = Fixture::new("ok");
        let r = f.run(f.req(Action::Build), None);
        assert_eq!(r.state, "succeeded", "{}", r.message);
        assert_eq!(r.artifacts.len(), 3);
        assert!(r.logs.join(" ").contains("fixture build"));
        assert_eq!(
            fs::read_to_string(f.root.join("dist/patcher.js")).unwrap(),
            "new-output"
        );
        assert!(!f.root.join("apostrophe").exists());
    }
    #[test]
    fn failed_plugin_add_restores_source_and_previous_dist() {
        let f = Fixture::new("fail");
        let mut q = f.req(Action::AddPlugin);
        q.plugin = Some("Example".into());
        q.files = Some(vec![PluginFile {
            path: "index.ts".into(),
            text: "export default {}".into(),
        }]);
        let r = f.run(q, None);
        assert_eq!(r.state, "failed", "{}", r.message);
        assert!(!f.root.join("src/userplugins/Example").exists());
        assert_eq!(
            fs::read_to_string(f.root.join("dist/patcher.js")).unwrap(),
            "old-output"
        );
        assert!(r.message.contains("geri alındı"));
    }
    #[test]
    fn remove_and_restore_keep_a_durable_plugin_backup() {
        let f = Fixture::new("ok");
        fs::create_dir(f.root.join("src/userplugins/Example")).unwrap();
        fs::write(
            f.root.join("src/userplugins/Example/index.ts"),
            "preserve-me",
        )
        .unwrap();
        let mut q = f.req(Action::RemovePlugin);
        q.plugin = Some("Example".into());
        let r = f.run(q, None);
        assert_eq!(r.state, "succeeded", "{}", r.message);
        assert!(!f.root.join("src/userplugins/Example").exists());
        assert!(Path::new(r.backup.as_ref().unwrap()).exists());
        let mut restore = f.req(Action::RestorePlugin);
        restore.restore = Some(r.id);
        let result = f.run(restore, None);
        assert_eq!(result.state, "succeeded", "{}", result.message);
        assert_eq!(
            fs::read_to_string(f.root.join("src/userplugins/Example/index.ts")).unwrap(),
            "preserve-me"
        );
    }
    #[test]
    fn failed_removal_restores_existing_plugin_without_overwrite() {
        let f = Fixture::new("fail");
        fs::create_dir(f.root.join("src/userplugins/Example")).unwrap();
        fs::write(f.root.join("src/userplugins/Example/index.ts"), "original").unwrap();
        let mut q = f.req(Action::RemovePlugin);
        q.plugin = Some("Example".into());
        let r = f.run(q, None);
        assert_eq!(r.state, "failed");
        assert_eq!(
            fs::read_to_string(f.root.join("src/userplugins/Example/index.ts")).unwrap(),
            "original"
        );
        assert_eq!(
            fs::read_to_string(f.root.join("dist/patcher.js")).unwrap(),
            "old-output"
        );
    }
    #[test]
    fn restore_refuses_to_replace_a_new_existing_plugin() {
        let f = Fixture::new("ok");
        fs::create_dir(f.root.join("src/userplugins/Example")).unwrap();
        fs::write(f.root.join("src/userplugins/Example/index.ts"), "original").unwrap();
        let mut q = f.req(Action::RemovePlugin);
        q.plugin = Some("Example".into());
        let old = f.run(q, None);
        assert_eq!(old.state, "succeeded");
        fs::create_dir(f.root.join("src/userplugins/Example")).unwrap();
        fs::write(
            f.root.join("src/userplugins/Example/index.ts"),
            "new-user-edit",
        )
        .unwrap();
        let mut q = f.req(Action::RestorePlugin);
        q.restore = Some(old.id);
        let result = f.run(q, None);
        assert_eq!(result.state, "failed");
        assert_eq!(
            fs::read_to_string(f.root.join("src/userplugins/Example/index.ts")).unwrap(),
            "new-user-edit"
        );
        assert!(Path::new(old.backup.as_ref().unwrap()).exists());
    }
    #[test]
    fn exit_zero_without_expected_artifacts_is_not_a_success() {
        let f = Fixture::new("ok");
        fs::write(
            &f.tools.pnpm,
            "require('node:fs').mkdirSync('dist',{recursive:true})",
        )
        .unwrap();
        let r = f.run(f.req(Action::Build), None);
        assert_eq!(r.state, "failed");
        assert!(r.artifacts.is_empty());
        assert_eq!(
            fs::read_to_string(f.root.join("dist/patcher.js")).unwrap(),
            "old-output"
        );
    }
    #[test]
    fn cancellation_kills_descendants_and_restores_dist() {
        let f = Fixture::new("wait");
        let start = Instant::now();
        let r = f.run(f.req(Action::Build), Some(Duration::from_millis(700)));
        assert_eq!(r.state, "cancelled");
        assert!(start.elapsed() < Duration::from_secs(5));
        assert_eq!(
            fs::read_to_string(f.root.join("dist/patcher.js")).unwrap(),
            "old-output"
        );
        std::thread::sleep(Duration::from_millis(1700));
        assert!(!f.root.join("descendant-marker").exists());
    }
    #[test]
    fn multiple_plugins_build_once_and_rollback_together() {
        for behavior in ["ok", "fail"] {
            let f = Fixture::new(behavior);
            let mut q = f.req(Action::AddPlugins);
            q.batch = Some(
                ["First", "Second"]
                    .iter()
                    .map(|n| PluginBatch {
                        name: (*n).into(),
                        files: vec![PluginFile {
                            path: "index.ts".into(),
                            text: "export default {}".into(),
                        }],
                    })
                    .collect(),
            );
            let r = f.run(q, None);
            assert_eq!(
                r.state,
                if behavior == "ok" {
                    "succeeded"
                } else {
                    "failed"
                },
                "{}",
                r.message
            );
            for n in ["First", "Second"] {
                assert_eq!(
                    f.root.join("src/userplugins").join(n).exists(),
                    behavior == "ok"
                );
            }
            if behavior == "fail" {
                assert_eq!(
                    fs::read_to_string(f.root.join("dist/patcher.js")).unwrap(),
                    "old-output"
                );
            }
        }
    }
    #[test]
    fn batch_rejects_duplicate_names_and_existing_plugins() {
        let files = vec![PluginFile {
            path: "index.ts".into(),
            text: "export default {}".into(),
        }];
        let b = vec![
            PluginBatch {
                name: "Example".into(),
                files: files.clone(),
            },
            PluginBatch {
                name: "example".into(),
                files,
            },
        ];
        assert!(validate_batch(&b, &[]).is_err());
        assert!(validate_batch(&b[..1], &["EXAMPLE".into()]).is_err());
    }
}

#[derive(Serialize)]
pub struct WorkspaceDefault {
    root: String,
    userplugins: String,
    login_plugin_installed: bool,
    login_plugin_ready: bool,
    applied_clients: Vec<String>,
    exists: bool,
    valid: bool,
    node: bool,
    pnpm: bool,
    git: bool,
}
fn login_settings_root(variant: &str) -> Result<PathBuf, String> {
    let equicord = variant == "equicord";
    if let Some(path) = std::env::var_os(if equicord {"EQUICORD_USER_DATA_DIR"} else {"VENCORD_USER_DATA_DIR"}) { return absolute(&PathBuf::from(path).to_string_lossy()); }
    let base = if let Some(path) = std::env::var_os("DISCORD_USER_DATA_DIR") {
        PathBuf::from(path).parent().ok_or_else(err)?.join(if equicord {"EquicordData"} else {"VencordData"})
    } else { PathBuf::from(std::env::var_os("APPDATA").ok_or_else(err)?).join(if equicord {"Equicord"} else {"Vencord"}) };
    let base = if equicord {base.join("dev")} else {base};
    absolute(&base.to_string_lossy())
}
fn login_plugin_ready(root: &Path, variant: &str) -> bool {
    let plugin = root.join("src/userplugins/discordasistan");
    if fs::read(plugin.join("index.tsx")).ok().as_deref() != Some(include_bytes!("../../public/plugins/DiscordAsistanLogin/index.tsx")) || fs::read(plugin.join("native.ts")).ok().as_deref() != Some(include_bytes!("../../public/plugins/DiscordAsistanLogin/native.ts")) { return false; }
    let Ok(outputs) = artifacts(root, variant) else { return false; };
    let compiled = outputs.iter().filter(|a| a.name.ends_with("renderer.js") || a.name.ends_with("patcher.js")).all(|a| {
        let path = root.join(&a.name);
        let fresh = fs::metadata(&path).and_then(|m| m.modified()).ok().is_some_and(|built| ["index.tsx", "native.ts"].iter().all(|n| fs::metadata(plugin.join(n)).and_then(|m| m.modified()).is_ok_and(|source| source <= built)));
        fresh && fs::read(path).ok().is_some_and(|bytes| String::from_utf8_lossy(&bytes).contains(if a.name.ends_with("renderer.js") {"DiscordAsistanLogin"} else {"bridgeRequest"}))
    });
    let enabled = login_settings_root(variant).ok().and_then(|p| fs::read(p.join("settings/settings.json")).ok()).and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok()).is_some_and(|v| v["plugins"]["DiscordAsistanLogin"]["enabled"] == true);
    compiled && enabled
}
fn enable_login_for_variant(variant: &str, stage: &Path) -> Result<(), String> {
    let root = login_settings_root(variant)?;
    enable_login_profile(&root, variant == "equicord" && std::env::var_os("EQUICORD_USER_DATA_DIR").is_none(), stage)
}
fn enable_login_profile(root: &Path, migrate_dev: bool, stage: &Path) -> Result<(), String> {
    if migrate_dev {
        let parent = root.parent().ok_or_else(err)?;
        let old = parent.join("settings/settings.json");
        if !root.join("settings/settings.json").exists() && old.is_file() {
            safe_mkdir(&root.join("settings"), &root)?;
            fs::write(root.join("settings/settings.json"), bounded(&old, 2 * 1024 * 1024)?).map_err(|_| err())?;
        }
        enable_login_plugin(&root, stage)?;
        let css = parent.join("settings/quickCss.css");
        if !root.join("settings/quickCss.css").exists() && css.is_file() {
            fs::write(root.join("settings/quickCss.css"), bounded(&css, 2 * 1024 * 1024)?).map_err(|_| err())?;
        }
        // Equicord's first dev start otherwise copies production settings over our edit.
        fs::write(root.join("settings/migration"), "migrated").map_err(|_| err())?;
        Ok(())
    } else { enable_login_plugin(&root, stage) }
}
fn verify_login_plugin(target: &Path) -> Result<(), String> {
    plain(target)?;
    let source = bounded(&target.join("index.tsx"), 32 * 1024)?;
    let text = String::from_utf8_lossy(&source);
    if !text.contains("name: \"DiscordAsistanLogin\"") || !text.contains("http://127.0.0.1:48231") {
        return Err("discordasistan klasöründe farklı bir eklenti var; mevcut kaynak korundu.".into());
    }
    tree_hash(target)?;
    Ok(())
}
fn enable_login_plugin(root: &Path, stage: &Path) -> Result<(), String> {
    let dir = root.join("settings");
    safe_mkdir(&dir, root)?;
    let path = dir.join("settings.json");
    let mut value: Value = if path.exists() {
        let bytes = bounded(&path, 2 * 1024 * 1024)?;
        let value: Value = serde_json::from_slice(&bytes).map_err(|_| "Eklenti ayarları geçersiz; mevcut ayarlar korundu.")?;
        fs::write(stage.join("previous-settings.json"), bytes).map_err(|_| err())?;
        value
    } else { serde_json::json!({}) };
    if !value.is_object() || value.get("plugins").is_some_and(|p| !p.is_object()) {
        return Err("Eklenti ayar yapısı geçersiz.".into());
    }
    if value.get("plugins").is_none() { value["plugins"] = serde_json::json!({}); }
    if value["plugins"].get("DiscordAsistanLogin").is_none() { value["plugins"]["DiscordAsistanLogin"] = serde_json::json!({}); }
    if !value["plugins"]["DiscordAsistanLogin"].is_object() { return Err("Giriş eklentisi ayarı geçersiz.".into()); }
    value["plugins"]["DiscordAsistanLogin"]["enabled"] = Value::Bool(true);
    let temp = dir.join(format!("studio-login-{}.tmp", stamp()));
    fs::write(&temp, serde_json::to_vec_pretty(&value).map_err(|_| err())?).map_err(|_| err())?;
    fs::rename(temp, path).map_err(|_| "Eklenti ayarı kaydedilemedi.".into())
}
fn install_login_plugin_at(root: &Path, variant: &str, source: &str) -> Result<String, String> {
    package(root, variant)?;
    if source.len() > 32 * 1024 || !source.contains("DiscordAsistanLogin") {
        return Err("Giriş eklentisi kaynağı geçersiz.".into());
    }
    let base = root.join("src/userplugins");
    if !base.is_dir() { return Err("Kaynakta src/userplugins klasörü bulunamadı.".into()); }
    plain(root)?;
    plain(&root.join("src"))?;
    plain(&base)?;
    let target = base.join("discordasistan");
    if target.is_dir() {
        plain(&target)?;
        let file = target.join("index.tsx");
        plain(&file)?;
        let previous = fs::read_to_string(&file).map_err(|_| "Mevcut eklenti okunamadı.")?;
        if previous.contains("name: \"DiscordAsistanLogin\"") && previous.contains("http://127.0.0.1:48231") && source.contains("name: \"DiscordAsistanLogin\"") {
            let native = target.join("native.ts");
            if native.exists() { plain(&native)?; }
            let backup = target.join(format!("index.tsx.{}.bak", SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos()));
            fs::copy(&file, backup).map_err(|_| "Eski eklenti yedeklenemedi.")?;
            fs::write(&native, include_str!("../../public/plugins/DiscordAsistanLogin/native.ts")).map_err(|_| "Yerel köprü yazılamadı.")?;
            fs::write(&file, source).map_err(|_| "Eklenti güncellenemedi.")?;
            return Ok(file.to_string_lossy().into_owned());
        }
    }
    if target.exists() || base.join("discordasistan.ts").exists() || base.join("discordasistan.tsx").exists() {
        return Err("DiscordAsistan eklentisi zaten var; mevcut kaynak korundu.".into());
    }
    fs::create_dir(&target).map_err(|_| "Eklenti klasörü oluşturulamadı.")?;
    let file = target.join("index.tsx");
    let result = fs::OpenOptions::new().write(true).create_new(true).open(&file)
        .and_then(|mut output| output.write_all(source.as_bytes()));
    if result.is_err() {
        let _ = fs::remove_dir_all(&target);
        return Err("Eklenti dosyası yazılamadı.".into());
    }
    fs::write(target.join("native.ts"), include_str!("../../public/plugins/DiscordAsistanLogin/native.ts")).map_err(|_| "Yerel köprü yazılamadı.")?;
    Ok(file.to_string_lossy().into_owned())
}
#[tauri::command]
pub fn install_login_plugin(variant: String, source: String, app: tauri::AppHandle) -> Result<String, String> {
    if !["vencord", "equicord"].contains(&variant.as_str()) { return Err("Kaynak türü geçersiz.".into()); }
    let root = app.path().desktop_dir().map_err(|_| "Masaüstü klasörü bulunamadı.")?
        .join(if variant == "vencord" { "Vencord" } else { "Equicord" });
    absolute(&root.to_string_lossy())?;
    install_login_plugin_at(&root, &variant, &source)
}
#[tauri::command]
pub async fn source_workspace(
    variant: String,
    include_login_details: Option<bool>,
    app: tauri::AppHandle,
) -> Result<WorkspaceDefault, String> {
    tauri::async_runtime::spawn_blocking(move || inspect_workspace(variant, include_login_details.unwrap_or(true), app))
        .await.map_err(|_| "Kaynak durumu okunamadı.".to_string())?
}

fn inspect_workspace(variant: String, include_login_details: bool, app: tauri::AppHandle) -> Result<WorkspaceDefault, String> {
    if !["vencord", "equicord"].contains(&variant.as_str()) {
        return Err("Kaynak türü geçersiz.".into());
    }
    let root = app
        .path()
        .desktop_dir()
        .map_err(|_| "Masaüstü klasörü bulunamadı.")?
        .join(if variant == "vencord" {
            "Vencord"
        } else {
            "Equicord"
        });
    absolute(&root.to_string_lossy())?;
    let t = tools();
    Ok(WorkspaceDefault {
        userplugins: root.join("src/userplugins").to_string_lossy().into_owned(),
        login_plugin_installed: include_login_details && verify_login_plugin(&root.join("src/userplugins/discordasistan")).is_ok() && root.join("src/userplugins/discordasistan/native.ts").is_file(),
        login_plugin_ready: include_login_details && login_plugin_ready(&root, &variant),
        applied_clients: if include_login_details {
            ["stable", "ptb", "canary"].into_iter().filter(|c| crate::client_tools::source_applied(c, &root, &variant).unwrap_or(false)).map(str::to_string).collect()
        } else {
            Vec::new()
        },
        exists: root.exists(),
        valid: root.exists() && package(&root, &variant).is_ok(),
        root: root.to_string_lossy().into_owned(),
        node: t.node.is_file(),
        pnpm: t.pnpm.is_file(),
        git: t.git.is_file(),
    })
}
#[tauri::command]
pub async fn source_plugins(root: String, variant: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = absolute(&root)?;
        package(&root, &variant)?;
        plugins(&root)
    }).await.map_err(|_| err())?
}

#[tauri::command]
pub async fn source_open_folder(root: String, variant: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = absolute(&root)?;
        package(&path, &variant)?;
        let plugins = path.join("src/userplugins");
        let target = if plugins.is_dir() {
            plain(&plugins)?;
            plugins
        } else {
            path
        };
        Command::new("explorer.exe")
            .arg(target)
            .spawn()
            .map_err(|_| "Kaynak klasörü açılamadı.".to_string())?;
        Ok(())
    })
    .await
    .map_err(|_| err())?
}

#[tauri::command]
pub async fn plugin_catalog_fetch(id: String) -> Result<Vec<PluginFile>, String> {
    let items: Value =
        serde_json::from_str(include_str!("../../src/plugin-catalog.json")).map_err(|_| err())?;
    let item = items
        .as_array()
        .ok_or_else(err)?
        .iter()
        .find(|p| p["id"] == id)
        .ok_or("Eklenti katalogda bulunamadı.")?;
    let repo = item["repo"]
        .as_str()
        .ok_or_else(err)?
        .strip_prefix("https://github.com/")
        .ok_or_else(err)?;
    let client = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|_| err())?;
    let mut out = vec![];
    for key in ["url", "license"] {
        let raw = item[key].as_str().ok_or_else(err)?;
        let u = reqwest::Url::parse(raw).map_err(|_| err())?;
        let rest = u
            .path()
            .trim_start_matches('/')
            .strip_prefix(&format!("{repo}/"))
            .ok_or_else(err)?;
        let commit = rest.split('/').next().unwrap_or("");
        if u.host_str() != Some("raw.githubusercontent.com")
            || u.query().is_some()
            || commit.len() != 40
            || !commit.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err("Katalog kaynağı sabit bir GitHub commitine ait değil.".into());
        }
        let mut response = client
            .get(raw)
            .send()
            .await
            .map_err(|_| "Eklenti kaynağı alınamadı.")?;
        if !response.status().is_success() {
            return Err(format!("Kaynak HTTP {} döndürdü.", response.status()));
        }
        let mut bytes = vec![];
        while let Some(chunk) = response.chunk().await.map_err(|_| err())? {
            if bytes.len() + chunk.len() > 2 * 1024 * 1024 {
                return Err("Kaynak dosyası 2 MB sınırını aşıyor.".into());
            }
            bytes.extend_from_slice(&chunk);
        }
        let text = String::from_utf8(bytes).map_err(|_| "Eklenti metni UTF-8 değil.")?;
        let path = if key == "license" {
            "LICENSE.txt"
        } else if raw.ends_with(".tsx") {
            "index.tsx"
        } else {
            "index.ts"
        };
        out.push(PluginFile {
            path: path.into(),
            text,
        });
    }
    files(&out)?;
    Ok(out)
}
#[tauri::command]
pub async fn source_repo_plugin(
    repository: String,
    subfolder: String,
    app: tauri::AppHandle,
    request_id: String,
    state: tauri::State<'_, SourceBuild>,
) -> Result<Value, String> {
    let re = regex::Regex::new(
        r"^https://github\.com/([A-Za-z0-9_-]{1,100})/([A-Za-z0-9_.-]{1,100})(?:\.git)?/?$",
    )
    .unwrap();
    let cap = re
        .captures(&repository)
        .ok_or("GitHub adresi https://github.com/sahip/depo biçiminde olmalı.")?;
    let repo = cap[2].trim_end_matches(".git");
    if repo == "." || repo == ".." {
        return Err(err());
    }
    if subfolder
        .split('/')
        .filter(|p| !p.is_empty())
        .any(|p| name(p).is_err())
        || subfolder.starts_with('/')
        || subfolder.contains('\\')
    {
        return Err("Depo içindeki eklenti klasörü geçersiz.".into());
    }
    let base = folder(&app)?.join("plugin-imports");
    fs::create_dir_all(&base).map_err(|_| err())?;
    if request_id.is_empty()
        || request_id.len() > 40
        || !request_id.bytes().all(|b| b.is_ascii_digit())
    {
        return Err(err());
    }
    let id = request_id;
    let root = base.join(&id);
    let records = base.join(format!("{id}.json"));
    let repo_url = format!("https://github.com/{}/{}.git", &cap[1], repo);
    let plugin = if subfolder.is_empty() {
        repo.to_string()
    } else {
        subfolder.split('/').last().unwrap().to_string()
    };
    let subfolder = subfolder.clone();
    let receipt = Receipt {
        id: id.clone(),
        root: root.to_string_lossy().into_owned(),
        variant: "plugin".into(),
        action: Action::Clone,
        plugin: None,
        state: "running".into(),
        phase: "Eklenti kaynağı alınıyor".into(),
        logs: vec![],
        message: String::new(),
        backup: None,
        artifacts: vec![],
    };
    let job = Arc::new(Job {
        receipt: Mutex::new(receipt),
        cancel: AtomicBool::new(false),
        path: records,
    });

    {
        let mut s = state.0.lock().map_err(|_| err())?;
        if s.active
            .as_ref()
            .is_some_and(|j| j.receipt.lock().unwrap().state == "running")
        {
            return Err("Başka bir kaynak işlemi sürüyor.".into());
        }
        s.active = Some(job.clone());
    }
    let running = job.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let git = locate("git.exe").ok_or("Git bulunamadı.")?;
        let mut c = Command::new(&git);
        c.args([
            "-c",
            "core.hooksPath=NUL",
            "-c",
            "protocol.file.allow=never",
            "-c",
            "protocol.ext.allow=never",
            "clone",
            "--depth",
            "1",
            "--no-recurse-submodules",
            "--",
            &repo_url,
        ])
        .arg(&root);
        configure(&mut c);
        process(c, &job)?;
        let plugin_root = if subfolder.is_empty() {
            root.clone()
        } else {
            root.join(&subfolder)
        };
        for p in plugin_root.ancestors().take_while(|p| p.starts_with(&root)) {
            plain(p)?;
        }
        let mut output = vec![];
        fn collect(
            path: &Path,
            root: &Path,
            out: &mut Vec<PluginFile>,
            depth: usize,
            visited: &mut usize,
        ) -> Result<(), String> {
            *visited += 1;
            if depth > 16 || *visited > 2000 || out.len() > 200 {
                return Err("Eklenti 200 dosya sınırını aşıyor.".into());
            }
            for e in fs::read_dir(path).map_err(|_| err())? {
                let p = e.map_err(|_| err())?.path();
                let m = plain(&p)?;
                let n = p.file_name().and_then(|x| x.to_str()).ok_or_else(err)?;
                if n.starts_with('.') || n == "node_modules" {
                    continue;
                }
                if m.is_dir() {
                    collect(&p, root, out, depth + 1, visited)?;
                } else if m.is_file() {
                    let rel = p
                        .strip_prefix(root)
                        .map_err(|_| err())?
                        .to_string_lossy()
                        .replace('\\', "/");
                    if relative(&rel).is_err() {
                        continue;
                    }
                    let text = String::from_utf8(bounded(&p, 2 * 1024 * 1024)?)
                        .map_err(|_| "Kaynak dosyası UTF-8 değil.")?;
                    out.push(PluginFile { path: rel, text });
                }
            }
            Ok(())
        }
        collect(&plugin_root, &plugin_root, &mut output, 0, &mut 0)?;
        let license = root.join("LICENSE");
        if license.is_file() && !output.iter().any(|f| f.path == "LICENSE.txt") {
            output.push(PluginFile {
                path: "LICENSE.txt".into(),
                text: String::from_utf8(bounded(&license, 2 * 1024 * 1024)?).map_err(|_| err())?,
            });
        }
        files(&output)?;
        Ok(serde_json::json!({"plugin":plugin,"files":output,"repository":repo_url}))
    })
    .await
    .unwrap_or_else(|_| Err(err()));
    {
        let mut r = running.receipt.lock().map_err(|_| err())?;
        r.state = if running.cancel.load(Ordering::Relaxed) {
            "cancelled"
        } else if result.is_ok() {
            "succeeded"
        } else {
            "failed"
        }
        .into();
    }
    persist(&running);
    result
}
