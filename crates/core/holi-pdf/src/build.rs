use crate::outline::{self, Dests};
use crate::slim::slim;
use crate::walk::{clear_dangling, each_ref, share_twins};
use crate::{deref, dict_of, list, name_is, numbers, sub, Source, Trouble};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream};
use std::collections::{HashMap, HashSet, VecDeque};

/// Pixels to place on a page, straight (not premultiplied) RGBA.
pub struct Picture {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}
/// Where a picture goes, in fractions of the page as seen when it is turned
/// `turn` degrees from how the file shows it. `y` grows downwards.
#[derive(Clone, Copy)]
pub struct Mark {
    pub picture: usize,
    pub turn: i64,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}
#[derive(Clone)]
pub struct PagePlan {
    pub source: usize,
    pub page: usize,
    /// Clockwise degrees added to the page's own rotation.
    pub turn: i64,
    pub marks: Vec<Mark>,
}

const INHERITED: [&[u8]; 4] = [b"Resources", b"MediaBox", b"CropBox", b"Rotate"];

/// The page's dictionary with what it takes from its ancestors.
pub(crate) fn whole_page(doc: &Document, id: ObjectId) -> Dictionary {
    let mut page = doc.get_dictionary(id).cloned().unwrap_or_default();
    let mut seen = HashSet::from([id]);
    let mut parent = page.get(b"Parent").and_then(Object::as_reference).ok();
    while let Some(up) = parent.filter(|up| seen.insert(*up)) {
        let Ok(node) = doc.get_dictionary(up) else { break };
        for key in INHERITED {
            if !page.has(key) {
                if let Ok(value) = node.get(key) {
                    page.set(key, value.clone());
                }
            }
        }
        parent = node.get(b"Parent").and_then(Object::as_reference).ok();
    }
    page
}

