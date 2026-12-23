// Le figure delle card (simulatore, `settings-preview.js`, `pvArt` e
// `pvFigs`): un disegno per ogni scelta, fatto di HTML e CSS, che mostra che
// cosa succede a sceglierla. Le classi sono quelle del simulatore (`fg-*`).
//
// Differenze dal simulatore, ognuna col suo perché:
// - `.set-fig` e `.set-art` sono un elemento solo, `.setting-card-art`, che
//   porta la scelta in `data-choice`;
// - le classi corte dei pezzi (`s`, `l`, `we`) prendono il prefisso `fg-`, e i
//   campioni dei caratteri stanno in `.setting-face-big` e
//   `.setting-face-line`: l'anatomia della pelle vuole hook unici;
// - la riga di `fg-mode` sta in `fg-line`, col cursore fuori: in una card
//   stretta il testo finisce coi puntini e il cursore, che distingue Live da
//   Lettura, resta;
// - i valori sono quelli dell'host: «Come il sistema» è vuoto, il documento
//   segue `file` o `adattato`;
// - la famiglia dei caratteri la dà la serie montata (`themeSeries`), la
//   stessa che poi veste l'app, non la tabella `setFont`.
import { themeSeries } from "../../../../theme/theme";
import type { Lifetime } from "../../../../ui/lifetime";
import { firstDay, previewDate, previewHour, previewLink, weekdayLetters } from "./campioni";
import { pwHTML, pwPaint, type PreviewGet } from "./finestrina";

export type FaceKind = "read" | "ui" | "mono";

const SAMPLE: Readonly<Record<FaceKind, string>> = {
  read: "Le luci arrivano",
  ui: "Apri accanto",
  mono: "fn(x) → 0",
};

/// Il carattere di una voce dei caratteri: la famiglia che la serie le dà.
export function fontOf(kind: FaceKind, value: string): string {
  const series = themeSeries();
  const fonts = kind === "read" ? series.readingFonts : kind === "ui" ? series.uiFonts : series.monoFonts;
  return (fonts && fonts[value]) ?? "";
}

/// Le voci in cui «Come il sistema» affianca le due finestrine che può dare.
const SYSTEM_PAIR: Readonly<Record<string, readonly [string, string]>> = {
  "appearance.theme": ["light", "dark"],
  "appearance.contrast": ["normal", "high"],
};

/// Una figura: la sua classe e il suo disegno.
type Figure = readonly [name: string, html: string];

function textFigure(face: string | undefined, value: string): Figure | null {
  switch (face) {
    case "read":
    case "ui":
    case "mono":
      return ["setting-face", `<span class="setting-face-big">Ag</span><span class="setting-face-line">${SAMPLE[face]}</span>`];
    case "mode":
      return ["fg-mode", value === "source"
        ? '<b># Scaletta</b><i><span class="fg-line">Le **luci** arrivano</span><u></u></i>'
        : `<b>Scaletta</b><i><span class="fg-line">Le <strong>luci</strong> arrivano</span>${value === "reading" ? "" : "<u></u>"}</i>`];
    case "reveal": {
      const mark = value === "mai" ? "" : "<em>**</em>";
      const [open, close] = value === "riga" ? ["<em>[[</em>", "<em>]]</em>"] : ["", ""];
      return ["fg-rev", `<i>Le ${mark}<strong>lu<u></u>ci</strong>${mark}</i><i>da ${open}<a>Prestiti</a>${close}</i>`];
    }
    case "link":
      return ["fg-code", `<code>${value === "wiki" ? "[[Anna]]" : "[Anna](Anna.md)"}</code>`];
    // Il testo lo scrive `paintFigures`: dipende da come si scrivono i link.
    case "path":
      return ["fg-code", "<code></code>"];
    case "date":
      return ["fg-code", `<code>${previewDate(value)}</code>`];
    case "clock":
      return ["fg-clock", `<b>${previewHour(value)}</b>`];
    default:
      return null;
  }
}

