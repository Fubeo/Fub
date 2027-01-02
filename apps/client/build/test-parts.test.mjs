import { expect, it } from "vitest";

import { partOf } from "./test-parts.mjs";

const files = Array.from({ length: 20 }, (_, i) => ({ path: `src/${i}${i % 5 ? "" : ".e2e"}.test.ts`, size: (i * 7) % 11 }));
const part = (index, count, from = files) => partOf(from, { index, count }, (file) => file).map((file) => file.path);

it.each([1, 2, 3, 7, 30])("ogni file sta in una parte sola, con %i parti", (count) => {
  const all = Array.from({ length: count }, (_, i) => part(i + 1, count)).flat();
  expect(all.sort()).toEqual(files.map((file) => file.path).sort());
});

it("le prove che montano l'app intera si spartiscono", () => {
  const heavy = [1, 2].map((index) => part(index, 2).filter((path) => path.includes(".e2e.")).length);
  expect(heavy).toEqual([2, 2]);
});

it("la parte non dipende dall'ordine in cui arrivano i file", () => {
  expect(part(2, 3, files.toReversed())).toEqual(part(2, 3));
});
