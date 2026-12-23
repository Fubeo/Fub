// Le icone che la cornice Scrittoio aggiunge al set della shell.
//
// Passano da `registerIcon`, come quelle di ogni modulo: stessa griglia, stesso
// tratto, soltanto tracciati. Un nome già disegnato non si ridefinisce, quindi
// qui stanno solo figure che il set di serie non ha.
import { registerIcon } from "../../ui/icons";
import type { Lifetime } from "../../ui/lifetime";

const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  "arrow-left": ["M19 12H5.25M10.75 6.5L5.25 12l5.5 5.5"],
  "arrow-right": ["M5 12h13.75M13.25 6.5l5.5 5.5-5.5 5.5"],
  "panel-left": ["M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M9 4v16"],
  sun: ["M12 8.25a3.75 3.75 0 1 0 0 7.5a3.75 3.75 0 0 0 0-7.5z", "M12 3.75h.01M12 20.25h.01M3.75 12h.01M20.25 12h.01M6.2 6.2h.01M17.8 6.2h.01M6.2 17.8h.01M17.8 17.8h.01"],
  moon: ["M19.75 14.5A8 8 0 0 1 9.5 4.25a8 8 0 1 0 10.25 10.25z"],
  // `icons.js` del simulatore: tre fogli impilati, per «Nuovo disegno».
  layers: ["M12 4.25l7.75 4.1L12 12.45 4.25 8.35z", "M4.25 12.2L12 16.3l7.75-4.1", "M4.25 16L12 20.1l7.75-4.1"],
  help: ["M19.25 8.6A8 8 0 1 1 15.4 4.75", "M9.75 9.6a2.35 2.35 0 1 1 3.55 2c-.8.5-1.3 1-1.3 2", "M12 16.75h.01"],
  "caret-down": ["M7.25 9.75L12 14.5l4.75-4.75"],
  plus: ["M12 5.25v13.5M5.25 12h13.5"],
  check: ["M5.5 12.5l4.25 4.25L18.5 7.5"],
  star: ["M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"],
  command: ["M9 9V6.5A2.5 2.5 0 1 0 6.5 9H9zM9 9h6M9 9v6M15 9V6.5A2.5 2.5 0 1 1 17.5 9H15zM15 9v6M15 15h-6M15 15v2.5a2.5 2.5 0 1 0 2.5-2.5H15zM9 15v2.5A2.5 2.5 0 1 1 6.5 15H9z"],
  hash: ["M9 4L7 20M17 4l-2 16M4 9h17M3 15h17"],
  heading: ["M6 5v14M18 5v14M6 12h12"],
  "line-number": ["M5 7h2v10M4 17h4", "M12 8h8M12 12h8M12 16h5"],
  focus: ["M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3"],
  cloud: ["M7.5 18.75a4 4 0 0 1-.75-7.93 5.75 5.75 0 0 1 11.2 1.18 3.4 3.4 0 0 1-.7 6.75z"],
  split: ["M7.5 4.5h9a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3z", "M12 4.5v15"],
  ring: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z"],
  // La maniglia dei blocchi (E2): i due occhi del marchio, due punti pieni
  // affiancati (un anello e il suo centro, col tratto di serie); presi, si
  // socchiudono in due archetti.
  "grip-eyes": [
    "M5.45 12a1.75 1.75 0 1 0 3.5 0a1.75 1.75 0 1 0-3.5 0M6.4 12a.8 .8 0 1 0 1.6 0a.8 .8 0 1 0-1.6 0",
    "M15.05 12a1.75 1.75 0 1 0 3.5 0a1.75 1.75 0 1 0-3.5 0M16 12a.8 .8 0 1 0 1.6 0a.8 .8 0 1 0-1.6 0",
  ],
  "grip-eyes-held": ["M4.5 11.1q2.55 2.4 5.1 0", "M14.4 11.1q2.55 2.4 5.1 0"],
  desk: ["M7.25 4.5h2.5a2.75 2.75 0 0 1 2.75 2.75v2.5a2.75 2.75 0 0 1-2.75 2.75h-2.5A2.75 2.75 0 0 1 4.5 9.75v-2.5A2.75 2.75 0 0 1 7.25 4.5z", "M16 4.5h1.75a1.75 1.75 0 0 1 1.75 1.75v1a1.75 1.75 0 0 1-1.75 1.75H16a1.75 1.75 0 0 1-1.75-1.75v-1A1.75 1.75 0 0 1 16 4.5z", "M15.5 12.5h1.25a2.75 2.75 0 0 1 2.75 2.75v1.5a2.75 2.75 0 0 1-2.75 2.75h-1.5a2.75 2.75 0 0 1-2.75-2.75v-1.25", "M6.25 15.5h2a1.75 1.75 0 0 1 1.75 1.75v.5a1.75 1.75 0 0 1-1.75 1.75h-2a1.75 1.75 0 0 1-1.75-1.75v-.5A1.75 1.75 0 0 1 6.25 15.5z"],
  // `icons.js` del simulatore: la linguetta «Cella» del margine di un foglio
  // la mostra prima che arrivino i riquadri (`editors/grid/riquadri/pannelli.ts`).
  "f-xlsx": [
    "M13 3.75H8.5a3 3 0 0 0-3 3v10.5a3 3 0 0 0 3 3h7a3 3 0 0 0 3-3V9.25",
    "M13 3.75v3.5a2 2 0 0 0 2 2h3.5",
    "M5.5 12.25h13M5.5 16.25h13M10.5 12.25v8",
  ],
  // Le pagine di un PDF nella tavola dei file aperti (`icons.js`, `pdf`).
  "f-pdf": [
    "M13 3.75H8.5a3 3 0 0 0-3 3v10.5a3 3 0 0 0 3 3h7a3 3 0 0 0 3-3V9.25",
    "M13 3.75v3.5a2 2 0 0 0 2 2h3.5",
    "M8.75 13.25h6.5M8.75 16.5h4",
  ],
  // Il menu del vault del simulatore (`menus.js` 5; figure in `icons.js` 80 e
  // `dialoghi.js` 62–63): «Rinomina il vault…», «Importa note…», «Esporta il vault…».
  pencil: ["M5 19l.85-3.85L16.4 4.6a2.05 2.05 0 0 1 2.9 2.9L8.85 18.15z"],
  import: ["M4.75 14.25v2.5a2.5 2.5 0 0 0 2.5 2.5h9.5a2.5 2.5 0 0 0 2.5-2.5v-2.5", "M12 4.5v10", "M8.25 10.75L12 14.5l3.75-3.75"],
  export: ["M4.75 14.25v2.5a2.5 2.5 0 0 0 2.5 2.5h9.5a2.5 2.5 0 0 0 2.5-2.5v-2.5", "M12 14.5v-10", "M8.25 8.25L12 4.5l3.75 3.75"],
};

/** Registra le figure della cornice per la vita che riceve. */
export function mountFrameIcons(lifetime: Lifetime): void {
  for (const [name, paths] of Object.entries(GLYPHS)) {
    try {
      lifetime.add(registerIcon(name, paths));
    } catch {
      // Già disegnata da qualcun altro (un rimontaggio, o il set di serie che
      // nel frattempo l'ha aggiunta): quella vale, e non è un errore.
    }
  }
}
