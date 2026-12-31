#import "base.typ": *
// Block: the name fills a field of color; below, dates run along the edge.
#let on = over(accent)
#let x = 1.9cm
#let entry(it) = {
  head({
    text(font: "Bricolage Grotesque", weight: 700, size: 1.16em, if it.title != "" { it.title } else { it.org })
    v(0.68em, weak: true)
    let under = some(if it.title != "" { it.org } else { "" }, it.place)
    grid(columns: (1fr, auto), column-gutter: 1em,
      { text(weight: 600, under.join(", ")); if it.link.text != "" { if under.len() > 0 [ · ]; text(fill: soft, web(it)) } },
      if it.dates != "" { box(fill: accent.lighten(if tone == ink { 62% } else { 86% }), outset: (y: 0.32em), inset: (x: 0.6em), radius: 1em, text(size: 0.88em, weight: 600, fill: if tone == ink { ink } else { accent.darken(25%) }, it.dates)) })
  })
  points(it)
}
#show: sheet.with("Figtree", (x: x, top: 1.6cm, bottom: 1.6cm))
#block(outset: (x: x, top: 1.6cm), fill: accent, width: 100%, inset: (bottom: 0.85cm), {
  set text(fill: on)
  grid(columns: (1fr, auto), column-gutter: 1.5em, align: horizon,
    {
      go("name", heading(level: 1, text(font: "Bricolage Grotesque", size: name-size(3.7em), weight: 800, tracking: -0.045em, { set par(leading: 0.2em); data.name })))
      if data.role != "" { v(1.75em, weak: true); go("role", text(size: 1.35em, weight: 600, data.role)) }
    },
    photo(3cm))
  v(1.7em, weak: true)
  text(weight: 500, row(data.contacts.map(contact), h(1.5em) ))
})
#for section in data.sections {
  v(1.8em * gap, weak: true)
  block(sticky: true, width: 100%, below: 0.85em * gap, go(section.at, heading(level: 2, text(font: "Bricolage Grotesque", size: 1.55em, weight: 800, tracking: -0.025em, fill: tone, section.title))))
  inside(section, entry, space: 1.35em)
}
