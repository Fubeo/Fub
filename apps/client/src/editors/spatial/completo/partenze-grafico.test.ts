// La finestra Tipo di grafico parte dal grafico scelto, e non porta su un grafico ciò che un altro
// aveva: il motore non dice le opzioni che il tipo del grafico non usa.

import { expect, it } from "vitest";

import { PARTENZE_LETTE } from "./partenze";

it("le opzioni che il grafico non dice restano fuori, e non si mandano da sole", () => {
  const partenza = PARTENZE_LETTE["graph.setType"]!;
  // Un grafico a linee, con le serie scelte sui due assi.
  const campi = partenza.campi({ type: "line", valueAxis: null, legend: true, filledLines: false, prefix: "" });
  expect(campi).toEqual({ type: "line", legend: true, filledLines: false, prefix: "" });
  expect(partenza.soloLetti).toBe(true);
});
