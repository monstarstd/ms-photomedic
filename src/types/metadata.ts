export type HealthStatus = "healthy" | "warning" | "corrupted";

export type DiagnosticCode =
  | "corrupt_exif_header"
  | "missing_date"
  | "invalid_date"
  | "os_timestamp_mismatch"
  | "broken_orientation"
  | "takeout_json_available"
  | "video_container_issue"
  | "utc_timezone_mismatch"
  | "extension_mismatch";

export interface DiagnosticIssue {
  code: DiagnosticCode;
  severity: "error" | "warning" | "info";
  detail: string;
}

export type RecoverySource =
  | "takeout_json"
  | "filename"
  | "folder_name"
  | "oldest_valid_tag"
  | "os_file_date"
  | "none";

export interface GpsCoords {
  lat: number;
  lng: number;
}

export interface MediaFile {
  id: string;
  path: string;
  file_name: string;
  folder_name: string;
  extension: string;
  actual_extension: string | null;
  media_type: "image" | "video";
  size_bytes: number;
  health: HealthStatus;
  issues: DiagnosticIssue[];
  date_original: string | null;
  date_create: string | null;
  os_created: string | null;
  os_modified: string | null;
  suggested_date: string | null;
  suggested_source: RecoverySource;
  takeout_json_path: string | null;
  camera_make: string | null;
  camera_model: string | null;
  orientation: number | null;
  description: string | null;
  copyright: string | null;
  gps: GpsCoords | null;
  suggested_gps: GpsCoords | null;
  exif_warning: string | null;
  raw_tags: Record<string, string>;
}

export interface TagDiff {
  tag: string;
  before: string;
  after: string;
}

export interface RepairOperation {
  file_path: string;
  file_name: string;
  media_type: "image" | "video";
  new_date: string | null;
  date_source: string | null;
  rebuild_exif: boolean;
  strip_corrupt_icc: boolean;
  strip_broken_motion_photo: boolean;
  target_extension: string | null;
  remux_video: boolean;
  sync_os_dates: boolean;
  shift_seconds: number;
  orientation: number | null;
  gps: GpsCoords | null;
  camera_make: string | null;
  camera_model: string | null;
  description: string | null;
  copyright: string | null;
  tags_preview: TagDiff[];
}

export interface SmartRuleConfig {
  use_takeout_json: boolean;
  use_filename: boolean;
  use_folder_name: boolean;
  use_oldest_valid: boolean;
  rebuild_corrupt_exif: boolean;
  fix_extension_mismatch: boolean;
  remux_problem_videos: boolean;
  sync_os_dates: boolean;
  custom_regex: string | null;
}

export interface ApplyOptions {
  create_backup: boolean;
  backup_location: "same_folder" | "app_data";
  backup_dir: string | null;
  sync_os_dates: boolean;
  summary: string | null;
}

export interface FileError {
  file_path: string;
  file_name: string;
  error: string;
}

export interface ApplyResult {
  session_id: string;
  succeeded: number;
  failed: FileError[];
  backup_count: number;
  backup_folder: string | null;
  repaired_files: string[];
}

export interface UndoSession {
  id: string;
  created_at: string;
  summary: string;
  file_count: number;
  rolled_back: boolean;
  backup_bytes: number;
  backup_folder: string | null;
  has_backups: boolean;
}

export interface RollbackResult {
  session_id: string;
  restored: number;
  failed: FileError[];
}

export interface EngineStatus {
  exiftool_found: boolean;
  exiftool_version: string | null;
  exiftool_path: string | null;
  ffmpeg_found: boolean;
  ffmpeg_version: string | null;
  ffprobe_found: boolean;
  vision_ready: boolean;
}

export interface ProgressEvent {
  stage: "scan" | "apply" | "rotate_scan" | "rotate_apply";
  current: number;
  total: number;
  current_file: string;
}

export interface OrientationSuggestion {
  file_path: string;
  file_name: string;
  current_exif_orientation: number | null;
  exif_bake_cw: number;
  ai_correction_cw: number;
  ai_confidence: number;
  total_pixel_rotate_cw: number;
  source: "ai_vision" | "exif_bake" | "none";
}

export interface RotateTask {
  file_path: string;
  file_name: string;
  pixel_rotate_cw: number;
}

export type HealthFilter =
  | "all"
  | "issues"
  | "corrupted"
  | "missing_or_invalid_date"
  | "os_mismatch"
  | "takeout"
  | "video"
  | "healthy";
