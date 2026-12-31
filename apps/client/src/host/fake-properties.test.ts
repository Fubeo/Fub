// Il vault finto risponde le proprietà come l'indice vero: valori `{ kind,
// value }`, chiavi per nome, campo assente quando non c'è niente. Con una forma
// più comoda i banchi restavano verdi su icone, alias e schede che nell'app
// vera non si vedevano.

import { describe, expect, it } from "vitest";
import { createFakeHost } from "./fake";
import type { PropertySelect } from "./contract-query";

const NOTE = `---
titolo: Mare
aliases: [Onda, 1984]
fatto: true
giorno: 2026-12-31
vuota:
autore: "[[Mario Rossi#Vita]]"
dati:
  a: 1
---
# Mare
`;

async function ask(select: PropertySelect) {
  const host = createFakeHost({ file: { "Mare.md": NOTE, "Nuda.md": "# Nuda\n" } });
  const answer = await host.module.api.queryIndex({
    kind: "documents", matching: { any: [] }, sort: null, select,
    page: { offset: 0, limit: 10 }, excerpts: "omit",
  });
  if (answer.kind !== "documents") throw new Error(answer.kind);
  return answer.value.items;
}

describe("le proprietà nelle risposte del vault finto", () => {
  it("hanno la forma del contratto, per nome", async () => {
    const [mare, nuda] = await ask({ kind: "all" });
    expect(mare!.properties).toEqual([
      { key: "aliases", value: { kind: "list", value: [{ kind: "text", value: "Onda" }, { kind: "number", value: 1984 }] } },
      { key: "autore", value: { kind: "link", value: { kind: "wiki", value: { page: "Mario Rossi", heading: "Vita", block: null } } } },
      { key: "dati", value: { kind: "unknown", value: { a: 1 } } },
      { key: "fatto", value: { kind: "bool", value: true } },
      { key: "giorno", value: { kind: "date", value: { year: 2026, month: 12, day: 31, time: null } } },
      { key: "titolo", value: { kind: "text", value: "Mare" } },
      { key: "vuota", value: { kind: "empty" } },
    ]);
    expect(nuda).toEqual({ doc: "Nuda.md" });
  });

  it("sono solo quelle chieste, e nessuna se non si chiedono", async () => {
    expect((await ask({ kind: "keys", keys: ["fatto", "manca"] }))[0]!.properties).toEqual([{ key: "fatto", value: { kind: "bool", value: true } }]);
    expect((await ask({ kind: "none" }))[0]).toEqual({ doc: "Mare.md" });
  });
});
