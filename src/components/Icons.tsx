import React from "react";

interface IconProps {
  className?: string;
  size?: number;
}

const iconStyle = (size: number): React.CSSProperties => ({
  width: `${size}px`,
  height: `${size}px`,
  minWidth: `${size}px`,
  minHeight: `${size}px`,
});

const base = "inline-block shrink-0";

export const FolderIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h3.4l1.6 2H16a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5v-9Z" />
  </svg>
);

export const PhotoIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <rect x="2.5" y="3.5" width="15" height="13" rx="1.5" />
    <circle cx="7" cy="7.5" r="1.25" />
    <path d="M3 14.5l4-4 3 3 2.5-2.5 4.5 3.5" />
  </svg>
);

export const FilmIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <rect x="2.5" y="3.5" width="15" height="13" rx="1.5" />
    <path d="M6 3.5v13M14 3.5v13M2.5 7.5H6M2.5 12.5H6M14 7.5h3.5M14 12.5h3.5" />
  </svg>
);

export const WrenchIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <path d="M12.8 3.5a4 4 0 0 0-4.9 5.1L3.6 13a1.5 1.5 0 0 0 2.1 2.1l4.4-4.3a4 4 0 0 0 5.1-4.9l-2.1 2.1-2.4-.5-.5-2.4 2.6-1.6Z" />
  </svg>
);

export const ClockIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <circle cx="10" cy="10" r="7" />
    <path d="M10 6v4l2.8 1.8" />
  </svg>
);

export const TagIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <path d="M3 4.5A1.5 1.5 0 0 1 4.5 3h4.6l7.4 7.4a1.5 1.5 0 0 1 0 2.1l-4 4a1.5 1.5 0 0 1-2.1 0L3 9.1V4.5Z" />
    <circle cx="6.5" cy="6.5" r="1" fill="currentColor" />
  </svg>
);

export const UndoIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <path d="M6.5 5.5 3 9l3.5 3.5" />
    <path d="M3.5 9h8a4.5 4.5 0 1 1 0 9H9" />
  </svg>
);

export const RefreshIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <path d="M16 10a6 6 0 1 1-1.5-4" />
    <path d="M16 3.5V7h-3.5" />
  </svg>
);

export const PinIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <path d="M10 17s5.5-4.4 5.5-8.7a5.5 5.5 0 1 0-11 0C4.5 12.6 10 17 10 17Z" />
    <circle cx="10" cy="8.3" r="1.8" />
  </svg>
);

export const CheckCircleIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <circle cx="10" cy="10" r="7" />
    <path d="m7 10.2 2 2 4-4.2" />
  </svg>
);

export const WarningIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <path d="M10 3 2.5 16.5h15L10 3Z" />
    <path d="M10 8v4M10 14.2v.3" />
  </svg>
);

export const CorruptIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <circle cx="10" cy="10" r="7" />
    <path d="m7.5 7.5 5 5M12.5 7.5l-5 5" />
  </svg>
);

export const SunIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <circle cx="10" cy="10" r="3.5" />
    <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4" />
  </svg>
);

export const MoonIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <path d="M15.5 12.6A6 6 0 0 1 7.4 4.5a6.5 6.5 0 1 0 8.1 8.1Z" />
  </svg>
);

export const TableIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <rect x="2.5" y="3.5" width="15" height="13" rx="1" />
    <path d="M2.5 8h15M2.5 12.2h15M7.5 8v8.5" />
  </svg>
);

export const GridIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <rect x="3" y="3" width="5.5" height="5.5" rx="1" />
    <rect x="11.5" y="3" width="5.5" height="5.5" rx="1" />
    <rect x="3" y="11.5" width="5.5" height="5.5" rx="1" />
    <rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1" />
  </svg>
);

export const SidebarIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <rect x="2.5" y="3.5" width="15" height="13" rx="1.5" />
    <path d="M7.5 3.5v13" />
  </svg>
);

export const SearchIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <circle cx="8.8" cy="8.8" r="5.3" />
    <path d="m13 13 4 4" />
  </svg>
);

export const CloseIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <path d="m5 5 10 10M15 5 5 15" />
  </svg>
);

export const ShieldIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <path d="M10 2.5 3.5 5v4.8c0 3.7 2.8 6.4 6.5 7.7 3.7-1.3 6.5-4 6.5-7.7V5L10 2.5Z" />
    <path d="m7.5 10.2 1.8 1.8 3.5-3.8" />
  </svg>
);

export const ChevronDownIcon: React.FC<IconProps> = ({ className = "", size = 14 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className={`${base} ${className}`} aria-hidden="true">
    <path d="m5.5 7.5 4.5 5 4.5-5" />
  </svg>
);

export const SettingsIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <circle cx="10" cy="10" r="2.6" />
    <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4" />
  </svg>
);

export const PlusIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className={`${base} ${className}`} aria-hidden="true">
    <path d="M10 4v12M4 10h12" />
  </svg>
);

export const RotateCwIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9L16 8.2" />
    <path d="M16 4v4.2h-4.2" />
  </svg>
);

export const RotateCcwIcon: React.FC<IconProps> = ({ className = "", size = 16 }) => (
  <svg width={size} height={size} style={iconStyle(size)} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className={`${base} ${className}`} aria-hidden="true">
    <path d="M4.5 10a5.5 5.5 0 1 0 1.6-3.9L4 8.2" />
    <path d="M4 4v4.2h4.2" />
  </svg>
);
