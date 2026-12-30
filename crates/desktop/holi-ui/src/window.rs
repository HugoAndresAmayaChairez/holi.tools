//! Connects a screen to a native window.

use crate::paint::Canvas;
#[cfg(any(feature = "files", feature = "image-clipboard"))]
use crate::ui::Outcome;
use crate::ui::{Key, Motion, Pointer, State, Ui};
use std::{
    num::NonZeroU32,
    rc::Rc,
    time::{Duration, Instant},
};
use winit::{
    application::ApplicationHandler,
    dpi::{LogicalPosition, LogicalSize},
    event::{ElementState, Ime, MouseButton, TouchPhase, WindowEvent},
    event_loop::{ActiveEventLoop, ControlFlow, EventLoop, EventLoopProxy},
    keyboard::{Key as WKey, ModifiersState, NamedKey},
    window::{CursorIcon, Icon, Theme as WTheme, Window, WindowId},
};

pub struct App {
    pub title: &'static str,
    pub size: (f32, f32),
    pub min_size: (f32, f32),
    /// Draws the square window icon.
    pub icon: fn(&mut Ui),
}

#[cfg(feature = "a11y")]
type Event = accesskit_winit::Event;
#[cfg(not(feature = "a11y"))]
type Event = ();

struct Live {
    window: Rc<Window>,
    surface: softbuffer::Surface<Rc<Window>, Rc<Window>>,
    #[cfg(feature = "a11y")]
    access: accesskit_winit::Adapter,
}

struct Runner<F> {
    app: App,
    screen: F,
    state: State,
    live: Option<Live>,
    clipboard: Option<arboard::Clipboard>,
    mods: ModifiersState,
    last: Instant,
    start: Instant,
    click: (Instant, (f32, f32)),
    typing: bool,
    next: Option<Instant>,
    #[cfg_attr(not(feature = "a11y"), allow(dead_code))]
    proxy: EventLoopProxy<Event>,
}

/// Opens the window and runs until it is closed.
pub fn run(app: App, screen: impl FnMut(&mut Ui)) -> Result<(), String> {
    let events = EventLoop::<Event>::with_user_event()
        .build()
        .map_err(|e| e.to_string())?;
    let proxy = events.create_proxy();
    let mut runner = Runner {
        app,
        screen,
        state: State::default(),
        live: None,
        clipboard: None,
        mods: ModifiersState::empty(),
        last: Instant::now(),
        start: Instant::now(),
        click: (Instant::now(), (-100.0, 0.0)),
        typing: false,
        next: None,
        proxy,
    };
    events.run_app(&mut runner).map_err(|e| e.to_string())
}

fn icon(draw: fn(&mut Ui)) -> Option<Icon> {
    const N: usize = 64;
    let mut px = vec![0; N * N];
    State::default().frame(Canvas::new(&mut px, N, N, 1.0), 0.0, &mut |ui| draw(ui));
    // The canvas has no alpha, so the corners are cut here to match the rounded icon.
    let r = 16.0;
    let rgba = px.iter().enumerate().flat_map(|(i, p)| {
        let q = |v: usize| ((v as f32 + 0.5 - N as f32 / 2.0).abs() - N as f32 / 2.0 + r).max(0.0);
        let d = (q(i % N).powi(2) + q(i / N).powi(2)).sqrt() - r;
        [
            (p >> 16) as u8,
            (p >> 8) as u8,
            *p as u8,
            ((0.5 - d).clamp(0.0, 1.0) * 255.0) as u8,
        ]
    });
    Icon::from_rgba(rgba.collect(), N as u32, N as u32).ok()
}