/// Arrange pages into a new document. The first page's file is kept as it is,
/// with its attachments, layers and tags, and the others are copied into it.
pub fn build(sources: &[&Source], plan: &[PagePlan], pictures: &[Picture]) -> Result<Document, Trouble> {
    let base = plan.first().ok_or(Trouble::Broken)?.source;
    for step in plan {
        if sources.get(step.source).and_then(|source| source.pages.get(step.page)).is_none() {
            return Err(Trouble::Broken);
        }
    }
    let mut out = sources[base].doc.clone();
    let mut kids: Vec<ObjectId> = Vec::with_capacity(plan.len());
    // First place of each page in the result: links and bookmarks go there.
    let mut placed: HashMap<(usize, ObjectId), ObjectId> = HashMap::new();
    let mut fresh: Vec<(ObjectId, usize, ObjectId)> = Vec::new();
    for step in plan {
        let page = sources[step.source].pages[step.page];
        let known = placed.contains_key(&(step.source, page));
        let id = if step.source == base && !known { page } else { out.new_object_id() };
        placed.entry((step.source, page)).or_insert(id);
        if step.source != base {
            fresh.push((id, step.source, page));
        } else {
            let mut dict = whole_page(&sources[base].doc, page);
            if known {
                drop_fields(&sources[base].doc, &mut dict);
            }
            out.objects.insert(id, Object::Dictionary(dict));
        }
        kids.push(id);
    }

    let source = &sources[base];
    let lost = source.pages.iter().any(|page| !placed.contains_key(&(base, *page)));
    let same_order = plan.len() == source.pages.len() && plan.iter().enumerate().all(|(at, step)| step.source == base && step.page == at);
    let joined = plan.iter().any(|step| step.source != base);
    for page in &source.pages {
        if !placed.contains_key(&(base, *page)) {
            out.objects.remove(page);
        }
    }

    // Copy the other files in, one by one.
    let mut order: Vec<usize> = vec![base];
    for step in plan {
        if !order.contains(&step.source) {
            order.push(step.source);
        }
    }
    let mut dests: HashMap<usize, Dests> = HashMap::new();
    for &from in &order {
        dests.insert(from, Dests::of(&sources[from].doc));
    }
    for &from in order.iter().skip(1) {
        let mut copier = Copier::new(&sources[from].doc, &sources[from].pages, &placed, from, &dests[&from]);
        for &(id, _, page) in fresh.iter().filter(|(_, source, _)| *source == from) {
            let mut dict = whole_page(&sources[from].doc, page);
            if placed[&(from, page)] != id {
                drop_fields(&sources[from].doc, &mut dict);
            }
            for key in [&b"Parent"[..], b"StructParents", b"B"] {
                dict.remove(key);
            }
            let copy = copier.copy(&mut out, Object::Dictionary(dict));
            out.objects.insert(id, copy);
        }
        copier.drain(&mut out);
        let map = copier.map;
        join_forms(&mut out, &sources[from].doc, &map);
        join_layers(&mut out, &sources[from].doc, &map);
        if out.version < sources[from].doc.version {
            out.version = sources[from].doc.version.clone();
        }
    }

    // One flat list of pages.
    let tree = out.new_object_id();
    for (id, step) in kids.iter().zip(plan) {
        let old = out.get_dictionary(*id).ok().and_then(|page| page.get(b"Rotate").ok()).and_then(|turn| deref(&out, turn).as_i64().ok()).unwrap_or(0);
        for mark in &step.marks {
            if let Some(picture) = pictures.get(mark.picture) {
                stamp(&mut out, *id, old + mark.turn, mark, picture);
            }
        }
        if let Ok(page) = out.get_dictionary_mut(*id) {
            page.set("Type", "Page");
            page.set("Parent", tree);
            page.set("Rotate", (old + step.turn).rem_euclid(360));
        }
    }
    out.objects.insert(
        tree,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Count" => kids.len() as i64,
            "Kids" => kids.iter().map(|id| Object::Reference(*id)).collect::<Vec<_>>(),
        }),
    );

    let marks = if lost || joined {
        order.iter().flat_map(|&from| outline::read(&sources[from].doc, &dests[&from], &|page| placed.get(&(from, page)).copied())).collect()
    } else {
        Vec::new()
    };
    let outlines = (!marks.is_empty()).then(|| outline::write(&mut out, &marks));
    let gone_action = out.catalog().ok().and_then(|catalog| catalog.get(b"OpenAction").ok()).is_some_and(|action| {
        dests[&base].page_of(&out, action).is_none_or(|page| !out.objects.contains_key(&page))
    });
    let catalog = out.catalog_mut().map_err(|_| Trouble::Broken)?;
    catalog.set("Pages", tree);
    catalog.remove(b"Perms");
    if gone_action {
        catalog.remove(b"OpenAction");
    }
    if !same_order {
        catalog.remove(b"PageLabels");
        catalog.remove(b"Threads");
    }
    if lost {
        // The tags can quote text from pages that were taken out.
        catalog.remove(b"StructTreeRoot");
        catalog.remove(b"MarkInfo");
    }
    if lost || joined {
        catalog.remove(b"Outlines");
        if let Some(id) = outlines {
            catalog.set("Outlines", id);
        }
    }
    void_signatures(&mut out);
    tidy_form(&mut out, &kids);
    if order.iter().any(|&from| sources[from].pages.iter().any(|page| !placed.contains_key(&(from, *page)))) {
        // Pages often share one list of fonts and pictures, so what only the
        // missing pages drew would stay in the file.
        slim(&mut out, &kids);
    }
    clear_dangling(&mut out);
    out.prune_objects();
    if joined {
        share_twins(&mut out);
    }
    Ok(out)
}

