#import "base.typ": *
// Swiss: a wide margin for names and dates, and everything hangs from one line.
#let side = 3.55cm
#let entry(it) = grid(columns: (side, 1fr), column-gutter: 0.75cm,
  text(fill: soft, size: 0.92em, it.dates),
  {
    head({
      text(weight: 700, some(it.title, it.org).at(0, default: ""))
      if it.title != "" and it.org != "" { text(weight: 400, ", " + it.org) }
      let under = some(it.place)
      if under.len() > 0 or it.link.text != "" {
        v(0.62em, weak: true)
        text(fill: soft, under.join())
        if it.link.text != "" { if under.len() > 0 [ · ]; text(fill: soft, web(it)) }
      }
    })
    points(it)
  })
#show: sheet.with("Archivo", (x: 1.8cm, top: 1.6cm, bottom: 1.6cm))
#set list(marker: text(fill: tone, "–"))
#block(width: 100%, height: 5pt, fill: accent)
#v(1.1em, weak: true)
#grid(columns: (side, 1fr), column-gutter: 0.75cm,
  photo(side, radius: 0pt),
  {
    go("name", heading(level: 1, text(size: name-size(3.3em), weight: 800, tracking: -0.045em, { set par(leading: 0.32em); data.name })))
    if data.role != "" { v(1.75em, weak: true); go("role", text(size: 1.3em, weight: 500, fill: tone, data.role)) }
    v(1.5em, weak: true)
    set text(fill: soft)
    grid(columns: (auto, auto), column-gutter: 2em, row-gutter: 0.7em, ..data.contacts.map(contact))
  })
#for section in data.sections {
  v(1.9em * gap, weak: true)
  let name = go(section.at, heading(level: 2, text(size: 1em, weight: 800, fill: tone, section.title)))
  block(sticky: true, width: 100%, below: 0.65em, line(length: 100%, stroke: 0.9pt + ink))
  if section.kind == "entries" {
    block(sticky: true, below: 0.95em * gap, name)
    inside(section, entry, space: 1.3em)
  } else {
    grid(columns: (side, 1fr), column-gutter: 0.75cm, name, inside(section, entry))
  }
}
