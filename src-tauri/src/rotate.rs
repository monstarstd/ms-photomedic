use crate::exiftool::ExifToolService;
use image::codecs::jpeg::JpegEncoder;
use image::ImageFormat;
use std::fs::{self, File};
use std::io::BufWriter;
use std::path::Path;

pub fn supports_pixel_rotation(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();
    matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp" | "tif" | "tiff")
}

pub fn exif_orientation_to_cw(orientation: Option<u8>) -> u16 {
    match orientation {
        Some(6) => 90,
        Some(3) => 180,
        Some(8) => 270,
        _ => 0,
    }
}

/// Physically rotates raw pixels clockwise by `cw_degrees` (90, 180, or 270),
/// then restores all EXIF/XMP/IPTC/ICC metadata from `metadata_source_path`
/// and resets EXIF Orientation to 1 (upright).
pub fn rotate_image_pixels_preserving_metadata(
    target_path: &Path,
    cw_degrees: u16,
    metadata_source_path: &Path,
    exiftool: &ExifToolService,
) -> Result<(), String> {
    let angle = cw_degrees % 360;
    if angle == 0 {
        // Raw pixels are already upright; just reset EXIF Orientation tag to 1 losslessly.
        exiftool.copy_all_metadata_and_reset_orientation(
            &metadata_source_path.to_string_lossy(),
            &target_path.to_string_lossy(),
        )?;
        return Ok(());
    }
    if !matches!(angle, 90 | 180 | 270) {
        return Err(format!("Unsupported rotation angle: {}", angle));
    }

    let img = image::open(target_path)
        .map_err(|e| format!("Failed decoding image for rotation: {}", e))?;

    let rotated = match angle {
        90 => img.rotate90(),
        180 => img.rotate180(),
        270 => img.rotate270(),
        _ => img,
    };

    let parent = target_path
        .parent()
        .ok_or_else(|| "Image has no parent folder".to_string())?;
    let stem = target_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("photo");
    let ext = target_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("jpg")
        .to_lowercase();

    let temp_path = parent.join(format!(".{}.ms_rot_tmp.{}", stem, ext));

    let write_res: Result<(), String> = match ext.as_str() {
        "jpg" | "jpeg" => {
            let file = File::create(&temp_path)
                .map_err(|e| format!("Failed creating temp rotated JPEG: {}", e))?;
            let mut writer = BufWriter::new(file);
            let rgb = rotated.to_rgb8();
            let mut enc = JpegEncoder::new_with_quality(&mut writer, 95);
            enc.encode_image(&rgb)
                .map_err(|e| format!("JPEG encode failed: {}", e))
        }
        "png" => rotated
            .save_with_format(&temp_path, ImageFormat::Png)
            .map_err(|e| format!("PNG save failed: {}", e)),
        "webp" => rotated
            .save_with_format(&temp_path, ImageFormat::WebP)
            .map_err(|e| format!("WebP save failed: {}", e)),
        "tif" | "tiff" => rotated
            .save_with_format(&temp_path, ImageFormat::Tiff)
            .map_err(|e| format!("TIFF save failed: {}", e)),
        _ => Err(format!("Pixel rotation is not supported for .{}", ext)),
    };

    if let Err(e) = write_res {
        let _ = fs::remove_file(&temp_path);
        return Err(e);
    }

    // Replace original atomically
    fs::rename(&temp_path, target_path)
        .or_else(|_| {
            fs::copy(&temp_path, target_path)?;
            fs::remove_file(&temp_path)
        })
        .map_err(|e| {
            let _ = fs::remove_file(&temp_path);
            format!("Failed replacing image after rotation: {}", e)
        })?;

    // Copy all EXIF/XMP/IPTC/ICC metadata back from the unrotated backup and set Orientation = 1
    exiftool.copy_all_metadata_and_reset_orientation(
        &metadata_source_path.to_string_lossy(),
        &target_path.to_string_lossy(),
    )?;

    Ok(())
}
