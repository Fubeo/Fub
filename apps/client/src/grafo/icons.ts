// Le figure del grafo, col tratto delle icone della shell: griglia di 24,
// soltanto tracciati (portate da `PLAN-ui/icons.js`, T1).
//
// Si registrano in `ui/icons.ts` perché la barra, la plancia e il grafo locale
// le disegnino per nome e un tema le possa ridisegnare. Il conteggio dei
// montaggi registra alla prima vista e toglie all'ultima.
import { registerIcon } from "../ui/icons";
import type { Teardown } from "../ui/lifetime";

const dot = (x: number, y: number, r = 0.6): string =>
  `M${x} ${y - r}a${r} ${r} 0 1 0 0 ${2 * r}a${r} ${r} 0 0 0 0-${2 * r}z`;

const SHEET: readonly string[] = [
  "M13 3.75H8.5a3 3 0 0 0-3 3v10.5a3 3 0 0 0 3 3h7a3 3 0 0 0 3-3V9.25",
  "M13 3.75v3.5a2 2 0 0 0 2 2h3.5",
];

const FOLDER =
  "M4.25 7a2.5 2.5 0 0 1 2.5-2.5h2.6a2.5 2.5 0 0 1 1.9.87l.95 1.1a2.5 2.5 0 0 0 1.9.88h3.15a2.5 2.5 0 0 1 2.5 2.5v7.4a2.5 2.5 0 0 1-2.5 2.5H6.75a2.5 2.5 0 0 1-2.5-2.5z";

const BACK: readonly string[] = [
  "M4.75 12A7.25 7.25 0 1 0 12 4.75a7.85 7.85 0 0 0-5.43 2.2L4.75 8.75",
  "M4.75 4.75v4h4",
];

export const GRAFO_ICONS: Readonly<Record<string, readonly string[]>> = {
  "grafo-drop": ["M12 4.25s5.5 5.4 5.5 9.5a5.5 5.5 0 0 1-11 0c0-4.1 5.5-9.5 5.5-9.5z"],
  "grafo-fit": [
    "M4.75 9V7.25a2.5 2.5 0 0 1 2.5-2.5H9M15 4.75h1.75a2.5 2.5 0 0 1 2.5 2.5V9M19.25 15v1.75a2.5 2.5 0 0 1-2.5 2.5H15M9 19.25H7.25a2.5 2.5 0 0 1-2.5-2.5V15",
  ],
  "grafo-folder": [FOLDER],
  "grafo-hand": [
    "M8.5 12.5V6.75a1.5 1.5 0 0 1 3 0V11",
    "M11.5 10.5V5.5a1.5 1.5 0 0 1 3 0v5",
    "M14.5 10.75V7a1.5 1.5 0 0 1 3 0v6.75c0 3.6-2.4 6-5.75 6-2.6 0-4-1.2-5.25-3.25l-2-3.4a1.4 1.4 0 0 1 2.3-1.6l1.7 2",
  ],
  "grafo-heat": [
    "M12 4.25c.4 3.3-4.5 4.9-4.5 9.4a4.5 4.5 0 0 0 9 0c0-1.75-.75-3.1-1.75-4.25-.25 1.4-.9 2.25-1.75 2.75.35-2.9-.4-5.6-1-7.9z",
  ],
  "grafo-magnet": [
    "M6.75 5.25v6.5a5.25 5.25 0 0 0 10.5 0v-6.5h-3.5v6.5a1.75 1.75 0 0 1-3.5 0v-6.5z",
    "M6.75 8.5h3.5M13.75 8.5h3.5",
  ],
  "grafo-min": ["M6.5 12h11"],
  "grafo-note": SHEET,
  "grafo-owl": [
    "M7.15 5.65a4.75 4.75 0 1 0 0 9.5 4.75 4.75 0 0 0 0-9.5z",
    "M16.85 5.65a4.75 4.75 0 1 0 0 9.5 4.75 4.75 0 0 0 0-9.5z",
    "M7.15 10.4h.01M16.85 10.4h.01",
    "M10.5 16.6l1.5 2.4 1.5-2.4",
  ],
  "grafo-pause": ["M8.5 5.5v13M15.5 5.5v13"],
  "grafo-play": [
    "M8.25 6.2v11.6a.9.9 0 0 0 1.37.77l9.3-5.8a.9.9 0 0 0 0-1.54l-9.3-5.8a.9.9 0 0 0-1.37.77z",
  ],
  "grafo-restore": BACK,
  "grafo-route": [
    dot(6, 18, 1.75),
    "M20.25 6a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0z",
    "M7.75 16.25c2.5-2.5.5-5.5 4-6.5s3.6-1.4 4.45-2.35",
  ],
  "grafo-shake": ["M8 8.5L4.5 12 8 15.5M16 8.5l3.5 3.5-3.5 3.5", "M4.5 12h15"],
  "grafo-snow": [
    "M12 3.75v16.5M4.85 7.9l14.3 8.2M4.85 16.1l14.3-8.2",
    "M9.75 4.75L12 7l2.25-2.25M9.75 19.25L12 17l2.25 2.25",
  ],
  "grafo-step": [
    "M6.5 6.2v11.6a.9.9 0 0 0 1.37.77l7.6-5.8a.9.9 0 0 0 0-1.54l-7.6-5.8a.9.9 0 0 0-1.37.77z",
    "M18.25 5.75v12.5",
  ],
  "grafo-stir": ["M12 12a2.25 2.25 0 1 1 2.25 2.25A4.75 4.75 0 1 1 9 9.5a7.25 7.25 0 0 1 10.5 6.5"],
  "grafo-wave": [
    dot(12, 12, 1.2),
    "M8.3 15.7a5.25 5.25 0 0 1 0-7.4M15.7 8.3a5.25 5.25 0 0 1 0 7.4",
    "M5.5 18.5a9.2 9.2 0 0 1 0-13M18.5 5.5a9.2 9.2 0 0 1 0 13",
  ],
};

let mounted = 0;
let teardowns: Teardown[] = [];

/// Registra le figure del grafo per una vista che si monta; la teardown le smonta.
export function useGrafoIcons(): Teardown {
  if (mounted === 0) {
    teardowns = Object.entries(GRAFO_ICONS).map(([name, paths]) => registerIcon(name, paths));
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
