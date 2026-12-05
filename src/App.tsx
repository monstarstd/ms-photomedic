import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { fmt, getDict, type Lang } from "./i18n";
import {
  applyRepairs,
  applyRotations,
  cancelScan,
  deleteSessionBackups,
  exportAuditCsv,
  formatBytes,
  getEngineStatus,
  isTauriRuntime,
  listUndoSessions,
  pickAuditCsvSavePath,
  pickFolder,
  pickMediaFiles,
  previewSmartRepair,
  rollbackSession,
  scanPaths,
} from "./lib/api";
import type {
  ApplyOptions,
  ApplyResult,
  EngineStatus,
  GpsCoords,
  HealthFilter,
  MediaFile,
  ProgressEvent,
  RepairOperation,
  RotateTask,
  UndoSession,
} from "./types/metadata";
import { TopBar } from "./components/TopBar";
import { HealthSidebar, type FilterCounts } from "./components/HealthSidebar";
import { FileWorkspace } from "./components/FileWorkspace";
import { InspectorPanel } from "./components/InspectorPanel";
import { BatchModal, type BatchModalMode } from "./components/BatchModal";
import { AutoRotateModal } from "./components/AutoRotateModal";
import { clearThumbCache } from "./components/MediaThumb";
import { GpsMapPicker } from "./components/GpsMapPicker";
import { UndoDrawer } from "./components/UndoDrawer";
import { RepairResultModal } from "./components/RepairResultModal";
import { CloseIcon, FolderIcon } from "./components/Icons";

interface ToastMessage {
  id: number;
  key: string;
  kind: "info" | "success" | "error";
  text: string;
}

