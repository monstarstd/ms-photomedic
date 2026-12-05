import React, { useCallback, useEffect, useState } from "react";
import type { Dict } from "../i18n/id";
import { fmt } from "../i18n";
import { analyzeOrientations, cancelScan, mediaPreviewSrc } from "../lib/api";
import type {
  ApplyOptions,
  MediaFile,
  OrientationSuggestion,
  ProgressEvent,
  RotateTask,
} from "../types/metadata";
import { CloseIcon, RefreshIcon, RotateCwIcon, ShieldIcon } from "./Icons";

const BACKUP_LOC_KEY = "ms-mc-backup-location";

interface AutoRotateModalProps {
  t: Dict;
  open: boolean;
  targetFiles: MediaFile[];
  visionReady: boolean;
  isApplying: boolean;
  mediaVersion: number;
  rotateScanProgress: ProgressEvent | null;
  rotateApplyProgress: ProgressEvent | null;
  onClose: () => void;
  onApply: (tasks: RotateTask[], options: ApplyOptions) => Promise<void>;
}

export const AutoRotateModal: React.FC<AutoRotateModalProps> = ({
  t,
  open,
  targetFiles,
  visionReady,
  isApplying,
  mediaVersion,
  rotateScanProgress,
  rotateApplyProgress,
  onClose,
  onApply,
}) => {
  const [useAi, setUseAi] = useState(true);
  const [threshold, setThreshold] = useState(0.8);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<OrientationSuggestion[]>([]);
  const [checkedPaths, setCheckedPaths] = useState<Set<string>>(new Set());
  // User angle overrides in terms of ADDITIONAL visual CW degrees (0, 90, 180, 270)
  const [visualOverrides, setVisualOverrides] = useState<Record<string, number>>({});

  const [createBackup, setCreateBackup] = useState(true);
  const [backupLocation, setBackupLocation] = useState<"same_folder" | "app_data">(() => {
    const saved = localStorage.getItem(BACKUP_LOC_KEY);
    return saved === "app_data" ? "app_data" : "same_folder";
  });

  useEffect(() => {
    localStorage.setItem(BACKUP_LOC_KEY, backupLocation);
  }, [backupLocation]);

  const runAnalysis = useCallback(
    async (aiEnabled: boolean, conf: number) => {
      setScanning(true);
      setScanError(null);
      try {
        const res = await analyzeOrientations(
          targetFiles,
          aiEnabled && visionReady,
          conf
        );
        setSuggestions(res);
        setCheckedPaths(new Set(res.map((r) => r.file_path)));
        const overrides: Record<string, number> = {};
        for (const r of res) {
          overrides[r.file_path] = r.ai_correction_cw;
        }
        setVisualOverrides(overrides);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.includes("SCAN_CANCELLED")) {
          setScanError(msg);
        }
      } finally {
        setScanning(false);
      }
    },
    [targetFiles, visionReady]
  );

  useEffect(() => {
    if (!open) return;
    runAnalysis(useAi && visionReady, threshold);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isApplying && !scanning) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, isApplying, scanning, onClose]);

  if (!open) return null;

  const selectedTasks: RotateTask[] = suggestions
    .filter((s) => checkedPaths.has(s.file_path))
    .map((s) => {
      const visualCw = visualOverrides[s.file_path] ?? s.ai_correction_cw;
      const totalPixelCw = (s.exif_bake_cw + visualCw) % 360;
      return {
        file_path: s.file_path,
        file_name: s.file_name,
        pixel_rotate_cw: totalPixelCw,
        hasExifChange: s.exif_bake_cw !== 0,
      };
    })
    .filter((task) => task.pixel_rotate_cw !== 0 || task.hasExifChange)
    .map(({ file_path, file_name, pixel_rotate_cw }) => ({
      file_path,
      file_name,
      pixel_rotate_cw,
    }));

  const handleConfirm = async () => {
    if (selectedTasks.length === 0) return;
    await onApply(selectedTasks, {
      create_backup: createBackup,
      backup_location: backupLocation,
      backup_dir: null,
      sync_os_dates: false,
      summary: `Auto-Rotate (${selectedTasks.length} photos)`,
    });
  };

  const scanPct =
    rotateScanProgress && rotateScanProgress.total > 0
      ? Math.round((rotateScanProgress.current / rotateScanProgress.total) * 100)
      : 0;
  const applyPct =
    rotateApplyProgress && rotateApplyProgress.total > 0
      ? Math.round((rotateApplyProgress.current / rotateApplyProgress.total) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="autorotate-modal-title"
      onClick={() => {
        if (!isApplying && !scanning) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-paper-300 bg-white shadow-xl dark:border-darkroom-700 dark:bg-darkroom-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-paper-300 px-5 py-3.5 dark:border-darkroom-700">
          <div>
            <h2
              id="autorotate-modal-title"
              className="flex items-center gap-2 text-sm font-semibold text-[#1C1B18] dark:text-[#F2EFE9]"
            >
              <RotateCwIcon size={16} className="text-[#9A4206] dark:text-safelight-300" />
              <span>{t.autoRotate.title}</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#57534E] dark:text-[#B5AFA6]">
              {t.autoRotate.subtitle}
            </p>
          </div>
          <button
            type="button"
            disabled={isApplying}
            onClick={() => {
              if (scanning) cancelScan();
              onClose();
            }}
            aria-label={t.modals.close}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#57534E] hover:bg-paper-200 hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:bg-darkroom-800 dark:hover:text-[#F2EFE9]"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        {/* Settings Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-paper-300 bg-paper-50 px-5 py-2.5 text-xs dark:border-darkroom-700 dark:bg-darkroom-950">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-[#1C1B18] dark:text-[#F2EFE9]">
              <input
                type="checkbox"
                checked={useAi && visionReady}
                disabled={!visionReady || scanning || isApplying}
                onChange={(e) => setUseAi(e.target.checked)}
                className="h-4 w-4 accent-[#9A4206] dark:accent-safelight-400"
              />
              <span>{t.autoRotate.useAiToggle}</span>
            </label>

            {useAi && visionReady && (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="ai-threshold"
                  className="text-[11px] text-[#57534E] dark:text-[#B5AFA6]"
                >
                  {t.autoRotate.thresholdLabel}:
                </label>
                <select
                  id="ai-threshold"
                  disabled={scanning || isApplying}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                  className="h-7 rounded border border-paper-300 bg-white px-2 font-mono text-[11px] text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                >
                  <option value={0.7}>70%</option>
                  <option value={0.8}>80%</option>
                  <option value={0.9}>90%</option>
                </select>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={scanning || isApplying}
            onClick={() => runAnalysis(useAi && visionReady, threshold)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-paper-300 bg-white px-3 text-xs font-medium text-[#1C1B18] hover:bg-paper-200 disabled:opacity-40 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
          >
            <RefreshIcon size={14} />
            <span>{t.autoRotate.rescanAction}</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {!visionReady && (
            <div className="mb-3 rounded-md border border-amber-500/40 bg-amber-50 px-3 py-2 text-[11px] text-[#9A4206] dark:bg-amber-950/40 dark:text-safelight-300">
              {t.autoRotate.modelMissing}
            </div>
          )}

          {scanning ? (
            <div className="mx-auto my-8 max-w-md rounded-lg border border-paper-300 bg-paper-50 p-6 text-center dark:border-darkroom-700 dark:bg-darkroom-800">
              <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-paper-300 border-t-[#9A4206] dark:border-darkroom-700 dark:border-t-safelight-400" />
              <p className="font-semibold text-[#1C1B18] dark:text-[#F2EFE9]">
                {t.autoRotate.scanningTitle}
              </p>
              {rotateScanProgress && rotateScanProgress.total > 0 && (
                <div className="mt-4 space-y-1.5 text-left">
                  <p className="font-mono text-[11px] tabular-nums text-[#57534E] dark:text-[#B5AFA6]">
                    {fmt(t.workspace.progressCount, {
                      current: rotateScanProgress.current,
                      total: rotateScanProgress.total,
                      percent: scanPct,
                    })}
                  </p>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-paper-200 dark:bg-darkroom-950">
                    <div
                      className="h-full bg-[#9A4206] transition-[width] duration-150 dark:bg-safelight-400"
                      style={{ width: `${scanPct}%` }}
                    />
                  </div>
                  {rotateScanProgress.current_file && (
                    <p className="truncate font-mono text-[10px] text-[#57534E] dark:text-[#B5AFA6]">
                      {rotateScanProgress.current_file}
                    </p>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => cancelScan()}
                className="mt-4 h-8 rounded-md border border-[#B91C1C]/40 bg-white px-3.5 text-xs font-semibold text-[#B91C1C] hover:bg-red-50 dark:border-[#FCA5A5]/40 dark:bg-darkroom-900 dark:text-[#FCA5A5]"
              >
                {t.workspace.cancelScan}
              </button>
            </div>
          ) : scanError ? (
            <div className="rounded-md border border-[#B91C1C]/40 bg-red-50 p-4 font-mono text-xs text-[#B91C1C] dark:bg-red-950/30 dark:text-[#FCA5A5]">
              {scanError}
            </div>
          ) : suggestions.length === 0 ? (
            <div className="rounded-md border border-paper-300 bg-paper-50 p-8 text-center text-[#57534E] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#B5AFA6]">
              {t.autoRotate.noRotationNeeded}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Safety Options */}
              <div className="rounded-md border border-[#15803D]/40 bg-green-50/70 p-3 dark:border-[#4ADE80]/40 dark:bg-green-950/30">
                <div className="mb-2 flex items-center gap-1.5 font-semibold text-[#15803D] dark:text-[#4ADE80]">
                  <ShieldIcon size={15} />
                  <span>{t.modals.safetySection}</span>
                </div>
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
                  <div className="ml-6 mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <label
                      className={`flex items-center gap-2 rounded border px-2.5 py-1.5 text-[11px] ${
                        backupLocation === "same_folder"
                          ? "border-[#9A4206] bg-white font-semibold text-[#1C1B18] dark:border-safelight-400 dark:bg-darkroom-900 dark:text-[#F2EFE9]"
                          : "border-paper-300 bg-paper-50 text-[#57534E] dark:border-darkroom-700 dark:bg-darkroom-900/50 dark:text-[#B5AFA6]"
                      }`}
                    >
                      <input
                        type="radio"
                        name="rot-backup-loc"
                        checked={backupLocation === "same_folder"}
                        onChange={() => setBackupLocation("same_folder")}
                        className="accent-[#9A4206] dark:accent-safelight-400"
                      />
                      <span>{t.modals.backupSameFolder}</span>
                    </label>
                    <label
                      className={`flex items-center gap-2 rounded border px-2.5 py-1.5 text-[11px] ${
                        backupLocation === "app_data"
                          ? "border-[#9A4206] bg-white font-semibold text-[#1C1B18] dark:border-safelight-400 dark:bg-darkroom-900 dark:text-[#F2EFE9]"
                          : "border-paper-300 bg-paper-50 text-[#57534E] dark:border-darkroom-700 dark:bg-darkroom-900/50 dark:text-[#B5AFA6]"
                      }`}
                    >
                      <input
                        type="radio"
                        name="rot-backup-loc"
                        checked={backupLocation === "app_data"}
                        onChange={() => setBackupLocation("app_data")}
                        className="accent-[#9A4206] dark:accent-safelight-400"
                      />
                      <span>{t.modals.backupAppData}</span>
                    </label>
                  </div>
                )}
              </div>

              {/* Visual Before -> After Preview Cards */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {suggestions.map((item) => {
                  const isChecked = checkedPaths.has(item.file_path);
                  const visualCw = visualOverrides[item.file_path] ?? item.ai_correction_cw;
                  const imgSrc = mediaPreviewSrc(item.file_path, mediaVersion);
                  const pct = Math.round(item.ai_confidence * 100);
                  const isQuarterTurn = visualCw === 90 || visualCw === 270;
                  return (
                    <div
                      key={item.file_path}
                      className={`rounded-md border p-3 transition-colors ${
                        isChecked
                          ? "border-[#9A4206]/60 bg-paper-50 dark:border-safelight-400/50 dark:bg-darkroom-800/80"
                          : "border-paper-300 bg-white opacity-60 dark:border-darkroom-700 dark:bg-darkroom-900"
                      }`}
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <label className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              setCheckedPaths((prev) => {
                                const next = new Set(prev);
                                if (next.has(item.file_path)) next.delete(item.file_path);
                                else next.add(item.file_path);
                                return next;
                              });
                            }}
                            className="h-4 w-4 accent-[#9A4206] dark:accent-safelight-400"
                          />
                          <span
                            className="truncate font-semibold text-[#1C1B18] dark:text-[#F2EFE9]"
                            title={item.file_name}
                          >
                            {item.file_name}
                          </span>
                        </label>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            item.source === "ai_vision"
                              ? "bg-amber-100 text-[#9A4206] dark:bg-amber-950 dark:text-safelight-300"
                              : "bg-blue-100 text-[#1D4ED8] dark:bg-blue-950 dark:text-[#93C5FD]"
                          }`}
                        >
                          {item.source === "ai_vision"
                            ? fmt(t.autoRotate.aiVisionBadge, { pct })
                            : t.autoRotate.exifBakeBadge}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex flex-col items-center rounded border border-paper-200 bg-white p-2 dark:border-darkroom-700 dark:bg-darkroom-950">
                          <span className="mb-1 text-[10px] text-[#57534E] dark:text-[#B5AFA6]">
                            {t.autoRotate.beforeLabel}
                          </span>
                          <div className="flex h-28 w-full items-center justify-center overflow-hidden">
                            {imgSrc && (
                              <img
                                src={imgSrc}
                                alt={item.file_name}
                                width={120}
                                height={112}
                                className="max-h-24 max-w-full object-contain"
                              />
                            )}
                          </div>
                        </div>

                        <div className="flex flex-col items-center rounded border border-[#15803D]/40 bg-white p-2 dark:border-[#4ADE80]/30 dark:bg-darkroom-950">
                          <span className="mb-1 text-[10px] font-semibold text-[#15803D] dark:text-[#4ADE80]">
                            {t.autoRotate.afterLabel}
                          </span>
                          <div className="flex h-28 w-full items-center justify-center overflow-hidden">
                            {imgSrc && (
                              <img
                                src={imgSrc}
                                alt={`${item.file_name} rotated`}
                                width={120}
                                height={112}
                                style={{ transform: `rotate(${visualCw}deg)` }}
                                className={`${
                                  isQuarterTurn ? "max-h-[82px] max-w-[82px]" : "max-h-24 max-w-full"
                                } object-contain transition-transform`}
                              />
                            )}
                          </div>
                        </div>
                      </div>

                      {item.source === "exif_bake" && visualCw === 0 && (
                        <p className="mt-1.5 text-[10px] text-[#57534E] dark:text-[#B5AFA6]">
                          {t.autoRotate.bakeNote}
                        </p>
                      )}

                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] text-[#57534E] dark:text-[#B5AFA6]">
                          EXIF: {item.current_exif_orientation ?? 1} → 1
                        </span>
                        <select
                          aria-label={item.file_name}
                          value={visualCw}
                          onChange={(e) =>
                            setVisualOverrides((prev) => ({
                              ...prev,
                              [item.file_path]: Number(e.target.value),
                            }))
                          }
                          className="h-7 rounded border border-paper-300 bg-white px-2 text-[11px] text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-900 dark:text-[#F2EFE9]"
                        >
                          <option value={0}>{t.autoRotate.angleKeep}</option>
                          <option value={90}>{t.autoRotate.angle90}</option>
                          <option value={180}>{t.autoRotate.angle180}</option>
                          <option value={270}>{t.autoRotate.angle270}</option>
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Live Apply Progress */}
        {isApplying && rotateApplyProgress && rotateApplyProgress.total > 0 && (
          <div className="border-t border-paper-300 bg-amber-50/70 px-5 py-2.5 dark:border-darkroom-700 dark:bg-darkroom-800">
            <div className="mb-1 flex items-center justify-between font-mono text-[11px] tabular-nums text-[#1C1B18] dark:text-[#F2EFE9]">
              <span>
                {fmt(t.workspace.progressCount, {
                  current: rotateApplyProgress.current,
                  total: rotateApplyProgress.total,
                  percent: applyPct,
                })}
              </span>
              <span className="truncate text-[#57534E] dark:text-[#B5AFA6]">
                {rotateApplyProgress.current_file}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-paper-200 dark:bg-darkroom-950">
              <div
                className="h-full bg-[#9A4206] transition-[width] duration-150 dark:bg-safelight-400"
                style={{ width: `${applyPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-paper-300 bg-paper-50 px-5 py-3 dark:border-darkroom-700 dark:bg-darkroom-950">
          <button
            type="button"
            disabled={isApplying}
            onClick={() => {
              if (scanning) cancelScan();
              onClose();
            }}
            className="h-9 rounded-md border border-paper-300 bg-white px-3.5 text-xs font-medium text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
          >
            {t.modals.cancel}
          </button>
          <button
            type="button"
            disabled={scanning || isApplying || selectedTasks.length === 0}
            onClick={handleConfirm}
            className="h-9 rounded-md bg-[#9A4206] px-4 text-xs font-semibold text-white hover:bg-[#7C3505] disabled:opacity-40 dark:bg-safelight-400 dark:text-[#121110] dark:hover:bg-safelight-300"
          >
            {isApplying
              ? t.autoRotate.applying
              : fmt(t.autoRotate.applyButton, { count: selectedTasks.length })}
          </button>
        </div>
      </div>
    </div>
  );
};
