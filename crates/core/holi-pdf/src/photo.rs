//! A photo as a one-page document, without touching the pixels of a JPEG.
use crate::build::pixels;
use lopdf::{dictionary, Document, Object, Stream};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct JpegFacts {
    pub width: u32,
    pub height: u32,
    pub channels: u8,
    /// How the camera was held, 1 to 8.
    pub orientation: u8,
}

/// The segments of a JPEG before its pixels: marker, start and end of the body.
fn segments(jpeg: &[u8]) -> Vec<(u8, usize, usize)> {
    let mut found = Vec::new();
    if !jpeg.starts_with(&[0xff, 0xd8]) {
        return found;
    }
    let mut at = 2;
    while at + 4 <= jpeg.len() {
        if jpeg[at] != 0xff {
            break;
        }
        let marker = jpeg[at + 1];
        if marker == 0xff {
            at += 1;
            continue;
        }
        if marker == 0x01 || (0xd0..=0xd7).contains(&marker) {
            at += 2;
            continue;
        }
        let length = usize::from(u16::from_be_bytes([jpeg[at + 2], jpeg[at + 3]]));
        let end = at + 2 + length;
        if length < 2 || end > jpeg.len() {
            break;
        }
        found.push((marker, at + 4, end));
        if marker == 0xda {
            break;
        }
        at = end;
    }
    found
}

pub fn jpeg_facts(jpeg: &[u8]) -> Option<JpegFacts> {
    let parts = segments(jpeg);
    let orientation = parts
        .iter()
        .filter(|(marker, ..)| *marker == 0xe1)
        .find_map(|(_, start, end)| orientation(jpeg[*start..*end].strip_prefix(b"Exif\0\0")?))
        .unwrap_or(1);
    let (_, start, end) = parts.into_iter().find(|(marker, ..)| matches!(marker, 0xc0..=0xcf) && !matches!(marker, 0xc4 | 0xc8 | 0xcc))?;
    let frame = &jpeg[start..end];
    if frame.len() < 6 || frame[0] != 8 {
        return None;
    }
    let two = |at: usize| u32::from(u16::from_be_bytes([frame[at], frame[at + 1]]));
    let (height, width) = (two(1), two(3));
    (width > 0 && height > 0).then_some(JpegFacts { width, height, channels: frame[5], orientation })
}

fn orientation(tiff: &[u8]) -> Option<u8> {
    let little = tiff.starts_with(b"II");
    let two = |at: usize| {
        let bytes = [*tiff.get(at)?, *tiff.get(at + 1)?];
        Some(if little { u16::from_le_bytes(bytes) } else { u16::from_be_bytes(bytes) })
    };
    let four = |at: usize| {
        let (one, other) = (u32::from(two(at)?), u32::from(two(at + 2)?));
        Some(if little { other << 16 | one } else { one << 16 | other })
    };
    let first = four(4)? as usize;
    (0..usize::from(two(first)?))
        .map(|entry| first + 2 + entry * 12)
        .find(|at| two(*at) == Some(0x0112))
        .and_then(|at| two(at + 8))
        .filter(|value| (1..=8).contains(value))
        .map(|value| value as u8)
}

/// Where the coded pixels that start at `from` end: the next marker that is not part of them.
fn scan_end(jpeg: &[u8], from: usize) -> usize {
    (from..jpeg.len().saturating_sub(1))
        .find(|&at| jpeg[at] == 0xff && !matches!(jpeg[at + 1], 0x00 | 0xff | 0xd0..=0xd7))
        .unwrap_or(jpeg.len())
}

/// Drop location, camera, previews and whatever follows the photo (phones put a
/// short video there); the colour profile is returned apart.
fn bare(jpeg: &[u8]) -> Option<(Vec<u8>, Option<Vec<u8>>)> {
    let parts = segments(jpeg);
    let mut out = vec![0xff, 0xd8];
    let mut profile = Vec::new();
    for &(marker, start, end) in &parts {
        let body = &jpeg[start..end];
        if marker == 0xe2 && body.starts_with(b"ICC_PROFILE\0") && body.len() > 14 {
            profile.push((body[12], &body[14..]));
        }
        // JFIF and Adobe say how to read the colours, so they stay.
        if !matches!(marker, 0xe1..=0xed | 0xef | 0xfe) {
            out.extend_from_slice(&jpeg[start - 4..end]);
        }
    }
    let (.., mut from) = parts.last().copied().filter(|(marker, ..)| *marker == 0xda)?;
    // The pixels, which some photos split in several scans with tables in between.
    loop {
        let end = scan_end(jpeg, from);
        out.extend_from_slice(&jpeg[from..end]);
        let Some(&marker) = jpeg.get(end + 1).filter(|marker| **marker != 0xd9) else { break };
        let Some(length) = jpeg.get(end + 2..end + 4).map(|two| usize::from(u16::from_be_bytes([two[0], two[1]]))) else { break };
        if length < 2 || end + 2 + length > jpeg.len() {
            break;
        }
        from = end + 2 + length;
        if !matches!(marker, 0xe0..=0xef | 0xfe) {
            out.extend_from_slice(&jpeg[end..from]);
        }
    }
    out.extend_from_slice(&[0xff, 0xd9]);
    profile.sort_by_key(|(number, _)| *number);
    let profile: Vec<u8> = profile.into_iter().flat_map(|(_, part)| part.iter().copied()).collect();
    Some((out, (profile.len() > 128).then_some(profile)))
}

