// Il nome di una linguetta divisa in testa e coda tiene i suoi spazi
// (UX-6101): «Senza titolo» e «Senza titolo 1» aperte insieme dividono il
// secondo nome in «Senza » e «titolo 1», e con `white-space: nowrap` lo spazio
// in fondo alla testa spariva: la linguetta diceva «Senzatitolo 1». La misura
// vera l'ha guardata il banco, in chiaro e in scuro: qui si tiene la regola.
import { describe, expect, it } from "vitest";
import skin from "./skin.css?raw";
import { distinctiveTails } from "../../panels/tab-names";

/// Le dichiarazioni della regola il cui selettore è esattamente `selector`.
function declarations(css: string, selector: string): Record<string, string> {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Record<string, string> = {};
  for (const rule of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!rule[1]!.split(",").some((each) => each.trim() === selector)) continue;
    for (const line of rule[2]!.split(";")) {
      const [name, ...value] = line.split(":");
      if (name && value.length > 0) out[name.trim()] = value.join(":").trim();
    }
  }
  return out;
}

describe("il nome di una linguetta divisa", () => {
  it("si divide dopo lo spazio: la testa finisce con uno spazio", () => {
    const names = ["Senza titolo", "Senza titolo 1"];
    const tail = distinctiveTails(names)[1]!;
    expect([names[1]!.slice(0, tail), names[1]!.slice(tail)]).toEqual(["Senza ", "titolo 1"]);
  });

  it("testa e coda tengono gli spazi in fondo e in cima, senza andare a capo", () => {
    for (const part of [".tab-name-head", ".tab-name-tail"]) {
      expect(declarations(skin, part)["white-space"], part).toBe("pre");
    }
  });
});