impl<F: FnMut(&mut Ui)> Runner<F> {
    fn paint(&mut self) {
        let Some(live) = &mut self.live else { return };
        let size = live.window.inner_size();
        let (Some(w), Some(h)) = (NonZeroU32::new(size.width), NonZeroU32::new(size.height)) else {
            return;
        };
        if live.surface.resize(w, h).is_err() {
            return;
        }
        let Ok(mut px) = live.surface.buffer_mut() else {
            return;
        };
        let now = Instant::now();
        // After a rest, time starts again: otherwise the first step would jump ahead.
        let dt = if self.state.animating {
            now.duration_since(self.last).as_secs_f32()
        } else {
            0.008
        };
        self.last = now;
        let was_dark = self.state.dark;
        let scale = live.window.scale_factor() as f32;
        let canvas = Canvas::new(&mut px, w.get() as usize, h.get() as usize, scale);
        self.state.now = now.duration_since(self.start).as_secs_f64();
        self.state.frame(canvas, dt, &mut self.screen);
        live.window.pre_present_notify();
        let _ = px.present();
        live.window.set_cursor(match self.state.pointer {
            Pointer::Arrow => CursorIcon::Default,
            Pointer::Hand => CursorIcon::Pointer,
            Pointer::Text => CursorIcon::Text,
        });
        if self.typing != self.state.text_input.is_some() {
            self.typing = !self.typing;
            live.window.set_ime_allowed(self.typing);
        }
        if let Some(r) = self.state.text_input {
            // Keeps the suggestions of an input method next to the cursor.
            let at = LogicalPosition::new(r.x, r.y);
            live.window
                .set_ime_cursor_area(at, LogicalSize::new(r.w, r.h));
        }
        if was_dark != self.state.dark {
            live.window.set_theme(Some(if self.state.dark {
                WTheme::Dark
            } else {
                WTheme::Light
            }));
        }
        #[cfg(feature = "a11y")]
        {
            let (state, title) = (&self.state, self.app.title);
            live.access
                .update_if_active(|| crate::access::tree(state, title, scale));
        }
        if let Some(text) = self.state.copied.take() {
            if let Some(c) = clipboard(&mut self.clipboard) {
                let _ = c.set_text(text);
            }
        }
        #[cfg(feature = "image-clipboard")]
        if let Some(p) = self.state.copied_picture.take() {
            let picture = arboard::ImageData {
                width: p.width,
                height: p.height,
                bytes: p.rgba.into(),
            };
            let done = clipboard(&mut self.clipboard).map(|c| c.set_image(picture));
            self.state.outcome = Some(match done {
                Some(Ok(())) => Outcome::Copied,
                Some(Err(e)) => Outcome::Failed(e.to_string()),
                None => Outcome::Failed(String::new()),
            });
            self.state.animating = true;
        }
        #[cfg(feature = "files")]
        if let Some((name, content)) = self.state.save.take() {
            let kind = name.rsplit('.').next().unwrap_or("").to_string();
            let dialog = rfd::FileDialog::new()
                .set_parent(&*live.window)
                .set_file_name(name);
            if let Some(path) = dialog.add_filter(kind.to_uppercase(), &[kind]).save_file() {
                self.state.outcome = Some(match std::fs::write(&path, content) {
                    Ok(()) => Outcome::Saved(path.display().to_string()),
                    Err(e) => Outcome::Failed(e.to_string()),
                });
            }
            // The dialog swallowed the release of the button that opened it.
            self.state.mouse = None;
            self.state.animating = true;
        }
        let hz = live
            .window
            .current_monitor()
            .and_then(|m| m.refresh_rate_millihertz())
            .unwrap_or(60_000);
        let frame = 1000.0 / hz.max(30_000) as f64;
        let wait = if self.state.animating {
            Some(frame)
        } else {
            self.state.wake
        };
        self.next = wait.map(|s| now + Duration::from_secs_f64(s.max(frame)));
    }

    fn redraw(&self) {
        if let Some(l) = &self.live {
            l.window.request_redraw();
        }
    }

