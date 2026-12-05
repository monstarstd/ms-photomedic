use crate::models::RepairOperation;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Arc, Mutex};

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

pub fn find_exiftool_executable() -> Option<String> {
    // 1. Try PATH directly
    let mut cmd = Command::new("exiftool");
    cmd.arg("-ver");
    apply_no_window(&mut cmd);
    if let Ok(out) = cmd.output() {
        if out.status.success() {
            return Some("exiftool".to_string());
        }
    }

    // 2. Check common Windows locations
    #[cfg(windows)]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let candidates = [
                PathBuf::from(&local_app_data).join("Programs\\ExifTool\\ExifTool.exe"),
                PathBuf::from(&local_app_data).join("Programs\\ExifTool\\exiftool.exe"),
            ];
            for c in candidates {
                if c.exists() {
                    return Some(c.to_string_lossy().to_string());
                }
            }
        }
        for c in [
            "C:\\Program Files\\ExifTool\\exiftool.exe",
            "C:\\ExifTool\\exiftool.exe",
        ] {
            if Path::new(c).exists() {
                return Some(c.to_string());
            }
        }
    }

    None
}

pub fn get_exiftool_version(exe: &str) -> Option<String> {
    let mut cmd = Command::new(exe);
    cmd.arg("-ver");
    apply_no_window(&mut cmd);
    let out = cmd.output().ok()?;
    if out.status.success() {
        Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        None
    }
}

struct PersistentProcess {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    stderr_buf: Arc<Mutex<Vec<String>>>,
    seq: u64,
}

impl PersistentProcess {
    fn spawn(exe: &str) -> Result<Self, String> {
        let mut cmd = Command::new(exe);
        cmd.args([
            "-stay_open",
            "True",
            "-charset",
            "filename=utf8",
            "-charset",
            "exif=utf8",
            "-@",
            "-",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
        apply_no_window(&mut cmd);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to launch ExifTool ({}): {}", exe, e))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Failed to open ExifTool stdin".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Failed to open ExifTool stdout".to_string())?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| "Failed to open ExifTool stderr".to_string())?;

        let stderr_buf: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let stderr_clone = Arc::clone(&stderr_buf);
        std::thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                if let Ok(mut buf) = stderr_clone.lock() {
                    if buf.len() > 200 {
                        buf.clear();
                    }
                    buf.push(line);
                }
            }
        });

        Ok(Self {
            child,
            stdin,
            stdout: BufReader::new(stdout),
            stderr_buf,
            seq: 0,
        })
    }

    fn execute(&mut self, args: &[String]) -> Result<(String, String), String> {
        self.seq += 1;
        let sentinel = format!("{{ready{}}}", self.seq);

        if let Ok(mut err_buf) = self.stderr_buf.lock() {
            err_buf.clear();
        }

        for arg in args {
            writeln!(self.stdin, "{}", arg)
                .map_err(|e| format!("ExifTool stdin write failed: {}", e))?;
        }
        writeln!(self.stdin, "-execute{}", self.seq)
            .map_err(|e| format!("ExifTool execute sentinel write failed: {}", e))?;
        self.stdin
            .flush()
            .map_err(|e| format!("ExifTool stdin flush failed: {}", e))?;

        let mut output = String::new();
        let mut line = String::new();
        loop {
            line.clear();
            let n = self
                .stdout
                .read_line(&mut line)
                .map_err(|e| format!("ExifTool stdout read failed: {}", e))?;
            if n == 0 {
                return Err("ExifTool process exited unexpectedly".to_string());
            }
            if line.trim() == sentinel {
                break;
            }
            output.push_str(&line);
        }

        // Brief settle to capture trailing stderr line if any
        let stderr_text = self
            .stderr_buf
            .lock()
            .map(|b| b.join("\n"))
            .unwrap_or_default();

        Ok((output, stderr_text))
    }
}

