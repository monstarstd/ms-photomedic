import React, { useEffect, useState } from "react";
import type { Dict } from "../i18n/id";
import { fmt } from "../i18n";
import { formatBytes, mediaPreviewSrc, revealInExplorer } from "../lib/api";
import type { GpsCoords, MediaFile, RepairOperation, TagDiff } from "../types/metadata";
import {
  CheckCircleIcon,
  CloseIcon,
  CorruptIcon,
  FilmIcon,
  FolderIcon,
  PinIcon,
  RotateCcwIcon,
  RotateCwIcon,
  WarningIcon,
  WrenchIcon,
} from "./Icons";
import { ExifDateTimeInput } from "./ExifDateTimeInput";
import { MediaThumb } from "./MediaThumb";

const ROTATABLE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "tif", "tiff"]);

function orientToDeg(o: number | null | undefined): number {
  if (o === 6) return 90;
  if (o === 3) return 180;
  if (o === 8) return 270;
  return 0;
}

interface InspectorPanelProps {
  t: Dict;
  file: MediaFile | null;
  allFiles: MediaFile[];
  width: number;
  mediaVersion: number;
  isRotating: boolean;
  ffmpegAvailable: boolean;
  onOpenGpsPicker: (current: GpsCoords | null, onPicked: (coords: GpsCoords) => void) => void;
  onPreviewSingleRepair: (op: RepairOperation) => void;
  onSmartRepairSingleFile: (file: MediaFile) => void;
  onQuickRotate: (file: MediaFile, visualCw: number) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  t,
  file,
  allFiles,
  width,
  mediaVersion,
  isRotating,
  ffmpegAvailable,
  onOpenGpsPicker,
  onPreviewSingleRepair,
  onSmartRepairSingleFile,
  onQuickRotate,
}) => {
  const [tab, setTab] = useState<"summary" | "diagnostics" | "raw">("diagnostics");
  const [tagSearch, setTagSearch] = useState("");
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // Editable draft fields synced to active file
  const [dateVal, setDateVal] = useState("");
  const [orientationVal, setOrientationVal] = useState<string>("");
  const [makeVal, setMakeVal] = useState("");
  const [modelVal, setModelVal] = useState("");
  const [descVal, setDescVal] = useState("");
  const [copyVal, setCopyVal] = useState("");
  const [gpsVal, setGpsVal] = useState<GpsCoords | null>(null);
  const [rebuildExif, setRebuildExif] = useState(false);
  const [remuxVideo, setRemuxVideo] = useState(false);
  const [syncOsDates, setSyncOsDates] = useState(true);

  useEffect(() => {
    if (!file) return;
    setDateVal(file.date_original ?? file.date_create ?? "");
    const validOrient =
      file.orientation !== null &&
      file.orientation !== undefined &&
      [1, 3, 6, 8].includes(file.orientation);
    setOrientationVal(validOrient ? String(file.orientation) : "");
    setMakeVal(file.camera_make ?? "");
    setModelVal(file.camera_model ?? "");
    setDescVal(file.description ?? "");
    setCopyVal(file.copyright ?? "");
    setGpsVal(file.gps ?? file.suggested_gps ?? null);
    setRebuildExif(
      file.media_type === "image" &&
        file.issues.some((i) => i.code === "corrupt_exif_header")
    );
    setRemuxVideo(
      file.media_type === "video" &&
        file.issues.some((i) => i.code === "video_container_issue")
    );
    setSyncOsDates(true);
    setTagSearch("");
    setLightboxOpen(false);
  }, [file]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxOpen]);

  if (!file) {
    return (
      <aside
        style={{ width: `${width}px` }}
        className="flex shrink-0 flex-col items-center justify-center border-l border-paper-300 bg-white p-6 text-center dark:border-darkroom-700 dark:bg-darkroom-900"
      >
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-md border border-paper-300 bg-paper-100 text-[#57534E] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#B5AFA6]">
          <FilmIcon size={20} />
        </div>
        <h2 className="text-sm font-semibold text-[#1C1B18] dark:text-[#F2EFE9]">
          {t.inspector.emptyTitle}
        </h2>
        <p className="mt-1.5 max-w-[240px] text-xs leading-relaxed text-[#57534E] dark:text-[#B5AFA6]">
          {t.inspector.emptyDesc}
        </p>
      </aside>
    );
  }

  const previewUrl = mediaPreviewSrc(file.path, mediaVersion);
  const currentMetaDate = file.date_original ?? file.date_create;
  const canQuickRotate =
    file.media_type === "image" && ROTATABLE_EXTS.has(file.extension.toLowerCase());

  const buildSingleRepairOp = (): RepairOperation => {
    const diffs: TagDiff[] = [];
    const currentDate = file.date_original ?? file.date_create ?? "";
    const trimmedDate = dateVal.trim();
    const dateChanged = trimmedDate !== "" && trimmedDate !== currentDate;

    const hasExtMismatch =
      file.issues.some((i) => i.code === "extension_mismatch") &&
      Boolean(file.actual_extension);
    if (hasExtMismatch && file.actual_extension) {
      diffs.push({
        tag: "File Extension",
        before: `.${file.extension}`,
        after: `.${file.actual_extension} (match actual format)`,
      });
    }

    const stripCorruptIcc =
      rebuildExif &&
      Boolean(file.exif_warning?.toLowerCase().includes("icc_profile"));

    const stripBrokenMotionPhoto =
      rebuildExif &&
      Boolean(
        file.exif_warning?.toLowerCase().includes("motionphoto") ||
          file.exif_warning?.toLowerCase().includes("trailer")
      );

    if (rebuildExif && file.media_type === "image") {
      diffs.push({
        tag: "EXIF Structure",
        before: file.exif_warning ?? "Existing header",
        after: stripBrokenMotionPhoto
          ? "Rebuild clean EXIF & remove orphaned MotionPhoto trailer tags"
          : stripCorruptIcc
          ? "Rebuild clean EXIF & remove corrupt ICC_Profile"
          : "Rebuild clean EXIF (lossless)",
      });
    }
    if (remuxVideo && file.media_type === "video") {
      diffs.push({
        tag: "Video Container",
        before: file.exif_warning ?? "Existing container",
        after: "FFmpeg lossless remux (-c copy)",
      });
    }
    if (dateChanged) {
      diffs.push({
        tag: file.media_type === "video" ? "QuickTime:CreateDate" : "EXIF:DateTimeOriginal",
        before: currentDate || "(empty)",
        after: trimmedDate,
      });
    }

    const parsedOrient = orientationVal ? Number(orientationVal) : null;
    const orientChanged = parsedOrient !== null && parsedOrient !== file.orientation;
    if (orientChanged) {
      diffs.push({
        tag: "EXIF:Orientation",
        before:
          file.orientation !== null && file.orientation !== undefined
            ? String(file.orientation)
            : "(empty)",
        after: String(parsedOrient),
      });
    }

    const gpsChanged =
      gpsVal !== null &&
      (!file.gps ||
        Math.abs(file.gps.lat - gpsVal.lat) > 0.00001 ||
        Math.abs(file.gps.lng - gpsVal.lng) > 0.00001);
    if (gpsChanged && gpsVal) {
      diffs.push({
        tag: "GPS Coordinates",
        before: file.gps ? `${file.gps.lat.toFixed(5)}, ${file.gps.lng.toFixed(5)}` : "(empty)",
        after: `${gpsVal.lat.toFixed(5)}, ${gpsVal.lng.toFixed(5)}`,
      });
    }

    const makeChanged = makeVal.trim() !== "" && makeVal.trim() !== (file.camera_make ?? "");
    if (makeChanged) {
      diffs.push({
        tag: "Make",
        before: file.camera_make ?? "(empty)",
        after: makeVal.trim(),
      });
    }

    const modelChanged = modelVal.trim() !== "" && modelVal.trim() !== (file.camera_model ?? "");
    if (modelChanged) {
      diffs.push({
        tag: "Model",
        before: file.camera_model ?? "(empty)",
        after: modelVal.trim(),
      });
    }

    const descChanged = descVal.trim() !== "" && descVal.trim() !== (file.description ?? "");
    if (descChanged) {
      diffs.push({
        tag: "Description",
        before: file.description ?? "(empty)",
        after: descVal.trim(),
      });
    }

    const copyChanged = copyVal.trim() !== "" && copyVal.trim() !== (file.copyright ?? "");
    if (copyChanged) {
      diffs.push({
        tag: "Copyright",
        before: file.copyright ?? "(empty)",
        after: copyVal.trim(),
      });
    }

    const effectiveDate = trimmedDate || currentDate;
    if (syncOsDates && effectiveDate && !effectiveDate.startsWith("0000")) {
      if (effectiveDate !== (file.os_modified ?? "") || effectiveDate !== (file.os_created ?? "")) {
        diffs.push({
          tag: "OS Created / Modified",
          before: file.os_modified ?? "(unknown)",
          after: effectiveDate,
        });
      }
    }

    return {
      file_path: file.path,
      file_name: file.file_name,
      media_type: file.media_type,
      new_date: dateChanged ? trimmedDate : null,
      date_source: dateChanged ? "manual" : null,
      rebuild_exif: rebuildExif && file.media_type === "image",
      strip_corrupt_icc: stripCorruptIcc,
      strip_broken_motion_photo: stripBrokenMotionPhoto,
      target_extension: hasExtMismatch ? file.actual_extension : null,
      remux_video: remuxVideo && file.media_type === "video",
      sync_os_dates: syncOsDates && Boolean(effectiveDate && !effectiveDate.startsWith("0000")),
      shift_seconds: 0,
      orientation: orientChanged ? parsedOrient : null,
      gps: gpsChanged ? gpsVal : null,
      camera_make: makeChanged ? makeVal.trim() : null,
      camera_model: modelChanged ? modelVal.trim() : null,
      description: descChanged ? descVal.trim() : null,
      copyright: copyChanged ? copyVal.trim() : null,
      tags_preview: diffs,
    };
  };

  const draftOp = buildSingleRepairOp();
  const hasPendingChanges = draftOp.tags_preview.length > 0;

  const handleBuildSingleRepair = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPendingChanges) return;
    onPreviewSingleRepair(draftOp);
  };

  const filteredRawTags = Object.entries(file.raw_tags).filter(([k, v]) => {
    if (!tagSearch.trim()) return true;
    const q = tagSearch.toLowerCase();
    return k.toLowerCase().includes(q) || v.toLowerCase().includes(q);
  });

  // WebView2 already applies the file's stored EXIF Orientation, so only rotate by the draft delta
  const browserDeg = orientToDeg(file.orientation);
  const draftDeg = orientationVal ? orientToDeg(Number(orientationVal)) : browserDeg;
  const deltaDeg = (draftDeg - browserDeg + 360) % 360;
  const rotationStyle: React.CSSProperties =
    deltaDeg !== 0 ? { transform: `rotate(${deltaDeg}deg)` } : {};

  const copyableSources = allFiles
    .filter((other) => {
      if (other.id === file.id) return false;
      const d = other.date_original ?? other.date_create;
      return Boolean(d && !d.startsWith("0000"));
    })
    .slice(0, 120);

  return (
    <aside
      style={{ width: `${width}px` }}
      className="flex shrink-0 flex-col border-l border-paper-300 bg-white dark:border-darkroom-700 dark:bg-darkroom-900"
    >
      {/* Preview + Crisp Archival Timestamp Ledger */}
      <div className="border-b border-paper-300 p-3.5 dark:border-darkroom-700">
        <div className="relative flex h-44 w-full items-center justify-center overflow-hidden rounded-md border border-paper-300 bg-paper-100 dark:border-darkroom-700 dark:bg-darkroom-950">
          {file.media_type === "image" ? (
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              aria-label={t.inspector.zoomPreview}
              title={t.inspector.zoomPreview}
              className="group relative flex h-full w-full items-center justify-center overflow-hidden"
            >
              <div
                style={rotationStyle}
                className="flex h-full w-full items-center justify-center transition-transform"
              >
                <MediaThumb
                  file={file}
                  width={350}
                  height={176}
                  mediaVersion={mediaVersion}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <span className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
                {t.inspector.zoomPreview}
              </span>
            </button>
          ) : file.media_type === "video" && previewUrl ? (
            <video
              src={previewUrl}
              controls
              width={350}
              height={176}
              className="h-full w-full object-contain"
            />
          ) : (
            <div className="flex flex-col items-center gap-1.5 text-xs text-[#57534E] dark:text-[#B5AFA6]">
              <FilmIcon size={24} />
              <span>{t.inspector.videoPreviewHint}</span>
            </div>
          )}
          <span className="absolute right-2 top-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-white">
            {file.extension} · {formatBytes(file.size_bytes)}
          </span>
        </div>

        {/* Quick 1-click permanent pixel rotation strip for supported images */}
        {canQuickRotate && (
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              disabled={isRotating}
              onClick={() => onQuickRotate(file, 270)}
              aria-label={t.inspector.quickRotateLeft}
              title={t.inspector.quickRotateLeft}
              className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded border border-paper-300 bg-paper-50 px-2 text-[11px] font-medium text-[#1C1B18] transition-colors hover:bg-paper-200 disabled:opacity-40 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
            >
              <RotateCcwIcon size={13} />
              <span>90°</span>
            </button>
            <button
              type="button"
              disabled={isRotating}
              onClick={() => onQuickRotate(file, 90)}
              aria-label={t.inspector.quickRotateRight}
              title={t.inspector.quickRotateRight}
              className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded border border-paper-300 bg-paper-50 px-2 text-[11px] font-medium text-[#1C1B18] transition-colors hover:bg-paper-200 disabled:opacity-40 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
            >
              <RotateCwIcon size={13} />
              <span>90°</span>
            </button>
            <button
              type="button"
              disabled={isRotating}
              onClick={() => onQuickRotate(file, 180)}
              aria-label={t.inspector.quickRotate180}
              title={t.inspector.quickRotate180}
              className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded border border-paper-300 bg-paper-50 px-2 text-[11px] font-medium text-[#1C1B18] transition-colors hover:bg-paper-200 disabled:opacity-40 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
            >
              <RotateCwIcon size={13} />
              <span>180°</span>
            </button>
          </div>
        )}

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <h2
            className="min-w-0 truncate text-xs font-semibold text-[#1C1B18] dark:text-[#F2EFE9]"
            title={file.file_name}
          >
            {file.file_name}
          </h2>
          <button
            type="button"
            onClick={() => revealInExplorer(file.path)}
            aria-label={t.inspector.openInExplorer}
            title={t.inspector.openInExplorer}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-paper-300 bg-paper-50 px-2 text-[11px] font-medium text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
          >
            <FolderIcon size={13} />
            <span>Explorer</span>
          </button>
        </div>

        {/* Full readable timestamp ledger (no truncation!) */}
        <dl className="mt-2 space-y-1 rounded-md border border-paper-200 bg-paper-50 px-2.5 py-2 text-[11px] dark:border-darkroom-700 dark:bg-darkroom-950">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#57534E] dark:text-[#B5AFA6]">{t.inspector.metadataDateLabel}</dt>
            <dd
              className={`font-mono tabular-nums ${
                currentMetaDate && !currentMetaDate.startsWith("0000")
                  ? "font-semibold text-[#1C1B18] dark:text-[#F2EFE9]"
                  : "font-semibold text-[#B91C1C] dark:text-[#FCA5A5]"
              }`}
            >
              {currentMetaDate ?? "(missing)"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#57534E] dark:text-[#B5AFA6]">{t.inspector.osModifiedLabel}</dt>
            <dd className="font-mono tabular-nums text-[#57534E] dark:text-[#B5AFA6]">
              {file.os_modified ?? "-"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#57534E] dark:text-[#B5AFA6]">{t.inspector.osCreatedLabel}</dt>
            <dd className="font-mono tabular-nums text-[#57534E] dark:text-[#B5AFA6]">
              {file.os_created ?? "-"}
            </dd>
          </div>
        </dl>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Metadata Inspector Tabs"
        className="grid grid-cols-3 border-b border-paper-300 bg-paper-100 text-xs dark:border-darkroom-700 dark:bg-darkroom-950"
      >
        {(["diagnostics", "summary", "raw"] as const).map((tabKey) => {
          const active = tab === tabKey;
          return (
            <button
              key={tabKey}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(tabKey)}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 border-b-2 px-2 py-2 font-medium transition-colors ${
                active
                  ? "border-[#9A4206] bg-white text-[#1C1B18] dark:border-safelight-400 dark:bg-darkroom-900 dark:text-[#F2EFE9]"
                  : "border-transparent text-[#57534E] hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:text-[#F2EFE9]"
              }`}
            >
              <span>{t.inspector.tabs[tabKey]}</span>
              {tabKey === "diagnostics" && file.issues.length > 0 && (
                <span className="rounded bg-paper-200 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#1C1B18] dark:bg-darkroom-700 dark:text-[#F2EFE9]">
                  {file.issues.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-3.5">
        {tab === "diagnostics" && (
          <div className="space-y-3 text-xs">
            {file.issues.length === 0 ? (
              <div className="flex items-start gap-2.5 rounded-md border border-[#15803D]/40 bg-green-50 p-3 text-[#15803D] dark:border-[#4ADE80]/40 dark:bg-green-950/40 dark:text-[#4ADE80]">
                <CheckCircleIcon size={16} className="mt-0.5" />
                <span className="leading-relaxed">{t.inspector.noIssues}</span>
              </div>
            ) : (
              <>
                {file.issues.map((issue, idx) => {
                  const isErr = issue.severity === "error";
                  const isInfo = issue.severity === "info";
                  return (
                    <div
                      key={`${issue.code}-${idx}`}
                      className={`rounded-md border p-3 ${
                        isErr
                          ? "border-[#B91C1C]/40 bg-red-50/60 dark:border-[#FCA5A5]/30 dark:bg-red-950/25"
                          : isInfo
                          ? "border-[#1D4ED8]/40 bg-blue-50/60 dark:border-[#93C5FD]/30 dark:bg-blue-950/25"
                          : "border-[#9A4206]/40 bg-amber-50/60 dark:border-safelight-400/30 dark:bg-amber-950/20"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {isErr ? (
                          <CorruptIcon size={16} className="text-[#B91C1C] dark:text-[#FCA5A5]" />
                        ) : (
                          <WarningIcon
                            size={16}
                            className={
                              isInfo
                                ? "text-[#1D4ED8] dark:text-[#93C5FD]"
                                : "text-[#9A4206] dark:text-safelight-300"
                            }
                          />
                        )}
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                            isErr
                              ? "bg-[#B91C1C] text-white dark:bg-[#FCA5A5] dark:text-[#121110]"
                              : isInfo
                              ? "bg-[#1D4ED8] text-white dark:bg-[#93C5FD] dark:text-[#121110]"
                              : "bg-[#9A4206] text-white dark:bg-safelight-400 dark:text-[#121110]"
                          }`}
                        >
                          {t.inspector.severityLabels[issue.severity]}
                        </span>
                      </div>

                      <p className="mt-2 font-semibold leading-snug text-[#1C1B18] dark:text-[#F2EFE9]">
                        {t.diagnostics[issue.code]}
                      </p>
                      <p className="mt-1.5 break-words rounded bg-white/80 px-2 py-1.5 font-mono text-[11px] leading-relaxed text-[#57534E] dark:bg-darkroom-950/80 dark:text-[#B5AFA6]">
                        {issue.detail}
                      </p>
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={() => onSmartRepairSingleFile(file)}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#9A4206] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#7C3505] dark:bg-safelight-400 dark:text-[#121110] dark:hover:bg-safelight-300"
                >
                  <WrenchIcon size={15} />
                  <span>{t.inspector.fixThisFile}</span>
                </button>
              </>
            )}
          </div>
        )}

        {tab === "summary" && (
          <form onSubmit={handleBuildSingleRepair} className="space-y-3 text-xs">
            <div>
              <ExifDateTimeInput
                id="insp-date"
                label={t.inspector.fields.captureDate}
                value={dateVal}
                onChange={setDateVal}
                clearLabel={t.inspector.fields.clearGps}
              />
              {file.suggested_date && file.suggested_date !== dateVal && (
                <button
                  type="button"
                  onClick={() => setDateVal(file.suggested_date ?? "")}
                  className="mt-1.5 text-[11px] font-medium text-[#9A4206] underline hover:no-underline dark:text-safelight-300"
                >
                  {fmt(t.inspector.fields.useSuggestedDate, { date: file.suggested_date })} (
                  {t.sources[file.suggested_source]})
                </button>
              )}
            </div>

            {copyableSources.length > 0 && (
              <div>
                <label
                  htmlFor="insp-copy-date"
                  className="mb-1 block text-[11px] font-medium text-[#57534E] dark:text-[#B5AFA6]"
                >
                  {t.inspector.fields.copyFromFile}
                </label>
                <select
                  id="insp-copy-date"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setDateVal(e.target.value);
                  }}
                  className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2 font-mono text-[11px] text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                >
                  <option value="">{t.inspector.fields.copyFromFilePlaceholder}</option>
                  {copyableSources.map((src) => {
                    const d = src.date_original ?? src.date_create ?? "";
                    return (
                      <option key={src.id} value={d}>
                        {d} | {src.file_name}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {file.media_type === "image" && (
              <div>
                <label
                  htmlFor="insp-orient"
                  className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
                >
                  {t.inspector.fields.orientation}
                </label>
                <select
                  id="insp-orient"
                  value={orientationVal}
                  onChange={(e) => setOrientationVal(e.target.value)}
                  className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2 text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                >
                  <option value="">
                    {file.orientation !== null &&
                    file.orientation !== undefined &&
                    (file.orientation < 1 || file.orientation > 8)
                      ? fmt(t.inspector.invalidOrientationNote, { val: file.orientation })
                      : t.inspector.orientations.keep}
                  </option>
                  <option value="1">{t.inspector.orientations.normal}</option>
                  <option value="6">{t.inspector.orientations.rotate90}</option>
                  <option value="3">{t.inspector.orientations.rotate180}</option>
                  <option value="8">{t.inspector.orientations.rotate270}</option>
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="insp-make"
                  className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
                >
                  {t.inspector.fields.cameraMake}
                </label>
                <input
                  id="insp-make"
                  type="text"
                  value={makeVal}
                  onChange={(e) => setMakeVal(e.target.value)}
                  placeholder="Canon, Sony, Nikon..."
                  className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                />
              </div>
              <div>
                <label
                  htmlFor="insp-model"
                  className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
                >
                  {t.inspector.fields.cameraModel}
                </label>
                <input
                  id="insp-model"
                  type="text"
                  value={modelVal}
                  onChange={(e) => setModelVal(e.target.value)}
                  placeholder="Model..."
                  className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                />
              </div>
            </div>

            <div>
              <span className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]">
                {t.inspector.fields.gpsCoords}
              </span>
              <div className="flex items-center gap-2">
                <div className="flex h-9 flex-1 items-center rounded-md border border-paper-300 bg-paper-50 px-2.5 font-mono text-[11px] tabular-nums text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]">
                  {gpsVal
                    ? `${gpsVal.lat.toFixed(5)}, ${gpsVal.lng.toFixed(5)}`
                    : "-"}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenGpsPicker(gpsVal, (c) => setGpsVal(c))}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs font-medium text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
                >
                  <PinIcon size={14} />
                  <span>{t.inspector.fields.pickOnMap}</span>
                </button>
                {gpsVal && (
                  <button
                    type="button"
                    onClick={() => setGpsVal(null)}
                    aria-label={t.inspector.fields.clearGps}
                    title={t.inspector.fields.clearGps}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-paper-300 bg-paper-50 text-[#57534E] hover:bg-paper-200 hover:text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#B5AFA6] dark:hover:bg-darkroom-700 dark:hover:text-[#F2EFE9]"
                  >
                    <CloseIcon size={14} />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="insp-desc"
                className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
              >
                {t.inspector.fields.description}
              </label>
              <textarea
                id="insp-desc"
                rows={2}
                value={descVal}
                onChange={(e) => setDescVal(e.target.value)}
                className="w-full rounded-md border border-paper-300 bg-paper-50 p-2 text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
              />
            </div>

            <div>
              <label
                htmlFor="insp-copy"
                className="mb-1 block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
              >
                {t.inspector.fields.copyright}
              </label>
              <input
                id="insp-copy"
                type="text"
                value={copyVal}
                onChange={(e) => setCopyVal(e.target.value)}
                className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
              />
            </div>

            <div className="space-y-2 rounded-md border border-paper-300 bg-paper-100 p-2.5 dark:border-darkroom-700 dark:bg-darkroom-800/70">
              {file.media_type === "image" ? (
                <label className="flex items-start gap-2 text-xs text-[#1C1B18] dark:text-[#F2EFE9]">
                  <input
                    type="checkbox"
                    checked={rebuildExif}
                    onChange={(e) => setRebuildExif(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#9A4206] dark:accent-safelight-400"
                  />
                  <span>{t.inspector.fields.rebuildExif}</span>
                </label>
              ) : (
                <label className="flex items-start gap-2 text-xs text-[#1C1B18] dark:text-[#F2EFE9]">
                  <input
                    type="checkbox"
                    checked={remuxVideo}
                    disabled={!ffmpegAvailable}
                    onChange={(e) => setRemuxVideo(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#9A4206] dark:accent-safelight-400"
                  />
                  <span>{t.inspector.fields.remuxVideo}</span>
                </label>
              )}

              <label className="flex items-start gap-2 text-xs text-[#1C1B18] dark:text-[#F2EFE9]">
                <input
                  type="checkbox"
                  checked={syncOsDates}
                  onChange={(e) => setSyncOsDates(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#9A4206] dark:accent-safelight-400"
                />
                <span>{t.inspector.fields.syncOsDates}</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={!hasPendingChanges}
              title={!hasPendingChanges ? t.inspector.noPendingChanges : undefined}
              className="h-10 w-full rounded-md bg-[#9A4206] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#7C3505] disabled:opacity-40 dark:bg-safelight-400 dark:text-[#121110] dark:hover:bg-safelight-300"
            >
              {hasPendingChanges
                ? `${t.inspector.previewChange} (${draftOp.tags_preview.length})`
                : t.inspector.noPendingChanges}
            </button>
          </form>
        )}

        {tab === "raw" && (
          <div className="space-y-2.5">
            <label htmlFor="raw-tag-search" className="sr-only">
              {t.inspector.searchTags}
            </label>
            <input
              id="raw-tag-search"
              type="search"
              value={tagSearch}
              onChange={(e) => setTagSearch(e.target.value)}
              placeholder={t.inspector.searchTags}
              className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
            />
            <div className="overflow-hidden rounded-md border border-paper-300 dark:border-darkroom-700">
              <table className="w-full table-fixed border-collapse text-[11px]">
                <tbody className="divide-y divide-paper-200 dark:divide-darkroom-800">
                  {filteredRawTags.map(([k, v]) => (
                    <tr key={k} className="align-top">
                      <td className="w-[46%] break-words bg-paper-100 px-2.5 py-1.5 font-mono text-[#57534E] dark:bg-darkroom-800 dark:text-[#B5AFA6]">
                        {k}
                      </td>
                      <td className="w-[54%] break-words px-2.5 py-1.5 font-mono text-[#1C1B18] dark:text-[#F2EFE9]">
                        {v}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
      {/* Fullscreen Image Lightbox Preview */}
      {lightboxOpen && file.media_type === "image" && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 p-6"
          role="dialog"
          aria-modal="true"
          aria-label={file.file_name}
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            aria-label={t.modals.close}
            className="absolute right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-md border border-white/20 bg-black/60 text-white hover:bg-white/15"
          >
            <CloseIcon size={18} />
          </button>
          <div
            className="flex max-h-[82vh] max-w-[90vw] items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div style={rotationStyle} className="transition-transform">
              <MediaThumb
                file={file}
                width={1200}
                height={800}
                mediaVersion={mediaVersion}
                className="max-h-[80vh] max-w-[88vw] rounded object-contain shadow-2xl"
              />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3 rounded-md bg-black/70 px-4 py-2 font-mono text-xs text-white/90">
            <span>{file.file_name}</span>
            <span className="text-white/50">|</span>
            <span>{currentMetaDate ?? "(missing)"}</span>
            <span className="text-white/50">|</span>
            <span>{formatBytes(file.size_bytes)}</span>
          </div>
        </div>
      )}
    </aside>
  );
};
