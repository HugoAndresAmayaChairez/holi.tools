import { expect, it } from "vitest";
import { Parts } from "./target";

it("joins forward writes and later corrections", async () => {
  const parts = new Parts();
  const put = (text: string, at: number) => parts.write(new TextEncoder().encode(text), at);
  put("????abcd", 0);
  put("efgh", 8);
  put("HEAD", 0);
  put("XY", 7);
  put("end", 14);
  expect(await parts.blob("").text()).toBe("HEADabcXYfgh\0\0end");
});