impl Drop for PersistentProcess {
    fn drop(&mut self) {
        let _ = writeln!(self.stdin, "-stay_open\nFalse");
        let _ = self.stdin.flush();
        let _ = self.child.kill();
    }
}

pub struct ExifToolService {
    exe: Option<String>,
    worker: Mutex<Option<PersistentProcess>>,
}

impl ExifToolService {
    pub fn new() -> Self {
        let exe = find_exiftool_executable();
        Self {
            exe,
            worker: Mutex::new(None),
        }
    }

    pub fn executable_path(&self) -> Option<String> {
        self.exe.clone()
    }

    pub fn version(&self) -> Option<String> {
        self.exe.as_deref().and_then(get_exiftool_version)
    }

    fn run_args(&self, args: &[String]) -> Result<(String, String), String> {
        let exe = self
            .exe
            .as_deref()
            .ok_or_else(|| "ExifTool is not installed or not found in PATH".to_string())?;

        let mut guard = self
            .worker
            .lock()
            .map_err(|_| "ExifTool worker mutex poisoned".to_string())?;

        if guard.is_none() {
            *guard = Some(PersistentProcess::spawn(exe)?);
        }

        let res = guard.as_mut().unwrap().execute(args);
        if res.is_err() {
            // Respawn once on broken pipe
            *guard = Some(PersistentProcess::spawn(exe)?);
            return guard.as_mut().unwrap().execute(args);
        }
        res
    }

    pub fn batch_read_metadata_with_progress<F, C>(
        &self,
        paths: &[String],
        mut on_progress: F,
        is_cancelled: C,
    ) -> Result<Vec<serde_json::Value>, String>
    where
        F: FnMut(usize, usize, &str),
        C: Fn() -> bool,
    {
        if paths.is_empty() {
            return Ok(Vec::new());
        }

        let total = paths.len();
        let mut all_entries: Vec<serde_json::Value> = Vec::with_capacity(total);
        let mut processed = 0usize;

        for chunk in paths.chunks(25) {
            if is_cancelled() {
                return Err("SCAN_CANCELLED".to_string());
            }

            let current_name = chunk
                .first()
                .and_then(|p| Path::new(p).file_name())
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_default();
            on_progress(processed, total, &current_name);

            let mut args: Vec<String> = vec![
                "-j".into(),
                "-G1".into(),
                "-s".into(),
                "-n".into(),
                "-a".into(),
                "-u".into(),
                "-api".into(),
                "LargeFileSupport=1".into(),
            ];
            for p in chunk {
                args.push(p.clone());
            }

            let (stdout, _stderr) = self.run_args(&args)?;
            let trimmed = stdout.trim();
            if !trimmed.is_empty() {
                let parsed: Vec<serde_json::Value> = serde_json::from_str(trimmed)
                    .map_err(|e| format!("Failed parsing ExifTool JSON: {}", e))?;
                all_entries.extend(parsed);
            }

            processed = (processed + chunk.len()).min(total);
            on_progress(processed, total, &current_name);
        }

        Ok(all_entries)
    }

    pub fn batch_read_metadata(&self, paths: &[String]) -> Result<Vec<serde_json::Value>, String> {
        self.batch_read_metadata_with_progress(paths, |_, _, _| {}, || false)
    }

    pub fn export_snapshot_json(&self, path: &str) -> Result<String, String> {
        let args = vec![
            "-j".to_string(),
            "-G1".to_string(),
            "-s".to_string(),
            "-a".to_string(),
            "-n".to_string(),
            path.to_string(),
        ];
        let (stdout, _) = self.run_args(&args)?;
        Ok(stdout)
    }

    pub fn apply_operation(&self, op: &RepairOperation) -> Result<String, String> {
        let mut logs = Vec::new();
        let is_video = op.media_type == "video";
        let ext_lower = Path::new(&op.file_path)
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_lowercase())
            .unwrap_or_default();
        let is_gif = ext_lower == "gif";
        let is_heic = matches!(ext_lower.as_str(), "heic" | "heif");