function weekFigure(value: string): Figure {
  const first = firstDay(value);
  const letters = weekdayLetters();
  return ["fg-week", letters.map((_, i) => {
    const day = (first + i) % 7;
    return `<i${day === 0 || day === 6 ? ' class="fg-we"' : ""}>${letters[day]}</i>`;
  }).join("")];
}

function figureOf(key: string, art: string | undefined, face: string | undefined, value: string): Figure | null {
  switch (art) {
    case "win":
      return ["fg-win", value === "" && SYSTEM_PAIR[key] ? pwHTML() + pwHTML() : pwHTML()];
    case "tx":
      return textFigure(face, value);
    case "diagram":
      return ["fg-dia", "<i></i><s></s><i></i><s></s><i></i>"];
    case "doc":
      return ["fg-doc", "<i><b></b><u></u><u></u><u></u></i>"];
    case "bar":
      return ["fg-bar", `<span>${"<i></i>".repeat(value === "completa" ? 11 : value === "compatta" ? 4 : 0)}</span><u></u><u class="fg-s"></u><u></u>`];
    case "peek":
      return ["fg-peek", '<i><u></u><u class="fg-l"></u><u></u></i><b><u></u><u></u></b>'];
    case "props":
      return ["fg-props", value === "source"
        ? "<code>---</code><code>stato: in corso</code><code>---</code><b></b>"
        : `${value === "visible" ? "<i><u></u><u></u></i><i><u></u><u></u></i>" : ""}<b></b><s></s><s></s>`];
    case "week":
      return weekFigure(value);
    default:
      return null;
  }
}

/// Il riquadro con la figura di una scelta, o `null` se la voce non ne ha una:
/// una card senza figura non porta un riquadro vuoto. Le figure che dipendono
/// da altre voci le dipinge `paintFigures`, quando la riga è nella pagina.
export function cardFigure(key: string, art: string | undefined, face: string | undefined, value: string): HTMLElement | null {
  const figure = figureOf(key, art, face, value);
  if (!figure) return null;
  const [name, html] = figure;
  const box = document.createElement("span");
  box.className = `setting-card-art ${name}`;
  box.setAttribute("aria-hidden", "true");
  box.dataset.choice = value;
  box.innerHTML = html;
  if (name === "setting-face") box.style.fontFamily = fontOf(face as FaceKind, value);
  if (name === "fg-win" || face === "path") box.dataset.figure = key;
  return box;
}

/// Ridipinge le figure che dipendono da altre voci: ogni finestrina mostra
/// «che cosa succede se scelgo questa», col resto com'è adesso, e il percorso
/// di un link segue il modo di scriverlo.
export function paintFigures(root: ParentNode, get: PreviewGet): void {
  for (const box of root.querySelectorAll<HTMLElement>(".setting-card-art[data-figure]")) {
    const key = box.dataset.figure!;
    const value = box.dataset.choice ?? "";
    const code = box.querySelector("code");
    if (code) code.textContent = previewLink(String(get("files.link-style") ?? ""), value);
    box.querySelectorAll<HTMLElement>(".pw").forEach((win, half) => {
      const shown = value === "" ? SYSTEM_PAIR[key]?.[half] ?? value : value;
      pwPaint(win, (asked) => (asked === key ? shown : get(asked)));
    });
  }
}

/// Tiene le finestrine nella luce e nel contrasto del sistema, dove una voce
/// lo segue: il sistema può cambiarli con le impostazioni aperte. `lifetime` è
/// quella dell'apertura: chiuse le impostazioni, nessuno ascolta più.
export function followSystem(lifetime: Lifetime, repaint: () => void): void {
  if (typeof matchMedia !== "function") return;
  for (const query of ["(prefers-color-scheme: dark)", "(prefers-contrast: more)"]) {
    // Una funzione per ogni domanda: happy-dom tiene sulla funzione il suo
    // ascolto di `resize`, e con la stessa su due domande ne toglie uno solo.
    lifetime.listen(matchMedia(query), "change", () => repaint());
  }
}
