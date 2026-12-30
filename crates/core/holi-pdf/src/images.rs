//! Photos and scans inside a document, which are almost all of its weight.
//! Decoding and encoding pixels belongs to whoever calls this.
use crate::walk::hash_bytes;
use crate::{deref, list, name_is, numbers, sub};
use lopdf::content::Content;
use lopdf::{Dictionary, Document, Object, ObjectId, Stream};
use std::collections::{HashMap, HashSet};

pub struct ImageInfo {
    pub id: ObjectId,
    /// Same bytes, same number, whatever the document.
    pub hash: u64,
    pub width: u32,
    pub height: u32,
    pub channels: u8,
    pub weight: usize,
    /// Largest size it is shown at, in points.
    pub shown: (f32, f32),
}
pub enum ImageData {
    Jpeg(Vec<u8>),
    /// Eight bits per channel, no padding.
    Raw(Vec<u8>),
}

type Matrix = [f32; 6];
fn times(a: Matrix, b: Matrix) -> Matrix {
    [
        a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
        a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
        a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
    ]
}

/// Images that can be made smaller without changing how the page is drawn.
pub fn images(doc: &Document) -> Vec<ImageInfo> {
    let mut shown = HashMap::new();
    for page in doc.page_iter() {
        let Ok(dict) = doc.get_dictionary(page) else { continue };
        let empty = Dictionary::new();
        let resources = sub(doc, dict, b"Resources").unwrap_or(&empty);
        look(doc, &doc.get_page_content(page), resources, [1., 0., 0., 1., 0., 0.], &mut shown, &mut HashSet::new());
    }
    let mut found: Vec<ImageInfo> = shown
        .into_iter()
        .filter_map(|(id, shown)| {
            let stream = doc.get_object(id).ok()?.as_stream().ok()?;
            let (width, height, channels) = fit_for_change(doc, stream)?;
            Some(ImageInfo { id, hash: hash_bytes(&stream.content), width, height, channels, weight: stream.content.len(), shown })
        })
        .collect();
    found.sort_by_key(|image| std::cmp::Reverse(image.weight));
    found
}

fn look(doc: &Document, content: &[u8], resources: &Dictionary, start: Matrix, shown: &mut HashMap<ObjectId, (f32, f32)>, inside: &mut HashSet<ObjectId>) {
    let Ok(content) = Content::decode(content) else { return };
    let Some(named) = sub(doc, resources, b"XObject") else { return };
    let mut now = start;
    let mut kept = Vec::new();
    for step in &content.operations {
        match step.operator.as_str() {
            "q" => kept.push(now),
            "Q" => now = kept.pop().unwrap_or(start),
            "cm" => {
                let by: Vec<f32> = step.operands.iter().filter_map(|value| value.as_float().ok()).collect();
                if let Ok(by) = <Matrix>::try_from(by) {
                    now = times(by, now);
                }
            }
            "Do" => {
                let Some(id) = step.operands.first().and_then(|name| name.as_name().ok()).and_then(|name| named.get(name).ok()).and_then(|item| item.as_reference().ok()) else { continue };
                let Some(stream) = doc.get_object(id).ok().and_then(|object| object.as_stream().ok()) else { continue };
                if name_is(&stream.dict, b"Subtype", b"Image") {
                    let size = (now[0].hypot(now[1]), now[2].hypot(now[3]));
                    let most = shown.entry(id).or_insert(size);
                    *most = (most.0.max(size.0), most.1.max(size.1));
                } else if inside.len() < 12 && inside.insert(id) {
                    let own = numbers::<6>(doc, &stream.dict, b"Matrix").unwrap_or([1., 0., 0., 1., 0., 0.]);
                    let inner = sub(doc, &stream.dict, b"Resources").unwrap_or(resources);
                    if let Ok(content) = stream.get_plain_content() {
                        look(doc, &content, inner, times(own, now), shown, inside);
                    }
                    inside.remove(&id);
                }
            }
            _ => {}
        }
    }
}

