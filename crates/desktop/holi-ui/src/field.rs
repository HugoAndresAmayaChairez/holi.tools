//! A single-line text field: editing rules first, drawing after.

use crate::paint::{Align, Rect, Weight};
use crate::ui::{id, Key, Kind, Motion, Node, Pointer, Ui};
use unicode_segmentation::UnicodeSegmentation;

const UNDO_STEPS: usize = 200;

#[derive(Clone, Copy, PartialEq)]
enum Edit {
    Typing,
    Erasing,
    Other,
}

type Moment = (String, usize, usize);

/// The text and cursor of one field. Keep it in the app's state.
#[derive(Default)]
pub struct TextField {
    text: String,
    /// Byte position of the cursor, always on a character boundary.
    cursor: usize,
    /// The other end of the selection; equal to `cursor` when nothing is selected.
    anchor: usize,
    scroll: f32,
    undo: Vec<Moment>,
    redo: Vec<Moment>,
    last: Option<Edit>,
    /// When the cursor last moved, so that it stays solid while typing.
    moved: f64,
    /// While dragging after a double click, whole words are selected.
    by_word: bool,
}

impl TextField {
    pub fn new(text: &str) -> Self {
        Self {
            text: text.into(),
            cursor: text.len(),
            anchor: text.len(),
            ..Self::default()
        }
    }

    pub fn text(&self) -> &str {
        &self.text
    }

    /// Replaces everything, as one undoable step.
    pub fn set(&mut self, text: &str) {
        if self.text != text {
            self.select_all();
            self.insert(text, Edit::Other);
        }
    }

    pub fn selected(&self) -> &str {
        let (a, b) = self.range();
        &self.text[a..b]
    }

    pub fn select_all(&mut self) {
        (self.anchor, self.cursor) = (0, self.text.len());
        self.last = None;
    }

    fn range(&self) -> (usize, usize) {
        (self.cursor.min(self.anchor), self.cursor.max(self.anchor))
    }

    fn remember(&mut self, edit: Edit) {
        // Consecutive letters undo together; anything else starts a new step.
        if self.last != Some(edit) || edit == Edit::Other {
            self.undo
                .push((self.text.clone(), self.cursor, self.anchor));
            if self.undo.len() > UNDO_STEPS {
                self.undo.remove(0);
            }
        }
        self.redo.clear();
        self.last = Some(edit);
    }

    fn insert(&mut self, new: &str, edit: Edit) {
        // Pasted line breaks and tabs become spaces, since there is only one line.
        let clean: String = new
            .trim_end_matches(['\r', '\n'])
            .replace("\r\n", " ")
            .chars()
            .map(|c| if c.is_control() { ' ' } else { c })
            .collect();
        let (a, b) = self.range();
        if clean.is_empty() && a == b {
            return;
        }
        self.remember(if a == b { edit } else { Edit::Other });
        self.last = Some(edit);
        self.text.replace_range(a..b, &clean);
        self.cursor = a + clean.len();
        self.anchor = self.cursor;
        // A space closes the word, so undo works word by word.
        if clean == " " {
            self.last = None;
        }
    }

    fn target(&self, to: Motion) -> usize {
        let at = self.cursor;
        match to {
            Motion::Left => self.text[..at]
                .grapheme_indices(true)
                .next_back()
                .map_or(0, |(i, _)| i),
            Motion::Right => self.text[at..]
                .graphemes(true)
                .next()
                .map_or(at, |g| at + g.len()),
            Motion::WordLeft => self.text[..at]
                .split_word_bound_indices()
                .rfind(|(_, w)| !w.trim().is_empty())
                .map_or(0, |(i, _)| i),
            Motion::WordRight => self.text[at..]
                .split_word_bound_indices()
                .find(|(_, w)| !w.trim().is_empty())
                .map_or(self.text.len(), |(i, w)| at + i + w.len()),
            Motion::Start => 0,
            Motion::End => self.text.len(),
        }
    }

    fn go(&mut self, to: Motion, select: bool) {
        let (a, b) = self.range();
        // Without Shift, an arrow leaves the selection by the side it points to.
        self.cursor = match to {
            Motion::Left if a != b && !select => a,
            Motion::Right if a != b && !select => b,
            _ => self.target(to),
        };
        if !select {
            self.anchor = self.cursor;
        }
        self.last = None;
    }

    fn erase(&mut self, to: Motion) {
        if self.cursor == self.anchor {
            let end = self.target(to);
            if end == self.cursor {
                return;
            }
            self.remember(Edit::Erasing);
            self.anchor = end;
        } else {
            self.remember(Edit::Other);
        }
        let (a, b) = self.range();
        self.text.replace_range(a..b, "");
        (self.cursor, self.anchor) = (a, a);
    }

