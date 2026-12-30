//! Anti-aliased shapes and text drawn straight into a 0RGB pixel buffer.

use std::collections::HashMap;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Color(pub f32, pub f32, pub f32);

impl Color {
    pub const fn hex(v: u32) -> Self {
        Self(
            ((v >> 16) & 255) as f32,
            ((v >> 8) & 255) as f32,
            (v & 255) as f32,
        )
    }
    pub fn mix(self, to: Self, t: f32) -> Self {
        let f = |a: f32, b: f32| a + (b - a) * t;
        Self(f(self.0, to.0), f(self.1, to.1), f(self.2, to.2))
    }
    fn pack(self) -> u32 {
        (self.0.round() as u32) << 16 | (self.1.round() as u32) << 8 | self.2.round() as u32
    }
}

/// A rectangle in logical points.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

impl Rect {
    pub const fn new(x: f32, y: f32, w: f32, h: f32) -> Self {
        Self { x, y, w, h }
    }
    pub fn contains(&self, (px, py): (f32, f32)) -> bool {
        px >= self.x && py >= self.y && px < self.x + self.w && py < self.y + self.h
    }
    /// Shrinks every side by `d`; a negative value grows the rectangle.
    pub fn inset(&self, d: f32) -> Self {
        Self::new(self.x + d, self.y + d, self.w - 2.0 * d, self.h - 2.0 * d)
    }
    pub fn center(&self) -> (f32, f32) {
        (self.x + self.w / 2.0, self.y + self.h / 2.0)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Weight {
    Medium,
    Bold,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Align {
    Left,
    Center,
    Right,
}

struct Glyph {
    left: i32,
    top: i32,
    width: usize,
    coverage: Box<[u8]>,
}

pub struct Fonts {
    medium: fontdue::Font,
    bold: fontdue::Font,
    glyphs: HashMap<(char, u32, Weight), Glyph>,
}

impl Default for Fonts {
    fn default() -> Self {
        let load = |bytes: &[u8]| {
            fontdue::Font::from_bytes(bytes, fontdue::FontSettings::default())
                .expect("the bundled font is valid")
        };
        Self {
            medium: load(include_bytes!("../fonts/onest-500.ttf")),
            bold: load(include_bytes!("../fonts/onest-700.ttf")),
            glyphs: HashMap::new(),
        }
    }
}

impl Fonts {
    fn face(&self, w: Weight) -> &fontdue::Font {
        match w {
            Weight::Medium => &self.medium,
            Weight::Bold => &self.bold,
        }
    }
    /// Text width in the same unit as `size`.
    pub fn width(&self, text: &str, size: f32, w: Weight) -> f32 {
        text.chars()
            .map(|c| self.face(w).metrics(c, size).advance_width)
            .sum()
    }
}

pub struct Canvas<'a> {
    pub px: &'a mut [u32],
    pub width: usize,
    pub height: usize,
    pub scale: f32,
    /// Horizontal pixels that may change, used to keep text inside its field.
    clip: (usize, usize),
}

impl<'a> Canvas<'a> {
    pub fn new(px: &'a mut [u32], width: usize, height: usize, scale: f32) -> Self {
        Self {
            px,
            width,
            height,
            scale,
            clip: (0, width),
        }
    }

    /// Limits drawing to the columns of `r`; `None` removes the limit.
    pub fn clip(&mut self, r: Option<Rect>) {
        self.clip = r.map_or((0, self.width), |r| {
            let at = |v: f32| ((v * self.scale).round().max(0.0) as usize).min(self.width);
            (at(r.x), at(r.x + r.w))
        });
    }

    pub fn clear(&mut self, c: Color) {
        self.px.fill(c.pack());
    }

    fn blend(px: &mut u32, c: Color, a: f32) {
        if a >= 0.998 {
            *px = c.pack();
        } else if a > 0.002 {
            *px = Color::hex(*px).mix(c, a).pack();
        }
    }

    /// Fills a rounded rectangle. A radius of half its height gives a pill or a circle.
    pub fn fill(&mut self, r: Rect, radius: f32, c: Color, alpha: f32) {
        let s = self.scale;
        let (x0, y0, x1, y1) = (r.x * s, r.y * s, (r.x + r.w) * s, (r.y + r.h) * s);
        let (hw, hh) = ((x1 - x0) / 2.0, (y1 - y0) / 2.0);
        if hw <= 0.0 || hh <= 0.0 {
            return;
        }
        let rad = (radius * s).min(hw).min(hh);
        let (cx, cy) = (x0 + hw, y0 + hh);
        let clamp = |v: f32, max: usize| (v.max(0.0) as usize).min(max);
        let (xs, xe) = (
            clamp(x0.floor(), self.width).max(self.clip.0),
            clamp(x1.ceil(), self.width),
        );
        for y in clamp(y0.floor(), self.height)..clamp(y1.ceil(), self.height) {
            let qy = (y as f32 + 0.5 - cy).abs() - hh + rad;
            let row = &mut self.px[y * self.width..][..self.width];
            for (x, px) in row.iter_mut().enumerate().take(xe).skip(xs) {
                let qx = (x as f32 + 0.5 - cx).abs() - hw + rad;
                let outside = (qx.max(0.0).powi(2) + qy.max(0.0).powi(2)).sqrt();
                let d = outside + qx.max(qy).min(0.0) - rad;
                Self::blend(px, c, (0.5 - d).clamp(0.0, 1.0) * alpha);
            }
        }
    }

    /// Draws one line of text. `y` is the baseline. Returns the width in points.
    #[allow(clippy::too_many_arguments)]
    pub fn text(
        &mut self,
        fonts: &mut Fonts,
        text: &str,
        (x, y): (f32, f32),
        size: f32,
        weight: Weight,
        align: Align,
        c: Color,
        alpha: f32,
    ) -> f32 {
        let px_size = size * self.scale;
        let total = fonts.width(text, px_size, weight);
        let mut pen = x * self.scale
            - match align {
                Align::Left => 0.0,
                Align::Center => total / 2.0,
                Align::Right => total,
            };
        let base = (y * self.scale).round() as i32;
        if fonts.glyphs.len() > 400 {
            fonts.glyphs.clear();
        }
        for ch in text.chars() {
            let key = (ch, px_size.to_bits(), weight);
            if !fonts.glyphs.contains_key(&key) {
                let (m, cov) = fonts.face(weight).rasterize(ch, px_size);
                let top = -m.ymin - m.height as i32;
                let coverage = cov.into_boxed_slice();
                fonts.glyphs.insert(
                    key,
                    Glyph {
                        left: m.xmin,
                        top,
                        width: m.width,
                        coverage,
                    },
                );
            }
            let g = &fonts.glyphs[&key];
            let (gx, gy) = (pen.round() as i32 + g.left, base + g.top);
            for (i, &cov) in g.coverage.iter().enumerate() {
                let (px, py) = (gx + (i % g.width) as i32, gy + (i / g.width) as i32);
                let inside = px >= self.clip.0 as i32
                    && py >= 0
                    && (px as usize) < self.clip.1
                    && (py as usize) < self.height;
                if cov > 0 && inside {
                    let at = py as usize * self.width + px as usize;
                    Self::blend(&mut self.px[at], c, cov as f32 / 255.0 * alpha);
                }
            }
            pen += fonts.face(weight).metrics(ch, px_size).advance_width;
        }
        total / self.scale
    }
}
