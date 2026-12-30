//! QR decoding for the browser. Kept apart from the generator so a visitor
//! downloads the reader only when a code has to be read or checked.

use wasm_bindgen::prelude::*;

/// Decode a QR code from PNG or JPEG bytes.
#[wasm_bindgen]
pub fn decode_qr_image(image_data: &[u8]) -> Result<String, JsValue> {
    holi_qr::decode_image(image_data)
        .map_err(|error| JsValue::from_str(&format!("Decode failed: {error:?}")))
}
