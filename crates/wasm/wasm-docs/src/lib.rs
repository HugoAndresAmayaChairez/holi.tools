//! Typesets Holi documents with Typst, in memory.
//!
//! The browser gives the design (`.typ` files), the fonts and what the person
//! wrote. That last part is always read as data, never as code. There is no
//! disk, network, clock or package access.
use std::collections::HashMap;

use typst::{
    Library, LibraryExt, World,
    diag::{FileError, FileResult, SourceDiagnostic},
    foundations::{Bytes, Datetime, Duration, Smart},
    syntax::{FileId, RootedPath, Source, VirtualPath, VirtualRoot},
    text::{Font, FontBook},
    utils::LazyHash,
};
use typst_layout::PagedDocument;
use typst_pdf::PdfOptions;
use typst_svg::SvgOptions;
use wasm_bindgen::prelude::*;

const MAIN: &str = "main.typ";

#[wasm_bindgen]
pub struct Press {
    library: LazyHash<Library>,
    book: LazyHash<FontBook>,
    fonts: Vec<Font>,
    files: HashMap<FileId, Bytes>,
    sources: HashMap<FileId, Source>,
    document: Option<PagedDocument>,
}

fn id_of(path: &str) -> Result<FileId, String> {
    let path = VirtualPath::new(path).map_err(|_| format!("bad path {path}"))?;
    Ok(RootedPath::new(VirtualRoot::Project, path).intern())
}

fn told(errors: &[SourceDiagnostic]) -> String {
    errors.iter().map(|error| error.message.as_str()).collect::<Vec<_>>().join("; ")
}

impl Default for Press {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
impl Press {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            library: LazyHash::new(Library::default()),
            book: LazyHash::new(FontBook::new()),
            fonts: Vec::new(),
            files: HashMap::new(),
            sources: HashMap::new(),
            document: None,
        }
    }

    /// Add a TTF or OTF font. False when it cannot be read.
    pub fn font(&mut self, bytes: Vec<u8>) -> bool {
        let before = self.fonts.len();
        self.fonts.extend(Font::iter(Bytes::new(bytes)));
        self.book = LazyHash::new(FontBook::from_fonts(self.fonts.iter()));
        self.fonts.len() > before
    }

    /// Add or replace a design, a picture or the data.
    pub fn file(&mut self, path: &str, bytes: Vec<u8>) -> Result<(), String> {
        let id = id_of(path)?;
        if path.ends_with(".typ") {
            let text = String::from_utf8(bytes).map_err(|_| "not text".to_string())?;
            self.sources.insert(id, Source::new(id, text));
        } else {
            self.files.insert(id, Bytes::new(bytes));
        }
        Ok(())
    }

    pub fn forget(&mut self, path: &str) -> Result<(), String> {
        let id = id_of(path)?;
        self.files.remove(&id);
        self.sources.remove(&id);
        Ok(())
    }

    /// Lay the document out and say how many pages it has.
    pub fn set(&mut self) -> Result<usize, String> {
        self.document = None;
        let made = typst::compile::<PagedDocument>(self).output;
        // Keep only what the last few versions used.
        comemo::evict(8);
        let document = made.map_err(|errors| told(&errors))?;
        let pages = document.pages().len();
        self.document = Some(document);
        Ok(pages)
    }

    /// One page as a drawing.
    pub fn svg(&self, page: usize) -> Result<String, String> {
        let page = self.document.as_ref().and_then(|document| document.pages().get(page)).ok_or("no page")?;
        Ok(typst_svg::svg(page, &SvgOptions::default()))
    }

    /// The whole document as a tagged PDF with real text.
    pub fn pdf(&self) -> Result<Vec<u8>, String> {
        let document = self.document.as_ref().ok_or("no document")?;
        let options = PdfOptions { creator: Smart::Custom(Some("holi.tools".into())), ..Default::default() };
        typst_pdf::pdf(document, &options).map_err(|errors| told(&errors))
    }
}

impl World for Press {
    fn library(&self) -> &LazyHash<Library> {
        &self.library
    }
    fn book(&self) -> &LazyHash<FontBook> {
        &self.book
    }
    fn main(&self) -> FileId {
        id_of(MAIN).expect("a fixed path")
    }
    fn source(&self, id: FileId) -> FileResult<Source> {
        self.sources.get(&id).cloned().ok_or_else(|| missing(id))
    }
    fn file(&self, id: FileId) -> FileResult<Bytes> {
        self.files.get(&id).cloned().ok_or_else(|| missing(id))
    }
    fn font(&self, index: usize) -> Option<Font> {
        self.fonts.get(index).cloned()
    }
    fn today(&self, _: Option<Duration>) -> Option<Datetime> {
        None
    }
}

fn missing(id: FileId) -> FileError {
    FileError::NotFound(id.vpath().get_without_slash().into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn press(main: &str, data: &str) -> Press {
        let mut press = Press::new();
        Press::file(&mut press, MAIN, main.into()).unwrap();
        Press::file(&mut press, "data.json", data.into()).unwrap();
        press
    }

    #[test]
    fn what_people_write_is_never_code() {
        let mut press = press(
            "#let d = json(\"data.json\")\n#set document(title: d.name)\n#assert(d.name == \"#panic() $x$ *a*\")\n#d.name",
            r##"{"name":"#panic() $x$ *a*"}"##,
        );
        assert_eq!(press.set(), Ok(1));
        assert!(press.pdf().unwrap().starts_with(b"%PDF"));
        assert!(press.svg(0).unwrap().starts_with("<svg"));
        assert!(press.svg(1).is_err());
    }

    #[test]
    fn a_failed_design_leaves_nothing_to_download() {
        let mut press = press("#read(\"/etc/passwd\")", "{}");
        assert!(press.set().is_err());
        assert!(press.pdf().is_err());
        Press::file(&mut press, MAIN, b"= Hi".to_vec()).unwrap();
        assert_eq!(press.set(), Ok(1));
    }
}
