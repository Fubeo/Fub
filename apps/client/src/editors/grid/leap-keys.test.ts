// Le frasi della coda del salto: il motore le dice, e le lancia a chi salva,
// come chiavi del catalogo. Quelle lanciate sono stringhe che TypeScript non
// guarda (`new Error("grid.leap.…")`), e chi chiude mostrerebbe al loro posto la
// frase generale (`heldReason`).
import { expect, it } from "vitest";
import { catalogFor } from "../../i18n/strings";
import source from "./engine-leap.ts?raw";

const said: string[] = [...new Set<string>(source.match(/(?<=")grid\.leap\.\w+(?=")/gu))].sort();
const thrown = [...source.matchAll(/new Error\(([^)]*)\)/gu)].map((match) => match[1]!);

it("ogni frase della coda sta nei due cataloghi", () => {
  expect(said).toEqual(expect.arrayContaining(["grid.leap.lost", "grid.leap.waiting"]));
  for (const language of ["it", "en"] as const) {
    const catalog = catalogFor(language);
    expect(said.filter((key) => !catalog[key])).toEqual([]);
  }
});

it("a chi salva la coda lancia solo chiavi scritte per intero", () => {
  // «copy dropped» resta dentro la copia: nessuno lo mostra.
  expect(thrown.filter((text) => !/^"grid\.leap\.\w+"$/u.test(text))).toEqual(['"copy dropped"']);
});
