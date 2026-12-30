//! QR and label geometry for the web workspace.
//!
//! The page composes, animates and exports the result itself, so this adapter
//! returns bare path data. It leaves out the rasterizer and the reader, which
//! keeps the module small enough to load with the page.

use holi_qr::{
    body_path_with_neighbors, eye_ball_path, eye_frame_path, generate_qr, BodyShape,
    ErrorCorrectionLevel, EyeBallShape, EyeFrameShape, Neighbors,
};
use std::fmt::Write;
use wasm_bindgen::prelude::*;

/// Path data of one code. Coordinates are modules, without a quiet zone.
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug)]
pub struct QrPaths {
    pub size: usize,
    /// Side of the square left empty at the centre, in modules.
    pub clear: usize,
    pub body: String,
    /// Needs the even-odd fill rule.
    pub frame: String,
    pub ball: String,
}

/// Largest odd square within `share` of the side, so it stays centred.
fn clear_side(size: usize, share: f64) -> usize {
    if !(share > 0.0) {
        return 0;
    }
    let side = (size as f64 * share.min(0.34)).round() as usize;
    side.max(3) - usize::from(side.max(3) % 2 == 0)
}

fn body_shape_paths(
    size: usize,
    shape: BodyShape,
    dark: impl Fn(i32, i32) -> bool,
) -> String {
    let mut out = String::new();
    for y in 0..size as i32 {
        for x in 0..size as i32 {
            if dark(x, y) {
                let n = Neighbors {
                    l: dark(x - 1, y),
                    r: dark(x + 1, y),
                    u: dark(x, y - 1),
                    d: dark(x, y + 1),
                    lu: dark(x - 1, y - 1),
                    ru: dark(x + 1, y - 1),
                    ld: dark(x - 1, y + 1),
                    rd: dark(x + 1, y + 1),
                };
                out.push_str(&body_path_with_neighbors(shape, x as f64, y as f64, n));
            }
        }
    }
    out
}

fn build(
    text: &str,
    ecl: &str,
    body: &str,
    frame: &str,
    ball: &str,
    clear: f64,
) -> Result<QrPaths, String> {
    let level = match ecl {
        "L" => ErrorCorrectionLevel::Low,
        "Q" => ErrorCorrectionLevel::Quartile,
        "H" => ErrorCorrectionLevel::High,
        _ => ErrorCorrectionLevel::Medium,
    };
    let qr = generate_qr(text, level).map_err(|error| error.to_string())?;
    let size = qr.size();
    let modules = qr.get_modules();
    let clear = clear_side(size, clear);
    let start = (size - clear) / 2;
    let hole = start..start + clear;
    let dark = |x: i32, y: i32| {
        if x < 0 || y < 0 || x >= size as i32 || y >= size as i32 {
            return false;
        }
        let (x, y) = (x as usize, y as usize);
        let finder = (x < 7 && (y < 7 || y >= size - 7)) || (x >= size - 7 && y < 7);
        !finder && !(hole.contains(&x) && hole.contains(&y)) && modules[y * size + x] == 1
    };

    let (mut frames, mut balls) = (String::new(), String::new());
    let far = (size - 7) as f64;
    for (x, y) in [(0.0, 0.0), (far, 0.0), (0.0, far)] {
        frames.push_str(&eye_frame_path(EyeFrameShape::from_str(frame), x, y));
        balls.push_str(&eye_ball_path(EyeBallShape::from_str(ball), x + 2.0, y + 2.0));
    }
    Ok(QrPaths {
        size,
        clear,
        body: body_shape_paths(size, BodyShape::from_str(body), dark),
        frame: frames,
        ball: balls,
    })
}

/// Build a code. `clear` is the share of the side left empty for a logo.
#[wasm_bindgen]
pub fn qr_paths(
    text: &str,
    ecl: &str,
    body: &str,
    frame: &str,
    ball: &str,
    clear: f64,
) -> Result<QrPaths, JsValue> {
    build(text, ecl, body, frame, ball, clear).map_err(|error| JsValue::from_str(&error))
}

