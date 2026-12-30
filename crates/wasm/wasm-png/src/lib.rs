//! PNG encoding for Holi Image: lossless, or reduced to a palette of up to 256 colours.
use color_quant::NeuQuant;
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

/// Encode RGBA pixels. `colors` of 0 keeps every pixel as it is; 2 to 256 builds a palette.
#[wasm_bindgen]
pub fn encode_png(rgba: &[u8], width: u32, height: u32, colors: u32) -> Result<Vec<u8>, JsError> {
    encode(rgba, width, height, colors as usize).map_err(|error| JsError::new(&error))
}

fn encode(rgba: &[u8], width: u32, height: u32, colors: usize) -> Result<Vec<u8>, String> {
    if width == 0 || height == 0 || rgba.len() != width as usize * height as usize * 4 {
        return Err("The pixels do not match the size".into());
    }
    if let Some((palette, indexes)) = exact(rgba) {
        if colors == 0 || palette.len() <= colors {
            return indexed(&palette, &indexes, width, height);
        }
    }
    if colors == 0 {
        return whole(rgba, width, height, png::Compression::High);
    }
    let (palette, indexes) = reduce(rgba, width as usize, colors.clamp(2, 256));
    let reduced = indexed(&palette, &indexes, width, height)?;
    // Flat drawings can pack better untouched than dithered. A quick try tells, so photos skip the slow one.
    if whole(rgba, width, height, png::Compression::Fast)?.len() > reduced.len() * 2 {
        return Ok(reduced);
    }
    let kept = whole(rgba, width, height, png::Compression::High)?;
    Ok(if reduced.len() < kept.len() { reduced } else { kept })
}

/// The palette of an image that already has 256 colours or fewer.
fn exact(rgba: &[u8]) -> Option<(Vec<[u8; 4]>, Vec<u8>)> {
    let mut seen: HashMap<[u8; 4], u8> = HashMap::new();
    let mut palette = Vec::new();
    let mut indexes = Vec::with_capacity(rgba.len() / 4);
    let mut last = ([0u8; 4], None);
    for pixel in rgba.chunks_exact(4) {
        let color = [pixel[0], pixel[1], pixel[2], pixel[3]];
        if let (known, Some(index)) = last {
            if known == color {
                indexes.push(index);
                continue;
            }
        }
        let index = match seen.get(&color) {
            Some(index) => *index,
            None => {
                if palette.len() == 256 {
                    return None;
                }
                let index = palette.len() as u8;
                palette.push(color);
                seen.insert(color, index);
                index
            }
        };
        last = (color, Some(index));
        indexes.push(index);
    }
    Some((palette, indexes))
}

/// A learned palette, with the rounding error spread over the neighbours.
fn reduce(rgba: &[u8], width: usize, colors: usize) -> (Vec<[u8; 4]>, Vec<u8>) {
    // The learner needs a few hundred samples, so small images are read more densely.
    let step = if rgba.len() < 4 * 200_000 { 1 } else { 10 };
    // It never makes fewer than 64 colours: smaller palettes are cut from the most used ones.
    let net = NeuQuant::new(step, colors.max(64), rgba);
    let mut palette: Vec<[u8; 4]> = net.color_map_rgba().chunks_exact(4).map(|c| [c[0], c[1], c[2], c[3]]).collect();
    if colors < palette.len() {
        let mut uses = vec![0usize; palette.len()];
        for pixel in rgba.chunks_exact(4).step_by(7) {
            uses[net.index_of(pixel)] += 1;
        }
        let mut order: Vec<usize> = (0..palette.len()).collect();
        order.sort_by_key(|at| std::cmp::Reverse(uses[*at]));
        palette = order[..colors].iter().map(|at| palette[*at]).collect();
    }
    let has_clear = rgba.chunks_exact(4).any(|p| p[3] == 0);
    if has_clear {
        *palette.last_mut().expect("a palette is never empty") = [0, 0, 0, 0];
    }

    let mut near: HashMap<u32, u8> = HashMap::new();
    let mut nearest = |color: [i32; 4]| -> u8 {
        // Close colours share an answer: 5 bits a channel keeps the table small.
        let key = color.iter().fold(0u32, |key, c| key << 6 | (*c as u32 >> 2));
        *near.entry(key).or_insert_with(|| {
            let mut best = (i32::MAX, 0);
            for (at, entry) in palette.iter().enumerate() {
                let far: i32 = (0..4).map(|c| (entry[c] as i32 - color[c]).pow(2)).sum();
                if far < best.0 {
                    best = (far, at);
                }
            }
            best.1 as u8
        })
    };
    let mut indexes = Vec::with_capacity(rgba.len() / 4);
    let mut now = vec![[0i32; 4]; width + 2];
    let mut next = vec![[0i32; 4]; width + 2];
    for row in rgba.chunks_exact(width * 4) {
        for (x, pixel) in row.chunks_exact(4).enumerate() {
            if pixel[3] == 0 {
                indexes.push((palette.len() - 1) as u8);
                continue;
            }
            // Three quarters of the error: enough to hide bands without adding much noise.
            let want: [i32; 4] = std::array::from_fn(|c| (pixel[c] as i32 + now[x + 1][c] * 3 / 64).clamp(0, 255));
            let index = nearest(want);
            indexes.push(index);
            for c in 0..4 {
                let error = want[c] - palette[index as usize][c] as i32;
                now[x + 2][c] += error * 7;
                next[x][c] += error * 3;
                next[x + 1][c] += error * 5;
                next[x + 2][c] += error;
            }
        }
        std::mem::swap(&mut now, &mut next);
        next.fill([0; 4]);
    }
    (palette, indexes)
}

