import React, { useEffect, useMemo, useRef, useState } from "react";
import type { Dict } from "../i18n/id";
import { fmt } from "../i18n";
import { formatBytes } from "../lib/api";
import type { MediaFile, ProgressEvent } from "../types/metadata";
import {
  CheckCircleIcon,
  ClockIcon,
  CloseIcon,
  CorruptIcon,
  FolderIcon,
  GridIcon,
  PhotoIcon,
  RotateCwIcon,
  SearchIcon,
  TableIcon,
  TagIcon,
  WarningIcon,
  WrenchIcon,
} from "./Icons";
import { MediaThumb } from "./MediaThumb";

type SortKey = "file" | "status" | "currentDate" | "osDate" | "suggestion";
type SortDir = "asc" | "desc";

interface FileWorkspaceProps {
  t: Dict;
  files: MediaFile[];
  totalFilesCount: number;
  selectedIds: Set<string>;
  activeFileId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  viewMode: "table" | "grid";
  onViewModeChange: (m: "table" | "grid") => void;
  isScanning: boolean;
  scanProgress: ProgressEvent | null;
  scanError: string | null;
  mediaVersion: number;
  keyboardNavDisabled: boolean;
  onSelectActiveFile: (id: string) => void;
  onToggleSelectId: (id: string) => void;
  onSelectRange: (ids: string[], select: boolean) => void;
  onToggleSelectAllVisible: () => void;
  onClearSelection: () => void;
  onOpenFolder: () => void;
  onOpenFiles: () => void;
  onResetFilter: () => void;
  onRetryScan: () => void;
  onCancelScan: () => void;
  onRemoveFile: (id: string) => void;
  onRemoveSelected: () => void;
  onClearWorkspace: () => void;
  onOpenSmartRepair: () => void;
  onOpenAutoRotate: () => void;
  onOpenTimeShift: () => void;
  onOpenBatchEdit: () => void;
}

const HEALTH_RANK: Record<MediaFile["health"], number> = {
  corrupted: 0,
  warning: 1,
  healthy: 2,
};

