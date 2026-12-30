//! The calculator's window.

use crate::calc::{pretty, Calc, Error};
use holi_ui::{Align, Key, Rect, Ui, Weight, INK, PINK, VIOLET, YELLOW};

/// Key, label and spoken name, in reading order.
const KEYS: [(char, &str, &str); 20] = [
    ('C', "C", "Borrar todo"),
    ('p', "( )", "Paréntesis"),
    ('%', "%", "Por ciento"),
    ('/', "÷", "Entre"),
    ('7', "7", "7"),
    ('8', "8", "8"),
    ('9', "9", "9"),
    ('*', "×", "Por"),
    ('4', "4", "4"),
    ('5', "5", "5"),
    ('6', "6", "6"),
    ('-', "−", "Menos"),
    ('1', "1", "1"),
    ('2', "2", "2"),
    ('3', "3", "3"),
    ('+', "+", "Más"),
    ('0', "0", "0"),
    ('.', ".", "Punto decimal"),
    ('<', "←", "Borrar"),
    ('=', "=", "Igual"),
];

const PAD: f32 = 16.0;
/// From this width on, past operations get their own column.
const WIDE: f32 = 600.0;

pub fn icon(ui: &mut Ui) {
    let r = Rect::new(0.0, 0.0, ui.width, ui.height);
    ui.canvas.fill(r, 0.0, YELLOW, 1.0);
    for y in [22.0, 36.0] {
        ui.canvas.fill(Rect::new(15.0, y, 34.0, 7.0), 3.5, INK, 1.0);
    }
}

pub fn draw(ui: &mut Ui, calc: &mut Calc) {
    let before = (calc.input.clone(), calc.done.is_some());
    keyboard(ui, calc);
    let wide = ui.width >= WIDE;
    let main = Rect::new(
        PAD,
        PAD,
        if wide { ui.width * 0.56 } else { ui.width } - 2.0 * PAD,
        ui.height - 2.0 * PAD,
    );
    header(ui, main);
    let pad_top = main.y + main.h - (main.h * 0.64).min(460.0);
    display(
        ui,
        calc,
        Rect::new(
            main.x,
            main.y + 44.0,
            main.w,
            pad_top - main.y - 44.0 - 14.0,
        ),
    );
    keypad(
        ui,
        calc,
        Rect::new(main.x, pad_top, main.w, main.y + main.h - pad_top),
    );
    if wide {
        let x = main.x + main.w + PAD;
        history(ui, calc, Rect::new(x, main.y, ui.width - x - PAD, main.h));
    }
    if !before.1 && calc.done.is_some() {
        ui.restart("result", 0.0);
    } else if before.0 != calc.input {
        ui.restart("typed", 0.0);
    }
}

fn keyboard(ui: &mut Ui, calc: &mut Calc) {
    if let Some(text) = ui.pasted() {
        calc.paste(&text);
    }
    for k in ui.keys() {
        let c = match k {
            Key::Char(c @ ('0'..='9' | '+' | '-' | '*' | '/' | '%' | '(' | ')' | '.' | '=')) => c,
            Key::Char(',') => '.',
            Key::Char('x' | 'X') => '*',
            Key::Char('c' | 'C') | Key::Escape | Key::Delete => 'C',
            Key::Enter => '=',
            Key::Backspace => '<',
            Key::Copy => {
                ui.copy(calc.preview().unwrap_or_else(|| calc.input.clone()));
                ui.restart("copied", 1.0);
                continue;
            }
            Key::Char(_) | Key::Paste => continue,
        };
        calc.press(c);
        let shown = if matches!(c, '(' | ')') { 'p' } else { c };
        ui.flash(&format!("key {shown}"));
    }
}

fn header(ui: &mut Ui, area: Rect) {
    let mut x = area.x + 2.0;
    for (letter, c) in ["h", "o", "l", "i"].iter().zip(ui.theme.wordmark) {
        x += ui.text(
            letter,
            (x, area.y + 26.0),
            26.0,
            Weight::Bold,
            Align::Left,
            c,
            1.0,
        ) - 1.0;
    }
    let size = 36.0;
    let r = Rect::new(area.x + area.w - size, area.y, size, size);
    let spoken = if ui.is_dark() {
        "Usar tema claro"
    } else {
        "Usar tema oscuro"
    };
    let surface = ui.theme.surface;
    let (clicked, body) = ui.pressable("theme button", r, size / 2.0, spoken, surface);
    if clicked {
        ui.toggle_theme();
    }
    // A sun in the light theme that turns into a moon in the dark one.
    let t = ui.animate("moon", if ui.is_dark() { 1.0 } else { 0.0 }, 12.0);
    let (cx, cy) = body.center();
    let ink = ui.theme.text;
    let mut dot = |x: f32, y: f32, r: f32, c, a| {
        ui.canvas
            .fill(Rect::new(x - r, y - r, r * 2.0, r * 2.0), r, c, a)
    };
    for i in 0..8 {
        let a = i as f32 * std::f32::consts::FRAC_PI_4;
        let d = 10.0 - 3.0 * t;
        dot(cx + a.cos() * d, cy + a.sin() * d, 1.3, ink, 1.0 - t);
    }
    let disc = 5.0 + 3.0 * t;
    dot(cx, cy, disc, ink, 1.0);
    dot(
        cx + 4.0 + 10.0 * (1.0 - t),
        cy - 3.0 - 8.0 * (1.0 - t),
        6.5 * t,
        surface,
        1.0,
    );
}

