# MS PhotoMedic

Desktop workbench (Tauri v2 + Rust + React + Tailwind CSS) by **Monstar Studio** for diagnosing, repairing, and auto-rotating archival photos and videos locally and losslessly.

## Key Features

- **Metadata Diagnostics & Smart Repair**: Detects corrupt EXIF/APP1 headers, broken ICC profiles, orphaned Samsung MotionPhoto trailers, mismatched file extensions (e.g. JPEG saved as `.heic`), missing or implausible capture dates, and OS/UTC timestamp mismatches.
- **Multi-Source Date Recovery**: Recovers capture dates from Google Takeout `.json` sidecars, filenames (`IMG_YYYYMMDD`, `PXL_*`, WhatsApp, CapCut, Unix epoch, custom regex), folder names, or valid internal EXIF tags, and syncs Windows `Date Created` and `Date Modified`.
- **Video Support**: Inspects QuickTime/MP4 metadata, shifts UTC timezones, generates lazy video thumbnails, and runs lossless FFmpeg container remux (`-c copy`).
- **Auto-Rotate (EXIF Bake + Local AI Vision ONNX)**:
  - Permanently rotates pixels upright (`JPG/JPEG/PNG/WebP/TIFF`) while preserving all EXIF/XMP/IPTC/ICC metadata and resetting `EXIF:Orientation = 1`.
  - Uses a bundled offline ONNX orientation model (`orientation_model_v2_0.9882.onnx`, MIT License) with zero API keys required.
  - Visual Before/After preview modal with confidence threshold, per-photo angle override, and 1-click quick rotate buttons in the Inspector.
- **Safety First**: Dry-Run Before vs After diff preview, automatic original file backups (`_Backup_Original_MSPhotoMedic` or AppData Vault), and local SQLite session history with 1-click Rollback & Backup Manager.
- **Bilingual & Dual Theme**: Bahasa Indonesia and English UI, Darkroom Graphite & Warm Paper themes.

## Prerequisites

- [Node.js](https://nodejs.org/) 20+
- [Rust](https://www.rust-lang.org/) stable toolchain
- [ExifTool](https://exiftool.org/) available on `PATH`
- [FFmpeg / FFprobe](https://ffmpeg.org/) available on `PATH` (optional, for video remux & thumbnails)
- [Git LFS](https://git-lfs.com/) (used to track the bundled `.onnx` model)

## Development

```bash
npm install
npm run tauri dev
```

## Build & Test

```bash
# Frontend TypeScript & Vite build
npm run build

# Rust backend unit & integration tests (includes ExifTool + ONNX inference)
cd src-tauri
cargo test --lib

# Production desktop installer build
npm run tauri build
```
