// I moduli del documento sulla pagina del kit (T11 e T27 del piano
// `piano/cornice-office`): l'elenco degli stili e il modulo di uno stile, nei
// contenitori `stili` e `stile`, con gli stili del simulatore (`dxStyles0` di
// `PLAN-ui/src/docx-model.js` 51-62, già risolti come li dà `styles.list`).
// Si aprono col clic vero sul loro pulsante, come fa il `prepara` della mappa
// (`conformita/documenti/moduli.mjs`). Il modulo della formula (`equazione`)
// aspetta ancora il suo lavoro.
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

/// Un contenitore con il pulsante che apre il suo riquadro.
function sample(stato: string, label: string, open: (anchor: HTMLElement, host: HTMLElement) => void): HTMLElement {
  const box = document.createElement("div");
  box.className = "kit-of";
  box.dataset.kitOf = stato;
  box.style.position = "relative";
  box.style.minHeight = stato === "stile" ? "560px" : "300px";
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

export function renderDocumentForms(_lifetime: Lifetime, section: (title: string, column: "left" | "right", ...content: Node[]) => void): void {
  const note = (t: string): HTMLElement => {
    const p = document.createElement("p");
    p.className = "nota";
    p.textContent = t;
    return p;
  };
  section(
    "I moduli degli stili",
    "left",
    note("L'elenco degli stili: ognuno nel suo aspetto"),
    sample("stili", "Stili", (anchor, host) => openStyleMenu(anchor, options(host))),
    note("Il modulo di uno stile: «Testo normale»"),
    sample("stile", "Modifica lo stile", (anchor, host) => openStyleForm(anchor, STYLES[0]!, options(host))),
  );
}
