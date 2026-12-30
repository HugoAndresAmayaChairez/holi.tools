use lopdf::{Dictionary, Document, Object, ObjectId};
use std::collections::HashMap;

/// Visit every reference inside a value, however deep. Direct nesting is
/// bounded by the parser, so recursion is safe here.
pub fn each_ref(object: &mut Object, action: &mut impl FnMut(ObjectId) -> Object) {
    match object {
        Object::Reference(id) => *object = action(*id),
        Object::Array(items) => items.iter_mut().for_each(|item| each_ref(item, action)),
        Object::Dictionary(dict) => dict_refs(dict, action),
        Object::Stream(stream) => dict_refs(&mut stream.dict, action),
        _ => {}
    }
}
fn dict_refs(dict: &mut Dictionary, action: &mut impl FnMut(ObjectId) -> Object) {
    dict.iter_mut().for_each(|(_, value)| each_ref(value, action));
}

/// A reference to something that is gone could point at another object once
/// they are renumbered, so it becomes an explicit nothing.
pub fn clear_dangling(doc: &mut Document) {
    let mut objects = std::mem::take(&mut doc.objects);
    let alive: std::collections::HashSet<ObjectId> = objects.keys().copied().collect();
    let mut keep = |id| if alive.contains(&id) { Object::Reference(id) } else { Object::Null };
    objects.values_mut().for_each(|object| each_ref(object, &mut keep));
    dict_refs(&mut doc.trailer, &mut keep);
    doc.objects = objects;
}

/// Files joined from one origin repeat fonts, logos and profiles: keep one of each.
pub fn share_twins(doc: &mut Document) {
    for _ in 0..4 {
        let mut first: HashMap<u64, Vec<ObjectId>> = HashMap::new();
        let mut twin: HashMap<ObjectId, ObjectId> = HashMap::new();
        for (id, object) in &doc.objects {
            let shareable = match object {
                Object::Stream(_) => true,
                Object::Dictionary(dict) => dict
                    .get_type()
                    .is_ok_and(|kind| matches!(kind, b"Font" | b"FontDescriptor" | b"ExtGState")),
                Object::Array(items) => items.len() > 8,
                _ => false,
            };
            if !shareable {
                continue;
            }
            let same = first.entry(sign(object)).or_default();
            match same.iter().find(|other| equal(&doc.objects[other], object)) {
                Some(other) => {
                    twin.insert(*id, *other);
                }
                None => same.push(*id),
            }
        }
        if twin.is_empty() {
            return;
        }
        for id in twin.keys() {
            doc.objects.remove(id);
        }
        let mut swap = |id| Object::Reference(*twin.get(&id).unwrap_or(&id));
        doc.objects.values_mut().for_each(|object| each_ref(object, &mut swap));
        dict_refs(&mut doc.trailer, &mut swap);
    }
}

fn equal(one: &Object, other: &Object) -> bool {
    match (one, other) {
        (Object::Stream(one), Object::Stream(other)) => one.dict == other.dict && one.content == other.content,
        _ => one == other,
    }
}

pub fn hash_bytes(bytes: &[u8]) -> u64 {
    use std::hash::Hasher;
    #[allow(deprecated)]
    let mut hasher = std::hash::SipHasher::new();
    hasher.write(bytes);
    hasher.finish()
}
fn sign(object: &Object) -> u64 {
    match object {
        Object::Stream(stream) => hash_bytes(&stream.content),
        other => hash_bytes(format!("{other:?}").as_bytes()),
    }
}
