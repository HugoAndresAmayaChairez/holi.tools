import type { Size } from "./geometry";

/** A word found on the page. The box is a fraction of the page, from the top left. */
export interface Word {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** The word alone, without evening it out with its line. */
  own?: { y: number; height: number };
}
export interface Leaf {
  /** Millimetres. */
  page: Size;
  size: Size;
  bytes: Uint8Array;
  /** 1 is zlib with one bit per pixel; 8 is a JPEG. */
  bits: 1 | 8;
  gray: boolean;
  words?: Word[];
}

/** One picture per page, with the words invisible on top so people can search and copy them. */
export async function buildPdf(leaves: Leaf[], title: string): Promise<Uint8Array> {
  const lib = await import("pdf-lib");
  const { PDFName, PDFOperator, PDFOperatorNames: Op, PDFNumber } = lib;
  const pdf = await lib.PDFDocument.create();
  pdf.setTitle(title);
  pdf.setProducer("Holi Scan");
  pdf.setCreator("holi.tools");
  const font = leaves.some((leaf) => leaf.words?.length) ? await pdf.embedFont(lib.StandardFonts.Helvetica) : null;
  const known = new Set(font?.getCharacterSet());
  const op = (name: (typeof Op)[keyof typeof Op], ...values: (number | string | object)[]) =>
    PDFOperator.of(name, values.map((value) => (typeof value === "number" ? PDFNumber.of(Number(value.toFixed(3))) : value)) as never);

  for (const leaf of leaves) {
    const width = (leaf.page.width * 72) / 25.4;
    const height = (leaf.page.height * 72) / 25.4;
    const page = pdf.addPage([width, height]);
    const picture = pdf.context.register(
      pdf.context.stream(leaf.bytes, {
        Type: "XObject",
        Subtype: "Image",
        Width: leaf.size.width,
        Height: leaf.size.height,
        BitsPerComponent: leaf.bits,
        ColorSpace: leaf.gray ? "DeviceGray" : "DeviceRGB",
        Filter: leaf.bits === 1 ? "FlateDecode" : "DCTDecode",
      }),
    );
    const image = page.node.newXObject("Scan", picture);
    page.pushOperators(op(Op.PushGraphicsState), op(Op.ConcatTransformationMatrix, width, 0, 0, height, 0, 0), op(Op.DrawObject, image), op(Op.PopGraphicsState));
    if (!font || !leaf.words?.length) continue;

    const name = page.node.newFontDictionary("Text", font.ref);
    page.pushOperators(op(Op.BeginText), op(Op.SetTextRenderingMode, 3));
    for (const word of leaf.words) {
      const text = [...word.text.normalize("NFC")].filter((letter) => known.has(letter.codePointAt(0)!)).join("");
      if (!text) continue;
      const size = Math.max(2, word.height * height);
      const natural = font.widthOfTextAtSize(text, size);
      page.pushOperators(
        op(Op.SetFontAndSize, name, size),
        op(Op.SetTextHorizontalScaling, (100 * word.width * width) / natural),
        op(Op.SetTextMatrix, 1, 0, 0, 1, word.x * width, height - (word.y + word.height * 0.8) * height),
        // The space keeps words apart when they are copied.
        op(Op.ShowText, font.encodeText(`${text} `)),
      );
    }
    page.pushOperators(op(Op.EndText));
  }
  pdf.catalog.set(PDFName.of("ViewerPreferences"), pdf.context.obj({ DisplayDocTitle: true }));
  return pdf.save();
}
