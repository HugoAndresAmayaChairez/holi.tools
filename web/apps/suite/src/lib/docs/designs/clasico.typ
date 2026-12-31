#import "base.typ": *
// Classic: centered, serif and quiet, as law firms and universities expect.
#let entry(it) = {
  head(grid(columns: (1fr, auto), column-gutter: 1.5em, row-gutter: 0.6em, align: (left, right),
    text(weight: 700, if it.org != "" { it.org } else { it.title }), text(it.dates),
    ..if (it.org != "" and it.title != "") or it.place != "" or it.link.text != "" {
      (emph(if it.org != "" { it.title } else { web(it) }), emph(some(it.place, if it.org != "" { it.link.text } else { "" }).join(", ")))
    }))
  points(it)
}
#show: sheet.with("EB Garamond", (x: 2.2cm, top: 1.8cm, bottom: 1.7cm), leading: 0.6em)
// Garamond looks smaller than the others at the same size.
#set text(size: 1.13em)
#align(center, {
  if data.photo { photo(2.6cm); v(0.9em, weak: true) }
  go("name", heading(level: 1, text(size: name-size(2.5em), weight: 500, tracking: 0.01em, data.name)))
  if data.role != "" { v(1.35em, weak: true); go("role", text(size: 1.15em, style: "italic", fill: tone, data.role)) }
  v(1.15em, weak: true)
  row(data.contacts.map(contact), h(0.5em) + text(fill: tone, "•") + h(0.5em))
})
#for section in data.sections {
  v(1.45em * gap, weak: true)
  block(sticky: true, width: 100%, below: 0.75em * gap, go(section.at, stack(dir: ttb, spacing: 0.4em,
    heading(level: 2, text(size: 0.94em, weight: 600, tracking: 0.12em, fill: tone, upper(section.title))),
    line(length: 100%, stroke: 0.5pt + tone))))
  inside(section, entry, space: 1em, languages: section => par(section.entries.map(it => go(it.at, box({ text(weight: 600, it.title); if it.org != "" [ (#it.org)] }))).join(", ")))
}
