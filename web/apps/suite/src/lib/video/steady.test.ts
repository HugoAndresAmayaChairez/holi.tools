import { expect, it } from "vitest";
import { paused, safe } from "./steady";

it("begins only where there is enough sound before", () => {
  expect(safe(0, [], 10)).toBeCloseTo(9.98);
  // The cut falls inside a hole, and just after one.
  expect(safe(2, [{ start: 3, end: 5 }], 4)).toBeCloseTo(2.98);
  expect(safe(2, [{ start: 3, end: 5 }], 5.1)).toBeCloseTo(2.98);
  expect(safe(2.9, [{ start: 3, end: 5 }], 5.1)).toBeNull();
});
it("cares only for pauses inside the cut", () => {
  const pauses = { begin: 0, holes: [{ start: 3, end: 5 }] };
  expect([paused(pauses, 0, 3), paused(pauses, 4, 8), paused(pauses, 5, 8)]).toEqual([false, true, false]);
});
