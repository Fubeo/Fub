// Le figure dell'astuccio comune e della barretta del lazo (portate da `PLAN-ui/src/icons.js`, T18).
// Le figure già presenti nel tema base (`close`, `plus`, `trash`) si riusano direttamente.
import { icon, registerIcon } from "../../ui/icons";
import type { Teardown } from "../../ui/lifetime";

const dot = (x: number, y: number, r = 0.6): string =>
  `M${x} ${y - r}a${r} ${r} 0 1 0 0 ${2 * r}a${r} ${r} 0 0 0 0-${2 * r}z`;

export const PEN_CASE_ICONS: Readonly<Record<string, readonly string[]>> = {
  cursor: ["M6.5 4.25v13.6l3.4-3.1 2.3 5 2.2-1-2.3-5h4.7z"],
  hand: [
    "M8.5 12.5V6.75a1.5 1.5 0 0 1 3 0V11",
    "M11.5 10.5V5.5a1.5 1.5 0 0 1 3 0v5",
    "M14.5 10.75V7a1.5 1.5 0 0 1 3 0v6.75c0 3.6-2.4 6-5.75 6-2.6 0-4-1.2-5.25-3.25l-2-3.4a1.4 1.4 0 0 1 2.3-1.6l1.7 2",
  ],
  "zoom-in": ["M16.6 8.3A6.5 6.5 0 1 1 13.25 4.6", "M15.25 15.25L20 20", "M10.5 8v5M8 10.5h5"],
  nib: [
    "M5 19L7.76 11.58L10.02 10.73L13.27 13.98L12.42 16.24z",
    "M5 19L8.54 15.46",
    "M10.02 10.73L15.11 5.64A2.3 2.3 0 0 1 18.36 8.89L13.27 13.98",
  ],
  highlighter: [
    "M6.46 14.85L5.12 16.2L6.74 19.94L9.15 17.54",
    "M6.46 14.85L6.6 12.73L13.89 5.45A1.5 1.5 0 0 1 16.01 5.45L18.55 7.99A1.5 1.5 0 0 1 18.55 10.11L11.27 17.4L9.15 17.54z",
    "M8.72 10.61L13.39 15.28",
  ],
  eraser: [
    "M8.25 19.25l-3.4-3.4a2 2 0 0 1 0-2.83l7.9-7.9a2 2 0 0 1 2.83 0l4.6 4.6a2 2 0 0 1 0 2.83l-6.7 6.7",
    "M8.25 19.25h11",
    "M8.6 9.3l6.6 6.6",
  ],
  lasso: [
    "M12 5.25c4.3 0 7.5 2.2 7.5 5s-3.2 5-7.5 5-7.5-2.2-7.5-5 3.2-5 7.5-5z",
    "M9.5 15c.4 2 0 3.5-1.75 4.5",
  ],
  rect: ["M15.5 18H7.5A2.5 2.5 0 0 1 5 15.5v-7A2.5 2.5 0 0 1 7.5 6h9A2.5 2.5 0 0 1 19 8.5v6", dot(18.6, 17.6, 0.9)],
  diamond: ["M13.2 18.3L12 19.5L4.5 12L12 4.5L19.5 12L16.6 14.9", dot(17.9, 16.6, 0.9)],
  ellipse: [
    "M15.6 17.3c-1.1.45-2.3.7-3.6.7-4.3 0-7.5-2.6-7.5-6s3.2-6 7.5-6 7.5 2.6 7.5 6c0 .9-.2 1.7-.6 2.5",
    dot(18, 16.3, 0.9),
  ],
  line: ["M7.3 16.7l9.4-9.4", dot(5.9, 18.1, 1.1) + dot(18.1, 5.9, 1.1)],
  "arrow-up-right": ["M5.75 18.25L18 6", "M10.75 5.75h7.5v7.5"],
  sticky: [
    "M7.5 4.5h9a3 3 0 0 1 3 3v5.75l-6.25 6.25H7.5a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3z",
    "M19.5 13.25h-4.25a2 2 0 0 0-2 2v4.25",
  ],
  cover: ["M5 6.5h14", "M6.75 10h7a2 2 0 0 1 0 4h-7a2 2 0 0 1 0-4z", "M6.75 12h7", "M18 12h1", "M5 17.5h9.5"],
  "dock-bottom": [
    "M7.25 4.75h9.5a2.5 2.5 0 0 1 2.5 2.5v9.5a2.5 2.5 0 0 1-2.5 2.5h-9.5a2.5 2.5 0 0 1-2.5-2.5v-9.5a2.5 2.5 0 0 1 2.5-2.5z",
    "M9 15.25h6a.5.5 0 0 1 0 1h-6a.5.5 0 0 1 0-1z",
  ],
  "dock-left": [
    "M7.25 4.75h9.5a2.5 2.5 0 0 1 2.5 2.5v9.5a2.5 2.5 0 0 1-2.5 2.5h-9.5a2.5 2.5 0 0 1-2.5-2.5v-9.5a2.5 2.5 0 0 1 2.5-2.5z",
    "M8.75 9v6a.5.5 0 0 1-1 0V9a.5.5 0 0 1 1 0z",
  ],
  "dock-right": [
    "M7.25 4.75h9.5a2.5 2.5 0 0 1 2.5 2.5v9.5a2.5 2.5 0 0 1-2.5 2.5h-9.5a2.5 2.5 0 0 1-2.5-2.5v-9.5a2.5 2.5 0 0 1 2.5-2.5z",
    "M16.25 9v6a.5.5 0 0 1-1 0V9a.5.5 0 0 1 1 0z",
  ],
  "pen-biro": ["M6.5 14.5L15.75 5.25a1.77 1.77 0 0 1 2.5 2.5L9 17", "M6.5 14.5L5 19l4-2", "M13.5 7.5l2.5 2.5"],
  "pen-brush": [
    "M19.25 4.75L13 11",
    "M11.75 12.25c-2.3-.6-4.25.9-4.25 3.25 0 1.4-.8 2.5-2.5 3 4 .9 7.6-1.1 6.75-6.25z",
    "M11.25 10.75l2 2",
  ],
  "pen-marker": [
    "M9.5 12.5l6-6a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2l-6 6",
    "M8.5 11.5l4 4",
    "M8.5 11.5L5 17.25 6.75 19l5.75-3.5",
  ],
  "pen-calli": ["M4.75 18.25c3-.25 4.25-2.75 5.5-5.25S12.75 8.75 15 8.5", "M14.25 9.75l4.5-4.5 1 1-4.5 4.5z"],
  shapes: [dot(8.5, 8.5, 3.75), "M13 12.75h6.25V19H13z", "M7.75 13.5l3.5 5.75h-7z"],
  replay: ["M5.25 12a6.75 6.75 0 1 0 2-4.8", "M5 4.75v3.5h3.5", "M10.75 9.6v4.8l3.9-2.4z"],
  stop: ["M8 6.75h8A1.25 1.25 0 0 1 17.25 8v8A1.25 1.25 0 0 1 16 17.25H8A1.25 1.25 0 0 1 6.75 16V8A1.25 1.25 0 0 1 8 6.75z"],
  undo: ["M8.75 5.5L4.75 9.5l4 4", "M4.75 9.5h9.25a4.75 4.75 0 0 1 0 9.5H11"],
  redo: ["M15.25 5.5l4 4-4 4", "M19.25 9.5H10a4.75 4.75 0 0 0 0 9.5h3"],
};

let mounted = 0;
let teardowns: Teardown[] = [];

export function usePenCaseIcons(): Teardown {
  if (mounted === 0) {
    // Un nome che un altro modulo disegna già (la barra fluttuante registra per sempre le sue
    // figure, alcune uguali a queste) resta il suo: registrarlo di nuovo lancerebbe, e
    // l'astuccio aperto dopo un disegno non si monterebbe.
    teardowns = Object.entries(PEN_CASE_ICONS)
      .filter(([name]) => icon(name) === "")
      .map(([name, paths]) => registerIcon(name, paths));
  }
  mounted += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    mounted -= 1;
    if (mounted > 0) return;
    for (const teardown of teardowns) teardown();
    teardowns = [];
  };
}
