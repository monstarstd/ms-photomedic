use crate::rotate::exif_orientation_to_cw;
use image::imageops::FilterType;
use ort::environment::Environment;
use ort::session::Session;
use ort::value::Tensor;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const MODEL_FILENAME: &str = "orientation_model_v2_0.9882.onnx";
const IMAGENET_MEAN: [f32; 3] = [0.485, 0.456, 0.406];
const IMAGENET_STD: [f32; 3] = [0.229, 0.224, 0.225];

struct LoadedModel {
    session: Session,
    _env: Environment,
    input_size: u32,
}

pub struct VisionService {
    model_path: Option<PathBuf>,
    loaded: Mutex<Option<LoadedModel>>,
}

impl VisionService {
    pub fn new(resource_dir: Option<PathBuf>) -> Self {
        let model_path = locate_bundled_model(resource_dir);
        Self {
            model_path,
            loaded: Mutex::new(None),
        }
    }

    pub fn is_available(&self) -> bool {
        self.model_path.as_ref().map(|p| p.exists()).unwrap_or(false)
    }

    /// Predicts the clockwise correction (0, 90, 180, or 270) needed on an EXIF-transposed image
    /// so it stands upright, along with softmax confidence (0.0..1.0).
    pub fn predict_orientation_cw(
        &self,
        image_path: &Path,
        exif_orientation: Option<u8>,
    ) -> Result<(u16, f32), String> {
        let model_path = self
            .model_path
            .as_ref()
            .filter(|p| p.exists())
            .ok_or_else(|| "Bundled ONNX orientation model not found".to_string())?;

        // Load session lazily on first inference
        let mut guard = self
            .loaded
            .lock()
            .map_err(|_| "Vision session mutex poisoned".to_string())?;

        if guard.is_none() {
            let env = ort::init()
                .build()
                .map_err(|e| format!("Failed initializing ONNX Runtime environment: {}", e))?;
            let session = Session::builder(&env)
                .map_err(|e| format!("Failed creating ONNX session builder: {}", e))?
                .with_intra_threads(4)
                .map_err(|e| format!("Failed configuring ONNX threads: {}", e))?
                .commit_from_file(model_path)
                .map_err(|e| format!("Failed loading ONNX model: {}", e))?;

            let input_size = detect_input_size(&session).unwrap_or(384);
            *guard = Some(LoadedModel {
                session,
                _env: env,
                input_size,
            });
        }

        let loaded = guard.as_mut().unwrap();
        let size = loaded.input_size;

        // 1. Decode image & apply existing EXIF orientation (matching ImageOps.exif_transpose)
        let raw_img = image::open(image_path)
            .map_err(|e| format!("Failed decoding image for vision: {}", e))?;
        let transposed = match exif_orientation_to_cw(exif_orientation) {
            90 => raw_img.rotate90(),
            180 => raw_img.rotate180(),
            270 => raw_img.rotate270(),
            _ => raw_img,
        };

        // 2. Preprocess: Resize(size + 32, size + 32) -> CenterCrop(size, size) -> ImageNet Normalize NCHW
        let resized = transposed.resize_exact(size + 32, size + 32, FilterType::Triangle);
        let cropped = resized.crop_imm(16, 16, size, size).to_rgb8();

        let plane = (size * size) as usize;
        let mut input_data = vec![0.0f32; 3 * plane];
        for (idx, px) in cropped.pixels().enumerate() {
            let r = (px[0] as f32 / 255.0 - IMAGENET_MEAN[0]) / IMAGENET_STD[0];
            let g = (px[1] as f32 / 255.0 - IMAGENET_MEAN[1]) / IMAGENET_STD[1];
            let b = (px[2] as f32 / 255.0 - IMAGENET_MEAN[2]) / IMAGENET_STD[2];
            input_data[idx] = r;
            input_data[plane + idx] = g;
            input_data[2 * plane + idx] = b;
        }

        let input_tensor = Tensor::from_array((
            [1usize, 3usize, size as usize, size as usize],
            input_data.into_boxed_slice(),
        ))
        .map_err(|e| format!("Failed building ONNX input tensor: {}", e))?;

        let outputs = loaded
            .session
            .run(ort::inputs![input_tensor])
            .map_err(|e| format!("ONNX inference failed: {}", e))?;

        let (_, logits) = outputs[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("Failed reading ONNX output tensor: {}", e))?;

        if logits.len() < 4 {
            return Err(format!("Unexpected ONNX output length: {}", logits.len()));
        }

        // 3. Softmax over 4 orientation classes
        let slice = &logits[..4];
        let max_v = slice.iter().copied().fold(f32::NEG_INFINITY, f32::max);
        let exps: Vec<f32> = slice.iter().map(|v| (v - max_v).exp()).collect();
        let sum: f32 = exps.iter().sum();
        let probs: Vec<f32> = exps.iter().map(|e| e / sum).collect();

        let mut best_idx = 0usize;
        let mut best_prob = probs[0];
        for (i, &p) in probs.iter().enumerate().skip(1) {
            if p > best_prob {
                best_prob = p;
                best_idx = i;
            }
        }

        // Author's CLASS_MAP:
        // 0 -> already upright (0°)
        // 1 -> needs 90° CW
        // 2 -> needs 180°
        // 3 -> needs 90° CCW (270° CW)
        let cw_correction = match best_idx {
            1 => 90,
            2 => 180,
            3 => 270,
            _ => 0,
        };

        Ok((cw_correction, best_prob))
    }
}