        // Step 1: Structural EXIF rebuild for corrupted photo headers (lossless: preserves image data)
        if op.rebuild_exif && !is_video && !is_gif && !is_heic {
            // If the only corruption is orphaned MotionPhoto/trailer XMP tags, strip them cleanly directly
            if op.strip_broken_motion_photo && !op.strip_corrupt_icc {
                let strip_args = vec![
                    "-overwrite_original".to_string(),
                    "-P".to_string(),
                    "-XMP-GCamera:all=".to_string(),
                    "-XMP-GContainer:all=".to_string(),
                    "-Trailer:all=".to_string(),
                    "-m".to_string(),
                    op.file_path.clone(),
                ];
                let (out, err) = self.run_args(&strip_args)?;
                if !out.trim().is_empty() {
                    logs.push(out.trim().to_string());
                }
                if err.contains("Error:") && !out.contains("updated") {
                    return Err(format!("MotionPhoto cleanup error: {}", err.trim()));
                }
            } else {
                let mut rebuild_args = vec![
                    "-overwrite_original".to_string(),
                    "-P".to_string(),
                    "-all=".to_string(),
                    "-tagsfromfile".to_string(),
                    "@".to_string(),
                    "-all:all".to_string(),
                    "-unsafe".to_string(),
                ];
                if !op.strip_corrupt_icc {
                    rebuild_args.push("-icc_profile".to_string());
                }
                rebuild_args.push("-F".to_string());
                rebuild_args.push("-m".to_string());
                rebuild_args.push(op.file_path.clone());

                let (out, err) = self.run_args(&rebuild_args)?;
                if !out.trim().is_empty() {
                    logs.push(out.trim().to_string());
                }
                if err.contains("Error:") && !out.contains("updated") {
                    return Err(format!("EXIF rebuild error: {}", err.trim()));
                }

                // Follow-up strip pass so `-tagsfromfile @ -all:all` cannot copy broken tags back
                if op.strip_corrupt_icc || op.strip_broken_motion_photo {
                    let mut cleanup_args = vec![
                        "-overwrite_original".to_string(),
                        "-P".to_string(),
                    ];
                    if op.strip_corrupt_icc {
                        cleanup_args.push("-ICC_Profile:all=".to_string());
                    }
                    if op.strip_broken_motion_photo {
                        cleanup_args.push("-XMP-GCamera:all=".to_string());
                        cleanup_args.push("-XMP-GContainer:all=".to_string());
                        cleanup_args.push("-Trailer:all=".to_string());
                    }
                    cleanup_args.push("-m".to_string());
                    cleanup_args.push(op.file_path.clone());
                    let _ = self.run_args(&cleanup_args);
                }
            }
        }

        // Step 2: Apply requested metadata tag updates
        let mut args: Vec<String> = vec![
            "-overwrite_original".to_string(),
            "-P".to_string(),
            "-api".to_string(),
            "LargeFileSupport=1".to_string(),
        ];
        let mut has_tag_changes = false;

        if let Some(ref dt) = op.new_date {
            has_tag_changes = true;
            if is_video {
                args.push(format!("-QuickTime:CreateDate={}", dt));
                args.push(format!("-QuickTime:ModifyDate={}", dt));
                args.push(format!("-QuickTime:TrackCreateDate={}", dt));
                args.push(format!("-QuickTime:TrackModifyDate={}", dt));
                args.push(format!("-QuickTime:MediaCreateDate={}", dt));
                args.push(format!("-QuickTime:MediaModifyDate={}", dt));
                args.push(format!("-XMP:CreateDate={}", dt));
                args.push(format!("-XMP:DateCreated={}", dt));
                args.push(format!("-Keys:CreationDate={}", dt));
            } else if is_gif {
                // GIF containers store embedded metadata in XMP blocks (not EXIF)
                args.push(format!("-XMP:DateTimeOriginal={}", dt));
                args.push(format!("-XMP:CreateDate={}", dt));
                args.push(format!("-XMP:ModifyDate={}", dt));
                args.push(format!("-XMP:DateCreated={}", dt));
            } else {
                args.push(format!("-EXIF:DateTimeOriginal={}", dt));
                args.push(format!("-EXIF:CreateDate={}", dt));
                args.push(format!("-EXIF:ModifyDate={}", dt));
                args.push(format!("-XMP:DateTimeOriginal={}", dt));
                args.push(format!("-XMP:CreateDate={}", dt));
            }
        }

