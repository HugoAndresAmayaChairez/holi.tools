//! Ready-made pieces that give every Holi app the same look.

use crate::paint::{Align, Color, Rect, Weight};
use crate::ui::Ui;

impl Ui<'_> {
    /// The Holi wordmark, the app's name and the theme switch.
    pub fn header(&mut self, app: &str, area: Rect) {
        let mut x = area.x + 2.0;
        for (letter, c) in ["h", "o", "l", "i"].iter().zip(self.theme.wordmark) {
            x += self.text(
                letter,
                (x, area.y + 26.0),
                26.0,
                Weight::Bold,
                Align::Left,
                c,
                1.0,
            ) - 1.0;
        }
        let ink = self.theme.text;
        self.text(
            app,
            (x + 8.0, area.y + 26.0),
            26.0,
            Weight::Bold,
            Align::Left,
            ink,
            1.0,
        );
        self.theme_switch(Rect::new(area.x + area.w - 36.0, area.y, 36.0, 36.0));
    }

    /// A sun in the light theme that turns into a moon in the dark one.
    pub fn theme_switch(&mut self, r: Rect) {
        let spoken = if self.is_dark() {
            "Usar tema claro"
        } else {
            "Usar tema oscuro"
        };
        let surface = self.theme.surface;
        let (clicked, body) = self.pressable("theme button", r, r.h / 2.0, spoken, surface);
        if clicked {
            self.toggle_theme();
        }
        let t = self.animate("moon", if self.is_dark() { 1.0 } else { 0.0 }, 12.0);
        let (cx, cy) = body.center();
        let ink = self.theme.text;
        let mut dot = |x: f32, y: f32, r: f32, c, a| {
            self.canvas
                .fill(Rect::new(x - r, y - r, r * 2.0, r * 2.0), r, c, a);
        };
        for i in 0..8 {
            let a = i as f32 * std::f32::consts::FRAC_PI_4;
            let d = 10.0 - 3.0 * t;
            dot(cx + a.cos() * d, cy + a.sin() * d, 1.3, ink, 1.0 - t);
        }
        dot(cx, cy, 5.0 + 3.0 * t, ink, 1.0);
        dot(
            cx + 4.0 + 10.0 * (1.0 - t),
            cy - 3.0 - 8.0 * (1.0 - t),
            6.5 * t,
            surface,
            1.0,
        );
    }

    /// A button with a short text.
    pub fn pill(&mut self, name: &str, r: Rect, label: &str, fill: Color, ink: Color) -> bool {
        let (clicked, body) = self.pressable(name, r, (r.h / 2.0).min(18.0), label, fill);
        let (cx, cy) = body.center();
        let size = 16.0 * ((r.w - 12.0) / self.text_width(label, 16.0, Weight::Bold)).min(1.0);
        self.text(
            label,
            (cx, cy + size * 0.35),
            size,
            Weight::Bold,
            Align::Center,
            ink,
            1.0,
        );
        clicked
    }

    /// A round color to choose from, ringed when chosen.
    pub fn swatch(&mut self, name: &str, r: Rect, spoken: &str, c: Color, on: bool) -> bool {
        let ring = self.animate(&format!("{name}/on"), if on { 1.0 } else { 0.0 }, 18.0);
        let (ink, background) = (self.theme.text, self.theme.background);
        let (clicked, body) = self.pressable(name, r, r.h / 2.0, spoken, background);
        self.mark_choice(on);
        self.canvas.fill(body, body.h / 2.0, ink, ring);
        self.canvas
            .fill(body.inset(2.0), body.h / 2.0, background, ring);
        // A thin edge keeps dark colors visible on the dark theme.
        let dot = body.inset(1.0 + 3.5 * ring);
        self.canvas
            .fill(dot, dot.h / 2.0, background.mix(ink, 0.35), 1.0);
        self.canvas.fill(dot.inset(1.0), dot.h / 2.0, c, 1.0);
        clicked
    }

    /// One line of text at the top of `r`, cut with an ellipsis when it does not fit.
    pub fn text_fit(&mut self, text: &str, r: Rect, size: f32, c: Color) {
        let mut shown = text.to_string();
        if self.text_width(text, size, Weight::Medium) > r.w {
            while !shown.is_empty() && self.text_width(&shown, size, Weight::Medium) + size > r.w {
                shown.pop();
            }
            shown.push('…');
        }
        self.text(
            &shown,
            (r.x, r.y + size),
            size,
            Weight::Medium,
            Align::Left,
            c,
            1.0,
        );
    }
}
