//! Holi QR's window.

use crate::code::{contrast, parse_color, png, Code, Shape};
use holi_ui::{Align, Color, Outcome, Rect, TextField, Ui, Weight, INK, VIOLET, YELLOW};

const INKS: [(u32, &str); 6] = [
    (0x17151f, "Negro"),
    (0x4b3fd0, "Violeta"),
    (0xd9402a, "Rojo"),
    (0x16803f, "Verde"),
    (0x0b63b5, "Azul"),
    (0xb03a7a, "Rosa"),
];
const SHAPES: [(Shape, &str); 3] = [
    (Shape::Squares, "Cuadros"),
    (Shape::Dots, "Puntos"),
    (Shape::Soft, "Suave"),
];
const PAPER: Color = Color::hex(0xffffff);
const EXPORT: usize = 1024;
const PAD: f32 = 20.0;

pub struct Qr {
    text: TextField,
    color: TextField,
    shape: Shape,
    code: Option<Code>,
    /// The last thing that happened, and whether it went well.
    notice: Option<(String, bool)>,
    started: bool,
}

impl Default for Qr {
    fn default() -> Self {
        Self {
            text: TextField::new(""),
            color: TextField::new("#17151f"),
            shape: Shape::Squares,
            code: None,
            notice: None,
            started: false,
        }
    }
}

pub fn icon(ui: &mut Ui) {
    ui.canvas
        .fill(Rect::new(0.0, 0.0, ui.width, ui.height), 0.0, VIOLET, 1.0);
    for (x, y) in [(13.0, 13.0), (35.0, 13.0), (13.0, 35.0)] {
        let mark = Rect::new(x, y, 16.0, 16.0);
        ui.canvas.fill(mark, 5.0, INK, 1.0);
        ui.canvas.fill(mark.inset(3.5), 2.5, VIOLET, 1.0);
        ui.canvas.fill(mark.inset(6.0), 2.0, INK, 1.0);
    }
    ui.canvas
        .fill(Rect::new(38.0, 38.0, 10.0, 10.0), 5.0, INK, 1.0);
}

impl Qr {
    pub fn draw(&mut self, ui: &mut Ui) {
        if !self.started {
            self.started = true;
            ui.focus("text");
        }
        match ui.outcome() {
            Some(Outcome::Saved(path)) => self.notice = Some((format!("Guardado en {path}"), true)),
            Some(Outcome::Copied) => self.notice = Some(("Imagen copiada".into(), true)),
            Some(Outcome::Failed(e)) => {
                self.notice = Some((format!("No se pudo completar. {e}"), false))
            }
            None => {}
        }
        let (w, h) = (ui.width - 2.0 * PAD, ui.height - 2.0 * PAD);
        if ui.width >= 640.0 {
            let form = (w * 0.5).min(400.0);
            self.form(ui, Rect::new(PAD, PAD, form, h));
            let x = PAD + form + PAD;
            self.preview(ui, Rect::new(x, PAD, ui.width - x - PAD, h));
        } else {
            let form = 400.0;
            self.form(ui, Rect::new(PAD, PAD, w, form));
            self.preview(ui, Rect::new(PAD, PAD + form + 12.0, w, h - form - 12.0));
        }
    }

    fn ink(&self) -> Option<Color> {
        parse_color(self.color.text())
    }

