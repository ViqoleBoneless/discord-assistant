use crate::network::{self, NativeRequest, Network};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::Manager as TauriManager;

#[derive(Default)]
pub struct Manager(Arc<Mutex<State>>);
#[derive(Default)]
struct State {
    plans: HashMap<String, Prepared>,
    job: Option<Arc<Job>>,
    ticking: bool,
    generation: u64,
    automation_actors: HashSet<String>,
}
struct Prepared {
    plan: Plan,
    at: Instant,
}
struct Job {
    receipt: Mutex<Receipt>,
    cancel: AtomicBool,
    path: PathBuf,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Step {
    pub label: String,
    method: String,
    path: String,
    data: Value,
    before: Value,
    reference: String,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Plan {
    pub ticket: String,
    pub actor: String,
    pub guild: String,
    pub command: String,
    pub title: String,
    pub steps: Vec<Step>,
    fingerprint: String,
    values: Value,
    local: Value,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Receipt {
    pub id: String,
    pub title: String,
    pub total: usize,
    pub processed: usize,
    pub state: String,
    pub message: String,
    pub results: Vec<String>,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Context {
    pub guild: Value,
    pub channels: Vec<Value>,
    pub roles: Vec<Value>,
    pub member: Value,
    pub actor: String,
}
fn stamp() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
        .to_string()
}
fn id(s: &str) -> Result<&str, String> {
    if !s.is_empty()
        && s.len() <= 20
        && s.as_bytes()[0] != b'0'
        && s.bytes().all(|b| b.is_ascii_digit())
        && s.parse::<u64>().is_ok()
    {
        Ok(s)
    } else {
        Err("Discord kimliği geçersiz.".into())
    }
}
fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}
fn bits(v: &Value) -> Result<u64, String> {
    v.as_str()
        .and_then(|s| s.parse().ok())
        .ok_or("İzin verisi okunamadı.".into())
}
fn hash(v: &Value) -> String {
    format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(v).unwrap_or_default())
    )
}
fn rows(v: Value) -> Result<Vec<Value>, String> {
    v.as_array()
        .cloned()
        .ok_or("Liste yanıtı okunamadı.".into())
}
fn api_request(auth: &str, method: &str, path: &str, data: Option<Value>) -> NativeRequest {
    let mut headers = HashMap::from([("authorization".into(), auth.into())]);
    if data.is_some() {
        headers.insert("content-type".into(), "application/json".into());
    }
    NativeRequest {
        url: format!("https://discord.com/api/v10{path}"),
        method: method.into(),
        headers,
        body: data.map(|value| value.to_string()),
    }
}
async fn api(
    c: &reqwest::Client,
    auth: &str,
    method: &str,
    path: &str,
    data: Option<Value>,
) -> Result<Value, String> {
    api_result(c, auth, method, path, data, true)
        .await
        .map_err(ApiError::message)
}

enum ApiError {
    RateLimited(Duration),
    Other(String),
}

impl ApiError {
    fn message(self) -> String {
        match self {
            Self::RateLimited(delay) => format!(
                "Discord hız sınırı bildirdi. Yaklaşık {} saniye sonra yeniden dene.",
                delay.as_secs_f64().ceil() as u64
            ),
            Self::Other(message) => message,
        }
    }
}

impl From<String> for ApiError {
    fn from(message: String) -> Self {
        Self::Other(message)
    }
}

impl From<&str> for ApiError {
    fn from(message: &str) -> Self {
        Self::Other(message.into())
    }
}

async fn api_result(
    c: &reqwest::Client,
    auth: &str,
    method: &str,
    path: &str,
    data: Option<Value>,
    wait_and_retry: bool,
) -> Result<Value, ApiError> {
    #[cfg(test)]
    if let Some(f) = test_transport::get(auth) {
        return f(method, path, data);
    }
    let request = api_request(auth, method, path, data);
    let r = if wait_and_retry {
        network::execute(request, c).await?
    } else {
        network::execute_once(request, c).await?
    };
    if r.status == 429 {
        return Err(ApiError::RateLimited(r.retry_delay()));
    }
    let body = r.body.as_str().unwrap_or("");
    let value: Value = if body.is_empty() {
        Value::Null
    } else {
        serde_json::from_str(body).map_err(|_| "Discord yanıtı okunamadı.")?
    };
    if !(200..300).contains(&r.status) {
        return Err(format!(
            "HTTP {}: {}",
            r.status,
            value["message"]
                .as_str()
                .unwrap_or("İşlem reddedildi.")
                .chars()
                .take(300)
                .collect::<String>()
        )
        .into());
    }
    Ok(value)
}
fn administrator(c: &Context) -> Result<bool, String> {
    if text(&c.guild, "owner_id") == c.actor {
        return Ok(true);
    }
    let owned = c.member["roles"]
        .as_array()
        .ok_or("Üye rolleri okunamadı.")?;
    let mut p = 0;
    for r in &c.roles {
        if text(r, "id") == text(&c.guild, "id") || owned.contains(&r["id"]) {
            p |= bits(&r["permissions"])?;
        }
    }
    Ok(p & 8 != 0)
}
async fn context(
    c: &reqwest::Client,
    auth: &str,
    actor: &str,
    guild: &str,
) -> Result<Context, String> {
    context_result(c, auth, actor, guild)
        .await
        .map_err(ApiError::message)
}