fn indexed(palette: &[[u8; 4]], indexes: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    let (depth, bits) = match palette.len() {
        0..=2 => (png::BitDepth::One, 1),
        3..=4 => (png::BitDepth::Two, 2),
        5..=16 => (png::BitDepth::Four, 4),
        _ => (png::BitDepth::Eight, 8),
    };
    let packed: Vec<u8> = if bits == 8 {
        indexes.to_vec()
    } else {
        let per = 8 / bits;
        indexes
            .chunks_exact(width as usize)
            .flat_map(|row| {
                row.chunks(per).map(move |part| {
                    part.iter().enumerate().fold(0u8, |byte, (at, index)| byte | index << (8 - bits * (at + 1)))
                })
            })
            .collect()
    };
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, width, height);
    encoder.set_color(png::ColorType::Indexed);
    encoder.set_depth(depth);
    encoder.set_palette(palette.iter().flat_map(|c| [c[0], c[1], c[2]]).collect::<Vec<u8>>());
    if palette.iter().any(|c| c[3] < 255) {
        encoder.set_trns(palette.iter().map(|c| c[3]).collect::<Vec<u8>>());
    }
    encoder.set_compression(png::Compression::High);
    encoder.set_filter(png::Filter::NoFilter);
    write(encoder, &packed)?;
    Ok(out)
}

fn whole(rgba: &[u8], width: u32, height: u32, effort: png::Compression) -> Result<Vec<u8>, String> {
    let solid = rgba.chunks_exact(4).all(|pixel| pixel[3] == 255);
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, width, height);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(effort);
    encoder.set_filter(png::Filter::Adaptive);
    if solid {
        encoder.set_color(png::ColorType::Rgb);
        let rgb: Vec<u8> = rgba.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
        write(encoder, &rgb)?;
    } else {
        encoder.set_color(png::ColorType::Rgba);
        write(encoder, rgba)?;
    }
    Ok(out)
}

fn write(encoder: png::Encoder<'_, &mut Vec<u8>>, data: &[u8]) -> Result<(), String> {
    let mut writer = encoder.write_header().map_err(|error| error.to_string())?;
    writer.write_image_data(data).map_err(|error| error.to_string())?;
    writer.finish().map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn decode(bytes: &[u8]) -> (Vec<u8>, png::OutputInfo) {
        let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
        decoder.set_transformations(png::Transformations::normalize_to_color8() | png::Transformations::ALPHA);
        let mut reader = decoder.read_info().unwrap();
        let mut pixels = vec![0; reader.output_buffer_size().unwrap()];
        let info = reader.next_frame(&mut pixels).unwrap();
        (pixels, info)
    }
    /// A soft gradient with sensor-like noise on every channel.
    fn photo(width: usize, height: usize) -> Vec<u8> {
        let mut seed = 2_463_534_242u32;
        let mut noise = move || {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            seed as usize % 9
        };
        (0..width * height)
            .flat_map(|at| {
                let (x, y) = (at % width, at / width);
                let light = [x * 240 / width, y * 240 / height, (x + y) * 200 / (width + height)];
                [(light[0] + noise()) as u8, (light[1] + noise()) as u8, (light[2] + noise()) as u8, 255]
            })
            .collect()
    }

    #[test]
    fn lossless_returns_the_same_pixels() {
        let source = photo(97, 61);
        assert_eq!(decode(&encode(&source, 97, 61, 0).unwrap()).0, source);
    }

    #[test]
    fn few_colours_stay_exact_at_every_depth() {
        for count in [2usize, 4, 13, 200] {
            let source: Vec<u8> = (0..33 * 9).flat_map(|at| [(at % count) as u8, 7, 9, if at % count == 0 { 0 } else { 255 }]).collect();
            assert_eq!(decode(&encode(&source, 33, 9, 256).unwrap()).0, source, "{count} colours");
        }
    }

    #[test]
    fn a_palette_is_smaller_and_close() {
        let source = photo(300, 200);
        let small = encode(&source, 300, 200, 256).unwrap();
        let kept = encode(&source, 300, 200, 0).unwrap().len();
        assert!(small.len() < kept / 2, "{} of {kept} bytes", small.len());
        let (pixels, info) = decode(&small);
        assert_eq!((info.width, info.height), (300, 200));
        let error: u64 = pixels.iter().zip(&source).map(|(a, b)| a.abs_diff(*b) as u64).sum();
        assert!(error / (pixels.len() as u64) < 12, "mean error {}", error / pixels.len() as u64);
    }

    #[test]
    fn clear_pixels_stay_clear() {
        let mut source = photo(300, 200);
        source[3] = 0;
        assert_eq!(decode(&encode(&source, 300, 200, 32).unwrap()).0[3], 0);
    }

    #[test]
    fn a_wrong_size_is_refused() {
        assert!(encode(&[0; 8], 3, 1, 0).is_err());
    }
}
