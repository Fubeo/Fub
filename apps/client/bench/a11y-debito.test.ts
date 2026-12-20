// **Il presidio delle parti riunite del banco dell'accessibilità**: in CI ogni
// luce gira in più job (`a11y.mjs --parte=k/n`), e `a11y-riunisci.mjs` dice
// verde solo se ci sono tutte le parti, verdi, e se il debito dichiarato si
// vede ancora in almeno una. Qui gira il suo giudizio, senza browser.
import { describe, expect, it } from "vitest";

import { AREE } from "./aree.mjs";
import type { DebtEntry, PartRecord } from "./a11y-debito.mjs";
import { DEBT, debtKey, problems } from "./a11y-debito.mjs";

const debt: DebtEntry[] = [
  { light: "dark", front: "#ff0000", behind: "#ffffff", voce: "G1", area: "foglio", cosa: "prova" },
  { light: "light", front: "#ff0000", behind: "#ffffff", voce: "G1", area: "foglio", cosa: "prova" },
];
const part = (k: number, over: Partial<PartRecord> = {}): PartRecord => ({
  parte: { k, n: 2 },
  luci: ["dark"],
  aree: null,
  scene: 300,
  verde: true,
  debitoVisto: [],
  ...over,
});

describe("le parti riunite di una luce", () => {
  it("sono verdi con tutte le parti verdi e il debito visto in una", () => {
    expect(problems([part(1, { debitoVisto: [debtKey(debt[0])] }), part(2)], "dark", 2, debt)).toEqual([]);
  });

  it("sono rosse se manca una parte, anche col debito visto", () => {
    const found = problems([part(1, { debitoVisto: [debtKey(debt[0])] })], "dark", 2, debt);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("manca la parte 2/2");
  });

  it("sono rosse se una parte è rossa", () => {
    const found = problems([part(1, { debitoVisto: [debtKey(debt[0])] }), part(2, { verde: false })], "dark", 2, debt);
    expect(found[0]).toContain("2/2 (dark) è rossa");
  });

  it("sono rosse se una parte c'è due volte", () => {
    const found = problems([part(1), part(1), part(2)], "dark", 2, debt);
    expect(found[0]).toContain("c'è 2 volte");
  });

  it("sono rosse se nessuna parte vede più una voce del debito: è riparata", () => {
    const found = problems([part(1), part(2)], "dark", 2, debt);
    expect(found).toEqual([expect.stringContaining(debtKey(debt[0]))]);
  });

  it("con le sole scene di alcune aree chiedono il debito di quelle", () => {
    const some = (aree: string[]) => [part(1, { aree }), part(2, { aree })];
    expect(problems(some(["nota"]), "dark", 2, debt)).toEqual([]);
    expect(problems(some([]), "dark", 2, debt)).toEqual([]);
    expect(problems(some(["foglio", "nota"]), "dark", 2, debt)).toEqual([expect.stringContaining(debtKey(debt[0]))]);
  });

  it("sono rosse se le parti hanno guardato aree diverse", () => {
    const found = problems([part(1, { aree: ["nota"] }), part(2)], "dark", 2, debt);
    expect(found[0]).toContain("aree diverse");
  });

  it("non contano le parti dell'altra luce né quelle di un'altra divisione", () => {
    const other = [part(1, { luci: ["light"] }), part(2, { luci: ["light"] }), part(2, { parte: { k: 2, n: 3 } })];
    const found = problems([part(1, { debitoVisto: [debtKey(debt[0])] }), ...other], "dark", 2, debt);
    expect(found[0]).toContain("manca la parte 2/2");
  });

  it("ogni voce del debito vero ha un'area dell'elenco", () => {
    expect(DEBT.filter((d) => !AREE.includes(d.area))).toEqual([]);
  });

  it("il debito vero ha una chiave diversa per ogni voce", () => {
    expect(new Set(DEBT.map(debtKey)).size).toBe(DEBT.length);
  });
});
