// Le regole di pelle della finestra «Importa note» e dei nomi dell'albero.
// L'aspetto vero lo guarda il banco (due luci, 1280 e 700 px); qui si tengono
// le regole che lo fanno, perché happy-dom non disegna.
import { describe, expect, it } from "vitest";
import launcher from "./skin/launcher.css?raw";
import tree from "./skin/tree.css?raw";

/// Le dichiarazioni delle regole il cui selettore è esattamente `selector`,
/// commenti tolti.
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

describe("la finestra «Importa note»", () => {
  it("le tendine non spingono il testo sul bordo in basso (UX-713)", () => {
    // Alte `--control-h` (controls.css): il padding verticale dei campi della
    // finestra, su WebKitGTK, spingeva il testo fuori dal centro.
    expect(declarations(launcher, ".modale .palette-form select")["padding-block"]).toBe("0");
  });

  it("sotto un file trascinato si accende col filo dei punti di rilascio (UX-314)", () => {
    expect(declarations(launcher, ".modale .note-import[data-drop-hot]")).toMatchObject({
      outline: "2px solid var(--accent)",
      "outline-offset": "-2px",
    });
  });
});

describe("i nomi lunghi dell'albero (UX-410)", () => {
  it("l'inizio in comune si stringe per primo, la parte che distingue resta", () => {
    expect(declarations(tree, ".row-name.divisa").display).toBe("flex");
    expect(declarations(tree, ".row-name-head")).toMatchObject({ flex: "0 1 auto", "min-width": "3ch" });
    expect(declarations(tree, ".row-name-tail")).toMatchObject({ flex: "0 0 auto", "max-width": "calc(100% - 3ch)" });
    expect(declarations(tree, ".row-name-tail")["text-overflow"]).toBe("ellipsis");
  });
});
