use chrono::{DateTime, Local, NaiveDateTime, TimeZone, Utc};
use std::fs::{self, FileTimes, OpenOptions};
use std::path::Path;
use std::time::{Duration as StdDuration, SystemTime, UNIX_EPOCH};

#[cfg(windows)]
use std::os::windows::fs::FileTimesExt;

pub fn format_system_time(st: SystemTime) -> String {
    let dt: DateTime<Local> = DateTime::from(st);
    dt.format("%Y:%m:%d %H:%M:%S").to_string()
}

pub fn read_os_dates(path: &Path) -> (Option<String>, Option<String>) {
    match fs::metadata(path) {
        Ok(meta) => {
            let created = meta.created().ok().map(format_system_time);
            let modified = meta.modified().ok().map(format_system_time);
            (created, modified)
        }
        Err(_) => (None, None),
    }
}

pub fn parse_exif_datetime(s: &str) -> Option<NaiveDateTime> {
    let cleaned = s.trim();
    if cleaned.len() < 10 {
        return None;
    }
    let base = if cleaned.len() >= 19 {
        &cleaned[..19]
    } else {
        cleaned
    };

    for fmt in [
        "%Y:%m:%d %H:%M:%S",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%dT%H:%M:%S",
        "%Y/%m/%d %H:%M:%S",
    ] {
        if let Ok(dt) = NaiveDateTime::parse_from_str(base, fmt) {
            return Some(dt);
        }
    }

    if cleaned.len() >= 10 {
        let d = &cleaned[..10];
        for fmt in ["%Y:%m:%d", "%Y-%m-%d", "%Y/%m/%d"] {
            if let Ok(date) = chrono::NaiveDate::parse_from_str(d, fmt) {
                return date.and_hms_opt(12, 0, 0);
            }
        }
    }
    None
}

pub fn format_naive_exif(dt: NaiveDateTime) -> String {
    dt.format("%Y:%m:%d %H:%M:%S").to_string()
}

pub fn naive_to_local_timestamp(dt: NaiveDateTime) -> Option<DateTime<Utc>> {
    let local_dt = Local
        .from_local_datetime(&dt)
        .single()
        .or_else(|| Local.from_local_datetime(&dt).earliest())?;
    Some(local_dt.with_timezone(&Utc))
}

pub fn set_os_dates(path: &Path, exif_date: &str) -> Result<(), String> {
    let naive = parse_exif_datetime(exif_date)
        .ok_or_else(|| format!("Invalid timestamp format: {}", exif_date))?;
    let utc = naive_to_local_timestamp(naive)
        .ok_or_else(|| format!("Could not convert local timestamp: {}", exif_date))?;

    let secs = utc.timestamp();
    if secs < 0 {
        return Err("Timestamp precedes Unix epoch and cannot be written to OS times".to_string());
    }
    let st = UNIX_EPOCH + StdDuration::from_secs(secs as u64);

    let file = OpenOptions::new()
        .write(true)
        .open(path)
        .map_err(|e| format!("Failed opening file to update OS timestamps: {}", e))?;

    let mut times = FileTimes::new().set_modified(st);
    #[cfg(windows)]
    {
        times = times.set_created(st);
    }

    file.set_times(times)
        .map_err(|e| format!("Failed updating OS timestamps: {}", e))?;

    Ok(())
}
