import React, { useEffect, useRef, useState } from "react";
import type { Dict } from "../i18n/id";
import { fmt, type Lang } from "../i18n";
import type { EngineStatus } from "../types/metadata";
import {
  ChevronDownIcon,
  ClockIcon,
  FolderIcon,
  MoonIcon,
  PhotoIcon,
  PlusIcon,
  RefreshIcon,
  RotateCwIcon,
  SettingsIcon,
  SidebarIcon,
  SunIcon,
  TagIcon,
  UndoIcon,
  WrenchIcon,
} from "./Icons";

type OpenMenuId = "open" | "tools" | "settings" | null;

interface TopBarProps {
  t: Dict;
  lang: Lang;
  onSetLang: (l: Lang) => void;
  theme: "light" | "dark";
  onSetTheme: (mode: "light" | "dark") => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  recursive: boolean;
  onToggleRecursive: () => void;
  engineStatus: EngineStatus | null;
  hasFiles: boolean;
  targetCount: number;
  isUsingSelection: boolean;
  hasScannedPaths: boolean;
  isScanning: boolean;
  undoCount: number;
  onOpenFolder: () => void;
  onOpenFiles: () => void;
  onRescan: () => void;
  onOpenSmartRepair: () => void;
  onOpenTimeShift: () => void;
  onOpenBatchEdit: () => void;
  onOpenAutoRotate: () => void;
  onExportCsv: () => void;
  onOpenUndoDrawer: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  t,
  lang,
  onSetLang,
  theme,
  onSetTheme,
  sidebarOpen,
  onToggleSidebar,
  inspectorOpen,
  onToggleInspector,
  recursive,
  onToggleRecursive,
  engineStatus,
  hasFiles,
  targetCount,
  isUsingSelection,
  hasScannedPaths,
  isScanning,
  undoCount,
  onOpenFolder,
  onOpenFiles,
  onRescan,
  onOpenSmartRepair,
  onOpenTimeShift,
  onOpenBatchEdit,
  onOpenAutoRotate,
  onExportCsv,
  onOpenUndoDrawer,
}) => {
  const [openMenu, setOpenMenu] = useState<OpenMenuId>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onMouseDown = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  const targetBadgeText = isUsingSelection
    ? fmt(t.topBar.targetSelectedBadge, { count: targetCount })
    : fmt(t.topBar.targetVisibleBadge, { count: targetCount });

  return (
    <header
      ref={headerRef}
      className="relative z-30 flex h-[52px] shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-paper-300 bg-white px-3 dark:border-darkroom-700 dark:bg-darkroom-900"
    >
      {/* Left: Sidebar Toggle + App Identity + Unified Open Dropdown */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-expanded={sidebarOpen}
          aria-label={t.topBar.toggleSidebar}
          title={t.topBar.toggleSidebar}
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors ${
            sidebarOpen
              ? "border-paper-300 bg-paper-100 text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-600 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
              : "border-paper-300 bg-paper-50 text-[#57534E] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-900 dark:text-[#B5AFA6] dark:hover:bg-darkroom-800"
          }`}
        >
          <SidebarIcon size={16} />
        </button>

        <h1 className="mr-1 truncate whitespace-nowrap text-sm font-semibold tracking-tight text-[#1C1B18] dark:text-[#F2EFE9]">
          {t.appName}
        </h1>

        <div className="h-5 w-px shrink-0 bg-paper-300 dark:bg-darkroom-700" aria-hidden="true" />

        {/* Unified Open Dropdown (+ Buka) */}
        <div className="relative">
          <button
            type="button"
            disabled={isScanning}
            aria-haspopup="menu"
            aria-expanded={openMenu === "open"}
            onClick={() => setOpenMenu((m) => (m === "open" ? null : "open"))}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-[#9A4206] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#7C3505] active:bg-[#662B04] disabled:opacity-50 dark:bg-safelight-400 dark:text-[#121110] dark:hover:bg-safelight-300"
          >
            <PlusIcon size={15} />
            <span>{t.topBar.openMenu}</span>
            <ChevronDownIcon size={13} />
          </button>

          {openMenu === "open" && (
            <div
              role="menu"
              className="absolute left-0 top-full mt-1.5 w-56 rounded-md border border-paper-300 bg-white p-1.5 shadow-lg dark:border-darkroom-700 dark:bg-darkroom-900"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenFolder();
                }}
                className="flex h-9 w-full items-center gap-2.5 rounded px-2.5 text-left text-xs font-medium text-[#1C1B18] hover:bg-paper-100 dark:text-[#F2EFE9] dark:hover:bg-darkroom-800"
              >
                <FolderIcon size={15} className="text-[#9A4206] dark:text-safelight-300" />
                <span>{t.topBar.openFolder}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenFiles();
                }}
                className="flex h-9 w-full items-center gap-2.5 rounded px-2.5 text-left text-xs font-medium text-[#1C1B18] hover:bg-paper-100 dark:text-[#F2EFE9] dark:hover:bg-darkroom-800"
              >
                <PhotoIcon size={15} className="text-[#57534E] dark:text-[#B5AFA6]" />
                <span>{t.topBar.openFiles}</span>
              </button>

              {hasScannedPaths && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenu(null);
                    onRescan();
                  }}
                  className="flex h-9 w-full items-center gap-2.5 rounded px-2.5 text-left text-xs font-medium text-[#1C1B18] hover:bg-paper-100 dark:text-[#F2EFE9] dark:hover:bg-darkroom-800"
                >
                  <RefreshIcon size={15} className="text-[#57534E] dark:text-[#B5AFA6]" />
                  <span>{t.topBar.rescan}</span>
                </button>
              )}

              <div className="my-1 border-t border-paper-200 dark:border-darkroom-800" />

              <label
                className="flex h-9 w-full items-center gap-2.5 rounded px-2.5 text-xs text-[#1C1B18] hover:bg-paper-100 dark:text-[#F2EFE9] dark:hover:bg-darkroom-800"
                title={t.topBar.recursiveHint}
              >
                <input
                  type="checkbox"
                  checked={recursive}
                  onChange={onToggleRecursive}
                  className="h-3.5 w-3.5 accent-[#9A4206] dark:accent-safelight-400"
                />
                <span>{t.topBar.recursiveScan}</span>
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Right: Primary Smart Repair + Tools Dropdown + Undo + Settings Popover + Inspector Toggle */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenSmartRepair}
          disabled={!hasFiles || targetCount === 0 || isScanning}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#9A4206] bg-paper-50 px-3 text-xs font-semibold text-[#9A4206] transition-colors hover:bg-amber-50 active:bg-amber-100 disabled:opacity-40 dark:border-safelight-400 dark:bg-darkroom-800 dark:text-safelight-300 dark:hover:bg-darkroom-700"
        >
          <WrenchIcon size={15} />
          <span>{t.topBar.smartRepair}</span>
          {hasFiles && targetCount > 0 && (
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                isUsingSelection
                  ? "bg-[#9A4206] text-white dark:bg-safelight-400 dark:text-[#121110]"
                  : "bg-paper-200 text-[#1C1B18] dark:bg-darkroom-700 dark:text-[#F2EFE9]"
              }`}
            >
              {targetBadgeText}
            </span>
          )}
        </button>

        {/* Tools Dropdown (Time Shift + Batch Edit) */}
        <div className="relative">
          <button
            type="button"
            disabled={!hasFiles || targetCount === 0 || isScanning}
            aria-haspopup="menu"
            aria-expanded={openMenu === "tools"}
            onClick={() => setOpenMenu((m) => (m === "tools" ? null : "tools"))}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs font-medium text-[#1C1B18] transition-colors hover:bg-paper-200 disabled:opacity-40 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
          >
            <TagIcon size={15} />
            <span>{t.topBar.toolsMenu}</span>
            <ChevronDownIcon size={13} />
          </button>

          {openMenu === "tools" && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-1.5 w-60 rounded-md border border-paper-300 bg-white p-1.5 shadow-lg dark:border-darkroom-700 dark:bg-darkroom-900"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenAutoRotate();
                }}
                className="flex h-9 w-full items-center justify-between rounded px-2.5 text-left text-xs font-medium text-[#1C1B18] hover:bg-paper-100 dark:text-[#F2EFE9] dark:hover:bg-darkroom-800"
              >
                <span className="flex items-center gap-2">
                  <RotateCwIcon size={15} className="text-[#9A4206] dark:text-safelight-300" />
                  <span>{t.topBar.autoRotate}</span>
                </span>
                <span className="font-mono text-[10px] tabular-nums text-[#57534E] dark:text-[#B5AFA6]">
                  {targetCount}
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenTimeShift();
                }}
                className="flex h-9 w-full items-center justify-between rounded px-2.5 text-left text-xs font-medium text-[#1C1B18] hover:bg-paper-100 dark:text-[#F2EFE9] dark:hover:bg-darkroom-800"
              >
                <span className="flex items-center gap-2">
                  <ClockIcon size={15} className="text-[#57534E] dark:text-[#B5AFA6]" />
                  <span>{t.topBar.timeShift}</span>
                </span>
                <span className="font-mono text-[10px] tabular-nums text-[#57534E] dark:text-[#B5AFA6]">
                  {targetCount}
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenBatchEdit();
                }}
                className="flex h-9 w-full items-center justify-between rounded px-2.5 text-left text-xs font-medium text-[#1C1B18] hover:bg-paper-100 dark:text-[#F2EFE9] dark:hover:bg-darkroom-800"
              >
                <span className="flex items-center gap-2">
                  <TagIcon size={15} className="text-[#57534E] dark:text-[#B5AFA6]" />
                  <span>{t.topBar.batchEdit}</span>
                </span>
                <span className="font-mono text-[10px] tabular-nums text-[#57534E] dark:text-[#B5AFA6]">
                  {targetCount}
                </span>
              </button>

              <div className="my-1 border-t border-paper-200 dark:border-darkroom-800" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onExportCsv();
                }}
                className="flex h-9 w-full items-center justify-between rounded px-2.5 text-left text-xs font-medium text-[#1C1B18] hover:bg-paper-100 dark:text-[#F2EFE9] dark:hover:bg-darkroom-800"
              >
                <span className="flex items-center gap-2">
                  <FolderIcon size={15} className="text-[#57534E] dark:text-[#B5AFA6]" />
                  <span>{t.topBar.exportCsv}</span>
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Compact Undo History Button */}
        <button
          type="button"
          onClick={onOpenUndoDrawer}
          aria-label={t.topBar.undoHistory}
          title={t.topBar.undoHistory}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-paper-300 bg-paper-50 px-2.5 text-xs font-medium text-[#1C1B18] transition-colors hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
        >
          <UndoIcon size={15} />
          <span className="hidden xl:inline">{t.topBar.undoHistory}</span>
          {undoCount > 0 && (
            <span className="rounded bg-paper-200 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#1C1B18] dark:bg-darkroom-700 dark:text-[#F2EFE9]">
              {undoCount}
            </span>
          )}
        </button>

        <div className="h-5 w-px shrink-0 bg-paper-300 dark:bg-darkroom-700" aria-hidden="true" />

        {/* Settings Popover (Language + Theme + Engine Status) */}
        <div className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={openMenu === "settings"}
            aria-label={t.topBar.settingsMenu}
            title={t.topBar.settingsMenu}
            onClick={() => setOpenMenu((m) => (m === "settings" ? null : "settings"))}
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors ${
              openMenu === "settings"
                ? "border-[#9A4206] bg-amber-50 text-[#9A4206] dark:border-safelight-400 dark:bg-darkroom-800 dark:text-safelight-300"
                : "border-paper-300 bg-paper-50 text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
            }`}
          >
            <SettingsIcon size={16} />
          </button>

          {openMenu === "settings" && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-1.5 w-64 space-y-3 rounded-md border border-paper-300 bg-white p-3 text-xs shadow-lg dark:border-darkroom-700 dark:bg-darkroom-900"
            >
              {/* Language Switch */}
              <div>
                <p className="mb-1.5 text-[11px] font-semibold text-[#57534E] dark:text-[#B5AFA6]">
                  {t.topBar.languageLabel}
                </p>
                <div className="grid grid-cols-2 gap-1 rounded-md border border-paper-300 bg-paper-100 p-0.5 dark:border-darkroom-700 dark:bg-darkroom-950">
                  <button
                    type="button"
                    onClick={() => onSetLang("id")}
                    className={`h-8 rounded text-xs font-medium transition-colors ${
                      lang === "id"
                        ? "bg-white text-[#1C1B18] shadow-sm dark:bg-darkroom-700 dark:text-[#F2EFE9]"
                        : "text-[#57534E] hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:text-[#F2EFE9]"
                    }`}
                  >
                    Indonesia
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetLang("en")}
                    className={`h-8 rounded text-xs font-medium transition-colors ${
                      lang === "en"
                        ? "bg-white text-[#1C1B18] shadow-sm dark:bg-darkroom-700 dark:text-[#F2EFE9]"
                        : "text-[#57534E] hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:text-[#F2EFE9]"
                    }`}
                  >
                    English
                  </button>
                </div>
              </div>

              {/* Theme Switch */}
              <div>
                <p className="mb-1.5 text-[11px] font-semibold text-[#57534E] dark:text-[#B5AFA6]">
                  {t.topBar.themeLabel}
                </p>
                <div className="grid grid-cols-2 gap-1 rounded-md border border-paper-300 bg-paper-100 p-0.5 dark:border-darkroom-700 dark:bg-darkroom-950">
                  <button
                    type="button"
                    onClick={() => onSetTheme("light")}
                    className={`inline-flex h-8 items-center justify-center gap-1.5 rounded text-xs font-medium transition-colors ${
                      theme === "light"
                        ? "bg-white text-[#1C1B18] shadow-sm dark:bg-darkroom-700 dark:text-[#F2EFE9]"
                        : "text-[#57534E] hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:text-[#F2EFE9]"
                    }`}
                  >
                    <SunIcon size={14} />
                    <span>{t.topBar.themeLight}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetTheme("dark")}
                    className={`inline-flex h-8 items-center justify-center gap-1.5 rounded text-xs font-medium transition-colors ${
                      theme === "dark"
                        ? "bg-white text-[#1C1B18] shadow-sm dark:bg-darkroom-700 dark:text-[#F2EFE9]"
                        : "text-[#57534E] hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:text-[#F2EFE9]"
                    }`}
                  >
                    <MoonIcon size={14} />
                    <span>{t.topBar.themeDark}</span>
                  </button>
                </div>
              </div>

              {/* Engine Readout */}
              {engineStatus && (
                <div className="border-t border-paper-200 pt-2.5 dark:border-darkroom-800">
                  <p className="mb-1 text-[11px] font-semibold text-[#57534E] dark:text-[#B5AFA6]">
                    {t.topBar.engineLabel}
                  </p>
                  <div className="space-y-1 font-mono text-[11px] text-[#1C1B18] dark:text-[#F2EFE9]">
                    <div className="flex items-center justify-between">
                      <span>ExifTool</span>
                      <span
                        className={
                          engineStatus.exiftool_found
                            ? "text-[#15803D] dark:text-[#4ADE80]"
                            : "text-[#B91C1C] dark:text-[#FCA5A5]"
                        }
                      >
                        {engineStatus.exiftool_found
                          ? `v${engineStatus.exiftool_version ?? "OK"}`
                          : "Missing"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>FFmpeg</span>
                      <span
                        className={
                          engineStatus.ffmpeg_found
                            ? "text-[#15803D] dark:text-[#4ADE80]"
                            : "text-[#9A4206] dark:text-safelight-300"
                        }
                      >
                        {engineStatus.ffmpeg_found ? "Ready" : "Missing"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>AI Vision</span>
                      <span
                        className={
                          engineStatus.vision_ready
                            ? "text-[#15803D] dark:text-[#4ADE80]"
                            : "text-[#9A4206] dark:text-safelight-300"
                        }
                      >
                        {engineStatus.vision_ready ? "ONNX Ready" : "Missing"}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Inspector Panel Toggle */}
        <button
          type="button"
          onClick={onToggleInspector}
          aria-expanded={inspectorOpen}
          aria-label={t.topBar.toggleInspector}
          title={t.topBar.toggleInspector}
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors ${
            inspectorOpen
              ? "border-[#9A4206] bg-amber-50 text-[#9A4206] dark:border-safelight-400 dark:bg-darkroom-800 dark:text-safelight-300"
              : "border-paper-300 bg-paper-50 text-[#57534E] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-900 dark:text-[#B5AFA6] dark:hover:bg-darkroom-800"
          }`}
        >
          <SidebarIcon size={16} className="rotate-180" />
        </button>
      </div>
    </header>
  );
};