/// A second copy of a page cannot share the first one's form fields, so what
/// they show, answers included, stays as a picture.
fn drop_fields(doc: &Document, page: &mut Dictionary) {
    let kept: Vec<Object> = list(doc, page, b"Annots")
        .iter()
        .filter_map(|item| match dict_of(doc, item) {
            Some(dict) if name_is(dict, b"Subtype", b"Widget") => frozen(doc, dict).map(Object::Dictionary),
            _ => Some(item.clone()),
        })
        .collect();
    if page.has(b"Annots") {
        page.set("Annots", kept);
    }
}
/// A field as a stamp that looks the same and cannot be filled in.
fn frozen(doc: &Document, field: &Dictionary) -> Option<Dictionary> {
    const READ_ONLY_AND_LOCKED: i64 = 64 | 128;
    let mut look = sub(doc, field, b"AP")?.get(b"N").ok()?;
    if let Object::Dictionary(states) = deref(doc, look) {
        // Boxes and round buttons have a look for each state.
        look = states.get(field.get(b"AS").ok().map(|state| deref(doc, state))?.as_name().ok()?).ok()?;
    }
    deref(doc, look).as_stream().ok()?;
    let flags = field.get(b"F").ok().and_then(|flags| deref(doc, flags).as_i64().ok()).unwrap_or(0);
    let mut stamp = dictionary! {
        "Type" => "Annot", "Subtype" => "Stamp", "Rect" => field.get(b"Rect").ok()?.clone(),
        "F" => flags | READ_ONLY_AND_LOCKED, "AP" => dictionary! { "N" => look.clone() },
    };
    if let Ok(layer) = field.get(b"OC") {
        stamp.set("OC", layer.clone());
    }
    Some(stamp)
}

/* ---------- copying between files ---------- */
struct Copier<'a> {
    from: &'a Document,
    map: HashMap<ObjectId, ObjectId>,
    pages: HashMap<ObjectId, Option<ObjectId>>,
    dests: &'a Dests,
    queue: VecDeque<ObjectId>,
}
impl<'a> Copier<'a> {
    fn new(from: &'a Document, pages: &[ObjectId], placed: &HashMap<(usize, ObjectId), ObjectId>, at: usize, dests: &'a Dests) -> Self {
        let pages = pages.iter().map(|page| (*page, placed.get(&(at, *page)).copied())).collect();
        Self { from, map: HashMap::new(), pages, dests, queue: VecDeque::new() }
    }
    fn copy(&mut self, out: &mut Document, mut object: Object) -> Object {
        self.dests.spell_out(self.from, &mut object);
        each_ref(&mut object, &mut |id| {
            if let Some(page) = self.pages.get(&id) {
                return page.map_or(Object::Null, Object::Reference);
            }
            if let Some(known) = self.map.get(&id) {
                return Object::Reference(*known);
            }
            let is_frame = self.from.get_dictionary(id).is_ok_and(|dict| {
                dict.get_type().is_ok_and(|kind| matches!(kind, b"Pages" | b"Catalog" | b"StructElem" | b"StructTreeRoot"))
            });
            if is_frame || !self.from.objects.contains_key(&id) {
                return Object::Null;
            }
            let new = out.new_object_id();
            self.map.insert(id, new);
            self.queue.push_back(id);
            Object::Reference(new)
        });
        object
    }
    fn drain(&mut self, out: &mut Document) {
        while let Some(id) = self.queue.pop_front() {
            let copy = self.copy(out, self.from.objects[&id].clone());
            out.objects.insert(self.map[&id], copy);
        }
    }
}

/// Take a piece of the catalog as a direct dictionary, to change it and put it back.
fn taken(out: &Document, key: &[u8]) -> Dictionary {
    out.catalog().ok().and_then(|catalog| sub(out, catalog, key)).cloned().unwrap_or_default()
}
fn put(out: &mut Document, key: &str, value: Dictionary) {
    if let Ok(catalog) = out.catalog_mut() {
        catalog.set(key, value);
    }
}

