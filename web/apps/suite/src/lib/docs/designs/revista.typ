#import "base.typ": *
// Magazine: a big light name and headings with character.
#let title(size, weight: 400, body) = text(font: "Fraunces", size: size, weight: weight, body)
#let entry(it) = {
  head({
    title(1.32em, weight: 500, if it.title != "" { it.title } else { it.org })
    v(0.65em, weak: true)
    let under = some(if it.title != "" { it.org } else { "" }, it.place, it.dates)
    text(fill: soft, under.join("  ·  "))
    if it.link.text != "" { if under.len() > 0 [#h(0.4em)·#h(0.4em)]; text(fill: soft, web(it)) }
  })
  points(it)
}
// A long word, such as "Berufserfahrung", shrinks until it fits its column.
#let fitted(size, room, words) = size * calc.min(1, ..words.split(" ").filter(word => word != "").map(word => room / measure(heading(level: 2, title(size, word))).width))
#show: sheet.with("Instrument Sans", (x: 2.1cm, top: 1.9cm, bottom: 1.7cm))
#grid(columns: (1fr, auto), column-gutter: 1.5em, align: bottom,
  {
    go("name", heading(level: 1, title(name-size(4.1em), weight: 300, { set par(leading: 0.22em); text(tracking: -0.035em, data.name) })))
    if data.role != "" { v(1.9em, weak: true); go("role", title(1.5em, text(fill: tone, data.role))) }
  },
  photo(3.1cm, radius: (top: 1.55cm, bottom: 0pt)))
#v(1.6em, weak: true)
#block(width: 100%, inset: (y: 0.75em), stroke: (y: 0.6pt + ink), text(size: 0.95em, row(data.contacts.map(contact), h(1.3em) )))
#for section in data.sections {
  v(1.9em * gap, weak: true)
  grid(columns: (3.3cm, 1fr), column-gutter: 0.7cm,
    context go(section.at, heading(level: 2, title(fitted(1.32em, 3.3cm, section.title), weight: 400, text(fill: tone, style: "normal", section.title)))),
    inside(section, entry, space: 1.35em, languages: tongues.with(columns: 2)))
}
