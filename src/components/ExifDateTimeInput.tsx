import React from "react";

interface ExifDateTimeInputProps {
  id: string;
  label: string;
  value: string; // EXIF format: "YYYY:MM:DD HH:MM:SS" or ""
  onChange: (exifValue: string) => void;
  clearLabel?: string;
}

/** Convert "YYYY:MM:DD HH:MM:SS" -> "YYYY-MM-DDTHH:MM:SS" for datetime-local input */
function exifToLocalInput(exif: string): string {
  const m = exif
    .trim()
    .match(/^(\d{4})[:\-/](\d{2})[:\-/](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return "";
  const [, y, mo, d, h = "12", mi = "00", s = "00"] = m;
  if (y === "0000" || mo === "00" || d === "00") return "";
  return `${y}-${mo}-${d}T${h}:${mi}:${s}`;
}

/** Convert "YYYY-MM-DDTHH:MM" or "YYYY-MM-DDTHH:MM:SS" -> "YYYY:MM:DD HH:MM:SS" */
function localInputToExif(local: string): string {
  if (!local.trim()) return "";
  const m = local
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return "";
  const [, y, mo, d, h, mi, s = "00"] = m;
  return `${y}:${mo}:${d} ${h}:${mi}:${s}`;
}

export const ExifDateTimeInput: React.FC<ExifDateTimeInputProps> = ({
  id,
  label,
  value,
  onChange,
  clearLabel = "Clear",
}) => {
  const inputVal = exifToLocalInput(value);

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="block font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
        >
          {label}
        </label>
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            className="text-[11px] text-[#57534E] underline hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:text-[#F2EFE9]"
          >
            {clearLabel}
          </button>
        )}
      </div>
      <input
        id={id}
        type="datetime-local"
        step={1}
        value={inputVal}
        onChange={(e) => onChange(localInputToExif(e.target.value))}
        className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 font-mono text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:[color-scheme:dark]"
      />
      {value && (
        <p className="mt-1 font-mono text-[10px] tabular-nums text-[#57534E] dark:text-[#B5AFA6]">
          EXIF: {value}
        </p>
      )}
    </div>
  );
};