fn join_forms(out: &mut Document, from: &Document, map: &HashMap<ObjectId, ObjectId>) {
    let Some(theirs) = from.catalog().ok().and_then(|catalog| sub(from, catalog, b"AcroForm")) else { return };
    let roots: Vec<ObjectId> = list(from, theirs, b"Fields")
        .iter()
        .filter_map(|field| field.as_reference().ok())
        .filter_map(|id| map.get(&id).copied())
        .collect();
    if roots.is_empty() {
        return;
    }
    let mut form = taken(out, b"AcroForm");
    let mut fields = list(out, &form, b"Fields").to_vec();
    let title = |out: &Document, id: ObjectId| {
        out.get_dictionary(id).ok().and_then(|field| field.get(b"T").ok()).and_then(|name| deref(out, name).as_str().ok()).map(<[u8]>::to_vec)
    };
    let mut names: HashSet<Vec<u8>> = fields.iter().filter_map(|field| field.as_reference().ok()).filter_map(|id| title(out, id)).collect();
    for id in roots {
        // Two fields with one name would share what is typed in them.
        if let Some(name) = title(out, id) {
            let wide = name.starts_with(&[0xfe, 0xff]);
            let mut free = name.clone();
            let mut number = 2;
            while !names.insert(free.clone()) {
                free = name.clone();
                for byte in format!("_{number}").bytes() {
                    if wide {
                        free.push(0);
                    }
                    free.push(byte);
                }
                number += 1;
            }
            if let Ok(field) = out.get_dictionary_mut(id) {
                field.set("T", Object::string_literal(free));
            }
        }
        fields.push(Object::Reference(id));
    }
    form.set("Fields", fields);
    // Fonts the fields of the other file ask for by name.
    if let Some(fonts) = sub(from, theirs, b"DR").and_then(|dr| sub(from, dr, b"Font")) {
        let mut shared = sub(out, &form, b"DR").cloned().unwrap_or_default();
        let mut mine = sub(out, &shared, b"Font").cloned().unwrap_or_default();
        for (name, font) in fonts {
            if let Some(font) = (!mine.has(name)).then(|| dict_of(from, font)).flatten() {
                mine.set(name.clone(), carry(out, from, &Object::Dictionary(font.clone()), 0));
            }
        }
        shared.set("Font", mine);
        form.set("DR", shared);
    }
    if !form.has(b"DA") {
        if let Ok(look) = theirs.get(b"DA") {
            form.set("DA", deref(from, look).clone());
        }
    }
    if theirs.get(b"NeedAppearances").and_then(Object::as_bool).unwrap_or(false) {
        form.set("NeedAppearances", true);
    }
    put(out, "AcroForm", form);
}

/// Copy a small tree (a font) with everything it needs.
fn carry(out: &mut Document, from: &Document, object: &Object, depth: usize) -> Object {
    if depth > 12 {
        return Object::Null;
    }
    match object {
        Object::Reference(_) => {
            let copy = carry(out, from, deref(from, object), depth + 1);
            Object::Reference(out.add_object(copy))
        }
        Object::Array(items) => Object::Array(items.iter().map(|item| carry(out, from, item, depth + 1)).collect()),
        Object::Dictionary(dict) => Object::Dictionary(carry_dict(out, from, dict, depth)),
        Object::Stream(stream) => {
            let mut copy = stream.clone();
            copy.dict = carry_dict(out, from, &stream.dict, depth);
            Object::Stream(copy)
        }
        other => other.clone(),
    }
}
fn carry_dict(out: &mut Document, from: &Document, dict: &Dictionary, depth: usize) -> Dictionary {
    let mut copy = Dictionary::new();
    for (key, value) in dict {
        copy.set(key.clone(), carry(out, from, value, depth + 1));
    }
    copy
}

