//! What is written or placed on top of a page.
use crate::build::{pixels, Mark, Picture};
use crate::{deref, numbers, sub};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream};
use std::collections::HashMap;
use std::fmt::Write;

/// A line of text on a page, in letters every reader already has.
#[derive(Clone, Default)]
pub struct Line {
    pub text: String,
    /// Clockwise degrees the page was turned when this was placed.
    pub turn: i64,
    /// Where the line starts, in fractions of the page as it is seen. `y` grows downwards.
    pub x: f32,
    pub y: f32,
    /// Height of the letters, in points.
    pub size: f32,
    /// Stretch the line to this many points; 0 leaves it as it is.
    pub width: f32,
    /// Counterclockwise degrees over the page as it is seen.
    pub angle: f32,
    /// How much of the line is left of its place: 0 none, 0.5 half, 1 all.
    pub anchor: f32,
    pub color: [f32; 3],
    pub alpha: f32,
    pub bold: bool,
    /// Only for searching and copying: nothing is drawn.
    pub hidden: bool,
}

/// Things that many pages share, so each is stored once.
#[derive(Default)]
pub(crate) struct Shelf {
    pictures: HashMap<usize, ObjectId>,
    fonts: [Option<ObjectId>; 2],
}

pub(crate) fn decorate(out: &mut Document, page: ObjectId, old: i64, marks: &[Mark], lines: &[Line], pictures: &[Picture], shelf: &mut Shelf) {
    if marks.is_empty() && lines.is_empty() {
        return;
    }
    let Ok(dict) = out.get_dictionary(page).cloned() else { return };
    let upright = |[a, b, c, d]: [f32; 4]| [a.min(c), b.min(d), a.max(c), b.max(d)];
    let media = upright(numbers::<4>(out, &dict, b"MediaBox").unwrap_or([0., 0., 612., 792.]));
    let crop = numbers::<4>(out, &dict, b"CropBox").map_or(media, upright);
    let area = [crop[0].max(media[0]), crop[1].max(media[1]), crop[2].min(media[2]), crop[3].min(media[3])];
    let [left, bottom, right, top] = if area[2] > area[0] && area[3] > area[1] { area } else { media };
    let (wide, tall) = (right - left, top - bottom);
    let at = |turn: i64, u: f32, v: f32| match turn.rem_euclid(360) {
        90 => (left + v * wide, bottom + u * tall),
        180 => (right - u * wide, bottom + v * tall),
        270 => (right - v * wide, top - u * tall),
        _ => (left + u * wide, top - v * tall),
    };
    let mut resources = sub(out, &dict, b"Resources").cloned().unwrap_or_default();
    let mut draw = String::from("\nQ\n");

    for line in lines {
        let bytes = encode(&line.text);
        let natural = measure(&bytes, line.bold) * line.size;
        if natural <= 0. {
            continue;
        }
        let turn = old + line.turn;
        let stretch = if line.width > 0. { line.width / natural } else { 1. };
        let angle = (turn as f32 + line.angle).to_radians();
        let (sin, cos) = angle.sin_cos();
        let (x, y) = at(turn, line.x, line.y);
        let back = natural * stretch * line.anchor;
        let font = *shelf.fonts[usize::from(line.bold)].get_or_insert_with(|| {
            out.add_object(dictionary! {
                "Type" => "Font", "Subtype" => "Type1", "Encoding" => "WinAnsiEncoding",
                "BaseFont" => if line.bold { "Helvetica-Bold" } else { "Helvetica" },
            })
        });
        let font = named(out, &mut resources, "Font", if line.bold { "HoliB" } else { "HoliA" }, font.into());
        draw.push_str("q ");
        if line.hidden {
            draw.push_str("BT 3 Tr");
        } else {
            if line.alpha < 1. {
                let look = dictionary! { "Type" => "ExtGState", "ca" => line.alpha, "CA" => line.alpha };
                let look = named(out, &mut resources, "ExtGState", &format!("HoliF{}", (line.alpha * 100.).round()), look.into());
                let _ = write!(draw, "/{look} gs ");
            }
            let [red, green, blue] = line.color;
            let _ = write!(draw, "{red:.3} {green:.3} {blue:.3} rg BT 0 Tr");
        }
        let _ = write!(draw, " /{font} {:.3} Tf {:.3} Tz {cos:.5} {sin:.5} {:.5} {cos:.5} {:.3} {:.3} Tm <", line.size, stretch * 100., -sin, x - back * cos, y - back * sin);
        for byte in &bytes {
            let _ = write!(draw, "{byte:02x}");
        }
        // The space keeps words apart when they are copied.
        draw.push_str(if line.hidden { "20> Tj ET Q\n" } else { "> Tj ET Q\n" });
    }
    for mark in marks {
        let Some(picture) = pictures.get(mark.picture) else { continue };
        let turn = old + mark.turn;
        let start = at(turn, mark.x, mark.y + mark.height);
        let along = at(turn, mark.x + mark.width, mark.y + mark.height);
        let up = at(turn, mark.x, mark.y);
        let image = *shelf.pictures.entry(mark.picture).or_insert_with(|| add_picture(out, picture));
        let name = named(out, &mut resources, "XObject", "Holi", image.into());
        let _ = writeln!(
            draw,
            "q {:.4} {:.4} {:.4} {:.4} {:.4} {:.4} cm /{name} Do Q",
            along.0 - start.0, along.1 - start.1, up.0 - start.0, up.1 - start.1, start.0, start.1,
        );
    }

    let mut contents = match dict.get(b"Contents") {
        Ok(Object::Reference(id)) => match out.objects.get(id) {
            Some(Object::Array(items)) => items.clone(),
            Some(_) => vec![Object::Reference(*id)],
            None => Vec::new(),
        },
        Ok(Object::Array(items)) => items.clone(),
        _ => Vec::new(),
    };
    // The page's own drawing is wrapped so its last position does not move ours.
    contents.insert(0, Object::Reference(out.add_object(Stream::new(Dictionary::new(), b"q\n".to_vec()))));
    contents.push(Object::Reference(out.add_object(Stream::new(Dictionary::new(), draw.into_bytes()))));
    if let Ok(page) = out.get_dictionary_mut(page) {
        page.set("Resources", resources);
        page.set("Contents", contents);
    }
}

