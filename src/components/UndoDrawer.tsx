import React, { useEffect, useState } from "react";
import type { Dict } from "../i18n/id";
import { fmt } from "../i18n";
import { formatBytes, revealInExplorer } from "../lib/api";
import type { UndoSession } from "../types/metadata";
import { CloseIcon, FolderIcon, RefreshIcon, ShieldIcon, UndoIcon } from "./Icons";

interface UndoDrawerProps {
  t: Dict;
  open: boolean;
  sessions: UndoSession[];
  rollingBackId: string | null;
  deletingBackupId: string | null;
  onClose: () => void;
  onRefresh: () => void;
  onRollback: (sessionId: string) => void;
  onDeleteBackups: (sessionId: string) => void;
}

export const UndoDrawer: React.FC<UndoDrawerProps> = ({
  t,
  open,
  sessions,
  rollingBackId,
  deletingBackupId,
  onClose,
  onRefresh,
  onRollback,
  onDeleteBackups,
}) => {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmDeleteId(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const totalBackupBytes = sessions.reduce((acc, s) => acc + (s.backup_bytes || 0), 0);

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="undo-drawer-title"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-paper-300 bg-white shadow-xl dark:border-darkroom-700 dark:bg-darkroom-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-paper-300 p-4 dark:border-darkroom-700">
          <div>
            <h2
              id="undo-drawer-title"
              className="flex items-center gap-2 text-sm font-semibold text-[#1C1B18] dark:text-[#F2EFE9]"
            >
              <UndoIcon size={16} className="text-[#9A4206] dark:text-safelight-300" />
              <span>{t.undo.title}</span>
            </h2>
            <p className="mt-1 text-xs text-[#57534E] dark:text-[#B5AFA6]">
              {t.undo.subtitle}
            </p>
            {totalBackupBytes > 0 && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded border border-paper-300 bg-paper-50 px-2 py-1 font-mono text-[11px] tabular-nums text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]">
                <ShieldIcon size={13} className="text-[#9A4206] dark:text-safelight-300" />
                <span>{fmt(t.undo.totalBackupSize, { size: formatBytes(totalBackupBytes) })}</span>
              </p>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onRefresh}
              aria-label={t.undo.refresh}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#57534E] hover:bg-paper-200 hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:bg-darkroom-800 dark:hover:text-[#F2EFE9]"
            >
              <RefreshIcon size={16} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.modals.close}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#57534E] hover:bg-paper-200 hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:bg-darkroom-800 dark:hover:text-[#F2EFE9]"
            >
              <CloseIcon size={16} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {sessions.length === 0 ? (
            <p className="rounded-md border border-paper-300 bg-paper-50 p-4 text-center text-xs text-[#57534E] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#B5AFA6]">
              {t.undo.empty}
            </p>
          ) : (
            <ul className="space-y-3">
              {sessions.map((s) => {
                const isConfirming = confirmDeleteId === s.id;
                return (
                  <li
                    key={s.id}
                    className="rounded-md border border-paper-300 bg-paper-50 p-3 text-xs dark:border-darkroom-700 dark:bg-darkroom-800"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#1C1B18] dark:text-[#F2EFE9]">
                          {s.summary}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#57534E] dark:text-[#B5AFA6]">
                          {s.created_at} · {fmt(t.undo.filesCount, { count: s.file_count })}
                        </p>
                        <p className="mt-1 font-mono text-[10px] tabular-nums text-[#57534E] dark:text-[#B5AFA6]">
                          {s.has_backups
                            ? fmt(t.undo.backupSizeLabel, { size: formatBytes(s.backup_bytes) })
                            : t.undo.noBackupFiles}
                        </p>
                      </div>
                      {s.rolled_back && (
                        <span className="shrink-0 rounded border border-paper-300 bg-white px-2 py-0.5 text-[10px] font-medium text-[#57534E] dark:border-darkroom-600 dark:bg-darkroom-900 dark:text-[#B5AFA6]">
                          {t.undo.rolledBackBadge}
                        </span>
                      )}
                    </div>

                    {isConfirming ? (
                      <div className="mt-2.5 flex items-center justify-between gap-2 rounded border border-[#B91C1C]/40 bg-red-50/70 px-2.5 py-2 dark:border-[#FCA5A5]/30 dark:bg-red-950/30">
                        <span className="text-[11px] font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
                          {t.undo.confirmDeleteBackup}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-7 rounded border border-paper-300 bg-white px-2 text-[11px] text-[#1C1B18] hover:bg-paper-100 dark:border-darkroom-700 dark:bg-darkroom-900 dark:text-[#F2EFE9]"
                          >
                            {t.modals.cancel}
                          </button>
                          <button
                            type="button"
                            disabled={deletingBackupId !== null}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onDeleteBackups(s.id);
                            }}
                            className="h-7 rounded bg-[#B91C1C] px-2.5 text-[11px] font-semibold text-white hover:bg-red-800 disabled:opacity-40"
                          >
                            {deletingBackupId === s.id
                              ? t.undo.deletingBackup
                              : t.undo.confirmYesDelete}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          {s.has_backups && s.backup_folder && (
                            <button
                              type="button"
                              onClick={() => revealInExplorer(s.backup_folder!)}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-paper-300 bg-white px-2.5 text-[11px] font-medium text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-600 dark:bg-darkroom-900 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
                            >
                              <FolderIcon size={13} />
                              <span>{t.undo.openBackupFolder}</span>
                            </button>
                          )}
                          {s.has_backups && (
                            <button
                              type="button"
                              disabled={deletingBackupId !== null || rollingBackId !== null}
                              onClick={() => setConfirmDeleteId(s.id)}
                              className="inline-flex h-8 items-center rounded-md border border-[#B91C1C]/40 bg-white px-2.5 text-[11px] font-medium text-[#B91C1C] hover:bg-red-50 disabled:opacity-40 dark:border-[#FCA5A5]/40 dark:bg-darkroom-900 dark:text-[#FCA5A5] dark:hover:bg-red-950/40"
                            >
                              {t.undo.deleteBackup}
                            </button>
                          )}
                        </div>

                        {!s.rolled_back && (
                          <button
                            type="button"
                            disabled={rollingBackId !== null || deletingBackupId !== null}
                            onClick={() => onRollback(s.id)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#9A4206] bg-white px-3 text-xs font-semibold text-[#9A4206] hover:bg-amber-50 disabled:opacity-40 dark:border-safelight-400 dark:bg-darkroom-900 dark:text-safelight-300 dark:hover:bg-darkroom-700"
                          >
                            <UndoIcon size={14} />
                            <span>
                              {rollingBackId === s.id
                                ? t.undo.rollingBack
                                : t.undo.rollbackAction}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
