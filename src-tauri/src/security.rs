use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AuditInput {
    guild: Value,
    roles: Vec<Value>,
    channels: Vec<Value>,
    members: Vec<Value>,
    webhooks: Vec<Value>,
    invites: Vec<Value>,
    automod: Vec<Value>,
    panels: Vec<Value>,
    coverage: Vec<String>,
}
#[derive(Serialize)]
pub struct Finding {
    severity: String,
    title: String,
    detail: String,
    target: String,
}
#[derive(Serialize)]
pub struct Report {
    findings: Vec<Finding>,
    coverage: Vec<String>,
    inventory: Value,
}
fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}
fn bits(v: &Value) -> Result<u64, String> {
    v.as_str()
        .and_then(|s| s.parse().ok())
        .ok_or("İzin verisi geçersiz.".into())
}
fn rank(r: &Value) -> (i64, std::cmp::Reverse<u64>) {
    (
        r["position"].as_i64().unwrap_or(0),
        std::cmp::Reverse(s(r, "id").parse().unwrap_or(u64::MAX)),
    )
}
fn everyone(channel: &Value, guild: &str, base: u64) -> Result<u64, String> {
    let ow = channel["permission_overwrites"]
        .as_array()
        .ok_or("Kanal izin matrisi eksik.")?;
    let mut p = base;
    if p & 8 == 0 {
        if let Some(o) = ow.iter().find(|o| s(o, "id") == guild && o["type"] == 0) {
            p = (p & !bits(&o["deny"])?) | bits(&o["allow"])?;
        }
    }
    Ok(p)
}
fn audit(input: AuditInput) -> Result<Report, String> {
    if input.roles.len() > 250
        || input.channels.len() > 500
        || input.members.len() > 20000
        || input.panels.len() > 1500
    {
        return Err("Denetim kapsamı sınırı aşıldı.".into());
    }
    let guild = s(&input.guild, "id");
    let role = input
        .roles
        .iter()
        .find(|r| s(r, "id") == guild)
        .ok_or("@everyone rolü bulunamadı.")?;
    let base = bits(&role["permissions"])?;
    let privileged =
        (1 << 3) | (1 << 28) | (1 << 5) | (1 << 4) | (1 << 29) | (1 << 1) | (1 << 2) | (1 << 13);
    let mut findings = vec![];
    let mut coverage = input.coverage;
    let mut add = |severity: &str, title: &str, detail: String, target: &str| {
        findings.push(Finding {
            severity: severity.into(),
            title: title.into(),
            detail,
            target: target.into(),
        })
    };
    if base & privileged != 0 {
        add("Yüksek","@everyone yönetim yetkisine sahip",format!("Genel rolde yönetim bitleri: {}. Bu yetkiler tüm üyelerin temel kapsamına eklenir.",base&privileged),guild)
    }
    for (field, title, weak) in [
        (
            "mfa_level",
            "Yönetici işlemlerinde iki aşamalı doğrulama zorunlu değil",
            0,
        ),
        ("verification_level", "Sunucu katılım doğrulaması düşük", 1),
        ("explicit_content_filter", "Medya içerik filtresi kapalı", 0),
    ] {
        match input.guild[field].as_u64() {
            Some(n) if n <= weak => add(
                "Dikkat",
                title,
                "Sunucunun kullanımına göre bu ayarı gözden geçir.".into(),
                guild,
            ),
            None => coverage.push(format!("{field} sunucu yanıtında verilmedi.")),
            _ => {}
        }
    }
    for c in &input.channels {
        let p = everyone(c, guild, base)?;
        if p & privileged != 0 && base & privileged == 0 {
            add("Yüksek","Kanal istisnasında genel yönetim yetkisi",format!("{} kanalındaki @everyone istisnası yönetim izinleri veriyor. Rol ve uygulama sınırlarını ayrıca incele.",s(c,"name")),s(c,"id"));
        }
        if let Some(parent) = input
            .channels
            .iter()
            .find(|x| x["id"] == c["parent_id"] && x["type"] == 4)
        {
            if everyone(parent, guild, base)? & 1024 == 0 && p & 1024 != 0 {
                add(
                    "Dikkat",
                    "Gizli kategori altında görünür kanal",
                    format!(
                        "{} kanalı, {} kategorisinin genel görünürlük sınırını paylaşmıyor.",
                        s(c, "name"),
                        s(parent, "name")
                    ),
                    s(c, "id"),
                );
            }
        }
    }
    let mut combinations = std::collections::HashSet::new();
    let mut paths = 0;
    for m in &input.members {
        if s(&m["user"], "id") == s(&input.guild, "owner_id") {
            continue;
        }
        let Some(ids) = m["roles"].as_array() else {
            coverage.push("Bazı üye rol listeleri eksik.".into());
            continue;
        };
        let mut owned = input
            .roles
            .iter()
            .filter(|r| s(r, "id") == guild || ids.contains(&r["id"]))
            .collect::<Vec<_>>();
        owned.sort_by_key(|r| s(r, "id"));
        let combination = owned
            .iter()
            .map(|r| s(r, "id"))
            .collect::<Vec<_>>()
            .join(",");
        if !combinations.insert(combination) {
            continue;
        }
        let mut permissions = 0;
        for r in &owned {
            permissions |= bits(&r["permissions"])?;
        }
        if permissions & 8 != 0 || permissions & (1 << 28) == 0 {
            continue;
        }
        let highest = owned.iter().map(|r| rank(r)).max().unwrap_or_default();
        for target in &input.roles {
            if target["managed"] == true
                || s(target, "id") == guild
                || owned.iter().any(|r| r["id"] == target["id"])
                || rank(target) >= highest
            {
                continue;
            }
            let gains = bits(&target["permissions"])? & privileged & !permissions;
            if gains != 0 {
                paths += 1;
                if paths <= 500 {
                    add("Yüksek","Mevcut role atama üzerinden yetki genişlemesi",format!("Rol birleşimi [{}], altındaki {} rolünü atayabilir. Ek yönetim bitleri: {}. Bot komutlarının özel izinleri bu bulgunun kapsamında değildir.",owned.iter().map(|r|s(r,"name")).collect::<Vec<_>>().join(" + "),s(target,"name"),gains),s(target,"id"));
                }
            }
        }
    }
    if input.members.is_empty() {
        coverage
            .push("Üye birleşimleri okunmadı; yalnız rol düzeyinde olası yollar incelendi.".into());
        for actor in &input.roles {
            let p = bits(&actor["permissions"])?;
            if p & 8 != 0 || p & (1 << 28) == 0 {
                continue;
            }
            for target in &input.roles {
                if target["managed"] == true
                    || rank(target) >= rank(actor)
                    || s(target, "id") == guild
                {
                    continue;
                }
                let gains = bits(&target["permissions"])? & privileged & !p;
                if gains != 0 {
                    add("Olası","Rol hiyerarşisinde olası yetki genişlemesi",format!("{} rolü altındaki {} rolünü atayabilir; gerçek üye birleşimleri doğrulanmadı.",s(actor,"name"),s(target,"name")),s(target,"id"));
                }
            }
        }
    }
    if paths > 500 {
        coverage.push(format!("{paths} yoldan ilk 500'ü raporlandı."));
    }
    for panel in &input.panels {
        let Some(role) = input.roles.iter().find(|r| r["id"] == panel["role"]) else {
            continue;
        };
        if bits(&role["permissions"])? & privileged == 0 || role["managed"] == true {
            continue;
        }
        let Some(channel) = input.channels.iter().find(|c| c["id"] == panel["channel"]) else {
            continue;
        };
        if everyone(channel, guild, base)? & 1024 == 0 {
            continue;
        }
        let Some(bot) = input
            .members
            .iter()
            .find(|m| m["user"]["id"] == panel["bot"])
        else {
            coverage.push(
                "Rol paneli sahibinin üye rolleri bulunamadı; atama yetkisi doğrulanamadı.".into(),
            );
            continue;
        };
        let bot_roles = input
            .roles
            .iter()
            .filter(|r| {
                bot["roles"]
                    .as_array()
                    .is_some_and(|a| a.contains(&r["id"]))
            })
            .collect::<Vec<_>>();
        let mut p = base;
        for r in &bot_roles {
            p |= bits(&r["permissions"])?;
        }
        if p & (8 | (1 << 28)) != 0 && bot_roles.iter().any(|r| rank(r) > rank(role)) {
            add("Olası","Ayrıcalıklı rol dağıtım paneli",format!("Genel erişimli {} kanalındaki bot paneli {} rolüne bağlı. Botun özel kod/veritabanı denetimleri API'den kanıtlanamaz; bu kesin bir açık değildir.",s(channel,"name"),s(role,"name")),s(role,"id"));
        }
    }
    if !input.invites.is_empty() {
        let permanent = input.invites.iter().filter(|i| i["max_age"] == 0).count();
        if permanent > 0 {
            add(
                "Dikkat",
                "Süresiz davetler mevcut",
                format!(
                    "{permanent} davet süre sınırı taşımıyor. Davet kodları rapora dahil edilmedi."
                ),
                guild,
            );
        }
    }
    if !input.webhooks.is_empty() {
        add(
            "Bilgi",
            "Webhook envanteri",
            format!(
                "{} webhook erişilebildi. Anahtar ve adresler rapora dahil edilmedi.",
                input.webhooks.len()
            ),
            guild,
        );
    }
    if input.automod.is_empty() && !coverage.iter().any(|c| c.starts_with("AutoMod:")) {
        add(
            "Dikkat",
            "AutoMod kuralı bulunamadı",
            "Bu sunucuda okunabilen otomatik moderasyon kuralı yok.".into(),
            guild,
        );
    }
    findings.sort_by_key(|f| match f.severity.as_str() {
        "Yüksek" => 0,
        "Dikkat" => 1,
        "Olası" => 2,
        _ => 3,
    });
    Ok(Report {
        findings,
        coverage,
        inventory: json!({"roles":input.roles.len(),"channels":input.channels.len(),"members":input.members.len(),"webhooks":input.webhooks.len(),"invites":input.invites.len(),"automod":input.automod.len(),"panels":input.panels.len()}),
    })
}
#[tauri::command]
pub async fn security_analyze(snapshot: AuditInput) -> Result<Report, String> {
    tauri::async_runtime::spawn_blocking(move || audit(snapshot))
        .await
        .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    fn sample() -> AuditInput {
        AuditInput {
            guild: json!({"id":"100","owner_id":"999","mfa_level":1,"verification_level":3,"explicit_content_filter":2}),
            roles: vec![
                json!({"id":"100","name":"@everyone","permissions":"0","position":0}),
                json!({"id":"200","name":"Role manager","permissions":"268435456","position":1}),
                json!({"id":"201","name":"Decoration","permissions":"0","position":10}),
                json!({"id":"202","name":"Admin","permissions":"8","position":5}),
            ],
            channels: vec![],
            members: vec![],
            webhooks: vec![],
            invites: vec![],
            automod: vec![json!({"id":"1"})],
            panels: vec![],
            coverage: vec![],
        }
    }
    #[test]
    fn normal_admin_role_is_inventory_not_a_risk() {
        let r = audit(sample()).unwrap();
        assert!(r.findings.is_empty());
    }
    #[test]
    fn combined_member_hierarchy_finds_real_role_grant_path() {
        let mut s = sample();
        s.members = vec![
            json!({"user":{"id":"300"},"roles":["200","201"]}),
            json!({"user":{"id":"301"},"roles":["202"]}),
        ];
        let r = audit(s).unwrap();
        assert_eq!(r.findings.len(), 1);
        assert_eq!(r.findings[0].target, "202");
        assert_eq!(r.findings[0].severity, "Yüksek");
    }
    #[test]
    fn hidden_parent_public_child_is_reported_and_missing_scope_is_not_silenced() {
        let mut s = sample();
        s.roles[0]["permissions"] = json!("1024");
        s.channels = vec![
            json!({"id":"400","name":"private","type":4,"permission_overwrites":[{"id":"100","type":0,"allow":"0","deny":"1024"}]}),
            json!({"id":"401","name":"public","type":0,"parent_id":"400","permission_overwrites":[]}),
        ];
        let r = audit(s).unwrap();
        assert!(r
            .findings
            .iter()
            .any(|f| f.title.contains("Gizli kategori")));
        assert!(r.coverage.iter().any(|s| s.contains("Üye birleşimleri")));
    }
}
