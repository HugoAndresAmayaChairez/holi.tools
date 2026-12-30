//! Immediate-mode interface: a screen is a function that runs once per frame.

use crate::paint::{Align, Canvas, Color, Fonts, Rect, Weight};
use std::collections::HashMap;

/// Colors shared by every Holi app. The light and dark sets blend while the theme changes.
#[derive(Clone, Copy)]
pub struct Theme {
    pub background: Color,
    pub surface: Color,
    pub text: Color,
    pub muted: Color,
    pub error: Color,
    pub wordmark: [Color; 4],
}

pub const INK: Color = Color::hex(0x17151f);
pub const YELLOW: Color = Color::hex(0xffc53d);
pub const VIOLET: Color = Color::hex(0xaa9dff);
pub const PINK: Color = Color::hex(0xff8fbd);

const LIGHT: Theme = Theme {
    background: Color::hex(0xffffff),
    surface: Color::hex(0xf1f0f5),
    text: INK,
    muted: Color::hex(0x55516a),
    error: Color::hex(0xb3261e),
    wordmark: [
        Color::hex(0xd9402a),
        Color::hex(0xb06a00),
        Color::hex(0x16803f),
        Color::hex(0x4b3fd0),
    ],
};
const DARK: Theme = Theme {
    background: INK,
    surface: Color::hex(0x2a2735),
    text: Color::hex(0xffffff),
    muted: Color::hex(0xb9b5c9),
    error: Color::hex(0xff9d94),
    wordmark: [Color::hex(0xff8a66), YELLOW, Color::hex(0x62d697), VIOLET],
};

