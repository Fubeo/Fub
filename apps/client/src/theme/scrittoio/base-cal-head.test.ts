// Al telefono la scelta della data del calendario della Base si stringeva
// accanto al mese e ai tre bottoni fino a «cons…» (350 px di testa, 71 px di
// menu per «consegna»). Ora va a capo su una riga sua. La misura vera l'ha
// guardata il banco (scena `mobile-base-calendario`, due luci: menu largo 84
// px, nome intero); qui si tiene la regola, dentro le sole regole del
// foglio stretto, perché al computer la scelta resta in fondo alla stessa riga.
import { describe, expect, it } from "vitest";
import editors from "./skin/base-views.css?raw";

/// Il prefisso delle regole del foglio stretto (`ui/width-steps.ts`).
const PHONE = ':where(.pane-editor[data-sotto~="560px"]) ';

/// Le regole del foglio stretto, col prefisso tolto: il calendario in colonna.
function phoneRules(text: string): string {
  let out = "";
  for (const rule of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = rule[1]!.split(",").map((each) => each.trim());
    if (!selectors.every((each) => each.startsWith(PHONE))) continue;
    out += `${selectors.map((each) => each.slice(PHONE.length)).join(", ")} {${rule[2]}}\n`;
  }
  expect(out, "le regole del calendario nel foglio stretto").toMatch(/^\.base-cal-grid\b/m);
  return out;
}

/// Le regole fuori dal foglio stretto.
function wideRules(text: string): string {
  return [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((rule) => !rule[1]!.includes(PHONE.trim()))
    .map((rule) => rule[0])
    .join("\n");
}

/// Le dichiarazioni della regola il cui selettore è esattamente `selector`.
function declarations(css: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!rule[1]!.split(",").some((each) => each.trim() === selector)) continue;
    for (const line of rule[2]!.split(";")) {
      const [name, ...value] = line.split(":");
      if (name && value.length > 0) out[name.trim()] = value.join(":").trim();
    }
  }
  return out;
}

describe("la scelta della data del calendario, al telefono", () => {
  const css = editors.replace(/\/\*[\s\S]*?\*\//g, "");
  const phone = phoneRules(css);

  it("la testa va a capo", () => {
    expect(declarations(phone, ".base-cal-head")["flex-wrap"]).toBe("wrap");
  });

  it("la scelta prende una riga sua, senza la spinta a destra", () => {
    const key = declarations(phone, ".base-cal-head > .base-view-key");
    expect(key.flex).toMatch(/\b100%$/);
    expect(key["margin-left"]).toBe("0");
  });

  it("al computer resta in fondo alla riga del mese", () => {
    const outside = wideRules(css);
    expect(declarations(outside, ".base-cal-head")["flex-wrap"]).toBeUndefined();
    expect(declarations(outside, ".base-cal-head > .base-view-key")["margin-left"]).toBe("auto");
  });
});
