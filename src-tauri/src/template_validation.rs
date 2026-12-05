use serde_json::Value;
use std::collections::HashSet;
fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}
fn id(v: &Value) -> Result<&str, String> {
    let s = v.as_str().ok_or("Kimlik eksik.")?;
    if s.starts_with('0') || s.is_empty() || s.parse::<u64>().is_err() {
        Err("Şablon kimliği geçersiz.".into())
    } else {
        Ok(s)
    }
}
fn bits(v: &Value) -> Result<u64, String> {
    v.as_str()
        .and_then(|s| s.parse().ok())
        .ok_or("Şablon izni geçersiz.".into())
}
fn range(v: &Value, min: u64, max: u64) -> Result<(), String> {
    if v.as_u64().is_none_or(|n| n < min || n > max) {
        Err("Şablon sayısal ayarı geçersiz.".into())
    } else {
        Ok(())
    }
}
fn name(v: &Value, max: usize) -> Result<(), String> {
    if v.as_str()
        .is_none_or(|s| s.trim().is_empty() || s.chars().count() > max)
    {
        Err("Şablon adı geçersiz.".into())
    } else {
        Ok(())
    }
}
fn reaction(v: &Value, required: bool) -> Result<(), String> {
    if !v.is_object() {
        return Err("Emoji ayarı geçersiz.".into());
    }
    let a = !v["emoji_id"].is_null();
    let b = !v["emoji_name"].is_null();
    if a {
        id(&v["emoji_id"])?;
    }
    if b {
        name(&v["emoji_name"], 32)?;
    }
    if a && b || required && !a && !b {
        return Err("Emoji alanları çakışıyor veya eksik.".into());
    }
    Ok(())
}
pub fn validate(
    t: &Value,
    guild: &Value,
    existing_roles: &[Value],
    existing_channels: &[Value],
) -> Result<(), String> {
    if t["format"] != "discord-assistant-template" || t["version"] != 1 {
        return Err("Şablon sürümü geçersiz.".into());
    }
    name(&t["name"], 100)?;
    let source = id(&t["source_guild_id"])?;
    let target = id(&guild["id"])?;
    let roles = t["roles"].as_array().ok_or("Şablon rolleri eksik.")?;
    let channels = t["channels"].as_array().ok_or("Şablon kanalları eksik.")?;
    if roles.len() > 250 || channels.len() > 500 {
        return Err("Şablon boyutu sınırı aşıldı.".into());
    }
    let mut role_ids = HashSet::new();
    let mut managed = HashSet::new();
    for r in roles {
        let rid = id(&r["id"])?;
        if !role_ids.insert(rid) {
            return Err("Şablonda tekrarlanan rol var.".into());
        }
        name(&r["name"], 100)?;
        bits(&r["permissions"])?;
        range(&r["color"], 0, 0xffffff)?;
        range(&r["position"], 0, 100000)?;
        for k in ["managed", "hoist", "mentionable"] {
            if !r[k].is_null() && !r[k].is_boolean() {
                return Err("Rol seçeneği geçersiz.".into());
            }
        }
        if r["managed"] == true {
            managed.insert(rid);
        }
    }
    let everyone = roles
        .iter()
        .find(|r| text(r, "id") == source)
        .ok_or("Temel rol eksik.")?;
    let target_everyone = existing_roles
        .iter()
        .find(|r| text(r, "id") == target)
        .ok_or("Hedef temel rol bulunamadı.")?;
    if bits(&everyone["permissions"])? != bits(&target_everyone["permissions"])?
        || bits(&everyone["permissions"])? & 8 != 0
    {
        return Err("Temel izinler uyumsuz. Kopyalayıcıdaki açık temel izin seçeneğini kullan veya uyumlu hedef seç.".into());
    }
    // Existing ordinary roles can leak access to an otherwise private cloned channel.
    for r in existing_roles {
        if text(r, "id") == target
            || bits(&r["permissions"])? == 0
            || bits(&r["permissions"])? & 8 != 0
        {
            continue;
        }
        if !roles
            .iter()
            .any(|s| s["managed"] != true && same_role(s, r))
        {
            return Err("Hedefte kaynaktan farklı temel izin veren roller var.".into());
        }
    }
    let new_roles = roles
        .iter()
        .filter(|r| {
            text(r, "id") != source
                && r["managed"] != true
                && !existing_roles
                    .iter()
                    .any(|x| x["managed"] != true && same_role(r, x))
        })
        .count();
    if existing_roles.len() + new_roles > 250 || existing_channels.len() + channels.len() > 500 {
        return Err("Hedef rol/kanal kapasitesi yetersiz.".into());
    }
    let mut channel_ids = HashSet::new();
    let categories = channels
        .iter()
        .filter(|c| c["type"] == 4)
        .map(|c| text(c, "id"))
        .collect::<HashSet<_>>();
    let features = guild["features"].as_array();
    let feature = |s: &str| features.is_some_and(|a| a.iter().any(|v| v == s));
    for c in channels {
        let cid = id(&c["id"])?;
        if !channel_ids.insert(cid) {
            return Err("Tekrarlanan kanal kimliği.".into());
        }
        name(&c["name"], 100)?;
        range(&c["position"], 0, 100000)?;
        let typ = c["type"].as_u64().ok_or("Kanal türü eksik.")?;
        if ![0, 2, 4, 5, 13, 15, 16].contains(&typ) {
            return Err("Desteklenmeyen kanal türü.".into());
        }
        let forum = [15, 16].contains(&typ);
        let voice = [2, 13].contains(&typ);
        if !c["parent_id"].is_null() && (typ == 4 || !categories.contains(text(c, "parent_id"))) {
            return Err("Üst kategori geçersiz.".into());
        }
        if typ == 4
            && channels
                .iter()
                .filter(|x| text(x, "parent_id") == cid)
                .count()
                > 50
        {
            return Err("Kategori kanal sınırı aşıldı.".into());
        }
        if !c["topic"].is_null()
            && c["topic"]
                .as_str()
                .is_none_or(|s| s.chars().count() > if forum { 4096 } else { 1024 })
        {
            return Err("Kanal açıklaması geçersiz.".into());
        }
        for k in ["rate_limit_per_user", "default_thread_rate_limit_per_user"] {
            if !c[k].is_null() {
                range(&c[k], 0, 21600)?;
            }
        }
        if !c["nsfw"].is_null() && !c["nsfw"].is_boolean() {
            return Err("Kanal seçeneği geçersiz.".into());
        }
        if !c["default_auto_archive_duration"].is_null()
            && (![0, 5, 15, 16].contains(&typ)
                || !matches!(
                    c["default_auto_archive_duration"].as_u64(),
                    Some(60 | 1440 | 4320 | 10080)
                ))
        {
            return Err("Arşiv süresi geçersiz.".into());
        }
        if !c["bitrate"].is_null() {
            if !voice {
                return Err("Ses ayarı farklı kanal türünde.".into());
            }
            let tier = guild["premium_tier"].as_u64().unwrap_or(0).min(3) as usize;
            let max = if typ == 13 {
                64000
            } else if feature("VIP_REGIONS") {
                384000
            } else {
                [96000, 128000, 256000, 384000][tier]
            };
            range(&c["bitrate"], 8000, max)?;
        }
        if !c["user_limit"].is_null() {
            range(&c["user_limit"], 0, if typ == 13 { 10000 } else { 99 })?;
        }
        if !c["rtc_region"].is_null()
            && c["rtc_region"].as_str().is_none_or(|s| {
                s.is_empty()
                    || s.len() > 64
                    || !s
                        .bytes()
                        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
            })
        {
            return Err("Ses bölgesi geçersiz.".into());
        }
        if !c["video_quality_mode"].is_null()
            && !matches!(c["video_quality_mode"].as_u64(), Some(1 | 2))
        {
            return Err("Video kalitesi geçersiz.".into());
        }
        let flags = c["flags"].as_u64().unwrap_or(0);
        let allowed = if forum { 16 } else { 0 }
            | if typ == 16 { 32768 } else { 0 }
            | if [0, 2, 5, 15, 16].contains(&typ) {
                2097152
            } else {
                0
            };
        if flags & !allowed != 0 || c["nsfw"] == true && flags & 2097152 != 0 {
            return Err("Kanal bayrakları desteklenmiyor.".into());
        }
        if typ == 5 && !feature("NEWS") && !existing_channels.iter().any(|x| x["type"] == 5)
            || [13, 15].contains(&typ)
                && !feature("COMMUNITY")
                && !existing_channels.iter().any(|x| x["type"] == typ)
            || typ == 16 && !existing_channels.iter().any(|x| x["type"] == 16)
        {
            return Err("Hedef bu kanal türünü desteklemiyor.".into());
        }
        if let Some(tags) = c.get("available_tags") {
            let tags = tags.as_array().ok_or("Etiket listesi geçersiz.")?;
            if !forum || tags.len() > 20 || flags & 16 != 0 && tags.is_empty() {
                return Err("Forum etiket kapsamı geçersiz.".into());
            }
            let mut names = HashSet::new();
            for tag in tags {
                name(&tag["name"], 20)?;
                if !tag["moderated"].is_boolean() || !names.insert(text(tag, "name")) {
                    return Err("Forum etiketi geçersiz.".into());
                }
                reaction(tag, false)?;
            }
        }
        if !c["default_reaction_emoji"].is_null() {
            if !forum {
                return Err("Forum emoji ayarı geçersiz.".into());
            }
            reaction(&c["default_reaction_emoji"], true)?;
        }
        if !c["default_sort_order"].is_null()
            && (!forum || !matches!(c["default_sort_order"].as_u64(), Some(0 | 1)))
        {
            return Err("Forum sıralaması geçersiz.".into());
        }
        if !c["default_forum_layout"].is_null()
            && (typ != 15 || !matches!(c["default_forum_layout"].as_u64(), Some(0 | 1 | 2)))
        {
            return Err("Forum görünümü geçersiz.".into());
        }
        let ows = c["permission_overwrites"]
            .as_array()
            .ok_or("İzin listesi eksik.")?;
        if ows.len() > 1000 {
            return Err("İzin listesi sınırı aşıldı.".into());
        }
        let mut seen = HashSet::new();
        for ow in ows {
            let rid = id(&ow["id"])?;
            bits(&ow["allow"])?;
            bits(&ow["deny"])?;
            if !seen.insert(rid)
                || !matches!(ow["type"].as_u64(), Some(0 | 1))
                || ow["type"] == 0 && (!role_ids.contains(rid) || managed.contains(rid))
            {
                return Err("İzin rolü/üyesi eşlenemiyor.".into());
            }
        }
    }
    Ok(())
}
pub fn same_role(a: &Value, b: &Value) -> bool {
    ["name", "permissions", "color"]
        .iter()
        .all(|k| a[k] == b[k])
        && ["hoist", "mentionable"]
            .iter()
            .all(|k| a[k].as_bool().unwrap_or(false) == b[k].as_bool().unwrap_or(false))
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn malformed_late_channel_is_rejected_before_restore() {
        let roles = json!([{"id":"1","name":"@everyone","permissions":"0","color":0,"position":0}]);
        let g = json!({"id":"2"});
        let target = json!([{"id":"2","permissions":"0"}]);
        let mut t = json!({"format":"discord-assistant-template","version":1,"name":"test","source_guild_id":"1","roles":roles,"channels":[{"id":"3","name":"valid","type":0,"position":0,"permission_overwrites":[]},{"id":"4","name":"invalid","type":0,"position":0,"parent_id":"999","permission_overwrites":[]}]});
        assert!(validate(&t, &g, target.as_array().unwrap(), &[]).is_err());
        t["channels"].as_array_mut().unwrap().pop();
        validate(&t, &g, target.as_array().unwrap(), &[]).unwrap();
        t["channels"][0]["permission_overwrites"] =
            json!([{"id":"99","type":0,"allow":"0","deny":"0"}]);
        assert!(validate(&t, &g, target.as_array().unwrap(), &[]).is_err());
    }
}
