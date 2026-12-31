// Quotes, receipts and sales notes. One layout with three characters.
#let data = json("data.json")
#let ink = rgb("#1b1a20")
#let soft = rgb("#5a5764")
#let hair = rgb("#d5d2dc")
#let accent = rgb(data.color)
#let light = oklab(accent).components().at(0)
#let on = if light > 72% { ink } else { white }
#let tone = if light > 72% { ink } else if light > 60% { accent.darken(22%) } else { accent }
// Inside a sentence the amount in words starts in lower case.
#let lower-first(words) = if words == "" { "" } else { lower(words.first()) + words.slice(words.first().len()) }
#let words = data.words
#let half = data.paper == "half-letter"
#let bold-look = data.design == "bloque"
#let classic = data.design == "clasico"
#let body-font = if classic { "EB Garamond" } else if bold-look { "Figtree" } else { "Onest" }
#let head-font = if bold-look { "Bricolage Grotesque" } else { body-font }
#let go(at, body) = if data.preview { link("#" + at, body) } else { body }
#let side = if half { 1.3cm } else { 1.9cm }
#let line-of(who, item) = text(lang: "en", if data.preview { go(who + "-" + item.at, item.text) } else if item.url != "" { link(item.url, item.text) } else { item.text })

#set document(title: (data.title, data.folio, data.from.name).filter(part => part != "").join(" · "))
#set page(
  ..if half { (width: 8.5in, height: 5.5in) } else { (paper: data.paper) },
  margin: (x: side, top: if half { 1.1cm } else { 1.7cm }, bottom: 1.4cm),
  footer: context if counter(page).final().first() > 1 {
    text(size: 0.8em, fill: soft, [#data.title #data.folio  ·  #counter(page).display("1 / 1", both: true)])
  },
)
#let base = data.size * if half { 0.92pt } else { 1pt } * if classic { 1.12 } else { 1 }
#set text(font: body-font, size: base, fill: ink, lang: data.lang, hyphenate: false)
#set par(leading: 0.62em, spacing: 0.8em)
#let label(body) = text(size: 0.86em, weight: 600, fill: soft, body)
#let logo = if data.logo { go("logo", box(image("logo.png", height: if half { 1.3cm } else { 1.8cm }, width: 5cm, fit: "contain", alt: data.from.name))) }

#let who = {
  if data.logo { logo; v(0.9em, weak: true) }
  go("from-name", text(font: head-font, size: 1.35em, weight: if classic { 600 } else { 700 }, data.from.name))
  if data.from.lines.len() > 0 { v(0.75em, weak: true); set text(size: 0.94em); data.from.lines.map(item => line-of("from", item)).join(linebreak()) }
}
#let what(align-to) = {
  set align(align-to)
  heading(level: 1, text(font: head-font, size: if half { 2em } else { 2.6em }, weight: if classic { 500 } else { 800 }, tracking: if classic { 0em } else { -0.035em }, fill: if bold-look { on } else { tone }, data.title))
  v(1em, weak: true)
  let facts = ((words.folio, data.folio, "folio"), (words.date, data.date, "date"), (words.until, data.until, "until")).filter(fact => fact.at(1) != "")
  facts.map(((name, value, at)) => go(at, [#name: #text(weight: 700, value)])).join(linebreak())
}
#if bold-look {
  block(outset: (x: side, top: 2cm), width: 100%, fill: accent, inset: (bottom: if half { 0.55cm } else { 0.9cm }), text(fill: on, grid(columns: (1fr, auto), column-gutter: 1cm, who, what(right))))
} else {
  grid(columns: (1fr, auto), column-gutter: 1cm, who, what(right))
  v(1.3em, weak: true)
  line(length: 100%, stroke: if classic { 0.6pt + tone } else { 2pt + accent })
}

#let client = if data.to.name != "" or data.to.lines.len() > 0 {
  label(if data.kind == "quote" { words.to } else { words.client })
  v(0.55em, weak: true)
  go("to-name", text(size: 1.14em, weight: 700, data.to.name))
  if data.to.lines.len() > 0 { linebreak(); text(fill: soft, data.to.lines.map(item => line-of("to", item)).join(linebreak())) }
}
#let signature(name) = block(breakable: false, width: 6.4cm, { v(if half { 1cm } else { 1.7cm }); line(length: 100%, stroke: 0.6pt + ink); v(0.55em, weak: true); align(center, text(size: 0.9em, fill: soft, name)) })

