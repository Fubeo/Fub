// «Aggiungi una proprietà» nel modulo «Nuova nota da un modello»: un bottone
// secondario del dialogo, non un testo. Ha la velatura, la misura e i gesti
// delle azioni secondarie della stessa scatola (`.palette-actions button`), un
// bersaglio di almeno 24 px e l'anello del fuoco comune a tutta l'app.
import { describe, expect, it } from "vitest";
import launcher from "./skin/launcher.css?raw";
import structure from "./structure.css?raw";
import sheetLight from "./sheet-light.css?raw";
import sheetDark from "./sheet-dark.css?raw";

/// Le dichiarazioni delle regole fra i cui selettori c'è esattamente `selector`.
function declarations(css: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const rule of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!rule[1]!.split(",").some((each) => each.trim() === selector)) continue;
    for (const line of rule[2]!.split(";")) {
      const [name, ...value] = line.split(":");
      if (name && value.length > 0) out[name.trim()] = value.join(":").trim();
    }
  }
  return out;
}

const ADD = ".modale .palette-props-add";
const SECONDARY = ".modale .palette-actions button";

describe("«Aggiungi una proprietà» della palette", () => {
  it("ha la velatura e la misura dei bottoni secondari del dialogo", () => {
    const add = declarations(launcher, ADD);
    const secondary = declarations(launcher, SECONDARY);
    expect(add.background).toBe("var(--overlay-hover)");
    for (const name of ["min-height", "padding", "border", "border-radius", "background", "color", "font-weight", "cursor"]) {
      expect(add[name], name).toBe(secondary[name]);
    }
  });

  it("sotto il puntatore e alla pressione fa ciò che fanno i secondari", () => {
    expect(declarations(launcher, `${ADD}:hover`).background).toBe(declarations(launcher, `${SECONDARY}:hover`).background);
    expect(declarations(launcher, `${ADD}:active`).transform).toBe(declarations(launcher, `${SECONDARY}:active`).transform);
  });

  it("è alto almeno 24 px in tutte e due le luci", () => {
    expect(declarations(launcher, ADD)["min-height"]).toBe("var(--control-h)");
    for (const sheet of [sheetLight, sheetDark]) {
      const height = /--control-h:\s*(\d+)px/.exec(sheet);
      expect(height).not.toBeNull();
      expect(Number(height![1])).toBeGreaterThanOrEqual(24);
    }
  });

  it("col fuoco da tastiera ha l'anello comune, che nessuna regola sua toglie", () => {
    expect(declarations(structure, ":focus-visible").outline).toBe("var(--focus-ring-width) solid var(--focus-ring)");
    const bare = launcher.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const rule of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!rule[1]!.includes("palette-props-add")) continue;
      expect(rule[2], rule[1]).not.toMatch(/outline\s*:/);
    }
  });
});