async fn context_result(
    c: &reqwest::Client,
    auth: &str,
    actor: &str,
    guild: &str,
) -> Result<Context, ApiError> {
    id(actor)?;
    id(guild)?;
    let me = api_result(c, auth, "GET", "/users/@me", None, true).await?;
    if text(&me, "id") != actor {
        return Err("Hesap değişti. Yeniden giriş yap.".into());
    }
    let g = api_result(c, auth, "GET", &format!("/guilds/{guild}"), None, true).await?;
    if text(&g, "id") != guild {
        return Err("Sunucu kimliği eşleşmiyor.".into());
    }
    let member = api_result(
        c,
        auth,
        "GET",
        &format!("/guilds/{guild}/members/{actor}"),
        None,
        true,
    )
    .await?;
    if text(&member["user"], "id") != actor {
        return Err("Sunucu üyeliği doğrulanamadı.".into());
    }
    let allowed_roles = format!("/guilds/{guild}/roles");
    let guild_channels = format!("/guilds/{guild}/channels");
    let mut roles = rows(api_result(c, auth, "GET", &allowed_roles, None, true).await?)?;
    let mut channels = rows(api_result(c, auth, "GET", &guild_channels, None, true).await?)?;
    roles.sort_by_key(|v| text(v, "id").to_owned());
    channels.sort_by_key(|v| text(v, "id").to_owned());
    let result = Context {
        guild: g,
        channels,
        roles,
        member,
        actor: actor.into(),
    };
    if !administrator(&result)? {
        return Err("Bu işlem için sunucu sahibi veya yönetici olmalısın.".into());
    }
    Ok(result)
}
async fn members(c: &reqwest::Client, auth: &str, guild: &str) -> Result<Vec<Value>, String> {
    let mut all = vec![];
    let mut after = String::new();
    let mut seen = HashSet::new();
    for _ in 0..100 {
        let page = rows(
            api(
                c,
                auth,
                "GET",
                &format!(
                    "/guilds/{guild}/members?limit=1000{}",
                    if after.is_empty() {
                        String::new()
                    } else {
                        format!("&after={after}")
                    }
                ),
                None,
            )
            .await?,
        )?;
        for m in &page {
            let uid = id(text(&m["user"], "id"))?;
            if !seen.insert(uid.to_owned()) || !m["roles"].is_array() {
                return Err("Tam üye listesi doğrulanamadı.".into());
            }
        }
        let done = page.len() < 1000;
        let next = page
            .iter()
            .map(|m| text(&m["user"], "id").parse::<u64>().unwrap_or(0))
            .max()
            .unwrap_or(0)
            .to_string();
        all.extend(page);
        if done {
            return Ok(all);
        }
        if next == after {
            return Err("Üye sayfalaması ilerlemiyor.".into());
        }
        after = next;
    }
    Err("Üye listesi 100.000 kayıt kapsamını aşıyor; eksik listeyle işlem başlatılmadı.".into())
}
fn manageable(c: &Context, r: &Value) -> bool {
    if text(r, "id") == text(&c.guild, "id") || r["managed"].as_bool().unwrap_or(false) {
        return false;
    }
    if text(&c.guild, "owner_id") == c.actor {
        return true;
    }
    let rank = |r: &Value| {
        (
            r["position"].as_i64().unwrap_or(0),
            std::cmp::Reverse(text(r, "id").parse::<u64>().unwrap_or(u64::MAX)),
        )
    };
    c.roles
        .iter()
        .filter(|x| {
            c.member["roles"]
                .as_array()
                .is_some_and(|a| a.contains(&x["id"]))
        })
        .any(|x| rank(x) > rank(r))
}
fn catalog() -> Value {
    serde_json::from_str(include_str!("../../src/manager-catalog.json")).unwrap()
}
fn validate_values(command: &str, v: &Value) -> Result<String, String> {
    let cat = catalog();
    let item = cat
        .as_array()
        .unwrap()
        .iter()
        .find(|c| text(c, "name") == command)
        .ok_or("Bilinmeyen yönetim işlemi.")?;
    let obj = v.as_object().ok_or("İşlem alanları geçersiz.")?;
    let options = item["options"].as_array().unwrap();
    for (key, value) in obj {
        let o = options
            .iter()
            .find(|o| text(o, "name") == key)
            .ok_or("Bilinmeyen işlem alanı.")?;
        match o["type"].as_i64().unwrap_or(3) {
            4 | 10 => {
                if !value.is_i64() {
                    return Err("Sayısal alan geçersiz.".into());
                }
            }
            5 => {
                if !value.is_boolean() {
                    return Err("Seçim alanı geçersiz.".into());
                }
            }
            _ => {
                if value.as_str().is_none_or(|s| s.len() > 10000) {
                    return Err("Metin alanı geçersiz.".into());
                }
            }
        }
        if let Some(choices) = o["choices"].as_array() {
            if !choices.is_empty() && !choices.iter().any(|ch| ch["value"] == *value) {
                return Err("İşlem seçeneği geçersiz.".into());
            }
        }
    }
    for o in options {
        if o["required"].as_bool() == Some(true)
            && (!obj.contains_key(text(o, "name")) || v[text(o, "name")] == "")
        {
            return Err(format!(
                "Zorunlu alan: {}",
                text(&o["name_localizations"], "tr")
            ));
        }
    }
    Ok(item["description_localizations"]["tr"]
        .as_str()
        .unwrap_or(command)
        .into())
}
fn add(
    steps: &mut Vec<Step>,
    label: String,
    method: &str,
    path: String,
    data: Value,
    before: Value,
    reference: &str,
) {
    steps.push(Step {
        label,
        method: method.into(),
        path,
        data,
        before,
        reference: reference.into(),
    });
}
fn copy_fields(v: &Value, keys: &[&str]) -> Value {
    let mut m = serde_json::Map::new();
    for k in keys {
        if let Some(x) = v.get(*k) {
            m.insert((*k).into(), x.clone());
        }
    }
    Value::Object(m)
}
fn is_channel_removal(command: &str) -> bool {
    matches!(command, "category-clear" | "category-delete" | "channel-bulk-delete")
}
fn channel_removal_snapshot(channel: &Value) -> Value {
    let mut snapshot = json!({
        "id": channel["id"],
        "name": channel["name"],
        "type": channel["type"],
        "parent_id": channel["parent_id"],
        "permission_overwrites": channel["permission_overwrites"],
    });
    if snapshot["permission_overwrites"].is_null() {
        snapshot["permission_overwrites"] = json!([]);
    }
    if let Some(overwrites) = snapshot["permission_overwrites"].as_array_mut() {
        overwrites.sort_by_key(|row| (text(row, "id").to_owned(), row["type"].as_u64()));
    }
    snapshot
}
fn created_reply(path: &str, wanted: &Value, actual: &Value) -> Result<(), String> {
    id(text(actual, "id"))?;
    fn subset(w: &Value, a: &Value) -> bool {
        match w {
            Value::Object(fields) => fields.iter().all(|(k, v)| subset(v, &a[k])),
            Value::Array(rows) => a.as_array().is_some_and(|list| {
                list.len() == rows.len() && rows.iter().zip(list).all(|(w, a)| subset(w, a))
            }),
            _ => w == a,
        }
    }
    for (key, value) in wanted.as_object().ok_or("Oluşturma gövdesi geçersiz.")? {
        if key == "position" {
            continue;
        }
        if key == "permission_overwrites" {
            let signature = |v: &Value| {
                let mut rows = v.as_array().cloned().unwrap_or_default();
                rows.sort_by_key(|r| (text(r, "id").to_string(), r["type"].as_u64()));
                rows
            };
            if signature(value) != signature(&actual[key]) {
                return Err(
                    "Oluşturulan kanalın izinleri eşleşmedi; kalan adımlar durduruldu.".into(),
                );
            }
        } else if !subset(value, &actual[key]) {
            return Err(format!(
                "{} oluşturma yanıtında {key} doğrulanamadı; kalan adımlar durduruldu.",
                if path.ends_with("/roles") {
                    "Rol"
                } else {
                    "Kanal"
                }
            ));
        }
    }
    Ok(())
}
fn channel_payload(v: &Value) -> Value {
    let mut out = copy_fields(
        v,
        &[
            "name",
            "type",
            "parent_id",
            "topic",
            "nsfw",
            "rate_limit_per_user",
            "bitrate",
            "user_limit",
            "permission_overwrites",
            "position",
            "available_tags",
            "default_reaction_emoji",
            "default_sort_order",
            "default_forum_layout",
            "default_thread_rate_limit_per_user",
            "default_auto_archive_duration",
            "rtc_region",
            "video_quality_mode",
            "flags",
        ],
    );
    if let Some(tags) = out["available_tags"].as_array_mut() {
        for tag in tags {
            if let Some(obj) = tag.as_object_mut() {
                obj.remove("id");
            }
        }
    }
    out
}
fn plan(c: &Context, command: &str, v: &Value, all: &[Value]) -> Result<Plan, String> {
    let title = validate_values(command, v)?;
    let g = text(&c.guild, "id");
    id(g)?;
    let mut steps = vec![];
    let mut local = Value::Null;
    let cat = text(v, "category");
    if !cat.is_empty()
        && !c
            .channels
            .iter()
            .any(|x| text(x, "id") == cat && x["type"] == 4)
    {
        return Err("Kategori bu sunucuda bulunamadı.".into());
    }
    if (text(v, "scope") == "category" || command == "category-sort") && cat.is_empty() {
        return Err("Önce bir kategori seç.".into());
    }
    let selected: Vec<_> = c
        .channels
        .iter()
        .filter(|x| x["type"] != 4 && (cat.is_empty() || text(x, "parent_id") == cat))
        .collect();
    let channel = |key: &str| {
        c.channels
            .iter()
            .find(|x| text(x, "id") == text(v, key))
            .ok_or("Kanal bu sunucuda bulunamadı.")
    };
    let role = |key: &str| {
        c.roles
            .iter()
            .find(|x| text(x, "id") == text(v, key))
            .ok_or("Rol bu sunucuda bulunamadı.")
    };
    match command {
        "category-clear" | "category-delete" | "channel-bulk-delete" => {
            if command != "channel-bulk-delete" && cat.is_empty() {
                return Err("Kategori seç.".into());
            }
            if cat.is_empty() && text(v, "keyword").is_empty() && v["uncategorized"] != true {
                return Err("Silinecek kanallar için arama veya kategori filtresi gerekli.".into());
            }
            for ch in selected {
                if (!text(v, "keyword").is_empty()
                    && !text(ch, "name").contains(text(v, "keyword")))
                    || (v["uncategorized"] == true && !ch["parent_id"].is_null())
                {
                    continue;
                }
                add(
                    &mut steps,
                    format!("Kanalı sil: {}", text(ch, "name")),
                    "DELETE",
                    format!("/channels/{}", text(ch, "id")),
                    Value::Null,
                    channel_removal_snapshot(ch),
                    "",
                );
            }
            if command == "category-delete" {
                let ch = c.channels.iter().find(|x| text(x, "id") == cat).unwrap();
                add(
                    &mut steps,
                    format!("Kategoriyi sil: {}", text(ch, "name")),
                    "DELETE",
                    format!("/channels/{cat}"),
                    Value::Null,
                    channel_removal_snapshot(ch),
                    "",
                );
            }
        }
        "channel-bulk-create" => {
            for name in text(v, "names")
                .split([',', '\n'])
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                if name.chars().count() > 100 {
                    return Err("Kanal adı 100 karakteri aşıyor.".into());
                }
                let mut data = json!({"name":name,"type":if text(v,"type")=="voice"{2}else{0}});
                if !cat.is_empty() {
                    data["parent_id"] = json!(cat)
                }
                add(
                    &mut steps,
                    format!("Kanal oluştur: {name}"),
                    "POST",
                    format!("/guilds/{g}/channels"),
                    data,
                    Value::Null,
                    "",
                );
            }
        }
        "channel-clone" | "channel-nuke" => {
            let ch = channel("channel")?;
            if ch["type"] == 4 && command == "channel-nuke" {
                return Err("Kategori sıfırlanamaz.".into());
            }
            let mut data = channel_payload(ch);
            if !text(v, "new_name").is_empty() {
                data["name"] = v["new_name"].clone()
            }
            add(
                &mut steps,
                format!("Kanalın kopyasını oluştur: {}", text(ch, "name")),
                "POST",
                format!("/guilds/{g}/channels"),
                data,
                Value::Null,
                "",
            );
            if command == "channel-nuke" {
                add(
                    &mut steps,
                    format!("Eski kanalı ve mesajlarını sil: {}", text(ch, "name")),
                    "DELETE",
                    format!("/channels/{}", text(ch, "id")),
                    Value::Null,
                    copy_fields(ch, &["id", "name", "type", "permission_overwrites"]),
                    "",
                );
            }
        }
        "category-sort" => {
            let mut list = selected;
            list.sort_by(|a, b| {
                let n = if text(v, "order") == "za" {
                    text(b, "name").cmp(text(a, "name"))
                } else {
                    text(a, "name").cmp(text(b, "name"))
                };
                if text(v, "order") == "type-az" {
                    a["type"].as_i64().cmp(&b["type"].as_i64()).then(n)
                } else {
                    n
                }
            });
            let positions: Vec<_> = list
                .iter()
                .enumerate()
                .map(|(i, c)| json!({"id":c["id"],"position":i}))
                .collect();
            if !positions.is_empty() {
                add(
                    &mut steps,
                    format!("{} kanalı sırala", positions.len()),
                    "PATCH",
                    format!("/guilds/{g}/channels"),
                    json!(positions),
                    Value::Null,
                    "",
                );
            }
        }
        "role-clone" => {
            let r = role("role")?;
            if !manageable(c, r) {
                return Err("Rol hiyerarşisi bu işleme izin vermiyor.".into());
            }
            let mut data =
                copy_fields(r, &["name", "permissions", "color", "hoist", "mentionable"]);
            data["name"] = v["new_name"].clone();
            if !text(v, "color").is_empty() {
                data["color"] = json!(u32::from_str_radix(
                    text(v, "color").trim_start_matches('#'),
                    16
                )
                .map_err(|_| "Renk #RRGGBB biçiminde olmalı.")?)
            }
            add(
                &mut steps,
                format!("Rolü kopyala: {}", text(r, "name")),
                "POST",
                format!("/guilds/{g}/roles"),
                data,
                Value::Null,
                "",
            );
        }
        "role-bulk-delete" => {
            if text(v, "filter") == "name" && text(v, "keyword").is_empty() {
                return Err("Rol arama filtresi gerekli.".into());
            }
            let used: HashSet<_> = all
                .iter()
                .flat_map(|m| {
                    m["roles"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(Value::as_str)
                })
                .collect();
            for r in &c.roles {
                if manageable(c, r)
                    && if text(v, "filter") == "empty" {
                        !used.contains(text(r, "id"))
                    } else {
                        text(r, "name").contains(text(v, "keyword"))
                    }
                {
                    add(
                        &mut steps,
                        format!("Rolü sil: {}", text(r, "name")),
                        "DELETE",
                        format!("/guilds/{g}/roles/{}", text(r, "id")),
                        Value::Null,
                        copy_fields(r, &["id", "name", "permissions", "managed"]),
                        "",
                    );
                }
            }
        }
        "role-give-all" | "role-take-all" | "role-assign-unassigned" | "temp-role" => {
            let r = role("role")?;
            if !manageable(c, r) {
                return Err("Rol yönetilemiyor.".into());
            }
            let rid = text(r, "id");
            let remove = command == "role-take-all";
            for m in all {
                let uid = id(text(&m["user"], "id"))?;
                if command == "temp-role" && uid != text(v, "user") {
                    continue;
                }
                let owned = m["roles"].as_array().ok_or("Üye rolleri eksik.")?;
                let filter = text(v, "target");
                if filter == "humans" && m["user"]["bot"] == true
                    || filter == "bots" && m["user"]["bot"] != true
                    || command == "role-assign-unassigned" && !owned.is_empty()
                {
                    continue;
                }
                if command == "temp-role" && owned.contains(&json!(rid)) {
                    return Err("Üyenin mevcut rolü süreli role dönüştürülmedi.".into());
                }
                if owned.contains(&json!(rid)) != remove {
                    continue;
                }
                add(
                    &mut steps,
                    format!(
                        "{} · {} → {}",
                        text(&m["user"], "username"),
                        if remove { "Rolü kaldır" } else { "Rolü ver" },
                        text(r, "name")
                    ),
                    if remove { "DELETE" } else { "PUT" },
                    format!("/guilds/{g}/members/{uid}/roles/{rid}"),
                    Value::Null,
                    json!({"member":uid,"role":rid,"has":remove}),
                    "",
                );
            }
            if command == "temp-role" {
                local = json!({"kind":"temp-role","user":v["user"],"role":v["role"],"seconds":duration(text(v,"duration"))?});
            }
        }
        "role-compare" => {
            let a = role("role1")?;
            let b = role("role2")?;
            local = json!({"comparison":{"first":a,"second":b,"only_first":(bits(&a["permissions"])?&!bits(&b["permissions"])?).to_string(),"only_second":(bits(&b["permissions"])?&!bits(&a["permissions"])?).to_string()}});
        }
        "slowmode" | "category-sync" | "channel-rename" | "permission-edit" | "category-perms"
        | "server-perms" | "lockdown" => {
            let mut targets = selected;
            if (command == "category-perms" && v["apply_to_category"] != false)
                || (command == "permission-edit" && v["include_parent"] == true)
            {
                if let Some(ch) = c.channels.iter().find(|x| text(x, "id") == cat) {
                    targets.push(ch)
                }
            }
            for ch in targets {
                let typ = ch["type"].as_i64().unwrap_or(-1);
                let path = format!("/channels/{}", text(ch, "id"));
                let data = match command {
                    "slowmode" => {
                        if ![0, 5, 15, 16].contains(&typ) {
                            continue;
                        }
                        let n = v["seconds"].as_i64().unwrap_or(-1);
                        if !(0..=21600).contains(&n) {
                            return Err("Yavaş mod 0–21600 saniye olmalı.".into());
                        }
                        json!({"rate_limit_per_user":n})
                    }
                    "category-sync" => {
                        let Some(parent) = c
                            .channels
                            .iter()
                            .find(|x| x["id"] == ch["parent_id"] && x["type"] == 4)
                        else {
                            continue;
                        };
                        json!({"permission_overwrites":parent["permission_overwrites"].as_array().ok_or("Kategori izinleri eksik.")?})
                    }
                    "channel-rename" => {
                        if text(v, "target") == "metin" && ![0, 5].contains(&typ)
                            || text(v, "target") == "ses" && ![2, 13].contains(&typ)
                        {
                            continue;
                        }
                        let name = text(ch, "name");
                        let changed = match text(v, "action") {
                            "on-ek" => format!("{}{name}", text(v, "text")),
                            "son-ek" => format!("{name}{}", text(v, "text")),
                            "kebab" | "temizle" => name
                                .to_lowercase()
                                .split_whitespace()
                                .collect::<Vec<_>>()
                                .join("-"),
                            _ => return Err("İsim düzenleme seçeneği geçersiz.".into()),
                        };
                        if changed.is_empty() || changed.chars().count() > 100 {
                            return Err("Kanal adı sınırı aşıldı.".into());
                        }
                        json!({"name":changed})
                    }
                    _ => {
                        if command == "lockdown" && ![0, 5].contains(&typ) {
                            continue;
                        }
                        if command == "server-perms"
                            && (text(v, "channel_type") == "text" && ![0, 5].contains(&typ)
                                || text(v, "channel_type") == "voice" && ![2, 13].contains(&typ))
                        {
                            continue;
                        }
                        let rid = if command == "lockdown" {
                            g
                        } else {
                            text(v, "role")
                        };
                        if !c.roles.iter().any(|r| text(r, "id") == rid) {
                            return Err("İzin rolü bu sunucuda değil.".into());
                        }
                        let mut ow = ch["permission_overwrites"]
                            .as_array()
                            .cloned()
                            .ok_or("Kanal izin kapsamı eksik.")?;
                        let i = ow
                            .iter()
                            .position(|x| text(x, "id") == rid && x["type"] == 0);
                        let mut item = i
                            .map(|n| ow[n].clone())
                            .unwrap_or(json!({"id":rid,"type":0,"allow":"0","deny":"0"}));
                        let action = text(v, "action");
                        if action == "reset" {
                            if let Some(i) = i {
                                ow.remove(i);
                            }
                        } else {
                            let key = if command == "lockdown" {
                                "SendMessages"
                            } else if command == "permission-edit" {
                                text(v, "permission")
                            } else if action.starts_with("view") {
                                "ViewChannel"
                            } else if action.starts_with("send") {
                                "SendMessages"
                            } else if action.starts_with("connect") {
                                "Connect"
                            } else {
                                "Speak"
                            };
                            let state = if command == "lockdown" {
                                if text(v, "state") == "lock" {
                                    "deny"
                                } else {
                                    "allow"
                                }
                            } else if command == "permission-edit" {
                                text(v, "state")
                            } else if action.contains("allow") {
                                "allow"
                            } else {
                                "deny"
                            };
                            let bit = permission_bit(key)?;
                            let mut allow = bits(&item["allow"])? & !bit;
                            let mut deny = bits(&item["deny"])? & !bit;
                            match state {
                                "allow" => allow |= bit,
                                "deny" => deny |= bit,
                                "neutral" => {}
                                _ => return Err("İzin durumu geçersiz.".into()),
                            }
                            item["allow"] = json!(allow.to_string());
                            item["deny"] = json!(deny.to_string());
                            if let Some(i) = i {
                                ow[i] = item
                            } else {
                                ow.push(item)
                            }
                        }
                        json!({"permission_overwrites":ow})
                    }
                };
                let before = copy_fields(
                    ch,
                    &data
                        .as_object()
                        .unwrap()
                        .keys()
                        .map(String::as_str)
                        .collect::<Vec<_>>(),
                );
                add(
                    &mut steps,
                    format!("{} · {}", text(ch, "name"), command),
                    "PATCH",
                    path,
                    data,
                    before,
                    "",
                );
            }
        }
        "backup-create" => {
            local = json!({"kind":"backup-create","snapshot":{"format":"discord-assistant-template","version":1,"source_guild_id":g,"name":c.guild["name"],"roles":c.roles,"channels":c.channels}})
        }
        "backup-list" | "backup-info" | "backup-delete" | "backup-load" | "backup-schedule"
        | "autorole-setup" | "server-counters" => local = json!({"kind":command,"values":v}),
        "channel-transcript" => {
            let ch = channel("channel")?;
            local = json!({"kind":"transcript","channel":ch["id"],"limit":v["limit"].as_u64().unwrap_or(250)});
        }
        "purge" | "emoji-steal" => local = json!({"kind":command,"values":v}),
        _ => return Err("İşlem desteklenmiyor.".into()),
    }
    if steps.len() > 100000 {
        return Err("İşlem kapsamı 100.000 adımı aşıyor.".into());
    }
    let fingerprint = if is_channel_removal(command) {
        hash(&json!(steps))
    } else {
        hash(&json!(c))
    };
    Ok(Plan {
        ticket: stamp(),
        actor: c.actor.clone(),
        guild: g.into(),
        command: command.into(),
        title,
        steps,
        fingerprint,
        values: v.clone(),
        local,
    })
}
fn duration(s: &str) -> Result<u64, String> {
    let m = regex::Regex::new(r"^([1-9][0-9]{0,5})(s|m|h|d)$").unwrap();
    let c = m
        .captures(s)
        .ok_or("Süre 30m, 2h veya 7d biçiminde olmalı.")?;
    Ok(c[1].parse::<u64>().unwrap()
        * match &c[2] {
            "d" => 86400,
            "h" => 3600,
            "m" => 60,
            _ => 1,
        })
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn write_json(path: &Path, v: &Value) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    fs::write(
        &tmp,
        serde_json::to_vec_pretty(v).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    fs::rename(tmp, path).map_err(|e| e.to_string())
}
fn read_tasks(dir: &Path) -> Result<Vec<Value>, String> {
    let p = dir.join("tasks.json");
    if !p.exists() {
        return Ok(vec![]);
    }
    if fs::metadata(&p).map_err(|e| e.to_string())?.len() > 16 * 1024 * 1024 {
        return Err("Yerel görev dosyası çok büyük.".into());
    }
    rows(
        serde_json::from_slice(&fs::read(p).map_err(|e| e.to_string())?)
            .map_err(|_| "Yerel görev kaydı okunamadı.")?,
    )
}
fn write_tasks(dir: &Path, tasks: &[Value]) -> Result<(), String> {
    write_json(&dir.join("tasks.json"), &json!(tasks))
}
fn record_before(job: &Job, label: &str) -> Result<(), String> {
    if job.cancel.load(Ordering::Relaxed) {
        return Err("Durduruldu. Kalan adımlar uygulanmadı.".into());
    }
    job.receipt.lock().unwrap().message = label.into();
    persist(job)
}
fn record_done(job: &Job, label: &str) -> Result<(), String> {
    {
        let mut r = job.receipt.lock().unwrap();
        r.processed += 1;
        r.results.push(label.into());
    }
    persist(job)
}
fn base64(data: &[u8]) -> String {
    const A: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for c in data.chunks(3) {
        let x = ((c[0] as u32) << 16)
            | ((c.get(1).copied().unwrap_or(0) as u32) << 8)
            | c.get(2).copied().unwrap_or(0) as u32;
        out.push(A[((x >> 18) & 63) as usize] as char);
        out.push(A[((x >> 12) & 63) as usize] as char);
        out.push(if c.len() > 1 {
            A[((x >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if c.len() > 2 {
            A[(x & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}
fn backup_path(dir: &Path, code: &str) -> Result<PathBuf, String> {
    if !regex::Regex::new(r"^[A-Za-z0-9_-]{1,100}(\.dtemplate)?$")
        .unwrap()
        .is_match(code)
    {
        return Err("Yedek kodu geçersiz.".into());
    }
    Ok(dir.join("backups").join(if code.ends_with(".dtemplate") {
        code.into()
    } else {
        format!("{code}.dtemplate")
    }))
}
async fn restore_backup(
    c: &reqwest::Client,
    auth: &str,
    p: &Plan,
    job: &Job,
    dir: &Path,
    ctx: &Context,
) -> Result<String, String> {
    let file = backup_path(dir, text(&p.values, "code"))?;
    if fs::metadata(&file).map_err(|e| e.to_string())?.len() > 2 * 1024 * 1024 {
        return Err("Şablon boyutu sınırı aşıldı.".into());
    }
    let t: Value = serde_json::from_slice(&fs::read(file).map_err(|e| e.to_string())?)
        .map_err(|_| "Şablon okunamadı.")?;
    if p.local["snapshot_hash"] != json!(hash(&t)) {
        return Err("Şablon dosyası incelemeden sonra değişti.".into());
    }
    crate::template_validation::validate(&t, &ctx.guild, &ctx.roles, &ctx.channels)?;
    // Resolve all non-local dependencies before the first mutation.
    let mut missing = HashSet::new();
    let mut members = HashSet::new();
    let mut emojis = HashSet::new();
    for ch in t["channels"].as_array().unwrap() {
        for ow in ch["permission_overwrites"].as_array().unwrap() {
            if ow["type"] == 1 {
                members.insert(text(ow, "id").to_owned());
            }
        }
        if let Some(e) = ch["default_reaction_emoji"]["emoji_id"].as_str() {
            emojis.insert(e.to_owned());
        }
        if let Some(tags) = ch["available_tags"].as_array() {
            for tag in tags {
                if let Some(e) = tag["emoji_id"].as_str() {
                    emojis.insert(e.to_owned());
                }
            }
        }
    }
    for uid in members {
        record_before(job, "Üye izin kapsamı doğrulanıyor…")?;
        match api(
            c,
            auth,
            "GET",
            &format!("/guilds/{}/members/{uid}", p.guild),
            None,
        )
        .await
        {
            Ok(m) if text(&m["user"], "id") == uid => {}
            Ok(_) => return Err("Hedef üye yanıtı doğrulanamadı.".into()),
            Err(e) if e.starts_with("HTTP 404") => {
                missing.insert(uid);
            }
            Err(e) => return Err(e),
        }
    }
    if !emojis.is_empty() {
        let existing =
            rows(api(c, auth, "GET", &format!("/guilds/{}/emojis", p.guild), None).await?)?;
        if emojis
            .iter()
            .any(|e| !existing.iter().any(|x| text(x, "id") == e))
        {
            return Err("Şablonun özel forum emojisi hedefte bulunamadı.".into());
        }
    }
    let roles = t["roles"].as_array().ok_or("Şablon rolleri eksik.")?;
    let channels = t["channels"].as_array().ok_or("Şablon kanalları eksik.")?;
    if roles.len() > 250 || channels.len() > 500 {
        return Err("Şablon kapsamı sınırı aşıldı.".into());
    }
    let source = id(text(&t, "source_guild_id"))?;
    let mut mapping = HashMap::from([(source.to_owned(), p.guild.clone())]);
    let mut category_map = HashMap::new();
    let mut ordered_roles = roles.iter().collect::<Vec<_>>();
    ordered_roles.sort_by_key(|r| std::cmp::Reverse(r["position"].as_i64().unwrap_or(0)));
    for r in ordered_roles {
        let rid = id(text(r, "id"))?;
        if rid == source || r["managed"] == true {
            continue;
        }
        let data = copy_fields(r, &["name", "permissions", "color", "hoist", "mentionable"]);
        bits(&data["permissions"])?;
        if text(&data, "name").is_empty() {
            return Err("Şablon rol adı eksik.".into());
        }
        let same: Vec<_> = ctx
            .roles
            .iter()
            .filter(|x| {
                x["managed"] != true
                    && text(x, "id") != p.guild
                    && !mapping.values().any(|id| id == text(x, "id"))
                    && crate::template_validation::same_role(r, x)
            })
            .collect();
        if same.len() == 1 {
            mapping.insert(rid.into(), text(same[0], "id").into());
            continue;
        }
        record_before(job, &format!("Rol oluşturuluyor: {}", text(r, "name")))?;
        let result = api(
            c,
            auth,
            "POST",
            &format!("/guilds/{}/roles", p.guild),
            Some(data.clone()),
        )
        .await?;
        created_reply(&format!("/guilds/{}/roles", p.guild), &data, &result)?;
        mapping.insert(rid.into(), id(text(&result, "id"))?.into());
        record_done(job, &format!("Rol: {} → {}", rid, text(&result, "id")))?;
    }
    let mut ordered = channels.iter().collect::<Vec<_>>();
    ordered.sort_by_key(|x| {
        (
            if x["type"] == 4 { 0 } else { 1 },
            x["position"].as_i64().unwrap_or(0),
        )
    });
    for ch in ordered {
        let old = id(text(ch, "id"))?;
        let typ = ch["type"].as_i64().unwrap_or(-1);
        if ![0, 2, 4, 5, 13, 15, 16].contains(&typ) {
            return Err("Şablon desteklenmeyen kanal türü içeriyor.".into());
        }
        let mut data = channel_payload(ch);
        if !ch["parent_id"].is_null() {
            let parent = category_map
                .get(text(ch, "parent_id"))
                .ok_or("Şablon üst kategorisi eşlenemedi.")?;
            data["parent_id"] = json!(parent)
        }
        let mut overwrites = vec![];
        for ow in ch["permission_overwrites"]
            .as_array()
            .ok_or("Şablon izinleri eksik.")?
        {
            let mut ow = ow.clone();
            bits(&ow["allow"])?;
            bits(&ow["deny"])?;
            if ow["type"] == 0 {
                ow["id"] = json!(mapping
                    .get(text(&ow, "id"))
                    .ok_or("İzin rolü eşlenemedi.")?)
            } else if ow["type"] == 1 {
                let uid = id(text(&ow, "id"))?;
                if missing.contains(uid) {
                    continue;
                }
            } else {
                return Err("Şablon izin türü geçersiz.".into());
            }
            overwrites.push(ow);
        }
        data["permission_overwrites"] = json!(overwrites);
        record_before(job, &format!("Kanal oluşturuluyor: {}", text(ch, "name")))?;
        let result = api(
            c,
            auth,
            "POST",
            &format!("/guilds/{}/channels", p.guild),
            Some(data.clone()),
        )
        .await?;
        created_reply(&format!("/guilds/{}/channels", p.guild), &data, &result)?;
        let created = id(text(&result, "id"))?;
        if typ == 4 {
            category_map.insert(old.to_owned(), created.to_owned());
        }
        record_done(job, &format!("Kanal: {old} → {created}"))?;
    }
    Ok(format!(
        "{} yeni rol/kanal oluşturuldu. Üye izinleri yalnız mevcut üyeler için korundu.",
        job.receipt.lock().unwrap().processed
    ))
}
fn permission_bit(s: &str) -> Result<u64, String> {
    let n = match s {
        "ViewChannel" => 10,
        "SendMessages" => 11,
        "ReadMessageHistory" => 16,
        "AddReactions" => 6,
        "Connect" => 20,
        "Speak" => 21,
        "Stream" => 9,
        "UseVAD" => 25,
        "ManageChannels" => 4,
        "ManageRoles" => 28,
        "ManageMessages" => 13,
        "ManageWebhooks" => 29,
        "EmbedLinks" => 14,
        "AttachFiles" => 15,
        "MentionEveryone" => 17,
        "CreatePublicThreads" => 35,
        "CreatePrivateThreads" => 36,
        "SendMessagesInThreads" => 38,
        "UseApplicationCommands" => 31,
        "RequestToSpeak" => 32,
        "ManageThreads" => 34,
        "ManageEvents" => 33,
        "UseExternalEmojis" => 18,
        "UseExternalStickers" => 37,
        _ => return Err("Desteklenmeyen kanal izni.".into()),
    };
    Ok(1u64 << n)
}
fn folder(app: &tauri::AppHandle, actor: &str) -> Result<PathBuf, String> {
    id(actor)?;
    let p = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("server-manager")
        .join(actor);
    fs::create_dir_all(&p).map_err(|e| e.to_string())?;
    Ok(p)
}
fn persist(job: &Job) -> Result<(), String> {
    let r = job.receipt.lock().map_err(|_| "İşlem kilidi açılamadı.")?;
    let tmp = job.path.with_extension("tmp");
    fs::write(&tmp, serde_json::to_vec(&*r).map_err(|e| e.to_string())?)
        .map_err(|_| "İşlem sonucu kaydedilemedi.")?;
    fs::rename(tmp, &job.path).map_err(|_| "İşlem kaydı güncellenemedi.".into())
}

#[tauri::command]
pub async fn manager_context(
    authorization: String,
    actor: String,
    guild: String,
    network: tauri::State<'_, Network>,
) -> Result<Context, String> {
    context(&network.0, &authorization, &actor, &guild).await
}
#[tauri::command]
pub async fn manager_report(
    authorization: String,
    actor: String,
    guild: String,
    command: String,
    values: Value,
    app: tauri::AppHandle,
    network: tauri::State<'_, Network>,
) -> Result<Value, String> {
    let ctx = context(&network.0, &authorization, &actor, &guild).await?;
    let dir = folder(&app, &actor)?;
    match command.as_str() {
        "backup-list" => {
            let path = dir.join("backups");
            if !path.exists() {
                return Ok(json!([]));
            }
            let mut out = vec![];
            for e in fs::read_dir(path)
                .map_err(|e| e.to_string())?
                .take(500)
                .filter_map(Result::ok)
            {
                let path = e.path();
                if path.extension().is_none_or(|x| x != "dtemplate") {
                    continue;
                }
                let m = fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
                if !m.is_file() || m.file_type().is_symlink() || m.len() > 2 * 1024 * 1024 {
                    continue;
                }
                if let Ok(t) =
                    serde_json::from_slice::<Value>(&fs::read(&path).map_err(|e| e.to_string())?)
                {
                    out.push(json!({"code":e.file_name().to_string_lossy(),"name":t["name"],"roles":t["roles"].as_array().map(Vec::len),"channels":t["channels"].as_array().map(Vec::len)}));
                }
            }
            Ok(json!(out))
        }
        "backup-info" => {
            let path = backup_path(&dir, text(&values, "code"))?;
            if fs::metadata(&path).map_err(|e| e.to_string())?.len() > 2 * 1024 * 1024 {
                return Err("Şablon çok büyük.".into());
            }
            serde_json::from_slice(&fs::read(path).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())
        }
        "role-compare" => {
            let p = plan(&ctx, &command, &values, &[])?;
            Ok(p.local["comparison"].clone())
        }
        "autorole-setup" if text(&values, "action") == "status" => Ok(json!(read_tasks(&dir)?
            .into_iter()
            .filter(|t| text(t, "guild") == guild && text(t, "kind") == "autorole")
            .collect::<Vec<_>>())),
        _ => Err("Bu işlem salt okunur rapor olarak çalıştırılamaz.".into()),
    }
}
#[tauri::command]
pub async fn manager_prepare(
    authorization: String,
    actor: String,
    guild: String,
    command: String,
    values: Value,
    app: tauri::AppHandle,
    network: tauri::State<'_, Network>,
    state: tauri::State<'_, Manager>,
) -> Result<Plan, String> {
    let c = context(&network.0, &authorization, &actor, &guild).await?;
    let all = if [
        "role-give-all",
        "role-take-all",
        "role-assign-unassigned",
        "autorole-setup",
    ]
    .contains(&command.as_str())
        || command == "role-bulk-delete" && text(&values, "filter") == "empty"
    {
        members(&network.0, &authorization, &guild).await?
    } else if command == "temp-role" {
        vec![
            api(
                &network.0,
                &authorization,
                "GET",
                &format!(
                    "/guilds/{}/members/{}",
                    id(&guild)?,
                    id(text(&values, "user"))?
                ),
                None,
            )
            .await?,
        ]
    } else {
        vec![]
    };
    let mut p = plan(&c, &command, &values, &all)?;
    if command == "purge" {
        let channel = id(text(&values, "channel"))?;
        if !c.channels.iter().any(|x| text(x, "id") == channel) {
            return Err("Kanal bu sunucuda değil.".into());
        }
        let amount = values["amount"].as_u64().unwrap_or(0);
        if !(1..=100).contains(&amount) {
            return Err("Mesaj sayısı 1–100 olmalı.".into());
        }
        let found = rows(
            api(
                &network.0,
                &authorization,
                "GET",
                &format!("/channels/{channel}/messages?limit=100"),
                None,
            )
            .await?,
        )?;
        let messages: Vec<_> = found
            .into_iter()
            .take(amount as usize)
            .filter(|m| {
                m["pinned"] != true
                    && (text(&values, "user").is_empty()
                        || text(&m["author"], "id") == text(&values, "user"))
            })
            .collect();
        p.local["messages"] = json!(messages);
        p.steps = messages
            .iter()
            .map(|m| Step {
                label: format!(
                    "Mesajı sil: {} · {}",
                    text(m, "id"),
                    text(m, "content").chars().take(100).collect::<String>()
                ),
                method: String::new(),
                path: String::new(),
                data: Value::Null,
                before: Value::Null,
                reference: String::new(),
            })
            .collect();
    }

    if command == "backup-load" {
        let file = backup_path(&folder(&app, &actor)?, text(&values, "code"))?;
        if fs::metadata(&file).map_err(|e| e.to_string())?.len() > 2 * 1024 * 1024 {
            return Err("Şablon çok büyük.".into());
        }
        let snapshot: Value = serde_json::from_slice(&fs::read(file).map_err(|e| e.to_string())?)
            .map_err(|_| "Şablon okunamadı.")?;
        crate::template_validation::validate(&snapshot, &c.guild, &c.roles, &c.channels)?;
        p.local["snapshot_hash"] = json!(hash(&snapshot));
        for (key, title) in [("roles", "Rol"), ("channels", "Kanal")] {
            for item in snapshot[key].as_array().ok_or("Şablon kapsamı eksik.")? {
                if key == "roles"
                    && (item["id"] == snapshot["source_guild_id"]
                        || item["managed"] == true
                        || c.roles.iter().any(|r| {
                            r["managed"] != true && crate::template_validation::same_role(item, r)
                        }))
                {
                    continue;
                }
                p.steps.push(Step {
                    label: format!("{title}: {} · {}", text(item, "name"), text(item, "id")),
                    method: String::new(),
                    path: String::new(),
                    data: Value::Null,
                    before: Value::Null,
                    reference: String::new(),
                });
            }
        }
    }
    if command == "emoji-steal" {
        let re = regex::Regex::new(r"^<(a?):([A-Za-z0-9_]{2,32}):([1-9][0-9]{0,19})>$").unwrap();
        if !re.is_match(text(&values, "emoji")) {
            return Err("Özel emoji biçimi geçersiz.".into());
        }
        p.steps.push(Step {
            label: format!("Sunucuya emoji ekle: {}", text(&values, "emoji")),
            method: String::new(),
            path: String::new(),
            data: Value::Null,
            before: Value::Null,
            reference: String::new(),
        });
    }
    if command == "server-counters" {
        let tasks = read_tasks(&folder(&app, &actor)?)?;
        p.local["tasks_hash"] = json!(hash(&json!(tasks)));
        let labels: Vec<String> = if text(&values, "action") == "setup" {
            vec![
                "Üye sayacı ses kanalı oluştur".into(),
                "Boost sayacı ses kanalı oluştur".into(),
            ]
        } else {
            tasks
                .iter()
                .filter(|t| text(t, "guild") == guild && text(t, "kind") == "counter")
                .map(|t| format!("Sayaç kanalını sil: {}", text(t, "channel")))
                .collect()
        };
        for label in labels {
            p.steps.push(Step {
                label,
                method: String::new(),
                path: String::new(),
                data: Value::Null,
                before: Value::Null,
                reference: String::new(),
            });
        }
    }
    let mut s = state.0.lock().map_err(|_| "İşlem kilidi açılamadı.")?;
    if s.job
        .as_ref()
        .is_some_and(|j| j.receipt.lock().unwrap().state == "running")
    {
        return Err("Önce etkin yönetim işlemini tamamla.".into());
    }
    s.plans.clear();
    s.plans.insert(
        p.ticket.clone(),
        Prepared {
            plan: p.clone(),
            at: Instant::now(),
        },
    );
    Ok(p)
}
#[tauri::command]
pub async fn manager_execute(
    authorization: String,
    actor: String,
    ticket: String,
    app: tauri::AppHandle,
    network: tauri::State<'_, Network>,
    state: tauri::State<'_, Manager>,
) -> Result<String, String> {
    let p = {
        let mut s = state.0.lock().map_err(|_| "İşlem kilidi açılamadı.")?;
        if s.job
            .as_ref()
            .is_some_and(|j| j.receipt.lock().unwrap().state == "running")
        {
            return Err("Yönetim işlemi zaten sürüyor.".into());
        }
        s.plans
            .remove(&ticket)
            .ok_or("İnceleme kaydı kullanılmış veya bulunamadı.")?
    };
    if p.at.elapsed() > Duration::from_secs(600) || p.plan.actor != actor {
        return Err("Hesap veya onay süresi değişti; tekrar incele.".into());
    }
    let dir = folder(&app, &actor)?;
    let jid = stamp();
    let r = Receipt {
        id: jid.clone(),
        title: p.plan.title.clone(),
        total: p.plan.steps.len(),
        processed: 0,
        state: "running".into(),
        message: "Başlıyor…".into(),
        results: vec![],
    };
    let path = dir.join(format!("job-{jid}.json"));
    let mut reservation = state.0.lock().map_err(|_| "İşlem kilidi açılamadı.")?;
    if reservation.ticking
        || reservation
            .job
            .as_ref()
            .is_some_and(|j| j.receipt.lock().unwrap().state == "running")
    {
        return Err("Başka bir yönetim işlemi başladı; tekrar incele.".into());
    }
    fs::write(&path, serde_json::to_vec(&r).unwrap())
        .map_err(|_| "İşlem kaydı oluşturulamadı; değişiklik yapılmadı.")?;
    let job = Arc::new(Job {
        receipt: Mutex::new(r),
        cancel: AtomicBool::new(false),
        path,
    });
    reservation.job = Some(job.clone());
    drop(reservation);
    let client = network.0.clone();
    tauri::async_runtime::spawn(async move {
        let result = run(&client, &authorization, p.plan, &job, &dir).await;
        {
            let mut r = job.receipt.lock().unwrap();
            match result {
                Ok(message) => {
                    r.state = if job.cancel.load(Ordering::Relaxed) {
                        "cancelled"
                    } else {
                        "succeeded"
                    }
                    .into();
                    r.message = message
                }
                Err(e) => {
                    r.state = "failed".into();
                    r.message = e
                }
            }
        }
        let _ = persist(&job);
    });
    Ok(jid)
}
async fn retry_channel_request<T, F>(
    job: &Job,
    budget: &mut Duration,
    mut request: impl FnMut() -> F,
) -> Result<Option<T>, String>
where
    F: std::future::Future<Output = Result<T, ApiError>> + Send,
{
    while !job.cancel.load(Ordering::Relaxed) {
        match request().await {
            Ok(value) => return Ok(Some(value)),
            Err(ApiError::RateLimited(delay)) if delay <= *budget => {
                *budget -= delay;
                job.receipt.lock().unwrap().message = format!(
                    "Discord hız sınırı bildirdi. İşlem yaklaşık {} saniye sonra devam edecek.",
                    delay.as_secs_f64().ceil() as u64
                );
                persist(job)?;
                let until = Instant::now() + delay;
                while !job.cancel.load(Ordering::Relaxed) {
                    let remaining = until.saturating_duration_since(Instant::now());
                    if remaining.is_zero() {
                        break;
                    }
                    tokio::time::sleep(remaining.min(Duration::from_millis(200))).await;
                }
            }
            Err(error) => return Err(error.message()),
        }
    }
    Ok(None)
}

async fn delete_reviewed_channel(
    c: &reqwest::Client,
    auth: &str,
    p: &Plan,
    step: &Step,
    job: &Job,
) -> Result<bool, ApiError> {
    let current = if p.command == "category-delete" && step.before["type"] == 4 {
        let path = format!("/guilds/{}/channels", p.guild);
        let channels = rows(api_result(c, auth, "GET", &path, None, true).await?)?;
        let category = text(&step.before, "id");
        if channels
            .iter()
            .any(|channel| text(channel, "parent_id") == category)
        {
            return Err(
                "Kategoride önizlemedeki silme kapsamı dışında kanal var. Yeniden incele.".into(),
            );
        }
        channels
            .into_iter()
            .find(|channel| text(channel, "id") == category)
            .ok_or("Kategori artık bulunamıyor.")?
    } else {
        api_result(c, auth, "GET", &step.path, None, true).await?
    };
    if channel_removal_snapshot(&current) != step.before {
        return Err("Silinecek hedef önizlemeden sonra değişti. Kalan adımlar uygulanmadı.".into());
    }
    if job.cancel.load(Ordering::Relaxed) {
        return Ok(false);
    }
    api_result(c, auth, "DELETE", &step.path, None, false)
        .await
        .map_err(|error| match error {
            ApiError::Other(message) => ApiError::Other(format!(
                "{}: {message} Hedefin durumunu Discord'da kontrol et.", step.label
            )),
            limit => limit,
        })?;
    Ok(true)
}

fn run_summary(job: &Job, total: usize) -> String {
    format!(
        "{}/{total} adım doğrulandı.{}",
        job.receipt.lock().unwrap().processed,
        if job.cancel.load(Ordering::Relaxed) {
            " Durduruldu."
        } else {
            ""
        }
    )
}

async fn run(
    c: &reqwest::Client,
    auth: &str,
    p: Plan,
    job: &Arc<Job>,
    dir: &Path,
) -> Result<String, String> {
    if p.command.starts_with("account:") {
        return run_account(c, auth, &p, job).await;
    }
    let removes_channels = is_channel_removal(&p.command);
    let mut rate_budget = Duration::from_secs(120);
    let current = if removes_channels {
        let Some(current) = retry_channel_request(job, &mut rate_budget, || {
            context_result(c, auth, &p.actor, &p.guild)
        })
        .await? else {
            return Ok(run_summary(job, p.steps.len()));
        };
        current
    } else {
        context(c, auth, &p.actor, &p.guild).await?
    };
    if removes_channels {
        let unchanged = plan(&current, &p.command, &p.values, &[])
            .is_ok_and(|fresh| fresh.fingerprint == p.fingerprint);
        if !unchanged {
            return Err("Silme kapsamı önizlemeden sonra değişti. Hiçbir adım başlamadı. Yeniden incele.".into());
        }
    } else if hash(&json!(current)) != p.fingerprint {
        return Err(
            "Sunucu önizlemeden sonra değişti. Hiçbir adım başlamadı; yeniden incele.".into(),
        );
    }
    if !p.local.is_null() && text(&p.local, "kind") != "temp-role" {
        return run_local(c, auth, &p, job, dir, &current).await;
    }
    if text(&p.local, "kind") == "temp-role" && !p.steps.is_empty() {
        // Persist cleanup before the grant. A lost PUT response must not leave an untracked role.
        let mut tasks = read_tasks(dir)?;
        tasks.push(json!({"id":stamp(),"actor":p.actor,"guild":p.guild,"kind":"remove-role","user":p.local["user"],"role":p.local["role"],"due":now()+p.local["seconds"].as_u64().unwrap_or(0),"enabled":true}));
        write_tasks(dir, &tasks)
            .map_err(|_| "Süreli rolün geri alma kaydı yazılamadı; rol verilmedi.")?;
        job.receipt.lock().unwrap().results.push("Süreli rolün geri alma görevi verilişten önce kaydedildi. Otomasyonlar etkinleştirildiğinde süresi gelen rol kontrol edilir.".into());
        persist(job)?;
    }
    for (index, s) in p.steps.iter().enumerate() {
        if job.cancel.load(Ordering::Relaxed) {
            break;
        }
        if index > 0 && index % 20 == 0 {
            if removes_channels {
                if retry_channel_request(job, &mut rate_budget, || {
                    context_result(c, auth, &p.actor, &p.guild)
                })
                .await?
                .is_none()
                {
                    break;
                }
            } else {
                context(c, auth, &p.actor, &p.guild).await?;
            }
        }
        if s.before.get("member").is_some() {
            let m = api(
                c,
                auth,
                "GET",
                &format!("/guilds/{}/members/{}", p.guild, text(&s.before, "member")),
                None,
            )
            .await?;
            if m["roles"].as_array().is_none_or(|a| {
                a.contains(&s.before["role"]) != s.before["has"].as_bool().unwrap_or(false)
            }) {
                return Err(
                    "Üyenin rolü önizlemeden sonra değişti. Kalan adımlar uygulanmadı.".into(),
                );
            }
        } else if !removes_channels && !s.before.is_null() {
            let now = if s.path.starts_with("/channels/") {
                api(c, auth, "GET", &s.path, None).await?
            } else {
                let all =
                    rows(api(c, auth, "GET", &format!("/guilds/{}/roles", p.guild), None).await?)?;
                all.into_iter()
                    .find(|r| s.path.rsplit('/').next() == Some(text(r, "id")))
                    .ok_or("Rol artık bulunamıyor.")?
            };
            if s.before
                .as_object()
                .unwrap()
                .iter()
                .any(|(k, v)| now[k] != *v)
            {
                return Err("Hedef önizlemeden sonra değişti. Kalan adımlar uygulanmadı.".into());
            }
        }
        {
            let mut r = job.receipt.lock().unwrap();
            r.message = format!("{}/{} · {}", index + 1, p.steps.len(), s.label);
        }
        persist(job)?;
        if job.cancel.load(Ordering::Relaxed) {
            break;
        }
        let response = if removes_channels {
            let deleted = retry_channel_request(job, &mut rate_budget, || {
                delete_reviewed_channel(c, auth, &p, s, job)
            })
            .await?;
            if deleted != Some(true) {
                break;
            }
            Value::Null
        } else {
            api(
                c,
                auth,
                &s.method,
                &s.path,
                if s.data.is_null() {
                    None
                } else {
                    Some(s.data.clone())
                },
            )
            .await
            .map_err(|e| {
                format!(
                    "{}: {e} Son yazmanın sonucu belirsiz olabilir; otomatik tekrar yapılmaz.",
                    s.label
                )
            })?
        };
        if s.method == "POST" {
            created_reply(&s.path, &s.data, &response)?;
        }
        {
            let mut r = job.receipt.lock().unwrap();
            r.processed += 1;
            r.results.push(if s.method == "POST" {
                format!("{} → {}", s.label, text(&response, "id"))
            } else {
                s.label.clone()
            });
        }
        persist(job)?;
        tokio::time::sleep(Duration::from_millis(300)).await;
    }
    Ok(run_summary(job, p.steps.len()))
}
async fn run_local(
    c: &reqwest::Client,
    auth: &str,
    p: &Plan,
    job: &Arc<Job>,
    dir: &Path,
    ctx: &Context,
) -> Result<String, String> {
    let kind = text(&p.local, "kind");
    let backups = dir.join("backups");
    fs::create_dir_all(&backups).map_err(|e| e.to_string())?;
    if kind == "backup-create" {
        let path = backups.join(format!("{}-{}.dtemplate", p.guild, stamp()));
        fs::write(
            &path,
            serde_json::to_vec_pretty(&p.local["snapshot"]).unwrap(),
        )
        .map_err(|e| e.to_string())?;
        return Ok(format!("Sunucu şablonu kaydedildi: {}", path.display()));
    }
    if kind == "backup-list" {
        let mut files = fs::read_dir(backups)
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .filter(|e| e.path().extension().is_some_and(|s| s == "dtemplate"))
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect::<Vec<_>>();
        files.sort();
        return Ok(files.join("\n"));
    }
    if kind == "backup-info" || kind == "backup-delete" {
        let code = text(&p.values, "code");
        if !regex::Regex::new(r"^[A-Za-z0-9_-]{1,100}(\.dtemplate)?$")
            .unwrap()
            .is_match(code)
        {
            return Err("Yedek kodu geçersiz.".into());
        }
        let path = backups.join(if code.ends_with(".dtemplate") {
            code.into()
        } else {
            format!("{code}.dtemplate")
        });
        if kind == "backup-delete" {
            fs::remove_file(path).map_err(|e| e.to_string())?;
            return Ok("Yerel sunucu şablonu silindi.".into());
        }
        return fs::read_to_string(path).map_err(|e| e.to_string());
    }
    if let Some(compare) = p.local.get("comparison") {
        return Ok(serde_json::to_string_pretty(compare).unwrap());
    }
    if kind == "backup-load" {
        return restore_backup(c, auth, p, job, dir, ctx).await;
    }
    if kind == "transcript" {
        let channel = id(text(&p.local, "channel"))?;
        let limit = p.local["limit"].as_u64().unwrap_or(250);
        if limit == 0 || limit > 100000 {
            return Err("Transcript sınırı 1–100.000 mesaj olmalı.".into());
        }
        let mut list = vec![];
        let mut before = String::new();
        while list.len() < limit as usize && !job.cancel.load(Ordering::Relaxed) {
            let page = rows(
                api(
                    c,
                    auth,
                    "GET",
                    &format!(
                        "/channels/{channel}/messages?limit=100{}",
                        if before.is_empty() {
                            String::new()
                        } else {
                            format!("&before={before}")
                        }
                    ),
                    None,
                )
                .await?,
            )?;
            if page.is_empty() {
                break;
            }
            let next = id(text(page.last().unwrap(), "id"))?.to_string();
            if !before.is_empty() && next.parse::<u64>().unwrap() >= before.parse::<u64>().unwrap()
            {
                return Err("Mesaj sayfalaması ilerlemiyor.".into());
            }
            let done = page.len() < 100;
            let take = (limit as usize - list.len()).min(page.len());
            list.extend(page.into_iter().take(take));
            before = next;
            if done {
                break;
            }
        }
        let output = dir.join("transcripts");
        fs::create_dir_all(&output).map_err(|e| e.to_string())?;
        let name = format!("{channel}-{}", stamp());
        write_json(&output.join(format!("{name}.json")), &json!(list))?;
        let escape = |s: &str| {
            s.replace('&', "&amp;")
                .replace('<', "&lt;")
                .replace('>', "&gt;")
                .replace('"', "&quot;")
        };
        let mut html=String::from("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>Studio transcript</title><style>body{font:15px system-ui;background:#f6f5f1;max-width:900px;margin:40px auto;padding:20px}article{background:#fff;padding:20px;margin:8px 0;border-radius:12px}p{white-space:pre-wrap;overflow-wrap:anywhere}small{color:#666}</style>");
        for m in &list {
            html.push_str(&format!(
                "<article><b>{}</b> <small>{}</small><p>{}</p></article>",
                escape(text(&m["author"], "username")),
                escape(text(m, "timestamp")),
                escape(text(m, "content"))
            ))
        }
        fs::write(output.join(format!("{name}.html")), html).map_err(|e| e.to_string())?;
        return Ok(format!(
            "{} mesaj JSON ve HTML olarak kaydedildi: {}{}",
            list.len(),
            output.display(),
            if job.cancel.load(Ordering::Relaxed) {
                " · Kısmi kayıt"
            } else {
                ""
            }
        ));
    }
    if kind == "purge" {
        let channel = id(text(&p.values, "channel"))?;
        if !ctx.channels.iter().any(|x| text(x, "id") == channel) {
            return Err("Kanal bu sunucuda değil.".into());
        }
        let amount = p.values["amount"].as_u64().ok_or("Mesaj sayısı gerekli.")?;
        if !(1..=100).contains(&amount) {
            return Err("Mesaj sayısı 1–100 olmalı.".into());
        }
        let found = rows(
            api(
                c,
                auth,
                "GET",
                &format!("/channels/{channel}/messages?limit=100"),
                None,
            )
            .await?,
        )?;
        let chosen: Vec<_> = found
            .into_iter()
            .take(amount as usize)
            .filter(|m| {
                m["pinned"] != true
                    && (text(&p.values, "user").is_empty()
                        || text(&m["author"], "id") == text(&p.values, "user"))
            })
            .collect();
        if p.local["messages"] != json!(chosen) {
            return Err(
                "Mesajlar önizlemeden sonra değişti. Yeniden incele; silme başlamadı.".into(),
            );
        }
        for m in chosen {
            if job.cancel.load(Ordering::Relaxed) {
                break;
            }
            let path = format!("/channels/{channel}/messages/{}", id(text(&m, "id"))?);
            let fresh = api(c, auth, "GET", &path, None).await?;
            if fresh["content"] != m["content"]
                || fresh["author"]["id"] != m["author"]["id"]
                || fresh["pinned"] == true
            {
                return Err("Mesaj değişti; kalan silmeler durduruldu.".into());
            }
            record_before(job, &format!("Mesaj siliniyor: {}", text(&m, "id")))?;
            api(c, auth, "DELETE", &path, None).await?;
            record_done(job, &format!("Mesaj silindi: {}", text(&m, "id")))?;
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
        return Ok(format!(
            "{} mesaj silme doğrulandı.",
            job.receipt.lock().unwrap().processed
        ));
    }
    if kind == "emoji-steal" {
        let re = regex::Regex::new(r"^<(a?):([A-Za-z0-9_]{2,32}):([1-9][0-9]{0,19})>$").unwrap();
        let cap = re
            .captures(text(&p.values, "emoji"))
            .ok_or("Emoji <:ad:id> veya <a:ad:id> biçiminde olmalı.")?;
        let ext = if &cap[1] == "a" { "gif" } else { "png" };
        let name = if text(&p.values, "name").is_empty() {
            &cap[2]
        } else {
            text(&p.values, "name")
        };
        if !regex::Regex::new(r"^[A-Za-z0-9_]{2,32}$")
            .unwrap()
            .is_match(name)
        {
            return Err("Emoji adı 2–32 harf/rakam/alt çizgi olmalı.".into());
        }
        let existing =
            rows(api(c, auth, "GET", &format!("/guilds/{}/emojis", p.guild), None).await?)?;
        if existing.iter().any(|e| text(e, "name") == name) {
            return Err("Aynı adlı emoji mevcut; üzerine yazılmadı.".into());
        }
        let response = network::execute(
            NativeRequest {
                url: format!("https://cdn.discordapp.com/emojis/{}.{}", &cap[3], ext),
                method: "GET".into(),
                headers: HashMap::new(),
                body: None,
            },
            c,
        )
        .await?;
        let bytes: Vec<u8> =
            serde_json::from_value(response.body).map_err(|_| "Emoji görseli okunamadı.")?;
        if response.status != 200
            || bytes.len() > 256 * 1024
            || !(ext == "png" && bytes.starts_with(b"\x89PNG\r\n\x1a\n")
                || ext == "gif" && (bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a")))
        {
            return Err("Emoji görseli biçim veya boyut sınırında değil.".into());
        }
        record_before(job, "Emoji ekleniyor")?;
        let created = api(
            c,
            auth,
            "POST",
            &format!("/guilds/{}/emojis", p.guild),
            Some(json!({"name":name,"image":format!("data:image/{ext};base64,{}",base64(&bytes))})),
        )
        .await?;
        record_done(job, &format!("Emoji eklendi: {}", text(&created, "id")))?;
        return Ok("Emoji eklendi.".into());
    }
    if ["backup-schedule", "autorole-setup", "server-counters"].contains(&kind) {
        let mut tasks = read_tasks(dir)?;
        if kind == "server-counters" && p.local["tasks_hash"] != json!(hash(&json!(tasks))) {
            return Err("Sayaç kayıtları incelemeden sonra değişti.".into());
        }
        let task_kind = match kind {
            "backup-schedule" => "backup",
            "autorole-setup" => "autorole",
            _ => "counter",
        };
        if text(&p.values, "state") == "status" {
            return Ok(serde_json::to_string_pretty(&tasks).unwrap());
        }
        let old: Vec<_> = tasks
            .iter()
            .filter(|t| text(t, "guild") == p.guild && text(t, "kind") == task_kind)
            .cloned()
            .collect();
        let enabling = if kind == "backup-schedule" {
            text(&p.values, "state") == "enable"
        } else if kind == "autorole-setup" {
            p.values["disable"] != true
        } else {
            text(&p.values, "action") == "setup"
        };
        if kind == "server-counters" && !old.is_empty() && enabling {
            return Err("Sayaçlar zaten kurulu; mevcut görevleri kaldır veya düzenle.".into());
        }
        if kind == "server-counters" && !enabling {
            for t in &old {
                let cid = id(text(t, "channel"))?;
                let ch = api(c, auth, "GET", &format!("/channels/{cid}"), None).await?;
                if text(&ch, "guild_id") != p.guild {
                    return Err("Sayaç kanalı kapsam dışında.".into());
                }
                api(c, auth, "DELETE", &format!("/channels/{cid}"), None).await?;
            }
        }
        tasks.retain(|t| !(text(t, "guild") == p.guild && text(t, "kind") == task_kind));
        if enabling {
            let base = json!({"id":stamp(),"actor":p.actor,"guild":p.guild,"kind":task_kind,"enabled":true,"due":now()+60});
            if kind == "backup-schedule" {
                let mut task = base;
                task["interval"] = json!(if text(&p.values, "frequency") == "weekly" {
                    604800
                } else {
                    86400
                });
                tasks.push(task);
            } else if kind == "autorole-setup" {
                for key in ["member-role", "bot-role"] {
                    let rid = text(&p.values, key);
                    if rid.is_empty() {
                        continue;
                    }
                    let r = ctx
                        .roles
                        .iter()
                        .find(|r| text(r, "id") == rid)
                        .ok_or("Otomatik rol bulunamadı.")?;
                    if !manageable(ctx, r)
                        || bits(&r["permissions"])?
                            & ((1 << 3)
                                | (1 << 28)
                                | (1 << 5)
                                | (1 << 4)
                                | (1 << 29)
                                | (1 << 1)
                                | (1 << 2))
                            != 0
                    {
                        return Err("Otomatik rol ayrıcalıklı veya yönetilemiyor.".into());
                    }
                }
                if text(&p.values, "member-role").is_empty()
                    && text(&p.values, "bot-role").is_empty()
                {
                    return Err("En az bir otomatik rol seç.".into());
                }
                let all = members(c, auth, &p.guild).await?;
                let mut task = base;
                task["roles"] = p.values.clone();
                task["seen"] = json!(all
                    .iter()
                    .map(|m| m["user"]["id"].clone())
                    .collect::<Vec<_>>());
                tasks.push(task);
            } else {
                for (field, label) in [
                    ("approximate_member_count", "Üyeler"),
                    ("premium_subscription_count", "Boost"),
                ] {
                    record_before(job, "Sayaç kanalı oluşturuluyor")?;
                    let ch=api(c,auth,"POST",&format!("/guilds/{}/channels",p.guild),Some(json!({"name":format!("{label}: …"),"type":2,"permission_overwrites":[{"id":p.guild,"type":0,"allow":"0","deny":"1048576"}]}))).await?;
                    id(text(&ch, "id"))?;
                    let mut task = base.clone();
                    task["id"] = json!(stamp());
                    task["channel"] = ch["id"].clone();
                    task["field"] = json!(field);
                    tasks.push(task);
                    write_tasks(dir, &tasks)?;
                    record_done(job, &format!("{label} sayaç kanalı kaydedildi"))?;
                }
            }
        }
        write_tasks(dir, &tasks)?;
        return Ok("Yerel görevler güncellendi. Bu oturum açıkken 30 saniyede bir kontrol edilir; uygulama kapalıyken çalışmaz.".into());
    }
    Err("İşlem türü geçersiz.".into())
}
#[tauri::command]
pub fn manager_status(
    id: String,
    actor: String,
    app: tauri::AppHandle,
    state: tauri::State<'_, Manager>,
) -> Result<Receipt, String> {
    let s = state.0.lock().map_err(|_| "İşlem kilidi açılamadı.")?;
    if let Some(j) = &s.job {
        let r = j.receipt.lock().unwrap();
        if r.id == id {
            return Ok(r.clone());
        }
    }
    id_check(&id)?;
    let bytes = fs::read(folder(&app, &actor)?.join(format!("job-{id}.json")))
        .map_err(|e| e.to_string())?;
    let mut r: Receipt = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    if r.state == "running" {
        r.state = "interrupted".into();
        r.message = "Önceki işlem kesildi. Otomatik devam yapılmaz.".into()
    }
    Ok(r)
}
fn id_check(s: &str) -> Result<(), String> {
    if s.len() > 40 || s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
        return Err("İşlem kimliği geçersiz.".into());
    }
    Ok(())
}
#[tauri::command]
pub fn manager_cancel(id: String, state: tauri::State<'_, Manager>) -> Result<(), String> {
    let s = state.0.lock().map_err(|_| "İşlem kilidi açılamadı.")?;
    let j = s.job.as_ref().ok_or("Etkin işlem yok.")?;
    if j.receipt.lock().unwrap().id != id {
        return Err("İşlem kimliği eşleşmiyor.".into());
    }
    j.cancel.store(true, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub async fn manager_automations(
    authorization: String,
    actor: String,
    enabled: Option<bool>,
    app: tauri::AppHandle,
    network: tauri::State<'_, Network>,
    state: tauri::State<'_, Manager>,
) -> Result<Value, String> {
    id(&actor)?;
    let me = api(&network.0, &authorization, "GET", "/users/@me", None).await?;
    if text(&me, "id") != actor {
        return Err("Hesap eşleşmiyor.".into());
    }
    let mut s = state.0.lock().map_err(|_| "İşlem kilidi açılamadı.")?;
    if let Some(enable) = enabled {
        if enable {
            s.automation_actors.insert(actor.clone());
        } else {
            s.automation_actors.remove(&actor);
            s.generation += 1;
        }
    }
    Ok(
        json!({"active":s.automation_actors.contains(&actor),"tasks":read_tasks(&folder(&app,&actor)?)?}),
    )
}
#[tauri::command]
pub fn manager_disconnect(actor: String, state: tauri::State<'_, Manager>) -> Result<(), String> {
    let mut s = state.0.lock().map_err(|_| "İşlem kilidi açılamadı.")?;
    s.automation_actors.remove(&actor);
    s.generation += 1;
    s.plans.clear();
    if let Some(job) = &s.job {
        job.cancel.store(true, Ordering::Relaxed)
    }
    Ok(())
}
#[tauri::command]
pub async fn manager_tick(
    authorization: String,
    actor: String,
    app: tauri::AppHandle,
    network: tauri::State<'_, Network>,
    state: tauri::State<'_, Manager>,
) -> Result<Value, String> {
    let dir = folder(&app, &actor)?;
    let generation = {
        let mut s = state.0.lock().map_err(|_| "İşlem kilidi açılamadı.")?;
        if s.ticking
            || !s.automation_actors.contains(&actor)
            || s.job
                .as_ref()
                .is_some_and(|j| j.receipt.lock().unwrap().state == "running")
        {
            return Ok(json!({"ran":0}));
        }
        s.ticking = true;
        s.generation
    };
    let result = tick_tasks(
        &network.0,
        &authorization,
        &actor,
        &dir,
        state.0.clone(),
        generation,
    )
    .await;
    state.0.lock().unwrap().ticking = false;
    result
}
async fn tick_tasks(
    c: &reqwest::Client,
    auth: &str,
    actor: &str,
    dir: &Path,
    state: Arc<Mutex<State>>,
    generation: u64,
) -> Result<Value, String> {
    let mut tasks = read_tasks(dir)?;
    let mut count = 0;
    let mut errors = vec![];
    for index in 0..tasks.len() {
        let mut t = tasks[index].clone();
        if t["enabled"] != true || t["due"].as_u64().unwrap_or(u64::MAX) > now() {
            continue;
        }
        if state.lock().unwrap().generation != generation {
            break;
        }
        let guild = id(text(&t, "guild"))?.to_owned();
        let result:Result<(),String>=async {let ctx=context(c,auth,actor,&guild).await?;let still_active=||state.lock().unwrap().generation==generation;
   match text(&t,"kind"){
    "backup"=>{if !still_active(){return Ok(())}let path=dir.join("backups");fs::create_dir_all(&path).map_err(|e|e.to_string())?;write_json(&path.join(format!("{}-{}.dtemplate",guild,stamp())),&json!({"format":"discord-assistant-template","version":1,"source_guild_id":guild,"name":ctx.guild["name"],"roles":ctx.roles,"channels":ctx.channels}))?;t["due"]=json!(now()+t["interval"].as_u64().unwrap_or(86400));},
    "remove-role"=>{let role=id(text(&t,"role"))?;let user=id(text(&t,"user"))?;let r=ctx.roles.iter().find(|r|text(r,"id")==role).ok_or("Süreli rol artık bulunamıyor.")?;if !manageable(&ctx,r){return Err("Süreli rol artık yönetilemiyor.".into())}if still_active(){api(c,auth,"DELETE",&format!("/guilds/{guild}/members/{user}/roles/{role}"),None).await?;t["enabled"]=json!(false);}},
    "counter"=>{let channel=id(text(&t,"channel"))?;let ch=api(c,auth,"GET",&format!("/channels/{channel}"),None).await?;if text(&ch,"guild_id")!=guild{return Err("Sayaç kanalı kapsam dışında.".into())}let field=text(&t,"field");let data=if field=="approximate_member_count"{api(c,auth,"GET",&format!("/guilds/{guild}?with_counts=true"),None).await?}else{ctx.guild};let n=data[field].as_u64().ok_or("Sayaç verisi Discord tarafından verilmedi.")?;if still_active(){api(c,auth,"PATCH",&format!("/channels/{channel}"),Some(json!({"name":format!("{}: {n}",if field=="approximate_member_count"{"Üyeler"}else{"Boost"})}))).await?;t["due"]=json!(now()+600);}},
    "autorole"=>{let all=members(c,auth,&guild).await?;let mut seen:HashSet<String>=t["seen"].as_array().ok_or("Otomatik rol başlangıç listesi eksik.")?.iter().filter_map(Value::as_str).map(str::to_owned).collect();for m in all{let uid=id(text(&m["user"],"id"))?;if seen.contains(uid){continue}if !still_active(){break}let role=text(&t["roles"],if m["user"]["bot"]==true{"bot-role"}else{"member-role"});if !role.is_empty(){let r=ctx.roles.iter().find(|r|text(r,"id")==role).ok_or("Otomatik rol silinmiş.")?;if !manageable(&ctx,r)||bits(&r["permissions"])?&((1<<3)|(1<<28)|(1<<5)|(1<<4)|(1<<29)|(1<<1)|(1<<2))!=0{return Err("Otomatik rolün güvenli yetki kapsamı değişti.".into())}api(c,auth,"PUT",&format!("/guilds/{guild}/members/{uid}/roles/{role}"),None).await?;}seen.insert(uid.into());let mut list=seen.iter().cloned().collect::<Vec<_>>();list.sort();t["seen"]=json!(list);tasks[index]=t.clone();write_tasks(dir,&tasks)?;}t["due"]=json!(now()+60);},
    _=>return Err("Bilinmeyen yerel görev.".into())
   }Ok(())}.await;
        match result {
            Ok(()) => {
                t["last_error"] = Value::Null;
                count += 1;
            }
            Err(e) => {
                t["last_error"] = json!(e);
                t["due"] = json!(now() + 300);
                t["enabled"] = json!(false);
                errors.push(e);
            }
        }
        tasks[index] = t;
        write_tasks(dir, &tasks)?;
    }
    Ok(json!({"ran":count,"errors":errors}))
}
#[tauri::command]
pub async fn manager_task(
    authorization: String,
    actor: String,
    expected: Value,
    action: String,
    app: tauri::AppHandle,
    network: tauri::State<'_, Network>,
    state: tauri::State<'_, Manager>,
) -> Result<String, String> {
    if !["retry", "remove"].contains(&action.as_str()) {
        return Err("Görev işlemi geçersiz.".into());
    }
    let guild = id(text(&expected, "guild"))?;
    context(&network.0, &authorization, &actor, guild).await?;
    let s = state.0.lock().map_err(|_| "İşlem kilidi açılamadı.")?;
    if s.ticking
        || s.job
            .as_ref()
            .is_some_and(|j| j.receipt.lock().unwrap().state == "running")
    {
        return Err("Önce etkin yönetim işini tamamla.".into());
    }
    let dir = folder(&app, &actor)?;
    let mut tasks = read_tasks(&dir)?;
    let index = tasks
        .iter()
        .position(|t| *t == expected)
        .ok_or("Görev incelemeden sonra değişti; yeniden incele.")?;
    if text(&tasks[index], "actor") != actor {
        return Err("Görev başka hesaba ait.".into());
    }
    if action == "remove" {
        tasks.remove(index);
    } else {
        tasks[index]["enabled"] = json!(true);
        tasks[index]["due"] = json!(now());
        tasks[index]["last_error"] = Value::Null;
    }
    write_tasks(&dir, &tasks)?;
    drop(s);
    Ok(if action=="remove"{"Yerel otomasyon kuralı kaldırıldı."}else{"Görev yeniden etkinleştirildi. Bu oturumun otomasyonları açıksa sıradaki kontrolde çalışır."}.into())
}

#[cfg(test)]
mod test_transport {
    use super::*;
    type Callback = Arc<dyn Fn(&str, &str, Option<Value>) -> Result<Value, ApiError> + Send + Sync>;
    static MOCKS: std::sync::LazyLock<Mutex<HashMap<String, Callback>>> =
        std::sync::LazyLock::new(|| Mutex::new(HashMap::new()));
    pub fn get(auth: &str) -> Option<Callback> {
        MOCKS.lock().unwrap().get(auth).cloned()
    }
    pub fn install(auth: String, f: Callback) {
        MOCKS.lock().unwrap().insert(auth, f);
    }
    pub fn remove(auth: &str) {
        MOCKS.lock().unwrap().remove(auth);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn ctx() -> Context {
        Context {
            actor: "300".into(),
            guild: json!({"id":"100","owner_id":"300","name":"Test guild"}),
            member: json!({"user":{"id":"300"},"roles":["201"]}),
            roles: vec![
                json!({"id":"100","name":"@everyone","permissions":"0","position":0}),
                json!({"id":"200","name":"Member","permissions":"1024","position":1,"managed":false}),
                json!({"id":"201","name":"Admin","permissions":"8","position":5,"managed":false}),
            ],
            channels: vec![
                json!({"id":"400","name":"Category","type":4,"permission_overwrites":[]}),
                json!({"id":"401","name":"general","type":0,"parent_id":"400","permission_overwrites":[{"id":"100","type":0,"allow":"0","deny":"1024"}]}),
                json!({"id":"402","name":"voice","type":2,"parent_id":"400","permission_overwrites":[]}),
            ],
        }
    }
    fn people() -> Vec<Value> {
        vec![
            json!({"user":{"id":"500","username":"Human"},"roles":[]}),
            json!({"user":{"id":"501","username":"Bot","bot":true},"roles":["200"]}),
        ]
    }
    #[test]
    fn every_v1_catalog_command_has_a_rust_plan() {
        let cases = vec![
            ("backup-create", json!({})),
            ("backup-delete", json!({"code":"sample"})),
            ("backup-info", json!({"code":"sample"})),
            ("backup-list", json!({})),
            ("backup-load", json!({"code":"sample"})),
            (
                "backup-schedule",
                json!({"state":"enable","frequency":"daily"}),
            ),
            ("channel-transcript", json!({"channel":"401","limit":250})),
            ("lockdown", json!({"state":"lock","scope":"all"})),
            ("category-clear", json!({"category":"400"})),
            ("category-delete", json!({"category":"400"})),
            (
                "category-perms",
                json!({"category":"400","role":"100","action":"send_deny"}),
            ),
            ("category-sort", json!({"category":"400","order":"az"})),
            (
                "channel-bulk-create",
                json!({"names":"one,two","type":"text","category":"400"}),
            ),
            ("channel-bulk-delete", json!({"keyword":"general"})),
            ("channel-clone", json!({"channel":"401"})),
            ("channel-nuke", json!({"channel":"401"})),
            ("channel-rename", json!({"action":"on-ek","text":"test-"})),
            (
                "permission-edit",
                json!({"role":"100","permission":"ViewChannel","state":"allow"}),
            ),
            ("server-perms", json!({"role":"100","action":"send_deny"})),
            ("slowmode", json!({"seconds":30,"scope":"all"})),
            ("category-sync", json!({})),
            ("purge", json!({"channel":"401","amount":5})),
            ("autorole-setup", json!({"member-role":"200"})),
            ("role-give-all", json!({"role":"200","target":"humans"})),
            (
                "role-bulk-delete",
                json!({"filter":"name","keyword":"Member"}),
            ),
            ("role-clone", json!({"role":"200","new_name":"Copy"})),
            ("role-compare", json!({"role1":"200","role2":"201"})),
            ("role-assign-unassigned", json!({"role":"200"})),
            ("role-take-all", json!({"role":"200","target":"all"})),
            (
                "temp-role",
                json!({"role":"200","user":"500","duration":"3m"}),
            ),
            ("emoji-steal", json!({"emoji":"<:test:600>"})),
            ("server-counters", json!({"action":"setup"})),
        ];
        assert_eq!(cases.len(), catalog().as_array().unwrap().len());
        for (name, v) in cases {
            let p = plan(&ctx(), name, &v, &people()).unwrap_or_else(|e| panic!("{name}: {e}"));
            assert!(!p.title.is_empty());
            assert!(!p.steps.is_empty() || !p.local.is_null(), "{name}");
        }
    }
    #[test]
    fn permission_edits_preserve_unrelated_bits_and_other_overwrites() {
        let p = plan(
            &ctx(),
            "permission-edit",
            &json!({"role":"100","permission":"SendMessages","state":"allow"}),
            &[],
        )
        .unwrap();
        let ow = &p
            .steps
            .iter()
            .find(|s| s.path == "/channels/401")
            .unwrap()
            .data["permission_overwrites"][0];
        assert_eq!(ow["deny"], "1024");
        assert_eq!(ow["allow"], "2048");
    }
    #[test]
    fn category_scope_owner_and_role_hierarchy_are_enforced() {
        let c = ctx();
        assert!(plan(&c, "category-clear", &json!({"category":"999"}), &[]).is_err());
        assert!(plan(&c, "channel-clone", &json!({"channel":"999"}), &[]).is_err());
        assert!(plan(&c, "channel-bulk-delete", &json!({}), &[]).is_err());
        let p = plan(&c, "category-delete", &json!({"category":"400"}), &[]).unwrap();
        assert_eq!(p.steps.len(), 3);
        assert_eq!(p.steps.last().unwrap().path, "/channels/400");
        assert!(!manageable(&c, &c.roles[0]));
        let mut c = c;
        c.guild["owner_id"] = json!("999");
        assert!(administrator(&c).unwrap());
        assert!(!manageable(&c, &c.roles[2]));
        c.member["roles"] = json!([]);
        assert!(!administrator(&c).unwrap());
    }
    #[test]
    fn all_member_filters_and_temporary_role_do_not_overwrite_existing_grants() {
        let c = ctx();
        let p = plan(
            &c,
            "role-give-all",
            &json!({"role":"200","target":"humans"}),
            &people(),
        )
        .unwrap();
        assert_eq!(p.steps.len(), 1);
        assert!(p.steps[0].path.contains("/500/"));
        let p = plan(
            &c,
            "role-take-all",
            &json!({"role":"200","target":"all"}),
            &people(),
        )
        .unwrap();
        assert!(p.steps[0].path.contains("/501/"));
        assert!(plan(
            &c,
            "temp-role",
            &json!({"role":"200","user":"501","duration":"5m"}),
            &people()[1..]
        )
        .is_err());
        assert_eq!(duration("5m").unwrap(), 300);
        assert!(duration("-1h").is_err());
    }
    #[test]
    fn paths_choices_and_schema_reject_unreviewed_input() {
        assert!(id("../1").is_err());
        assert!(
            validate_values("channel-bulk-create", &json!({"names":"a","type":"shell"})).is_err()
        );
        assert!(validate_values("slowmode", &json!({"seconds":"30","scope":"all"})).is_err());
        assert!(validate_values("backup-list", &json!({"token":"fixture"})).is_err());
        assert!(backup_path(Path::new("fixture"), "../secrets").is_err());
        assert_eq!(base64(b"hello"), "aGVsbG8=");
    }
    struct RunFixture {
        auth: String,
        dir: PathBuf,
        job: Arc<Job>,
        calls: Arc<Mutex<Vec<String>>>,
        changed: Arc<AtomicBool>,
        fail_write: Arc<AtomicBool>,
    }
    impl RunFixture {
        fn new() -> Self {
            let auth = format!("manager-test-{}", stamp());
            let dir = std::env::temp_dir().join(&auth);
            fs::create_dir(&dir).unwrap();
            let calls = Arc::new(Mutex::new(vec![]));
            let changed = Arc::new(AtomicBool::new(false));
            let fail_write = Arc::new(AtomicBool::new(false));
            let call = calls.clone();
            let change = changed.clone();
            let fail = fail_write.clone();
            test_transport::install(
                auth.clone(),
                Arc::new(move |method, path, _data| {
                    call.lock().unwrap().push(format!("{method} {path}"));
                    let c = ctx();
                    if method != "GET" {
                        if fail.load(Ordering::Relaxed) {
                            return Err("Transport lost after write; fixture".into());
                        }
                        return Ok(json!({"id":"700"}));
                    }
                    Ok(match path {
                        "/users/@me" => json!({"id":"300"}),
                        "/guilds/100" => {
                            let mut g = c.guild;
                            if change.load(Ordering::Relaxed) {
                                g["name"] = json!("changed")
                            }
                            g
                        }
                        "/guilds/100/members/300" => c.member,
                        "/guilds/100/roles" => json!(c.roles),
                        "/guilds/100/channels" => json!(c.channels),
                        "/channels/401" => c.channels[1].clone(),
                        _ => return Err(format!("Unexpected fixture path {path}").into()),
                    })
                }),
            );
            let job = Arc::new(Job {
                receipt: Mutex::new(Receipt {
                    id: stamp(),
                    title: "Fixture".into(),
                    total: 1,
                    processed: 0,
                    state: "running".into(),
                    message: String::new(),
                    results: vec![],
                }),
                cancel: AtomicBool::new(false),
                path: dir.join("job.json"),
            });
            persist(&job).unwrap();
            Self {
                auth,
                dir,
                job,
                calls,
                changed,
                fail_write,
            }
        }
        fn run(&self, p: Plan) -> Result<String, String> {
            tauri::async_runtime::block_on(run(
                &reqwest::Client::new(),
                &self.auth,
                p,
                &self.job,
                &self.dir,
            ))
        }
    }
    impl Drop for RunFixture {
        fn drop(&mut self) {
            test_transport::remove(&self.auth);
            if self.dir.parent() == Some(std::env::temp_dir().as_path())
                && self
                    .dir
                    .file_name()
                    .unwrap()
                    .to_string_lossy()
                    .starts_with("manager-test-")
            {
                let _ = fs::remove_dir_all(&self.dir);
            }
        }
    }
    fn mock_channel_removal(
        fixture: &RunFixture,
        current: Context,
        before_delete: impl Fn(&str, &mut Context) -> Result<(), ApiError> + Send + Sync + 'static,
    ) {
        let calls = fixture.calls.clone();
        let current = Mutex::new(current);
        test_transport::install(
            fixture.auth.clone(),
            Arc::new(move |method, path, _| {
                calls.lock().unwrap().push(format!("{method} {path}"));
                let mut current = current.lock().unwrap();
                match (method, path) {
                    ("GET", "/users/@me") => Ok(json!({"id": current.actor})),
                    ("GET", "/guilds/100") => Ok(current.guild.clone()),
                    ("GET", "/guilds/100/members/300") => Ok(current.member.clone()),
                    ("GET", "/guilds/100/roles") => Ok(json!(current.roles)),
                    ("GET", "/guilds/100/channels") => Ok(json!(current.channels)),
                    ("GET", path) if path.starts_with("/channels/") => current
                        .channels
                        .iter()
                        .find(|channel| text(channel, "id") == &path[10..])
                        .cloned()
                        .ok_or_else(|| "Unknown fixture channel".into()),
                    ("DELETE", path) if path.starts_with("/channels/") => {
                        before_delete(path, &mut current)?;
                        current.channels.retain(|channel| text(channel, "id") != &path[10..]);
                        Ok(Value::Null)
                    }
                    _ => Err(format!("Unexpected fixture request {method} {path}").into()),
                }
            }),
        );
    }
    #[test]
    fn category_delete_ignores_unrelated_changes_and_resumes_the_rate_limited_step() {
        let f = RunFixture::new();
        let mut reviewed = ctx();
        reviewed.channels[1]["permission_overwrites"]
            .as_array_mut().unwrap()
            .push(json!({"id":"200","type":0,"allow":"1024","deny":"0"}));
        let p = plan(&reviewed, "category-delete", &json!({"category":"400"}), &[]).unwrap();
        let mut current = reviewed;
        current.guild["description"] = json!("Updated");
        current.member["avatar"] = json!("new-avatar");
        current.channels[1]["last_message_id"] = json!("777");
        current.channels[1]["permission_overwrites"].as_array_mut().unwrap().reverse();
        current.channels.push(json!({"id":"403","name":"unrelated","type":0}));
        let limited = AtomicBool::new(false);
        mock_channel_removal(&f, current, move |path, _| {
            if path == "/channels/402" && !limited.swap(true, Ordering::Relaxed) {
                return Err(ApiError::RateLimited(Duration::from_millis(10)));
            }
            Ok(())
        });
        assert!(f.run(p).unwrap().starts_with("3/3"));
        let calls = f.calls.lock().unwrap();
        assert_eq!(&calls[5..], &[
            "GET /channels/401", "DELETE /channels/401",
            "GET /channels/402", "DELETE /channels/402",
            "GET /channels/402", "DELETE /channels/402",
            "GET /guilds/100/channels", "DELETE /channels/400",
        ]);
        assert_eq!(f.job.receipt.lock().unwrap().processed, 3);
    }
    #[test]
    fn category_delete_stops_when_a_channel_joins_the_category_before_or_during_execution() {
        let p = plan(&ctx(), "category-delete", &json!({"category":"400"}), &[]).unwrap();
        let new_channel = json!({"id":"403","name":"new-channel","type":0,"parent_id":"400"});
        let mut current = ctx();
        current.channels.push(new_channel.clone());
        let f = RunFixture::new();
        mock_channel_removal(&f, current, |_, _| panic!("Changed preview must stop every write"));
        assert!(f.run(p.clone()).unwrap_err().contains("Hiçbir adım başlamadı"));

        let f = RunFixture::new();
        mock_channel_removal(&f, ctx(), move |path, context| {
            assert_ne!(path, "/channels/400");
            if path == "/channels/401" {
                context.channels.push(new_channel.clone());
            }
            Ok(())
        });
        assert!(f.run(p).unwrap_err().contains("silme kapsamı dışında kanal"));
        assert_eq!(f.job.receipt.lock().unwrap().processed, 2);
    }
    #[test]
    fn category_delete_rechecks_the_target_after_a_rate_limit() {
        let f = RunFixture::new();
        mock_channel_removal(&f, ctx(), |path, context| {
            assert_eq!(path, "/channels/401");
            context.channels[1]["parent_id"] = json!("499");
            Err(ApiError::RateLimited(Duration::from_millis(10)))
        });
        let p = plan(&ctx(), "category-delete", &json!({"category":"400"}), &[]).unwrap();
        assert!(f.run(p).unwrap_err().contains("hedef önizlemeden sonra değişti"));
        assert_eq!(f.calls.lock().unwrap().iter().filter(|call| call.starts_with("DELETE ")).count(), 1);
        assert_eq!(f.job.receipt.lock().unwrap().processed, 0);
    }
    #[test]
    fn changed_context_and_cancel_produce_zero_writes() {
        let f = RunFixture::new();
        let p = plan(
            &ctx(),
            "channel-rename",
            &json!({"action":"on-ek","text":"test-","target":"metin"}),
            &[],
        )
        .unwrap();
        f.changed.store(true, Ordering::Relaxed);
        assert!(f.run(p.clone()).unwrap_err().contains("değişti"));
        assert!(!f
            .calls
            .lock()
            .unwrap()
            .iter()
            .any(|x| x.starts_with("PATCH")));
        f.changed.store(false, Ordering::Relaxed);
        f.job.cancel.store(true, Ordering::Relaxed);
        f.run(p).unwrap();
        assert!(!f
            .calls
            .lock()
            .unwrap()
            .iter()
            .any(|x| x.starts_with("PATCH")));
    }
    #[test]
    fn failed_write_stops_remaining_steps_without_retry() {
        let f = RunFixture::new();
        let p = plan(
            &ctx(),
            "channel-bulk-create",
            &json!({"names":"one,two","type":"text"}),
            &[],
        )
        .unwrap();
        f.fail_write.store(true, Ordering::Relaxed);
        assert!(f.run(p).is_err());
        assert_eq!(
            f.calls
                .lock()
                .unwrap()
                .iter()
                .filter(|x| x.starts_with("POST"))
                .count(),
            1
        );
        assert_eq!(f.job.receipt.lock().unwrap().processed, 0);
    }
    #[test]
    fn successful_write_has_durable_result_and_backup_has_no_network_mutations() {
        let f = RunFixture::new();
        f.run(
            plan(
                &ctx(),
                "channel-rename",
                &json!({"action":"on-ek","text":"test-","target":"metin"}),
                &[],
            )
            .unwrap(),
        )
        .unwrap();
        let r: Receipt = serde_json::from_slice(&fs::read(&f.job.path).unwrap()).unwrap();
        assert_eq!(r.processed, 1);
        assert_eq!(r.results.len(), 1);
        f.calls.lock().unwrap().clear();
        f.run(plan(&ctx(), "backup-create", &json!({}), &[]).unwrap())
            .unwrap();
        assert!(!f
            .calls
            .lock()
            .unwrap()
            .iter()
            .any(|x| !x.starts_with("GET")));
        assert_eq!(fs::read_dir(f.dir.join("backups")).unwrap().count(), 1);
    }
    #[test]
    fn account_plans_protect_ownership_friendship_and_mute_scope() {
        let rows = vec![
            json!({"id":"100","name":"owned","owner":true}),
            json!({"id":"101","name":"other","owner":false}),
        ];
        assert!(account_plan("300", "guilds-leave", &["100".into()], &rows).is_err());
        let p = account_plan("300", "guilds-mute", &["100".into(), "101".into()], &rows).unwrap();
        assert_eq!(p.steps.len(), 2);
        assert_eq!(p.steps[0].data["muted"], true);
        assert_eq!(p.steps[0].path, "/users/@me/guilds/100/settings");
        assert!(account_plan("300", "friends-remove", &["100".into()], &rows).is_err());
        assert!(account_plan("300", "guilds-mute", &["101".into(), "101".into()], &rows).is_err());
    }
    #[test]
    fn account_requests_only_declare_json_when_they_have_a_body() {
        let path = "/users/@me/guilds/101";
        let leave = api_request("fixture-only", "DELETE", path, None);
        let (_, method, headers) = network::validate(&leave).unwrap();
        assert_eq!(method, reqwest::Method::DELETE);
        assert!(leave.body.is_none());
        assert!(!headers.contains_key(reqwest::header::CONTENT_TYPE));

        let data = json!({"muted": true});
        let mute = api_request("fixture-only", "PATCH", &format!("{path}/settings"), Some(data.clone()));
        let (_, _, headers) = network::validate(&mute).unwrap();
        assert_eq!(headers[reqwest::header::CONTENT_TYPE], "application/json");
        assert_eq!(serde_json::from_str::<Value>(mute.body.as_deref().unwrap()).unwrap(), data);
    }
    #[test]
    fn automation_failure_is_paused_and_not_retried() {
        let f = RunFixture::new();
        f.fail_write.store(true, Ordering::Relaxed);
        write_tasks(&f.dir,&[json!({"id":"task","actor":"300","guild":"100","kind":"remove-role","user":"500","role":"200","due":0,"enabled":true})]).unwrap();
        let state = Arc::new(Mutex::new(State::default()));
        let r = tauri::async_runtime::block_on(tick_tasks(
            &reqwest::Client::new(),
            &f.auth,
            "300",
            &f.dir,
            state.clone(),
            0,
        ))
        .unwrap();
        assert_eq!(r["errors"].as_array().unwrap().len(), 1);
        assert_eq!(read_tasks(&f.dir).unwrap()[0]["enabled"], false);
        tauri::async_runtime::block_on(tick_tasks(
            &reqwest::Client::new(),
            &f.auth,
            "300",
            &f.dir,
            state,
            0,
        ))
        .unwrap();
        assert_eq!(
            f.calls
                .lock()
                .unwrap()
                .iter()
                .filter(|x| x.starts_with("DELETE"))
                .count(),
            1
        );
    }
    #[test]
    fn cancelled_generation_does_not_run_due_tasks() {
        let f = RunFixture::new();
        write_tasks(&f.dir,&[json!({"id":"task","actor":"300","guild":"100","kind":"remove-role","user":"500","role":"200","due":0,"enabled":true})]).unwrap();
        let state = Arc::new(Mutex::new(State {
            generation: 1,
            ..Default::default()
        }));
        tauri::async_runtime::block_on(tick_tasks(
            &reqwest::Client::new(),
            &f.auth,
            "300",
            &f.dir,
            state,
            0,
        ))
        .unwrap();
        assert!(f.calls.lock().unwrap().is_empty());
    }
    #[test]
    fn invalid_clone_receipt_never_deletes_original_channel() {
        let f = RunFixture::new();
        let p = plan(&ctx(), "channel-nuke", &json!({"channel":"401"}), &[]).unwrap();
        assert!(f.run(p).is_err());
        let calls = f.calls.lock().unwrap();
        assert_eq!(calls.iter().filter(|p| p.starts_with("POST")).count(), 1);
        assert_eq!(calls.iter().filter(|p| p.starts_with("DELETE")).count(), 0);
    }
    #[test]
    fn creation_receipts_bind_permissions_and_support_new_forum_tag_ids() {
        let desired = json!({"name":"forum","type":15,"permission_overwrites":[{"id":"100","type":0,"allow":"0","deny":"1024"}],"available_tags":[{"name":"news","moderated":false}]});
        let mut actual = desired.clone();
        actual["id"] = json!("900");
        actual["available_tags"][0]["id"] = json!("901");
        created_reply("/guilds/100/channels", &desired, &actual).unwrap();
        actual["permission_overwrites"][0]["deny"] = json!("0");
        assert!(created_reply("/guilds/100/channels", &desired, &actual).is_err());
    }
}

async fn account_snapshot(
    c: &reqwest::Client,
    auth: &str,
    actor: &str,
    action: &str,
) -> Result<Vec<Value>, String> {
    if text(&api(c, auth, "GET", "/users/@me", None).await?, "id") != actor {
        return Err("Hesap değişti.".into());
    }
    if action == "friends-remove" {
        return rows(api(c, auth, "GET", "/users/@me/relationships", None).await?);
    }
    let mut all = vec![];
    let mut after = String::new();
    for _ in 0..10 {
        let page = rows(
            api(
                c,
                auth,
                "GET",
                &format!(
                    "/users/@me/guilds?limit=200{}",
                    if after.is_empty() {
                        String::new()
                    } else {
                        format!("&after={after}")
                    }
                ),
                None,
            )
            .await?,
        )?;
        let done = page.len() < 200;
        let next = page
            .iter()
            .filter_map(|g| text(g, "id").parse::<u64>().ok())
            .max()
            .unwrap_or(0)
            .to_string();
        all.extend(page);
        if done {
            return Ok(all);
        }
        if after == next {
            return Err("Sunucu listesi ilerlemiyor.".into());
        }
        after = next;
    }
    Err("Sunucu sayfalama kapsamı aşıldı.".into())
}
fn account_plan(
    actor: &str,
    action: &str,
    targets: &[String],
    snapshot: &[Value],
) -> Result<Plan, String> {
    id(actor)?;
    if ![
        "guilds-leave",
        "guilds-mute",
        "guilds-unmute",
        "friends-remove",
    ]
    .contains(&action)
        || targets.is_empty()
        || targets.len() > 1000
        || targets.iter().collect::<HashSet<_>>().len() != targets.len()
    {
        return Err("İşlem veya hedef listesi geçersiz.".into());
    }
    let mut steps = vec![];
    let mut reviewed = vec![];
    for target in targets {
        id(target)?;
        let row = snapshot
            .iter()
            .find(|r| text(r, "id") == target)
            .ok_or("Hedef artık hesapta bulunmuyor.")?;
        if action == "guilds-leave" && row["owner"] == true {
            return Err("Sahibi olduğun sunucu ayrılma kapsamına alınamaz.".into());
        }
        if action == "friends-remove" && (row["type"] != 1 || text(&row["user"], "id") != target) {
            return Err("Hedef artık arkadaş listende değil.".into());
        }
        let name = if action == "friends-remove" {
            text(&row["user"], "username")
        } else {
            text(row, "name")
        };
        let (method, path, data) = match action {
            "guilds-leave" => ("DELETE", format!("/users/@me/guilds/{target}"), Value::Null),
            "friends-remove" => (
                "DELETE",
                format!("/users/@me/relationships/{target}"),
                Value::Null,
            ),
            _ => (
                "PATCH",
                format!("/users/@me/guilds/{target}/settings"),
                json!({"muted":action=="guilds-mute","mute_config":{"end_time":null,"selected_time_window":-1}}),
            ),
        };
        add(
            &mut steps,
            format!("{name} · {target}"),
            method,
            path,
            data,
            Value::Null,
            "",
        );
        reviewed.push(copy_fields(row, &["id", "owner", "type", "user", "name"]));
    }
    let title = match action {
        "guilds-leave" => "Seçilen sunuculardan ayrıl",
        "guilds-mute" => "Sunucu bildirimlerini sessize al",
        "guilds-unmute" => "Sunucu bildirimlerini aç",
        _ => "Seçilen arkadaşları çıkar",
    };
    Ok(Plan {
        ticket: stamp(),
        actor: actor.into(),
        guild: String::new(),
        command: format!("account:{action}"),
        title: title.into(),
        steps,
        fingerprint: hash(&json!(reviewed)),
        values: json!({"targets":targets}),
        local: Value::Null,
    })
}
#[tauri::command]
pub async fn account_prepare(
    authorization: String,
    actor: String,
    action: String,
    targets: Vec<String>,
    network: tauri::State<'_, Network>,
    state: tauri::State<'_, Manager>,
) -> Result<Plan, String> {
    let snapshot = account_snapshot(&network.0, &authorization, &actor, &action).await?;
    let p = account_plan(&actor, &action, &targets, &snapshot)?;
    let mut s = state.0.lock().map_err(|_| "İşlem kilidi açılamadı.")?;
    if s.job
        .as_ref()
        .is_some_and(|j| j.receipt.lock().unwrap().state == "running")
    {
        return Err("Önce etkin işi tamamla.".into());
    }
    s.plans.clear();
    s.plans.insert(
        p.ticket.clone(),
        Prepared {
            plan: p.clone(),
            at: Instant::now(),
        },
    );
    Ok(p)
}
async fn run_account(
    c: &reqwest::Client,
    auth: &str,
    p: &Plan,
    job: &Job,
) -> Result<String, String> {
    let action = p
        .command
        .strip_prefix("account:")
        .ok_or("İşlem türü geçersiz.")?;
    let targets: Vec<String> =
        serde_json::from_value(p.values["targets"].clone()).map_err(|_| "Hedefler geçersiz.")?;
    let fresh = account_snapshot(c, auth, &p.actor, action).await?;
    if account_plan(&p.actor, action, &targets, &fresh)?.fingerprint != p.fingerprint {
        return Err("Hedefler önizlemeden sonra değişti. Hiçbir işlem başlamadı.".into());
    }
    for step in &p.steps {
        if job.cancel.load(Ordering::Relaxed) {
            break;
        }
        if action == "friends-remove" {
            let current = rows(api(c, auth, "GET", "/users/@me/relationships", None).await?)?;
            if !current
                .iter()
                .any(|r| step.path.rsplit('/').next() == Some(text(r, "id")) && r["type"] == 1)
            {
                return Err("Arkadaşlık durumu değişti; kalan hedeflere işlem yapılmadı.".into());
            }
        }
        record_before(job, &step.label)?;
        let value = api(
            c,
            auth,
            &step.method,
            &step.path,
            if step.data.is_null() {
                None
            } else {
                Some(step.data.clone())
            },
        )
        .await?;
        if step.method == "PATCH" && value["muted"] != step.data["muted"] {
            return Err("Bildirim ayarı doğrulanamadı. Otomatik tekrar yapılmaz.".into());
        }
        record_done(job, &step.label)?;
        tokio::time::sleep(Duration::from_millis(400)).await;
    }
    Ok(format!(
        "{}/{} hedefin sonucu doğrulandı.{}",
        job.receipt.lock().unwrap().processed,
        p.steps.len(),
        if job.cancel.load(Ordering::Relaxed) {
            " Durduruldu."
        } else {
            ""
        }
    ))
}
