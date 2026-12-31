//! Thin browser adapter for `holi-pdf`.
use holi_pdf::{build, image_data, images, jpeg_facts, photo_page, replace_image, save, scrub, Document, ImageData, Line, Mark, PagePlan, Paper, Photo, Picture, Source, Trouble};
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

/// Errors reach JavaScript as one of these words.
fn word(trouble: Trouble) -> JsValue {
    match trouble {
        Trouble::Locked => "locked",
        Trouble::WrongPassword => "password",
        Trouble::Broken => "broken",
    }
    .into()
}

/// Files that are open, pictures to place and the document being made.
#[wasm_bindgen]
#[derive(Default)]
pub struct Desk {
    sources: HashMap<u32, Source>,
    pictures: Vec<Picture>,
    /// Lines to write, with the page of the document being made they go on.
    lines: Vec<(usize, Line)>,
    out: Option<Document>,
}

#[wasm_bindgen]
impl Desk {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self::default()
    }
    /// Returns pages, whether it was locked and whether it carries a certified signature.
    pub fn open(&mut self, id: u32, bytes: &[u8], password: Option<String>) -> Result<Vec<u32>, JsValue> {
        let source = Source::open(bytes, password.as_deref()).map_err(word)?;
        let facts = vec![source.page_count() as u32, source.was_locked.into(), source.signed.into()];
        self.sources.insert(id, source);
        Ok(facts)
    }
    pub fn close(&mut self, id: u32) {
        self.sources.remove(&id);
    }
    pub fn clear_pictures(&mut self) {
        self.pictures.clear();
    }
    pub fn add_picture(&mut self, width: u32, height: u32, rgba: Vec<u8>) {
        self.pictures.push(Picture { width, height, rgba });
    }
    /// A line for the next `build`. The numbers are turn, x, y, size, width,
    /// angle, anchor, red, green, blue, alpha, bold and hidden.
    pub fn add_line(&mut self, page: usize, text: String, look: &[f32]) {
        if let [turn, x, y, size, width, angle, anchor, red, green, blue, alpha, bold, hidden] = *look {
            let line = Line { text, turn: turn as i64, x, y, size, width, angle, anchor, color: [red, green, blue], alpha, bold: bold > 0., hidden: hidden > 0. };
            self.lines.push((page, line));
        }
    }
    /// Take out everything the document says besides its pages.
    pub fn scrub(&mut self) {
        if let Some(doc) = &mut self.out {
            scrub(doc);
        }
    }
    /// Numbers in a row, page after page: source, page, turn, how many marks
    /// and, for each mark, picture, turn, x, y, width and height.
    pub fn build(&mut self, plan: &[f32]) -> Result<(), JsValue> {
        self.out = None;
        let mut order: Vec<u32> = Vec::new();
        let mut pages = Vec::new();
        let mut rest = plan;
        while let [source, page, turn, marks, tail @ ..] = rest {
            let id = *source as u32;
            let source = order.iter().position(|known| *known == id).unwrap_or_else(|| {
                order.push(id);
                order.len() - 1
            });
            let count = (*marks as usize) * 6;
            let own = tail.get(..count).ok_or_else(|| word(Trouble::Broken))?;
            let marks = own
                .chunks_exact(6)
                .map(|mark| Mark { picture: mark[0] as usize, turn: mark[1] as i64, x: mark[2], y: mark[3], width: mark[4], height: mark[5] })
                .collect();
            pages.push(PagePlan { source, page: *page as usize, turn: *turn as i64, marks, lines: Vec::new() });
            rest = &tail[count..];
        }
        for (page, line) in self.lines.drain(..) {
            if let Some(page) = pages.get_mut(page) {
                page.lines.push(line);
            }
        }
        let sources: Option<Vec<&Source>> = order.iter().map(|id| self.sources.get(id)).collect();
        self.out = Some(build(&sources.ok_or_else(|| word(Trouble::Broken))?, &pages, &self.pictures).map_err(word)?);
        Ok(())
    }
    pub fn images(&self) -> Vec<Image> {
        let Some(doc) = &self.out else { return Vec::new() };
        images(doc)
            .into_iter()
            .map(|image| Image {
                object: image.id.0,
                generation: image.id.1,
                hash: format!("{:016x}", image.hash),
                width: image.width,
                height: image.height,
                channels: image.channels,
                weight: image.weight as u32,
                shown_width: image.shown.0,
                shown_height: image.shown.1,
            })
            .collect()
    }
    /// The bytes of an image: a whole JPEG, or its bare channels.
    pub fn image_data(&self, object: u32, generation: u16) -> Option<Pixels> {
        Some(match image_data(self.out.as_ref()?, (object, generation))? {
            ImageData::Jpeg(bytes) => Pixels { jpeg: true, bytes },
            ImageData::Raw(bytes) => Pixels { jpeg: false, bytes },
        })
    }
    pub fn replace_image(&mut self, object: u32, generation: u16, jpeg: Vec<u8>) -> bool {
        self.out.as_mut().is_some_and(|doc| replace_image(doc, (object, generation), jpeg))
    }
    /// Write the document made by `build` and let it go.
    pub fn save(&mut self, password: Option<String>) -> Result<Vec<u8>, JsValue> {
        let mut doc = self.out.take().ok_or_else(|| word(Trouble::Broken))?;
        save(&mut doc, password.as_deref()).map_err(|_| word(Trouble::Broken))
    }
}

#[wasm_bindgen]
pub struct Image {
    pub object: u32,
    pub generation: u16,
    #[wasm_bindgen(getter_with_clone)]
    pub hash: String,
    pub width: u32,
    pub height: u32,
    pub channels: u8,
    pub weight: u32,
    pub shown_width: f32,
    pub shown_height: f32,
}
#[wasm_bindgen]
pub struct Pixels {
    pub jpeg: bool,
    bytes: Vec<u8>,
}
#[wasm_bindgen]
impl Pixels {
    pub fn take(self) -> Vec<u8> {
        self.bytes
    }
}

/// Channels of a JPEG that can go into a page untouched; 0 when it cannot.
#[wasm_bindgen]
pub fn jpeg_channels(bytes: &[u8]) -> u8 {
    jpeg_facts(bytes).map_or(0, |facts| facts.channels)
}
fn paper(width: f32, height: f32, margin: f32) -> Paper {
    Paper { size: (width > 0.).then_some((width, height)), margin }
}
fn finished(doc: Option<Document>) -> Option<Vec<u8>> {
    save(&mut doc?, None).ok()
}
/// A page with a JPEG as it is. A width of 0 makes the page the size of the photo.
#[wasm_bindgen]
pub fn jpeg_page(jpeg: &[u8], width: f32, height: f32, margin: f32) -> Option<Vec<u8>> {
    finished(photo_page(Photo::Jpeg(jpeg), paper(width, height, margin)))
}
/// A page with RGBA pixels that have no transparency, kept without loss.
#[wasm_bindgen]
pub fn pixel_page(rgba: &[u8], across: u32, down: u32, width: f32, height: f32, margin: f32) -> Option<Vec<u8>> {
    let bytes = rgba.chunks_exact(4).flat_map(|pixel| [pixel[0], pixel[1], pixel[2]]).collect();
    finished(photo_page(Photo::Rgb { width: across, height: down, bytes }, paper(width, height, margin)))
}
