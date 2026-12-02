// Le misure della lavagna e del telefono (UX-037, UX-209, UX-211). Il banco le
// ha prese dal vero (schede da 24 px su due file con dodici schede, il 100 %
// alto 24, l'ultima scheda viva sopra il tondo a fine corsa, «Di serie»
// intero nella barra dell'esportazione); qui si tengono le regole che le danno.
import { describe, expect, it } from "vitest";
import frame from "./skin/frame.css?raw";
import shellMobile from "../../shells/mobile/mobile.css?raw";
import scrittoioMobile from "../../shells/scrittoio/mobile/mobile.css?raw";

const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");

/// Il corpo del blocco `@media` scritto esattamente come `query`.
function media(css: string, query: string): string {
  const text = bare(css);
  const start = text.indexOf(`@media ${query} {`);
  expect(start, `il blocco @media ${query}`).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = text.indexOf("{", start); i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(text.indexOf("{", start) + 1, i);
  }
  throw new Error(`blocco @media ${query} non chiuso`);
}

/// Le dichiarazioni delle regole fuori da ogni @media il cui selettore (o uno
/// dei selettori della lista) è esattamente `selector`.
function declarations(css: string, selector: string, topLevelOnly = true): Record<string, string> {
  let text = bare(css);
  if (topLevelOnly) {
    // Toglie i blocchi annidati (@media, @supports): restano le regole di primo livello.
    let previous = "";
    while (previous !== text) {
      previous = text;
      text = text.replace(/@[^{}]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
    }
  }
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

describe("le schede dell'ispettore (UX-037)", () => {
  it("il pozzetto è una griglia di caselle di almeno 24 px, che va a capo", () => {
    const tabs = declarations(frame, ".inspector-tabs");
    expect(tabs.display).toBe("grid");
    expect(tabs["grid-template-columns"]).toBe("repeat(auto-fit, minmax(24px, 1fr))");
    expect(tabs["flex-wrap"]).toBeUndefined();
  });

  it("la scheda non si stringe sotto i 24 px", () => {
    const tab = declarations(frame, ".inspector-tab");
    expect(tab["min-width"]).toBe("24px");
    expect(tab.flex).toBeUndefined();
  });

  it("al telefono la casella è larga quanto la scheda da un dito, 44 px", () => {
    expect(declarations(shellMobile, ':root[data-client-shell="mobile"] .inspector-tabs')["grid-template-columns"]).toBe(
      "repeat(auto-fit, minmax(44px, 1fr))",
    );
  });
});

describe("i bottoni della banda di stato (UX-037)", () => {
  it("sono alti 24 px, e stanno nella banda di 26", () => {
    expect(declarations(frame, ".status-item--button")["min-height"]).toBe("24px");
  });
});

describe("il tondo della modalità al telefono (UX-209)", () => {
  const block = media(scrittoioMobile, "(max-width: 599px), (max-height: 500px)");
  const pane = ':root[data-client-shell="mobile"] .pane:has(> .pane-mode-current:not([hidden])) .pane-editor[data-markdown-mode]';

  it("il tondo sta in basso a destra, alto un dito, a --space-6 dal bordo", () => {
    const round = declarations(block, ':root[data-client-shell="mobile"] .pane > .pane-mode-current:not([hidden])', false);
    expect(round).toMatchObject({ bottom: "var(--space-6)", height: "var(--touch)" });
  });

  it("la fine della nota gli lascia il posto: il tondo più la sua aria sopra e sotto", () => {
    const room = "calc(var(--touch) + 2 * var(--space-6))";
    expect(declarations(block, `${pane} .cm-content`, false)["padding-bottom"]).toBe(room);
    expect(declarations(block, `${pane} > .pane-preview.markdown-preview`, false)["padding-bottom"]).toBe(room);
  });
});

describe("la barra dell'esportazione al telefono (UX-211)", () => {
  const block = media(scrittoioMobile, "(max-width: 520px)");
  const phone = ':root[data-client-shell="mobile"]';

  it("va in due file, e a capo va lo spaziatore", () => {
    expect(declarations(block, `${phone} .export-top`, false)).toMatchObject({ "flex-wrap": "wrap", height: "auto" });
    expect(declarations(block, `${phone} .export-top > .export-spacer`, false).flex).toBe("0 0 100%");
  });

  it("il profilo prende quanto avanza, senza tetto", () => {
    expect(declarations(block, `${phone} .export-profile`, false)).toMatchObject({ flex: "1 1 auto", "max-width": "none" });
  });
});
