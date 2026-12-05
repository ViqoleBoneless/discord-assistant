use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    sync::{Arc, Mutex},
    time::Instant,
};
#[derive(Default)]
pub struct Analytics(Arc<Mutex<HashMap<String, Session>>>);
struct Session {
    at: Instant,
    next: usize,
    report: Report,
}
#[derive(Deserialize)]
pub struct Row {
    author: String,
    name: String,
    content: String,
    date: String,
    attachments: usize,
    embeds: usize,
}
#[derive(Default, Serialize)]
pub struct Report {
    messages: usize,
    characters: usize,
    words: usize,
    attachments: usize,
    embeds: usize,
    links: usize,
    invalid_dates: usize,
    first: Option<String>,
    last: Option<String>,
    authors: BTreeMap<String, Author>,
    days: BTreeMap<String, usize>,
    hours: [usize; 24],
    terms: BTreeMap<String, usize>,
    limited_terms: bool,
}
#[derive(Default, Serialize)]
struct Author {
    name: String,
    messages: usize,
    characters: usize,
}
fn append(report: &mut Report, rows: Vec<Row>) -> Result<(), String> {
    if rows.len() > 1000
        || rows.iter().any(|r| {
            r.content.len() > 64000
                || r.name.len() > 400
                || r.author.len() > 400
                || r.date.len() > 100
                || r.attachments > 100
                || r.embeds > 100
        })
    {
        return Err("Analiz sayfası sınırı geçersiz.".into());
    }
    for row in rows {
        report.messages += 1;
        report.characters += row.content.chars().count();
        report.attachments += row.attachments;
        report.embeds += row.embeds;
        report.links += row.content.match_indices("https://").count()
            + row.content.match_indices("http://").count();
        if report.authors.len() >= 100000 && !report.authors.contains_key(&row.author) {
            return Err("Analiz 100.000 farklı kullanıcı sınırını aştı.".into());
        }
        let a = report.authors.entry(row.author).or_default();
        a.name = row.name;
        a.messages += 1;
        a.characters += row.content.chars().count();
        if row.date.is_ascii()
            && row.date.len() >= 19
            && row.date.as_bytes()[4] == b'-'
            && row.date.as_bytes()[7] == b'-'
            && row.date.as_bytes()[10] == b'T'
        {
            let day = row.date[..10].to_string();
            let hour = row.date[11..13].parse::<usize>().ok().filter(|n| *n < 24);
            if let Some(hour) = hour {
                report.hours[hour] += 1;
                *report.days.entry(day.clone()).or_default() += 1;
                if report.first.as_ref().is_none_or(|s| row.date < *s) {
                    report.first = Some(row.date.clone())
                }
                if report.last.as_ref().is_none_or(|s| row.date > *s) {
                    report.last = Some(row.date.clone())
                }
            } else {
                report.invalid_dates += 1;
            }
        } else {
            report.invalid_dates += 1;
        }
        for word in row.content.split(|c: char| !c.is_alphanumeric()) {
            let count = word.chars().count();
            if count == 0 {
                continue;
            }
            report.words += 1;
            if !(2..=40).contains(&count) || word.chars().all(|c| c.is_ascii_digit()) {
                continue;
            }
            let word = word
                .chars()
                .flat_map(|c| match c {
                    'I' => "ı".chars().collect::<Vec<_>>(),
                    'İ' => "i".chars().collect(),
                    c => c.to_lowercase().collect(),
                })
                .collect::<String>();
            if [
                "ve", "bir", "bu", "da", "de", "ile", "mi", "için", "the", "and", "to", "of",
                "https", "http", "com",
            ]
            .contains(&word.as_str())
            {
                continue;
            }
            if report.terms.len() < 50000 || report.terms.contains_key(&word) {
                *report.terms.entry(word).or_default() += 1;
            } else {
                report.limited_terms = true;
            }
        }
    }
    Ok(())
}
#[tauri::command]
pub fn analytics_start(id: String, state: tauri::State<'_, Analytics>) -> Result<(), String> {
    if id.len() != 36 || !id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') {
        return Err("Analiz kimliği geçersiz.".into());
    }
    let mut s = state.0.lock().map_err(|_| "Analiz kilidi açılamadı.")?;
    s.retain(|_, v| v.at.elapsed().as_secs() < 3600);
    if s.len() >= 4 || s.contains_key(&id) {
        return Err("Önce açık analizi tamamla.".into());
    }
    s.insert(
        id,
        Session {
            at: Instant::now(),
            next: 0,
            report: Report::default(),
        },
    );
    Ok(())
}
#[tauri::command]
pub async fn analytics_feed(
    id: String,
    index: usize,
    rows: Vec<Row>,
    state: tauri::State<'_, Analytics>,
) -> Result<usize, String> {
    let sessions = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut s = sessions.lock().map_err(|_| "Analiz kilidi açılamadı.")?;
        let job = s.get_mut(&id).ok_or("Analiz oturumu bulunamadı.")?;
        if job.next != index {
            return Err("Analiz sayfa sırası değişti.".into());
        }
        if let Err(e) = append(&mut job.report, rows) {
            s.remove(&id);
            return Err(e);
        }
        job.next += 1;
        job.at = Instant::now();
        Ok(job.report.messages)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn analytics_finish(id: String, state: tauri::State<'_, Analytics>) -> Result<Report, String> {
    state
        .0
        .lock()
        .map_err(|_| "Analiz kilidi açılamadı.")?
        .remove(&id)
        .map(|v| v.report)
        .ok_or("Analiz oturumu bulunamadı.".into())
}
#[tauri::command]
pub fn analytics_cancel(id: String, state: tauri::State<'_, Analytics>) -> Result<(), String> {
    state
        .0
        .lock()
        .map_err(|_| "Analiz kilidi açılamadı.")?
        .remove(&id);
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unicode_counts_and_page_merging_preserve_scope() {
        let mut r = Report::default();
        for _ in 0..2 {
            append(
                &mut r,
                vec![Row {
                    author: "1".into(),
                    name: "İpek".into(),
                    content: "Merhaba dünya https://example.org 🌱".into(),
                    date: "2026-11-06T08:00:00Z".into(),
                    attachments: 1,
                    embeds: 0,
                }],
            )
            .unwrap();
        }
        assert_eq!(r.messages, 2);
        assert_eq!(r.authors["1"].messages, 2);
        assert_eq!(r.terms["merhaba"], 2);
        assert_eq!(r.links, 2);
        assert_eq!(r.hours[8], 2);
        assert_eq!(r.attachments, 2);
        assert_eq!(r.days["2026-11-06"], 2);
    }
    #[test]
    fn malformed_dates_are_coverage_not_panics() {
        let mut r = Report::default();
        append(
            &mut r,
            vec![Row {
                author: "1".into(),
                name: "u".into(),
                content: "ok".into(),
                date: "şüpheli tarih".into(),
                attachments: 0,
                embeds: 0,
            }],
        )
        .unwrap();
        assert_eq!(r.invalid_dates, 1);
        assert_eq!(r.messages, 1);
    }
}
