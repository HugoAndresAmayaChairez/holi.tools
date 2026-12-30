//! Bookmarks and links, which name the page they go to in several ways.
use crate::{deref, dict_of, list, name_is, sub};
use lopdf::{Dictionary, Document, Object, ObjectId};
use std::collections::{HashMap, HashSet};

/// Destinations that a file refers to by name.
pub struct Dests(HashMap<Vec<u8>, Vec<Object>>);

impl Dests {
    pub fn of(doc: &Document) -> Self {
        let mut found = HashMap::new();
        let Ok(catalog) = doc.catalog() else { return Self(found) };
        if let Some(old) = sub(doc, catalog, b"Dests") {
            for (name, value) in old {
                if let Some(place) = place(doc, value) {
                    found.insert(name.clone(), place);
                }
            }
        }
        if let Some(tree) = sub(doc, catalog, b"Names").and_then(|names| names.get(b"Dests").ok()) {
            let mut seen = HashSet::new();
            let mut stack = vec![tree];
            while let Some(node) = stack.pop() {
                if node.as_reference().is_ok_and(|id| !seen.insert(id)) {
                    continue;
                }
                let Some(node) = dict_of(doc, node) else { continue };
                for pair in list(doc, node, b"Names").chunks_exact(2) {
                    if let (Ok(name), Some(place)) = (deref(doc, &pair[0]).as_str(), place(doc, &pair[1])) {
                        found.insert(name.to_vec(), place);
                    }
                }
                stack.extend(list(doc, node, b"Kids"));
            }
        }
        Self(found)
    }
    fn resolve(&self, doc: &Document, value: &Object) -> Option<Vec<Object>> {
        match deref(doc, value) {
            Object::Name(name) | Object::String(name, _) => self.0.get(name).cloned(),
            other => place(doc, other),
        }
    }
    /// The page an action or destination leads to.
    pub fn page_of(&self, doc: &Document, value: &Object) -> Option<ObjectId> {
        let target = match deref(doc, value) {
            Object::Dictionary(action) if name_is(action, b"S", b"GoTo") => action.get(b"D").ok()?,
            _ => value,
        };
        self.resolve(doc, target)?.first()?.as_reference().ok()
    }
    /// Replace names with the place itself, because names do not survive joining files.
    pub fn spell_out(&self, doc: &Document, object: &mut Object) {
        let dict = match object {
            Object::Dictionary(dict) => dict,
            Object::Array(items) => return items.iter_mut().for_each(|item| self.spell_out(doc, item)),
            _ => return,
        };
        let key: &[u8] = if name_is(dict, b"S", b"GoTo") { b"D" } else { b"Dest" };
        if let Some(place) = dict.get(key).ok().filter(|value| !matches!(deref(doc, value), Object::Array(_))).and_then(|value| self.resolve(doc, value)) {
            dict.set(key, place);
        }
        dict.iter_mut().filter(|(_, value)| matches!(value, Object::Dictionary(_) | Object::Array(_))).for_each(|(_, value)| self.spell_out(doc, value));
    }
}
fn place(doc: &Document, value: &Object) -> Option<Vec<Object>> {
    match deref(doc, value) {
        Object::Array(items) => Some(items.clone()),
        Object::Dictionary(dict) => dict.get(b"D").ok().and_then(|inner| deref(doc, inner).as_array().ok()).cloned(),
        _ => None,
    }
}

pub struct Entry {
    look: Dictionary,
    kids: Vec<Entry>,
}

/// Bookmarks whose page is still there, or that hold one that is.
pub fn read(doc: &Document, dests: &Dests, moved: &dyn Fn(ObjectId) -> Option<ObjectId>) -> Vec<Entry> {
    let Some(root) = doc.catalog().ok().and_then(|catalog| sub(doc, catalog, b"Outlines")) else { return Vec::new() };
    level(doc, dests, moved, root, &mut HashSet::new(), 0)
}
fn level(doc: &Document, dests: &Dests, moved: &dyn Fn(ObjectId) -> Option<ObjectId>, parent: &Dictionary, seen: &mut HashSet<ObjectId>, depth: usize) -> Vec<Entry> {
    let mut found = Vec::new();
    let mut next = parent.get(b"First").and_then(Object::as_reference).ok();
    while let Some(id) = next.filter(|id| depth < 32 && seen.insert(*id)) {
        let Ok(item) = doc.get_dictionary(id) else { break };
        let kids = level(doc, dests, moved, item, seen, depth + 1);
        let target = item
            .get(b"Dest")
            .ok()
            .or_else(|| sub(doc, item, b"A").filter(|action| name_is(action, b"S", b"GoTo")).and_then(|action| action.get(b"D").ok()))
            .and_then(|value| dests.resolve(doc, value))
            .and_then(|mut place| {
                let page = moved(place.first()?.as_reference().ok()?)?;
                place[0] = Object::Reference(page);
                place[1..].iter_mut().for_each(|part| *part = deref(doc, part).clone());
                Some(place)
            });
        if target.is_some() || !kids.is_empty() {
            let mut look = Dictionary::new();
            for key in [&b"Title"[..], b"C", b"F"] {
                if let Ok(value) = item.get(key) {
                    look.set(key, deref(doc, value).clone());
                }
            }
            if let Some(place) = target {
                look.set("Dest", place);
            }
            found.push(Entry { look, kids });
        }
        next = item.get(b"Next").and_then(Object::as_reference).ok();
    }
    found
}

pub fn write(out: &mut Document, entries: &[Entry]) -> ObjectId {
    let root = out.new_object_id();
    let mut dict = Dictionary::new();
    dict.set("Type", "Outlines");
    hang(out, root, &mut dict, entries);
    dict.set("Count", entries.len() as i64);
    out.objects.insert(root, Object::Dictionary(dict));
    root
}
fn hang(out: &mut Document, id: ObjectId, dict: &mut Dictionary, entries: &[Entry]) {
    let ids: Vec<ObjectId> = entries.iter().map(|_| out.new_object_id()).collect();
    for (at, entry) in entries.iter().enumerate() {
        let mut item = entry.look.clone();
        item.set("Parent", id);
        if at > 0 {
            item.set("Prev", ids[at - 1]);
        }
        if let Some(next) = ids.get(at + 1) {
            item.set("Next", *next);
        }
        if !entry.kids.is_empty() {
            hang(out, ids[at], &mut item, &entry.kids);
            // Negative: folded until somebody opens it.
            item.set("Count", -(entry.kids.len() as i64));
        }
        out.objects.insert(ids[at], Object::Dictionary(item));
    }
    if let (Some(first), Some(last)) = (ids.first(), ids.last()) {
        dict.set("First", *first);
        dict.set("Last", *last);
    }
}
