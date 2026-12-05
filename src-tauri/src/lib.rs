mod exiftool;
mod ffmpeg;
mod fs_dates;
mod heuristics;
mod models;
mod rotate;
mod undo_db;
mod vision;

use crate::exiftool::ExifToolService;
use crate::ffmpeg::{check_ffmpeg, check_ffprobe, generate_thumbnail, lossless_remux_video};
use crate::fs_dates::{read_os_dates, set_os_dates};
use crate::heuristics::{
    analyze_media_entry, build_smart_repair_plan, collect_media_paths, is_valid_exif_date,
    shift_exif_date,
};
use crate::models::{
    ApplyOptions, ApplyResult, EngineStatus, FileError, MediaFile, OrientationSuggestion,
    ProgressEvent, RepairOperation, RollbackResult, RotateTask, SmartRuleConfig, UndoSession,
};
use crate::rotate::{
    exif_orientation_to_cw, rotate_image_pixels_preserving_metadata, supports_pixel_rotation,
};
use crate::undo_db::{FileSnapshotRecord, UndoDb};
use crate::vision::VisionService;
use chrono::Local;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

pub struct AppState {
    pub exiftool: ExifToolService,
    pub vision: VisionService,
    pub undo_db: UndoDb,
    pub temp_dir: PathBuf,
    pub backup_dir: PathBuf,
    pub thumbs_dir: PathBuf,
    pub scan_cancel: AtomicBool,
}

#[tauri::command]
fn get_engine_status(state: State<'_, AppState>) -> EngineStatus {
    let exiftool_path = state.exiftool.executable_path();
    let exiftool_version = state.exiftool.version();
    let (ffmpeg_found, ffmpeg_version) = check_ffmpeg();
    let ffprobe_found = check_ffprobe();
    let vision_ready = state.vision.is_available();
    EngineStatus {
        exiftool_found: exiftool_path.is_some(),
        exiftool_version,
        exiftool_path,
        ffmpeg_found,
        ffmpeg_version,
        ffprobe_found,
        vision_ready,
    }
}

#[tauri::command]
fn cancel_scan(state: State<'_, AppState>) {
    state.scan_cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn scan_paths(
    paths: Vec<String>,
    recursive: bool,
    app: AppHandle,
) -> Result<Vec<MediaFile>, String> {
    let app_for_task = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_for_task.state::<AppState>();
        state.scan_cancel.store(false, Ordering::SeqCst);

        let media_paths = collect_media_paths(&paths, recursive);
        if media_paths.is_empty() {
            return Ok(Vec::new());
        }

        let _ = app_for_task.emit(
            "task-progress",
            ProgressEvent {
                stage: "scan".into(),
                current: 0,
                total: media_paths.len(),
                current_file: String::new(),
            },
        );

        let raw_entries = state.exiftool.batch_read_metadata_with_progress(
            &media_paths,
            |current, total, current_file| {
                let _ = app_for_task.emit(
                    "task-progress",
                    ProgressEvent {
                        stage: "scan".into(),
                        current,
                        total,
                        current_file: current_file.to_string(),
                    },
                );
            },
            || state.scan_cancel.load(Ordering::SeqCst),
        )?;

        let mut files: Vec<MediaFile> = raw_entries
            .iter()
            .filter_map(analyze_media_entry)
            .collect();

        files.sort_by(|a, b| a.file_name.to_lowercase().cmp(&b.file_name.to_lowercase()));
        Ok(files)
    })
    .await
    .map_err(|e| format!("Scan task panicked: {}", e))?
}

#[tauri::command]
async fn get_media_thumbnail(path: String, app: AppHandle) -> Result<String, String> {
    let app_for_task = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_for_task.state::<AppState>();
        let exiftool_exe = state.exiftool.executable_path();
        generate_thumbnail(&path, &state.thumbs_dir, exiftool_exe.as_deref())
    })
    .await
    .map_err(|e| format!("Thumbnail task failed: {}", e))?
}

