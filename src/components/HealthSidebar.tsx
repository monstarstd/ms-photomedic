import React from "react";
import type { Dict } from "../i18n/id";
import type { HealthFilter } from "../types/metadata";
import {
  CheckCircleIcon,
  ClockIcon,
  CorruptIcon,
  FilmIcon,
  FolderIcon,
  TagIcon,
  WarningIcon,
  WrenchIcon,
} from "./Icons";

export interface FilterCounts {
  all: number;
  issues: number;
  corrupted: number;
  missing_or_invalid_date: number;
  os_mismatch: number;
  takeout: number;
  video: number;
  healthy: number;
}

interface HealthSidebarProps {
  t: Dict;
  open: boolean;
  activeFilter: HealthFilter;
  onSelectFilter: (f: HealthFilter) => void;
  counts: FilterCounts;
}

export const HealthSidebar: React.FC<HealthSidebarProps> = ({
  t,
  open,
  activeFilter,
  onSelectFilter,
  counts,
}) => {
  if (!open) return null;

  const healthItems: {
    id: HealthFilter;
    label: string;
    count: number;
    icon: React.ReactNode;
    accentClass: string;
  }[] = [
    {
      id: "all",
      label: t.sidebar.filters.all,
      count: counts.all,
      icon: <FolderIcon size={15} />,
      accentClass: "text-[#1C1B18] dark:text-[#F2EFE9]",
    },
    {
      id: "issues",
      label: t.sidebar.filters.issues,
      count: counts.issues,
      icon: <WrenchIcon size={15} />,
      accentClass: "text-[#9A4206] dark:text-safelight-300",
    },
    {
      id: "corrupted",
      label: t.sidebar.filters.corrupted,
      count: counts.corrupted,
      icon: <CorruptIcon size={15} />,
      accentClass: "text-[#B91C1C] dark:text-[#FCA5A5]",
    },
    {
      id: "missing_or_invalid_date",
      label: t.sidebar.filters.missing_or_invalid_date,
      count: counts.missing_or_invalid_date,
      icon: <WarningIcon size={15} />,
      accentClass: "text-[#9A4206] dark:text-safelight-300",
    },
    {
      id: "os_mismatch",
      label: t.sidebar.filters.os_mismatch,
      count: counts.os_mismatch,
      icon: <ClockIcon size={15} />,
      accentClass: "text-[#9A4206] dark:text-safelight-300",
    },
    {
      id: "healthy",
      label: t.sidebar.filters.healthy,
      count: counts.healthy,
      icon: <CheckCircleIcon size={15} />,
      accentClass: "text-[#15803D] dark:text-[#4ADE80]",
    },
  ];

  const sourceItems: {
    id: HealthFilter;
    label: string;
    count: number;
    icon: React.ReactNode;
  }[] = [
    {
      id: "takeout",
      label: t.sidebar.filters.takeout,
      count: counts.takeout,
      icon: <TagIcon size={15} />,
    },
    {
      id: "video",
      label: t.sidebar.filters.video,
      count: counts.video,
      icon: <FilmIcon size={15} />,
    },
  ];

  return (
    <aside
      aria-label={t.sidebar.groups.health}
      className="flex w-[216px] shrink-0 flex-col border-r border-paper-300 bg-paper-100 dark:border-darkroom-700 dark:bg-darkroom-900"
    >
      <nav className="flex-1 overflow-y-auto p-3">
        <div className="mb-5">
          <p className="mb-2 px-2 text-xs font-semibold text-[#57534E] dark:text-[#B5AFA6]">
            {t.sidebar.groups.health}
          </p>
          <ul className="space-y-1">
            {healthItems.map((item) => {
              const isActive = activeFilter === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelectFilter(item.id)}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex min-h-[38px] w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                      isActive
                        ? "border-l-[3px] border-[#9A4206] bg-white font-semibold text-[#1C1B18] shadow-sm dark:border-safelight-400 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                        : "border-l-[3px] border-transparent text-[#1C1B18] hover:bg-paper-200 dark:text-[#F2EFE9] dark:hover:bg-darkroom-800/70"
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span className={item.accentClass}>{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="ml-2 shrink-0 rounded bg-paper-200 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[#1C1B18] dark:bg-darkroom-700 dark:text-[#F2EFE9]">
                      {item.count}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div>
          <p className="mb-2 px-2 text-xs font-semibold text-[#57534E] dark:text-[#B5AFA6]">
            {t.sidebar.groups.sources}
          </p>
          <ul className="space-y-1">
            {sourceItems.map((item) => {
              const isActive = activeFilter === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelectFilter(item.id)}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex min-h-[38px] w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                      isActive
                        ? "border-l-[3px] border-[#9A4206] bg-white font-semibold text-[#1C1B18] shadow-sm dark:border-safelight-400 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
                        : "border-l-[3px] border-transparent text-[#1C1B18] hover:bg-paper-200 dark:text-[#F2EFE9] dark:hover:bg-darkroom-800/70"
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span className="text-[#1D4ED8] dark:text-[#93C5FD]">{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="ml-2 shrink-0 rounded bg-paper-200 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[#1C1B18] dark:bg-darkroom-700 dark:text-[#F2EFE9]">
                      {item.count}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>
    </aside>
  );
};
