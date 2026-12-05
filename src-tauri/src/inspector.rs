use serde_json::{json, Value};
#[tauri::command]
pub fn inspect_snowflake(id: String) -> Result<Value, String> {
    if id.is_empty()
        || id.starts_with('0')
        || id.len() > 20
        || !id.bytes().all(|b| b.is_ascii_digit())
    {
        return Err("Geçerli bir Discord kimliği gir.".into());
    }
    let number = id
        .parse::<u64>()
        .map_err(|_| "Discord kimliği sınırı aşıldı.")?;
    let milliseconds = (number >> 22) + 1420070400000;
    Ok(
        json!({"id":id,"timestamp_ms":milliseconds,"worker":(number>>17)&31,"process":(number>>12)&31,"increment":number&4095,"tag":format!("<t:{}:R>",milliseconds/1000)}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn decoding_preserves_64_bit_ids() {
        let r = inspect_snowflake("175928847299117063".into()).unwrap();
        assert_eq!(r["timestamp_ms"], 1462015105796u64);
        assert_eq!(r["increment"], 7);
        for id in ["0", "-1", "18446744073709551616", "1/2"] {
            assert!(inspect_snowflake(id.into()).is_err());
        }
    }
}