#[tauri::command]
fn preview_smart_repair(files: Vec<MediaFile>, rules: SmartRuleConfig) -> Vec<RepairOperation> {
    build_smart_repair_plan(&files, &rules)
}

#[tauri::command]
fn compute_time_shift_date(date_str: String, shift_seconds: i64) -> Option<String> {
    shift_exif_date(&date_str, shift_seconds)
}

fn create_file_backup(
    src_path: &Path,
    session_tag: &str,
    default_vault_dir: &Path,
    backup_location: Option<&str>,
    custom_backup_dir: Option<&str>,
) -> Result<(String, String), String> {
    let backup_root = if let Some(dir) = custom_backup_dir.filter(|s| !s.trim().is_empty()) {
        PathBuf::from(dir).join(session_tag)
    } else if backup_location == Some("app_data") {
        default_vault_dir.join(session_tag)
    } else {
        // Default: same folder as source media, clearly named so it is never mistaken for output
        let parent = src_path
            .parent()
            .ok_or_else(|| "File has no parent directory".to_string())?;
        parent
            .join("_Backup_Original_MSPhotoMedic")
            .join(session_tag)
    };

    fs::create_dir_all(&backup_root)
        .map_err(|e| format!("Failed creating backup directory: {}", e))?;

    let file_name = src_path
        .file_name()
        .ok_or_else(|| "Invalid file name".to_string())?;
    let mut dest = backup_root.join(file_name);
    if dest.exists() {
        let stem = src_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("file");
        let ext = src_path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("bin");
        dest = backup_root.join(format!("{}_{}.{}", stem, &Uuid::new_v4().to_string()[..6], ext));
    }

    fs::copy(src_path, &dest).map_err(|e| format!("Failed copying backup file: {}", e))?;
    Ok((
        dest.to_string_lossy().to_string(),
        backup_root.to_string_lossy().to_string(),
    ))
}

#[tauri::command]
fn delete_session_backups(session_id: String, state: State<'_, AppState>) -> Result<u64, String> {
    let snapshots = state.undo_db.get_snapshots(&session_id)?;
    let mut freed_bytes: u64 = 0;
    let mut parent_dirs: HashSet<PathBuf> = HashSet::new();

    for snap in snapshots {
        if let Some(ref bp) = snap.backup_path {
            let p = Path::new(bp);
            if p.exists() {
                if let Ok(m) = fs::metadata(p) {
                    freed_bytes += m.len();
                }
                if fs::remove_file(p).is_ok() {
                    if let Some(par) = p.parent() {
                        parent_dirs.insert(par.to_path_buf());
                    }
                }
            }
        }
    }

    // Remove now-empty session folder (and parent _Backup_Original_MSPhotoMedic if completely empty)
    for dir in parent_dirs {
        let _ = fs::remove_dir(&dir);
        if let Some(grand) = dir.parent() {
            if grand
                .file_name()
                .and_then(|n| n.to_str())
                .map(|n| {
                    n == "_Backup_Original_MSPhotoMedic"
                        || n == "_Backup_Original_MSMetadata"
                        || n == ".ms_metadata_backup"
                })
                .unwrap_or(false)
            {
                let _ = fs::remove_dir(grand);
            }
        }
    }

    state.undo_db.clear_backup_paths(&session_id)?;
    Ok(freed_bytes)
}