#if data.kind == "receipt" {
  v(if half { 1.5em } else { 2.6em }, weak: true)
  grid(columns: (1fr, auto), column-gutter: 1cm, align: horizon,
    {
      set text(size: 1.16em)
      set par(leading: 0.85em)
      [#text(fill: soft, words.got) #go("to-name", strong(data.to.name)) #text(fill: soft, words.sum) #go("paid", strong(lower-first(data.inwords)))]
      if data.concept != "" [ #text(fill: soft, words.for) #go("concept", strong(data.concept))]
      [.]
    },
    go("paid", block(fill: if bold-look { accent.lighten(80%) } else { none }, stroke: if bold-look { none } else { 1.4pt + tone }, radius: if classic { 0pt } else { 0.3cm }, inset: (x: 1.1em, y: 0.95em), align(right, { text(font: head-font, size: if half { 1.8em } else { 2.2em }, weight: if classic { 600 } else { 800 }, number-width: "tabular", data.total); linebreak(); text(size: 0.86em, fill: soft, data.currency) }))))
  if data.to.lines.len() > 0 or data.method != "" or data.rows.len() > 0 {
    v(1.6em, weak: true)
    let facts = data.to.lines.map(item => line-of("to", item))
    if data.method != "" { facts.push(go("method", [#text(fill: soft, words.method + ":") #data.method])) }
    for row in data.rows { facts.push([#text(fill: soft, row.name + ":") #row.value]) }
    facts.map(box).join(h(1.6em, weak: true) + sym.zws)
  }
} else {
  v(if half { 1.2em } else { 1.8em }, weak: true)
  client
  v(if half { 1.2em } else { 2em }, weak: true)
  let cell-y = if half { 0.5em } else { 0.72em }
  show table.cell.where(y: 0): set text(size: 0.9em, weight: 700, fill: if bold-look { ink } else { tone })
  table(
    columns: (1fr, auto, auto, auto), align: (left, right, right, right),
    inset: (x, y) => (left: if x == 0 { 0pt } else { 1.3em }, right: 0pt, y: cell-y),
    stroke: (x, y) => (bottom: if y == 0 { 1pt + if bold-look { ink } else { tone } } else { 0.5pt + hair }),
    table.header(words.item, words.amount, words.price, words.line),
    ..data.items.map(item => (
      go(item.at, { text(weight: 600, item.text.at(0, default: "")); for more in item.text.slice(calc.min(1, item.text.len())) { linebreak(); text(fill: soft, size: 0.94em, more) } }),
      go(item.at, item.amount), go(item.at, item.price), go(item.at, text(weight: 600, item.line)),
    )).flatten(),
  )
  v(0.9em, weak: true)
  block(breakable: false, width: 100%, grid(columns: (1fr, auto), column-gutter: 1cm,
    { v(0.35em); text(size: 0.92em, fill: soft, data.inwords) },
    {
      set align(right)
      if data.rows.len() > 0 {
        grid(columns: 2, column-gutter: 1.6em, row-gutter: 0.6em, ..data.rows.map(row => (text(fill: soft, row.name), row.value)).flatten())
        v(if half { 0.9em } else { 1.3em }, weak: true)
      }
      let sum = { text(weight: 600, words.total); h(1em); text(font: head-font, size: 1.7em, weight: if classic { 600 } else { 800 }, tracking: if classic { 0em } else { -0.02em }, data.total); h(0.4em); text(size: 0.86em, data.currency) }
      if bold-look { block(fill: accent, inset: (x: 1em, y: 0.75em), radius: 0.25cm, text(fill: on, sum)) } else { text(fill: tone, sum) }
    }))
  if data.method != "" { v(0.9em, weak: true); go("method", [#text(fill: soft, words.method + ":") #data.method]) }
}
#let foot(title, lines, at) = if lines.len() > 0 { go(at, { label(title); v(0.55em, weak: true); lines.map(it => par(it)).join() }) }
#let extra = (foot(words.notes, data.notes, "notes"), foot(words.bank, data.bank, "bank")).filter(it => it != none)
#if extra.len() > 0 {
  v(if half { 1.2em } else { 2.2em }, weak: true)
  block(breakable: false, grid(columns: (1fr,) * extra.len(), column-gutter: 1cm, ..extra))
}
#if data.sign {
  if data.kind == "receipt" { v(1fr) } else { v(1em) }
  align(if data.kind == "receipt" { center } else { right }, signature(if data.kind == "receipt" { if data.from.name != "" { data.from.name } else { words.sign } } else if data.kind == "quote" { words.accept } else { words.receive }))
}