/// Layers that a file hides must stay hidden once it is part of another.
fn join_layers(out: &mut Document, from: &Document, map: &HashMap<ObjectId, ObjectId>) {
    let Some(theirs) = from.catalog().ok().and_then(|catalog| sub(from, catalog, b"OCProperties")) else { return };
    let moved = |items: &[Object]| -> Vec<Object> {
        items.iter().filter_map(|item| item.as_reference().ok()).filter_map(|id| map.get(&id)).map(|id| Object::Reference(*id)).collect()
    };
    let groups = moved(list(from, theirs, b"OCGs"));
    if groups.is_empty() {
        return;
    }
    let state = sub(from, theirs, b"D").cloned().unwrap_or_default();
    let mut off = moved(list(from, &state, b"OFF"));
    if name_is(&state, b"BaseState", b"OFF") {
        let on = moved(list(from, &state, b"ON"));
        off = groups.iter().filter(|group| !on.contains(group)).cloned().collect();
    }
    let mut mine = taken(out, b"OCProperties");
    let mut all = list(out, &mine, b"OCGs").to_vec();
    all.extend(groups.iter().cloned());
    let mut view = sub(out, &mine, b"D").cloned().unwrap_or_default();
    let mut hidden = list(out, &view, b"OFF").to_vec();
    if name_is(&view, b"BaseState", b"OFF") {
        let mut on = list(out, &view, b"ON").to_vec();
        on.extend(groups.iter().filter(|group| !off.contains(group)).cloned());
        view.set("ON", on);
    }
    hidden.extend(off);
    view.set("OFF", hidden);
    mine.set("OCGs", all);
    mine.set("D", view);
    put(out, "OCProperties", mine);
}

/* ---------- forms and signatures ---------- */

/// A certified signature covers the exact bytes of the old file. Its picture
/// stays on the page, but it no longer claims to be valid.
fn void_signatures(out: &mut Document) {
    for object in out.objects.values_mut() {
        if let Object::Dictionary(field) = object {
            if name_is(field, b"FT", b"Sig") {
                field.remove(b"V");
                field.remove(b"Lock");
            }
        }
    }
    let mut form = taken(out, b"AcroForm");
    if form.remove(b"SigFlags").is_some() {
        put(out, "AcroForm", form);
    }
}

/// Fields whose every box was on a removed page leave with it.
fn tidy_form(out: &mut Document, pages: &[ObjectId]) {
    let mut form = taken(out, b"AcroForm");
    if form.is_empty() {
        return;
    }
    let boxes: HashSet<ObjectId> = pages
        .iter()
        .filter_map(|page| out.get_dictionary(*page).ok())
        .flat_map(|page| list(out, page, b"Annots").iter().filter_map(|item| item.as_reference().ok()))
        .collect();
    let mut seen = HashSet::new();
    let fields: Vec<Object> = list(out, &form, b"Fields").to_vec();
    let kept: Vec<Object> = fields.into_iter().filter(|field| field.as_reference().map_or(true, |id| keep_field(out, id, &boxes, &mut seen, 0))).collect();
    if kept.is_empty() {
        if let Ok(catalog) = out.catalog_mut() {
            catalog.remove(b"AcroForm");
        }
        return;
    }
    form.set("Fields", kept);
    form.remove(b"CO");
    put(out, "AcroForm", form);
}
fn keep_field(out: &mut Document, id: ObjectId, boxes: &HashSet<ObjectId>, seen: &mut HashSet<ObjectId>, depth: usize) -> bool {
    if boxes.contains(&id) {
        return true;
    }
    if depth > 32 || !seen.insert(id) {
        return false;
    }
    let Ok(field) = out.get_dictionary(id) else { return false };
    let kids = list(out, field, b"Kids").to_vec();
    if kids.is_empty() {
        return false;
    }
    let kept: Vec<Object> = kids.into_iter().filter(|kid| kid.as_reference().is_ok_and(|id| keep_field(out, id, boxes, seen, depth + 1))).collect();
    let any = !kept.is_empty();
    if let Ok(field) = out.get_dictionary_mut(id) {
        field.set("Kids", kept);
    }
    any
}