fn csv_escape(s: &str) -> String {
    if s.contains(',') || s.contains('"') || s.contains('\n') || s.contains('\r') {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

#[tauri::command]
fn export_audit_csv(output_path: String, files: Vec<MediaFile>) -> Result<usize, String> {
    // UTF-8 BOM ensures Microsoft Excel opens accented / Unicode filenames cleanly
    let mut csv = String::from("\u{FEFF}File Name,Path,Type,Extension,Size (Bytes),Health,Metadata Date,OS Modified,OS Created,Suggested Date,Recovery Source,Issues\r\n");
    for f in &files {
        let health = format!("{:?}", f.health);
        let meta_date = f
            .date_original
            .as_deref()
            .or(f.date_create.as_deref())
            .unwrap_or("");
        let issues_joined = f
            .issues
            .iter()
            .map(|i| format!("{:?}: {}", i.code, i.detail))
            .collect::<Vec<_>>()
            .join(" | ");
        let row = [
            csv_escape(&f.file_name),
            csv_escape(&f.path),
            csv_escape(&f.media_type),
            csv_escape(&f.extension),
            f.size_bytes.to_string(),
            csv_escape(&health),
            csv_escape(meta_date),
            csv_escape(f.os_modified.as_deref().unwrap_or("")),
            csv_escape(f.os_created.as_deref().unwrap_or("")),
            csv_escape(f.suggested_date.as_deref().unwrap_or("")),
            csv_escape(&format!("{:?}", f.suggested_source)),
            csv_escape(&issues_joined),
        ]
        .join(",");
        csv.push_str(&row);
        csv.push_str("\r\n");
    }

    fs::write(&output_path, csv).map_err(|e| format!("Failed writing CSV report: {}", e))?;
    Ok(files.len())
}

#[tauri::command]
async fn analyze_orientations(
    files: Vec<MediaFile>,
    use_ai_vision: bool,
    confidence_threshold: f32,
    app: AppHandle,
) -> Result<Vec<OrientationSuggestion>, String> {
    let app_for_task = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_for_task.state::<AppState>();
        state.scan_cancel.store(false, Ordering::SeqCst);

        let image_files: Vec<&MediaFile> = files
            .iter()
            .filter(|f| f.media_type == "image" && supports_pixel_rotation(Path::new(&f.path)))
            .collect();

        let total = image_files.len();
        let mut results: Vec<OrientationSuggestion> = Vec::new();
        let ai_enabled = use_ai_vision && state.vision.is_available();

        for (idx, f) in image_files.iter().enumerate() {
            if state.scan_cancel.load(Ordering::SeqCst) {
                return Err("SCAN_CANCELLED".to_string());
            }

            let _ = app_for_task.emit(
                "task-progress",
                ProgressEvent {
                    stage: "rotate_scan".into(),
                    current: idx,
                    total,
                    current_file: f.file_name.clone(),
                },
            );

            let exif_bake_cw = exif_orientation_to_cw(f.orientation);
            let mut ai_correction_cw: u16 = 0;
            let mut ai_confidence: f32 = 0.0;

            if ai_enabled {
                if let Ok((cw, conf)) = state
                    .vision
                    .predict_orientation_cw(Path::new(&f.path), f.orientation)
                {
                    ai_correction_cw = cw;
                    ai_confidence = conf;
                }
            }

            let ai_triggered = ai_correction_cw != 0 && ai_confidence >= confidence_threshold;
            let (total_pixel_rotate_cw, source) = if ai_triggered {
                ((exif_bake_cw + ai_correction_cw) % 360, "ai_vision".to_string())
            } else if exif_bake_cw != 0 {
                (exif_bake_cw, "exif_bake".to_string())
            } else {
                (0, "none".to_string())
            };

            if total_pixel_rotate_cw != 0 || exif_bake_cw != 0 {
                results.push(OrientationSuggestion {
                    file_path: f.path.clone(),
                    file_name: f.file_name.clone(),
                    current_exif_orientation: f.orientation,
                    exif_bake_cw,
                    ai_correction_cw: if ai_triggered { ai_correction_cw } else { 0 },
                    ai_confidence: if ai_triggered { ai_confidence } else { 1.0 },
                    total_pixel_rotate_cw,
                    source,
                });
            }
        }

        let _ = app_for_task.emit(
            "task-progress",
            ProgressEvent {
                stage: "rotate_scan".into(),
                current: total,
                total,
                current_file: String::new(),
            },
        );

        Ok(results)
    })
    .await
    .map_err(|e| format!("Orientation analysis task panicked: {}", e))?
}