pub enum Photo<'a> {
    Jpeg(&'a [u8]),
    Rgb { width: u32, height: u32, bytes: Vec<u8> },
}
#[derive(Clone, Copy)]
pub struct Paper {
    /// Upright size in points; `None` makes the page as large as the photo.
    pub size: Option<(f32, f32)>,
    pub margin: f32,
}

/// A photo has no real size, so its long side gets that of a letter sheet.
const LONG_SIDE: f32 = 792.;

pub fn photo_page(photo: Photo, paper: Paper) -> Option<Document> {
    let mut doc = Document::with_version("1.7");
    let (image, width, height, orientation) = match photo {
        Photo::Jpeg(jpeg) => {
            let facts = jpeg_facts(jpeg)?;
            let device = match facts.channels {
                1 => "DeviceGray",
                3 => "DeviceRGB",
                _ => return None,
            };
            let (jpeg, profile) = bare(jpeg)?;
            let mut dict = dictionary! {
                "Type" => "XObject", "Subtype" => "Image", "Width" => i64::from(facts.width), "Height" => i64::from(facts.height),
                "ColorSpace" => device, "BitsPerComponent" => 8, "Filter" => "DCTDecode",
            };
            let space: &[u8] = if facts.channels == 3 { b"RGB " } else { b"GRAY" };
            if let Some(profile) = profile.filter(|profile| &profile[16..20] == space) {
                let mut stream = Stream::new(dictionary! { "N" => i64::from(facts.channels), "Alternate" => device }, profile);
                let _ = stream.compress();
                let id = doc.add_object(stream);
                dict.set("ColorSpace", vec!["ICCBased".into(), Object::Reference(id)]);
            }
            (Stream::new(dict, jpeg).with_compression(false), facts.width, facts.height, facts.orientation)
        }
        Photo::Rgb { width, height, bytes } => {
            if bytes.len() != width as usize * height as usize * 3 {
                return None;
            }
            (pixels(width, height, "DeviceRGB", bytes), width, height, 1)
        }
    };
    let (wide, tall) = if orientation > 4 { (height as f32, width as f32) } else { (width as f32, height as f32) };
    let page = match paper.size {
        Some((short, long)) if wide > tall => (long, short),
        Some(size) => size,
        None => {
            let scale = LONG_SIDE / wide.max(tall);
            (wide * scale + paper.margin * 2., tall * scale + paper.margin * 2.)
        }
    };
    let scale = ((page.0 - paper.margin * 2.) / wide).min((page.1 - paper.margin * 2.) / tall);
    if scale <= 0. {
        return None;
    }
    let (w, h) = (wide * scale, tall * scale);
    let (x, y) = ((page.0 - w) / 2., (page.1 - h) / 2.);
    // Where the unit square of the stored photo lands so that it is seen upright.
    let [a, b, c, d, e, f] = match orientation {
        2 => [-w, 0., 0., h, x + w, y],
        3 => [-w, 0., 0., -h, x + w, y + h],
        4 => [w, 0., 0., -h, x, y + h],
        5 => [0., -h, -w, 0., x + w, y + h],
        6 => [0., -h, w, 0., x, y + h],
        7 => [0., h, w, 0., x, y],
        8 => [0., h, -w, 0., x + w, y],
        _ => [w, 0., 0., h, x, y],
    };
    let image = doc.add_object(image);
    let draw = format!("q {a:.3} {b:.3} {c:.3} {d:.3} {e:.3} {f:.3} cm /Photo Do Q");
    let draw = doc.add_object(Stream::new(dictionary! {}, draw.into_bytes()));
    let tree = doc.new_object_id();
    let only = doc.add_object(dictionary! {
        "Type" => "Page", "Parent" => tree, "MediaBox" => vec![0.into(), 0.into(), page.0.into(), page.1.into()],
        "Resources" => dictionary! { "XObject" => dictionary! { "Photo" => image } }, "Contents" => draw,
    });
    doc.objects.insert(tree, dictionary! { "Type" => "Pages", "Kids" => vec![only.into()], "Count" => 1 }.into());
    let root = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => tree });
    doc.trailer.set("Root", root);
    Some(doc)
}
