import React, { useEffect } from "react";
import type { Dict } from "../i18n/id";
import { revealInExplorer } from "../lib/api";
import type { ApplyResult } from "../types/metadata";
import {
  CheckCircleIcon,
  CloseIcon,
  CorruptIcon,
  FolderIcon,
  ShieldIcon,
  UndoIcon,
} from "./Icons";

interface RepairResultModalProps {
  t: Dict;
  result: ApplyResult | null;
  isRollingBack: boolean;
  onClose: () => void;
  onRollback: (sessionId: string) => void;
}

export const RepairResultModal: React.FC<RepairResultModalProps> = ({
  t,
  result,
  isRollingBack,
  onClose,
  onRollback,
}) => {
  useEffect(() => {
    if (!result) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [result, onClose]);

  if (!result) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="repair-result-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-paper-300 bg-white shadow-xl dark:border-darkroom-700 dark:bg-darkroom-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-paper-300 px-5 py-3.5 dark:border-darkroom-700">
          <div className="flex items-center gap-2">
            <CheckCircleIcon
              size={18}
              className="text-[#15803D] dark:text-[#4ADE80]"
            />
            <h2
              id="repair-result-title"
              className="text-sm font-semibold text-[#1C1B18] dark:text-[#F2EFE9]"
            >
              {t.modals.resultTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.modals.close}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#57534E] hover:bg-paper-200 hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:bg-darkroom-800 dark:hover:text-[#F2EFE9]"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {result.repaired_files.length > 0 && (
            <div className="rounded-md border border-[#15803D]/40 bg-green-50/70 p-3.5 dark:border-[#4ADE80]/30 dark:bg-green-950/25">
              <p className="font-semibold text-[#15803D] dark:text-[#4ADE80]">
                {t.modals.resultInPlaceNote}
              </p>
              <ul className="mt-2 max-h-44 space-y-1.5 overflow-y-auto rounded bg-white/90 p-2 font-mono text-[11px] text-[#1C1B18] dark:bg-darkroom-950 dark:text-[#F2EFE9]">
                {result.repaired_files.map((p) => (
                  <li key={p} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 break-all">{p}</span>
                    <button
                      type="button"
                      onClick={() => revealInExplorer(p)}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-paper-300 bg-paper-50 px-2 font-sans text-[10px] font-medium text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
                    >
                      <FolderIcon size={12} />
                      <span>{t.modals.resultOpenFile}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.backup_folder && (
            <div className="rounded-md border border-paper-300 bg-paper-50 p-3.5 dark:border-darkroom-700 dark:bg-darkroom-800">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-[#1C1B18] dark:text-[#F2EFE9]">
                  <ShieldIcon size={15} className="text-[#9A4206] dark:text-safelight-300" />
                  <span>{t.modals.safetySection}</span>
                </div>
                <button
                  type="button"
                  onClick={() => revealInExplorer(result.backup_folder!)}
                  className="inline-flex h-7 items-center gap-1 rounded border border-paper-300 bg-white px-2.5 text-[11px] font-medium text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-600 dark:bg-darkroom-900 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
                >
                  <FolderIcon size={13} />
                  <span>{t.modals.resultOpenFolder}</span>
                </button>
              </div>
              <p className="mt-1 text-[#57534E] dark:text-[#B5AFA6]">
                {t.modals.resultBackupNote}
              </p>
              <p className="mt-1.5 break-all rounded border border-paper-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#57534E] dark:border-darkroom-700 dark:bg-darkroom-950 dark:text-[#B5AFA6]">
                {result.backup_folder}
              </p>
            </div>
          )}

          {result.failed.length > 0 && (
            <div className="rounded-md border border-[#B91C1C]/40 bg-red-50/70 p-3.5 dark:border-[#FCA5A5]/30 dark:bg-red-950/25">
              <div className="flex items-center gap-1.5 font-semibold text-[#B91C1C] dark:text-[#FCA5A5]">
                <CorruptIcon size={15} />
                <span>{t.modals.resultFailedTitle}</span>
              </div>
              <ul className="mt-2 space-y-1.5">
                {result.failed.map((f) => (
                  <li
                    key={f.file_path}
                    className="rounded bg-white/90 p-2 font-mono text-[11px] dark:bg-darkroom-950"
                  >
                    <div className="font-semibold text-[#1C1B18] dark:text-[#F2EFE9]">
                      {f.file_name}
                    </div>
                    <div className="text-[#B91C1C] dark:text-[#FCA5A5]">{f.error}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-paper-300 bg-paper-50 px-5 py-3 dark:border-darkroom-700 dark:bg-darkroom-950">
          <button
            type="button"
            disabled={isRollingBack || result.succeeded === 0}
            onClick={() => onRollback(result.session_id)}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#9A4206] bg-white px-3.5 text-xs font-semibold text-[#9A4206] hover:bg-amber-50 disabled:opacity-40 dark:border-safelight-400 dark:bg-darkroom-800 dark:text-safelight-300 dark:hover:bg-darkroom-700"
          >
            <UndoIcon size={14} />
            <span>{isRollingBack ? t.undo.rollingBack : t.modals.resultUndoNow}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-md bg-[#9A4206] px-5 text-xs font-semibold text-white hover:bg-[#7C3505] dark:bg-safelight-400 dark:text-[#121110] dark:hover:bg-safelight-300"
          >
            {t.modals.resultDone}
          </button>
        </div>
      </div>
    </div>
  );
};