export function App() {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem("ms-mc-lang");
    return saved === "en" ? "en" : "id";
  });
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("ms-mc-theme");
    return saved === "light" ? "light" : "dark";
  });

  const t = getDict(lang);

  useEffect(() => {
    localStorage.setItem("ms-mc-lang", lang);
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    localStorage.setItem("ms-mc-theme", theme);
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorWidth, setInspectorWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem("ms-mc-inspector-w"));
    return saved >= 280 && saved <= 560 ? saved : 340;
  });
  const isResizingRef = useRef(false);
  const [recursive, setRecursive] = useState(true);
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null);
  const [scannedPaths, setScannedPaths] = useState<string[]>([]);
  const [files, setFiles] = useState<MediaFile[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ProgressEvent | null>(null);
  const [applyProgress, setApplyProgress] = useState<ProgressEvent | null>(null);
  const [rotateScanProgress, setRotateScanProgress] = useState<ProgressEvent | null>(null);
  const [rotateApplyProgress, setRotateApplyProgress] = useState<ProgressEvent | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [mediaVersion, setMediaVersion] = useState(0);

  const [activeFilter, setActiveFilter] = useState<HealthFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeFileId, setActiveFileId] = useState<string | null>(null);

  // Modals & Drawers
  const [batchModalMode, setBatchModalMode] = useState<BatchModalMode>(null);
  const [autoRotateOpen, setAutoRotateOpen] = useState(false);
  const [singleOps, setSingleOps] = useState<RepairOperation[] | undefined>(undefined);
  const [isApplying, setIsApplying] = useState(false);
  const [isRotating, setIsRotating] = useState(false);

  const [gpsPickerState, setGpsPickerState] = useState<{
    open: boolean;
    initial: GpsCoords | null;
    callback: ((c: GpsCoords) => void) | null;
  }>({ open: false, initial: null, callback: null });

  const [undoOpen, setUndoOpen] = useState(false);
  const [undoSessions, setUndoSessions] = useState<UndoSession[]>([]);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);
  const [deletingBackupId, setDeletingBackupId] = useState<string | null>(null);
  const [lastApplyResult, setLastApplyResult] = useState<ApplyResult | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const scannedPathsRef = useRef<string[]>([]);
  const excludedIdsRef = useRef<Set<string>>(new Set());
  const recursiveRef = useRef<boolean>(recursive);
  const scanSeqRef = useRef<number>(0);

  useEffect(() => {
    scannedPathsRef.current = scannedPaths;
  }, [scannedPaths]);

  useEffect(() => {
    recursiveRef.current = recursive;
  }, [recursive]);

  const pushToast = useCallback(
    (kind: ToastMessage["kind"], text: string, key = "general") => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      const existingTimer = toastTimersRef.current.get(key);
      if (existingTimer) {
        window.clearTimeout(existingTimer);
      }

      setToasts((prev) => {
        const withoutSameKey = prev.filter((item) => item.key !== key);
        return [...withoutSameKey.slice(-1), { id, key, kind, text }];
      });

      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
        toastTimersRef.current.delete(key);
      }, 4500);
      toastTimersRef.current.set(key, timer);
    },
    []
  );

  const refreshUndoSessions = useCallback(async () => {
    try {
      const list = await listUndoSessions();
      setUndoSessions(list);
    } catch {
      // ignore in non-tauri preview
    }
  }, []);

  useEffect(() => {
    getEngineStatus()
      .then(setEngineStatus)
      .catch(() => {});
    refreshUndoSessions();
  }, [refreshUndoSessions]);

  useEffect(() => {
    localStorage.setItem("ms-mc-inspector-w", String(inspectorWidth));
  }, [inspectorWidth]);

  // Listen to real-time backend scan/apply progress events (strict single-mount cleanup)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    listen<ProgressEvent>("task-progress", (event) => {
      if (disposed) return;
      if (event.payload.stage === "scan") {
        setScanProgress(event.payload);
      } else if (event.payload.stage === "apply") {
        setApplyProgress(event.payload);
      } else if (event.payload.stage === "rotate_scan") {
        setRotateScanProgress(event.payload);
      } else if (event.payload.stage === "rotate_apply") {
        setRotateApplyProgress(event.payload);
      }
    })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, []);

  // Resizable Inspector drag listeners
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!isResizingRef.current) return;
      const next = Math.min(560, Math.max(280, window.innerWidth - e.clientX));
      setInspectorWidth(next);
    };
    const onUp = () => {
      if (isResizingRef.current) {
        isResizingRef.current = false;
        document.body.style.cursor = "";
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  const runScan = useCallback(
    async (
      paths: string[],
      isRecursive: boolean,
      opts?: { silent?: boolean; append?: boolean }
    ) => {
      if (paths.length === 0) return;
      const mySeq = ++scanSeqRef.current;
      const isAppend = Boolean(opts?.append);

      setIsScanning(true);
      setScanProgress(null);
      setScanError(null);
      try {
        const rawResult = await scanPaths(paths, isRecursive);
        // Ignore stale scan if a newer scan started while awaiting
        if (mySeq !== scanSeqRef.current) return;

        const norm = (s: string) => s.replace(/\\/g, "/").toLowerCase();
        // If user explicitly drops/adds files, un-exclude them so they appear again
        if (isAppend) {
          for (const p of paths) {
            excludedIdsRef.current.delete(norm(p));
          }
          for (const f of rawResult) {
            excludedIdsRef.current.delete(norm(f.id));
          }
        }
        const result = rawResult.filter(
          (f) => !excludedIdsRef.current.has(norm(f.id))
        );

        if (isAppend) {
          setScannedPaths((prev) => {
            const seen = new Set(prev.map(norm));
            const next = [...prev];
            for (const p of paths) {
              if (!seen.has(norm(p))) {
                seen.add(norm(p));
                next.push(p);
              }
            }
            return next;
          });
          setFiles((prev) => {
            const map = new Map<string, MediaFile>();
            for (const f of prev) map.set(norm(f.id), f);
            for (const f of result) map.set(norm(f.id), f);
            return Array.from(map.values()).sort((a, b) =>
              a.file_name.toLowerCase().localeCompare(b.file_name.toLowerCase())
            );
          });
          if (result.length > 0) {
            setActiveFileId(result[0].id);
          }
        } else {
          setScannedPaths(paths);
          setFiles(result);
          setSelectedIds(new Set());
          setActiveFileId((prev) =>
            prev && result.some((f) => f.id === prev) ? prev : result[0]?.id ?? null
          );
        }

        if (!opts?.silent) {
          pushToast(
            "info",
            fmt(t.toasts.scanDone, { count: result.length }),
            "scan"
          );
        }
      } catch (err) {
        if (mySeq !== scanSeqRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("SCAN_CANCELLED")) {
          pushToast("info", t.toasts.scanCancelled, "scan");
        } else {
          setScanError(msg);
        }
      } finally {
        if (mySeq === scanSeqRef.current) {
          setIsScanning(false);
          setScanProgress(null);
        }
      }
    },
    [pushToast, t.toasts.scanDone]
  );

  const runScanRef = useRef(runScan);
  useEffect(() => {
    runScanRef.current = runScan;
  }, [runScan]);

  // Prevent browser WebView from navigating away when dragging files onto the window
  useEffect(() => {
    const prevent = (e: DragEvent) => {
      e.preventDefault();
    };
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
    };
  }, []);

  // Native Tauri drag-and-drop: mounted ONCE with async disposal guard so listeners never duplicate
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    getCurrentWindow()
      .onDragDropEvent((event) => {
        if (disposed) return;
        if (event.payload.type === "enter" || event.payload.type === "over") {
          setIsDraggingOver(true);
        } else if (event.payload.type === "leave") {
          setIsDraggingOver(false);
        } else if (event.payload.type === "drop") {
          setIsDraggingOver(false);
          if (event.payload.paths.length > 0) {
            const hasExisting = scannedPathsRef.current.length > 0;
            runScanRef.current(event.payload.paths, recursiveRef.current, {
              append: hasExisting,
            });
          }
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, []);

  const handleOpenFolder = async () => {
    try {
      const picked = await pickFolder();
      if (picked && picked.length > 0) {
        excludedIdsRef.current.clear();
        await runScan(picked, recursive);
      }
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleOpenFiles = async () => {
    try {
      const picked = await pickMediaFiles();
      if (picked && picked.length > 0) {
        await runScan(picked, false, { append: scannedPathsRef.current.length > 0 });
      }
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : String(err), "error");
    }
  };

  const counts: FilterCounts = useMemo(() => {
    return {
      all: files.length,
      issues: files.filter((f) => f.health !== "healthy").length,
      corrupted: files.filter(
        (f) =>
          f.health === "corrupted" ||
          f.issues.some(
            (i) => i.code === "corrupt_exif_header" || i.code === "video_container_issue"
          )
      ).length,
      missing_or_invalid_date: files.filter((f) =>
        f.issues.some((i) => i.code === "missing_date" || i.code === "invalid_date")
      ).length,
      os_mismatch: files.filter((f) =>
        f.issues.some(
          (i) => i.code === "os_timestamp_mismatch" || i.code === "utc_timezone_mismatch"
        )
      ).length,
      takeout: files.filter((f) => Boolean(f.takeout_json_path)).length,
      video: files.filter((f) => f.media_type === "video").length,
      healthy: files.filter((f) => f.health === "healthy").length,
    };
  }, [files]);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return files.filter((f) => {
      if (activeFilter === "issues") {
        if (f.health === "healthy") return false;
      } else if (activeFilter === "corrupted") {
        const hit =
          f.health === "corrupted" ||
          f.issues.some(
            (i) => i.code === "corrupt_exif_header" || i.code === "video_container_issue"
          );
        if (!hit) return false;
      } else if (activeFilter === "missing_or_invalid_date") {
        if (!f.issues.some((i) => i.code === "missing_date" || i.code === "invalid_date")) {
          return false;
        }
      } else if (activeFilter === "os_mismatch") {
        if (
          !f.issues.some(
            (i) => i.code === "os_timestamp_mismatch" || i.code === "utc_timezone_mismatch"
          )
        ) {
          return false;
        }
      } else if (activeFilter === "takeout") {
        if (!f.takeout_json_path) return false;
      } else if (activeFilter === "video") {
        if (f.media_type !== "video") return false;
      } else if (activeFilter === "healthy") {
        if (f.health !== "healthy") return false;
      }

      if (q) {
        const hay = `${f.file_name} ${f.folder_name} ${f.camera_make ?? ""} ${
          f.camera_model ?? ""
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [files, activeFilter, searchQuery]);

  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) ?? null,
    [files, activeFileId]
  );

  // Target files for batch modals: selected files if any, otherwise visible filtered files
  const batchTargetFiles = useMemo(() => {
    if (selectedIds.size > 0) {
      return files.filter((f) => selectedIds.has(f.id));
    }
    return filteredFiles;
  }, [files, filteredFiles, selectedIds]);

  const handleToggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectRange = (ids: string[], select: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (select) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const handleToggleSelectAllVisible = () => {
    const allSelected =
      filteredFiles.length > 0 && filteredFiles.every((f) => selectedIds.has(f.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        filteredFiles.forEach((f) => next.delete(f.id));
      } else {
        filteredFiles.forEach((f) => next.add(f.id));
      }
      return next;
    });
  };

  const handleApplyRepairs = async (ops: RepairOperation[], options: ApplyOptions) => {
    setIsApplying(true);
    setApplyProgress({ stage: "apply", current: 0, total: ops.length, current_file: "" });
    try {
      const res = await applyRepairs(ops, options);
      setBatchModalMode(null);
      setSingleOps(undefined);
      setLastApplyResult(res);

      if (res.failed.length === 0) {
        pushToast(
          "success",
          fmt(t.toasts.applySuccess, { ok: res.succeeded, backup: res.backup_count }),
          "apply"
        );
      } else {
        pushToast(
          "error",
          fmt(t.toasts.applyPartial, { ok: res.succeeded, fail: res.failed.length }),
          "apply"
        );
      }

      await refreshUndoSessions();
      if (scannedPaths.length > 0) {
        // Update individual file paths if any file was renamed (e.g. .heic -> .jpg)
        const norm = (s: string) => s.replace(/\\/g, "/").toLowerCase();
        const stripExt = (s: string) => s.replace(/\.[^./]+$/, "");
        const repairedByBase = new Map<string, string>();
        for (const rp of res.repaired_files) {
          repairedByBase.set(stripExt(norm(rp)), rp);
        }
        const nextPaths = scannedPaths.map((p) => {
          const hit = repairedByBase.get(stripExt(norm(p)));
          return hit && norm(hit) !== norm(p) ? hit : p;
        });
        await runScan(nextPaths, recursive, { silent: true });
      }
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : String(err), "apply");
    } finally {
      setIsApplying(false);
      setApplyProgress(null);
    }
  };

  const handleRollback = async (sessionId: string) => {
    setRollingBackId(sessionId);
    try {
      const res = await rollbackSession(sessionId);
      if (res.failed.length === 0) {
        pushToast("success", fmt(t.toasts.rollbackSuccess, { ok: res.restored }), "rollback");
      } else {
        pushToast(
          "error",
          fmt(t.toasts.rollbackPartial, { ok: res.restored, fail: res.failed.length }),
          "rollback"
        );
      }
      await refreshUndoSessions();
      clearThumbCache();
      setMediaVersion((v) => v + 1);
      if (scannedPaths.length > 0) {
        await runScan(scannedPaths, recursive, { silent: true });
      }
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : String(err), "rollback");
    } finally {
      setRollingBackId(null);
    }
  };

  const handleApplyRotations = async (tasks: RotateTask[], options: ApplyOptions) => {
    setIsRotating(true);
    setRotateApplyProgress({
      stage: "rotate_apply",
      current: 0,
      total: tasks.length,
      current_file: "",
    });
    try {
      const res = await applyRotations(tasks, options);
      setAutoRotateOpen(false);
      setLastApplyResult(res);
      clearThumbCache();
      setMediaVersion((v) => v + 1);

      if (res.failed.length === 0) {
        pushToast(
          "success",
          fmt(t.toasts.applySuccess, { ok: res.succeeded, backup: res.backup_count }),
          "rotate"
        );
      } else {
        pushToast(
          "error",
          fmt(t.toasts.applyPartial, { ok: res.succeeded, fail: res.failed.length }),
          "rotate"
        );
      }

      await refreshUndoSessions();
      if (scannedPaths.length > 0) {
        await runScan(scannedPaths, recursive, { silent: true });
      }
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : String(err), "rotate");
    } finally {
      setIsRotating(false);
      setRotateApplyProgress(null);
    }
  };

  const handleQuickRotateFile = async (file: MediaFile, visualCw: number) => {
    const exifCw =
      file.orientation === 6
        ? 90
        : file.orientation === 3
        ? 180
        : file.orientation === 8
        ? 270
        : 0;
    const pixelRotateCw = (exifCw + visualCw) % 360;
    const savedLoc = localStorage.getItem("ms-mc-backup-location");
    const backupLocation = savedLoc === "app_data" ? "app_data" : "same_folder";

    setIsRotating(true);
    try {
      const res = await applyRotations(
        [
          {
            file_path: file.path,
            file_name: file.file_name,
            pixel_rotate_cw: pixelRotateCw,
          },
        ],
        {
          create_backup: true,
          backup_location: backupLocation,
          backup_dir: null,
          sync_os_dates: false,
          summary: `Quick Rotate (${file.file_name})`,
        }
      );
      clearThumbCache(file.path);
      setMediaVersion((v) => v + 1);
      if (res.failed.length === 0) {
        pushToast(
          "success",
          fmt(t.toasts.applySuccess, { ok: res.succeeded, backup: res.backup_count }),
          "rotate"
        );
      } else {
        pushToast("error", res.failed[0]?.error ?? "Rotation failed", "rotate");
      }
      await refreshUndoSessions();
      if (scannedPaths.length > 0) {
        await runScan(scannedPaths, recursive, { silent: true });
      }
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : String(err), "rotate");
    } finally {
      setIsRotating(false);
    }
  };

  const handleDeleteSessionBackups = async (sessionId: string) => {
    setDeletingBackupId(sessionId);
    try {
      const freed = await deleteSessionBackups(sessionId);
      pushToast(
        "success",
        fmt(t.toasts.backupDeleted, { size: formatBytes(freed) }),
        "backup"
      );
      await refreshUndoSessions();
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : String(err), "backup");
    } finally {
      setDeletingBackupId(null);
    }
  };

  const handleExportCsv = async () => {
    try {
      const target = batchTargetFiles;
      if (target.length === 0) return;
      const savePath = await pickAuditCsvSavePath();
      if (!savePath) return;
      const count = await exportAuditCsv(savePath, target);
      pushToast("success", fmt(t.toasts.exportCsvDone, { count }), "csv");
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : String(err), "csv");
    }
  };

  const handleRemoveFile = (id: string) => {
    excludedIdsRef.current.add(id.replace(/\\/g, "/").toLowerCase());
    setFiles((prev) => {
      const next = prev.filter((f) => f.id !== id);
      if (activeFileId === id) {
        setActiveFileId(next[0]?.id ?? null);
      }
      if (next.length === 0) {
        setScannedPaths([]);
        excludedIdsRef.current.clear();
      }
      return next;
    });
    setSelectedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleRemoveSelected = () => {
    if (selectedIds.size === 0) return;
    selectedIds.forEach((id) => {
      excludedIdsRef.current.add(id.replace(/\\/g, "/").toLowerCase());
    });
    setFiles((prev) => {
      const next = prev.filter((f) => !selectedIds.has(f.id));
      if (activeFileId && selectedIds.has(activeFileId)) {
        setActiveFileId(next[0]?.id ?? null);
      }
      if (next.length === 0) {
        setScannedPaths([]);
        excludedIdsRef.current.clear();
      }
      return next;
    });
    setSelectedIds(new Set());
  };

  const openGpsPicker = (
    initial: GpsCoords | null,
    callback: (coords: GpsCoords) => void
  ) => {
    setGpsPickerState({ open: true, initial, callback });
  };

  const handlePreviewSingleRepair = (op: RepairOperation) => {
    setSingleOps(op.tags_preview.length > 0 ? [op] : []);
    setBatchModalMode("diff");
  };

  const handleSmartRepairSingleFile = async (file: MediaFile) => {
    try {
      const ops = await previewSmartRepair([file], {
        use_takeout_json: true,
        use_filename: true,
        use_folder_name: true,
        use_oldest_valid: true,
        rebuild_corrupt_exif: true,
        fix_extension_mismatch: true,
        remux_problem_videos: Boolean(engineStatus?.ffmpeg_found),
        sync_os_dates: true,
        custom_regex: null,
      });
      setSingleOps(ops);
      setBatchModalMode("diff");
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  const showRuntimeNotice = !isTauriRuntime();
  const showEngineWarning =
    isTauriRuntime() && engineStatus && !engineStatus.exiftool_found;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-paper-50 text-[#1C1B18] dark:bg-darkroom-950 dark:text-[#F2EFE9]">
      <TopBar
        t={t}
        lang={lang}
        onSetLang={setLang}
        theme={theme}
        onSetTheme={setTheme}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
        inspectorOpen={inspectorOpen}
        onToggleInspector={() => setInspectorOpen((prev) => !prev)}
        recursive={recursive}
        onToggleRecursive={() => setRecursive((prev) => !prev)}
        engineStatus={engineStatus}
        hasFiles={files.length > 0}
        targetCount={batchTargetFiles.length}
        isUsingSelection={selectedIds.size > 0}
        hasScannedPaths={scannedPaths.length > 0}
        isScanning={isScanning}
        undoCount={undoSessions.filter((s) => !s.rolled_back).length}
        onOpenFolder={handleOpenFolder}
        onOpenFiles={handleOpenFiles}
        onRescan={() => runScan(scannedPaths, recursive)}
        onOpenSmartRepair={() => {
          setSingleOps(undefined);
          setBatchModalMode("smart");
        }}
        onOpenTimeShift={() => {
          setSingleOps(undefined);
          setBatchModalMode("timeshift");
        }}
        onOpenBatchEdit={() => {
          setSingleOps(undefined);
          setBatchModalMode("batch_edit");
        }}
        onOpenAutoRotate={() => setAutoRotateOpen(true)}
        onExportCsv={handleExportCsv}
        onOpenUndoDrawer={() => {
          refreshUndoSessions();
          setUndoOpen(true);
        }}
      />

      {showRuntimeNotice && (
        <div className="border-b border-amber-500/40 bg-amber-50 px-4 py-2 text-xs text-[#9A4206] dark:bg-amber-950/50 dark:text-safelight-300">
          {t.engines.desktopOnlyNotice}
        </div>
      )}

      {showEngineWarning && (
        <div
          role="alert"
          className="border-b border-[#B91C1C]/40 bg-red-50 px-4 py-2 text-xs font-medium text-[#B91C1C] dark:bg-red-950/50 dark:text-[#FCA5A5]"
        >
          {t.engines.exiftoolMissing}
        </div>
      )}

      {/* 3-Panel Workbench */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <HealthSidebar
          t={t}
          open={sidebarOpen}
          activeFilter={activeFilter}
          onSelectFilter={setActiveFilter}
          counts={counts}
        />

        <FileWorkspace
          t={t}
          files={filteredFiles}
          totalFilesCount={files.length}
          selectedIds={selectedIds}
          activeFileId={activeFileId}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          isScanning={isScanning}
          scanProgress={scanProgress}
          scanError={scanError}
          mediaVersion={mediaVersion}
          keyboardNavDisabled={
            batchModalMode !== null ||
            autoRotateOpen ||
            gpsPickerState.open ||
            undoOpen ||
            lastApplyResult !== null
          }
          onSelectActiveFile={setActiveFileId}
          onToggleSelectId={handleToggleSelectId}
          onSelectRange={handleSelectRange}
          onToggleSelectAllVisible={handleToggleSelectAllVisible}
          onClearSelection={() => setSelectedIds(new Set())}
          onOpenFolder={handleOpenFolder}
          onOpenFiles={handleOpenFiles}
          onResetFilter={() => {
            setActiveFilter("all");
            setSearchQuery("");
          }}
          onRetryScan={() => runScan(scannedPaths, recursive)}
          onCancelScan={() => cancelScan()}
          onRemoveFile={handleRemoveFile}
          onRemoveSelected={handleRemoveSelected}
          onClearWorkspace={() => {
            excludedIdsRef.current.clear();
            setScannedPaths([]);
            setFiles([]);
            setSelectedIds(new Set());
            setActiveFileId(null);
            setScanError(null);
          }}
          onOpenSmartRepair={() => {
            setSingleOps(undefined);
            setBatchModalMode("smart");
          }}
          onOpenAutoRotate={() => setAutoRotateOpen(true)}
          onOpenTimeShift={() => {
            setSingleOps(undefined);
            setBatchModalMode("timeshift");
          }}
          onOpenBatchEdit={() => {
            setSingleOps(undefined);
            setBatchModalMode("batch_edit");
          }}
        />

        {inspectorOpen && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize inspector panel"
              tabIndex={0}
              onMouseDown={() => {
                isResizingRef.current = true;
                document.body.style.cursor = "col-resize";
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") {
                  setInspectorWidth((w) => Math.min(560, w + 24));
                } else if (e.key === "ArrowRight") {
                  setInspectorWidth((w) => Math.max(280, w - 24));
                }
              }}
              className="w-1.5 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[#9A4206]/40 dark:hover:bg-safelight-400/40"
            />
            <InspectorPanel
              t={t}
              file={activeFile}
              allFiles={files}
              width={inspectorWidth}
              mediaVersion={mediaVersion}
              isRotating={isRotating}
              ffmpegAvailable={Boolean(engineStatus?.ffmpeg_found)}
              onOpenGpsPicker={openGpsPicker}
              onPreviewSingleRepair={handlePreviewSingleRepair}
              onSmartRepairSingleFile={handleSmartRepairSingleFile}
              onQuickRotate={handleQuickRotateFile}
            />
          </>
        )}
      </div>

      {/* Thin Bottom Status Bar */}
      <footer className="flex h-7 shrink-0 items-center justify-between border-t border-paper-300 bg-paper-100 px-3 font-mono text-[11px] tabular-nums text-[#57534E] dark:border-darkroom-700 dark:bg-darkroom-900 dark:text-[#B5AFA6]">
        <div className="flex items-center gap-3 truncate">
          <span>
            {fmt(t.footer.showing, {
              visible: filteredFiles.length,
              total: files.length,
            })}
          </span>
          {files.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className={counts.issues > 0 ? "text-[#9A4206] dark:text-safelight-300" : ""}>
                {fmt(t.footer.issues, { count: counts.issues })}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[#15803D] dark:text-[#4ADE80]">
                {fmt(t.footer.healthy, { count: counts.healthy })}
              </span>
            </>
          )}
          {selectedIds.size > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#1C1B18] dark:text-[#F2EFE9]">
                {fmt(t.footer.selected, { count: selectedIds.size })}
              </span>
            </>
          )}
        </div>
        {engineStatus && (
          <div className="hidden shrink-0 items-center gap-2.5 sm:flex">
            <span>
              ExifTool {engineStatus.exiftool_found ? `v${engineStatus.exiftool_version ?? "OK"}` : "Missing"}
            </span>
            <span aria-hidden="true">·</span>
            <span>FFmpeg {engineStatus.ffmpeg_found ? "OK" : "Missing"}</span>
            <span aria-hidden="true">·</span>
            <span>AI Vision {engineStatus.vision_ready ? "ONNX OK" : "Missing"}</span>
          </div>
        )}
      </footer>

      {/* Modals & Drawers */}
      <BatchModal
        t={t}
        mode={batchModalMode}
        targetFiles={batchTargetFiles}
        initialOps={singleOps}
        ffmpegAvailable={Boolean(engineStatus?.ffmpeg_found)}
        isApplying={isApplying}
        applyProgress={applyProgress}
        onClose={() => {
          setBatchModalMode(null);
          setSingleOps(undefined);
        }}
        onOpenGpsPicker={openGpsPicker}
        onApply={handleApplyRepairs}
      />

      <AutoRotateModal
        t={t}
        open={autoRotateOpen}
        targetFiles={batchTargetFiles}
        visionReady={Boolean(engineStatus?.vision_ready)}
        isApplying={isRotating}
        mediaVersion={mediaVersion}
        rotateScanProgress={rotateScanProgress}
        rotateApplyProgress={rotateApplyProgress}
        onClose={() => {
          setAutoRotateOpen(false);
          setRotateScanProgress(null);
        }}
        onApply={handleApplyRotations}
      />

      <GpsMapPicker
        t={t}
        open={gpsPickerState.open}
        initial={gpsPickerState.initial}
        onClose={() =>
          setGpsPickerState({ open: false, initial: null, callback: null })
        }
        onConfirm={(coords) => {
          gpsPickerState.callback?.(coords);
        }}
      />

      <UndoDrawer
        t={t}
        open={undoOpen}
        sessions={undoSessions}
        rollingBackId={rollingBackId}
        deletingBackupId={deletingBackupId}
        onClose={() => setUndoOpen(false)}
        onRefresh={refreshUndoSessions}
        onRollback={handleRollback}
        onDeleteBackups={handleDeleteSessionBackups}
      />

      <RepairResultModal
        t={t}
        result={lastApplyResult}
        isRollingBack={rollingBackId !== null}
        onClose={() => setLastApplyResult(null)}
        onRollback={async (sessionId) => {
          await handleRollback(sessionId);
          setLastApplyResult(null);
        }}
      />

      {/* Full-canvas Seamless Drag & Drop Overlay */}
      {isDraggingOver && (
        <div className="pointer-events-none fixed inset-0 z-50 bg-paper-50/92 p-4 backdrop-blur-sm dark:bg-darkroom-950/92">
          <div className="flex h-full w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#9A4206] bg-amber-50/40 px-6 text-center dark:border-safelight-400 dark:bg-amber-950/15">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-lg border border-[#9A4206]/30 bg-white text-[#9A4206] dark:border-safelight-400/30 dark:bg-darkroom-900 dark:text-safelight-300">
              <FolderIcon size={28} />
            </div>
            <p className="text-base font-semibold text-[#1C1B18] dark:text-[#F2EFE9]">
              {t.workspace.dragDropTitle}
            </p>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#57534E] dark:text-[#B5AFA6]">
              {t.workspace.dragDropDesc}
            </p>
          </div>
        </div>
      )}

      {/* Accessible Toast Region */}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.kind === "error" ? "alert" : "status"}
            className={`pointer-events-auto flex items-center gap-3 rounded-md border px-3.5 py-2.5 text-xs shadow-lg ${
              toast.kind === "error"
                ? "border-[#B91C1C]/50 bg-red-50 text-[#B91C1C] dark:border-[#FCA5A5]/40 dark:bg-red-950 dark:text-[#FCA5A5]"
                : toast.kind === "success"
                ? "border-[#15803D]/50 bg-green-50 text-[#15803D] dark:border-[#4ADE80]/40 dark:bg-green-950 dark:text-[#4ADE80]"
                : "border-paper-300 bg-white text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() =>
                setToasts((prev) => prev.filter((item) => item.id !== toast.id))
              }
              aria-label={t.modals.close}
              className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
            >
              <CloseIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
