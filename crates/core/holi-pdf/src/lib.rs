//! Everything Holi PDF does to a document, without a screen or a browser.
//!
//! `Source` is a file somebody opened. `build` arranges pages of one or more
//! sources into a new document, `images` lists what can be made lighter, and
//! `save` writes the result, with a password if one is given.

mod build;
mod images;
mod ink;
mod outline;
mod photo;
mod save;
mod slim;
mod walk;

pub use build::{build, Mark, PagePlan, Picture};
pub use images::{image_data, images, replace_image, ImageData, ImageInfo};
pub use ink::{scrub, Line};
pub use lopdf::Document;
pub use photo::{jpeg_facts, photo_page, JpegFacts, Paper, Photo};
pub use save::save;

use lopdf::{Dictionary, LoadOptions, Object, ObjectId};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trouble {
    /// The file needs a password to open.
    Locked,
    /// The password given does not open it.
    WrongPassword,
    /// Not a PDF, or damaged beyond what can be rebuilt.
    Broken,
}

pub struct Source {
    pub(crate) doc: Document,
    pub(crate) pages: Vec<ObjectId>,
    /// The file carried a password or limits on what can be done with it.
    pub was_locked: bool,
    /// It carries a certified signature, which any change makes invalid.
    pub signed: bool,
}

impl Source {
    pub fn open(bytes: &[u8], password: Option<&str>) -> Result<Self, Trouble> {
        let options = LoadOptions { password: password.map(str::to_owned), ..Default::default() };
        let mut doc = Document::load_mem_with_options(bytes, options).map_err(|error| match error {
            lopdf::Error::InvalidPassword => Trouble::WrongPassword,
            _ => Trouble::Broken,
        })?;
        if doc.is_encrypted() {
            return Err(Trouble::Locked);
        }
        let mut pages = sound_pages(&doc);
        if pages.1 > 0 {
            // The index leads to the wrong objects: look for them one by one instead.
            let again = LoadOptions { password: password.map(str::to_owned), force_reconstruct: true, ..Default::default() };
            if let Ok(rebuilt) = Document::load_mem_with_options(bytes, again) {
                let found = sound_pages(&rebuilt);
                if !rebuilt.is_encrypted() && found.0.len() - found.1 > pages.0.len() - pages.1 {
                    (doc, pages) = (rebuilt, found);
                }
            }
        }
        let pages = pages.0;
        if pages.is_empty() {
            return Err(Trouble::Broken);
        }
        let was_locked = doc.was_encrypted();
        let signed = doc.objects.values().any(|object| {
            object.as_dict().is_ok_and(|dict| {
                dict.has(b"ByteRange") && dict.has(b"Contents")
            })
        });
        Ok(Self { doc, pages, was_locked, signed })
    }

    pub fn page_count(&self) -> usize {
        self.pages.len()
    }
}

/// Every page and how many of them have no size, which a readable page always has.
fn sound_pages(doc: &Document) -> (Vec<ObjectId>, usize) {
    let pages: Vec<ObjectId> = doc.page_iter().collect();
    let bad = pages.iter().filter(|page| numbers::<4>(doc, &build::whole_page(doc, **page), b"MediaBox").is_none()).count();
    (pages, bad)
}

/// Follow references until a value; `Null` when there is none.
pub(crate) fn deref<'a>(doc: &'a Document, object: &'a Object) -> &'a Object {
    doc.dereference(object).map_or(&Object::Null, |(_, found)| found)
}
pub(crate) fn dict_of<'a>(doc: &'a Document, object: &'a Object) -> Option<&'a Dictionary> {
    match deref(doc, object) {
        Object::Dictionary(dict) => Some(dict),
        Object::Stream(stream) => Some(&stream.dict),
        _ => None,
    }
}
pub(crate) fn sub<'a>(doc: &'a Document, dict: &'a Dictionary, key: &[u8]) -> Option<&'a Dictionary> {
    dict_of(doc, dict.get(key).ok()?)
}
pub(crate) fn list<'a>(doc: &'a Document, dict: &'a Dictionary, key: &[u8]) -> &'a [Object] {
    dict.get(key).ok().and_then(|value| deref(doc, value).as_array().ok()).map_or(&[], Vec::as_slice)
}
pub(crate) fn numbers<const N: usize>(doc: &Document, dict: &Dictionary, key: &[u8]) -> Option<[f32; N]> {
    let found: Vec<f32> = list(doc, dict, key).iter().filter_map(|item| deref(doc, item).as_float().ok()).collect();
    found.try_into().ok()
}
pub(crate) fn name_is(dict: &Dictionary, key: &[u8], value: &[u8]) -> bool {
    dict.get(key).and_then(Object::as_name).is_ok_and(|name| name == value)
}
