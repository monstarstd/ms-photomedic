use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum HealthStatus {
    Healthy,
    Warning,
    Corrupted,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DiagnosticCode {
    CorruptExifHeader,
    MissingDate,
    InvalidDate,
    OsTimestampMismatch,
    BrokenOrientation,
    TakeoutJsonAvailable,
    VideoContainerIssue,
    UtcTimezoneMismatch,
    ExtensionMismatch,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiagnosticIssue {
    pub code: DiagnosticCode,
    pub severity: String, // "error" | "warning" | "info"
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RecoverySource {
    TakeoutJson,
    Filename,
    FolderName,
    OldestValidTag,
    OsFileDate,
    None,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GpsCoords {
    pub lat: f64,
    pub lng: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaFile {
    pub id: String,
    pub path: String,
    pub file_name: String,
    pub folder_name: String,
    pub extension: String,
    pub actual_extension: Option<String>,
    pub media_type: String, // "image" | "video"
    pub size_bytes: u64,
    pub health: HealthStatus,
    pub issues: Vec<DiagnosticIssue>,
    pub date_original: Option<String>,
    pub date_create: Option<String>,
    pub os_created: Option<String>,
    pub os_modified: Option<String>,
    pub suggested_date: Option<String>,
    pub suggested_source: RecoverySource,
    pub takeout_json_path: Option<String>,
    pub camera_make: Option<String>,
    pub camera_model: Option<String>,
    pub orientation: Option<u8>,
    pub description: Option<String>,
    pub copyright: Option<String>,
    pub gps: Option<GpsCoords>,
    pub suggested_gps: Option<GpsCoords>,
    pub exif_warning: Option<String>,
    pub raw_tags: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TagDiff {
    pub tag: String,
    pub before: String,
    pub after: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepairOperation {
    pub file_path: String,
    pub file_name: String,
    pub media_type: String,
    pub new_date: Option<String>,
    pub date_source: Option<String>,
    pub rebuild_exif: bool,
    pub strip_corrupt_icc: bool,
    pub strip_broken_motion_photo: bool,
    pub target_extension: Option<String>,
    pub remux_video: bool,
    pub sync_os_dates: bool,
    pub shift_seconds: i64,
    pub orientation: Option<u8>,
    pub gps: Option<GpsCoords>,
    pub camera_make: Option<String>,
    pub camera_model: Option<String>,
    pub description: Option<String>,
    pub copyright: Option<String>,
    pub tags_preview: Vec<TagDiff>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplyOptions {
    pub create_backup: bool,
    pub backup_location: Option<String>, // "same_folder" | "app_data"
    pub backup_dir: Option<String>,
    pub sync_os_dates: bool,
    pub summary: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileError {
    pub file_path: String,
    pub file_name: String,
    pub error: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplyResult {
    pub session_id: String,
    pub succeeded: usize,
    pub failed: Vec<FileError>,
    pub backup_count: usize,
    pub backup_folder: Option<String>,
    pub repaired_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UndoSession {
    pub id: String,
    pub created_at: String,
    pub summary: String,
    pub file_count: usize,
    pub rolled_back: bool,
    pub backup_bytes: u64,
    pub backup_folder: Option<String>,
    pub has_backups: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RollbackResult {
    pub session_id: String,
    pub restored: usize,
    pub failed: Vec<FileError>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EngineStatus {
    pub exiftool_found: bool,
    pub exiftool_version: Option<String>,
    pub exiftool_path: Option<String>,
    pub ffmpeg_found: bool,
    pub ffmpeg_version: Option<String>,
    pub ffprobe_found: bool,
    pub vision_ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SmartRuleConfig {
    pub use_takeout_json: bool,
    pub use_filename: bool,
    pub use_folder_name: bool,
    pub use_oldest_valid: bool,
    pub rebuild_corrupt_exif: bool,
    pub fix_extension_mismatch: bool,
    pub remux_problem_videos: bool,
    pub sync_os_dates: bool,
    pub custom_regex: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProgressEvent {
    pub stage: String, // "scan" | "apply" | "rotate_scan" | "rotate_apply"
    pub current: usize,
    pub total: usize,
    pub current_file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrientationSuggestion {
    pub file_path: String,
    pub file_name: String,
    pub current_exif_orientation: Option<u8>,
    pub exif_bake_cw: u16,
    pub ai_correction_cw: u16,
    pub ai_confidence: f32,
    pub total_pixel_rotate_cw: u16,
    pub source: String, // "ai_vision" | "exif_bake" | "none"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RotateTask {
    pub file_path: String,
    pub file_name: String,
    /// Total clockwise degrees (90, 180, or 270) to apply to raw pixels, then reset EXIF Orientation=1
    pub pixel_rotate_cw: u16,
}