    fn key(&mut self, key: &WKey, text: Option<&str>) {
        let command = self.mods.control_key() || self.mods.super_key();
        let shift = self.mods.shift_key();
        let s = &mut self.state;
        let go = |to| Key::Move { to, select: shift };
        let WKey::Named(named) = key else {
            // AltGr reports Control and Alt together, and it writes characters such as @.
            if let (WKey::Character(c), true) = (key, command && !self.mods.alt_key()) {
                match c.to_lowercase().as_str() {
                    "a" => s.keys.push(Key::SelectAll),
                    "c" => s.keys.push(Key::Copy),
                    "x" => s.keys.push(Key::Cut),
                    "z" if shift => s.keys.push(Key::Redo),
                    "z" => s.keys.push(Key::Undo),
                    "y" => s.keys.push(Key::Redo),
                    "v" => {
                        s.pasted = clipboard(&mut self.clipboard).and_then(|c| c.get_text().ok())
                    }
                    _ => {}
                }
                return;
            }
            return type_text(s, text);
        };
        s.keys.push(match named {
            NamedKey::Tab => {
                s.tab = if shift { -1 } else { 1 };
                return;
            }
            NamedKey::Insert if shift => {
                s.pasted = clipboard(&mut self.clipboard).and_then(|c| c.get_text().ok());
                return;
            }
            NamedKey::Enter => Key::Enter,
            NamedKey::Backspace if command => Key::DeleteWord { back: true },
            NamedKey::Backspace => Key::Backspace,
            NamedKey::Delete if command => Key::DeleteWord { back: false },
            NamedKey::Delete if shift => Key::Cut,
            NamedKey::Delete => Key::Delete,
            NamedKey::Escape => Key::Escape,
            NamedKey::ArrowLeft => go(if command {
                Motion::WordLeft
            } else {
                Motion::Left
            }),
            NamedKey::ArrowRight => go(if command {
                Motion::WordRight
            } else {
                Motion::Right
            }),
            NamedKey::Home | NamedKey::ArrowUp => go(Motion::Start),
            NamedKey::End | NamedKey::ArrowDown => go(Motion::End),
            _ => return type_text(s, text),
        });
    }

    /// Counts quick clicks in the same place.
    fn press(&mut self) {
        let (now, at) = (Instant::now(), self.state.mouse.unwrap_or_default());
        let near = (at.0 - self.click.1 .0).abs() < 5.0 && (at.1 - self.click.1 .1).abs() < 5.0;
        let quick = near && now.duration_since(self.click.0) < Duration::from_millis(450);
        self.state.clicks = if quick { self.state.clicks % 3 + 1 } else { 1 };
        self.click = (now, at);
        self.state.pressed = true;
    }
}

fn clipboard(slot: &mut Option<arboard::Clipboard>) -> Option<&mut arboard::Clipboard> {
    if slot.is_none() {
        *slot = arboard::Clipboard::new().ok();
    }
    slot.as_mut()
}

fn type_text(s: &mut State, text: Option<&str>) {
    let shown = text.unwrap_or("").chars().filter(|c| !c.is_control());
    s.keys.extend(shown.map(Key::Char));
}

impl<F: FnMut(&mut Ui)> ApplicationHandler<Event> for Runner<F> {
    fn resumed(&mut self, el: &ActiveEventLoop) {
        if self.live.is_some() {
            return;
        }
        let size = |(w, h): (f32, f32)| LogicalSize::new(w, h);
        // Shown only after the first frame, which avoids a white flash in the dark theme.
        let attrs = Window::default_attributes()
            .with_title(self.app.title)
            .with_inner_size(size(self.app.size))
            .with_min_inner_size(size(self.app.min_size))
            .with_window_icon(icon(self.app.icon))
            .with_visible(false);
        let opened = el
            .create_window(attrs)
            .map_err(|e| e.to_string())
            .and_then(|w| {
                let window = Rc::new(w);
                let context =
                    softbuffer::Context::new(window.clone()).map_err(|e| e.to_string())?;
                let surface = softbuffer::Surface::new(&context, window.clone())
                    .map_err(|e| e.to_string())?;
                Ok((window, surface))
            });
        let (window, surface) = match opened {
            Ok(v) => v,
            Err(e) => {
                eprintln!("{}: {e}", self.app.title);
                return el.exit();
            }
        };
        self.state.dark = window.theme() == Some(WTheme::Dark);
        #[cfg(feature = "a11y")]
        let access =
            accesskit_winit::Adapter::with_event_loop_proxy(el, &window, self.proxy.clone());
        self.live = Some(Live {
            window: window.clone(),
            surface,
            #[cfg(feature = "a11y")]
            access,
        });
        self.paint();
        window.set_visible(true);
        window.request_redraw();
    }