/// Channels of a plain colour space; the others need care that a JPEG cannot give.
fn channels_of(doc: &Document, space: &Object) -> Option<u8> {
    match deref(doc, space) {
        Object::Name(name) => match name.as_slice() {
            b"DeviceRGB" | b"RGB" => Some(3),
            b"DeviceGray" | b"G" => Some(1),
            _ => None,
        },
        Object::Array(parts) => match deref(doc, parts.first()?).as_name().ok()? {
            b"CalRGB" => Some(3),
            b"CalGray" => Some(1),
            b"ICCBased" => {
                let profile = deref(doc, parts.get(1)?).as_stream().ok()?;
                match deref(doc, profile.dict.get(b"N").ok()?).as_i64().ok()? {
                    3 => Some(3),
                    1 => Some(1),
                    _ => None,
                }
            }
            _ => None,
        },
        _ => None,
    }
}

fn fit_for_change(doc: &Document, stream: &Stream) -> Option<(u32, u32, u8)> {
    let dict = &stream.dict;
    let whole = |key: &[u8]| dict.get(key).ok().and_then(|value| deref(doc, value).as_i64().ok());
    if [&b"Mask"[..], b"Decode", b"SMaskInData", b"Matte"].iter().any(|key| dict.has(key)) || dict.get(b"ImageMask").and_then(Object::as_bool).unwrap_or(false) {
        return None;
    }
    // A see-through edge blended with its background needs the exact pixels.
    if sub(doc, dict, b"SMask").is_some_and(|mask| mask.has(b"Matte")) {
        return None;
    }
    let width = u32::try_from(whole(b"Width")?).ok()?;
    let height = u32::try_from(whole(b"Height")?).ok()?;
    let channels = channels_of(doc, dict.get(b"ColorSpace").ok()?)?;
    let filters = stream.filters().unwrap_or_default();
    match filters.last().copied() {
        Some(b"DCTDecode") => {
            let facts = crate::jpeg_facts(&stream.content);
            // Behind another filter the header cannot be read yet; `image_data` checks again.
            if filters.len() == 1 && facts.is_none_or(|facts| facts.channels != channels) {
                return None;
            }
        }
        Some(b"FlateDecode" | b"LZWDecode" | b"RunLengthDecode") | None if whole(b"BitsPerComponent") == Some(8) => {}
        _ => return None,
    }
    (width > 0 && height > 0 && stream.content.len() > 4096).then_some((width, height, channels))
}

pub fn image_data(doc: &Document, id: ObjectId) -> Option<ImageData> {
    let stream = doc.get_object(id).ok()?.as_stream().ok()?;
    let (width, height, channels) = fit_for_change(doc, stream)?;
    let filters = stream.filters().unwrap_or_default();
    if filters.last() == Some(&&b"DCTDecode"[..]) {
        if filters.len() == 1 {
            return Some(ImageData::Jpeg(stream.content.clone()));
        }
        let mut outer = stream.clone();
        let names: Vec<Object> = filters[..filters.len() - 1].iter().map(|name| Object::Name(name.to_vec())).collect();
        let settings: Vec<Object> = list(doc, &stream.dict, b"DecodeParms").iter().take(names.len()).cloned().collect();
        outer.dict.set("Filter", names);
        outer.dict.remove(b"DecodeParms");
        if !settings.is_empty() {
            outer.dict.set("DecodeParms", settings);
        }
        let bytes = outer.get_plain_content().ok()?;
        return (crate::jpeg_facts(&bytes)?.channels == channels).then_some(ImageData::Jpeg(bytes));
    }
    let mut bytes = stream.get_plain_content().ok()?;
    let size = (width as usize).checked_mul(height as usize)?.checked_mul(channels as usize)?;
    if bytes.len() < size {
        return None;
    }
    bytes.truncate(size);
    Some(ImageData::Raw(bytes))
}

/// Swap an image for a lighter JPEG with the same number of channels.
pub fn replace_image(doc: &mut Document, id: ObjectId, jpeg: Vec<u8>) -> bool {
    let Some(facts) = crate::jpeg_facts(&jpeg) else { return false };
    let known = doc.get_object(id).ok().and_then(|object| object.as_stream().ok()).and_then(|stream| fit_for_change(doc, stream));
    if known.is_none_or(|(_, _, channels)| channels != facts.channels) {
        return false;
    }
    let Ok(Object::Stream(stream)) = doc.get_object_mut(id) else { return false };
    stream.dict.set("Width", i64::from(facts.width));
    stream.dict.set("Height", i64::from(facts.height));
    stream.dict.set("BitsPerComponent", 8);
    stream.dict.set("Filter", "DCTDecode");
    stream.dict.remove(b"DecodeParms");
    stream.set_content(jpeg);
    stream.allows_compression = false;
    true
}