/// A 4 by 4 sample of a body shape, for its button.
#[wasm_bindgen]
pub fn body_sample(shape: &str) -> String {
    const SAMPLE: [[u8; 4]; 4] = [[1, 1, 1, 0], [0, 0, 1, 1], [1, 0, 0, 1], [1, 1, 0, 1]];
    body_shape_paths(4, BodyShape::from_str(shape), |x, y| {
        (0..4).contains(&x) && (0..4).contains(&y) && SAMPLE[y as usize][x as usize] == 1
    })
}

/// Outer frame of a corner in a 7 by 7 box. Needs the even-odd fill rule.
#[wasm_bindgen]
pub fn frame_sample(shape: &str) -> String {
    eye_frame_path(EyeFrameShape::from_str(shape), 0.0, 0.0)
}

/// Centre of a corner in the same 7 by 7 box as `frame_sample`.
#[wasm_bindgen]
pub fn ball_sample(shape: &str) -> String {
    eye_ball_path(EyeBallShape::from_str(shape), 2.0, 2.0)
}

/// One line of text as outlines, so exported files never depend on a font.
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug)]
pub struct TextPath {
    /// Advance width in em.
    pub width: f64,
    /// Outline in em, with the baseline at zero.
    pub d: String,
    /// Characters the font cannot draw.
    pub missing: String,
}

struct Pen<'a> {
    out: &'a mut String,
    x: f64,
    scale: f64,
}

impl Pen<'_> {
    fn point(&mut self, command: &str, points: &[(f32, f32)]) {
        self.out.push_str(command);
        for (x, y) in points {
            let (x, y) = (self.x + *x as f64 * self.scale, -(*y as f64) * self.scale);
            let _ = write!(self.out, "{x:.4} {y:.4} ");
        }
    }
}

impl ttf_parser::OutlineBuilder for Pen<'_> {
    fn move_to(&mut self, x: f32, y: f32) {
        self.point("M", &[(x, y)]);
    }
    fn line_to(&mut self, x: f32, y: f32) {
        self.point("L", &[(x, y)]);
    }
    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        self.point("Q", &[(x1, y1), (x, y)]);
    }
    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        self.point("C", &[(x1, y1), (x2, y2), (x, y)]);
    }
    fn close(&mut self) {
        self.out.push('Z');
    }
}

fn outline(font: &[u8], text: &str, tracking: f64) -> Result<TextPath, String> {
    let face = ttf_parser::Face::parse(font, 0).map_err(|error| error.to_string())?;
    let scale = 1.0 / face.units_per_em() as f64;
    let mut line = TextPath { width: 0.0, d: String::new(), missing: String::new() };
    for character in text.chars() {
        let Some(glyph) = face.glyph_index(character) else {
            if !character.is_control() && !line.missing.contains(character) {
                line.missing.push(character);
            }
            continue;
        };
        face.outline_glyph(glyph, &mut Pen { out: &mut line.d, x: line.width, scale });
        line.width += face.glyph_hor_advance(glyph).unwrap_or(0) as f64 * scale + tracking;
    }
    if line.width > 0.0 {
        line.width -= tracking;
    }
    Ok(line)
}

#[wasm_bindgen]
pub fn text_path(font: &[u8], text: &str, tracking: f64) -> Result<TextPath, JsValue> {
    outline(font, text, tracking).map_err(|error| JsValue::from_str(&error))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_a_code_and_opens_a_centred_hole() {
        let full = build("https://holi.tools", "H", "square", "square", "square", 0.0).unwrap();
        let open = build("https://holi.tools", "H", "square", "square", "square", 0.22).unwrap();
        assert_eq!((full.size, full.clear), (open.size, 0));
        assert_eq!(open.clear % 2, 1);
        assert_eq!((open.size - open.clear) % 2, 0);
        assert!(open.body.len() < full.body.len());
    }

    #[test]
    fn rejects_empty_and_oversized_text() {
        assert!(build("", "M", "square", "square", "square", 0.0).is_err());
        assert!(build(&"a".repeat(3000), "H", "square", "square", "square", 0.0).is_err());
    }

    #[test]
    fn reports_a_broken_font() {
        assert!(outline(&[0, 1, 2], "hola", 0.0).is_err());
    }
}
