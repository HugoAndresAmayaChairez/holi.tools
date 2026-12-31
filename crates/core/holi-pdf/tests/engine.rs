use holi_pdf::*;
use lopdf::{dictionary, Dictionary, Object, ObjectId, Stream};

/// A document whose pages say `name 1`, `name 2`… with a bookmark, a named
/// destination and a form field on each one.
fn sample(name: &str, pages: usize) -> Vec<u8> {
    let mut doc = Document::with_version("1.7");
    let tree = doc.new_object_id();
    let ids: Vec<ObjectId> = (0..pages).map(|_| doc.new_object_id()).collect();
    let (outline, mut fields, mut names) = (doc.new_object_id(), Vec::new(), Vec::new());
    let marks: Vec<ObjectId> = ids.iter().map(|_| doc.new_object_id()).collect();
    for (at, id) in ids.iter().enumerate() {
        let text = doc.add_object(Stream::new(dictionary! {}, format!("BT ({name} {}) Tj ET", at + 1).into_bytes()));
        let field = doc.add_object(dictionary! { "Type" => "Annot", "Subtype" => "Widget", "FT" => "Tx", "T" => Object::string_literal(format!("field{at}")), "V" => Object::string_literal(format!("secret {name} {}", at + 1)), "P" => *id });
        let link = doc.add_object(dictionary! { "Type" => "Annot", "Subtype" => "Link", "A" => dictionary! { "S" => "GoTo", "D" => Object::string_literal("last") } });
        fields.push(Object::Reference(field));
        doc.objects.insert(*id, dictionary! { "Type" => "Page", "Parent" => tree, "Contents" => text, "Annots" => vec![field.into(), link.into()] }.into());
        names = vec![Object::string_literal("last"), vec![Object::Reference(*id), "Fit".into()].into()];
        let mut mark = dictionary! { "Title" => Object::string_literal(format!("{name} {}", at + 1)), "Parent" => outline, "Dest" => vec![Object::Reference(*id), "Fit".into()] };
        if let Some(next) = marks.get(at + 1) {
            mark.set("Next", *next);
        }
        doc.objects.insert(marks[at], mark.into());
    }
    doc.objects.insert(outline, dictionary! { "First" => marks[0], "Last" => marks[pages - 1], "Count" => pages as i64 }.into());
    // The size is inherited, as many programs write it.
    doc.objects.insert(tree, dictionary! { "Type" => "Pages", "Count" => pages as i64, "MediaBox" => vec![0.into(), 0.into(), 200.into(), 100.into()], "Kids" => ids.iter().map(|id| Object::Reference(*id)).collect::<Vec<_>>() }.into());
    let root = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => tree, "Outlines" => outline, "AcroForm" => dictionary! { "Fields" => fields }, "Names" => dictionary! { "Dests" => dictionary! { "Names" => names } } });
    doc.trailer.set("Root", root);
    let mut out = Vec::new();
    doc.save_to(&mut out).unwrap();
    out
}
fn open(bytes: &[u8]) -> Source {
    Source::open(bytes, None).unwrap_or_else(|trouble| panic!("{trouble:?}"))
}
fn step(source: usize, page: usize) -> PagePlan {
    PagePlan { source, page, turn: 0, marks: Vec::new(), lines: Vec::new() }
}
fn finish(sources: &[&Source], plan: &[PagePlan]) -> Document {
    let bytes = save(&mut build(sources, plan, &[]).unwrap_or_else(|trouble| panic!("{trouble:?}")), None).unwrap();
    Document::load_mem(&bytes).unwrap()
}
fn texts(doc: &Document) -> Vec<String> {
    doc.page_iter()
        .map(|page| {
            let text = String::from_utf8(doc.get_page_content(page)).unwrap();
            text[text.find('(').unwrap() + 1..text.find(')').unwrap()].to_owned()
        })
        .collect()
}
fn everything(doc: &Document) -> String {
    doc.objects
        .values()
        .map(|object| match object {
            Object::Stream(stream) => String::from_utf8_lossy(&stream.get_plain_content().unwrap_or_default()).into_owned(),
            other => format!("{other:?}"),
        })
        .collect()
}
fn dict<'a>(doc: &'a Document, from: &'a Dictionary, key: &[u8]) -> &'a Dictionary {
    from.get_deref(key, doc).unwrap().as_dict().unwrap()
}

