interface Named {
  name: string;
  lastModified: number;
}
/** What a name says about its place: v2, (3), final… */
function rank(name: string): number {
  const plain = name.replace(/\.[^.]+$/, "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const number = /(?:^|[^a-z])(?:v|ver|version|rev|r)[\s._-]*(\d{1,3})\b/.exec(plain) ?? /\((\d{1,3})\)$/.exec(plain) ?? /[\s_-](\d{1,2})$/.exec(plain);
  const word = /(?:^|[^a-z])(?:final|nuev[oa]|new|corregid[oa]|modificad[oa]|actualizad[oa]|revisad[oa]|cambios|updated|revised|edited|signed|firmad[oa])(?:$|[^a-z])/.test(plain) ? 1000 : 0;
  const old = /(?:^|[^a-z])(?:original|anterior|viej[oa]|old|previous|borrador|draft)(?:$|[^a-z])/.test(plain) ? -1000 : 0;
  return (number ? Number(number[1]) : 0) + word + old;
}
/** Oldest first: by what the names say and, if they say nothing, by date. */
export const inOrder = <T extends Named>(files: T[]): T[] => [...files].sort((a, b) => rank(a.name) - rank(b.name) || a.lastModified - b.lastModified);