/* ---------- placing pictures ---------- */
fn stamp(out: &mut Document, page: ObjectId, turn: i64, mark: &Mark, picture: &Picture) {
    let Ok(dict) = out.get_dictionary(page).cloned() else { return };
    let upright = |[a, b, c, d]: [f32; 4]| [a.min(c), b.min(d), a.max(c), b.max(d)];
    let media = upright(numbers::<4>(out, &dict, b"MediaBox").unwrap_or([0., 0., 612., 792.]));
    let crop = numbers::<4>(out, &dict, b"CropBox").map_or(media, upright);
    let area = [crop[0].max(media[0]), crop[1].max(media[1]), crop[2].min(media[2]), crop[3].min(media[3])];
    let [left, bottom, right, top] = if area[2] > area[0] && area[3] > area[1] { area } else { media };
    let (wide, tall) = (right - left, top - bottom);
    let at = |u: f32, v: f32| match turn.rem_euclid(360) {
        90 => (left + v * wide, bottom + u * tall),
        180 => (right - u * wide, bottom + v * tall),
        270 => (right - v * wide, top - u * tall),
        _ => (left + u * wide, top - v * tall),
    };
    let start = at(mark.x, mark.y + mark.height);
    let along = at(mark.x + mark.width, mark.y + mark.height);
    let up = at(mark.x, mark.y);

    let image = add_picture(out, picture);
    let mut resources = sub(out, &dict, b"Resources").cloned().unwrap_or_default();
    let mut named = sub(out, &resources, b"XObject").cloned().unwrap_or_default();
    let name = (1..).map(|number| format!("Holi{number}")).find(|name| !named.has(name.as_bytes())).unwrap_or_default();
    named.set(name.as_str(), image);
    resources.set("XObject", named);

    let mut contents = match dict.get(b"Contents") {
        Ok(Object::Reference(id)) => match out.objects.get(id) {
            Some(Object::Array(items)) => items.clone(),
            Some(_) => vec![Object::Reference(*id)],
            None => Vec::new(),
        },
        Ok(Object::Array(items)) => items.clone(),
        _ => Vec::new(),
    };
    // The page's own drawing is wrapped so its last position does not move the picture.
    contents.insert(0, Object::Reference(out.add_object(Stream::new(Dictionary::new(), b"q\n".to_vec()))));
    let draw = format!(
        "\nQ\nq {:.4} {:.4} {:.4} {:.4} {:.4} {:.4} cm /{name} Do Q\n",
        along.0 - start.0, along.1 - start.1, up.0 - start.0, up.1 - start.1, start.0, start.1,
    );
    contents.push(Object::Reference(out.add_object(Stream::new(Dictionary::new(), draw.into_bytes()))));
    if let Ok(page) = out.get_dictionary_mut(page) {
        page.set("Resources", resources);
        page.set("Contents", contents);
    }
}

fn add_picture(out: &mut Document, picture: &Picture) -> ObjectId {
    let mut color = Vec::with_capacity(picture.rgba.len() / 4 * 3);
    let mut clear = Vec::with_capacity(picture.rgba.len() / 4);
    for pixel in picture.rgba.chunks_exact(4) {
        color.extend_from_slice(if pixel[3] == 0 { &[255; 3] } else { &pixel[..3] });
        clear.push(pixel[3]);
    }
    let mut image = pixels(picture.width, picture.height, "DeviceRGB", color);
    if clear.iter().any(|alpha| *alpha < 255) {
        let mask = pixels(picture.width, picture.height, "DeviceGray", clear);
        let mask = out.add_object(mask);
        image.dict.set("SMask", mask);
    }
    out.add_object(image)
}
pub(crate) fn pixels(width: u32, height: u32, space: &str, bytes: Vec<u8>) -> Stream {
    let mut stream = Stream::new(
        dictionary! {
            "Type" => "XObject", "Subtype" => "Image", "Width" => i64::from(width), "Height" => i64::from(height),
            "ColorSpace" => space, "BitsPerComponent" => 8,
        },
        bytes,
    );
    // Uncompressed pixels still work; they only weigh more.
    let _ = stream.compress();
    stream
}
