use std::fs;
use std::path::Path;
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn apply_no_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

pub fn check_ffmpeg() -> (bool, Option<String>) {
    let mut cmd = Command::new("ffmpeg");
    cmd.arg("-version");
    apply_no_window(&mut cmd);
    match cmd.output() {
        Ok(out) if out.status.success() => {
            let first_line = String::from_utf8_lossy(&out.stdout)
                .lines()
                .next()
                .unwrap_or("ffmpeg")
                .trim()
                .to_string();
            (true, Some(first_line))
        }
        _ => (false, None),
    }
}

pub fn check_ffprobe() -> bool {
    let mut cmd = Command::new("ffprobe");
    cmd.arg("-version");
    apply_no_window(&mut cmd);
    matches!(cmd.output(), Ok(out) if out.status.success())
}

/// Lossless remux of a video container using `-c copy`.
/// Repairs broken moov atoms or container metadata headers without re-encoding video/audio streams.
pub fn lossless_remux_video(path: &str, creation_time_exif: Option<&str>) -> Result<(), String> {
    let src = Path::new(path);
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("mp4")
        .to_lowercase();

    let parent = src
        .parent()
        .ok_or_else(|| "Video has no parent directory".to_string())?;
    let stem = src
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("video");

    let temp_name = format!(".{}.ms_remux_tmp.{}", stem, ext);
    let temp_path = parent.join(temp_name);

    let mut cmd = Command::new("ffmpeg");
    apply_no_window(&mut cmd);
    cmd.args([
        "-y",
        "-v",
        "error",
        "-i",
        path,
        "-map",
        "0",
        "-c",
        "copy",
        "-map_metadata",
        "0",
    ]);

    if matches!(ext.as_str(), "mp4" | "mov" | "m4v" | "3gp") {
        cmd.args(["-movflags", "+faststart+use_metadata_tags"]);
    }

    if let Some(exif_dt) = creation_time_exif {
        // Convert YYYY:MM:DD HH:MM:SS -> YYYY-MM-DDTHH:MM:SSZ (ISO 8601)
        if exif_dt.len() >= 19 {
            let iso = format!(
                "{}-{}-{}T{}Z",
                &exif_dt[0..4],
                &exif_dt[5..7],
                &exif_dt[8..10],
                &exif_dt[11..19]
            );
            cmd.args(["-metadata", &format!("creation_time={}", iso)]);
        }
    }

    cmd.arg(temp_path.to_string_lossy().to_string());

    let out = cmd
        .output()
        .map_err(|e| format!("Failed to invoke FFmpeg: {}", e))?;

    if !out.status.success() {
        let _ = fs::remove_file(&temp_path);
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(format!("FFmpeg lossless remux failed: {}", stderr));
    }

    let meta = fs::metadata(&temp_path)
        .map_err(|e| format!("Remuxed file missing after FFmpeg: {}", e))?;
    if meta.len() == 0 {
        let _ = fs::remove_file(&temp_path);
        return Err("FFmpeg produced an empty file; original preserved".to_string());
    }

    // Replace original atomically where possible
    fs::rename(&temp_path, src).or_else(|_| {
        fs::copy(&temp_path, src)?;
        fs::remove_file(&temp_path)
    }).map_err(|e| format!("Failed replacing video after remux: {}", e))?;

    Ok(())
}

/// Generate a lightweight JPEG thumbnail for videos, HEIC, or RAW images cached in `cache_dir`.
pub fn generate_thumbnail(
    src_path: &str,
    cache_dir: &Path,
    exiftool_exe: Option<&str>,
) -> Result<String, String> {
    let src = Path::new(src_path);
    if !src.exists() {
        return Err("Source file does not exist".to_string());
    }

    fs::create_dir_all(cache_dir)
        .map_err(|e| format!("Failed creating thumbnail cache dir: {}", e))?;

    // Build deterministic cache key from path + size + mtime
    let meta = fs::metadata(src).map_err(|e| e.to_string())?;
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut hash: u64 = 14695981039346656037;
    for b in format!("{}|{}|{}", src_path, meta.len(), mtime).as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(1099511628211);
    }

    let out_path = cache_dir.join(format!("{:016x}.jpg", hash));
    if out_path.exists() && fs::metadata(&out_path).map(|m| m.len() > 0).unwrap_or(false) {
        return Ok(out_path.to_string_lossy().to_string());
    }

    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    // For HEIC/RAW images, try extracting embedded JPEG preview via ExifTool first (very fast)
    if matches!(
        ext.as_str(),
        "heic" | "heif" | "dng" | "cr2" | "cr3" | "nef" | "arw" | "orf" | "raf" | "tif" | "tiff"
    ) {
        if let Some(exe) = exiftool_exe {
            for tag in ["-PreviewImage", "-JpgFromRaw", "-ThumbnailImage"] {
                let mut cmd = Command::new(exe);
                apply_no_window(&mut cmd);
                cmd.args(["-b", tag, src_path]);
                if let Ok(out) = cmd.output() {
                    if out.status.success() && out.stdout.len() > 1024 {
                        // Verify JPEG SOI marker (0xFF 0xD8)
                        if out.stdout.starts_with(&[0xFF, 0xD8]) {
                            if fs::write(&out_path, &out.stdout).is_ok() {
                                return Ok(out_path.to_string_lossy().to_string());
                            }
                        }
                    }
                }
            }
        }
    }

    // Use FFmpeg for videos or remaining image formats (e.g., HEIC without embedded preview)
    let out_str = out_path.to_string_lossy().to_string();
    let is_video = matches!(ext.as_str(), "mp4" | "mov" | "m4v" | "3gp" | "avi" | "mkv");

    let run_ffmpeg_thumb = |seek: Option<&str>| -> bool {
        let mut cmd = Command::new("ffmpeg");
        apply_no_window(&mut cmd);
        cmd.args(["-y", "-v", "error"]);
        if let Some(s) = seek {
            cmd.args(["-ss", s]);
        }
        cmd.args([
            "-i",
            src_path,
            "-frames:v",
            "1",
            "-vf",
            "scale=240:-2",
            "-q:v",
            "5",
            &out_str,
        ]);
        match cmd.output() {
            Ok(o) if o.status.success() => {
                fs::metadata(&out_path).map(|m| m.len() > 0).unwrap_or(false)
            }
            _ => false,
        }
    };

    if is_video {
        if run_ffmpeg_thumb(Some("00:00:00.5")) || run_ffmpeg_thumb(None) {
            return Ok(out_str);
        }
    } else if run_ffmpeg_thumb(None) {
        return Ok(out_str);
    }

    let _ = fs::remove_file(&out_path);
    Err("Could not generate thumbnail for file".to_string())
}
