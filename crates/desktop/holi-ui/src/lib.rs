//! Holi's native interface: drawn by the processor, without a browser or a GPU.
//!
//! A screen is a function that receives a [`Ui`]. It places elements, reads clicks and
//! keys, and runs again only when something happens or an animation is in progress.

#[cfg(feature = "a11y")]
mod access;
mod paint;
mod ui;
mod window;

pub use paint::{Align, Canvas, Color, Fonts, Rect, Weight};
pub use ui::{Key, Node, State, Theme, Ui, INK, PINK, VIOLET, YELLOW};
pub use window::{run, App};