#[test]
fn joins_and_orders_pages() {
    let (one, two) = (open(&sample("one", 2)), open(&sample("two", 3)));
    let doc = finish(&[&one, &two], &[step(1, 2), step(0, 1), step(1, 0), step(0, 1)]);
    assert_eq!(texts(&doc), ["two 3", "one 2", "two 1", "one 2"]);
    for page in doc.page_iter() {
        assert!(doc.get_dictionary(page).unwrap().has(b"MediaBox"));
    }
}

#[test]
fn removed_pages_leave_nothing_behind() {
    let one = open(&sample("one", 3));
    let two = open(&sample("two", 3));
    for doc in [finish(&[&one], &[step(0, 0)]), finish(&[&two, &one], &[step(0, 1), step(1, 0)])] {
        let all = everything(&doc);
        for gone in ["one 2", "one 3", "two 1", "two 3"] {
            assert!(!all.contains(gone), "{gone}");
        }
        assert!(all.contains("one 1"));
    }
}

#[test]
fn bookmarks_and_links_follow_their_page() {
    let (one, two) = (open(&sample("one", 2)), open(&sample("two", 2)));
    let doc = finish(&[&one, &two], &[step(0, 1), step(1, 1), step(1, 0)]);
    let pages: Vec<ObjectId> = doc.page_iter().collect();
    let outline = dict(&doc, doc.catalog().unwrap(), b"Outlines");
    let mut next = outline.get(b"First").ok();
    let mut found = Vec::new();
    while let Some(item) = next {
        let item = doc.get_dictionary(item.as_reference().unwrap()).unwrap();
        let page = item.get_deref(b"Dest", &doc).unwrap().as_array().unwrap()[0].as_reference().unwrap();
        found.push((String::from_utf8(item.get(b"Title").unwrap().as_str().unwrap().to_vec()).unwrap(), pages.iter().position(|id| *id == page).unwrap()));
        next = item.get(b"Next").ok();
    }
    assert_eq!(found, [("one 2".into(), 0), ("two 1".into(), 2), ("two 2".into(), 1)]);
    // The link of the second file used a name that only that file knew.
    let link = doc.get_page_annotations(pages[2]).unwrap().into_iter().find(|item| item.has(b"A")).unwrap();
    assert_eq!(dict(&doc, link, b"A").get(b"D").unwrap().as_array().unwrap()[0].as_reference().unwrap(), pages[1]);
}

#[test]
fn form_fields_keep_their_own_value() {
    let (one, two) = (open(&sample("one", 2)), open(&sample("two", 1)));
    let doc = finish(&[&one, &two], &[step(0, 0), step(1, 0)]);
    let form = dict(&doc, doc.catalog().unwrap(), b"AcroForm");
    let names: Vec<_> = form.get(b"Fields").unwrap().as_array().unwrap().iter()
        .map(|field| String::from_utf8(doc.get_dictionary(field.as_reference().unwrap()).unwrap().get(b"T").unwrap().as_str().unwrap().to_vec()).unwrap())
        .collect();
    assert_eq!(names, ["field0", "field0_2"]);
}

#[test]
fn password_is_needed_and_checked() {
    let one = open(&sample("one", 1));
    let bytes = save(&mut build(&[&one], &[step(0, 0)], &[]).unwrap_or_else(|_| panic!()), Some("contraseña 1")).unwrap();
    assert!(!String::from_utf8_lossy(&bytes).contains("one 1"));
    assert_eq!(Source::open(&bytes, None).err(), Some(Trouble::Locked));
    assert_eq!(Source::open(&bytes, Some("no")).err(), Some(Trouble::WrongPassword));
    let back = Source::open(&bytes, Some("contraseña 1")).unwrap_or_else(|_| panic!());
    assert!(back.was_locked);
    let free = finish(&[&back], &[step(0, 0)]);
    assert!(!free.was_encrypted());
    assert_eq!(texts(&free), ["one 1"]);
    assert_eq!(Source::open(b"hello", None).err(), Some(Trouble::Broken));
}

