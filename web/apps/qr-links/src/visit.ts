import { contactOf, escapeHtml, LANGS, PAGE_CSS, readId, renderPage, SAMPLE_ID, THEMES, type Lang } from "@holi/qr-live";
import { find, pageOf, rulesOf, today, type LinkRow } from "./store";

const TEXTS = {
  es: {
    missing: ["Este código no existe", "Revisa que la dirección esté completa."],
    sample: ["Este código es una muestra", "Se imprimió antes de guardarlo. Quien lo hizo debe abrir Holi QR, guardarlo y exportarlo otra vez."],
    paused: ["Este código está en pausa", "Quien lo creó lo detuvo por ahora. Intenta más tarde."],
    ended: ["Este código ya terminó", "Quien lo creó le puso una fecha de fin."],
    gone: ["Este código ya no existe", "Quien lo creó lo eliminó."],
    blocked: ["Bloqueamos este código", "Llevaba a un sitio que puede ser peligroso."],
    broken: ["No pudimos abrir este código", "Es un problema nuestro. Intenta de nuevo en un momento."],
    thanks: ["Gracias por avisar", "Lo vamos a revisar."],
    unsent: ["No recibimos tu reporte", "Espera un minuto y vuelve a enviarlo."],
    about: "A dónde lleva este código",
    page: "Es una página creada con Holi por una persona, no por Holi.",
    open: "Abrir",
    why: "¿Qué tiene de malo?",
    send: "Reportar este código",
    home: "Crea tu propio código QR",
  },
  en: {
    missing: ["This code does not exist", "Check that the address is complete."],
    sample: ["This code is a sample", "It was printed before it was saved. Whoever made it should open Holi QR, save it and export it again."],
    paused: ["This code is paused", "Whoever made it stopped it for now. Try again later."],
    ended: ["This code has ended", "Whoever made it set an end date."],
    gone: ["This code no longer exists", "Whoever made it deleted it."],
    blocked: ["We blocked this code", "It led to a site that may be dangerous."],
    broken: ["We could not open this code", "This one is on us. Try again in a moment."],
    thanks: ["Thanks for letting us know", "We will look into it."],
    unsent: ["We did not get your report", "Wait a minute and send it again."],
    about: "Where this code goes",
    page: "It is a page someone made with Holi. It is not Holi’s own.",
    open: "Open",
    why: "What is wrong with it?",
    send: "Report this code",
    home: "Make your own QR code",
  },
  pt: {
    missing: ["Este código não existe", "Confira se o endereço está completo."],
    sample: ["Este código é uma amostra", "Ele foi impresso antes de ser salvo. Quem o fez precisa abrir o Holi QR, salvar e exportar de novo."],
    paused: ["Este código está pausado", "Quem o criou parou por enquanto. Tente mais tarde."],
    ended: ["Este código já terminou", "Quem o criou definiu uma data de término."],
    gone: ["Este código não existe mais", "Quem o criou excluiu."],
    blocked: ["Bloqueamos este código", "Ele levava a um site que pode ser perigoso."],
    broken: ["Não conseguimos abrir este código", "O problema é nosso. Tente de novo daqui a pouco."],
    thanks: ["Obrigado por avisar", "Vamos verificar."],
    unsent: ["Não recebemos sua denúncia", "Espere um minuto e envie de novo."],
    about: "Para onde este código leva",
    page: "É uma página criada com o Holi por uma pessoa, não pelo Holi.",
    open: "Abrir",
    why: "O que há de errado?",
    send: "Denunciar este código",
    home: "Crie seu próprio QR Code",
  },
  fr: {
    missing: ["Ce code n’existe pas", "Vérifiez que l’adresse est complète."],
    sample: ["Ce code est un exemple", "Il a été imprimé avant d’être enregistré. La personne qui l’a créé doit ouvrir Holi QR, l’enregistrer et l’exporter à nouveau."],
    paused: ["Ce code est en pause", "La personne qui l’a créé l’a arrêté pour le moment. Réessayez plus tard."],
    ended: ["Ce code a expiré", "La personne qui l’a créé avait fixé une date de fin."],
    gone: ["Ce code n’existe plus", "La personne qui l’a créé l’a supprimé."],
    blocked: ["Nous avons bloqué ce code", "Il menait à un site qui peut être dangereux."],
    broken: ["Impossible d’ouvrir ce code", "Le problème vient de chez nous. Réessayez dans un instant."],
    thanks: ["Merci de nous avoir prévenus", "Nous allons vérifier."],
    unsent: ["Nous n’avons pas reçu votre signalement", "Attendez une minute et renvoyez-le."],
    about: "Où mène ce code",
    page: "C’est une page créée avec Holi par une personne, pas par Holi.",
    open: "Ouvrir",
    why: "Quel est le problème ?",
    send: "Signaler ce code",
    home: "Créez votre propre QR code",
  },
  de: {
    missing: ["Diesen Code gibt es nicht", "Prüfe, ob die Adresse vollständig ist."],
    sample: ["Dieser Code ist ein Muster", "Er wurde gedruckt, bevor er gespeichert war. Wer ihn erstellt hat, muss Holi QR öffnen, ihn speichern und neu exportieren."],
    paused: ["Dieser Code ist pausiert", "Wer ihn erstellt hat, hat ihn vorerst angehalten. Versuch es später noch einmal."],
    ended: ["Dieser Code ist abgelaufen", "Wer ihn erstellt hat, hat ein Enddatum festgelegt."],
    gone: ["Diesen Code gibt es nicht mehr", "Wer ihn erstellt hat, hat ihn gelöscht."],
    blocked: ["Wir haben diesen Code gesperrt", "Er führte zu einer Seite, die gefährlich sein kann."],
    broken: ["Dieser Code ließ sich nicht öffnen", "Das liegt an uns. Versuch es gleich noch einmal."],
    thanks: ["Danke für den Hinweis", "Wir sehen es uns an."],
    unsent: ["Deine Meldung ist nicht angekommen", "Warte eine Minute und sende sie noch einmal."],
    about: "Wohin dieser Code führt",
    page: "Diese Seite hat jemand mit Holi erstellt. Sie ist nicht von Holi selbst.",
    open: "Öffnen",
    why: "Was stimmt damit nicht?",
    send: "Diesen Code melden",
    home: "Erstelle deinen eigenen QR-Code",
  },
  it: {
    missing: ["Questo codice non esiste", "Controlla che l’indirizzo sia completo."],
    sample: ["Questo codice è un esempio", "È stato stampato prima di essere salvato. Chi l’ha creato deve aprire Holi QR, salvarlo ed esportarlo di nuovo."],
    paused: ["Questo codice è in pausa", "Chi l’ha creato l’ha fermato per ora. Riprova più tardi."],
    ended: ["Questo codice è scaduto", "Chi l’ha creato aveva impostato una data di fine."],
    gone: ["Questo codice non esiste più", "Chi l’ha creato l’ha eliminato."],
    blocked: ["Abbiamo bloccato questo codice", "Portava a un sito che può essere pericoloso."],
    broken: ["Non siamo riusciti ad aprire questo codice", "Il problema è nostro. Riprova tra un momento."],
    thanks: ["Grazie per la segnalazione", "La controlleremo."],
    unsent: ["Non abbiamo ricevuto la tua segnalazione", "Aspetta un minuto e inviala di nuovo."],
    about: "Dove porta questo codice",
    page: "È una pagina creata con Holi da una persona, non da Holi.",
    open: "Apri",
    why: "Che cosa non va?",
    send: "Segnala questo codice",
    home: "Crea il tuo codice QR",
  },
} as const;
type Notice = "missing" | "sample" | "paused" | "ended" | "gone" | "blocked" | "broken" | "thanks" | "unsent";
const STATUS: Record<Notice, number> = { missing: 404, sample: 404, paused: 503, ended: 410, gone: 410, blocked: 410, broken: 500, thanks: 200, unsent: 429 };