    fn form(&mut self, ui: &mut Ui, r: Rect) {
        ui.header("QR", Rect::new(r.x, r.y, r.w, 36.0));
        let (ink, muted) = (ui.theme.text, ui.theme.muted);
        let label = |ui: &mut Ui, text: &str, y: f32| {
            ui.text(
                text,
                (r.x + 2.0, y),
                16.0,
                Weight::Bold,
                Align::Left,
                ink,
                1.0,
            );
        };

        let mut y = r.y + 70.0;
        label(ui, "Enlace o texto", y);
        let field = Rect::new(r.x, y + 10.0, r.w, 50.0);
        if ui.text_field(
            "text",
            field,
            &mut self.text,
            "https://…",
            "Enlace o texto del código",
        ) {
            self.code = Code::new(self.text.text());
            self.notice = None;
        }

        y += 88.0;
        label(ui, "Color", y);
        let side = 36.0;
        let gap = ((r.w - 112.0 - side * 6.0) / 6.0).clamp(4.0, 10.0);
        let now = self.ink();
        for (i, (hex, name)) in INKS.into_iter().enumerate() {
            let c = Color::hex(hex);
            let at = Rect::new(r.x + i as f32 * (side + gap), y + 17.0, side, side);
            if ui.swatch(&format!("ink {name}"), at, name, c, now == Some(c)) {
                self.color.set(&format!("#{hex:06x}"));
                self.notice = None;
            }
        }
        let used = 6.0 * (side + gap);
        let custom = Rect::new(r.x + used, y + 12.0, r.w - used, 46.0);
        if ui.text_field(
            "color",
            custom,
            &mut self.color,
            "#17151f",
            "Color en hexadecimal",
        ) {
            self.notice = None;
        }

        y += 84.0;
        label(ui, "Forma", y);
        let w = (r.w - 16.0) / 3.0;
        for (i, (shape, name)) in SHAPES.into_iter().enumerate() {
            let at = Rect::new(r.x + i as f32 * (w + 8.0), y + 12.0, w, 44.0);
            let on = self.shape == shape;
            let (fill, text) = if on {
                (VIOLET, INK)
            } else {
                (ui.theme.surface, ink)
            };
            if ui.pill(&format!("shape {name}"), at, name, fill, text) {
                self.shape = shape;
            }
            ui.mark_choice(on);
        }

        y += 74.0;
        let ready = self.code.is_some() && now.is_some();
        let (save, copy) = (
            Rect::new(r.x, y, r.w * 0.56 - 4.0, 50.0),
            Rect::new(r.x + r.w * 0.56 + 4.0, y, r.w * 0.44 - 4.0, 50.0),
        );
        let faded = |ui: &Ui, c: Color| {
            if ready {
                c
            } else {
                c.mix(ui.theme.background, 0.6)
            }
        };
        let (fill, on_fill) = (faded(ui, YELLOW), if ready { INK } else { muted });
        let wants_save = ui.pill("save", save, "Guardar PNG", fill, on_fill);
        let (fill, text) = (ui.theme.surface, if ready { ink } else { muted });
        let wants_copy = ui.pill("copy", copy, "Copiar", fill, text);
        if let (Some(code), Some(c), true) = (&self.code, now, wants_save || wants_copy) {
            let picture = code.picture(EXPORT, self.shape, c, PAPER);
            if wants_copy {
                ui.copy_picture(picture);
            } else {
                match png(&picture) {
                    Ok(bytes) => ui.save("codigo-qr.png", bytes),
                    Err(e) => {
                        self.notice = Some((format!("No se pudo crear la imagen. {e}"), false))
                    }
                }
            }
        }

        let (message, good) = self.message(now);
        let c = if good { muted } else { ui.theme.error };
        ui.text_fit(
            &message,
            Rect::new(r.x + 2.0, y + 62.0, r.w - 4.0, 20.0),
            14.0,
            c,
        );
        ui.announce("message", Rect::new(r.x, y + 62.0, r.w, 20.0), &message);
    }

    fn message(&self, ink: Option<Color>) -> (String, bool) {
        if let Some(n) = &self.notice {
            return n.clone();
        }
        match ink {
            None => ("Escribe el color así: #4b3fd0".into(), false),
            Some(c) if contrast(c, PAPER) < 3.0 => {
                ("Color muy claro: quizá no se pueda escanear".into(), false)
            }
            _ if !self.text.text().is_empty() && self.code.is_none() => {
                ("El texto es demasiado largo para un QR".into(), false)
            }
            _ => ("Todo se crea en este equipo".into(), true),
        }
    }

