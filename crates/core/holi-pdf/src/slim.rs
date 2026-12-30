//! Leave in each page only the fonts, pictures and patterns it draws.
use crate::{deref, dict_of, list, sub};
use lopdf::{Dictionary, Document, Object, ObjectId};
use std::collections::{HashMap, HashSet};

/// Names that a drawing mentions; `None` when it cannot be read, so all may be needed.
type Names = Option<HashSet<Vec<u8>>>;

const KINDS: [&[u8]; 7] = [b"XObject", b"Font", b"ExtGState", b"ColorSpace", b"Pattern", b"Shading", b"Properties"];

pub(crate) fn slim(doc: &mut Document, pages: &[ObjectId]) {
    let mut walk = Walk { doc, loose: HashMap::new(), lists: HashMap::new() };
    for &id in pages {
        walk.page(id);
    }
    for (id, resources) in walk.lists {
        match doc.objects.get_mut(&id) {
            Some(Object::Dictionary(owner)) => owner.set("Resources", resources),
            Some(Object::Stream(owner)) => owner.dict.set("Resources", resources),
            _ => {}
        }
    }
}

struct Walk<'a> {
    doc: &'a Document,
    /// Names that a drawing without a list of its own asks of whoever draws it.
    loose: HashMap<ObjectId, Names>,
    /// The new, shorter lists.
    lists: HashMap<ObjectId, Dictionary>,
}
impl Walk<'_> {
    fn page(&mut self, id: ObjectId) {
        let doc = self.doc;
        let Ok(page) = doc.get_dictionary(id) else { return };
        let mut names = Some(HashSet::new());
        if let Ok(contents) = page.get(b"Contents") {
            match deref(doc, contents) {
                Object::Array(parts) => parts.iter().for_each(|part| join(&mut names, names_in(deref(doc, part)))),
                one => join(&mut names, names_in(one)),
            }
        }
        for note in list(doc, page, b"Annots").iter().filter_map(|note| dict_of(doc, note)) {
            for key in [&b"AP"[..], b"MK"] {
                if let Ok(looks) = note.get(key) {
                    let mut found = Vec::new();
                    drawings(doc, looks, &mut found, 0);
                    found.into_iter().for_each(|id| join(&mut names, self.drawing(id)));
                }
            }
        }
        if let Some(resources) = sub(doc, page, b"Resources") {
            let list = self.shorten(resources, names).0;
            self.lists.insert(id, list);
        }
    }
    /// Shorten the list of a drawing and of all it draws. Returns the names it
    /// expects to find outside.
    fn drawing(&mut self, id: ObjectId) -> Names {
        if let Some(known) = self.loose.get(&id) {
            return known.clone();
        }
        self.loose.insert(id, Some(HashSet::new()));
        let doc = self.doc;
        let Some(object) = doc.objects.get(&id) else { return Some(HashSet::new()) };
        let (dict, names) = match object {
            Object::Stream(stream) => (&stream.dict, names_in(object)),
            // A font whose letters are drawings.
            Object::Dictionary(font) => {
                let mut names = Some(HashSet::new());
                if let Some(letters) = sub(doc, font, b"CharProcs") {
                    letters.iter().for_each(|(_, letter)| join(&mut names, names_in(deref(doc, letter))));
                }
                (font, names)
            }
            _ => return Some(HashSet::new()),
        };
        let loose = match sub(doc, dict, b"Resources") {
            Some(resources) => {
                let (list, loose) = self.shorten(resources, names);
                self.lists.insert(id, list);
                loose
            }
            None => names,
        };
        self.loose.insert(id, loose.clone());
        loose
    }
    /// The entries of a list that `names` mentions, and those that they need in turn.
    fn shorten(&mut self, resources: &Dictionary, mut names: Names) -> (Dictionary, Names) {
        let doc = self.doc;
        let mut loose = Some(HashSet::new());
        let mut done = HashSet::new();
        loop {
            let mut found = Vec::new();
            for kind in KINDS {
                for (name, entry) in sub(doc, resources, kind).into_iter().flatten() {
                    if wanted(&names, name) && done.insert((kind, name.clone())) {
                        drawings(doc, entry, &mut found, 0);
                    }
                }
            }
            if found.is_empty() {
                break;
            }
            for id in found {
                let more = self.drawing(id);
                join(&mut names, more.clone());
                join(&mut loose, more);
            }
        }
        let mut short = resources.clone();
        for kind in KINDS {
            if let Some(all) = sub(doc, resources, kind) {
                let mut kept = Dictionary::new();
                all.iter().filter(|(name, _)| wanted(&names, name)).for_each(|(name, entry)| kept.set(name.clone(), entry.clone()));
                short.set(kind, kept);
            }
        }
        (short, loose)
    }
}

/// Default colour spaces are used without being mentioned.
fn wanted(names: &Names, name: &[u8]) -> bool {
    names.as_ref().is_none_or(|names| names.contains(name) || name.starts_with(b"Default"))
}
fn join(names: &mut Names, more: Names) {
    match more {
        Some(more) => {
            if let Some(names) = names {
                names.extend(more);
            }
        }
        None => *names = None,
    }
}

/// Everything inside an entry that is drawn with a list like the page's: forms,
/// tiles, masks and fonts made of drawings.
fn drawings(doc: &Document, entry: &Object, found: &mut Vec<ObjectId>, depth: usize) {
    if depth > 6 {
        return;
    }
    if let Object::Reference(id) = entry {
        match doc.objects.get(id) {
            Some(Object::Stream(_)) => return found.push(*id),
            Some(Object::Dictionary(dict)) if dict.has(b"CharProcs") => return found.push(*id),
            _ => {}
        }
    }
    match deref(doc, entry) {
        Object::Dictionary(dict) if !dict.has(b"Type") || dict.has(b"SMask") || dict.has_type(b"Mask") => {
            dict.iter().for_each(|(_, value)| drawings(doc, value, found, depth + 1));
        }
        _ => {}
    }
}

/// Every `/Name` in a drawing. A few that are only text do no harm.
fn names_in(object: &Object) -> Names {
    let Object::Stream(stream) = object else { return Some(HashSet::new()) };
    if stream.dict.get(b"Subtype").and_then(Object::as_name).is_ok_and(|kind| kind == b"Image") {
        return Some(HashSet::new());
    }
    let bytes = stream.get_plain_content().ok()?;
    let mut names = HashSet::new();
    let mut at = 0;
    while let Some(start) = bytes[at..].iter().position(|byte| *byte == b'/').map(|slash| at + slash + 1) {
        let end = bytes[start..].iter().position(|byte| matches!(byte, 0 | b'\t' | b'\n' | 12 | b'\r' | b' ' | b'(' | b')' | b'<' | b'>' | b'[' | b']' | b'{' | b'}' | b'/' | b'%')).map_or(bytes.len(), |far| start + far);
        names.insert(plain(&bytes[start..end]));
        at = end;
    }
    Some(names)
}
/// `#41` is another way to write `A`.
fn plain(name: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(name.len());
    let mut at = 0;
    while at < name.len() {
        let code = (name[at] == b'#').then(|| name.get(at + 1..at + 3)).flatten().and_then(|two| std::str::from_utf8(two).ok()).and_then(|two| u8::from_str_radix(two, 16).ok());
        out.push(code.unwrap_or(name[at]));
        at += if code.is_some() { 3 } else { 1 };
    }
    out
}