    fn travel(&mut self, back: bool) {
        let (from, to) = if back {
            (&mut self.undo, &mut self.redo)
        } else {
            (&mut self.redo, &mut self.undo)
        };
        if let Some((text, cursor, anchor)) = from.pop() {
            to.push((
                std::mem::replace(&mut self.text, text),
                self.cursor,
                self.anchor,
            ));
            (self.cursor, self.anchor, self.last) = (cursor, anchor, None);
        }
    }

    /// Applies one key. Returns text to copy, or gives the key back when it is not for a field.
    fn key(&mut self, key: Key) -> Result<Option<String>, Key> {
        match key {
            Key::Char(c) => self.insert(c.encode_utf8(&mut [0; 4]), Edit::Typing),
            Key::Backspace => self.erase(Motion::Left),
            Key::Delete => self.erase(Motion::Right),
            Key::DeleteWord { back } => self.erase(if back {
                Motion::WordLeft
            } else {
                Motion::WordRight
            }),
            Key::Move { to, select } => self.go(to, select),
            Key::SelectAll => self.select_all(),
            Key::Undo => self.travel(true),
            Key::Redo => self.travel(false),
            Key::Copy | Key::Cut => {
                let text = self.selected().to_string();
                if text.is_empty() {
                    return Ok(None);
                }
                if key == Key::Cut {
                    self.insert("", Edit::Other);
                }
                return Ok(Some(text));
            }
            Key::Enter | Key::Escape => return Err(key),
        }
        Ok(None)
    }

    /// The word, or the run of spaces, around a position.
    fn word_at(&self, at: usize) -> (usize, usize) {
        let mut last = (0, self.text.len());
        for (i, w) in self.text.split_word_bound_indices() {
            last = (i, i + w.len());
            if at < last.1 {
                break;
            }
        }
        last
    }
}

const SIZE: f32 = 17.0;
const SIDE: f32 = 16.0;
const BLINK: f64 = 0.53;

