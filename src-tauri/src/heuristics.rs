use crate::fs_dates::{format_naive_exif, parse_exif_datetime, read_os_dates};
use crate::models::{
    DiagnosticCode, DiagnosticIssue, GpsCoords, HealthStatus, MediaFile, RecoverySource,
    RepairOperation, SmartRuleConfig, TagDiff,
};
use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, NaiveDateTime, Utc};
use regex::Regex;
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

const IMAGE_EXTS: &[&str] = &[
    "jpg", "jpeg", "png", "gif", "webp", "tif", "tiff", "heic", "heif", "dng", "cr2", "cr3", "nef",
    "arw", "orf", "raf",
];
const VIDEO_EXTS: &[&str] = &["mp4", "mov", "m4v", "3gp", "avi", "mkv"];

pub fn classify_media_type(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_lowercase();
    if IMAGE_EXTS.contains(&ext.as_str()) {
        Some("image")
    } else if VIDEO_EXTS.contains(&ext.as_str()) {
        Some("video")
    } else {
        None
    }
}

pub fn collect_media_paths(inputs: &[String], recursive: bool) -> Vec<String> {
    let mut results = Vec::new();
    for raw in inputs {
        let p = Path::new(raw);
        if p.is_file() {
            if classify_media_type(p).is_some() {
                results.push(p.to_string_lossy().to_string());
            }
        } else if p.is_dir() {
            let max_depth = if recursive { usize::MAX } else { 1 };
            for entry in WalkDir::new(p)
                .max_depth(max_depth)
                .into_iter()
                .filter_entry(|e| {
                    let name = e.file_name().to_string_lossy();
                    !name.starts_with(".ms_metadata_backup")
                        && name != "_ms_backup"
                        && name != "_Backup_Original_MSPhotoMedic"
                        && name != "_Backup_Original_MSMetadata"
                })
                .filter_map(Result::ok)
            {
                let ep = entry.path();
                if ep.is_file() && classify_media_type(ep).is_some() {
                    results.push(ep.to_string_lossy().to_string());
                }
            }
        }
    }
    results.sort();
    results.dedup();
    results
}

#[derive(Debug, Clone)]
pub struct TakeoutData {
    pub json_path: String,
    pub date_exif: Option<String>,
    pub gps: Option<GpsCoords>,
    pub description: Option<String>,
}

pub fn find_takeout_json(media_path: &Path) -> Option<TakeoutData> {
    let parent = media_path.parent()?;
    let file_name = media_path.file_name()?.to_str()?;

    let mut candidates: Vec<PathBuf> = vec![
        parent.join(format!("{}.json", file_name)),
        parent.join(format!("{}.supplemental-metadata.json", file_name)),
        parent.join(format!("{}.suppl.json", file_name)),
    ];

    // Google Takeout truncates filenames longer than 46 chars before appending .json
    if file_name.len() > 46 {
        candidates.push(parent.join(format!("{}.json", &file_name[..46])));
    }

    // Also check stem.json (e.g., IMG_1234.jpg -> IMG_1234.json)
    if let Some(stem) = media_path.file_stem().and_then(|s| s.to_str()) {
        candidates.push(parent.join(format!("{}.json", stem)));
    }

    for cand in candidates {
        if cand.exists() && cand.is_file() {
            if let Ok(text) = fs::read_to_string(&cand) {
                if let Ok(json) = serde_json::from_str::<Value>(&text) {
                    let date_exif = json
                        .pointer("/photoTakenTime/timestamp")
                        .and_then(|v| v.as_str().and_then(|s| s.parse::<i64>().ok()).or_else(|| v.as_i64()))
                        .and_then(|ts| DateTime::<Utc>::from_timestamp(ts, 0))
                        .map(|utc| utc.with_timezone(&Local).format("%Y:%m:%d %H:%M:%S").to_string());

                    let gps = extract_takeout_gps(&json);
                    let description = json
                        .get("description")
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty());

                    if date_exif.is_some() || gps.is_some() || description.is_some() {
                        return Some(TakeoutData {
                            json_path: cand.to_string_lossy().to_string(),
                            date_exif,
                            gps,
                            description,
                        });
                    }
                }
            }
        }
    }
    None
}

fn extract_takeout_gps(json: &Value) -> Option<GpsCoords> {
    for ptr in ["/geoDataExif", "/geoData"] {
        if let Some(obj) = json.pointer(ptr) {
            let lat = obj.get("latitude").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let lng = obj.get("longitude").and_then(|v| v.as_f64()).unwrap_or(0.0);
            if lat.abs() > 0.0001 || lng.abs() > 0.0001 {
                return Some(GpsCoords { lat, lng });
            }
        }
    }
    None
}

fn is_plausible_year(y: i32) -> bool {
    let max_year = Local::now().year() + 1;
    (1990..=max_year).contains(&y)
}

