// L'ondina del correttore sui documenti prende i colori della carta su cui
// sta, e soltanto quelli.
//
// La carta di ogni aspetto ricollega i ruoli `--doc-*` ai suoi: con la carta
// chiara di notte un segno che leggesse `--accent` o `--danger` scenderebbe a
// 2:1. Il contrasto di ogni ruolo sulla sua carta lo prova la ricetta
// (`THEME_2_OPTIONAL_PAIRS` in `recipe.test.ts`); qui si prova che il segno
// legge quei ruoli, dalla pelle e non dall'elemento.
import { describe, expect, it } from "vitest";
import { EDITORS_SKIN as editors } from "./skin-text";
import { THEME_2_OPTIONAL_PAIRS } from "./profile";

/// I ruoli che una regola legge, per le regole il cui selettore nomina `hook`.
function rolesOf(css: string, hook: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const roles: string[] = [];
  for (const rule of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = rule[1]!.split(",").map((selector) => selector.trim());
    if (!selectors.some((selector) => new RegExp(`\\.${hook}(?![\\w-])`).test(selector))) continue;
    for (const match of rule[2]!.matchAll(/var\(--([\w-]+)/g)) roles.push(match[1]!);
  }
  return roles;
}

describe("l'ondina del correttore sui documenti", () => {
  const paper = new Set(THEME_2_OPTIONAL_PAIRS.flatMap(([ink, background]) => [ink, background]));

  // Il simulatore non ha il correttore dei documenti: la sua ondina è quella
  // delle note, coi ruoli della carta.
  it("legge i ruoli della carta, provati dalla ricetta", () => {
    expect(rolesOf(editors, "dx-proof").filter((role) => role.startsWith("doc-"))).toEqual(["doc-proof-spell", "doc-danger", "doc-proof-gram", "doc-danger"]);
    for (const role of ["doc-proof-spell", "doc-proof-gram"]) expect(paper.has(role), role).toBe(true);
  });

  it("è un'onda sottile staccata dal testo", () => {
    const body = /\n\.dx-proof \{([^}]*)\}/.exec(editors)?.[1] ?? "";
    const wave = body.split(";").map((line) => line.trim()).filter((line) => /^text-(?:decoration|underline)/.test(line));
    expect(wave).toHaveLength(2);
    expect(wave[0]).toBe("text-decoration: underline wavy var(--doc-proof-spell, var(--doc-danger)) 1px");
  });
});