#[test]
fn a_mark_lands_where_it_was_put() {
    let one = open(&sample("one", 1));
    let picture = Picture { width: 1, height: 1, rgba: vec![0, 0, 0, 128] };
    // A quarter of the page, at its top left corner as it is seen; the page is 200 by 100.
    let expected = [(0, "100.0000 0.0000 0.0000 50.0000 0.0000 50.0000"), (90, "0.0000 50.0000 -100.0000 0.0000 100.0000 0.0000"), (180, "-100.0000 0.0000 0.0000 -50.0000 200.0000 50.0000"), (270, "0.0000 -50.0000 100.0000 0.0000 100.0000 100.0000")];
    for (turn, matrix) in expected {
        let mark = Mark { picture: 0, turn, x: 0., y: 0., width: 0.5, height: 0.5 };
        let doc = build(&[&one], &[PagePlan { source: 0, page: 0, turn, marks: vec![mark], lines: Vec::new() }], std::slice::from_ref(&picture)).unwrap_or_else(|_| panic!());
        let page = doc.page_iter().next().unwrap();
        let text = String::from_utf8(doc.get_page_content(page)).unwrap();
        assert!(text.contains(matrix), "{turn}: {text}");
        assert_eq!(doc.get_dictionary(page).unwrap().get(b"Rotate").unwrap().as_i64().unwrap(), turn);
    }
}

#[test]
fn photos_keep_their_shape_and_lose_their_secrets() {
    let photo = Photo::Rgb { width: 4, height: 2, bytes: vec![9; 24] };
    let doc = photo_page(photo, Paper { size: Some((612., 792.)), margin: 36. }).unwrap();
    let page = doc.get_dictionary(doc.page_iter().next().unwrap()).unwrap().clone();
    // A wide photo gets a wide sheet.
    assert_eq!(page.get(b"MediaBox").unwrap().as_array().unwrap()[2].as_float().unwrap(), 792.);

    let mut jpeg = vec![0xff, 0xd8, 0xff, 0xe1, 0, 36];
    jpeg.extend(b"Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0GPS!00");
    jpeg.extend([0xff, 0xc0, 0, 17, 8, 0, 20, 0, 40, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xda, 0, 2, 7, 7, 0xff, 0xd9]);
    assert_eq!(jpeg_facts(&jpeg), Some(JpegFacts { width: 40, height: 20, channels: 3, orientation: 6 }));
    let mut doc = photo_page(Photo::Jpeg(&jpeg), Paper { size: None, margin: 0. }).unwrap();
    let page = doc.get_dictionary(doc.page_iter().next().unwrap()).unwrap().clone();
    let side = |at: usize| page.get(b"MediaBox").unwrap().as_array().unwrap()[at].as_float().unwrap();
    assert_eq!((side(2), side(3)), (396., 792.));
    let bytes = save(&mut doc, None).unwrap();
    assert!(!bytes.windows(4).any(|part| part == b"GPS!"));
}

