use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::path::Path;

pub fn open(root: &Path) -> Result<Connection, String> {
    std::fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let db = Connection::open(root.join("archive.sqlite")).map_err(|e| e.to_string())?;
    db.busy_timeout(std::time::Duration::from_secs(10))
        .map_err(|e| e.to_string())?;
    db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA trusted_schema=OFF;
      CREATE TABLE IF NOT EXISTS snapshots(job TEXT PRIMARY KEY,revision INTEGER NOT NULL,generation TEXT NOT NULL,metadata TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS builds(generation TEXT PRIMARY KEY,job TEXT NOT NULL,revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS pages(generation TEXT,channel TEXT,number INTEGER,body TEXT NOT NULL,PRIMARY KEY(generation,channel,number));
      CREATE TABLE IF NOT EXISTS messages(generation TEXT,channel TEXT,id TEXT,author TEXT,name TEXT,date TEXT,body TEXT,search TEXT,PRIMARY KEY(generation,channel,id));
      CREATE INDEX IF NOT EXISTS messages_scope ON messages(generation,channel,date,author);
      CREATE VIRTUAL TABLE IF NOT EXISTS message_search USING fts5(search,tokenize='trigram');
      CREATE TABLE IF NOT EXISTS media(job TEXT,key TEXT,hash TEXT NOT NULL,size INTEGER NOT NULL,metadata TEXT,PRIMARY KEY(job,key));
      CREATE INDEX IF NOT EXISTS media_hash ON media(hash);
      CREATE TABLE IF NOT EXISTS asset_records(job TEXT,key TEXT,metadata TEXT,PRIMARY KEY(job,key));").map_err(|e| e.to_string())?;
    Ok(db)
}
pub fn valid_job(id: &str) -> Result<(), String> {
    if id.len() != 36 || !id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') {
        return Err("Yedek kimliği geçersiz.".into());
    }
    Ok(())
}
pub fn valid_id(id: &str) -> Result<(), String> {
    if id.starts_with('0') || id.parse::<u64>().is_err() {
        return Err("Discord kimliği geçersiz.".into());
    }
    Ok(())
}
pub fn text<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or("")
}
fn fold(s: &str) -> String {
    s.replace('I', "ı").replace('İ', "i").to_lowercase()
}
pub fn ready(db: &Connection, job: &str, revision: i64) -> Result<bool, String> {
    Ok(db
        .query_row(
            "SELECT revision=?2 FROM snapshots WHERE job=?1",
            params![job, revision],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .unwrap_or(false))
}
pub fn begin(db: &Connection, job: &str, revision: i64, generation: &str) -> Result<(), String> {
    valid_job(job)?;
    valid_job(generation)?;
    db.execute(
        "INSERT INTO builds VALUES(?1,?2,?3)",
        params![generation, job, revision],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}
pub fn feed(
    db: &mut Connection,
    generation: &str,
    channel: &str,
    number: i64,
    rows: &[Value],
) -> Result<(), String> {
    valid_id(channel)?;
    if rows.len() > 100
        || number < 0
        || serde_json::to_vec(rows).map_err(|e| e.to_string())?.len() > 16 * 1024 * 1024
    {
        return Err("İndeks sayfası sınırı geçersiz.".into());
    }
    let found: bool = db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM builds WHERE generation=?1)",
            [generation],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if !found {
        return Err("İndeks hazırlığı bulunamadı.".into());
    }
    let tx = db.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO pages VALUES(?1,?2,?3,?4)",
        params![
            generation,
            channel,
            number,
            serde_json::to_string(rows).unwrap()
        ],
    )
    .map_err(|e| e.to_string())?;
    for m in rows {
        let id = text(m, "id");
        let author = text(&m["author"], "id");
        valid_id(id)?;
        valid_id(author)?;
        if m["content"].as_str().is_none()
            || m["timestamp"].as_str().is_none()
            || m["author"]["username"].as_str().is_none()
            || m.get("channel_id")
                .is_some_and(|v| v.as_str() != Some(channel))
        {
            return Err("İndeks mesajı/kanalı geçersiz.".into());
        }
        let name = m["author"]["global_name"]
            .as_str()
            .filter(|s| !s.is_empty())
            .unwrap_or(text(&m["author"], "username"));
        let searchable = fold(&format!(
            "{id} {author} {name} {} {} {} {} {}",
            text(&m["author"], "username"),
            text(m, "content"),
            m["embeds"],
            m["attachments"],
            m["components"]
        ));
        tx.execute(
            "INSERT INTO messages VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
            params![
                generation,
                channel,
                id,
                author,
                name,
                text(m, "timestamp"),
                m.to_string(),
                searchable
            ],
        )
        .map_err(|e| e.to_string())?;
        let rid = tx.last_insert_rowid();
        tx.execute(
            "INSERT INTO message_search(rowid,search) VALUES(?1,?2)",
            params![rid, searchable],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())
}
pub fn finish(db: &mut Connection, generation: &str, metadata: &Value) -> Result<(), String> {
    let job = text(metadata, "id");
    valid_job(job)?;
    let revision = metadata["revision"]
        .as_i64()
        .ok_or("İndeks revizyonu eksik.")?;
    let matching: bool = db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM builds WHERE generation=?1 AND job=?2 AND revision=?3)",
            params![generation, job, revision],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if !matching {
        return Err("İndeks kaynağı değişti.".into());
    }
    let tx = db.transaction().map_err(|e| e.to_string())?;
    let actual: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM messages WHERE generation=?1",
            [generation],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let expected: u64 = metadata["channels"]
        .as_array()
        .ok_or("Kanal kapsamı eksik.")?
        .iter()
        .map(|c| c["messages"].as_u64().unwrap_or(0))
        .sum();
    if actual as u64 != expected {
        return Err("İndeks mesaj sayısı yedekle eşleşmiyor.".into());
    }
    let mut channels = std::collections::HashSet::new();
    for channel in metadata["channels"].as_array().unwrap() {
        let id = text(channel, "id");
        valid_id(id)?;
        if !channels.insert(id) {
            return Err("Yinelenen kanal kimliği.".into());
        }
        let count: i64 = tx
            .query_row(
                "SELECT count(*) FROM messages WHERE generation=?1 AND channel=?2",
                params![generation, id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if Some(count as u64) != channel["messages"].as_u64() {
            return Err("İndeks kanal sayısı uyuşmuyor.".into());
        }
        let(pages,min,max):(i64,Option<i64>,Option<i64>)=tx.query_row("SELECT count(*),min(number),max(number) FROM pages WHERE generation=?1 AND channel=?2",params![generation,id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).map_err(|e|e.to_string())?;
        if channel["pages"].as_u64() != Some(pages as u64)
            || (pages > 0 && (min != Some(0) || max != Some(pages - 1)))
        {
            return Err("İndeks sayfa kapsamı eksik veya sırası bozuk.".into());
        }
    }
    tx.execute(
        "INSERT OR REPLACE INTO snapshots VALUES(?1,?2,?3,?4)",
        params![job, revision, generation, metadata.to_string()],
    )
    .map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM builds WHERE generation=?1", [generation])
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    prune(db)
}
pub fn cancel(db: &mut Connection, generation: &str) -> Result<(), String> {
    db.execute("DELETE FROM builds WHERE generation=?1", [generation])
        .map_err(|e| e.to_string())?;
    prune(db)
}
fn prune(db: &mut Connection) -> Result<(), String> {
    db.execute_batch("BEGIN; DELETE FROM message_search WHERE rowid IN (SELECT rowid FROM messages WHERE generation NOT IN(SELECT generation FROM snapshots UNION SELECT generation FROM builds)); DELETE FROM messages WHERE generation NOT IN(SELECT generation FROM snapshots UNION SELECT generation FROM builds); DELETE FROM pages WHERE generation NOT IN(SELECT generation FROM snapshots UNION SELECT generation FROM builds); COMMIT;").map_err(|e|e.to_string())
}
pub fn remove(db: &mut Connection, job: &str) -> Result<(), String> {
    valid_job(job)?;
    db.execute("DELETE FROM snapshots WHERE job=?1", [job])
        .map_err(|e| e.to_string())?;
    db.execute("DELETE FROM builds WHERE job=?1", [job])
        .map_err(|e| e.to_string())?;
    db.execute("DELETE FROM media WHERE job=?1", [job])
        .map_err(|e| e.to_string())?;
    db.execute("DELETE FROM asset_records WHERE job=?1", [job])
        .map_err(|e| e.to_string())?;
    prune(db)
}
pub fn search(
    db: &Connection,
    jobs: &[String],
    filter: &Value,
    offset: i64,
    limit: i64,
) -> Result<Value, String> {
    if jobs.is_empty() || jobs.len() > 10000 || offset < 0 || !(1..=10000).contains(&limit) {
        return Err("Arama kapsamı geçersiz.".into());
    }
    let mut generations = vec![];
    for job in jobs {
        valid_job(job)?;
        generations.push(
            db.query_row(
                "SELECT generation FROM snapshots WHERE job=?1",
                [job],
                |r| r.get::<_, String>(0),
            )
            .map_err(|_| "Yedek indeksi hazır değil.")?,
        );
    }
    let query = fold(text(filter, "query").trim());
    if query.len() > 2000 {
        return Err("Arama metni çok uzun.".into());
    }
    let scopes = generations
        .iter()
        .map(|_| "?")
        .collect::<Vec<_>>()
        .join(",");
    let mut args: Vec<rusqlite::types::Value> =
        generations.iter().cloned().map(Into::into).collect();
    let base=format!("m.generation IN ({scopes}) AND (?='' OR m.channel=?) AND (?='' OR m.author=?) AND (?='' OR substr(m.date,1,10)>=?) AND (?='' OR substr(m.date,1,10)<=?)");
    for key in ["channel", "author", "from", "to"] {
        let v = text(filter, key).to_string();
        args.push(v.clone().into());
        args.push(v.into());
    }
    let matching = if query.chars().count() >= 3 {
        args.push(format!("\"{}\"", query.replace('"', "\"\"")).into());
        format!(
            "{base} AND m.rowid IN(SELECT rowid FROM message_search WHERE message_search MATCH ?)"
        )
    } else {
        args.push(
            format!(
                "%{}%",
                query
                    .replace('\\', "\\\\")
                    .replace('%', "\\%")
                    .replace('_', "\\_")
            )
            .into(),
        );
        format!("{base} AND m.search LIKE ? ESCAPE '\\'")
    };
    let total: i64 = db
        .query_row(
            &format!("SELECT count(*) FROM messages m WHERE {matching}"),
            rusqlite::params_from_iter(args.iter()),
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let mut paged = args.clone();
    paged.push(limit.into());
    paged.push(offset.into());
    let mut stmt=db.prepare(&format!("SELECT s.job,m.channel,m.body FROM messages m JOIN snapshots s ON s.generation=m.generation WHERE {matching} ORDER BY length(m.id),m.id,m.channel LIMIT ? OFFSET ?")).map_err(|e|e.to_string())?;
    let hits=stmt.query_map(rusqlite::params_from_iter(paged.iter()),|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?))).map_err(|e|e.to_string())?.map(|r|r.map(|(job,channel,body)|json!({"job":job,"channel":channel,"message":serde_json::from_str::<Value>(&body).unwrap_or(Value::Null)}))).collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
    let mut stmt=db.prepare(&format!("SELECT m.author,m.name FROM messages m WHERE m.generation IN({scopes}) GROUP BY m.author ORDER BY m.name,m.author")).map_err(|e|e.to_string())?;
    let authors = stmt
        .query_map(rusqlite::params_from_iter(generations.iter()), |r| {
            Ok(json!({"id":r.get::<_,String>(0)?,"name":r.get::<_,String>(1)?}))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(json!({"hits":hits,"total":total,"scanned":total,"authors":authors,"indexed":true}))
}

#[cfg(test)]
mod tests {
    use super::*;
    const JOB: &str = "11111111-1111-1111-1111-111111111111";
    const GEN: &str = "22222222-2222-2222-2222-222222222222";
    fn root() -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!(
            "studio-index-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&p).unwrap();
        p
    }
    fn row(id: u64) -> Value {
        json!({"id":id.to_string(),"channel_id":"4","content":"IŞIK İletişim % literal","timestamp":"2026-11-09T10:00:00Z","author":{"id":"2","username":"deniz"},"attachments":[{"id":"7","filename":"rapor.pdf"}],"embeds":[{"title":"özel embed başlığı"}]})
    }
    fn metadata(count: u64, pages: u64, revision: u64) -> Value {
        json!({"id":JOB,"revision":revision,"channels":[{"id":"4","messages":count,"pages":pages}]})
    }
    #[test]
    fn fts_ids_files_embeds_turkish_and_filters() {
        let p = root();
        {
            let mut db = open(&p).unwrap();
            begin(&db, JOB, 0, GEN).unwrap();
            feed(&mut db, GEN, "4", 0, &[row(100), row(101)]).unwrap();
            finish(&mut db, GEN, &metadata(2, 1, 0)).unwrap();
            for query in ["ışık", "iletişim", "rapor.pdf", "embed", "100", "%"] {
                let r = search(&db, &[JOB.into()], &json!({"query":query}), 0, 50).unwrap();
                assert!(r["total"].as_i64().unwrap() > 0, "{query}");
            }
            assert_eq!(
                search(&db, &[JOB.into()], &json!({"author":"9"}), 0, 50).unwrap()["total"],
                0
            );
            assert_eq!(
                search(&db, &[JOB.into()], &json!({"from":"2026-11-10"}), 0, 50).unwrap()["total"],
                0
            );
            let r = search(&db, &[JOB.into()], &json!({}), 1, 1).unwrap();
            assert_eq!(r["total"], 2);
            assert_eq!(r["hits"].as_array().unwrap().len(), 1);
            assert_eq!(r["authors"].as_array().unwrap().len(), 1);
        }
        std::fs::remove_dir_all(p).unwrap();
    }
    #[test]
    fn cancelled_or_incomplete_generation_keeps_previous_snapshot() {
        let p = root();
        {
            let mut db = open(&p).unwrap();
            begin(&db, JOB, 0, GEN).unwrap();
            feed(&mut db, GEN, "4", 0, &[row(100)]).unwrap();
            finish(&mut db, GEN, &metadata(1, 1, 0)).unwrap();
            let next = "33333333-3333-3333-3333-333333333333";
            begin(&db, JOB, 1, next).unwrap();
            feed(&mut db, next, "4", 1, &[row(101)]).unwrap();
            assert!(finish(&mut db, next, &metadata(1, 1, 1)).is_err());
            assert!(ready(&db, JOB, 0).unwrap());
            cancel(&mut db, next).unwrap();
            assert_eq!(
                search(&db, &[JOB.into()], &json!({}), 0, 50).unwrap()["hits"][0]["message"]["id"],
                "100"
            );
            remove(&mut db, JOB).unwrap();
            assert!(!ready(&db, JOB, 0).unwrap());
            assert_eq!(
                db.query_row::<i64, _, _>("SELECT count(*) FROM message_search", [], |r| r.get(0))
                    .unwrap(),
                0
            );
        }
        std::fs::remove_dir_all(p).unwrap();
    }
    #[test]
    fn hundred_thousand_messages_search_returns_only_requested_page() {
        let p = root();
        let started = std::time::Instant::now();
        {
            let mut db = open(&p).unwrap();
            begin(&db, JOB, 0, GEN).unwrap();
            for page in 0..1000 {
                let rows = (0..100)
                    .map(|i| row((page * 100 + i + 1000) as u64))
                    .collect::<Vec<_>>();
                feed(&mut db, GEN, "4", page, &rows).unwrap();
            }
            finish(&mut db, GEN, &metadata(100000, 1000, 0)).unwrap();
            let query = std::time::Instant::now();
            let r = search(&db, &[JOB.into()], &json!({"query":"rapor.pdf"}), 50000, 50).unwrap();
            assert_eq!(r["total"], 100000);
            assert_eq!(r["hits"].as_array().unwrap().len(), 50);
            eprintln!(
                "100k index: {:?}; paged FTS query: {:?}",
                started.elapsed(),
                query.elapsed()
            );
        }
        std::fs::remove_dir_all(p).unwrap();
    }
}