    fn preview(&mut self, ui: &mut Ui, r: Rect) {
        let surface = ui.theme.surface;
        ui.canvas.fill(r, 28.0, surface, 1.0);
        let side = (r.w.min(r.h) - 32.0).min(460.0);
        if side < 40.0 {
            return;
        }
        let at = Rect::new(
            r.x + (r.w - side) / 2.0,
            r.y + (r.h - side) / 2.0,
            side,
            side,
        );
        let shown = ui.animate("shown", if self.code.is_some() { 1.0 } else { 0.0 }, 14.0);
        match (&self.code, self.ink()) {
            (Some(code), ink) => {
                let card = at.inset((1.0 - shown) * side * 0.06);
                ui.canvas.fill(card.inset(-8.0), 20.0, PAPER, 1.0);
                code.draw(&mut ui.canvas, card, self.shape, ink.unwrap_or(INK), PAPER);
                ui.announce("preview", at, &format!("Código QR de {}", self.text.text()));
            }
            (None, _) => {
                let (muted, (cx, cy)) = (ui.theme.muted, r.center());
                ui.text(
                    "Tu código aparece aquí",
                    (cx, cy),
                    17.0,
                    Weight::Medium,
                    Align::Center,
                    muted,
                    1.0,
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use holi_ui::{Canvas, Key, State};

    fn render(state: &mut State, qr: &mut Qr, (w, h): (usize, usize), scale: f32) -> Vec<u32> {
        let mut px = vec![0; w * h];
        for _ in 0..400 {
            state.frame(Canvas::new(&mut px, w, h, scale), 0.016, &mut |ui| {
                qr.draw(ui)
            });
            if !state.animating {
                return px;
            }
        }
        panic!("an animation never ends");
    }

    fn write(state: &mut State, text: &str) {
        state.keys = text.chars().map(Key::Char).collect();
    }

    #[test]
    fn typing_makes_a_code_and_saving_makes_a_png() {
        let (mut s, mut q) = (State::default(), Qr::default());
        write(&mut s, "https://holi.tools");
        render(&mut s, &mut q, (820, 560), 1.0);
        s.remote_click = Some(s.nodes.iter().find(|n| n.name == "Guardar PNG").unwrap().id);
        render(&mut s, &mut q, (820, 560), 1.0);
        let (name, bytes) = s.save.take().expect("a file to save");
        assert_eq!(name, "codigo-qr.png");
        assert_eq!(holi_qr::decode_image(&bytes).unwrap(), "https://holi.tools");
    }

    #[test]
    fn the_preview_itself_can_be_scanned() {
        let (mut s, mut q) = (State::default(), Qr::default());
        write(&mut s, "https://holi.tools/qr");
        let px = render(&mut s, &mut q, (820, 560), 1.0);
        let rgba = px
            .iter()
            .flat_map(|p| [(p >> 16) as u8, (p >> 8) as u8, *p as u8, 255])
            .collect();
        let shot = png(&holi_ui::Picture {
            width: 820,
            height: 560,
            rgba,
        })
        .unwrap();
        assert_eq!(
            holi_qr::decode_image(&shot).unwrap(),
            "https://holi.tools/qr"
        );
    }

    #[test]
    fn every_size_draws() {
        for size in [(1, 1), (100, 80), (320, 480), (1900, 300), (900, 2000)] {
            let (mut s, mut q) = (State::default(), Qr::default());
            write(&mut s, "hola");
            render(&mut s, &mut q, size, 1.25);
        }
    }

    /// `HOLI_SHOTS=/tmp/shots cargo test -p holi-qr-app -- --ignored`
    #[test]
    #[ignore]
    fn save_pictures() {
        let dir = std::path::PathBuf::from(std::env::var("HOLI_SHOTS").expect("set HOLI_SHOTS"));
        for (name, dark, (w, h), text, color, shape) in [
            (
                "qr-light",
                false,
                (1640, 920),
                "https://holi.tools/qr",
                "#4b3fd0",
                Shape::Soft,
            ),
            (
                "qr-dark",
                true,
                (1640, 920),
                "https://holi.tools",
                "#17151f",
                Shape::Dots,
            ),
            (
                "qr-empty",
                false,
                (1640, 920),
                "",
                "#17151f",
                Shape::Squares,
            ),
            (
                "qr-narrow",
                true,
                (720, 1500),
                "https://ejemplo.com/una/direccion/muy/larga?que=no-cabe",
                "#fc0",
                Shape::Squares,
            ),
        ] {
            let (mut s, mut q) = (State::default(), Qr::default());
            (s.dark, q.shape) = (dark, shape);
            q.color.set(color);
            write(&mut s, text);
            let px = render(&mut s, &mut q, (w, h), 2.0);
            let rgba = px
                .iter()
                .flat_map(|p| [(p >> 16) as u8, (p >> 8) as u8, *p as u8, 255])
                .collect();
            let out = png(&holi_ui::Picture {
                width: w,
                height: h,
                rgba,
            })
            .unwrap();
            std::fs::write(dir.join(format!("{name}.png")), out).unwrap();
        }
    }
}
