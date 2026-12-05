import React, { useEffect, useRef, useState } from "react";
import { getMediaThumbnail, isTauriRuntime, mediaPreviewSrc } from "../lib/api";
import type { MediaFile } from "../types/metadata";
import { FilmIcon, PhotoIcon } from "./Icons";

const BROWSER_NATIVE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp"]);

// Module-level cache so scrolling back and forth never re-invokes FFmpeg
const thumbUrlCache = new Map<string, string | null>();
const inflightMap = new Map<string, Promise<string | null>>();

export function clearThumbCache(filePath?: string): void {
  if (filePath) {
    thumbUrlCache.delete(filePath);
  } else {
    thumbUrlCache.clear();
  }
}

function requestThumb(filePath: string): Promise<string | null> {
  if (thumbUrlCache.has(filePath)) {
    return Promise.resolve(thumbUrlCache.get(filePath) ?? null);
  }
  const existing = inflightMap.get(filePath);
  if (existing) return existing;

  const p = getMediaThumbnail(filePath)
    .then((thumbDiskPath) => {
      const url = mediaPreviewSrc(thumbDiskPath);
      thumbUrlCache.set(filePath, url || null);
      inflightMap.delete(filePath);
      return url || null;
    })
    .catch(() => {
      thumbUrlCache.set(filePath, null);
      inflightMap.delete(filePath);
      return null;
    });
  inflightMap.set(filePath, p);
  return p;
}

interface MediaThumbProps {
  file: MediaFile;
  width: number;
  height: number;
  className?: string;
  mediaVersion?: number;
}

export const MediaThumb: React.FC<MediaThumbProps> = ({
  file,
  width,
  height,
  className = "h-full w-full object-cover",
  mediaVersion = 0,
}) => {
  const isBrowserNative =
    file.media_type === "image" && BROWSER_NATIVE_EXTS.has(file.extension.toLowerCase());

  const [src, setSrc] = useState<string | null>(() => {
    if (isBrowserNative) {
      const direct = mediaPreviewSrc(file.path, mediaVersion);
      return direct || null;
    }
    return thumbUrlCache.get(file.path) ?? null;
  });
  const [failed, setFailed] = useState(false);
  const holderRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setFailed(false);
    if (isBrowserNative) {
      const direct = mediaPreviewSrc(file.path, mediaVersion);
      setSrc(direct || null);
      return;
    }

    if (thumbUrlCache.has(file.path)) {
      setSrc(thumbUrlCache.get(file.path) ?? null);
      return;
    }

    if (!isTauriRuntime()) {
      setSrc(null);
      return;
    }

    setSrc(null);
    const el = holderRef.current;
    if (!el) return;

    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          requestThumb(file.path).then((url) => {
            if (!cancelled && url) setSrc(url);
          });
        }
      },
      { rootMargin: "120px" }
    );
    observer.observe(el);

    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [file.path, isBrowserNative, mediaVersion]);

  return (
    <div
      ref={holderRef}
      className="relative flex h-full w-full items-center justify-center overflow-hidden"
    >
      {src && !failed ? (
        <>
          <img
            src={src}
            alt={file.file_name}
            width={width}
            height={height}
            loading="lazy"
            onError={() => setFailed(true)}
            className={className}
          />
          {file.media_type === "video" && width >= 80 && (
            <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-white">
              {file.extension}
            </span>
          )}
        </>
      ) : file.media_type === "video" ? (
        <div className="flex flex-col items-center gap-0.5 text-[#57534E] dark:text-[#B5AFA6]">
          <FilmIcon size={width >= 80 ? 24 : 18} />
          {width >= 80 && (
            <span className="font-mono text-[10px] uppercase">{file.extension}</span>
          )}
        </div>
      ) : (
        <PhotoIcon size={width >= 80 ? 24 : 18} className="text-[#57534E] dark:text-[#B5AFA6]" />
      )}
    </div>
  );
};
