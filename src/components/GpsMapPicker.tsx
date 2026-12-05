import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import type { Dict } from "../i18n/id";
import type { GpsCoords } from "../types/metadata";
import { CloseIcon, PinIcon } from "./Icons";

interface GpsMapPickerProps {
  t: Dict;
  open: boolean;
  initial: GpsCoords | null;
  onClose: () => void;
  onConfirm: (coords: GpsCoords) => void;
}

const PRESETS: { label: string; lat: number; lng: number }[] = [
  { label: "Jakarta", lat: -6.2088, lng: 106.8456 },
  { label: "Bandung", lat: -6.9175, lng: 107.6191 },
  { label: "Yogyakarta", lat: -7.7956, lng: 110.3695 },
  { label: "Surabaya", lat: -7.2575, lng: 112.7521 },
  { label: "Bali", lat: -8.4095, lng: 115.1889 },
  { label: "Medan", lat: 3.5952, lng: 98.6722 },
];

export const GpsMapPicker: React.FC<GpsMapPickerProps> = ({
  t,
  open,
  initial,
  onClose,
  onConfirm,
}) => {
  const [latInput, setLatInput] = useState(
    initial ? initial.lat.toFixed(6) : "-6.208800"
  );
  const [lngInput, setLngInput] = useState(
    initial ? initial.lng.toFixed(6) : "106.845600"
  );

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);

  useEffect(() => {
    if (!open) return;
    setLatInput(initial ? initial.lat.toFixed(6) : "-6.208800");
    setLngInput(initial ? initial.lng.toFixed(6) : "106.845600");
  }, [open, initial]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !mapContainerRef.current) return;

    const startLat = initial?.lat ?? -6.2088;
    const startLng = initial?.lng ?? 106.8456;

    const map = L.map(mapContainerRef.current, {
      center: [startLat, startLng],
      zoom: initial ? 12 : 5,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    const marker = L.circleMarker([startLat, startLng], {
      radius: 8,
      color: "#9A4206",
      weight: 2.5,
      fillColor: "#F59E0B",
      fillOpacity: 0.9,
    }).addTo(map);

    map.on("click", (ev: L.LeafletMouseEvent) => {
      const { lat, lng } = ev.latlng;
      marker.setLatLng([lat, lng]);
      setLatInput(lat.toFixed(6));
      setLngInput(lng.toFixed(6));
    });

    mapRef.current = map;
    markerRef.current = marker;

    // Ensure Leaflet sizes properly inside modal
    const timer = window.setTimeout(() => map.invalidateSize(), 120);

    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, [open, initial]);

  if (!open) return null;

  const parsedLat = Number(latInput);
  const parsedLng = Number(lngInput);
  const validCoords =
    !Number.isNaN(parsedLat) &&
    !Number.isNaN(parsedLng) &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180;

  const moveMarker = (lat: number, lng: number, zoom?: number) => {
    setLatInput(lat.toFixed(6));
    setLngInput(lng.toFixed(6));
    if (markerRef.current) {
      markerRef.current.setLatLng([lat, lng]);
    }
    if (mapRef.current) {
      mapRef.current.setView([lat, lng], zoom ?? Math.max(mapRef.current.getZoom(), 11));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validCoords) return;
    onConfirm({ lat: parsedLat, lng: parsedLng });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gps-modal-title"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-paper-300 bg-white shadow-xl dark:border-darkroom-700 dark:bg-darkroom-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-paper-300 px-4 py-3 dark:border-darkroom-700">
          <div>
            <h2
              id="gps-modal-title"
              className="flex items-center gap-2 text-sm font-semibold text-[#1C1B18] dark:text-[#F2EFE9]"
            >
              <PinIcon className="text-[#9A4206] dark:text-safelight-300" />
              <span>{t.gps.title}</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#57534E] dark:text-[#B5AFA6]">
              {t.gps.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.modals.close}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#57534E] hover:bg-paper-200 hover:text-[#1C1B18] dark:text-[#B5AFA6] dark:hover:bg-darkroom-800 dark:hover:text-[#F2EFE9]"
          >
            <CloseIcon />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-4">
          <div
            ref={mapContainerRef}
            className="h-72 w-full rounded-md border border-paper-300 bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800"
          />

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-[#57534E] dark:text-[#B5AFA6]">
              {t.gps.presets}:
            </span>
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => moveMarker(p.lat, p.lng, 11)}
                className="rounded border border-paper-300 bg-paper-50 px-2 py-1 text-[11px] text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="gps-lat"
                className="mb-1 block text-xs font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
              >
                {t.gps.latitude}
              </label>
              <input
                id="gps-lat"
                type="number"
                step="0.000001"
                min={-90}
                max={90}
                value={latInput}
                onChange={(e) => {
                  setLatInput(e.target.value);
                  const n = Number(e.target.value);
                  if (!Number.isNaN(n) && !Number.isNaN(parsedLng)) {
                    markerRef.current?.setLatLng([n, parsedLng]);
                    mapRef.current?.panTo([n, parsedLng]);
                  }
                }}
                className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 font-mono text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
              />
            </div>
            <div>
              <label
                htmlFor="gps-lng"
                className="mb-1 block text-xs font-medium text-[#1C1B18] dark:text-[#F2EFE9]"
              >
                {t.gps.longitude}
              </label>
              <input
                id="gps-lng"
                type="number"
                step="0.000001"
                min={-180}
                max={180}
                value={lngInput}
                onChange={(e) => {
                  setLngInput(e.target.value);
                  const n = Number(e.target.value);
                  if (!Number.isNaN(n) && !Number.isNaN(parsedLat)) {
                    markerRef.current?.setLatLng([parsedLat, n]);
                    mapRef.current?.panTo([parsedLat, n]);
                  }
                }}
                className="h-9 w-full rounded-md border border-paper-300 bg-paper-50 px-2.5 font-mono text-xs text-[#1C1B18] dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9]"
              />
            </div>
          </div>

          <p className="text-[11px] text-[#57534E] dark:text-[#B5AFA6]">
            {t.gps.offlineHint}
          </p>

          <div className="flex justify-end gap-2 border-t border-paper-300 pt-3 dark:border-darkroom-700">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-md border border-paper-300 bg-paper-50 px-3.5 text-xs font-medium text-[#1C1B18] hover:bg-paper-200 dark:border-darkroom-700 dark:bg-darkroom-800 dark:text-[#F2EFE9] dark:hover:bg-darkroom-700"
            >
              {t.modals.cancel}
            </button>
            <button
              type="submit"
              disabled={!validCoords}
              className="h-9 rounded-md bg-[#9A4206] px-4 text-xs font-semibold text-white hover:bg-[#7C3505] disabled:opacity-40 dark:bg-safelight-400 dark:text-[#121110] dark:hover:bg-safelight-300"
            >
              {t.gps.applyCoords}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
