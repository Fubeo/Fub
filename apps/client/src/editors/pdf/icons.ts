// Le figure della nuova vista PDF (portate da `PLAN-ui/src/icons.js`, T3).
// Si registrano al montaggio e si tolgono allo smontaggio dell'ultima vista.
import { registerIcon } from "../../ui/icons";
import type { Teardown } from "../../ui/lifetime";

const PANEL = "M7.5 4.5h9a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3z";

export const PDF_ICONS: Readonly<Record<string, readonly string[]>> = {
  "pdf-caret-up": ["M7.25 14.25L12 9.5l4.75 4.75"],
  "pdf-fit-page": [
    "M4.75 9V7.25a2.5 2.5 0 0 1 2.5-2.5H9M15 4.75h1.75a2.5 2.5 0 0 1 2.5 2.5V9M19.25 15v1.75a2.5 2.5 0 0 1-2.5 2.5H15M9 19.25H7.25a2.5 2.5 0 0 1-2.5-2.5V15",
  ],
  "pdf-fit-width": ["M3 12h18", "M7 8l-4 4 4 4", "M17 8l4 4-4 4"],
  "pdf-owl": [
    "M7.15 5.65a4.75 4.75 0 1 0 0 9.5 4.75 4.75 0 0 0 0-9.5z",
    "M16.85 5.65a4.75 4.75 0 1 0 0 9.5 4.75 4.75 0 0 0 0-9.5z",
    "M7.15 10.4h.01M16.85 10.4h.01",
    "M10.5 16.6l1.5 2.4 1.5-2.4",
  ],
  "pdf-pencil": ["M5 19l.85-3.85L16.4 4.6a2.05 2.05 0 0 1 2.9 2.9L8.85 18.15z"],
  "pdf-thumbs": [PANEL, "M10 4.75v14.5", "M6.5 8.25h1.25M6.5 11.25h1.25M6.5 14.25h1.25"],
};

let mounted = 0;
let teardowns: Teardown[] = [];

export function usePdfIcons(): Teardown {
  if (mounted === 0) {
    teardowns = Object.entries(PDF_ICONS).map(([name, paths]) => registerIcon(name, paths));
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