#[test]
fn shared_lists_keep_only_what_the_pages_draw() {
    let mut doc = Document::with_version("1.7");
    let tree = doc.new_object_id();
    let image = |doc: &mut Document, text: &str| doc.add_object(Stream::new(dictionary! { "Type" => "XObject", "Subtype" => "Image", "Width" => 1, "Height" => 1, "BitsPerComponent" => 8, "ColorSpace" => "DeviceGray" }, text.into()));
    let (one, two, three, mask) = (image(&mut doc, "photo-one"), image(&mut doc, "photo-two"), image(&mut doc, "photo-three"), image(&mut doc, "photo-mask"));
    let shared = doc.new_object_id();
    // A form without a list looks names up in the page; the other points at the shared list.
    let bare = doc.add_object(Stream::new(dictionary! { "Subtype" => "Form" }, b"/Im#31 Do".to_vec()));
    let form = doc.add_object(Stream::new(dictionary! { "Subtype" => "Form", "Resources" => shared }, b"q /Bare Do Q".to_vec()));
    let group = doc.add_object(Stream::new(dictionary! { "Subtype" => "Form", "Resources" => dictionary! { "XObject" => dictionary! { "M" => mask, "N" => two } } }, b"/M Do".to_vec()));
    let state = dictionary! { "Type" => "ExtGState", "SMask" => dictionary! { "Type" => "Mask", "S" => "Luminosity", "G" => group } };
    doc.objects.insert(shared, dictionary! { "XObject" => dictionary! { "Im1" => one, "Im2" => two, "Im3" => three, "Form" => form, "Bare" => bare }, "ExtGState" => dictionary! { "G1" => state } }.into());
    let kids: Vec<Object> = ["/G1 gs /Form Do", "/Im2 Do", "/Im3 Do"]
        .iter()
        .map(|draw| {
            let text = doc.add_object(Stream::new(dictionary! {}, draw.as_bytes().to_vec()));
            doc.add_object(dictionary! { "Type" => "Page", "Parent" => tree, "Contents" => text }).into()
        })
        .collect();
    doc.objects.insert(tree, dictionary! { "Type" => "Pages", "Count" => 3, "Kids" => kids, "Resources" => shared, "MediaBox" => vec![0.into(), 0.into(), 9.into(), 9.into()] }.into());
    let root = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => tree });
    doc.trailer.set("Root", root);
    let mut bytes = Vec::new();
    doc.save_to(&mut bytes).unwrap();
    let (mine, other) = (open(&bytes), open(&sample("other", 1)));
    for out in [finish(&[&mine], &[step(0, 0)]), finish(&[&other, &mine], &[step(0, 0), step(1, 0)])] {
        let all = everything(&out);
        assert!(all.contains("photo-one") && all.contains("photo-mask") && all.contains("/Bare Do"));
        assert!(!all.contains("photo-two") && !all.contains("photo-three"));
    }
    let whole = everything(&finish(&[&mine], &[step(0, 2), step(0, 1), step(0, 0)]));
    assert!(["one", "two", "three", "mask"].iter().all(|name| whole.contains(&format!("photo-{name}"))));
}

#[test]
fn nothing_after_a_photo_comes_along() {
    let mut jpeg = vec![0xff, 0xd8, 0xff, 0xc2, 0, 11, 8, 0, 2, 0, 3, 1, 1, 0x11, 0];
    jpeg.extend([0xff, 0xda, 0, 3, 1, 7, 0xff, 0, 0xff, 0xd0, 8]);
    jpeg.extend([0xff, 0xe1, 0, 8]);
    jpeg.extend(b"HIDDEN");
    jpeg.extend([0xff, 0xda, 0, 3, 1, 9, 0xff, 0xd9]);
    let good = jpeg.len();
    jpeg.extend(b"ftypmp42 SECRET VIDEO");
    let paper = Paper { size: None, margin: 0. };
    let doc = photo_page(Photo::Jpeg(&jpeg), paper).unwrap();
    let kept = doc.objects.values().filter_map(|object| object.as_stream().ok()).find(|stream| stream.dict.has(b"Width")).unwrap();
    assert_eq!(kept.content.len(), good - 10);
    assert!(kept.content.ends_with(&[1, 9, 0xff, 0xd9]));
}