fn detect_input_size(session: &Session) -> Option<u32> {
    let input = session.inputs().first()?;
    let shape = input.dtype().tensor_shape()?;
    if shape.len() == 4 {
        let h = shape[2];
        if h > 64 && h <= 1024 {
            return Some(h as u32);
        }
    }
    None
}

fn locate_bundled_model(resource_dir: Option<PathBuf>) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(res) = resource_dir {
        candidates.push(res.join("resources").join("models").join(MODEL_FILENAME));
        candidates.push(res.join("models").join(MODEL_FILENAME));
        candidates.push(res.join(MODEL_FILENAME));
    }
    // Dev mode fallback right inside src-tauri/resources/models
    let dev_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("models")
        .join(MODEL_FILENAME);
    candidates.push(dev_path);

    candidates.into_iter().find(|p| p.exists())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::exiftool::ExifToolService;
    use crate::rotate::rotate_image_pixels_preserving_metadata;
    use std::fs;

    #[test]
    fn bundled_onnx_model_loads_and_predicts_orientations() {
        let vision = VisionService::new(None);
        assert!(vision.is_available(), "Bundled ONNX model must be present in resources/models");

        // Test on a temporary copy of a real upright photo if available, else fallback to app icon
        let upright_candidates = [
            PathBuf::from(r"E:\photos\IMG_20210410_121539.jpg"),
            PathBuf::from(r"E:\photos\IMG_20210719_065550.jpg"),
        ];
        let Some(src) = upright_candidates.into_iter().find(|p| p.exists()) else {
            // Even without external photos, verify model loads and runs on bundled icon
            let icon = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("icons").join("128x128.png");
            let res = vision.predict_orientation_cw(&icon, Some(1));
            assert!(res.is_ok(), "ONNX inference failed on icon: {:?}", res.err());
            return;
        };

        let tmp_dir = std::env::temp_dir().join("ms_meta_vision_test");
        let _ = fs::create_dir_all(&tmp_dir);

        let img = image::open(&src).expect("open sample photo");
        let p0 = tmp_dir.join("rot_0.jpg");
        let p90cw = tmp_dir.join("rot_90cw.jpg");
        let p180 = tmp_dir.join("rot_180.jpg");
        let p270cw = tmp_dir.join("rot_270cw.jpg");

        img.save(&p0).unwrap();
        img.rotate90().save(&p90cw).unwrap();
        img.rotate180().save(&p180).unwrap();
        img.rotate270().save(&p270cw).unwrap();

        let r0 = vision.predict_orientation_cw(&p0, Some(1)).unwrap();
        let r90 = vision.predict_orientation_cw(&p90cw, Some(1)).unwrap();
        let r180 = vision.predict_orientation_cw(&p180, Some(1)).unwrap();
        let r270 = vision.predict_orientation_cw(&p270cw, Some(1)).unwrap();

        println!("Upright (0° rotated) -> predicted correction: {:?} CW (conf {:.4})", r0.0, r0.1);
        println!("Image rotated 90° CW -> predicted correction: {:?} CW (conf {:.4})", r90.0, r90.1);
        println!("Image rotated 180°   -> predicted correction: {:?} CW (conf {:.4})", r180.0, r180.1);
        println!("Image rotated 270°CW -> predicted correction: {:?} CW (conf {:.4})", r270.0, r270.1);

        // If the sample photo `20250501_161445.jpg` (from user's sideways screenshot) exists, test read-only!
        let sideways = PathBuf::from(r"E:\photos\20250501_161445.jpg");
        if sideways.exists() {
            let rs = vision.predict_orientation_cw(&sideways, Some(1)).unwrap();
            println!("User sideways photo 20250501_161445.jpg -> predicted correction: {:?} CW (conf {:.4})", rs.0, rs.1);
        }

        // Verify physical rotation + metadata preservation on a temp copy
        let meta_src = tmp_dir.join("meta_src.jpg");
        let work_copy = tmp_dir.join("work_copy.jpg");
        fs::copy(&src, &meta_src).unwrap();
        fs::copy(&p270cw, &work_copy).unwrap();
        let exiftool = ExifToolService::new();
        rotate_image_pixels_preserving_metadata(&work_copy, 90, &meta_src, &exiftool)
            .expect("physical rotation + metadata restore should succeed");
        let after_meta = exiftool
            .batch_read_metadata(&[work_copy.to_string_lossy().to_string()])
            .expect("read rotated metadata");
        let after_orient = after_meta[0]
            .get("IFD0:Orientation")
            .and_then(|v| v.as_u64());
        let after_date = after_meta[0]
            .get("ExifIFD:DateTimeOriginal")
            .and_then(|v| v.as_str());
        assert_eq!(after_orient, Some(1), "Rotated image must have EXIF Orientation = 1");
        assert!(after_date.is_some(), "Rotated image must preserve ExifIFD:DateTimeOriginal");
        let after = vision.predict_orientation_cw(&work_copy, Some(1)).unwrap();
        println!("After rotating 270°CW photo by +90°CW -> predicted correction: {:?} CW (conf {:.4})", after.0, after.1);

        let _ = fs::remove_dir_all(&tmp_dir);

        assert_eq!(r0.0, 0, "Upright photo should need 0° correction");
        assert_eq!(r90.0, 270, "Photo rotated 90° CW should need 270° CW (90° CCW) correction");
        assert_eq!(r180.0, 180, "Photo rotated 180° should need 180° correction");
        assert_eq!(r270.0, 90, "Photo rotated 270° CW should need 90° CW correction");
        assert_eq!(after.0, 0, "Physically fixed photo should now be upright (0°)");
    }
}