        if let Some(orient) = op.orientation {
            if !is_video && !is_gif && matches!(orient, 1 | 3 | 6 | 8) {
                has_tag_changes = true;
                args.push(format!("-EXIF:Orientation#={}", orient));
            }
        }

        if let Some(ref gps) = op.gps {
            has_tag_changes = true;
            let lat_ref = if gps.lat >= 0.0 { "N" } else { "S" };
            let lng_ref = if gps.lng >= 0.0 { "E" } else { "W" };
            if is_video {
                args.push(format!("-Keys:GPSCoordinates={:.6}, {:.6}", gps.lat, gps.lng));
                args.push(format!("-UserData:GPSCoordinates={:.6}, {:.6}", gps.lat, gps.lng));
                args.push(format!("-XMP:GPSLatitude={:.6}", gps.lat.abs()));
                args.push(format!("-XMP:GPSLatitudeRef={}", lat_ref));
                args.push(format!("-XMP:GPSLongitude={:.6}", gps.lng.abs()));
                args.push(format!("-XMP:GPSLongitudeRef={}", lng_ref));
            } else {
                args.push(format!("-EXIF:GPSLatitude={:.6}", gps.lat.abs()));
                args.push(format!("-EXIF:GPSLatitudeRef={}", lat_ref));
                args.push(format!("-EXIF:GPSLongitude={:.6}", gps.lng.abs()));
                args.push(format!("-EXIF:GPSLongitudeRef={}", lng_ref));
                args.push(format!("-XMP:GPSLatitude={:.6}", gps.lat.abs()));
                args.push(format!("-XMP:GPSLongitude={:.6}", gps.lng.abs()));
            }
        }

        if let Some(ref make) = op.camera_make {
            if !make.trim().is_empty() {
                has_tag_changes = true;
                args.push(format!("-Make={}", make.trim()));
            }
        }
        if let Some(ref model) = op.camera_model {
            if !model.trim().is_empty() {
                has_tag_changes = true;
                args.push(format!("-Model={}", model.trim()));
            }
        }
        if let Some(ref desc) = op.description {
            if !desc.trim().is_empty() {
                has_tag_changes = true;
                args.push(format!("-ImageDescription={}", desc.trim()));
                args.push(format!("-XMP:Description={}", desc.trim()));
                args.push(format!("-IPTC:Caption-Abstract={}", desc.trim()));
            }
        }
        if let Some(ref copy) = op.copyright {
            if !copy.trim().is_empty() {
                has_tag_changes = true;
                args.push(format!("-Copyright={}", copy.trim()));
                args.push(format!("-XMP:Rights={}", copy.trim()));
            }
        }

        if has_tag_changes {
            args.push("-m".to_string()); // Ignore minor errors when writing repaired tags
            args.push(op.file_path.clone());
            let (out, err) = self.run_args(&args)?;
            if !out.trim().is_empty() {
                logs.push(out.trim().to_string());
            }
            if err.contains("Error:") && !out.contains("updated") {
                return Err(format!("ExifTool write failed: {}", err.trim()));
            }
        }