/// Add something to the page's own lists under a name nobody uses there.
fn named(out: &Document, resources: &mut Dictionary, kind: &str, hint: &str, value: Object) -> String {
    let mut own = sub(out, resources, kind.as_bytes()).cloned().unwrap_or_default();
    let name = std::iter::once(hint.to_owned())
        .chain((1..).map(|number| format!("{hint}x{number}")))
        .find(|name| own.get(name.as_bytes()).map_or(true, |there| *there == value))
        .unwrap_or_default();
    own.set(name.as_str(), value);
    resources.set(kind, own);
    name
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

/// Take out what a file says about itself and what it carries besides its
/// pages, for a document that somebody is cleaning of private data.
pub fn scrub(doc: &mut Document) {
    doc.trailer.remove(b"Info");
    let dests = doc.catalog().ok().and_then(|catalog| sub(doc, catalog, b"Names")).and_then(|names| names.get(b"Dests").ok()).cloned();
    if let Ok(catalog) = doc.catalog_mut() {
        for key in [&b"Metadata"[..], b"Outlines", b"Names", b"AF", b"PieceInfo", b"StructTreeRoot", b"MarkInfo", b"OpenAction", b"AA", b"PageLabels", b"Collection", b"SpiderInfo"] {
            catalog.remove(key);
        }
        if let Some(dests) = dests {
            catalog.set("Names", dictionary! { "Dests" => dests });
        }
    }
    let pages: Vec<ObjectId> = doc.page_iter().collect();
    for id in pages {
        // Files pinned to a page and the notes written on it are not part of what is seen.
        let kept: Option<Vec<Object>> = doc.get_dictionary(id).ok().filter(|page| page.has(b"Annots")).map(|page| {
            crate::list(doc, page, b"Annots")
                .iter()
                .filter(|item| {
                    crate::dict_of(doc, item).is_some_and(|annot| {
                        let kind = annot.get(b"Subtype").ok().map(|kind| deref(doc, kind)).and_then(|kind| kind.as_name().ok());
                        matches!(kind, Some(b"Link" | b"Widget" | b"Stamp" | b"FreeText" | b"Ink" | b"Line" | b"Square" | b"Circle" | b"Polygon" | b"PolyLine" | b"Highlight" | b"Underline" | b"StrikeOut" | b"Squiggly"))
                    })
                })
                .cloned()
                .collect()
        });
        // The words of a comment travel inside its highlight.
        let drawn: Vec<ObjectId> = kept.iter().flatten().filter_map(|item| item.as_reference().ok()).collect();
        for annot in drawn {
            if let Ok(annot) = doc.get_dictionary_mut(annot) {
                for key in [&b"Popup"[..], b"RC", b"Subj", b"IRT", b"T"] {
                    if key != b"T" || !annot.has(b"FT") && !annot.has(b"Kids") && !annot.has(b"Parent") {
                        annot.remove(key);
                    }
                }
                if !annot.get(b"Subtype").and_then(Object::as_name).is_ok_and(|kind| matches!(kind, b"FreeText" | b"Widget")) {
                    annot.remove(b"Contents");
                }
            }
        }
        if let Ok(page) = doc.get_dictionary_mut(id) {
            for key in [&b"Metadata"[..], b"PieceInfo", b"Thumb", b"AF", b"LastModified", b"AA"] {
                page.remove(key);
            }
            if let Some(kept) = kept {
                page.set("Annots", kept);
            }
        }
    }
    doc.prune_objects();
}

/* ---------- letters ---------- */
/// Windows-1252, which Helvetica covers. What it lacks is left out.
fn encode(text: &str) -> Vec<u8> {
    const HIGH: &str = "€\u{81}‚ƒ„…†‡ˆ‰Š‹Œ\u{8d}Ž\u{8f}\u{90}‘’“”•–—˜™š›œ\u{9d}žŸ";
    text.chars()
        .filter_map(|letter| match u32::from(letter) {
            code @ (0x20..=0x7e | 0xa0..=0xff) => Some(code as u8),
            _ => HIGH.chars().position(|known| known == letter).map(|at| 0x80 + at as u8),
        })
        .collect()
}
fn measure(bytes: &[u8], bold: bool) -> f32 {
    let widths = if bold { &BOLD } else { &PLAIN };
    bytes.iter().map(|byte| f32::from(widths[usize::from(*byte) - 32])).sum::<f32>() / 1000.
}
#[rustfmt::skip]
const PLAIN: [u16; 224] = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 350,
    556, 350, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350,
    350, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 350, 500, 667,
    278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333,
    400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611,
    667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
    722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
    556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500,
];
#[rustfmt::skip]
const BOLD: [u16; 224] = [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
    611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 350,
    556, 350, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350,
    350, 278, 278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 350, 500, 667,
    278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333,
    400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611,
    722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
    722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
    556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278,
    611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556,
];