#[test]
fn a_repeated_page_keeps_its_answers() {
    let mut doc = Document::load_mem(&sample("one", 1)).unwrap();
    let look = doc.add_object(Stream::new(dictionary! { "Subtype" => "Form", "BBox" => vec![0.into(), 0.into(), 9.into(), 9.into()] }, b"(my answer) Tj".to_vec()));
    for object in doc.objects.values_mut() {
        if let Ok(field) = object.as_dict_mut() {
            if field.has(b"FT") {
                field.set("AP", dictionary! { "N" => look });
                field.set("Rect", vec![0.into(), 0.into(), 9.into(), 9.into()]);
            }
        }
    }
    let mut bytes = Vec::new();
    doc.save_to(&mut bytes).unwrap();
    let one = open(&bytes);
    let out = finish(&[&one], &[step(0, 0), step(0, 0)]);
    let last = out.page_iter().last().unwrap();
    let notes = out.get_dictionary(last).unwrap().get_deref(b"Annots", &out).unwrap().as_array().unwrap();
    let stamp = notes[0].as_dict().unwrap();
    assert_eq!(stamp.get(b"Subtype").unwrap().as_name().unwrap(), b"Stamp");
    assert!(!stamp.has(b"T") && dict(&out, stamp, b"AP").has(b"N"));
}

#[test]
fn a_line_is_written_where_it_was_put() {
    let one = open(&sample("one", 1));
    // Ends at the bottom right corner as it is seen; "Año " is 2057 thousandths wide.
    let expected = [(0, "1.00000 0.00000 -0.00000 1.00000 179.430 0.000"), (90, "0.00000 1.00000"), (270, "0.00000 -1.00000 1.00000")];
    for (turn, matrix) in expected {
        let line = Line { text: "Año 日".into(), turn, x: 1., y: 1., size: 10., anchor: 1., alpha: 0.5, ..Default::default() };
        let doc = build(&[&one], &[PagePlan { source: 0, page: 0, turn, marks: Vec::new(), lines: vec![line] }], &[]).unwrap_or_else(|_| panic!());
        let text = String::from_utf8(doc.get_page_content(doc.page_iter().next().unwrap())).unwrap();
        assert!(text.contains(matrix), "{turn}: {text}");
        assert!(text.contains("<41f16f20>"), "{text}");
    }
}

#[test]
fn a_picture_on_every_page_is_stored_once() {
    let one = open(&sample("one", 5));
    let picture = Picture { width: 1, height: 1, rgba: vec![0, 0, 0, 128] };
    let plan: Vec<PagePlan> = (0..5).map(|page| PagePlan { marks: vec![Mark { picture: 0, turn: 0, x: 0., y: 0., width: 1., height: 1. }], ..step(0, page) }).collect();
    let doc = build(&[&one], &plan, &[picture]).unwrap_or_else(|_| panic!());
    assert_eq!(doc.objects.values().filter(|object| object.as_stream().is_ok_and(|stream| stream.dict.has(b"SMask"))).count(), 1);
}

#[test]
fn a_scrubbed_file_says_nothing_about_itself() {
    let mut doc = Document::load_mem(&sample("one", 2)).unwrap();
    let info = doc.add_object(dictionary! { "Title" => Object::string_literal("private title") });
    doc.trailer.set("Info", info);
    let note = doc.add_object(dictionary! { "Type" => "Annot", "Subtype" => "Highlight", "Contents" => Object::string_literal("private note") });
    let page = doc.page_iter().next().unwrap();
    doc.get_dictionary_mut(page).unwrap().set("Annots", vec![Object::Reference(note)]);
    let file = doc.add_object(Stream::new(dictionary! {}, b"private file".to_vec()));
    doc.catalog_mut().unwrap().set("AF", vec![Object::Reference(file)]);
    let mut bytes = Vec::new();
    doc.save_to(&mut bytes).unwrap();
    let mut out = build(&[&open(&bytes)], &[step(0, 0), step(0, 1)], &[]).unwrap_or_else(|_| panic!());
    scrub(&mut out);
    let left = everything(&out) + &format!("{:?}", out.trailer);
    assert!(!left.contains("private"));
    assert!(!left.contains("Title"));
    assert_eq!(texts(&out), ["one 1", "one 2"]);
}
