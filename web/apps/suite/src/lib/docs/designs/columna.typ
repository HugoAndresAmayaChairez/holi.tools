#import "base.typ": *
// Column: what you are on a band of color, what you did beside it.
#let band = 6.5cm
#let on = over(accent)
#let faint = color.mix((on, 78%), (accent, 22%))
#let beside = data.sections.filter(section => section.kind in ("skills", "languages"))
#let main = data.sections.filter(section => section.kind not in ("skills", "languages"))
#let entry(it) = {
  head({
    text(weight: 700, size: 1.08em, if it.title != "" { it.title } else { it.org })
    let under = some(if it.title != "" { it.org } else { "" }, it.place)
    v(0.6em, weak: true)
    grid(columns: (1fr, auto), column-gutter: 1em,
      { text(weight: 500, under.join(", ")); if it.link.text != "" { if under.len() > 0 [ · ]; text(fill: soft, web(it)) } },
      text(fill: soft, it.dates))
  })
  points(it)
}
#let label(section, fill: ink) = block(sticky: true, below: 0.85em * gap, go(section.at, heading(level: 2, text(size: 1.22em, weight: 800, tracking: -0.01em, fill: fill, section.title))))
#show: sheet.with("Figtree", (left: 1.7cm, right: 1.7cm, top: 1.7cm, bottom: 1.6cm),
  background: place(right + top, rect(width: band, height: 100%, fill: accent)))
#grid(columns: (1fr, band - 1.7cm - 0.75cm), column-gutter: 0.75cm + 0.8cm,
  {
    go("name", heading(level: 1, text(size: name-size(2.9em), weight: 800, tracking: -0.035em, { set par(leading: 0.3em); data.name })))
    if data.role != "" { v(1.6em, weak: true); go("role", text(size: 1.25em, weight: 500, fill: soft, data.role)) }
    for section in main {
      v(1.8em * gap, weak: true)
      label(section)
      inside(section, entry, space: 1.3em)
    }
  },
  {
    set text(fill: on)
    set par(spacing: 0.7em)
    if data.photo { photo(band - 1.7cm - 0.75cm, radius: 0.5cm); v(1.6em, weak: true) }
    for item in data.contacts { block(contact-in(item)) }
    for section in beside {
      v(2em * gap, weak: true)
      label(section, fill: on)
      if section.kind == "skills" {
        go(section.at, for group in section.groups {
          if group.name != "" { block(sticky: true, above: 1em * gap, below: 0.7em, text(weight: 700, size: 0.95em, fill: faint, group.name)) }
          for item in group.items { block(spacing: 0.65em, item) }
        })
      } else {
        for it in section.entries { block(spacing: 0.75em * gap, go(it.at, { text(weight: 700, it.title); if it.org != "" { linebreak(); text(fill: faint, it.org) } })) }
      }
    }
  })