fn display(ui: &mut Ui, calc: &Calc, r: Rect) {
    let right = r.x + r.w - 4.0;
    let small = 18.0;
    let settle = ui.animate("result", 1.0, 13.0);
    let typed = ui.animate("typed", 1.0, 26.0);
    let (above, big, color) = match calc.error {
        Some(e) => {
            let text = match e {
                Error::DivisionByZero => "No se puede dividir entre 0",
                Error::TooLarge => "El número es demasiado grande",
            };
            (
                calc.done.as_deref().map(pretty),
                text.to_string(),
                ui.theme.error,
            )
        }
        None => {
            let big = if calc.input.is_empty() {
                "0".into()
            } else {
                pretty(&calc.input)
            };
            (calc.done.as_deref().map(pretty), big, ui.theme.text)
        }
    };
    let base = r.y + r.h - 34.0;
    let max = (r.h * 0.5).clamp(26.0, 58.0);
    // Long numbers shrink first; past the smallest size, the newest digits stay visible.
    let width = ui.text_width(&big, max, Weight::Bold);
    let smallest = if calc.error.is_some() { 12.0 } else { 20.0 };
    let size = (max * ((r.w - 8.0) / width).min(1.0)).max(smallest);
    let shown = fit_end(ui, &big, size, Weight::Bold, r.w - 8.0);
    ui.text(
        &shown,
        (right, base + (1.0 - settle) * 16.0),
        size,
        Weight::Bold,
        Align::Right,
        color,
        settle.min(0.55 + 0.45 * typed),
    );
    let muted = ui.theme.muted;
    if let Some(a) = above {
        let a = fit_end(ui, &format!("{a} ="), small, Weight::Medium, r.w - 8.0);
        ui.text(
            &a,
            (right, (base - max - 4.0).max(r.y + 14.0)),
            small,
            Weight::Medium,
            Align::Right,
            muted,
            settle,
        );
    }
    let copied = ui.animate("copied", 0.0, 2.2);
    let below = if copied > 0.05 {
        Some("Copiado".to_string())
    } else {
        calc.preview().map(|p| format!("= {}", pretty(&p)))
    };
    if let Some(p) = &below {
        ui.text(
            p,
            (right, base + 28.0),
            small,
            Weight::Medium,
            Align::Right,
            muted,
            1.0,
        );
    }
    let mut spoken = big;
    if let Some(p) = below {
        spoken = format!("{spoken}, {p}");
    }
    ui.announce("display", r, &spoken);
}

/// Cuts the start of `text` until it fits in `width`.
fn fit_end(ui: &Ui, text: &str, size: f32, weight: Weight, width: f32) -> String {
    if ui.text_width(text, size, weight) <= width {
        return text.into();
    }
    let mut at = text.char_indices().map(|(i, _)| i).skip(1);
    at.find(|&i| ui.text_width(&text[i..], size, weight) + size <= width)
        .map_or(String::new(), |i| format!("…{}", &text[i..]))
}

fn keypad(ui: &mut Ui, calc: &mut Calc, r: Rect) {
    let gap = 8.0;
    let (w, h) = ((r.w - gap * 3.0) / 4.0, (r.h - gap * 4.0) / 5.0);
    for (i, (key, label, spoken)) in KEYS.into_iter().enumerate() {
        let at = Rect::new(
            r.x + (i % 4) as f32 * (w + gap),
            r.y + (i / 4) as f32 * (h + gap),
            w,
            h,
        );
        let (fill, ink) = match key {
            '=' => (YELLOW, INK),
            '+' | '-' | '*' | '/' => (VIOLET, INK),
            'C' => (PINK, INK),
            _ => (ui.theme.surface, ui.theme.text),
        };
        if ui.button(&format!("key {key}"), at, label, spoken, fill, ink) {
            calc.press(key);
        }
    }
}

