//! From text to a picture of its QR code.

use holi_qr::{generate_qr, ErrorCorrectionLevel};
use holi_ui::{Canvas, Color, Picture, Rect};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Shape {
    Squares,
    Dots,
    Soft,
}

/// The quiet border that scanners need, in modules.
const MARGIN: usize = 4;
/// The three corner marks are 7 modules wide.
const MARK: usize = 7;

pub struct Code {
    size: usize,
    dark: Vec<bool>,
}

impl Code {
    /// `None` when the text is empty or too long for a QR code.
    pub fn new(text: &str) -> Option<Self> {
        let qr = generate_qr(text, ErrorCorrectionLevel::Medium).ok()?;
        let size = qr.size();
        let dark: Vec<bool> = qr
            .get_modules()
            .iter()
            .take(size * size)
            .map(|&m| m == 1)
            .collect();
        (dark.len() == size * size).then_some(Self { size, dark })
    }

    fn at(&self, x: isize, y: isize) -> bool {
        let inside = |v: isize| (0..self.size as isize).contains(&v);
        inside(x) && inside(y) && self.dark[y as usize * self.size + x as usize]
    }

    fn in_mark(&self, x: usize, y: usize) -> bool {
        let far = self.size - MARK;
        (x < MARK && (y < MARK || y >= far)) || (x >= far && y < MARK)
    }

    /// Draws the code inside the square `r`, border included.
    pub fn draw(&self, canvas: &mut Canvas, r: Rect, shape: Shape, ink: Color, paper: Color) {
        canvas.fill(r, 0.0, paper, 1.0);
        // Whole pixels per module keep the edges sharp and easy to scan.
        let exact = r.w * canvas.scale / (self.size + 2 * MARGIN) as f32;
        let m = if exact >= 1.0 { exact.floor() } else { exact } / canvas.scale;
        let snap = |v: f32| (v * canvas.scale).round() / canvas.scale;
        let left = snap(r.x + (r.w - m * self.size as f32) / 2.0);
        let top = snap(r.y + (r.h - m * self.size as f32) / 2.0);
        for y in 0..self.size {
            for x in 0..self.size {
                if !self.dark[y * self.size + x] || (shape != Shape::Squares && self.in_mark(x, y))
                {
                    continue;
                }
                let cell = Rect::new(left + x as f32 * m, top + y as f32 * m, m, m);
                match shape {
                    Shape::Squares => canvas.fill(cell, 0.0, ink, 1.0),
                    Shape::Dots => canvas.fill(cell.inset(m * 0.06), m, ink, 1.0),
                    Shape::Soft => {
                        canvas.fill(cell, m / 2.0, ink, 1.0);
                        // Joins neighbors, so only the free ends stay round.
                        let half = m / 2.0;
                        for (dx, dy) in [(-1, 0), (1, 0), (0, -1), (0, 1)] {
                            if self.at(x as isize + dx, y as isize + dy) {
                                let (jx, jy) = (
                                    cell.x + half * dx.max(0) as f32,
                                    cell.y + half * dy.max(0) as f32,
                                );
                                let (w, h) = if dx != 0 { (half, m) } else { (m, half) };
                                canvas.fill(Rect::new(jx, jy, w, h), 0.0, ink, 1.0);
                            }
                        }
                    }
                }
            }
        }
        if shape != Shape::Squares {
            let far = (self.size - MARK) as f32 * m;
            for (dx, dy) in [(0.0, 0.0), (far, 0.0), (0.0, far)] {
                let mark = Rect::new(left + dx, top + dy, m * MARK as f32, m * MARK as f32);
                canvas.fill(mark, m * 2.2, ink, 1.0);
                canvas.fill(mark.inset(m), m * 1.3, paper, 1.0);
                canvas.fill(mark.inset(m * 2.0), m, ink, 1.0);
            }
        }
    }

    pub fn picture(&self, side: usize, shape: Shape, ink: Color, paper: Color) -> Picture {
        let mut px = vec![0; side * side];
        let whole = Rect::new(0.0, 0.0, side as f32, side as f32);
        self.draw(
            &mut Canvas::new(&mut px, side, side, 1.0),
            whole,
            shape,
            ink,
            paper,
        );
        let rgba = px
            .iter()
            .flat_map(|p| [(p >> 16) as u8, (p >> 8) as u8, *p as u8, 255])
            .collect();
        Picture {
            width: side,
            height: side,
            rgba,
        }
    }
}

pub fn png(p: &Picture) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut e = png::Encoder::new(&mut out, p.width as u32, p.height as u32);
    e.set_color(png::ColorType::Rgba);
    e.set_depth(png::BitDepth::Eight);
    let mut w = e.write_header().map_err(|e| e.to_string())?;
    w.write_image_data(&p.rgba).map_err(|e| e.to_string())?;
    w.finish().map_err(|e| e.to_string())?;
    Ok(out)
}

/// Reads `#17151f`, `17151F` or `fff`.
pub fn parse_color(text: &str) -> Option<Color> {
    let t = text.trim().trim_start_matches('#');
    if !t.is_ascii() || !t.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let long: String = match t.len() {
        3 => t.chars().flat_map(|c| [c, c]).collect(),
        6 => t.into(),
        _ => return None,
    };
    u32::from_str_radix(&long, 16).ok().map(Color::hex)
}

/// WCAG contrast between two colors, from 1 to 21.
pub fn contrast(a: Color, b: Color) -> f32 {
    let (a, b) = (light(a), light(b));
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}

fn light(c: Color) -> f32 {
    let f = |v: f32| {
        let v = v / 255.0;
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * f(c.0) + 0.7152 * f(c.1) + 0.0722 * f(c.2)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_style_can_be_scanned() {
        let texts = [
            "https://holi.tools",
            "Año nuevo en México: 100 % listo",
            &"holi ".repeat(120),
        ];
        for text in texts {
            let code = Code::new(text).expect("the text fits");
            for shape in [Shape::Squares, Shape::Dots, Shape::Soft] {
                for ink in [0x17151f, 0x4b3fd0, 0xd9402a, 0x16803f] {
                    let image =
                        png(&code.picture(1024, shape, Color::hex(ink), Color::hex(0xffffff)))
                            .unwrap();
                    let read = holi_qr::decode_image(&image);
                    assert_eq!(read.ok().as_deref(), Some(text), "{shape:?} {ink:x}");
                }
            }
        }
    }

    #[test]
    fn rejects_empty_and_huge_text() {
        assert!(Code::new("").is_none());
        assert!(Code::new(&"a".repeat(5000)).is_none());
    }

    #[test]
    fn reads_colors() {
        assert_eq!(parse_color(" #FFF "), Some(Color::hex(0xffffff)));
        assert_eq!(parse_color("4b3fd0"), Some(Color::hex(0x4b3fd0)));
        for bad in ["", "#12", "ññ", "#12345g", "1234567"] {
            assert_eq!(parse_color(bad), None, "{bad}");
        }
    }
}