impl Ui<'_> {
    /// Draws and runs a text field. Returns whether its text changed.
    pub fn text_field(
        &mut self,
        name: &str,
        r: Rect,
        field: &mut TextField,
        hint: &str,
        spoken: &str,
    ) -> bool {
        let me = id(name);
        let before = field.text.clone();
        let place = (field.cursor, field.anchor);
        let now = self.state.now;
        let inner = Rect::new(r.x + SIDE, r.y, r.w - 2.0 * SIDE, r.h);
        let hover = self.state.mouse.is_some_and(|m| r.contains(m));
        let had_focus = self.state.focus == Some(me);

        if self.state.remote_click == Some(me) || (hover && self.state.pressed) {
            self.state.focus = Some(me);
        }
        if hover {
            self.state.pointer = Pointer::Text;
        }
        if hover && self.state.pressed {
            self.state.active = Some(me);
            let at = self.position(field, inner);
            field.last = None;
            match self.state.clicks {
                0 | 1 => {
                    field.by_word = false;
                    field.cursor = at;
                    if !self.state.shift {
                        field.anchor = at;
                    }
                }
                2 => {
                    field.by_word = true;
                    (field.anchor, field.cursor) = field.word_at(at);
                }
                _ => field.select_all(),
            }
        } else if self.state.active == Some(me)
            && self.state.clicks < 3
            && self.state.mouse.is_some()
        {
            let at = self.position(field, inner);
            if !field.by_word {
                field.cursor = at;
            } else if at >= field.anchor {
                field.cursor = field.word_at(at).1.max(at);
            } else {
                field.cursor = field.word_at(at).0;
            }
        }

        let focused = self.state.focus == Some(me);
        if focused {
            // Arriving with Tab selects everything, ready to be replaced.
            if !had_focus || self.state.tab != 0 {
                field.moved = now;
                if self.state.tab != 0 {
                    field.select_all();
                }
            }
            for k in std::mem::take(&mut self.state.keys) {
                match field.key(k) {
                    Ok(Some(text)) => self.state.copied = Some(text),
                    Ok(None) => {}
                    Err(other) => self.state.keys.push(other),
                }
            }
            if let Some(text) = self.state.pasted.take() {
                field.insert(&text, Edit::Other);
            }
        }
        if place != (field.cursor, field.anchor) || before != field.text {
            field.moved = now;
        }
        self.state.nodes.push(Node {
            id: me,
            rect: r,
            name: spoken.into(),
            value: field.text.clone(),
            kind: Kind::Field,
        });
        self.draw_field(name, r, inner, field, hint, focused, hover);
        before != field.text
    }

    /// The character boundary closest to the mouse.
    fn position(&self, field: &TextField, inner: Rect) -> usize {
        let x = self.state.mouse.map_or(0.0, |m| m.0) - inner.x + field.scroll;
        let mut left = 0.0;
        for (i, g) in field.text.grapheme_indices(true) {
            let w = self.text_width(g, SIZE, Weight::Medium);
            if x < left + w / 2.0 {
                return i;
            }
            left += w;
        }
        field.text.len()
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_field(
        &mut self,
        name: &str,
        r: Rect,
        inner: Rect,
        field: &mut TextField,
        hint: &str,
        focused: bool,
        hover: bool,
    ) {
        let theme = self.theme;
        let radius = (r.h / 2.0).min(18.0);
        let lit = self.animate(
            &format!("{name}/focus"),
            if focused { 1.0 } else { 0.0 },
            20.0,
        );
        let warm = self.animate(
            &format!("{name}/hover"),
            if hover && !focused { 1.0 } else { 0.0 },
            20.0,
        );
        let accent = theme.wordmark[3];
        self.canvas
            .fill(r, radius, theme.surface.mix(accent, lit), 1.0);
        let fill = theme
            .surface
            .mix(theme.text, warm * 0.04)
            .mix(theme.background, lit);
        self.canvas
            .fill(r.inset(2.0 * lit), radius - 2.0 * lit, fill, 1.0);

        let composing = if focused {
            self.state.composing.clone()
        } else {
            String::new()
        };
        let width = |ui: &Self, t: &str| ui.text_width(t, SIZE, Weight::Medium);
        let caret = width(self, &field.text[..field.cursor]) + width(self, &composing);
        let total = width(self, &field.text) + width(self, &composing);
        // Scrolls only as far as needed to keep the cursor in view.
        field.scroll = field
            .scroll
            .clamp(caret - inner.w + 2.0, caret.max(caret - inner.w + 2.0));
        field.scroll = field.scroll.min(total - inner.w + 2.0).max(0.0);
        let x = inner.x - field.scroll;
        let base = r.y + r.h / 2.0 + SIZE * 0.35;

        self.canvas.clip(Some(inner.inset(-2.0)));
        let (a, b) = field.range();
        if focused && a != b {
            let (xa, xb) = (width(self, &field.text[..a]), width(self, &field.text[..b]));
            let mark = Rect::new(x + xa, r.y + r.h / 2.0 - 13.0, xb - xa, 26.0);
            self.canvas
                .fill(mark, 4.0, theme.background.mix(accent, 0.35), 1.0);
        }
        let mut line =
            |t: &str, x: f32, c| self.text(t, (x, base), SIZE, Weight::Medium, Align::Left, c, 1.0);
        if field.text.is_empty() && composing.is_empty() {
            line(hint, x, theme.muted);
        } else {
            let start = line(&field.text[..field.cursor], x, theme.text);
            let middle = line(&composing, x + start, theme.text);
            line(&field.text[field.cursor..], x + start + middle, theme.text);
            self.canvas.fill(
                Rect::new(x + start, base + 4.0, middle, 1.5),
                0.0,
                theme.text,
                1.0,
            );
        }
        if focused {
            let mark = Rect::new(x + caret - 0.75, r.y + r.h / 2.0 - 11.0, 1.5, 22.0);
            self.state.text_input = Some(mark);
            let idle = self.state.now - field.moved;
            // After a while the cursor stops blinking, and the app goes fully to sleep.
            let resting = idle > 10.0 * BLINK;
            if !self.state.window_blurred && (resting || ((idle / BLINK) as u64).is_multiple_of(2))
            {
                self.canvas.fill(mark, 0.75, theme.text, 1.0);
            }
            if !resting && !self.state.window_blurred {
                self.state.wake = Some(BLINK - idle % BLINK);
            }
        }
        self.canvas.clip(None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Canvas, State};

    fn typed(f: &mut TextField, s: &str) {
        s.chars().for_each(|c| drop(f.key(Key::Char(c))));
    }
    fn go(f: &mut TextField, to: Motion, select: bool) {
        f.key(Key::Move { to, select }).unwrap();
    }

    #[test]
    fn types_selects_and_replaces() {
        let mut f = TextField::default();
        typed(&mut f, "hola mundo");
        go(&mut f, Motion::WordLeft, true);
        assert_eq!(f.selected(), "mundo");
        typed(&mut f, "año");
        assert_eq!(f.text(), "hola año");
    }

    #[test]
    fn one_backspace_erases_one_visible_character() {
        // An accent written as a separate code point, a family and a flag.
        for s in ["e\u{301}", "👨‍👩‍👧", "🇲🇽", "ñ"] {
            let mut f = TextField::new(&format!("a{s}"));
            f.key(Key::Backspace).unwrap();
            assert_eq!(f.text(), "a", "{s}");
        }
    }

    #[test]
    fn undo_goes_word_by_word_and_redo_returns() {
        let mut f = TextField::default();
        typed(&mut f, "uno dos");
        f.key(Key::Undo).unwrap();
        assert_eq!(f.text(), "uno ");
        f.key(Key::Undo).unwrap();
        assert_eq!(f.text(), "");
        f.key(Key::Redo).unwrap();
        f.key(Key::Redo).unwrap();
        assert_eq!(f.text(), "uno dos");
    }

    #[test]
    fn cut_paste_and_line_breaks() {
        let mut f = TextField::new("uno");
        f.key(Key::SelectAll).unwrap();
        assert_eq!(f.key(Key::Cut).unwrap().as_deref(), Some("uno"));
        assert_eq!(f.text(), "");
        f.insert("a\r\nb\tc\n", Edit::Other);
        assert_eq!(f.text(), "a b c");
        f.key(Key::Undo).unwrap();
        f.key(Key::Undo).unwrap();
        assert_eq!(f.text(), "uno");
    }

    #[test]
    fn deletes_words_and_leaves_selection_by_its_side() {
        let mut f = TextField::new("https://holi.tools hola");
        f.key(Key::DeleteWord { back: true }).unwrap();
        assert_eq!(f.text(), "https://holi.tools ");
        f.key(Key::SelectAll).unwrap();
        go(&mut f, Motion::Left, false);
        assert_eq!((f.cursor, f.anchor), (0, 0));
    }

    #[test]
    fn random_editing_never_breaks_the_text() {
        let mut f = TextField::default();
        let mut seed = 3u32;
        let motions = [
            Motion::Left,
            Motion::Right,
            Motion::WordLeft,
            Motion::WordRight,
            Motion::Start,
            Motion::End,
        ];
        for _ in 0..100_000 {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            let n = (seed >> 16) as usize;
            let k = match n % 12 {
                0..=4 => {
                    Key::Char(['a', ' ', 'ñ', '\u{301}', '👩', '\u{200d}', '漢', '.'][n / 12 % 8])
                }
                5 => Key::Backspace,
                6 => Key::Delete,
                7 => Key::DeleteWord {
                    back: n / 12 % 2 == 0,
                },
                8 => Key::Undo,
                9 => [Key::Redo, Key::Cut, Key::SelectAll][n / 12 % 3],
                _ => Key::Move {
                    to: motions[n / 12 % 6],
                    select: n / 72 % 2 == 0,
                },
            };
            f.key(k).unwrap();
            assert!(f.text.is_char_boundary(f.cursor) && f.text.is_char_boundary(f.anchor));
            if f.text.len() > 300 {
                f.set("");
            }
        }
    }

    #[test]
    fn long_text_stays_inside_the_field() {
        let mut s = State::default();
        let mut f = TextField::new(&"palabra ".repeat(20));
        let (w, h) = (400, 44);
        let mut px = vec![0; w * h];
        s.frame(Canvas::new(&mut px, w, h, 1.0), 0.016, &mut |ui| {
            ui.focus("f");
            let r = Rect::new(100.0, 0.0, 200.0, 44.0);
            ui.text_field("f", r, &mut f, "", "Texto");
        });
        for row in px.chunks(w) {
            let outside = row[..99].iter().chain(&row[301..]);
            assert!(outside.into_iter().all(|p| *p == row[0]));
        }
    }

    #[test]
    fn mouse_places_drags_and_double_clicks() {
        let (mut s, mut f) = (State::default(), TextField::new("hola mundo"));
        let mut px = vec![0; 300 * 60];
        let mut run = |s: &mut State, f: &mut TextField| {
            let canvas = Canvas::new(&mut px, 300, 60, 1.0);
            s.frame(canvas, 0.016, &mut |ui| {
                ui.text_field("f", Rect::new(0.0, 0.0, 300.0, 44.0), f, "", "Texto");
            });
        };
        (s.mouse, s.pressed, s.clicks) = (Some((SIDE, 20.0)), true, 1);
        run(&mut s, &mut f);
        s.mouse = Some((290.0, 20.0));
        run(&mut s, &mut f);
        assert_eq!(f.selected(), "hola mundo");
        s.released = true;
        run(&mut s, &mut f);
        s.mouse = Some((SIDE, 20.0));
        run(&mut s, &mut f);
        assert_eq!(
            f.selected(),
            "hola mundo",
            "moving without holding changes nothing"
        );
        (s.mouse, s.pressed, s.clicks) = (Some((SIDE + 5.0, 20.0)), true, 2);
        run(&mut s, &mut f);
        assert_eq!(f.selected(), "hola");
    }
}