const langOf = (request: Request): Lang => {
  const asked = (request.headers.get("Accept-Language") ?? "es").slice(0, 2).toLowerCase();
  return LANGS.find((lang) => lang === asked) ?? "en";
};
const homeOf = (env: Env) => env.ORIGINS.split(",")[0];

const GUARD = {
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  // What is behind a code changes, so nobody may keep an old answer.
  "Cache-Control": "no-store",
};
const face = (name: string, file: string, set: string, range: string) =>
  `@font-face{font-family:"${name} Variable";src:url(/_f/${file}-${set}.woff2)format("woff2");font-weight:100 900;font-display:swap;unicode-range:${range}}`;
const FONTS = [["Onest", "onest"], ["Unbounded", "unbounded"]]
  .map(([name, file]) => face(name, file, "latin", "U+0-FF,U+131,U+152-153,U+2000-206F,U+20AC,U+2122") + face(name, file, "latin-ext", "U+100-130,U+132-151,U+154-2AF,U+1E00-1EFF"))
  .join("");

function document(body: string, { lang, title, about = "", ground = "#fff", listed = false, status = 200 }: { lang: Lang; title: string; about?: string; ground?: string; listed?: boolean; status?: number }) {
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>${
    about && `<meta name="description" content="${escapeHtml(about)}">`
  }<meta name="theme-color" content="${ground}"><meta name="color-scheme" content="light"><style>${FONTS}html,body{margin:0;height:100%;background:${ground}}${PAGE_CSS}.hp textarea{width:100%;min-height:96px;margin:8px 0 12px;padding:12px;border:1px solid #8d889e;border-radius:12px;font:inherit}.hp button{width:100%;border:0;font:inherit;font-weight:700;cursor:pointer}.hp .to{overflow-wrap:anywhere;font-size:20px;font-weight:700}</style></head><body>${body}</body></html>`;
  return new Response(html, {
    status,
    headers: { ...GUARD, "Content-Type": "text/html; charset=utf-8", ...(listed ? {} : { "X-Robots-Tag": "noindex, nofollow" }) },
  });
}
const shell = (inner: string, ground: string, foot: string) =>
  `<main class="hp" style="--bg:${ground};--fg:#17151f;color:#17151f;background:${ground}">${inner}<footer>${foot}</footer></main>`;

function notice(kind: Notice, request: Request, env: Env): Response {
  const lang = langOf(request);
  const t = TEXTS[lang];
  const [title, text] = t[kind];
  const ground = THEMES.sun.bg;
  return document(shell(`<h1>${title}</h1><p class="about">${text}</p>`, ground, `<a href="${homeOf(env)}/${lang === "en" ? "" : `${lang}/`}qr/">${t.home}</a>`), {
    lang, title, ground, status: STATUS[kind],
  });
}

const device = (agent: string) => (/iphone|ipad|ipod/i.test(agent) ? "ios" : /android/i.test(agent) ? "android" : "other");
/** Apps that open a link to draw its preview are not people. */
const isPerson = (request: Request) => {
  const agent = request.headers.get("User-Agent") ?? "";
  return /^mozilla/i.test(agent) && !/bot|crawl|spider|slurp|preview|facebookexternalhit|headless/i.test(agent) && !request.headers.get("Sec-Purpose")?.includes("prefetch");
};

async function count(env: Env, row: LinkRow, request: Request): Promise<void> {
  try {
    await env.DB.prepare("INSERT INTO scans (link, day, country, device, n) VALUES (?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1")
      .bind(row.id, today(row.zone), String(request.cf?.country ?? "XX"), device(request.headers.get("User-Agent") ?? ""))
      .run();
  } catch {
    // A visit that is not counted is better than a code that does not open.
  }
}

/** Someone opened a short link. */
export async function visit(request: Request, env: Env, context: ExecutionContext, path: string): Promise<Response> {
  if (path === "/") return Response.redirect(`${homeOf(env)}/qr/`, 302);
  const [, code, extra = ""] = /^\/(\w+)(\+|\.vcf|\/report)?\/?$/.exec(decodePath(path)) ?? [];
  const id = readId(code ?? "");
  const posting = request.method === "POST" && extra === "/report";
  if (!posting && request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
  if (!id) return notice("missing", request, env);
  if (id === SAMPLE_ID) return notice("sample", request, env);
  let row: LinkRow | null;
  try {
    row = await find(env.DB, id);
  } catch {
    return notice("broken", request, env);
  }
  if (!row) return notice("missing", request, env);
  if (row.state !== "on") return notice(row.state, request, env);
  if (extra === "/report") return posting ? report(request, env, id) : notice("missing", request, env);

  const rules = rulesOf(row);
  if (rules.until && today(row.zone) > rules.until) return notice("ended", request, env);
  const page = pageOf(row);
  if (extra === "+") return about(row, request);
  if (extra === ".vcf") {
    if (page?.kind !== "card") return notice("missing", request, env);
    return new Response(contactOf(page), {
      headers: { ...GUARD, "Content-Type": "text/vcard; charset=utf-8", "Content-Disposition": 'attachment; filename="contacto.vcf"' },
    });
  }
  if (request.method === "GET" && isPerson(request)) context.waitUntil(count(env, row, request));
  if (page) {
    return document(renderPage(page, { self: `${env.LINK_ORIGIN}/${id}`, home: homeOf(env) }), {
      lang: page.lang, title: page.title, about: page.about, ground: THEMES[page.theme].bg, listed: page.listed,
    });
  }
  const kind = device(request.headers.get("User-Agent") ?? "");
  const target = (kind === "ios" && rules.ios) || (kind === "android" && rules.android) || row.target!;
  return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

const decodePath = (path: string) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return "";
  }
};

/** Adding a + to any short link shows where it goes before opening it. */
function about(row: LinkRow, request: Request): Response {
  const lang = langOf(request);
  const t = TEXTS[lang];
  const ends = row.target ? [row.target, ...Object.entries(rulesOf(row)).filter(([key]) => key !== "until").map(([, to]) => to)] : [];
  const body = `<h1>${t.about}</h1><div class="list">${
    row.page ? `<p>${t.page}</p>` : [...new Set(ends)].map((to) => `<p class="to">${escapeHtml(to)}</p>`).join("")
  }<a class="button" href="/${row.id}" rel="nofollow">${t.open}</a></div><form method="post" action="/${row.id}/report" class="list"><label>${t.why}<textarea name="why" maxlength="500" required></textarea></label><button class="button">${t.send}</button></form>`;
  return document(shell(body, "#ffffff", ""), { lang, title: t.about });
}

async function report(request: Request, env: Env, id: string): Promise<Response> {
  const who = request.headers.get("CF-Connecting-IP") ?? "local";
  const small = Number(request.headers.get("Content-Length") ?? Infinity) < 8000;
  if (!small || !(await env.CREATES.limit({ key: `report ${who}` })).success) return notice("unsent", request, env);
  const form = await request.formData().catch(() => null);
  const why = String(form?.get("why") ?? "").trim().slice(0, 500);
  if (!why) return notice("unsent", request, env);
  await env.DB.prepare("INSERT INTO reports (link, why, created) VALUES (?, ?, ?)").bind(id, why, Date.now()).run();
  return notice("thanks", request, env);
}
