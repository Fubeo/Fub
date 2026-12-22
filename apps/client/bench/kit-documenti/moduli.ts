// I moduli del documento sulla pagina del kit (T11 e T27 del piano
// `piano/cornice-office`): l'elenco degli stili, il modulo di uno stile e
// quello della formula, nei contenitori `stili`, `stile` ed `equazione`, con
// gli stili del simulatore (`dxStyles0` di `PLAN-ui/src/docx-model.js` 51-62,
// già risolti come li dà `styles.list`). Si aprono col clic vero sul loro
// pulsante, come fa il `prepara` della mappa
// (`conformita/documenti/moduli.mjs`).
import { EQ_START, openEquationForm, type InsertDeps } from "../../src/editors/documenti/bar/insert";
import { openStyleForm, openStyleMenu, type StyleMenuOptions } from "../../src/editors/documenti/bar/style-form";
import type { DocStyleEntry } from "../../src/editors/documenti/bar/spec";
import type { Lifetime } from "../../src/ui/lifetime";

const STYLES: readonly DocStyleEntry[] = [
  { id: "p", name: "Testo normale", kind: "paragraph", quick: true, next: null, look: { font: "Cambria", size: 11, bold: false, italic: false, caps: false, color: null, spaceBefore: 0, spaceAfter: 7, lineSpacing: 1.15 } },
  { id: "h1", name: "Titolo 1", kind: "paragraph", quick: true, next: "p", look: { font: "Cambria", size: 20, bold: true, italic: false, caps: false, color: null, spaceBefore: 6, spaceAfter: 10, lineSpacing: 1.15 } },
  { id: "h2", name: "Titolo 2", kind: "paragraph", quick: true, next: "p", look: { font: "Cambria", size: 14.5, bold: true, italic: false, caps: false, color: null, spaceBefore: 12, spaceAfter: 5, lineSpacing: 1.15 } },
  { id: "h3", name: "Titolo 3", kind: "paragraph", quick: true, next: "p", look: { font: "Calibri", size: 11.5, bold: true, italic: false, caps: false, color: null, spaceBefore: 8, spaceAfter: 2, lineSpacing: 1.15 } },
  { id: "quote", name: "Citazione", kind: "paragraph", quick: true, next: null, look: { font: "Cambria", size: 11, bold: false, italic: true, caps: false, color: "5C5A55", spaceBefore: 4, spaceAfter: 10, lineSpacing: 1.15 } },
];

/// L'altezza dei contenitori il cui riquadro è più alto del solito.
const ROOM: Readonly<Record<string, string>> = { stile: "560px", equazione: "340px" };

/// Un contenitore con il pulsante che apre il suo riquadro.
function sample(stato: string, label: string, open: (anchor: HTMLElement, host: HTMLElement) => void): HTMLElement {
  const box = document.createElement("div");
  box.className = "kit-of";
  box.dataset.kitOf = stato;
  box.style.position = "relative";
  box.style.minHeight = ROOM[stato] ?? "300px";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "of-btn";
  button.dataset.kitApre = "";
  button.textContent = label;
  button.addEventListener("click", () => open(button, box));
  box.append(button);
  return box;
}

const options = (host: HTMLElement): StyleMenuOptions => ({
  styles: STYLES,
  current: "p",
  under: { font: "Cambria", size: 11, bold: false, italic: false, color: "" },
  editable: true,
  host,
  apply: () => {},
  save: () => {},
  back: () => {},
});

/// Un vassoio senza motore: il modulo della formula scrive a vuoto.
const insertDeps = (lifetime: Lifetime): InsertDeps => ({
  send: () => {},
  run: async () => true,
  media: { picture: null, drawing: null },
  link: () => {},
  back: () => {},
  alive: () => !lifetime.closed,
  lifetime,
});

export function renderDocumentForms(lifetime: Lifetime, section: (title: string, column: "left" | "right", ...content: Node[]) => void): void {
  const note = (t: string): HTMLElement => {
    const p = document.createElement("p");
    p.className = "nota";
    p.textContent = t;
    return p;
  };
  section(
    "I moduli del documento",
    "left",
    note("L'elenco degli stili: ognuno nel suo aspetto"),
    sample("stili", "Stili", (anchor, host) => openStyleMenu(anchor, options(host))),
    note("Il modulo di uno stile: «Testo normale»"),
    sample("stile", "Modifica lo stile", (anchor, host) => openStyleForm(anchor, STYLES[0]!, options(host))),
    note("Il modulo della formula"),
    sample("equazione", "Modifica la formula", (anchor, host) => openEquationForm(anchor, insertDeps(lifetime), EQ_START, { host })),
  );
}