export const FileWorkspace: React.FC<FileWorkspaceProps> = ({
  t,
  files,
  totalFilesCount,
  selectedIds,
  activeFileId,
  searchQuery,
  onSearchChange,
  viewMode,
  onViewModeChange,
  isScanning,
  scanProgress,
  scanError,
  mediaVersion,
  keyboardNavDisabled,
  onSelectActiveFile,
  onToggleSelectId,
  onSelectRange,
  onToggleSelectAllVisible,
  onClearSelection,
  onOpenFolder,
  onOpenFiles,
  onResetFilter,
  onRetryScan,
  onCancelScan,
  onRemoveFile,
  onRemoveSelected,
  onClearWorkspace,
  onOpenSmartRepair,
  onOpenAutoRotate,
  onOpenTimeShift,
  onOpenBatchEdit,
}) => {
  const [sortKey, setSortKey] = useState<SortKey>("status");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const sortedFiles = useMemo(() => {
    const copy = [...files];
    const mul = sortDir === "asc" ? 1 : -1;
    copy.sort((a, b) => {
      if (sortKey === "file") {
        return mul * a.file_name.toLowerCase().localeCompare(b.file_name.toLowerCase());
      }
      if (sortKey === "status") {
        const diff = HEALTH_RANK[a.health] - HEALTH_RANK[b.health];
        if (diff !== 0) return mul * diff;
        return a.file_name.toLowerCase().localeCompare(b.file_name.toLowerCase());
      }
      if (sortKey === "currentDate") {
        const da = a.date_original ?? a.date_create ?? "";
        const db = b.date_original ?? b.date_create ?? "";
        return mul * da.localeCompare(db);
      }
      if (sortKey === "osDate") {
        return mul * (a.os_modified ?? "").localeCompare(b.os_modified ?? "");
      }
      if (sortKey === "suggestion") {
        const keyFor = (f: MediaFile) => {
          if (f.suggested_date) return `0_${f.suggested_date}`;
          if (f.issues.length > 0) return `1_${f.issues[0].code}`;
          return "2_none";
        };
        return mul * keyFor(a).localeCompare(keyFor(b));
      }
      return 0;
    });
    return copy;
  }, [files, sortKey, sortDir]);

  const rowRefs = useRef<Map<string, HTMLTableRowElement | HTMLDivElement>>(new Map());
  const lastToggledIdRef = useRef<string | null>(null);

  const handleCheckboxClick = (
    e: React.MouseEvent<HTMLInputElement>,
    fileId: string
  ) => {
    const currentlyChecked = selectedIds.has(fileId);
    const nextState = !currentlyChecked;

    if (e.shiftKey && lastToggledIdRef.current) {
      const startIdx = sortedFiles.findIndex((f) => f.id === lastToggledIdRef.current);
      const endIdx = sortedFiles.findIndex((f) => f.id === fileId);
      if (startIdx !== -1 && endIdx !== -1) {
        const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        const rangeIds = sortedFiles.slice(from, to + 1).map((f) => f.id);
        onSelectRange(rangeIds, nextState);
        lastToggledIdRef.current = fileId;
        return;
      }
    }

    onToggleSelectId(fileId);
    lastToggledIdRef.current = fileId;
  };

  // Keyboard ArrowUp / ArrowDown navigation + Delete to remove from working list
  useEffect(() => {
    if (keyboardNavDisabled || sortedFiles.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Delete") {
        if (selectedIds.size > 0) {
          e.preventDefault();
          onRemoveSelected();
        } else if (activeFileId) {
          e.preventDefault();
          onRemoveFile(activeFileId);
        }
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const idx = sortedFiles.findIndex((f) => f.id === activeFileId);
      const nextIdx =
        e.key === "ArrowDown"
          ? idx < 0
            ? 0
            : Math.min(sortedFiles.length - 1, idx + 1)
          : idx <= 0
          ? 0
          : idx - 1;
      const nextFile = sortedFiles[nextIdx];
      if (nextFile) {
        onSelectActiveFile(nextFile.id);
        rowRefs.current
          .get(nextFile.id)
          ?.scrollIntoView({ block: "nearest" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    keyboardNavDisabled,
    sortedFiles,
    activeFileId,
    selectedIds.size,
    onSelectActiveFile,
    onRemoveFile,
    onRemoveSelected,
  ]);

  const allVisibleSelected =
    sortedFiles.length > 0 && sortedFiles.every((f) => selectedIds.has(f.id));

  const renderSortButton = (key: SortKey, label: string) => {
    const active = sortKey === key;
    const arrow = active ? (sortDir === "asc" ? " ▲" : " ▼") : "";
    return (
      <button
        type="button"
        onClick={() => toggleSort(key)}
        className={`inline-flex items-center gap-1 text-left font-semibold transition-colors hover:text-[#1C1B18] dark:hover:text-[#F2EFE9] ${
          active ? "text-[#9A4206] dark:text-safelight-300" : ""
        }`}
      >
        <span>{label}</span>
        {arrow && <span className="text-[9px]" aria-hidden="true">{arrow}</span>}
      </button>
    );
  };

  const renderHealthBadge = (file: MediaFile) => {
    if (file.health === "corrupted") {
      return (
        <span className="inline-flex items-center gap-1 rounded border border-[#B91C1C]/40 bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-[#B91C1C] dark:border-[#FCA5A5]/40 dark:bg-red-950/60 dark:text-[#FCA5A5]">
          <CorruptIcon size={13} />
          <span>{t.status.corrupted}</span>
        </span>
      );
    }
    if (file.health === "warning") {
      return (
        <span className="inline-flex items-center gap-1 rounded border border-[#9A4206]/40 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-[#9A4206] dark:border-safelight-300/40 dark:bg-amber-950/50 dark:text-safelight-300">
          <WarningIcon size={13} />
          <span>{t.status.warning}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded border border-[#15803D]/40 bg-green-50 px-1.5 py-0.5 text-[11px] font-medium text-[#15803D] dark:border-[#4ADE80]/40 dark:bg-green-950/50 dark:text-[#4ADE80]">
        <CheckCircleIcon size={13} />
        <span>{t.status.healthy}</span>
      </span>
    );
  };

  const renderSuggestionCell = (file: MediaFile) => {
    const hasExtMismatch =
      file.issues.some((i) => i.code === "extension_mismatch") &&
      Boolean(file.actual_extension);
    const hasCorruptExif = file.issues.some((i) => i.code === "corrupt_exif_header");
    const hasVideoIssue = file.issues.some((i) => i.code === "video_container_issue");
    const hasBrokenOrient = file.issues.some((i) => i.code === "broken_orientation");
    const hasUtcShift = file.issues.some((i) => i.code === "utc_timezone_mismatch");
    const hasMissingOrInvalidDate = file.issues.some(
      (i) => i.code === "missing_date" || i.code === "invalid_date"
    );

    const extraActions: string[] = [];
    if (hasExtMismatch && file.actual_extension) {
      extraActions.push(
        fmt(t.workspace.suggestions.renameExt, { ext: file.actual_extension })
      );
    }
    if (hasCorruptExif) extraActions.push(t.workspace.suggestions.rebuildExif);
    if (hasVideoIssue) extraActions.push(t.workspace.suggestions.remuxVideo);
    if (hasBrokenOrient) extraActions.push(t.workspace.suggestions.fixOrientation);

    if (file.suggested_date) {
      return (
        <div>
          <span className="inline-flex items-center gap-1 rounded bg-green-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#15803D] dark:bg-green-950/50 dark:text-[#4ADE80]">
            {file.suggested_source === "oldest_valid_tag" ? "Sync OS: " : ""}
            {file.suggested_date}
          </span>
          <div className="mt-0.5 text-[10px] text-[#57534E] dark:text-[#B5AFA6]">
            {t.sources[file.suggested_source]}
            {extraActions.length > 0 ? ` + ${extraActions.join(", ")}` : ""}
          </div>
        </div>
      );
    }

    if (extraActions.length > 0) {
      const subLabel = hasCorruptExif
        ? t.workspace.suggestions.rebuildExifSub
        : hasVideoIssue
        ? t.workspace.suggestions.remuxVideoSub
        : "";
      return (
        <div>
          <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#9A4206] dark:bg-amber-950/50 dark:text-safelight-300">
            {extraActions.join(" + ")}
          </span>
          {subLabel && (
            <div className="mt-0.5 text-[10px] text-[#57534E] dark:text-[#B5AFA6]">
              {subLabel}
            </div>
          )}
        </div>
      );
    }

    if (hasUtcShift) {
      return (
        <span className="inline-flex items-center rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-[#9A4206] dark:bg-amber-950/50 dark:text-safelight-300">
          {t.workspace.suggestions.shiftTimezone}
        </span>
      );
    }

    if (hasMissingOrInvalidDate) {
      return (
        <span className="text-[11px] font-medium text-[#9A4206] dark:text-safelight-300">
          {t.workspace.suggestions.manualDate}
        </span>
      );
    }

    return (
      <span className="text-[11px] text-[#57534E] dark:text-[#B5AFA6]">
        {t.sources[file.suggested_source]}
      </span>
    );
  };

  const scanPercent =
    scanProgress && scanProgress.total > 0
      ? Math.round((scanProgress.current / scanProgress.total) * 100)
      : 0;

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-paper-50 dark:bg-darkroom-950">
      {/* Search + Result Counter + Clear + View Toggle Bar */}
      <div className="flex flex-nowrap items-center justify-between gap-2 border-b border-paper-300 bg-white px-3 py-2 dark:border-darkroom-700 dark:bg-darkroom-900/70">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <label htmlFor="workspace-search" className="sr-only">
            {t.workspace.searchPlaceholder}
          </label>
          <div className="relative w-full max-w-sm">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#57534E] dark:text-[#B5AFA6]">
              <SearchIcon size={14} />
            </span>
            <input
              id="workspace-search"
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t.workspace.searchPlaceholder}
              className="h-8 w-full rounded-md border border-paper-300 bg-paper-50 pl-8 pr-3 text-xs text-[#1C1B18] placeholder:text-[#57534E] focus:border-[#9A4206] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:placeholder:text-[#B5AFA6] dark:focus:border-safelight-400"
            />
          </div>

          {totalFilesCount > 0 && (
            <span className="shrink-0 rounded bg-paper-100 px-2 py-1 font-mono text-[11px] tabular-nums text-[#57534E] dark:bg-darkroom-800 dark:text-[#B5AFA6]">
              {fmt(t.workspace.showingCount, {
                visible: sortedFiles.length,
                total: totalFilesCount,
              })}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {viewMode === "grid" && sortedFiles.length > 0 && (
            <label className="inline-flex h-8 items-center gap-1.5 rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={onToggleSelectAllVisible}
                className="h-3.5 w-3.5 accent-[#9A4206] dark:accent-safelight-400"
              />
              <span>{t.workspace.selectAllShort}</span>
            </label>
          )}

          {totalFilesCount > 0 && (
            <button
              type="button"
              onClick={onClearWorkspace}
              disabled={isScanning}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs font-medium text-[#57534E] transition-colors hover:bg-paper-200 hover:text-[#1C1B18] disabled:opacity-40 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#B5AFA6] dark:hover:bg-darkroom-700 dark:hover:text-[#F2EFE9]"
            >
              <CloseIcon size={13} />
              <span>{t.workspace.clearList}</span>
            </button>
          )}

          <div className="flex items-center gap-1 rounded-md border border-paper-300 bg-paper-100 p-0.5 dark:border-darkroom-700 dark:bg-darkroom-800">
            <button
              type="button"
              onClick={() => onViewModeChange("table")}
              aria-pressed={viewMode === "table"}
              className={`inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors ${
                viewMode === "table"
                  ? "bg-white text-[#1C1B18] shadow-sm dark:bg-darkroom-700 dark:text-[#F2EFE9]"
                  : "text-[#57534E] hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:text-[#F2EFE9]"
              }`}
            >
              <TableIcon size={14} />
              <span>{t.workspace.tableView}</span>
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange("grid")}
              aria-pressed={viewMode === "grid"}
              className={`inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors ${
                viewMode === "grid"
                  ? "bg-white text-[#1C1B18] shadow-sm dark:bg-darkroom-700 dark:text-[#F2EFE9]"
                  : "text-[#57534E] hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:text-[#F2EFE9]"
              }`}
            >
              <GridIcon size={14} />
              <span>{t.workspace.gridView}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Contextual Selection Action Bar (only shown when files are checked) */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#9A4206]/30 bg-amber-50/70 px-3 py-1.5 text-xs dark:border-safelight-400/30 dark:bg-amber-950/25">
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold tabular-nums text-[#9A4206] dark:text-safelight-300">
              {fmt(t.workspace.selectedCount, { count: selectedIds.size })}
            </span>
            <button
              type="button"
              onClick={onClearSelection}
              className="text-[11px] text-[#57534E] underline hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:text-[#F2EFE9]"
            >
              {t.workspace.clearSelection}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenSmartRepair}
              className="inline-flex h-7 items-center gap-1 rounded bg-[#9A4206] px-2.5 text-[11px] font-semibold text-white hover:bg-[#7C3505] dark:bg-safelight-400 dark:text-[#121110] dark:hover:bg-safelight-300"
            >
              <WrenchIcon size={13} />
              <span>{t.topBar.smartRepair}</span>
            </button>
            <button
              type="button"
              onClick={onOpenAutoRotate}
              className="inline-flex h-7 items-center gap-1 rounded border border-paper-300 bg-white px-2.5 text-[11px] font-medium text-[#1C1B18] hover:bg-paper-100 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
            >
              <RotateCwIcon size={13} />
              <span>Auto-Rotate</span>
            </button>
            <button
              type="button"
              onClick={onOpenTimeShift}
              className="inline-flex h-7 items-center gap-1 rounded border border-paper-300 bg-white px-2.5 text-[11px] font-medium text-[#1C1B18] hover:bg-paper-100 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
            >
              <ClockIcon size={13} />
              <span>{t.topBar.timeShift}</span>
            </button>
            <button
              type="button"
              onClick={onOpenBatchEdit}
              className="inline-flex h-7 items-center gap-1 rounded border border-paper-300 bg-white px-2.5 text-[11px] font-medium text-[#1C1B18] hover:bg-paper-100 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
            >
              <TagIcon size={13} />
              <span>{t.topBar.batchEdit}</span>
            </button>
          </div>
        </div>
      )}

      {/* Non-flickering inline progress strip when rescanning/appending with existing files */}
      {isScanning && totalFilesCount > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="border-b border-paper-300 bg-amber-50/70 px-3 py-1.5 dark:border-darkroom-700 dark:bg-darkroom-800/80"
        >
          <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-[#1C1B18] dark:text-[#F2EFE9]">
            <span className="font-medium">{t.workspace.loadingTitle}</span>
            <div className="flex items-center gap-2">
              {scanProgress && scanProgress.total > 0 && (
                <span className="font-mono tabular-nums text-[#57534E] dark:text-[#B5AFA6]">
                  {fmt(t.workspace.progressCount, {
                    current: scanProgress.current,
                    total: scanProgress.total,
                    percent: scanPercent,
                  })}
                </span>
              )}
              <button
                type="button"
                onClick={onCancelScan}
                className="rounded border border-[#B91C1C]/40 bg-white px-2 py-0.5 text-[10px] font-semibold text-[#B91C1C] hover:bg-red-50 dark:border-[#FCA5A5]/40 dark:bg-darkroom-900 dark:text-[#FCA5A5] dark:hover:bg-red-950/50"
              >
                {t.workspace.cancelScan}
              </button>
            </div>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-paper-200 dark:bg-darkroom-950">
            <div
              className="h-full bg-[#9A4206] transition-[width] duration-150 dark:bg-safelight-400"
              style={{ width: `${scanProgress && scanProgress.total > 0 ? scanPercent : 35}%` }}
            />
          </div>
        </div>
      )}

      {/* Main Content Area: Loading with live Progress / Error / Empty / Data */}
      <div className="flex-1 overflow-auto">
        {isScanning && totalFilesCount === 0 ? (
          <div
            className="flex h-full flex-col items-center justify-center p-8 text-center"
            role="status"
            aria-live="polite"
          >
            <div className="w-full max-w-md rounded-lg border border-paper-300 bg-white p-6 dark:border-darkroom-700 dark:bg-darkroom-900">
              <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-paper-300 border-t-[#9A4206] dark:border-darkroom-700 dark:border-t-safelight-400" />
              <h2 className="text-sm font-semibold text-[#1C1B18] dark:text-[#F2EFE9]">
                {t.workspace.loadingTitle}
              </h2>
              <p className="mt-1 text-xs text-[#57534E] dark:text-[#B5AFA6]">
                {t.workspace.loadingDesc}
              </p>

              {scanProgress && scanProgress.total > 0 && (
                <div className="mt-4 space-y-1.5 text-left">
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-[#1C1B18] dark:text-[#F2EFE9]">
                    <span>
                      {fmt(t.workspace.progressCount, {
                        current: scanProgress.current,
                        total: scanProgress.total,
                        percent: scanPercent,
                      })}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-paper-200 dark:bg-darkroom-800">
                    <div
                      className="h-full bg-[#9A4206] transition-[width] duration-150 dark:bg-safelight-400"
                      style={{ width: `${scanPercent}%` }}
                    />
                  </div>
                  {scanProgress.current_file && (
                    <p className="truncate font-mono text-[10px] text-[#57534E] dark:text-[#B5AFA6]">
                      {scanProgress.current_file}
                    </p>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={onCancelScan}
                className="mt-4 inline-flex h-8 items-center rounded-md border border-[#B91C1C]/40 bg-paper-50 px-3.5 text-xs font-semibold text-[#B91C1C] hover:bg-red-50 dark:border-[#FCA5A5]/40 dark:bg-darkroom-800 dark:text-[#FCA5A5] dark:hover:bg-red-950/40"
              >
                {t.workspace.cancelScan}
              </button>
            </div>
          </div>
        ) : scanError ? (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center" role="alert">
            <CorruptIcon size={32} className="mb-2 text-[#B91C1C] dark:text-[#FCA5A5]" />
            <h2 className="text-sm font-semibold text-[#1C1B18] dark:text-[#F2EFE9]">
              {t.workspace.errorTitle}
            </h2>
            <p className="mt-1 max-w-md font-mono text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
              {scanError}
            </p>
            <button
              type="button"
              onClick={onRetryScan}
              className="mt-4 inline-flex h-9 items-center rounded-md bg-[#9A4206] px-4 text-xs font-semibold text-white hover:bg-[#7C3505] dark:bg-safelight-400 dark:text-[#121110]"
            >
              {t.workspace.retry}
            </button>
          </div>
        ) : totalFilesCount === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center">
            <div className="max-w-md rounded-lg border-2 border-dashed border-paper-300 bg-white p-7 dark:border-darkroom-700 dark:bg-darkroom-900">
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-md bg-paper-100 text-[#9A4206] dark:bg-darkroom-800 dark:text-safelight-300">
                <FolderIcon size={24} />
              </div>
              <h2 className="text-base font-semibold text-[#1C1B18] dark:text-[#F2EFE9]">
                {t.workspace.emptyFirstRunTitle}
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-[#57534E] dark:text-[#B5AFA6]">
                {t.workspace.emptyFirstRunDesc}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onOpenFolder}
                  className="inline-flex h-10 items-center gap-1.5 rounded-md bg-[#9A4206] px-4 text-xs font-semibold text-white hover:bg-[#7C3505] dark:bg-safelight-400 dark:text-[#121110] dark:hover:bg-safelight-300"
                >
                  <FolderIcon size={15} />
                  <span>{t.topBar.openFolder}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenFiles}
                  className="inline-flex h-10 items-center gap-1.5 rounded-md border border-paper-300 bg-paper-50 px-4 text-xs font-medium text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
                >
                  <PhotoIcon size={15} />
                  <span>{t.topBar.openFiles}</span>
                </button>
              </div>
            </div>
          </div>
        ) : sortedFiles.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center">
            <h2 className="text-sm font-semibold text-[#1C1B18] dark:text-[#F2EFE9]">
              {t.workspace.emptyFilteredTitle}
            </h2>
            <p className="mt-1 max-w-md text-xs text-[#57534E] dark:text-[#B5AFA6]">
              {t.workspace.emptyFilteredDesc}
            </p>
            <button
              type="button"
              onClick={onResetFilter}
              className="mt-4 inline-flex h-9 items-center rounded-md border border-paper-300 bg-white px-4 text-xs font-medium text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
            >
              {t.workspace.resetFilter}
            </button>
          </div>
        ) : viewMode === "table" ? (
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-paper-300 bg-paper-100 text-[11px] font-semibold text-[#57534E] dark:border-darkroom-700 dark:bg-darkroom-900 dark:text-[#B5AFA6]">
              <tr>
                <th className="w-10 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={onToggleSelectAllVisible}
                    aria-label={t.workspace.selectAll}
                    className="h-4 w-4 accent-[#9A4206] dark:accent-safelight-400"
                  />
                </th>
                <th
                  className="px-3 py-2.5"
                  aria-sort={sortKey === "file" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                >
                  {renderSortButton("file", t.workspace.columns.file)}
                </th>
                <th
                  className="px-3 py-2.5"
                  aria-sort={sortKey === "status" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                >
                  {renderSortButton("status", t.workspace.columns.status)}
                </th>
                <th
                  className="px-3 py-2.5"
                  aria-sort={sortKey === "currentDate" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                >
                  {renderSortButton("currentDate", t.workspace.columns.currentDate)}
                </th>
                <th
                  className="hidden px-3 py-2.5 2xl:table-cell"
                  aria-sort={sortKey === "osDate" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                >
                  {renderSortButton("osDate", t.workspace.columns.osDate)}
                </th>
                <th
                  className="px-3 py-2.5"
                  aria-sort={sortKey === "suggestion" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                >
                  {renderSortButton("suggestion", t.workspace.columns.suggestion)}
                </th>
                <th className="w-9 px-2 py-2.5" aria-label={t.workspace.removeFile} />
              </tr>
            </thead>
            <tbody className="divide-y divide-paper-200 dark:divide-darkroom-800">
              {sortedFiles.map((file) => {
                const isActive = file.id === activeFileId;
                const isChecked = selectedIds.has(file.id);
                const currentDate = file.date_original ?? file.date_create;
                return (
                  <tr
                    key={file.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(file.id, el);
                      else rowRefs.current.delete(file.id);
                    }}
                    onClick={() => onSelectActiveFile(file.id)}
                    className={`group transition-colors ${
                      isActive
                        ? "bg-amber-50/80 dark:bg-darkroom-800"
                        : "bg-white hover:bg-paper-100 dark:bg-darkroom-950 dark:hover:bg-darkroom-900"
                    }`}
                  >
                    <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {}}
                        onClick={(e) => handleCheckboxClick(e, file.id)}
                        aria-label={file.file_name}
                        className="h-4 w-4 accent-[#9A4206] dark:accent-safelight-400"
                      />
                    </td>
                    <td className="max-w-[240px] px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => onSelectActiveFile(file.id)}
                        className="flex w-full items-center gap-2.5 text-left"
                      >
                        <div className="h-9 w-9 shrink-0 overflow-hidden rounded border border-paper-300 bg-paper-100 dark:border-darkroom-700 dark:bg-darkroom-800">
                          <MediaThumb file={file} width={36} height={36} mediaVersion={mediaVersion} />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[#1C1B18] dark:text-[#F2EFE9]">
                            {file.file_name}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-[#57534E] dark:text-[#B5AFA6]">
                            <span className="rounded bg-paper-200 px-1 py-0.2 font-mono text-[10px] uppercase text-[#1C1B18] dark:bg-darkroom-800 dark:text-[#F2EFE9]">
                              {file.extension}
                            </span>
                            <span className="truncate">
                              {file.folder_name} · {formatBytes(file.size_bytes)}
                            </span>
                          </div>
                        </div>
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">{renderHealthBadge(file)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] tabular-nums">
                      <div className="text-[#1C1B18] dark:text-[#F2EFE9]">
                        {currentDate && !currentDate.startsWith("0000") ? (
                          currentDate
                        ) : (
                          <span className="font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
                            {currentDate || "(missing)"}
                          </span>
                        )}
                      </div>
                      {file.os_modified && (
                        <div className="mt-0.5 text-[10px] text-[#57534E] dark:text-[#B5AFA6] 2xl:hidden">
                          OS: {file.os_modified}
                        </div>
                      )}
                    </td>
                    <td className="hidden whitespace-nowrap px-3 py-2.5 font-mono text-[11px] tabular-nums text-[#57534E] dark:text-[#B5AFA6] 2xl:table-cell">
                      {file.os_modified ?? "-"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {renderSuggestionCell(file)}
                    </td>
                    <td className="px-2 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => onRemoveFile(file.id)}
                        aria-label={`${t.workspace.removeFile}: ${file.file_name}`}
                        title={t.workspace.removeFile}
                        className="inline-flex h-7 w-7 items-center justify-center rounded text-[#57534E] opacity-40 transition-opacity hover:bg-paper-200 hover:text-[#1C1B18] focus-visible:opacity-100 group-hover:opacity-100 dark:text-[#B5AFA6] dark:hover:bg-darkroom-700 dark:hover:text-[#F2EFE9]"
                      >
                        <CloseIcon size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {sortedFiles.map((file) => {
              const isActive = file.id === activeFileId;
              const isChecked = selectedIds.has(file.id);
              return (
                <div
                  key={file.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(file.id, el);
                    else rowRefs.current.delete(file.id);
                  }}
                  className={`flex flex-col overflow-hidden rounded-md border bg-white transition-colors dark:bg-darkroom-900 ${
                    isActive
                      ? "border-[#9A4206] ring-1 ring-[#9A4206] dark:border-safelight-400 dark:ring-safelight-400"
                      : "border-paper-300 dark:border-darkroom-700"
                  }`}
                >
                  <div className="relative aspect-[4/3] w-full bg-paper-200 dark:bg-darkroom-800">
                    <button
                      type="button"
                      onClick={() => onSelectActiveFile(file.id)}
                      className="flex h-full w-full items-center justify-center overflow-hidden"
                      aria-label={file.file_name}
                    >
                      <MediaThumb file={file} width={240} height={180} mediaVersion={mediaVersion} />
                    </button>
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => {}}
                      onClick={(e) => handleCheckboxClick(e, file.id)}
                      aria-label={file.file_name}
                      className="absolute left-2 top-2 h-4 w-4 accent-[#9A4206] dark:accent-safelight-400"
                    />
                    <button
                      type="button"
                      onClick={() => onRemoveFile(file.id)}
                      aria-label={`${t.workspace.removeFile}: ${file.file_name}`}
                      title={t.workspace.removeFile}
                      className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded bg-black/65 text-white hover:bg-black/85"
                    >
                      <CloseIcon size={12} />
                    </button>
                  </div>
                  <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5">
                    <div
                      className="truncate text-xs font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
                      title={file.file_name}
                    >
                      {file.file_name}
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      {renderHealthBadge(file)}
                      <span className="truncate font-mono text-[10px] tabular-nums text-[#57534E] dark:text-[#B5AFA6]">
                        {(file.date_original ?? file.suggested_date ?? "-").slice(0, 10)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
};
