#import "base.typ": *
// Clear: one column, a generous name and a thin mark of color.
#let entry(it) = {
  head({
    grid(columns: (1fr, auto), column-gutter: 1.5em,
      text(weight: 650, size: 1.06em, if it.title != "" { it.title } else { it.org }),
      text(fill: soft, size: 0.94em, it.dates))
    let under = some(if it.title != "" { it.org } else { "" }, it.place)
    if under.len() > 0 or it.link.text != "" {
      v(0.62em, weak: true)
      text(fill: tone, weight: 500, under.join("  ·  "))
      if it.link.text != "" { if under.len() > 0 [#h(0.4em)·#h(0.4em)]; text(fill: soft, web(it)) }
    }
  })
  points(it)
}
#show: sheet.with("Onest", (x: 2cm, top: 1.75cm, bottom: 1.6cm))
#grid(columns: (1fr, auto), column-gutter: 1.5em, align: horizon,
  {
    go("name", heading(level: 1, text(size: name-size(2.7em), weight: 750, tracking: -0.035em, data.name)))
    if data.role != "" { v(1.5em, weak: true); go("role", text(size: 1.25em, fill: tone, weight: 550, data.role)) }
    v(1.25em, weak: true)
    set text(fill: soft, size: 0.96em)
    row(data.contacts.map(contact), h(0.65em) + text(fill: hair.darken(15%), "|") + h(0.65em))
  },
  photo(2.7cm, radius: 0.45cm))
#for section in data.sections {
  v(1.75em * gap, weak: true)
  block(sticky: true, width: 100%, below: 0.95em * gap, go(section.at, stack(dir: ttb, spacing: 0.5em,
    heading(level: 2, text(size: 1.16em, weight: 750, tracking: -0.01em, section.title)),
    grid(columns: (2.4em, 1fr), line(length: 100%, stroke: 2pt + accent), line(length: 100%, stroke: 0.6pt + hair)))))
  inside(section, entry, space: 1.35em)
}
