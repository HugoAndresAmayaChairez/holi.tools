import caveat from "@fontsource/caveat/files/caveat-latin-400-normal.woff2?url";
import vibes from "@fontsource/great-vibes/files/great-vibes-latin-400-normal.woff2?url";
import homemade from "@fontsource/homemade-apple/files/homemade-apple-latin-400-normal.woff2?url";

/** Handwriting fonts for typed signatures. Adding a face downloads nothing until it is loaded. */
const FACES = { Caveat: caveat, "Great Vibes": vibes, "Homemade Apple": homemade };
export const HANDS = Object.keys(FACES);

export const loadHands = (): Promise<unknown> =>
  Promise.all(Object.entries(FACES).map(async ([name, url]) => {
    const face = new FontFace(name, `url("${url}")`);
    await face.load();
    document.fonts.add(face);
  }));
