import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { Dict } from "../i18n/id";
import { fmt } from "../i18n";
import { previewSmartRepair } from "../lib/api";
import type {
  ApplyOptions,
  GpsCoords,
  MediaFile,
  ProgressEvent,
  RepairOperation,
  SmartRuleConfig,
  TagDiff,
} from "../types/metadata";
import { ChevronDownIcon, CloseIcon, PinIcon, SearchIcon, ShieldIcon } from "./Icons";
import { ExifDateTimeInput } from "./ExifDateTimeInput";

export type BatchModalMode = "smart" | "timeshift" | "batch_edit" | "diff" | null;

const RULES_STORAGE_KEY = "ms-mc-smart-rules-v2";
const BACKUP_LOC_KEY = "ms-mc-backup-location";
const DIFF_PAGE_SIZE = 40;

function shiftExifDateLocal(dateStr: string, shiftSeconds: number): string | null {
  const m = dateStr
    .trim()
    .match(/^(\d{4})[:\-/](\d{2})[:\-/](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const [, y, mo, d, h = "12", mi = "00", s = "00"] = m;
  if (y === "0000" || mo === "00" || d === "00") return null;
  const dt = new Date(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(h),
    Number(mi),
    Number(s)
  );
  if (Number.isNaN(dt.getTime())) return null;
  dt.setSeconds(dt.getSeconds() + shiftSeconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}:${pad(dt.getMonth() + 1)}:${pad(dt.getDate())} ${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`;
}

function loadSavedRules(ffmpegAvailable: boolean): SmartRuleConfig {
  const defaults: SmartRuleConfig = {
    use_takeout_json: true,
    use_filename: true,
    use_folder_name: true,
    use_oldest_valid: true,
    rebuild_corrupt_exif: true,
    fix_extension_mismatch: true,
    remux_problem_videos: ffmpegAvailable,
    sync_os_dates: true,
    custom_regex: "",
  };
  try {
    const raw = localStorage.getItem(RULES_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SmartRuleConfig>;
    return {
      ...defaults,
      ...parsed,
      remux_problem_videos: ffmpegAvailable
        ? parsed.remux_problem_videos ?? true
        : false,
    };
  } catch {
    return defaults;
  }
}

interface BatchModalProps {
  t: Dict;
  mode: BatchModalMode;
  targetFiles: MediaFile[];
  initialOps?: RepairOperation[];
  ffmpegAvailable: boolean;
  isApplying: boolean;
  applyProgress: ProgressEvent | null;
  onClose: () => void;
  onOpenGpsPicker: (current: GpsCoords | null, onPicked: (coords: GpsCoords) => void) => void;
  onApply: (ops: RepairOperation[], options: ApplyOptions) => Promise<void>;
}

export const BatchModal: React.FC<BatchModalProps> = ({
  t,
  mode,
  targetFiles,
  initialOps,
  ffmpegAvailable,
  isApplying,
  applyProgress,
  onClose,
  onOpenGpsPicker,
  onApply,
}) => {
  const [step, setStep] = useState<"config" | "diff">("diff");
  const [plannedOps, setPlannedOps] = useState<RepairOperation[]>([]);
  const [generating, setGenerating] = useState(false);
  const [rulesDrawerOpen, setRulesDrawerOpen] = useState(false);
  const [diffSearch, setDiffSearch] = useState("");
  const [diffLimit, setDiffLimit] = useState(DIFF_PAGE_SIZE);

  // Smart Repair Rules (persisted, enabled by default)
  const [rules, setRules] = useState<SmartRuleConfig>(() => loadSavedRules(ffmpegAvailable));

  useEffect(() => {
    setRules(loadSavedRules(ffmpegAvailable));
  }, [ffmpegAvailable]);

  const updateRule = <K extends keyof SmartRuleConfig>(key: K, val: SmartRuleConfig[K]) => {
    setRules((prev) => {
      const next = { ...prev, [key]: val };
      try {
        localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  };

  // Time Shift State
  const [shiftDir, setShiftDir] = useState<1 | -1>(1);
  const [shiftDays, setShiftDays] = useState(0);
  const [shiftHours, setShiftHours] = useState(7);
  const [shiftMinutes, setShiftMinutes] = useState(0);

  // Batch Edit State
  const [batchDate, setBatchDate] = useState("");
  const [batchOrient, setBatchOrient] = useState("");
  const [batchMake, setBatchMake] = useState("");
  const [batchModel, setBatchModel] = useState("");
  const [batchDesc, setBatchDesc] = useState("");
  const [batchCopy, setBatchCopy] = useState("");
  const [batchGps, setBatchGps] = useState<GpsCoords | null>(null);
  const [batchRebuild, setBatchRebuild] = useState(false);
  const [batchRemux, setBatchRemux] = useState(false);

  // Safety Options (persisted backup location, default: same_folder)
  const [createBackup, setCreateBackup] = useState(true);
  const [backupLocation, setBackupLocation] = useState<"same_folder" | "app_data">(() => {
    const saved = localStorage.getItem(BACKUP_LOC_KEY);
    return saved === "app_data" ? "app_data" : "same_folder";
  });
  const [syncOsGlobal, setSyncOsGlobal] = useState(true);

  useEffect(() => {
    localStorage.setItem(BACKUP_LOC_KEY, backupLocation);
  }, [backupLocation]);

  const runSmartPreview = useCallback(
    async (activeRules: SmartRuleConfig) => {
      setGenerating(true);
      try {
        const ops = await previewSmartRepair(targetFiles, {
          ...activeRules,
          custom_regex: activeRules.custom_regex?.trim()
            ? activeRules.custom_regex.trim()
            : null,
        });
        setPlannedOps(ops);
      } finally {
        setGenerating(false);
      }
    },
    [targetFiles]
  );

  // When opening modal: "smart" jumps DIRECTLY to Dry-Run Diff Preview with smart defaults!
  useEffect(() => {
    if (!mode) return;
    setRulesDrawerOpen(false);
    setDiffSearch("");
    setDiffLimit(DIFF_PAGE_SIZE);
    if (mode === "diff" && initialOps) {
      setPlannedOps(initialOps);
      setStep("diff");
    } else if (mode === "smart") {
      setStep("diff");
      runSmartPreview(rules);
    } else {
      setPlannedOps([]);
      setStep("config");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, initialOps]);

  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isApplying) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, isApplying, onClose]);

  const filteredDiffOps = useMemo(() => {
    const q = diffSearch.trim().toLowerCase();
    if (!q) return plannedOps;
    return plannedOps.filter(
      (op) =>
        op.file_name.toLowerCase().includes(q) ||
        op.tags_preview.some(
          (d) =>
            d.tag.toLowerCase().includes(q) ||
            d.after.toLowerCase().includes(q) ||
            d.before.toLowerCase().includes(q)
        )
    );
  }, [plannedOps, diffSearch]);

  if (!mode) return null;

  const handleGenerateTimeShift = () => {
    const totalSeconds =
      shiftDir * (shiftDays * 86400 + shiftHours * 3600 + shiftMinutes * 60);
    if (totalSeconds === 0) return;
    const ops: RepairOperation[] = [];
    for (const f of targetFiles) {
      const baseDate = f.date_original ?? f.date_create ?? f.os_modified;
      if (!baseDate) continue;
      const shifted = shiftExifDateLocal(baseDate, totalSeconds);
      if (!shifted) continue;
      const diffs: TagDiff[] = [
        {
          tag: f.media_type === "video" ? "QuickTime:CreateDate" : "EXIF:DateTimeOriginal",
          before: baseDate,
          after: shifted,
        },
      ];
      if (syncOsGlobal) {
        diffs.push({
          tag: "OS Created / Modified",
          before: f.os_modified ?? "(unknown)",
          after: shifted,
        });
      }
      ops.push({
        file_path: f.path,
        file_name: f.file_name,
        media_type: f.media_type,
        new_date: shifted,
        date_source: "time_shift",
        rebuild_exif: false,
        strip_corrupt_icc: false,
        strip_broken_motion_photo: false,
        target_extension: null,
        remux_video: false,
        sync_os_dates: syncOsGlobal,
        shift_seconds: totalSeconds,
        orientation: null,
        gps: null,
        camera_make: null,
        camera_model: null,
        description: null,
        copyright: null,
        tags_preview: diffs,
      });
    }
    setPlannedOps(ops);
    setDiffSearch("");
    setDiffLimit(DIFF_PAGE_SIZE);
    setStep("diff");
  };

  const handleGenerateBatchEdit = () => {
    const ops: RepairOperation[] = [];
    for (const f of targetFiles) {
      const diffs: TagDiff[] = [];
      const nd = batchDate.trim() || null;
      const orient = batchOrient && f.media_type === "image" ? Number(batchOrient) : null;
      const rebuild = batchRebuild && f.media_type === "image";
      const remux = batchRemux && f.media_type === "video" && ffmpegAvailable;

      if (rebuild) {
        diffs.push({
          tag: "EXIF Structure",
          before: f.exif_warning ?? "Existing",
          after: "Rebuild clean EXIF (lossless)",
        });
      }
      if (remux) {
        diffs.push({
          tag: "Video Container",
          before: "Existing",
          after: "FFmpeg lossless remux (-c copy)",
        });
      }
      if (nd) {
        diffs.push({
          tag: f.media_type === "video" ? "QuickTime:CreateDate" : "EXIF:DateTimeOriginal",
          before: f.date_original ?? f.date_create ?? "(empty)",
          after: nd,
        });
      }
      if (orient) {
        diffs.push({
          tag: "EXIF:Orientation",
          before: f.orientation ? String(f.orientation) : "(empty)",
          after: String(orient),
        });
      }
      if (batchGps) {
        diffs.push({
          tag: "GPS Coordinates",
          before: f.gps ? `${f.gps.lat.toFixed(5)}, ${f.gps.lng.toFixed(5)}` : "(empty)",
          after: `${batchGps.lat.toFixed(5)}, ${batchGps.lng.toFixed(5)}`,
        });
      }
      if (batchMake.trim()) {
        diffs.push({ tag: "Make", before: f.camera_make ?? "(empty)", after: batchMake.trim() });
      }
      if (batchModel.trim()) {
        diffs.push({ tag: "Model", before: f.camera_model ?? "(empty)", after: batchModel.trim() });
      }
      if (batchDesc.trim()) {
        diffs.push({
          tag: "Description",
          before: f.description ?? "(empty)",
          after: batchDesc.trim(),
        });
      }
      if (batchCopy.trim()) {
        diffs.push({
          tag: "Copyright",
          before: f.copyright ?? "(empty)",
          after: batchCopy.trim(),
        });
      }

      if (diffs.length > 0) {
        ops.push({
          file_path: f.path,
          file_name: f.file_name,
          media_type: f.media_type,
          new_date: nd,
          date_source: nd ? "batch_edit" : null,
          rebuild_exif: rebuild,
          strip_corrupt_icc: false,
          strip_broken_motion_photo: false,
          target_extension: null,
          remux_video: remux,
          sync_os_dates: syncOsGlobal && Boolean(nd),
          shift_seconds: 0,
          orientation: orient,
          gps: batchGps,
          camera_make: batchMake.trim() || null,
          camera_model: batchModel.trim() || null,
          description: batchDesc.trim() || null,
          copyright: batchCopy.trim() || null,
          tags_preview: diffs,
        });
      }
    }
    setPlannedOps(ops);
    setStep("diff");
  };

  const handleConfirmApply = async () => {
    const labelMap: Record<Exclude<BatchModalMode, null>, string> = {
      smart: t.modals.smartTitle,
      timeshift: t.modals.timeShiftTitle,
      batch_edit: t.modals.batchEditTitle,
      diff: "Manual Edit",
    };
    await onApply(plannedOps, {
      create_backup: createBackup,
      backup_location: backupLocation,
      backup_dir: null,
      sync_os_dates: syncOsGlobal,
      summary: `${labelMap[mode]} (${plannedOps.length} files)`,
    });
  };

  const title =
    step === "diff"
      ? t.modals.diffTitle
      : mode === "timeshift"
      ? t.modals.timeShiftTitle
      : t.modals.batchEditTitle;

  const subtitle =
    step === "diff"
      ? fmt(t.modals.diffSubtitle, { count: plannedOps.length })
      : mode === "timeshift"
      ? fmt(t.modals.timeShiftSubtitle, { count: targetFiles.length })
      : fmt(t.modals.batchEditSubtitle, { count: targetFiles.length });

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-modal-title"
      onClick={() => {
        if (!isApplying) onClose();
      }}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-paper-300 bg-white shadow-xl dark:border-darkroom-700 dark:bg-darkroom-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-paper-300 px-5 py-3.5 dark:border-darkroom-700">
          <div>
            <h2
              id="batch-modal-title"
              className="text-sm font-semibold text-[#1C1B18] dark:text-[#F2EFE9]"
            >
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-[#57534E] dark:text-[#B5AFA6]">{subtitle}</p>
          </div>
          <button
            type="button"
            disabled={isApplying}
            onClick={onClose}
            aria-label={t.modals.close}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#57534E] hover:bg-paper-200 hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:bg-darkroom-800 dark:hover:text-[#F2EFE9]"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {step === "config" && mode === "timeshift" && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {[
                  { label: t.modals.presetWib, dir: 1 as const, h: 7 },
                  { label: t.modals.presetWita, dir: 1 as const, h: 8 },
                  { label: t.modals.presetWit, dir: 1 as const, h: 9 },
                  { label: t.modals.presetMinus7, dir: -1 as const, h: 7 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setShiftDir(preset.dir);
                      setShiftDays(0);
                      setShiftHours(preset.h);
                      setShiftMinutes(0);
                    }}
                    className="rounded-md border border-paper-300 bg-paper-50 px-3 py-1.5 font-mono text-xs text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label
                    htmlFor="shift-dir"
                    className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
                  >
                    {t.modals.shiftDirection}
                  </label>
                  <select
                    id="shift-dir"
                    value={shiftDir}
                    onChange={(e) => setShiftDir(Number(e.target.value) as 1 | -1)}
                    className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                  >
                    <option value={1}>{t.modals.shiftForward}</option>
                    <option value={-1}>{t.modals.shiftBackward}</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="shift-days"
                    className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
                  >
                    {t.modals.shiftDays}
                  </label>
                  <input
                    id="shift-days"
                    type="number"
                    min={0}
                    value={shiftDays}
                    onChange={(e) => setShiftDays(Math.max(0, Number(e.target.value)))}
                    className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 font-mono text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="shift-hours"
                    className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
                  >
                    {t.modals.shiftHours}
                  </label>
                  <input
                    id="shift-hours"
                    type="number"
                    min={0}
                    value={shiftHours}
                    onChange={(e) => setShiftHours(Math.max(0, Number(e.target.value)))}
                    className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 font-mono text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="shift-mins"
                    className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
                  >
                    {t.modals.shiftMinutes}
                  </label>
                  <input
                    id="shift-mins"
                    type="number"
                    min={0}
                    value={shiftMinutes}
                    onChange={(e) => setShiftMinutes(Math.max(0, Number(e.target.value)))}
                    className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 font-mono text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                  />
                </div>
              </div>
            </div>
          )}

          {step === "config" && mode === "batch_edit" && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <ExifDateTimeInput
                  id="batch-date"
                  label={t.inspector.fields.captureDate}
                  value={batchDate}
                  onChange={setBatchDate}
                  clearLabel={t.inspector.fields.clearGps}
                />
                <div>
                  <label
                    htmlFor="batch-orient"
                    className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
                  >
                    {t.inspector.fields.orientation}
                  </label>
                  <select
                    id="batch-orient"
                    value={batchOrient}
                    onChange={(e) => setBatchOrient(e.target.value)}
                    className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                  >
                    <option value="">{t.inspector.orientations.keep}</option>
                    <option value="1">{t.inspector.orientations.normal}</option>
                    <option value="6">{t.inspector.orientations.rotate90}</option>
                    <option value="3">{t.inspector.orientations.rotate180}</option>
                    <option value="8">{t.inspector.orientations.rotate270}</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="batch-make"
                    className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
                  >
                    {t.inspector.fields.cameraMake}
                  </label>
                  <input
                    id="batch-make"
                    type="text"
                    value={batchMake}
                    onChange={(e) => setBatchMake(e.target.value)}
                    className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="batch-model"
                    className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
                  >
                    {t.inspector.fields.cameraModel}
                  </label>
                  <input
                    id="batch-model"
                    type="text"
                    value={batchModel}
                    onChange={(e) => setBatchModel(e.target.value)}
                    className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                  />
                </div>
              </div>

              <div>
                <span className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]">
                  {t.inspector.fields.gpsCoords}
                </span>
                <div className="flex items-center gap-2">
                  <div className="flex h-9 flex-1 items-center rounded-md border border-paper-300 bg-paper-50 px-2.5 font-mono text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]">
                    {batchGps
                      ? `${batchGps.lat.toFixed(5)}, ${batchGps.lng.toFixed(5)}`
                      : "-"}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenGpsPicker(batchGps, (c) => setBatchGps(c))}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-paper-300 bg-paper-50 px-3 text-xs font-medium text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
                  >
                    <PinIcon size={14} />
                    <span>{t.inspector.fields.pickOnMap}</span>
                  </button>
                  {batchGps && (
                    <button
                      type="button"
                      onClick={() => setBatchGps(null)}
                      className="h-9 rounded-md border border-paper-300 px-2.5 text-xs text-[#57534E] hover:bg-paper-200 dark:border-darkroom-700 dark:text-[#B5AFA6]"
                    >
                      {t.inspector.fields.clearGps}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="batch-desc"
                    className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
                  >
                    {t.inspector.fields.description}
                  </label>
                  <input
                    id="batch-desc"
                    type="text"
                    value={batchDesc}
                    onChange={(e) => setBatchDesc(e.target.value)}
                    className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="batch-copy"
                    className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
                  >
                    {t.inspector.fields.copyright}
                  </label>
                  <input
                    id="batch-copy"
                    type="text"
                    value={batchCopy}
                    onChange={(e) => setBatchCopy(e.target.value)}
                    className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="flex items-center gap-2 text-[#1C1B18] dark:text-[#F2EFE9]">
                  <input
                    type="checkbox"
                    checked={batchRebuild}
                    onChange={(e) => setBatchRebuild(e.target.checked)}
                    className="h-4 w-4 accent-[#9A4206] dark:accent-safelight-400"
                  />
                  <span>{t.inspector.fields.rebuildExif}</span>
                </label>
                <label className="flex items-center gap-2 text-[#1C1B18] dark:text-[#F2EFE9]">
                  <input
                    type="checkbox"
                    checked={batchRemux}
                    disabled={!ffmpegAvailable}
                    onChange={(e) => setBatchRemux(e.target.checked)}
                    className="h-4 w-4 accent-[#9A4206] dark:accent-safelight-400"
                  />
                  <span>{t.inspector.fields.remuxVideo}</span>
                </label>
              </div>
            </div>
          )}

          {step === "diff" && (
            <div className="space-y-4">
              {/* Collapsible Optional Smart Rules Panel (only in smart mode) */}
              {mode === "smart" && (
                <div className="rounded-md border border-paper-300 bg-paper-50 dark:border-darkroom-700 dark:bg-darkroom-800/60">
                  <button
                    type="button"
                    aria-expanded={rulesDrawerOpen}
                    onClick={() => setRulesDrawerOpen((o) => !o)}
                    className="flex h-10 w-full items-center justify-between px-3.5 text-left text-xs font-semibold text-[#1C1B18] hover:bg-paper-100 dark:text-[#F2EFE9] dark:hover:bg-darkroom-800"
                  >
                    <span>{t.modals.toggleRules}</span>
                    <ChevronDownIcon
                      size={14}
                      className={`transition-transform ${rulesDrawerOpen ? "rotate-180" : ""}`}
                    />
                  </button>

                  {rulesDrawerOpen && (
                    <div className="space-y-2.5 border-t border-paper-300 p-3.5 dark:border-darkroom-700">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {(
                          [
                            ["use_takeout_json", t.modals.rules.useTakeout],
                            ["use_filename", t.modals.rules.useFilename],
                            ["use_folder_name", t.modals.rules.useFolder],
                            ["use_oldest_valid", t.modals.rules.useOldest],
                            ["rebuild_corrupt_exif", t.modals.rules.rebuildExif],
                            ["fix_extension_mismatch", t.modals.rules.fixExtension],
                            ["sync_os_dates", t.modals.rules.syncOs],
                          ] as const
                        ).map(([key, label]) => (
                          <label
                            key={key}
                            className="flex items-start gap-2 rounded border border-paper-200 bg-white p-2 text-[11px] text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-900 dark:text-[#F2EFE9]"
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(rules[key])}
                              onChange={(e) => updateRule(key, e.target.checked)}
                              className="mt-0.5 h-3.5 w-3.5 accent-[#9A4206] dark:accent-safelight-400"
                            />
                            <span>{label}</span>
                          </label>
                        ))}

                        <label className="flex items-start gap-2 rounded border border-paper-200 bg-white p-2 text-[11px] text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-900 dark:text-[#F2EFE9]">
                          <input
                            type="checkbox"
                            checked={rules.remux_problem_videos && ffmpegAvailable}
                            disabled={!ffmpegAvailable}
                            onChange={(e) =>
                              updateRule("remux_problem_videos", e.target.checked)
                            }
                            className="mt-0.5 h-3.5 w-3.5 accent-[#9A4206] dark:accent-safelight-400"
                          />
                          <span>{t.modals.rules.remuxVideo}</span>
                        </label>
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                        <div className="flex-1">
                          <label
                            htmlFor="custom-regex"
                            className="mb-1 block text-[11px] font-medium text-[#57534E] dark:text-[#B5AFA6]"
                          >
                            {t.modals.rules.customRegex}
                          </label>
                          <input
                            id="custom-regex"
                            type="text"
                            value={rules.custom_regex ?? ""}
                            onChange={(e) => updateRule("custom_regex", e.target.value)}
                            placeholder={t.modals.rules.customRegexPlaceholder}
                            className="h-8 w-full rounded border border-paper-300 bg-white px-2.5 font-mono text-[11px] text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-900 dark:text-[#F2EFE9]"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={generating}
                          onClick={() => runSmartPreview(rules)}
                          className="h-8 shrink-0 rounded bg-[#9A4206] px-3 text-[11px] font-semibold text-white hover:bg-[#7C3505] disabled:opacity-50 dark:bg-safelight-400 dark:text-[#121110] dark:hover:bg-safelight-300"
                        >
                          {t.modals.refreshPreview}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {generating ? (
                <div className="rounded-md border border-paper-300 bg-paper-50 p-6 text-center text-[#57534E] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#B5AFA6]">
                  {t.modals.computingDiff}
                </div>
              ) : plannedOps.length === 0 ? (
                <div className="rounded-md border border-paper-300 bg-paper-50 p-6 text-center text-[#57534E] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#B5AFA6]">
                  {t.modals.noChangesPlanned}
                </div>
              ) : (
                <>
                  {/* Safety Options */}
                  <div className="rounded-md border border-[#15803D]/40 bg-green-50/70 p-3.5 dark:border-[#4ADE80]/40 dark:bg-green-950/30">
                    <div className="mb-2 flex items-center gap-1.5 font-semibold text-[#15803D] dark:text-[#4ADE80]">
                      <ShieldIcon size={15} />
                      <span>{t.modals.safetySection}</span>
                    </div>
                    <div className="space-y-2.5">
                      <label className="flex items-start gap-2 text-[#1C1B18] dark:text-[#F2EFE9]">
                        <input
                          type="checkbox"
                          checked={createBackup}
                          onChange={(e) => setCreateBackup(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-[#9A4206] dark:accent-safelight-400"
                        />
                        <span className="font-medium">{t.modals.createBackup}</span>
                      </label>

                      {createBackup && (
                        <div className="ml-6 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          <label
                            className={`flex items-center gap-2 rounded border px-2.5 py-2 text-[11px] transition-colors ${
                              backupLocation === "same_folder"
                                ? "border-[#9A4206] bg-white font-semibold text-[#1C1B18] dark:border-safelight-400 dark:bg-darkroom-900 dark:text-[#F2EFE9]"
                                : "border-paper-300 bg-paper-50 text-[#57534E] dark:border-darkroom-700 dark:bg-darkroom-900/50 dark:text-[#B5AFA6]"
                            }`}
                          >
                            <input
                              type="radio"
                              name="backup-location"
                              checked={backupLocation === "same_folder"}
                              onChange={() => setBackupLocation("same_folder")}
                              className="accent-[#9A4206] dark:accent-safelight-400"
                            />
                            <span>{t.modals.backupSameFolder}</span>
                          </label>
                          <label
                            className={`flex items-center gap-2 rounded border px-2.5 py-2 text-[11px] transition-colors ${
                              backupLocation === "app_data"
                                ? "border-[#9A4206] bg-white font-semibold text-[#1C1B18] dark:border-safelight-400 dark:bg-darkroom-900 dark:text-[#F2EFE9]"
                                : "border-paper-300 bg-paper-50 text-[#57534E] dark:border-darkroom-700 dark:bg-darkroom-900/50 dark:text-[#B5AFA6]"
                            }`}
                          >
                            <input
                              type="radio"
                              name="backup-location"
                              checked={backupLocation === "app_data"}
                              onChange={() => setBackupLocation("app_data")}
                              className="accent-[#9A4206] dark:accent-safelight-400"
                            />
                            <span>{t.modals.backupAppData}</span>
                          </label>
                        </div>
                      )}

                      <label className="flex items-start gap-2 text-[#1C1B18] dark:text-[#F2EFE9]">
                        <input
                          type="checkbox"
                          checked={syncOsGlobal}
                          onChange={(e) => setSyncOsGlobal(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-[#9A4206] dark:accent-safelight-400"
                        />
                        <span>{t.modals.syncOsGlobal}</span>
                      </label>
                    </div>
                  </div>

                  {/* Optional Search inside large Diff previews */}
                  {plannedOps.length > 10 && (
                    <div className="relative">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#57534E] dark:text-[#B5AFA6]">
                        <SearchIcon size={14} />
                      </span>
                      <input
                        type="search"
                        value={diffSearch}
                        onChange={(e) => {
                          setDiffSearch(e.target.value);
                          setDiffLimit(DIFF_PAGE_SIZE);
                        }}
                        placeholder={t.modals.filterDiffPlaceholder}
                        aria-label={t.modals.filterDiffPlaceholder}
                        className="h-8 w-full rounded-md border border-paper-300 bg-paper-50 pl-8 pr-3 text-xs text-[#1C1B18] placeholder:text-[#57534E] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:placeholder:text-[#B5AFA6]"
                      />
                    </div>
                  )}

                  {/* Paginated Diff List */}
                  <div className="space-y-2.5">
                    {filteredDiffOps.slice(0, diffLimit).map((op) => (
                      <div
                        key={op.file_path}
                        className="overflow-hidden rounded-md border border-paper-300 dark:border-darkroom-700"
                      >
                        <div className="flex items-center justify-between bg-paper-100 px-3 py-1.5 dark:bg-darkroom-800">
                          <span className="truncate font-semibold text-[#1C1B18] dark:text-[#F2EFE9]">
                            {op.file_name}
                          </span>
                          <span className="font-mono text-[10px] uppercase text-[#57534E] dark:text-[#B5AFA6]">
                            {op.media_type}
                          </span>
                        </div>
                        <table className="w-full border-collapse text-[11px]">
                          <thead>
                            <tr className="border-b border-paper-200 bg-paper-50 text-left text-[#57534E] dark:border-darkroom-800 dark:bg-darkroom-900 dark:text-[#B5AFA6]">
                              <th className="w-1/3 px-3 py-1 font-medium">{t.modals.tagColumn}</th>
                              <th className="w-1/3 px-3 py-1 font-medium">{t.modals.beforeColumn}</th>
                              <th className="w-1/3 px-3 py-1 font-medium">{t.modals.afterColumn}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-paper-200 dark:divide-darkroom-800">
                            {op.tags_preview.map((d, idx) => (
                              <tr key={`${d.tag}-${idx}`}>
                                <td className="px-3 py-1.5 font-mono text-[#57534E] dark:text-[#B5AFA6]">
                                  {d.tag}
                                </td>
                                <td className="px-3 py-1.5 font-mono text-[#B91C1C] dark:text-[#FCA5A5]">
                                  {d.before}
                                </td>
                                <td className="px-3 py-1.5 font-mono font-semibold text-[#15803D] dark:text-[#4ADE80]">
                                  {d.after}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))}

                    {filteredDiffOps.length > diffLimit && (
                      <button
                        type="button"
                        onClick={() => setDiffLimit((n) => n + DIFF_PAGE_SIZE)}
                        className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 text-xs font-medium text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
                      >
                        {fmt(t.modals.showMoreDiff, {
                          next: Math.min(DIFF_PAGE_SIZE, filteredDiffOps.length - diffLimit),
                          remaining: filteredDiffOps.length - diffLimit,
                        })}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Live Apply Progress Bar */}
        {isApplying && applyProgress && applyProgress.total > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="border-t border-paper-300 bg-amber-50/70 px-5 py-2.5 dark:border-darkroom-700 dark:bg-darkroom-800"
          >
            <div className="mb-1 flex items-center justify-between font-mono text-[11px] tabular-nums text-[#1C1B18] dark:text-[#F2EFE9]">
              <span>
                {fmt(t.workspace.progressCount, {
                  current: applyProgress.current,
                  total: applyProgress.total,
                  percent: Math.round((applyProgress.current / applyProgress.total) * 100),
                })}
              </span>
              {applyProgress.current_file && (
                <span className="max-w-[55%] truncate text-[#57534E] dark:text-[#B5AFA6]">
                  {applyProgress.current_file}
                </span>
              )}
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-paper-200 dark:bg-darkroom-950">
              <div
                className="h-full bg-[#9A4206] transition-[width] duration-150 dark:bg-safelight-400"
                style={{
                  width: `${Math.round((applyProgress.current / applyProgress.total) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-paper-300 bg-paper-50 px-5 py-3 dark:border-darkroom-700 dark:bg-darkroom-950">
          <div>
            {step === "diff" && mode !== "diff" && mode !== "smart" && (
              <button
                type="button"
                disabled={isApplying}
                onClick={() => setStep("config")}
                className="h-9 rounded-md border border-paper-300 bg-white px-3.5 text-xs font-medium text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
              >
                {t.modals.back}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isApplying}
              onClick={onClose}
              className="h-9 rounded-md border border-paper-300 bg-white px-3.5 text-xs font-medium text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
            >
              {t.modals.cancel}
            </button>

            {step === "config" ? (
              <button
                type="button"
                disabled={generating}
                onClick={
                  mode === "timeshift" ? handleGenerateTimeShift : handleGenerateBatchEdit
                }
                className="h-9 rounded-md bg-[#9A4206] px-4 text-xs font-semibold text-white hover:bg-[#7C3505] disabled:opacity-50 dark:bg-safelight-400 dark:text-[#121110] dark:hover:bg-safelight-300"
              >
                {t.modals.generatePreview}
              </button>
            ) : (
              <button
                type="button"
                disabled={isApplying || generating || plannedOps.length === 0}
                onClick={handleConfirmApply}
                className="h-9 rounded-md bg-[#9A4206] px-4 text-xs font-semibold text-white hover:bg-[#7C3505] disabled:opacity-40 dark:bg-safelight-400 dark:text-[#121110] dark:hover:bg-safelight-300"
              >
                {isApplying ? t.modals.applying : t.modals.applyNow}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
