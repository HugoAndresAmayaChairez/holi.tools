// What every design shares. The words come from data.json and are never run as code.
#let data = json("data.json")
#let ink = rgb("#1b1a20")
#let soft = rgb("#5a5764")
#let hair = rgb("#d5d2dc")
#let accent = rgb(data.color)
#let pt1 = data.size * 1pt
#let gap = data.gap

// Black or white, whichever reads better on a color.
#let over(color) = {
  let (l, ..) = oklab(color).components()
  if l > 72% { ink } else { white }
}
// The same color when it has to be read on white. A light one gives way to ink.
#let tone = {
  let (l, ..) = oklab(accent).components()
  if l > 72% { ink } else if l > 60% { accent.darken(22%) } else { accent }
}
// In the preview, each piece leads to the field it came from.
#let go(at, body) = if data.preview { link("#" + at, body) } else { body }
// Spanish repeats the hyphen of a divided word, which would spoil an address.
#let contact(item) = text(lang: "en", if data.preview { go(item.at, item.text) } else if item.url != "" { link(item.url, item.text) } else { item.text })
// The same in a narrow column: an address only breaks after a slash, and shrinks before it is cut.
#let contact-in(item) = layout(area => {
  let bits = item.text.split("/")
  let bits = bits.enumerate().map(((i, bit)) => if i + 1 < bits.len() { bit + "/" } else { bit })
  let fits = if item.kind == "place" { 1 } else { calc.clamp(area.width / calc.max(1pt, ..bits.map(bit => measure(bit).width)), 0.6, 1) }
  contact((..item, text: if item.kind == "place" { item.text } else { text(size: fits * 1em, bits.map(box).join()) }))
})
// A long name gets smaller letters instead of taking half the page.
#let name-size(size) = size * calc.clamp(34 / calc.max(1, data.name.clusters().len()), 0.6, 1)
#let web(item) = if data.preview or item.link.url == "" { item.link.text } else { link(item.link.url, item.link.text) }
// Pieces that never break in the middle. A separator is only drawn between two on the same line.
#let row(items, sep) = layout(area => {
  let lines = ((),)
  for item in items.map(box) {
    let tried = lines.last() + (item,)
    if lines.last().len() > 0 and measure(tried.join(sep)).width > area.width { lines.push((item,)) } else { lines.last() = tried }
  }
  lines.map(line => line.join(sep)).join(linebreak())
})

#let photo(size, radius: 50%) = if data.photo {
  go("photo", box(width: size, height: size, radius: radius, clip: true, image("photo.jpg", width: 100%, height: 100%, fit: "cover", alt: data.name)))
}

#let some(..parts) = parts.pos().filter(part => part != "" and part != none)

#let sheet(font, margin, leading: 0.68em, background: none, fill: ink, body) = {
  set document(title: data.name, author: if data.name == "" { () } else { data.name })
  set page(
    paper: data.paper, margin: margin, background: background,
    footer: context if counter(page).final().first() > 1 {
      set text(size: 0.8 * pt1, fill: soft)
      some(data.name, counter(page).display("1 / 1", both: true)).join("  ·  ")
    },
  )
  // Whole words only: a program that reads the file should find each one complete.
  set text(font: font, size: pt1, fill: fill, lang: data.lang, hyphenate: false, number-width: "proportional")
  set par(leading: leading, spacing: 0.85em * gap, justify: false)
  set list(marker: text(fill: tone, size: 1.15em, baseline: 0.04em, sym.bullet), indent: 0pt, body-indent: 0.6em, spacing: 0.5em * gap + 0.18em)
  show heading: set block(sticky: true)
  show link: it => it
  body
}

#let points(entry) = {
  if entry.text != "" { par(entry.text) }
  if entry.points.len() > 0 { list(..entry.points.map(point => [#point])) }
}
#let groups(section, strong: it => text(weight: 600, it)) = {
  for group in section.groups {
    par({
      if group.name != "" { strong(group.name + ": ") }
      group.items.join(", ")
    })
  }
}
#let tongues(section, columns: 3) = grid(
  columns: (1fr,) * columns, column-gutter: 1.2em, row-gutter: 0.8em * gap,
  ..section.entries.map(entry => go(entry.at, { text(weight: 600, entry.title); if entry.org != "" { linebreak(); text(fill: soft, entry.org) } })),
)
// The content of a section. Each design only says how an entry looks.
#let inside(section, entry, space: 1em, languages: tongues) = {
  if section.kind == "text" { go(section.at, for line in section.text { par(line) }) }
  else if section.kind == "skills" { go(section.at, groups(section)) }
  else if section.kind == "languages" { languages(section) }
  else { section.entries.map(it => go(it.at, entry(it))).join(v(space * gap, weak: true)) }
}
// The first lines of an entry travel together to the next page.
#let head(body) = block(sticky: true, breakable: false, width: 100%, below: 0.62em * gap + 0.05em, body)