#[tauri::command]
async fn apply_rotations(
    tasks: Vec<RotateTask>,
    options: ApplyOptions,
    app: AppHandle,
) -> Result<ApplyResult, String> {
    if tasks.is_empty() {
        return Err("No rotation tasks provided".to_string());
    }

    let app_for_task = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_for_task.state::<AppState>();
        let session_id = Uuid::new_v4().to_string();
        let now = Local::now();
        let created_at = now.format("%Y-%m-%d %H:%M:%S").to_string();
        let session_tag = format!("session_{}", now.format("%Y%m%d_%H%M%S"));
        let summary = options
            .summary
            .clone()
            .unwrap_or_else(|| format!("Auto-Rotate ({} photos)", tasks.len()));

        state
            .undo_db
            .create_session(&session_id, &created_at, &summary, tasks.len())?;

        let total = tasks.len();
        let mut succeeded = 0usize;
        let mut backup_count = 0usize;
        let mut backup_folder: Option<String> = None;
        let mut repaired_files: Vec<String> = Vec::new();
        let mut failed: Vec<FileError> = Vec::new();
        let _ = fs::create_dir_all(&state.temp_dir);

        for (idx, task) in tasks.iter().enumerate() {
            let _ = app_for_task.emit(
                "task-progress",
                ProgressEvent {
                    stage: "rotate_apply".into(),
                    current: idx,
                    total,
                    current_file: task.file_name.clone(),
                },
            );

            let path = Path::new(&task.file_path);
            if !path.exists() {
                failed.push(FileError {
                    file_path: task.file_path.clone(),
                    file_name: task.file_name.clone(),
                    error: "File not found on disk".to_string(),
                });
                continue;
            }

            let (os_created, os_modified) = read_os_dates(path);
            let snapshot_json = state
                .exiftool
                .export_snapshot_json(&task.file_path)
                .unwrap_or_else(|_| "[]".to_string());

            // Always keep a pre-rotation copy to copy EXIF from; persist in backup folder if backup enabled
            let mut temp_meta_src: Option<PathBuf> = None;
            let backup_path = if options.create_backup {
                match create_file_backup(
                    path,
                    &session_tag,
                    &state.backup_dir,
                    options.backup_location.as_deref(),
                    options.backup_dir.as_deref(),
                ) {
                    Ok((bp, folder)) => {
                        backup_count += 1;
                        backup_folder = Some(folder);
                        Some(bp)
                    }
                    Err(e) => {
                        failed.push(FileError {
                            file_path: task.file_path.clone(),
                            file_name: task.file_name.clone(),
                            error: format!("Backup failed (file untouched): {}", e),
                        });
                        continue;
                    }
                }
            } else {
                let tmp = state.temp_dir.join(format!("rot_meta_{}.tmp", Uuid::new_v4()));
                if let Err(e) = fs::copy(path, &tmp) {
                    failed.push(FileError {
                        file_path: task.file_path.clone(),
                        file_name: task.file_name.clone(),
                        error: format!("Could not snapshot metadata before rotation: {}", e),
                    });
                    continue;
                }
                temp_meta_src = Some(tmp);
                None
            };

            let meta_source_path = backup_path
                .as_deref()
                .map(PathBuf::from)
                .or_else(|| temp_meta_src.clone())
                .unwrap();

            let _ = state.undo_db.add_snapshot(
                &session_id,
                &FileSnapshotRecord {
                    file_path: task.file_path.clone(),
                    renamed_to: None,
                    backup_path,
                    metadata_json: snapshot_json,
                    os_created: os_created.clone(),
                    os_modified: os_modified.clone(),
                },
            );

            let rot_res = rotate_image_pixels_preserving_metadata(
                path,
                task.pixel_rotate_cw,
                &meta_source_path,
                &state.exiftool,
            );

            if let Some(tmp) = temp_meta_src {
                let _ = fs::remove_file(tmp);
            }

            if let Err(e) = rot_res {
                failed.push(FileError {
                    file_path: task.file_path.clone(),
                    file_name: task.file_name.clone(),
                    error: e,
                });
                continue;
            }

            // Preserve original Windows Created & Modified timestamps
            if let Some(ref orig_mod) = os_modified {
                let _ = set_os_dates(path, orig_mod);
            }

            repaired_files.push(task.file_path.clone());
            succeeded += 1;
        }

        let _ = app_for_task.emit(
            "task-progress",
            ProgressEvent {
                stage: "rotate_apply".into(),
                current: total,
                total,
                current_file: String::new(),
            },
        );

        Ok(ApplyResult {
            session_id,
            succeeded,
            failed,
            backup_count,
            backup_folder,
            repaired_files,
        })
    })
    .await
    .map_err(|e| format!("Rotation task panicked: {}", e))?
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err(format!("Path does not exist: {}", path));
    }

    #[cfg(windows)]
    {
        let normalized = path.replace('/', "\\");
        let mut cmd = std::process::Command::new("explorer");
        if p.is_file() {
            cmd.arg(format!("/select,{}", normalized));
        } else {
            cmd.arg(&normalized);
        }
        cmd.spawn()
            .map_err(|e| format!("Failed launching Explorer: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("open");
        if p.is_file() {
            cmd.args(["-R", &path]);
        } else {
            cmd.arg(&path);
        }
        cmd.spawn()
            .map_err(|e| format!("Failed launching Finder: {}", e))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let target_dir = if p.is_file() {
            p.parent().unwrap_or(p)
        } else {
            p
        };
        std::process::Command::new("xdg-open")
            .arg(target_dir)
            .spawn()
            .map_err(|e| format!("Failed launching file manager: {}", e))?;
    }

    Ok(())
}

#[tauri::command]
async fn apply_repairs(
    operations: Vec<RepairOperation>,
    options: ApplyOptions,
    app: AppHandle,
) -> Result<ApplyResult, String> {
    if operations.is_empty() {
        return Err("No repair operations provided".to_string());
    }

    let app_for_task = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_for_task.state::<AppState>();
        let session_id = Uuid::new_v4().to_string();
        let now = Local::now();
        let created_at = now.format("%Y-%m-%d %H:%M:%S").to_string();
        let session_tag = format!("session_{}", now.format("%Y%m%d_%H%M%S"));
        let summary = options
            .summary
            .clone()
            .unwrap_or_else(|| format!("Metadata repair ({} files)", operations.len()));

        state
            .undo_db
            .create_session(&session_id, &created_at, &summary, operations.len())?;

        let total = operations.len();
        let mut succeeded = 0usize;
        let mut backup_count = 0usize;
        let mut backup_folder: Option<String> = None;
        let mut repaired_files: Vec<String> = Vec::new();
        let mut failed: Vec<FileError> = Vec::new();

        for (idx, op) in operations.iter().enumerate() {
            let _ = app_for_task.emit(
                "task-progress",
                ProgressEvent {
                    stage: "apply".into(),
                    current: idx,
                    total,
                    current_file: op.file_name.clone(),
                },
            );

            let path = Path::new(&op.file_path);
            if !path.exists() {
                failed.push(FileError {
                    file_path: op.file_path.clone(),
                    file_name: op.file_name.clone(),
                    error: "File not found on disk".to_string(),
                });
                continue;
            }

            // 1. Capture metadata & OS date snapshot before writing
            let (os_created, os_modified) = read_os_dates(path);
            let snapshot_json = state
                .exiftool
                .export_snapshot_json(&op.file_path)
                .unwrap_or_else(|_| "[]".to_string());

            // 2. Optional physical file backup (same folder by default, or AppData vault)
            let backup_path = if options.create_backup {
                match create_file_backup(
                    path,
                    &session_tag,
                    &state.backup_dir,
                    options.backup_location.as_deref(),
                    options.backup_dir.as_deref(),
                ) {
                    Ok((bp, folder)) => {
                        backup_count += 1;
                        backup_folder = Some(folder);
                        Some(bp)
                    }
                    Err(e) => {
                        failed.push(FileError {
                            file_path: op.file_path.clone(),
                            file_name: op.file_name.clone(),
                            error: format!("Backup failed (file untouched): {}", e),
                        });
                        continue;
                    }
                }
            } else {
                None
            };

            // 2.5 Optional extension mismatch fix (e.g. .heic that is actually a JPEG -> .jpg)
            let mut active_op = op.clone();
            let mut renamed_to: Option<String> = None;
            if let Some(ref target_ext) = op.target_extension {
                let parent = path.parent().unwrap_or_else(|| Path::new("."));
                let stem = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("media");
                let mut candidate = parent.join(format!("{}.{}", stem, target_ext));
                let mut suffix = 1usize;
                while candidate.exists() && candidate != path {
                    candidate = parent.join(format!("{}_{}.{}", stem, suffix, target_ext));
                    suffix += 1;
                }
                match fs::rename(path, &candidate) {
                    Ok(_) => {
                        let new_path_str = candidate.to_string_lossy().to_string();
                        active_op.file_path = new_path_str.clone();
                        active_op.file_name = candidate
                            .file_name()
                            .map(|s| s.to_string_lossy().to_string())
                            .unwrap_or_else(|| op.file_name.clone());
                        renamed_to = Some(new_path_str);
                    }
                    Err(e) => {
                        failed.push(FileError {
                            file_path: op.file_path.clone(),
                            file_name: op.file_name.clone(),
                            error: format!("Failed renaming mismatched extension: {}", e),
                        });
                        continue;
                    }
                }
            }

            let active_path = Path::new(&active_op.file_path);

            let _ = state.undo_db.add_snapshot(
                &session_id,
                &FileSnapshotRecord {
                    file_path: op.file_path.clone(),
                    renamed_to: renamed_to.clone(),
                    backup_path,
                    metadata_json: snapshot_json,
                    os_created: os_created.clone(),
                    os_modified: os_modified.clone(),
                },
            );

            // 3. Optional lossless FFmpeg remux for damaged video containers
            if active_op.remux_video && active_op.media_type == "video" {
                if let Err(e) = lossless_remux_video(&active_op.file_path, active_op.new_date.as_deref()) {
                    failed.push(FileError {
                        file_path: active_op.file_path.clone(),
                        file_name: active_op.file_name.clone(),
                        error: e,
                    });
                    continue;
                }
            }

            // 4. Write metadata via ExifTool (with lossless EXIF rebuild if flagged)
            if let Err(e) = state.exiftool.apply_operation(&active_op) {
                failed.push(FileError {
                    file_path: active_op.file_path.clone(),
                    file_name: active_op.file_name.clone(),
                    error: e,
                });
                continue;
            }

            // 5. Sync Windows / OS Created & Modified timestamps (never reset Created to today)
            if active_op.sync_os_dates || options.sync_os_dates {
                let target_date = active_op.new_date.as_deref().or_else(|| {
                    active_op
                        .tags_preview
                        .iter()
                        .find(|d| d.tag == "OS Created / Modified")
                        .map(|d| d.after.as_str())
                });
                if let Some(dt) = target_date {
                    if is_valid_exif_date(dt) {
                        if let Err(e) = set_os_dates(active_path, dt) {
                            failed.push(FileError {
                                file_path: active_op.file_path.clone(),
                                file_name: active_op.file_name.clone(),
                                error: format!(
                                    "Metadata updated, but OS timestamp sync failed: {}",
                                    e
                                ),
                            });
                            continue;
                        }
                    }
                } else if let Some(ref orig_mod) = os_modified {
                    let _ = set_os_dates(active_path, orig_mod);
                }
            } else if let Some(ref orig_mod) = os_modified {
                let _ = set_os_dates(active_path, orig_mod);
            }

            repaired_files.push(active_op.file_path.clone());
            succeeded += 1;
        }

        let _ = app_for_task.emit(
            "task-progress",
            ProgressEvent {
                stage: "apply".into(),
                current: total,
                total,
                current_file: String::new(),
            },
        );

        Ok(ApplyResult {
            session_id,
            succeeded,
            failed,
            backup_count,
            backup_folder,
            repaired_files,
        })
    })
    .await
    .map_err(|e| format!("Apply task panicked: {}", e))?
}

