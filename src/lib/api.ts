import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type {
  ApplyOptions,
  ApplyResult,
  EngineStatus,
  MediaFile,
  OrientationSuggestion,
  RepairOperation,
  RollbackResult,
  RotateTask,
  SmartRuleConfig,
  UndoSession,
} from "../types/metadata";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function mediaPreviewSrc(filePath: string, version?: number): string {
  if (isTauriRuntime()) {
    const base = convertFileSrc(filePath);
    if (version && version > 0) {
      return `${base}${base.includes("?") ? "&" : "?"}v=${version}`;
    }
    return base;
  }
  return "";
}

export async function pickFolder(): Promise<string[] | null> {
  if (!isTauriRuntime()) {
    throw new Error("Tauri desktop runtime is required to browse local folders.");
  }
  const selected = await open({
    directory: true,
    multiple: true,
    title: "Select photo/video folder",
  });
  if (!selected) return null;
  return Array.isArray(selected) ? selected : [selected];
}

export async function pickMediaFiles(): Promise<string[] | null> {
  if (!isTauriRuntime()) {
    throw new Error("Tauri desktop runtime is required to select local files.");
  }
  const selected = await open({
    directory: false,
    multiple: true,
    title: "Select photos or videos",
    filters: [
      {
        name: "Photos & Videos",
        extensions: [
          "jpg", "jpeg", "png", "gif", "webp", "tif", "tiff", "heic", "heif",
          "dng", "cr2", "cr3", "nef", "arw", "orf", "raf",
          "mp4", "mov", "m4v", "3gp", "avi", "mkv",
        ],
      },
    ],
  });
  if (!selected) return null;
  return Array.isArray(selected) ? selected : [selected];
}

export async function getEngineStatus(): Promise<EngineStatus> {
  if (!isTauriRuntime()) {
    return {
      exiftool_found: false,
      exiftool_version: null,
      exiftool_path: null,
      ffmpeg_found: false,
      ffmpeg_version: null,
      ffprobe_found: false,
      vision_ready: false,
    };
  }
  return invoke<EngineStatus>("get_engine_status");
}

export async function scanPaths(paths: string[], recursive: boolean): Promise<MediaFile[]> {
  return invoke<MediaFile[]>("scan_paths", { paths, recursive });
}

export async function cancelScan(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("cancel_scan");
}

export async function getMediaThumbnail(path: string): Promise<string> {
  return invoke<string>("get_media_thumbnail", { path });
}

export async function previewSmartRepair(
  files: MediaFile[],
  rules: SmartRuleConfig
): Promise<RepairOperation[]> {
  return invoke<RepairOperation[]>("preview_smart_repair", { files, rules });
}

export async function computeTimeShiftDate(
  dateStr: string,
  shiftSeconds: number
): Promise<string | null> {
  if (!isTauriRuntime()) {
    // Client-side exact fallback for preview mode
    const m = dateStr.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
    if (!m) return null;
    const d = new Date(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      Number(m[4]),
      Number(m[5]),
      Number(m[6])
    );
    d.setSeconds(d.getSeconds() + shiftSeconds);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}:${pad(d.getMonth() + 1)}:${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  return invoke<string | null>("compute_time_shift_date", {
    dateStr,
    shiftSeconds,
  });
}

export async function applyRepairs(
  operations: RepairOperation[],
  options: ApplyOptions
): Promise<ApplyResult> {
  return invoke<ApplyResult>("apply_repairs", { operations, options });
}

export async function analyzeOrientations(
  files: MediaFile[],
  useAiVision: boolean,
  confidenceThreshold: number
): Promise<OrientationSuggestion[]> {
  return invoke<OrientationSuggestion[]>("analyze_orientations", {
    files,
    useAiVision,
    confidenceThreshold,
  });
}

export async function applyRotations(
  tasks: RotateTask[],
  options: ApplyOptions
): Promise<ApplyResult> {
  return invoke<ApplyResult>("apply_rotations", { tasks, options });
}

export async function listUndoSessions(): Promise<UndoSession[]> {
  if (!isTauriRuntime()) return [];
  return invoke<UndoSession[]>("list_undo_sessions");
}

export async function rollbackSession(sessionId: string): Promise<RollbackResult> {
  return invoke<RollbackResult>("rollback_session", { sessionId });
}

export async function deleteSessionBackups(sessionId: string): Promise<number> {
  return invoke<number>("delete_session_backups", { sessionId });
}

export async function pickAuditCsvSavePath(): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw new Error("Tauri desktop runtime is required to export CSV.");
  }
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(
    now.getDate()
  ).padStart(2, "0")}`;
  return save({
    title: "Save Metadata Audit Report (CSV)",
    defaultPath: `ms-photomedic-audit-${stamp}.csv`,
    filters: [{ name: "CSV Spreadsheet", extensions: ["csv"] }],
  });
}

export async function exportAuditCsv(
  outputPath: string,
  files: MediaFile[]
): Promise<number> {
  return invoke<number>("export_audit_csv", { outputPath, files });
}

export async function revealInExplorer(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("reveal_in_explorer", { path });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