impl Theme {
    fn blend(t: f32) -> Self {
        let m = |a: Color, b: Color| a.mix(b, t);
        let (l, d) = (LIGHT, DARK);
        Self {
            background: m(l.background, d.background),
            surface: m(l.surface, d.surface),
            text: m(l.text, d.text),
            muted: m(l.muted, d.muted),
            error: m(l.error, d.error),
            wordmark: std::array::from_fn(|i| m(l.wordmark[i], d.wordmark[i])),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Key {
    Char(char),
    Enter,
    Backspace,
    Delete,
    Escape,
    Copy,
    Cut,
    SelectAll,
    Undo,
    Redo,
    /// Moves the text cursor; `select` keeps the other end of the selection in place.
    Move {
        to: Motion,
        select: bool,
    },
    /// Deletes a whole word, before or after the cursor.
    DeleteWord {
        back: bool,
    },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Motion {
    Left,
    Right,
    WordLeft,
    WordRight,
    Start,
    End,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Pointer {
    #[default]
    Arrow,
    Hand,
    Text,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Label,
    Button,
    /// A button that is currently chosen, or not, among several.
    Choice(bool),
    Field,
}

/// A picture for the clipboard or a file, as rows of RGBA bytes.
#[derive(Clone, PartialEq)]
pub struct Picture {
    pub width: usize,
    pub height: usize,
    pub rgba: Vec<u8>,
}

/// How a request to the system ended.
#[derive(Clone, Debug, PartialEq)]
pub enum Outcome {
    Saved(String),
    Copied,
    Failed(String),
}

/// What a screen reader announces for one element.
#[derive(Clone, Debug, PartialEq)]
pub struct Node {
    pub id: u64,
    pub rect: Rect,
    pub name: String,
    /// The current text of a field.
    pub value: String,
    pub kind: Kind,
}

/// State that survives between frames.
#[derive(Default)]
pub struct State {
    pub fonts: Fonts,
    pub dark: bool,
    pub theme_started: bool,
    pub mouse: Option<(f32, f32)>,
    pub pressed: bool,
    pub released: bool,
    pub keys: Vec<Key>,
    pub tab: i32,
    /// A click requested by a screen reader.
    pub remote_click: Option<u64>,
    pub focus: Option<u64>,
    pub focus_visible: bool,
    pub nodes: Vec<Node>,
    pub copied: Option<String>,
    pub pasted: Option<String>,
    pub copied_picture: Option<Picture>,
    /// A file waiting for the "save as" dialog: suggested name and content.
    pub save: Option<(String, Vec<u8>)>,
    pub outcome: Option<Outcome>,
    pub animating: bool,
    pub pointer: Pointer,
    /// Seconds since the app started.
    pub now: f64,
    /// Seconds until something changes by itself, such as a blinking cursor.
    pub wake: Option<f64>,
    /// 1 for a click, 2 for a double click and 3 for a triple click.
    pub clicks: u8,
    pub shift: bool,
    pub window_blurred: bool,
    /// Text still being composed, for example a Japanese syllable.
    pub composing: String,
    /// Where the focused field shows its cursor; `None` when no field has focus.
    pub text_input: Option<Rect>,
    pub(crate) active: Option<u64>,
    motion: HashMap<u64, f32>,
}

impl State {
    /// Runs one frame of `screen` into `canvas`; `dt` is the seconds since the last frame.
    pub fn frame(&mut self, canvas: Canvas, dt: f32, screen: &mut dyn FnMut(&mut Ui)) {
        self.animating = false;
        self.pointer = Pointer::Arrow;
        self.wake = None;
        self.text_input = None;
        if self.tab != 0 && !self.nodes.is_empty() {
            let stops: Vec<u64> = self
                .nodes
                .iter()
                .filter(|n| n.kind != Kind::Label)
                .map(|n| n.id)
                .collect();
            let n = stops.len() as i32;
            if n > 0 {
                let now = self
                    .focus
                    .and_then(|f| stops.iter().position(|&s| s == f))
                    .map(|i| i as i32);
                let next = now.map_or(if self.tab > 0 { 0 } else { n - 1 }, |i| {
                    (i + self.tab).rem_euclid(n)
                });
                self.focus = Some(stops[next as usize]);
                self.focus_visible = true;
            }
        }
        self.nodes.clear();
        let dark = if self.dark { 1.0 } else { 0.0 };
        if !self.theme_started {
            self.motion.insert(id("theme"), dark);
            self.theme_started = true;
        }
        let (width, height) = (
            canvas.width as f32 / canvas.scale,
            canvas.height as f32 / canvas.scale,
        );
        let mut ui = Ui {
            width,
            height,
            theme: LIGHT,
            dt: dt.min(0.05),
            canvas,
            state: self,
        };
        let t = ui.animate("theme", dark, 14.0);
        ui.theme = Theme::blend(t);
        let background = ui.theme.background;
        ui.canvas.clear(background);
        screen(&mut ui);
        if self.released {
            self.active = None;
        }
        // Whatever was clicked or typed may have changed something already drawn.
        self.animating |= self.released
            || self.remote_click.is_some()
            || !self.keys.is_empty()
            || self.pasted.is_some()
            || self.outcome.is_some();
        self.pressed = false;
        self.released = false;
        self.remote_click = None;
        self.pasted = None;
        self.outcome = None;
        self.keys.clear();
        self.tab = 0;
    }
}

pub fn id(name: &str) -> u64 {
    // FNV-1a keeps ids stable between frames, which animation and focus rely on.
    name.bytes().fold(0xcbf29ce484222325, |h, b| {
        (h ^ b as u64).wrapping_mul(0x100000001b3)
    })
}

pub struct Ui<'a> {
    pub width: f32,
    pub height: f32,
    pub theme: Theme,
    pub canvas: Canvas<'a>,
    dt: f32,
    pub(crate) state: &'a mut State,
}

impl Ui<'_> {
    /// Eases a named value toward `target`. A higher `speed` arrives sooner.
    pub fn animate(&mut self, name: &str, target: f32, speed: f32) -> f32 {
        let v = self.state.motion.entry(id(name)).or_insert(target);
        *v += (target - *v) * (1.0 - (-speed * self.dt).exp());
        if (*v - target).abs() < 0.004 {
            *v = target;
        } else {
            self.state.animating = true;
        }
        *v
    }

    /// Jumps a named animation to `value`, so that the next `animate` starts there.
    pub fn restart(&mut self, name: &str, value: f32) {
        self.state.motion.insert(id(name), value);
    }

    pub fn text_width(&self, text: &str, size: f32, weight: Weight) -> f32 {
        self.state.fonts.width(text, size, weight)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn text(
        &mut self,
        text: &str,
        at: (f32, f32),
        size: f32,
        weight: Weight,
        align: Align,
        c: Color,
        alpha: f32,
    ) -> f32 {
        self.canvas.text(
            &mut self.state.fonts,
            text,
            at,
            size,
            weight,
            align,
            c,
            alpha,
        )
    }

    /// Exposes text to screen readers; it does not draw anything.
    pub fn announce(&mut self, name: &str, r: Rect, value: &str) {
        self.state.nodes.push(Node {
            id: id(name),
            rect: r,
            name: value.into(),
            value: String::new(),
            kind: Kind::Label,
        });
    }

    /// Handles hover, press, focus and keyboard activation, and draws the background.
    /// `name` identifies the button and `spoken` is what a screen reader says.
    pub fn pressable(
        &mut self,
        name: &str,
        r: Rect,
        radius: f32,
        spoken: &str,
        fill: Color,
    ) -> (bool, Rect) {
        let me = id(name);
        let s = &mut *self.state;
        let hover = s.mouse.is_some_and(|m| r.contains(m));
        if hover && s.pressed {
            s.active = Some(me);
            s.focus = Some(me);
            s.focus_visible = false;
        }
        let focused = s.focus == Some(me) && s.focus_visible;
        let mut clicked = hover && s.released && s.active == Some(me) || s.remote_click == Some(me);
        if focused {
            let before = s.keys.len();
            s.keys.retain(|k| !matches!(k, Key::Enter | Key::Char(' ')));
            if s.keys.len() != before {
                clicked = true;
                s.animating = true;
            }
        }
        let held = hover && s.active == Some(me) && !s.released;
        if hover {
            s.pointer = Pointer::Hand;
        }
        s.nodes.push(Node {
            id: me,
            rect: r,
            name: spoken.into(),
            value: String::new(),
            kind: Kind::Button,
        });
        if clicked {
            self.flash(name);
        }
        let h = self.animate(
            &format!("{name}/hover"),
            if hover { 1.0 } else { 0.0 },
            22.0,
        );
        let p = self.animate(
            &format!("{name}/press"),
            if held { 1.0 } else { 0.0 },
            if held { 40.0 } else { 14.0 },
        );
        let ink = self.theme.text;
        let body = r.inset(p * 2.5);
        if focused {
            self.canvas.fill(r.inset(-4.0), radius + 4.0, ink, 1.0);
            let background = self.theme.background;
            self.canvas
                .fill(r.inset(-2.0), radius + 2.0, background, 1.0);
        }
        self.canvas
            .fill(body, radius, fill.mix(ink, h * 0.07 + p * 0.10), 1.0);
        (clicked, body)
    }

    /// Plays the press animation of a button, for example when its key is typed.
    pub fn flash(&mut self, name: &str) {
        self.restart(&format!("{name}/press"), 1.0);
        self.state.animating = true;
    }

    pub fn button(
        &mut self,
        name: &str,
        r: Rect,
        label: &str,
        spoken: &str,
        fill: Color,
        ink: Color,
    ) -> bool {
        let (clicked, body) = self.pressable(name, r, (r.h / 2.0).min(22.0), spoken, fill);
        let size = (r.h * 0.42).clamp(16.0, 26.0);
        let (cx, cy) = body.center();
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

    pub fn keys(&self) -> Vec<Key> {
        self.state.keys.clone()
    }
    pub fn copy_picture(&mut self, picture: Picture) {
        self.state.copied_picture = Some(picture);
    }
    /// Asks where to save; the answer arrives later through [`Ui::outcome`].
    pub fn save(&mut self, name: &str, content: Vec<u8>) {
        self.state.save = Some((name.into(), content));
    }
    pub fn outcome(&self) -> Option<Outcome> {
        self.state.outcome.clone()
    }
    /// Marks the last button as chosen or not among its group, for screen readers.
    pub fn mark_choice(&mut self, chosen: bool) {
        if let Some(n) = self.state.nodes.last_mut() {
            n.kind = Kind::Choice(chosen);
        }
    }
    /// Gives keyboard focus to an element by its name.
    pub fn focus(&mut self, name: &str) {
        self.state.focus = Some(id(name));
    }
    pub fn copy(&mut self, text: String) {
        self.state.copied = Some(text);
    }
    pub fn pasted(&self) -> Option<String> {
        self.state.pasted.clone()
    }
    pub fn is_dark(&self) -> bool {
        self.state.dark
    }
    pub fn toggle_theme(&mut self) {
        self.state.dark = !self.state.dark;
        self.state.animating = true;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(s: &mut State, f: &mut dyn FnMut(&mut Ui)) {
        let mut px = vec![0; 100 * 100];
        s.frame(Canvas::new(&mut px, 100, 100, 1.0), 0.016, f);
    }

    #[test]
    fn a_click_needs_press_and_release_on_the_same_button() {
        let (mut s, mut n) = (State::default(), 0);
        let mut screen = |ui: &mut Ui| {
            if ui.button("a", Rect::new(0.0, 0.0, 40.0, 40.0), "A", "A", PINK, INK) {
                n += 1;
            }
        };
        s.mouse = Some((10.0, 10.0));
        s.pressed = true;
        run(&mut s, &mut screen);
        s.mouse = Some((80.0, 80.0));
        s.released = true;
        run(&mut s, &mut screen);
        s.mouse = Some((10.0, 10.0));
        s.released = true;
        run(&mut s, &mut screen);
        s.pressed = true;
        run(&mut s, &mut screen);
        s.released = true;
        run(&mut s, &mut screen);
        assert_eq!(n, 1);
    }

    #[test]
    fn tab_moves_focus_and_enter_activates() {
        let (mut s, mut hit) = (State::default(), String::new());
        let mut screen = |ui: &mut Ui| {
            for (i, name) in ["a", "b"].iter().enumerate() {
                if ui.button(
                    name,
                    Rect::new(i as f32 * 50.0, 0.0, 40.0, 40.0),
                    name,
                    name,
                    PINK,
                    INK,
                ) {
                    hit.push_str(name);
                }
            }
        };
        run(&mut s, &mut screen);
        for _ in 0..2 {
            s.tab = 1;
            run(&mut s, &mut screen);
        }
        s.keys = vec![Key::Enter];
        run(&mut s, &mut screen);
        assert_eq!(hit, "b");
    }

    #[test]
    fn animation_comes_to_rest() {
        let mut s = State::default();
        let mut screen = |ui: &mut Ui| {
            ui.button("a", Rect::new(0.0, 0.0, 40.0, 40.0), "A", "A", PINK, INK);
        };
        run(&mut s, &mut screen);
        s.mouse = Some((10.0, 10.0));
        run(&mut s, &mut screen);
        assert!(s.animating);
        for _ in 0..60 {
            run(&mut s, &mut screen);
        }
        assert!(!s.animating);
    }
}