pub fn is_valid_exif_date(date_str: &str) -> bool {
    let trimmed = date_str.trim();
    if trimmed.is_empty() || trimmed.starts_with("0000") {
        return false;
    }
    if let Some(dt) = parse_exif_datetime(trimmed) {
        is_plausible_year(dt.year())
    } else {
        false
    }
}

pub fn parse_date_from_filename(file_name: &str, custom_regex: Option<&str>) -> Option<String> {
    if let Some(pat) = custom_regex {
        if !pat.trim().is_empty() {
            if let Ok(re) = Regex::new(pat) {
                if let Some(caps) = re.captures(file_name) {
                    if let (Some(y), Some(m), Some(d)) = (
                        caps.name("year").or_else(|| caps.get(1)),
                        caps.name("month").or_else(|| caps.get(2)),
                        caps.name("day").or_else(|| caps.get(3)),
                    ) {
                        if let (Ok(yi), Ok(mi), Ok(di)) = (
                            y.as_str().parse::<i32>(),
                            m.as_str().parse::<u32>(),
                            d.as_str().parse::<u32>(),
                        ) {
                            let hh = caps
                                .name("hour")
                                .or_else(|| caps.get(4))
                                .and_then(|c| c.as_str().parse::<u32>().ok())
                                .unwrap_or(12);
                            let mm = caps
                                .name("minute")
                                .or_else(|| caps.get(5))
                                .and_then(|c| c.as_str().parse::<u32>().ok())
                                .unwrap_or(0);
                            let ss = caps
                                .name("second")
                                .or_else(|| caps.get(6))
                                .and_then(|c| c.as_str().parse::<u32>().ok())
                                .unwrap_or(0);
                            if is_plausible_year(yi) {
                                if let Some(nd) = NaiveDate::from_ymd_opt(yi, mi, di)
                                    .and_then(|d| d.and_hms_opt(hh.min(23), mm.min(59), ss.min(59)))
                                {
                                    return Some(format_naive_exif(nd));
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Pattern 1: YYYYMMDD[_- ]HHMMSS(mmm)? (IMG_20150817_143022, PXL_20220118_110138209, VID_20250112_200410-CINEMATIC)
    let re_compact = Regex::new(
        r"(?:^|[^0-9])(199\d|20[0-2]\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[_ -]?([01]\d|2[0-3])([0-5]\d)([0-5]\d)(?:\d{3})?(?:[^0-9]|$)",
    )
    .unwrap();
    if let Some(c) = re_compact.captures(file_name) {
        if let Some(res) = build_exif_from_caps(&c, true) {
            return Some(res);
        }
    }

    // Pattern 2: YYYY-MM-DD[_ T-]HHMMSS(mmm)? (2025-11-22-145234209.mp4)
    let re_date_sep_compact_time = Regex::new(
        r"(?:^|[^0-9])(199\d|20[0-2]\d)[-_./](0[1-9]|1[0-2])[-_./](0[1-9]|[12]\d|3[01])[_ T-]([01]\d|2[0-3])([0-5]\d)([0-5]\d)(?:\d{3})?(?:[^0-9]|$)",
    )
    .unwrap();
    if let Some(c) = re_date_sep_compact_time.captures(file_name) {
        if let Some(res) = build_exif_from_caps(&c, true) {
            return Some(res);
        }
    }

    // Pattern 3: YYYY-MM-DD[_ T-]HH[-.:]MM[-.:]SS (Screenshot_2020-03-15-10-20-30, 2014-08-17 14.30.22)
    let re_sep_full = Regex::new(
        r"(?:^|[^0-9])(199\d|20[0-2]\d)[-_./](0[1-9]|1[0-2])[-_./](0[1-9]|[12]\d|3[01])[_ T-]([01]\d|2[0-3])[-_.:]([0-5]\d)[-_.:]([0-5]\d)(?:[^0-9]|$)",
    )
    .unwrap();
    if let Some(c) = re_sep_full.captures(file_name) {
        if let Some(res) = build_exif_from_caps(&c, true) {
            return Some(res);
        }
    }

    // Pattern 3: WhatsApp IMG-20160512-WA0001 / VID-20190704-WA0012 or YYYYMMDD date-only
    let re_date_compact = Regex::new(
        r"(?:^|[^0-9])(199\d|20[0-2]\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:[^0-9]|$)",
    )
    .unwrap();
    if let Some(c) = re_date_compact.captures(file_name) {
        if let Some(res) = build_exif_from_caps(&c, false) {
            return Some(res);
        }
    }

    // Pattern 4: YYYY-MM-DD or YYYY_MM_DD
    let re_date_sep = Regex::new(
        r"(?:^|[^0-9])(199\d|20[0-2]\d)[-_./](0[1-9]|1[0-2])[-_./](0[1-9]|[12]\d|3[01])(?:[^0-9]|$)",
    )
    .unwrap();
    if let Some(c) = re_date_sep.captures(file_name) {
        if let Some(res) = build_exif_from_caps(&c, false) {
            return Some(res);
        }
    }

    // Pattern 5: Unix millisecond timestamp (13 digits, e.g. 1439821822000 from Messenger/FB/LINE)
    let re_ms_epoch = Regex::new(r"(?:^|[^0-9])(1[0-7]\d{11})(?:[^0-9]|$)").unwrap();
    if let Some(c) = re_ms_epoch.captures(file_name) {
        if let Ok(ms) = c[1].parse::<i64>() {
            if let Some(utc) = DateTime::<Utc>::from_timestamp_millis(ms) {
                let local = utc.with_timezone(&Local);
                if is_plausible_year(local.year()) {
                    return Some(local.format("%Y:%m:%d %H:%M:%S").to_string());
                }
            }
        }
    }

    None
}

pub fn parse_date_from_folder(folder_name: &str) -> Option<String> {
    // Try full date first (e.g. "2014-08-17 Liburan Bali")
    if let Some(d) = parse_date_from_filename(folder_name, None) {
        return Some(d);
    }
    // Try YYYY-MM or YYYY_MM (e.g. "2013-06 Wisuda")
    let re_ym = Regex::new(r"(?:^|[^0-9])(199\d|20[0-2]\d)[-_ .](0[1-9]|1[0-2])(?:[^0-9]|$)").unwrap();
    if let Some(c) = re_ym.captures(folder_name) {
        let y: i32 = c[1].parse().ok()?;
        let m: u32 = c[2].parse().ok()?;
        if is_plausible_year(y) {
            let nd = NaiveDate::from_ymd_opt(y, m, 1)?.and_hms_opt(12, 0, 0)?;
            return Some(format_naive_exif(nd));
        }
    }
    // Try bare year (e.g. "Album 2011")
    let re_y = Regex::new(r"(?:^|[^0-9])(199\d|20[0-2]\d)(?:[^0-9]|$)").unwrap();
    if let Some(c) = re_y.captures(folder_name) {
        let y: i32 = c[1].parse().ok()?;
        if is_plausible_year(y) {
            let nd = NaiveDate::from_ymd_opt(y, 1, 1)?.and_hms_opt(12, 0, 0)?;
            return Some(format_naive_exif(nd));
        }
    }
    None
}

fn build_exif_from_caps(c: &regex::Captures, has_time: bool) -> Option<String> {
    let y: i32 = c[1].parse().ok()?;
    let m: u32 = c[2].parse().ok()?;
    let d: u32 = c[3].parse().ok()?;
    if !is_plausible_year(y) {
        return None;
    }
    let (hh, mm, ss) = if has_time {
        (
            c[4].parse::<u32>().ok()?,
            c[5].parse::<u32>().ok()?,
            c[6].parse::<u32>().ok()?,
        )
    } else {
        (12, 0, 0)
    };
    let nd = NaiveDate::from_ymd_opt(y, m, d)?.and_hms_opt(hh, mm, ss)?;
    Some(format_naive_exif(nd))
}

fn get_tag_str(map: &BTreeMap<String, String>, keys: &[&str]) -> Option<String> {
    for k in keys {
        if let Some(v) = map.get(*k) {
            let t = v.trim();
            if !t.is_empty() {
                return Some(t.to_string());
            }
        }
    }
    None
}

fn parse_gps_from_tags(map: &BTreeMap<String, String>) -> Option<GpsCoords> {
    let lat = get_tag_str(
        map,
        &[
            "Composite:GPSLatitude",
            "GPS:GPSLatitude",
            "EXIF:GPSLatitude",
            "XMP:GPSLatitude",
        ],
    )
    .and_then(|s| s.parse::<f64>().ok());

    let lng = get_tag_str(
        map,
        &[
            "Composite:GPSLongitude",
            "GPS:GPSLongitude",
            "EXIF:GPSLongitude",
            "XMP:GPSLongitude",
        ],
    )
    .and_then(|s| s.parse::<f64>().ok());

    if let (Some(la), Some(lo)) = (lat, lng) {
        if la.abs() > 0.0001 || lo.abs() > 0.0001 {
            return Some(GpsCoords { lat: la, lng: lo });
        }
    }

    // Video Keys:GPSCoordinates ("lat lng alt")
    if let Some(pos) = get_tag_str(
        map,
        &[
            "Composite:GPSPosition",
            "Keys:GPSCoordinates",
            "UserData:GPSCoordinates",
        ],
    ) {
        let parts: Vec<f64> = pos
            .replace(',', " ")
            .split_whitespace()
            .filter_map(|p| p.parse::<f64>().ok())
            .collect();
        if parts.len() >= 2 && (parts[0].abs() > 0.0001 || parts[1].abs() > 0.0001) {
            return Some(GpsCoords {
                lat: parts[0],
                lng: parts[1],
            });
        }
    }
    None
}

pub fn analyze_media_entry(raw_entry: &Value) -> Option<MediaFile> {
    let obj = raw_entry.as_object()?;
    let path_str = obj.get("SourceFile")?.as_str()?.to_string();
    let path = Path::new(&path_str);

    let media_type = classify_media_type(path)?.to_string();
    let file_name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let folder_name = path
        .parent()
        .and_then(|p| p.file_name())
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let extension = path
        .extension()
        .map(|s| s.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let size_bytes = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let (os_created, os_modified) = read_os_dates(path);

    let mut raw_tags = BTreeMap::new();
    for (k, v) in obj {
        if k == "SourceFile" {
            continue;
        }
        let val_str = match v {
            Value::String(s) => s.clone(),
            Value::Number(n) => n.to_string(),
            Value::Bool(b) => b.to_string(),
            other => other.to_string(),
        };
        raw_tags.insert(k.clone(), val_str);
    }

    let actual_extension = get_tag_str(&raw_tags, &["File:FileTypeExtension"])
        .map(|s| s.to_lowercase());

    let date_original = get_tag_str(
        &raw_tags,
        &[
            "ExifIFD:DateTimeOriginal",
            "EXIF:DateTimeOriginal",
            "XMP-exif:DateTimeOriginal",
            "XMP-photoshop:DateCreated",
            "XMP:DateTimeOriginal",
            "Keys:CreationDate",
            "QuickTime:CreateDate",
            "QuickTime:MediaCreateDate",
        ],
    );
    let date_create = get_tag_str(
        &raw_tags,
        &[
            "ExifIFD:CreateDate",
            "EXIF:CreateDate",
            "QuickTime:CreateDate",
            "XMP-xmp:CreateDate",
            "XMP:CreateDate",
            "PNG:CreationTime",
        ],
    );

    let camera_make = get_tag_str(&raw_tags, &["IFD0:Make", "EXIF:Make", "Keys:Make", "QuickTime:Make"]);
    let camera_model = get_tag_str(
        &raw_tags,
        &["IFD0:Model", "EXIF:Model", "Keys:Model", "QuickTime:Model"],
    );
    let orientation = get_tag_str(&raw_tags, &["IFD0:Orientation", "EXIF:Orientation"])
        .and_then(|s| s.parse::<u8>().ok());
    let description = get_tag_str(
        &raw_tags,
        &[
            "IFD0:ImageDescription",
            "XMP-dc:Description",
            "IPTC:Caption-Abstract",
            "Keys:Description",
        ],
    );
    let copyright = get_tag_str(
        &raw_tags,
        &["IFD0:Copyright", "XMP-dc:Rights", "IPTC:CopyrightNotice"],
    );
    let gps = parse_gps_from_tags(&raw_tags);
    let exif_warning = get_tag_str(&raw_tags, &["ExifTool:Warning", "ExifTool:Error"]);

    let takeout = find_takeout_json(path);
    let mut issues: Vec<DiagnosticIssue> = Vec::new();

    // 0. Check binary format vs filename extension mismatch (e.g. .heic that is actually JPEG)
    if let Some(ref real_ext) = actual_extension {
        if is_extension_mismatch(&extension, real_ext) {
            let file_type = get_tag_str(&raw_tags, &["File:FileType"])
                .unwrap_or_else(|| real_ext.to_uppercase());
            issues.push(DiagnosticIssue {
                code: DiagnosticCode::ExtensionMismatch,
                severity: "error".into(),
                detail: format!(
                    "File extension is .{} but actual binary format is {} (.{})",
                    extension, file_type, real_ext
                ),
            });
        }
    }

    // 1. Check structural EXIF/container corruption
    // Note: `[minor] Unrecognized MakerNotes` (common on Nokia/HMD, Oppo, Vivo, Xiaomi) is NOT corruption;
    // it simply means the phone's proprietary MakerNotes blob is undocumented in ExifTool.
    if let Some(ref warn) = exif_warning {
        let lower = warn.to_lowercase();
        let is_harmless_unrecognized_mn = lower.contains("unrecognized makernote")
            && !lower.contains("corrupt")
            && !lower.contains("invalid")
            && !lower.contains("bad")
            && !lower.contains("truncated")
            && !lower.contains("malformed")
            && !lower.contains("error");

        let is_video_warn = media_type == "video"
            && (lower.contains("atom")
                || lower.contains("moov")
                || lower.contains("format")
                || lower.contains("corrupt"));
        if is_harmless_unrecognized_mn {
            // Harmless proprietary OEM MakerNotes - do not flag as corrupted
        } else if is_video_warn {
            issues.push(DiagnosticIssue {
                code: DiagnosticCode::VideoContainerIssue,
                severity: "error".into(),
                detail: warn.clone(),
            });
        } else if lower.contains("corrupt")
            || lower.contains("invalid")
            || lower.contains("bad")
            || lower.contains("truncated")
            || lower.contains("malformed")
            || lower.contains("pointer")
            || lower.contains("adjusted")
            || lower.contains("ifd")
            || lower.contains("error reading")
            || lower.contains("jpeg")
            || lower.contains("trailer")
        {
            issues.push(DiagnosticIssue {
                code: DiagnosticCode::CorruptExifHeader,
                severity: "error".into(),
                detail: warn.clone(),
            });
        }
    }

    // 2. Check primary date presence & validity
    let primary_date = date_original.as_deref().or(date_create.as_deref());
    let has_valid_primary = primary_date.map(is_valid_exif_date).unwrap_or(false);

    match primary_date {
        None => {
            issues.push(DiagnosticIssue {
                code: DiagnosticCode::MissingDate,
                severity: "warning".into(),
                detail: "No internal EXIF/QuickTime capture date found".into(),
            });
        }
        Some(d) if !is_valid_exif_date(d) => {
            issues.push(DiagnosticIssue {
                code: DiagnosticCode::InvalidDate,
                severity: "error".into(),
                detail: format!("Implausible date value: {}", d),
            });
        }
        Some(d) => {
            // Check OS timestamp mismatch (> 24h) or video UTC offset mismatch (1..14h)
            if let (Some(exif_dt), Some(os_mod_str)) =
                (parse_exif_datetime(d), os_modified.as_deref())
            {
                if let Some(os_dt) = parse_exif_datetime(os_mod_str) {
                    let diff_secs = (os_dt - exif_dt).num_seconds().abs();
                    if media_type == "video"
                        && diff_secs >= 3540
                        && diff_secs <= 14 * 3600 + 60
                        && (diff_secs % 3600 <= 60 || 3600 - (diff_secs % 3600) <= 60)
                    {
                        let hours = (os_dt - exif_dt).num_hours();
                        issues.push(DiagnosticIssue {
                            code: DiagnosticCode::UtcTimezoneMismatch,
                            severity: "warning".into(),
                            detail: format!(
                                "QuickTime date differs from local file time by {}h (likely UTC offset)",
                                hours
                            ),
                        });
                    } else if diff_secs > 86_400 {
                        issues.push(DiagnosticIssue {
                            code: DiagnosticCode::OsTimestampMismatch,
                            severity: "warning".into(),
                            detail: format!("EXIF ({}) vs OS Modified ({})", d, os_mod_str),
                        });
                    }
                }
            }
        }
    }

    // 3. Check Orientation tag validity
    if let Some(o) = orientation {
        if !(1..=8).contains(&o) {
            issues.push(DiagnosticIssue {
                code: DiagnosticCode::BrokenOrientation,
                severity: "warning".into(),
                detail: format!("Invalid EXIF orientation value: {}", o),
            });
        }
    }

    // 4. Check Takeout JSON availability
    if let Some(ref tk) = takeout {
        issues.push(DiagnosticIssue {
            code: DiagnosticCode::TakeoutJsonAvailable,
            severity: "info".into(),
            detail: Path::new(&tk.json_path)
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| tk.json_path.clone()),
        });
    }

    // 5. Compute Smart Suggested Date & Source (Fallback Waterfall)
    // If file ALREADY has a valid internal EXIF/QuickTime date, keep that authoritative date
    // (only suggest syncing OS timestamps when mismatched, NEVER overwrite with a lower-precision filename guess!)
    let has_os_mismatch = issues.iter().any(|i| {
        i.code == DiagnosticCode::OsTimestampMismatch
            || i.code == DiagnosticCode::UtcTimezoneMismatch
    });
    let (suggested_date, suggested_source) = if has_valid_primary {
        if has_os_mismatch {
            (
                primary_date.map(|s| s.to_string()),
                RecoverySource::OldestValidTag,
            )
        } else {
            (None, RecoverySource::None)
        }
    } else {
        compute_suggested_date(
            takeout.as_ref(),
            &file_name,
            &folder_name,
            &raw_tags,
            os_modified.as_deref(),
            os_created.as_deref(),
            false,
            None,
        )
    };

    let suggested_gps = if gps.is_none() {
        takeout.as_ref().and_then(|t| t.gps.clone())
    } else {
        None
    };

    // Determine aggregate health
    let health = if issues.iter().any(|i| i.severity == "error") {
        HealthStatus::Corrupted
    } else if issues.iter().any(|i| i.severity == "warning") {
        HealthStatus::Warning
    } else {
        HealthStatus::Healthy
    };

    Some(MediaFile {
        id: path_str.clone(),
        path: path_str,
        file_name,
        folder_name,
        extension,
        actual_extension,
        media_type,
        size_bytes,
        health,
        issues,
        date_original,
        date_create,
        os_created,
        os_modified,
        suggested_date,
        suggested_source,
        takeout_json_path: takeout.map(|t| t.json_path),
        camera_make,
        camera_model,
        orientation,
        description,
        copyright,
        gps,
        suggested_gps,
        exif_warning,
        raw_tags,
    })
}

#[allow(clippy::too_many_arguments)]
pub fn compute_suggested_date(
    takeout: Option<&TakeoutData>,
    file_name: &str,
    folder_name: &str,
    raw_tags: &BTreeMap<String, String>,
    os_modified: Option<&str>,
    os_created: Option<&str>,
    has_valid_primary: bool,
    custom_regex: Option<&str>,
) -> (Option<String>, RecoverySource) {
    // Takeout JSON is highest fidelity when available
    if let Some(tk) = takeout {
        if let Some(ref d) = tk.date_exif {
            if is_valid_exif_date(d) {
                return (Some(d.clone()), RecoverySource::TakeoutJson);
            }
        }
    }

    // Filename timestamp
    if let Some(d) = parse_date_from_filename(file_name, custom_regex) {
        return (Some(d), RecoverySource::Filename);
    }

    if !has_valid_primary {
        // Folder name date
        if let Some(d) = parse_date_from_folder(folder_name) {
            return (Some(d), RecoverySource::FolderName);
        }

        // Oldest valid internal tag or OS timestamp
        let mut candidates: Vec<(NaiveDateTime, RecoverySource)> = Vec::new();
        for key in [
            "EXIF:ModifyDate",
            "IFD0:ModifyDate",
            "XMP:ModifyDate",
            "QuickTime:ModifyDate",
            "PNG:CreationTime",
        ] {
            if let Some(v) = raw_tags.get(key) {
                if is_valid_exif_date(v) {
                    if let Some(dt) = parse_exif_datetime(v) {
                        candidates.push((dt, RecoverySource::OldestValidTag));
                    }
                }
            }
        }
        for os_opt in [os_modified, os_created] {
            if let Some(v) = os_opt {
                if is_valid_exif_date(v) {
                    if let Some(dt) = parse_exif_datetime(v) {
                        candidates.push((dt, RecoverySource::OsFileDate));
                    }
                }
            }
        }
        candidates.sort_by_key(|(dt, _)| *dt);
        if let Some((oldest, src)) = candidates.first() {
            return (Some(format_naive_exif(*oldest)), src.clone());
        }
    }

    (None, RecoverySource::None)
}

pub fn shift_exif_date(date_str: &str, shift_seconds: i64) -> Option<String> {
    let dt = parse_exif_datetime(date_str)?;
    let shifted = dt + Duration::seconds(shift_seconds);
    Some(format_naive_exif(shifted))
}

pub fn build_smart_repair_plan(
    files: &[MediaFile],
    rules: &SmartRuleConfig,
) -> Vec<RepairOperation> {
    let mut ops = Vec::new();

    for f in files {
        let mut new_date: Option<String> = None;
        let mut date_source: Option<String> = None;
        let mut new_gps: Option<GpsCoords> = None;
        let mut new_desc: Option<String> = None;

        let current_primary = f
            .date_original
            .as_deref()
            .or(f.date_create.as_deref())
            .filter(|d| is_valid_exif_date(d));

        // 1. Evaluate date recovery rules if date is missing/invalid OR Takeout JSON present
        let takeout = find_takeout_json(Path::new(&f.path));
        if rules.use_takeout_json {
            if let Some(ref tk) = takeout {
                if current_primary.is_none() {
                    if let Some(ref d) = tk.date_exif {
                        new_date = Some(d.clone());
                        date_source = Some("takeout_json".into());
                    }
                }
                if f.gps.is_none() && tk.gps.is_some() {
                    new_gps = tk.gps.clone();
                }
                if f.description.is_none() && tk.description.is_some() {
                    new_desc = tk.description.clone();
                }
            }
        }

        if new_date.is_none() && current_primary.is_none() {
            if rules.use_filename {
                if let Some(d) =
                    parse_date_from_filename(&f.file_name, rules.custom_regex.as_deref())
                {
                    new_date = Some(d);
                    date_source = Some("filename".into());
                }
            }
            if new_date.is_none() && rules.use_folder_name {
                if let Some(d) = parse_date_from_folder(&f.folder_name) {
                    new_date = Some(d);
                    date_source = Some("folder_name".into());
                }
            }
            if new_date.is_none() && rules.use_oldest_valid {
                let mut candidates: Vec<NaiveDateTime> = Vec::new();
                for os_opt in [f.os_modified.as_deref(), f.os_created.as_deref()] {
                    if let Some(v) = os_opt {
                        if is_valid_exif_date(v) {
                            if let Some(dt) = parse_exif_datetime(v) {
                                candidates.push(dt);
                            }
                        }
                    }
                }
                candidates.sort();
                if let Some(oldest) = candidates.first() {
                    new_date = Some(format_naive_exif(*oldest));
                    date_source = Some("os_file_date".into());
                }
            }
        }

        let has_ext_mismatch = f
            .issues
            .iter()
            .any(|i| i.code == DiagnosticCode::ExtensionMismatch);
        let target_extension = if rules.fix_extension_mismatch && has_ext_mismatch {
            f.actual_extension.clone()
        } else {
            None
        };

        let effective_ext = target_extension
            .as_deref()
            .unwrap_or(f.extension.as_str())
            .to_lowercase();
        let is_true_heic = matches!(effective_ext.as_str(), "heic" | "heif");

        let rebuild_exif = rules.rebuild_corrupt_exif
            && f.media_type == "image"
            && !is_true_heic
            && f.issues
                .iter()
                .any(|i| i.code == DiagnosticCode::CorruptExifHeader);

        let strip_corrupt_icc = rebuild_exif
            && f.exif_warning
                .as_deref()
                .map(|w| w.to_lowercase().contains("icc_profile"))
                .unwrap_or(false);

        let strip_broken_motion_photo = rebuild_exif
            && f.exif_warning
                .as_deref()
                .map(|w| {
                    let lw = w.to_lowercase();
                    lw.contains("motionphoto") || lw.contains("trailer")
                })
                .unwrap_or(false);

        let remux_video = rules.remux_problem_videos
            && f.media_type == "video"
            && f.issues
                .iter()
                .any(|i| i.code == DiagnosticCode::VideoContainerIssue);

        let fix_orientation = if f
            .issues
            .iter()
            .any(|i| i.code == DiagnosticCode::BrokenOrientation)
        {
            Some(1u8)
        } else {
            None
        };

        let effective_date = new_date.as_deref().or(current_primary);
        let needs_os_sync = rules.sync_os_dates
            && effective_date.is_some()
            && (new_date.is_some()
                || f.issues
                    .iter()
                    .any(|i| i.code == DiagnosticCode::OsTimestampMismatch));

        let mut diffs = Vec::new();
        if let Some(ref ext) = target_extension {
            diffs.push(TagDiff {
                tag: "File Extension".into(),
                before: format!(".{}", f.extension),
                after: format!(".{} (match actual format)", ext),
            });
        }
        if rebuild_exif {
            let after_msg = if strip_corrupt_icc && strip_broken_motion_photo {
                "Rebuild clean EXIF, strip corrupt ICC & broken MotionPhoto tags"
            } else if strip_broken_motion_photo {
                "Rebuild clean EXIF & remove orphaned MotionPhoto trailer tags"
            } else if strip_corrupt_icc {
                "Rebuild clean EXIF & remove corrupt ICC_Profile"
            } else {
                "Rebuild clean EXIF (lossless)"
            };
            diffs.push(TagDiff {
                tag: "EXIF Structure".into(),
                before: f
                    .exif_warning
                    .clone()
                    .unwrap_or_else(|| "Corrupted".into()),
                after: after_msg.into(),
            });
        }
        if remux_video {
            diffs.push(TagDiff {
                tag: "Video Container".into(),
                before: f
                    .exif_warning
                    .clone()
                    .unwrap_or_else(|| "Container warning".into()),
                after: "FFmpeg lossless remux (-c copy)".into(),
            });
        }
        if let Some(ref nd) = new_date {
            diffs.push(TagDiff {
                tag: if f.media_type == "video" {
                    "QuickTime:CreateDate".into()
                } else {
                    "EXIF:DateTimeOriginal".into()
                },
                before: f
                    .date_original
                    .clone()
                    .or_else(|| f.date_create.clone())
                    .unwrap_or_else(|| "(empty)".into()),
                after: nd.clone(),
            });
        }
        if let Some(ref g) = new_gps {
            diffs.push(TagDiff {
                tag: "GPS Coordinates".into(),
                before: "(empty)".into(),
                after: format!("{:.5}, {:.5}", g.lat, g.lng),
            });
        }
        if let Some(ref d) = new_desc {
            diffs.push(TagDiff {
                tag: "Description".into(),
                before: "(empty)".into(),
                after: d.clone(),
            });
        }
        if let Some(o) = fix_orientation {
            diffs.push(TagDiff {
                tag: "EXIF:Orientation".into(),
                before: f
                    .orientation
                    .map(|v| v.to_string())
                    .unwrap_or_else(|| "(invalid)".into()),
                after: o.to_string(),
            });
        }
        if needs_os_sync {
            if let Some(ed) = effective_date {
                diffs.push(TagDiff {
                    tag: "OS Created / Modified".into(),
                    before: f
                        .os_modified
                        .clone()
                        .unwrap_or_else(|| "(unknown)".into()),
                    after: ed.to_string(),
                });
            }
        }

        if !diffs.is_empty() {
            ops.push(RepairOperation {
                file_path: f.path.clone(),
                file_name: f.file_name.clone(),
                media_type: f.media_type.clone(),
                new_date,
                date_source,
                rebuild_exif,
                strip_corrupt_icc,
                strip_broken_motion_photo,
                target_extension,
                remux_video,
                sync_os_dates: needs_os_sync,
                shift_seconds: 0,
                orientation: fix_orientation,
                gps: new_gps,
                camera_make: None,
                camera_model: None,
                description: new_desc,
                copyright: None,
                tags_preview: diffs,
            });
        }
    }

    ops
}

pub fn is_extension_mismatch(file_ext: &str, actual_ext: &str) -> bool {
    let norm = |e: &str| match e.to_lowercase().as_str() {
        "jpeg" | "jpe" => "jpg".to_string(),
        "tiff" => "tif".to_string(),
        "heif" => "heic".to_string(),
        "qt" => "mov".to_string(),
        other => other.to_string(),
    };
    let a = norm(file_ext);
    let b = norm(actual_ext);
    !a.is_empty() && !b.is_empty() && a != b
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_whatsapp_and_standard_filenames() {
        assert_eq!(
            parse_date_from_filename("IMG_20150817_143022.jpg", None),
            Some("2015:08:17 14:30:22".to_string())
        );
        assert_eq!(
            parse_date_from_filename("PXL_20220118_110138209.jpg", None),
            Some("2022:01:18 11:01:38".to_string())
        );
        assert_eq!(
            parse_date_from_filename("2025-11-22-145234209.mp4", None),
            Some("2025:11:22 14:52:34".to_string())
        );
        assert_eq!(
            parse_date_from_filename("VID_20230515_174514-ANIMATION.gif", None),
            Some("2023:05:15 17:45:14".to_string())
        );
        assert_eq!(
            parse_date_from_filename("lv_0_20221217132420.mp4", None),
            Some("2022:12:17 13:24:20".to_string())
        );
        assert_eq!(
            parse_date_from_filename("0825-01_1756119713767.mp4", None),
            Some(
                chrono::DateTime::<chrono::Utc>::from_timestamp_millis(1756119713767)
                    .unwrap()
                    .with_timezone(&chrono::Local)
                    .format("%Y:%m:%d %H:%M:%S")
                    .to_string()
            )
        );
        assert_eq!(
            parse_date_from_filename("IMG-20160512-WA0001.jpg", None),
            Some("2016:05:12 12:00:00".to_string())
        );
        assert_eq!(
            parse_date_from_filename("Screenshot_2020-03-15-10-20-30.png", None),
            Some("2020:03:15 10:20:30".to_string())
        );
        assert!(parse_date_from_filename("FB_IMG_1439821822000.jpg", None).is_some());
    }

    #[test]
    fn parses_folder_dates_and_validates_plausible_years() {
        assert_eq!(
            parse_date_from_folder("2013-06 Liburan Bali"),
            Some("2013:06:01 12:00:00".to_string())
        );
        assert_eq!(
            parse_date_from_folder("Album 2011"),
            Some("2011:01:01 12:00:00".to_string())
        );
        assert!(!is_valid_exif_date("1970:01:01 00:00:00"));
        assert!(!is_valid_exif_date("0000:00:00 00:00:00"));
        assert!(is_valid_exif_date("2014:08:17 09:15:00"));
    }

    #[test]
    fn shifts_exif_date_by_timezone_offset() {
        assert_eq!(
            shift_exif_date("2019:07:20 03:00:00", 7 * 3600),
            Some("2019:07:20 10:00:00".to_string())
        );
        assert_eq!(
            shift_exif_date("2019:07:20 03:00:00", -7 * 3600),
            Some("2019:07:19 20:00:00".to_string())
        );
    }

    #[test]
    fn ignores_harmless_unrecognized_makernotes_warning() {
        let harmless = serde_json::json!({
            "SourceFile": "C:/nonexistent/IMG_20200203_095435.jpg",
            "ExifIFD:DateTimeOriginal": "2020:02:03 09:54:35",
            "IFD0:Orientation": 1,
            "File:FileTypeExtension": "jpg",
            "ExifTool:Warning": "[minor] Unrecognized MakerNotes"
        });
        let media = analyze_media_entry(&harmless).expect("analyze harmless");
        assert!(
            !media.issues.iter().any(|i| i.code == DiagnosticCode::CorruptExifHeader),
            "Unrecognized MakerNotes must not be flagged as CorruptExifHeader"
        );

        let broken = serde_json::json!({
            "SourceFile": "C:/nonexistent/IMG_20200203_095435.jpg",
            "ExifIFD:DateTimeOriginal": "2020:02:03 09:54:35",
            "IFD0:Orientation": 1,
            "File:FileTypeExtension": "jpg",
            "ExifTool:Warning": "[minor] Bad MakerNotes directory"
        });
        let media_broken = analyze_media_entry(&broken).expect("analyze broken");
        assert!(
            media_broken.issues.iter().any(|i| i.code == DiagnosticCode::CorruptExifHeader),
            "Bad MakerNotes directory must still be flagged as CorruptExifHeader"
        );
    }
}