fn history(ui: &mut Ui, calc: &mut Calc, r: Rect) {
    let (surface, text, muted) = (ui.theme.surface, ui.theme.text, ui.theme.muted);
    ui.canvas.fill(r, 24.0, surface, 1.0);
    let x = r.x + 20.0;
    ui.text(
        "Historial",
        (x, r.y + 34.0),
        20.0,
        Weight::Bold,
        Align::Left,
        text,
        1.0,
    );
    if calc.history.is_empty() {
        ui.text(
            "Tus operaciones aparecen aquí.",
            (x, r.y + 64.0),
            15.0,
            Weight::Medium,
            Align::Left,
            muted,
            1.0,
        );
        return;
    }
    let row = 58.0;
    let fits = ((r.h - 60.0) / row) as usize;
    let mut picked = None;
    for (i, (op, result)) in calc.history.iter().rev().take(fits).enumerate() {
        let at = Rect::new(
            r.x + 8.0,
            r.y + 52.0 + i as f32 * row,
            r.w - 16.0,
            row - 4.0,
        );
        let (op, big) = (pretty(op), pretty(result));
        let (clicked, body) = ui.pressable(
            &format!("past {i}"),
            at,
            16.0,
            &format!("Usar {op} = {big}"),
            surface,
        );
        let op = fit_end(ui, &op, 14.0, Weight::Medium, body.w - 24.0);
        ui.text(
            &op,
            (body.x + 12.0, body.y + 21.0),
            14.0,
            Weight::Medium,
            Align::Left,
            muted,
            1.0,
        );
        ui.text(
            &big,
            (body.x + 12.0, body.y + 43.0),
            19.0,
            Weight::Bold,
            Align::Left,
            text,
            1.0,
        );
        if clicked {
            picked = Some(result.clone());
        }
    }
    if let Some(result) = picked {
        calc.press('C');
        calc.input = result;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use holi_ui::{Canvas, State};

    /// Runs the screen without a window until it rests, and returns its pixels.
    fn render(state: &mut State, calc: &mut Calc, (w, h): (usize, usize), scale: f32) -> Vec<u32> {
        let mut px = vec![0; w * h];
        for _ in 0..400 {
            let canvas = Canvas {
                px: &mut px,
                width: w,
                height: h,
                scale,
            };
            state.frame(canvas, 0.016, &mut |ui| draw(ui, calc));
            if !state.animating {
                break;
            }
        }
        assert!(!state.animating, "an animation never ends");
        px
    }

    #[test]
    fn typing_and_clicking_reach_the_calculator() {
        let (mut s, mut c) = (State::default(), Calc::default());
        s.keys = vec![Key::Char('7'), Key::Char('+'), Key::Char('8'), Key::Enter];
        render(&mut s, &mut c, (340, 560), 1.0);
        assert_eq!(c.input, "15");
        let seven = s
            .nodes
            .iter()
            .find(|n| n.name == "7")
            .expect("the 7 key")
            .id;
        s.remote_click = Some(seven);
        render(&mut s, &mut c, (340, 560), 1.0);
        assert_eq!(c.input, "7");
        assert!(
            s.nodes.iter().any(|n| !n.button && n.name == "7"),
            "screen readers hear the display"
        );
    }

    #[test]
    fn every_size_draws() {
        for size in [(1, 1), (60, 40), (280, 420), (1600, 300), (900, 2000)] {
            let mut c = Calc::default();
            "123456789*987654321=/7p".chars().for_each(|k| c.press(k));
            render(&mut State::default(), &mut c, size, 1.25);
        }
    }

    /// Saves pictures for a visual review:
    /// `HOLI_SHOTS=/tmp/shots cargo test -p holi-calc -- --ignored`
    #[test]
    #[ignore]
    fn save_pictures() {
        let dir = std::path::PathBuf::from(std::env::var("HOLI_SHOTS").expect("set HOLI_SHOTS"));
        let save = |name: &str, (w, h): (usize, usize), px: &[u32]| {
            let mut out = format!("P6 {w} {h} 255\n").into_bytes();
            out.extend(
                px.iter()
                    .flat_map(|p| [(p >> 16) as u8, (p >> 8) as u8, *p as u8]),
            );
            std::fs::write(dir.join(format!("{name}.ppm")), out).expect("the picture is written");
        };
        for (name, dark, size, keys) in [
            ("light", false, (680, 1120), "1250.5*3+18%"),
            ("dark", true, (680, 1120), "1250.5*3+18%="),
            ("empty", false, (680, 1120), ""),
            ("small", true, (560, 840), "123456789*987654321*55555="),
            ("error", false, (560, 840), "5/0="),
            (
                "wide",
                false,
                (1600, 1100),
                "7+8=C1250.5*3+18%=C10/3=C1200*16%=C2p3+4p*5",
            ),
        ] {
            let (mut s, mut c) = (State::default(), Calc::default());
            s.dark = dark;
            keys.chars().for_each(|k| c.press(k));
            save(name, size, &render(&mut s, &mut c, size, 2.0));
        }
        let mut s = State::default();
        render(&mut s, &mut Calc::default(), (680, 1120), 2.0);
        s.tab = 5;
        s.mouse = Some((300.0, 500.0));
        save(
            "focus",
            (680, 1120),
            &render(&mut s, &mut Calc::default(), (680, 1120), 2.0),
        );
    }
}
