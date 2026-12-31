//! Try the engine on real files:
//! arrange out.pdf [--lock word] [--key word] [--reverse] [--drop-last] file.pdf...
use holi_pdf::{build, save, PagePlan, Source};

fn main() {
    let mut args = std::env::args().skip(1);
    let out = args.next().expect("output");
    let (mut lock, mut key, mut reverse, mut drop_last, mut files) = (None, None, false, false, Vec::new());
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--lock" => lock = args.next(),
            "--key" => key = args.next(),
            "--reverse" => reverse = true,
            "--drop-last" => drop_last = true,
            _ => files.push(arg),
        }
    }
    let sources: Vec<Source> = files
        .iter()
        .map(|file| Source::open(&std::fs::read(file).expect("readable"), key.as_deref()).unwrap_or_else(|trouble| panic!("{file}: {trouble:?}")))
        .collect();
    let mut plan: Vec<PagePlan> = sources
        .iter()
        .enumerate()
        .flat_map(|(source, file)| (0..file.page_count()).map(move |page| PagePlan { source, page, turn: 0, marks: Vec::new(), lines: Vec::new() }))
        .collect();
    if drop_last {
        plan.pop();
    }
    if reverse {
        plan.reverse();
    }
    let all: Vec<&Source> = sources.iter().collect();
    let mut doc = build(&all, &plan, &[]).expect("arranged");
    std::fs::write(out, save(&mut doc, lock.as_deref()).expect("saved")).expect("written");
    println!("{} pages", plan.len());
}
