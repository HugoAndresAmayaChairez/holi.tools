use lopdf::encryption::crypt_filters::{Aes256CryptFilter, CryptFilter};
use lopdf::{Document, EncryptionState, EncryptionVersion, Error, Object, Permissions, SaveOptions, StringFormat};
use std::collections::BTreeMap;
use std::sync::Arc;

fn random<const N: usize>() -> Result<[u8; N], Error> {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).map_err(|_| Error::Unimplemented("random numbers"))?;
    Ok(bytes)
}

/// Write the document as small as it gets without losing anything. A password
/// locks it with AES-256, and nothing is written if that fails.
pub fn save(doc: &mut Document, password: Option<&str>) -> Result<Vec<u8>, Error> {
    doc.trailer.remove(b"Prev");
    doc.trailer.remove(b"XRefStm");
    doc.renumber_objects();
    for object in doc.objects.values_mut() {
        if let Object::Stream(stream) = object {
            if stream.allows_compression && !stream.dict.has(b"Filter") {
                let _ = stream.compress();
            }
        }
    }
    let id = Object::String(random::<16>()?.to_vec(), StringFormat::Hexadecimal);
    doc.trailer.set("ID", vec![id.clone(), id]);
    if doc.version.as_str() < "1.5" {
        doc.version = "1.5".into();
    }
    let mut out = Vec::new();
    if let Some(password) = password {
        let key = random::<32>()?;
        let owner: String = random::<16>()?.iter().map(|byte| format!("{byte:02x}")).collect();
        let filter: Arc<dyn CryptFilter> = Arc::new(Aes256CryptFilter);
        let state = EncryptionState::try_from(EncryptionVersion::V5 {
            encrypt_metadata: true,
            crypt_filters: BTreeMap::from([(b"StdCF".to_vec(), filter)]),
            file_encryption_key: &key,
            stream_filter: b"StdCF".to_vec(),
            string_filter: b"StdCF".to_vec(),
            owner_password: &owner,
            user_password: password,
            permissions: Permissions::all(),
        })?;
        doc.version = "2.0".into();
        doc.encrypt(&state)?;
        doc.save_with_options(&mut out, SaveOptions::builder().use_xref_streams(true).build())?;
    } else {
        doc.save_with_options(&mut out, SaveOptions::builder().use_xref_streams(true).use_object_streams(true).compression_level(9).build())?;
    }
    Ok(out)
}