    fn window_event(&mut self, el: &ActiveEventLoop, _: WindowId, event: WindowEvent) {
        let Some(live) = &mut self.live else { return };
        #[cfg(feature = "a11y")]
        live.access.process_event(&live.window, &event);
        let scale = live.window.scale_factor();
        match event {
            WindowEvent::CloseRequested => el.exit(),
            WindowEvent::RedrawRequested => self.paint(),
            WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => self.redraw(),
            WindowEvent::ThemeChanged(t) => {
                self.state.dark = t == WTheme::Dark;
                self.redraw();
            }
            WindowEvent::ModifiersChanged(m) => {
                self.mods = m.state();
                self.state.shift = self.mods.shift_key();
            }
            WindowEvent::Focused(on) => {
                self.state.window_blurred = !on;
                self.redraw();
            }
            WindowEvent::Ime(Ime::Preedit(text, _)) => {
                self.state.composing = text;
                self.redraw();
            }
            WindowEvent::Ime(Ime::Commit(text)) => {
                self.state.composing.clear();
                type_text(&mut self.state, Some(&text));
                self.paint();
            }
            // A finger acts as a mouse that disappears when it is lifted.
            WindowEvent::Touch(t) => {
                let p = t.location;
                self.state.mouse = Some(((p.x / scale) as f32, (p.y / scale) as f32));
                match t.phase {
                    TouchPhase::Started => self.press(),
                    TouchPhase::Moved => {}
                    TouchPhase::Ended => self.state.released = true,
                    TouchPhase::Cancelled => (self.state.mouse, self.state.released) = (None, true),
                }
                self.paint();
                if matches!(t.phase, TouchPhase::Ended | TouchPhase::Cancelled) {
                    self.state.mouse = None;
                    self.redraw();
                }
            }
            WindowEvent::CursorMoved { position: p, .. } => {
                self.state.mouse = Some(((p.x / scale) as f32, (p.y / scale) as f32));
                self.redraw();
            }
            WindowEvent::CursorLeft { .. } => {
                self.state.mouse = None;
                self.redraw();
            }
            // Painted at once: a quick press and release must not collapse into one frame.
            WindowEvent::MouseInput {
                state,
                button: MouseButton::Left,
                ..
            } => {
                match state {
                    ElementState::Pressed => self.press(),
                    ElementState::Released => self.state.released = true,
                }
                self.paint();
            }
            // Synthetic presses repeat a key that was already down when the window got focus.
            WindowEvent::KeyboardInput {
                event,
                is_synthetic: false,
                ..
            } if event.state == ElementState::Pressed => {
                self.key(&event.logical_key, event.text.as_deref());
                self.paint();
            }
            _ => {}
        }
    }

    #[cfg(feature = "a11y")]
    fn user_event(&mut self, _: &ActiveEventLoop, event: Event) {
        if let accesskit_winit::WindowEvent::ActionRequested(r) = event.window_event {
            match r.action {
                accesskit::Action::Click => self.state.remote_click = Some(r.target_node.0),
                accesskit::Action::Focus => {
                    self.state.focus = Some(r.target_node.0);
                    self.state.focus_visible = true;
                }
                _ => {}
            }
        }
        self.redraw();
    }

    fn about_to_wait(&mut self, el: &ActiveEventLoop) {
        match self.next {
            Some(t) if t <= Instant::now() => {
                self.next = None;
                self.redraw();
            }
            Some(t) => el.set_control_flow(ControlFlow::WaitUntil(t)),
            // Idle windows sleep: no timer, no processor use.
            None => el.set_control_flow(ControlFlow::Wait),
        }
    }
}