        Ok(logs.join(" | "))
    }

    pub fn restore_from_json_file(&self, target_path: &str, json_path: &str) -> Result<(), String> {
        let args = vec![
            "-overwrite_original".to_string(),
            "-m".to_string(),
            format!("-json={}", json_path),
            target_path.to_string(),
        ];
        let (out, err) = self.run_args(&args)?;
        if err.contains("Error:") && !out.contains("updated") {
            return Err(format!("Metadata restore failed: {}", err.trim()));
        }
        Ok(())
    }

    pub fn copy_all_metadata_and_reset_orientation(
        &self,
        source_path: &str,
        target_path: &str,
    ) -> Result<(), String> {
        let args = vec![
            "-overwrite_original".to_string(),
            "-P".to_string(),
            "-tagsfromfile".to_string(),
            source_path.to_string(),
            "-all:all".to_string(),
            "--Orientation".to_string(),
            "--ThumbnailImage".to_string(),
            "-icc_profile".to_string(),
            "-EXIF:Orientation#=1".to_string(),
            "-m".to_string(),
            target_path.to_string(),
        ];
        let (out, err) = self.run_args(&args)?;
        if err.contains("Error:") && !out.contains("updated") {
            return Err(format!("Failed preserving EXIF after rotation: {}", err.trim()));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fs_dates::set_os_dates;
    use crate::heuristics::analyze_media_entry;
    use crate::models::{GpsCoords, HealthStatus, RecoverySource, RepairOperation};

    #[test]
    fn end_to_end_exiftool_scan_repair_and_os_sync() {
        let svc = ExifToolService::new();
        assert!(svc.executable_path().is_some(), "ExifTool must be installed");

        let icon_src = Path::new(env!("CARGO_MANIFEST_DIR")).join("icons/32x32.png");
        let tmp_path = std::env::temp_dir().join("IMG-20160512-WA0001_test.png");
        std::fs::copy(&icon_src, &tmp_path).expect("copy test image");
        let tmp_str = tmp_path.to_string_lossy().to_string();

        // 1. Read and diagnose before repair
        let entries = svc
            .batch_read_metadata(&[tmp_str.clone()])
            .expect("batch read before");
        let before = analyze_media_entry(&entries[0]).expect("analyze before");
        assert_eq!(before.suggested_source, RecoverySource::Filename);
        assert_eq!(before.suggested_date.as_deref(), Some("2016:05:12 12:00:00"));

        // 2. Apply date + GPS + OS timestamp sync
        let op = RepairOperation {
            file_path: tmp_str.clone(),
            file_name: before.file_name.clone(),
            media_type: "image".into(),
            new_date: Some("2016:05:12 12:00:00".into()),
            date_source: Some("filename".into()),
            rebuild_exif: false,
            strip_corrupt_icc: false,
            strip_broken_motion_photo: false,
            target_extension: None,
            remux_video: false,
            sync_os_dates: true,
            shift_seconds: 0,
            orientation: None,
            gps: Some(GpsCoords {
                lat: -6.2088,
                lng: 106.8456,
            }),
            camera_make: Some("TestCam".into()),
            camera_model: None,
            description: Some("Archived memory".into()),
            copyright: None,
            tags_preview: vec![],
        };
        svc.apply_operation(&op).expect("apply repair");
        set_os_dates(&tmp_path, "2016:05:12 12:00:00").expect("sync os dates");

        // 3. Re-read and verify Healthy status + written metadata
        let entries_after = svc
            .batch_read_metadata(&[tmp_str.clone()])
            .expect("batch read after");
        let after = analyze_media_entry(&entries_after[0]).expect("analyze after");
        assert_eq!(after.date_original.as_deref(), Some("2016:05:12 12:00:00"));
        assert_eq!(after.os_modified.as_deref(), Some("2016:05:12 12:00:00"));
        assert!(after.gps.is_some());
        assert_eq!(after.health, HealthStatus::Healthy);

        let _ = std::fs::remove_file(&tmp_path);
    }
}

