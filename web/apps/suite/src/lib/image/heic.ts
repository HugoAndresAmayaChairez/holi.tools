/** Phones and Windows often leave these files without a type, so look inside. */
export async function isHeic(file: Blob): Promise<boolean> {
  const head = await file.slice(4, 12).text();
  return /^ftyp(hei[cxms]|hev[cx]|mif1|msf1)/.test(head);
}