#[tauri::command]
fn list_undo_sessions(state: State<'_, AppState>) -> Result<Vec<UndoSession>, String> {
    state.undo_db.list_sessions()
}

#[tauri::command]
async fn rollback_session(
    session_id: String,
    app: AppHandle,
) -> Result<RollbackResult, String> {
    let app_for_task = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_for_task.state::<AppState>();
        let snapshots = state.undo_db.get_snapshots(&session_id)?;
        if snapshots.is_empty() {
            return Err("No snapshots recorded for this session".to_string());
        }

        let mut restored = 0usize;
        let mut failed: Vec<FileError> = Vec::new();
        let _ = fs::create_dir_all(&state.temp_dir);

        for snap in snapshots {
            let target = Path::new(&snap.file_path);
            let file_name = target
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| snap.file_path.clone());

            // If file was renamed during repair, clean up renamed path before restoring original
            if let Some(ref renamed) = snap.renamed_to {
                let rp = Path::new(renamed);
                if rp.exists() && rp != target {
                    let _ = fs::remove_file(rp);
                }
            }

            if let Some(ref bp) = snap.backup_path {
                let backup_p = Path::new(bp);
                if backup_p.exists() {
                    match fs::copy(backup_p, target) {
                        Ok(_) => {
                            if let Some(ref om) = snap.os_modified {
                                let _ = set_os_dates(target, om);
                            }
                            restored += 1;
                            continue;
                        }
                        Err(e) => {
                            failed.push(FileError {
                                file_path: snap.file_path.clone(),
                                file_name,
                                error: format!("Backup restore failed: {}", e),
                            });
                            continue;
                        }
                    }
                }
            }

            let temp_json = state
                .temp_dir
                .join(format!("restore_{}.json", Uuid::new_v4()));
            if let Err(e) = fs::write(&temp_json, &snap.metadata_json) {
                failed.push(FileError {
                    file_path: snap.file_path.clone(),
                    file_name,
                    error: format!("Could not write temporary restore snapshot: {}", e),
                });
                continue;
            }

            let res = state
                .exiftool
                .restore_from_json_file(&snap.file_path, &temp_json.to_string_lossy());
            let _ = fs::remove_file(&temp_json);

            match res {
                Ok(_) => {
                    if let Some(ref om) = snap.os_modified {
                        let _ = set_os_dates(target, om);
                    }
                    restored += 1;
                }
                Err(e) => {
                    failed.push(FileError {
                        file_path: snap.file_path.clone(),
                        file_name,
                        error: e,
                    });
                }
            }
        }

        state.undo_db.mark_rolled_back(&session_id)?;

        Ok(RollbackResult {
            session_id,
            restored,
            failed,
        })
    })
    .await
    .map_err(|e| format!("Rollback task panicked: {}", e))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let app_data = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("ms-photomedic"));
            let db_path = app_data.join("undo_history.db");
            let temp_dir = app_data.join("tmp");
            let backup_dir = app_data.join("backups");
            let thumbs_dir = app_data.join("thumbs");
            let undo_db = UndoDb::open(db_path).expect("Failed to initialize SQLite undo journal");
            let exiftool = ExifToolService::new();
            let resource_dir = app.path().resource_dir().ok();
            let vision = VisionService::new(resource_dir);

            app.manage(AppState {
                exiftool,
                vision,
                undo_db,
                temp_dir,
                backup_dir,
                thumbs_dir,
                scan_cancel: AtomicBool::new(false),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_engine_status,
            scan_paths,
            cancel_scan,
            get_media_thumbnail,
            preview_smart_repair,
            compute_time_shift_date,
            apply_repairs,
            analyze_orientations,
            apply_rotations,
            list_undo_sessions,
            rollback_session,
            delete_session_backups,
            export_audit_csv,
            reveal_in_explorer,
        ])
        .run(tauri::generate_context!())
        .expect("error while running MS PhotoMedic");
}
