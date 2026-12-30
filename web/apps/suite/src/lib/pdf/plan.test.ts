import { describe, expect, it } from "vitest";
import { cleanName, encode, groupsOf, moveItems, outputNames, parsePages, placed, seen, turnRect, type Item, type Mark } from "./plan";

const items = (ids: string): Item[] => [...ids].map((id, page) => ({ id, source: 0, page, turn: 0, marks: [] }));
const ids = (list: Item[]) => list.map((item) => item.id).join("");

describe("pages", () => {
  it("reads page lists the way people write them", () => {
    expect(parsePages("1-3, 8", 10)).toEqual([0, 1, 2, 7]);
    expect(parsePages("8 - 10 2", 9)).toEqual([1, 7, 8]);
    expect(parsePages("-2,9-", 10)).toEqual([0, 1, 8, 9]);
    expect(parsePages("", 10)).toEqual([]);
    for (const bad of ["x", "0", "5-2", "11", "-", "1-2-3"]) expect(parsePages(bad, 10), bad).toBeNull();
  });
  it("moves several pages together", () => {
    expect(ids(moveItems(items("abcde"), new Set("bd"), 0))).toBe("bdace");
    expect(ids(moveItems(items("abcde"), new Set("ab"), 4))).toBe("cdabe");
    expect(ids(moveItems(items("abcde"), new Set("c"), 3))).toBe("abcde");
  });
  it("splits into files", () => {
    const list = items("abcde");
    list[3].cut = true;
    expect(groupsOf(list, { split: "cuts", every: 1 }).map(ids)).toEqual(["abc", "de"]);
    expect(groupsOf(list, { split: "every", every: 2 }).map(ids)).toEqual(["ab", "cd", "e"]);
    expect(groupsOf(list, { split: "each", every: 1 })).toHaveLength(5);
    expect(groupsOf(list, { split: "one", every: 1 })).toHaveLength(1);
    expect(groupsOf([], { split: "one", every: 1 })).toEqual([]);
  });
});

describe("marks", () => {
  const mark: Mark = { id: "m", art: "a", turn: 90, x: 0.1, y: 0.2, width: 0.3, height: 0.05 };
  it("stays on the paper when the page turns, and comes back", () => {
    let rect = turnRect(mark, 0);
    for (let turn = 0; turn < 4; turn++) rect = turnRect(rect, 90);
    expect(rect.x).toBeCloseTo(0.1);
    expect(rect.y).toBeCloseTo(0.2);
    for (const turn of [0, 90, 180, 270]) {
      const back = placed(mark, seen(mark, { turn }), { turn });
      expect(back.x).toBeCloseTo(mark.x);
      expect(back.width).toBeCloseTo(mark.width);
    }
  });
  it("is sent to the engine after its page", () => {
    const [item] = items("a");
    const numbers = [...encode([{ ...item, turn: 90, marks: [mark, { ...mark, art: "gone" }] }], new Map([["a", 3]]))];
    expect(numbers.slice(0, 6)).toEqual([0, 0, 90, 1, 3, 90]);
    expect(numbers).toHaveLength(10);
  });
});

it("names files safely and in order", () => {
  expect(cleanName("Señal: 1/2.pdf", "x")).toBe("Señal- 1-2");
  expect(cleanName(" ..", "documento")).toBe("documento");
  expect(outputNames("a", 1)).toEqual(["a.pdf"]);
  expect(outputNames("a", 10)[0]).toBe("a-01.pdf");
});
