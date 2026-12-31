import { afterEach, describe, expect, it, vi } from "vitest";
import { fileOf } from "./carry";
import type { Lang } from "./langs";

/** Opens the search as a page of that language does: with its file of texts. */
async function open(lang: Lang) {
  const { body } = fileOf(lang);
  vi.resetModules();
  vi.stubEnv("SSR", false);
  vi.stubGlobal("document", { documentElement: { lang } });
  vi.stubGlobal("holi", JSON.parse(body.slice(body.indexOf("{"))));
  const [{ search }, { t }] = await Promise.all([import("../tasks"), import(".")]);
  return (query: string) => search(query, t).map((task) => task.id);
}
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

/** What people type. Add one for each new task, and all of these for each new language. */
const ASKED: Partial<Record<Lang, [query: string, task: string][]>> = {
  pt: [["comprimir vídeo para whatsapp", "video-whatsapp"], ["remover fundo da foto", "image-back"], ["juntar pdf", "pdf-merge"], ["transformar pdf em word", "pdf-word"], ["assinar pdf", "pdf-sign"], ["áudio em texto", "voice-text"], ["abrir rar", "zip-open"], ["fazer currículo", "resume-make"], ["foto 3x4", "image-id"], ["remover duplicados excel", "list-dupes"]],
  fr: [["compresser une vidéo pour whatsapp", "video-whatsapp"], ["enlever le fond d'une photo", "image-back"], ["détourer une image", "image-back"], ["fusionner pdf", "pdf-merge"], ["convertir pdf en word", "pdf-word"], ["signer un pdf", "pdf-sign"], ["transcrire audio en texte", "voice-text"], ["ouvrir un fichier rar", "zip-open"], ["faire un cv", "resume-make"], ["photo d'identité", "image-id"], ["supprimer les doublons excel", "list-dupes"]],
  de: [["video für whatsapp verkleinern", "video-whatsapp"], ["hintergrund entfernen", "image-back"], ["bild freistellen", "image-back"], ["pdf zusammenfügen", "pdf-merge"], ["pdf in word umwandeln", "pdf-word"], ["pdf unterschreiben", "pdf-sign"], ["audio in text umwandeln", "voice-text"], ["rar entpacken", "zip-open"], ["lebenslauf erstellen", "resume-make"], ["passbild", "image-id"], ["duplikate entfernen excel", "list-dupes"]],
  it: [["comprimere video per whatsapp", "video-whatsapp"], ["togliere lo sfondo", "image-back"], ["scontornare foto", "image-back"], ["unire pdf", "pdf-merge"], ["convertire pdf in word", "pdf-word"], ["firmare un pdf", "pdf-sign"], ["sbobinare audio", "voice-text"], ["aprire file rar", "zip-open"], ["fare il curriculum", "resume-make"], ["fototessera", "image-id"], ["rimuovere duplicati excel", "list-dupes"]],
};

describe.each(Object.entries(ASKED) as [Lang, [string, string][]][])("search in %s", (lang, asked) => {
  it("finds what people ask for", async () => {
    const find = await open(lang);
    expect(asked.map(([query]) => [query, find(query)[0]])).toEqual(asked);
  });
});
