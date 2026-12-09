// Le figure della barra fluttuante, prese dal simulatore (`icons.js`, e `menu`
// da `svg-k6.js`) con i loro tracciati: griglia 24, tratto tondo, lo stesso
// costrutto di `ui/icons.ts`. Si registrano solo quelle che l'app non disegna
// già (un nome già disegnato resta il suo).
// Differenza imposta dall'app: `svx-rot` e `svx-dup` nel simulatore non sono
// disegnate (cadono sul foglio `note`); qui sono le figure di Ruota e Duplica
// del disegno (`draw-rotate`, `draw-duplicate`).

import { icon, registerIcon } from "../../ui/icons";

const FIGURE: Readonly<Record<string, readonly string[]>> = {
  "caret-down": ["M7.25 9.75L12 14.5l4.75-4.75"],
  "caret-right": ["M9.75 7.25L14.5 12l-4.75 4.75"],
  "caret-up": ["M7.25 14.25L12 9.5l4.75 4.75"],
  "check": ["M5.5 12.5l4.25 4.25L18.5 7.5"],
  "close": ["M6.75 6.75l10.5 10.5M17.25 6.75l-10.5 10.5"],
  "code": ["M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5"],
  "drop": ["M12 4.25s5.5 5.4 5.5 9.5a5.5 5.5 0 0 1-11 0c0-4.1 5.5-9.5 5.5-9.5z"],
  "expand-all": ["M7.5 8.5L12 4.25l4.5 4.25", "M7.5 15.5L12 19.75l4.5-4.25"],
  "collapse-all": ["M7.5 4.75L12 9l4.5-4.25", "M7.5 19.25L12 15l4.5 4.25"],
  "eye": ["M3.5 12s3.1-5.75 8.5-5.75S20.5 12 20.5 12s-3.1 5.75-8.5 5.75S3.5 12 3.5 12z", "M12 9.75a2.25 2.25 0 1 0 0 4.5a2.25 2.25 0 0 0 0-4.5z"],
  "eyeoff": ["M6.6 8.1C4.6 9.6 3.5 12 3.5 12s3.1 5.75 8.5 5.75c1.55 0 2.9-.45 4.05-1.15", "M10.1 6.45c.6-.13 1.25-.2 1.9-.2 5.4 0 8.5 5.75 8.5 5.75s-.8 1.5-2.3 2.95", "M4.75 4.75l14.5 14.5"],
  "fit": ["M4.75 9V7.25a2.5 2.5 0 0 1 2.5-2.5H9M15 4.75h1.75a2.5 2.5 0 0 1 2.5 2.5V9M19.25 15v1.75a2.5 2.5 0 0 1-2.5 2.5H15M9 19.25H7.25a2.5 2.5 0 0 1-2.5-2.5V15"],
  "grid": ["M4.75 4.75h5.5v5.5h-5.5zM13.75 4.75h5.5v5.5h-5.5zM4.75 13.75h5.5v5.5h-5.5zM13.75 13.75h5.5v5.5h-5.5z"],
  "gridlines": ["M9 4.75v14.5M15 4.75v14.5M4.75 9h14.5M4.75 15h14.5"],
  "grip-dots": ["M9 6.3a0.7 0.7 0 1 0 0 1.4a0.7 0.7 0 0 0 0-1.4z", "M15 6.3a0.7 0.7 0 1 0 0 1.4a0.7 0.7 0 0 0 0-1.4z", "M9 11.3a0.7 0.7 0 1 0 0 1.4a0.7 0.7 0 0 0 0-1.4z", "M15 11.3a0.7 0.7 0 1 0 0 1.4a0.7 0.7 0 0 0 0-1.4z", "M9 16.3a0.7 0.7 0 1 0 0 1.4a0.7 0.7 0 0 0 0-1.4z", "M15 16.3a0.7 0.7 0 1 0 0 1.4a0.7 0.7 0 0 0 0-1.4z"],
  "library": ["M4.5 6.5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2z", "M15.5 5.5h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2", "M7.5 9h2M7.5 13h2"],
  "magnet": ["M6.75 5.25v6.5a5.25 5.25 0 0 0 10.5 0v-6.5h-3.5v6.5a1.75 1.75 0 0 1-3.5 0v-6.5z", "M6.75 8.5h3.5M13.75 8.5h3.5"],
  "min": ["M6.5 12h11"],
  "more": ["M5.75 11.15a0.85 0.85 0 1 0 0 1.7a0.85 0.85 0 0 0 0-1.7zM12 11.15a0.85 0.85 0 1 0 0 1.7a0.85 0.85 0 0 0 0-1.7zM18.25 11.15a0.85 0.85 0 1 0 0 1.7a0.85 0.85 0 0 0 0-1.7z"],
  "pin": ["M9.25 4.25h5.5l-.75 5 3 3V14H7v-1.75l3-3z", "M12 14v5.75"],
  "plus": ["M12 5.25v13.5M5.25 12h13.5"],
  "redo": ["M15.25 5.5l4 4-4 4", "M19.25 9.5H10a4.75 4.75 0 0 0 0 9.5h3"],
  "restore": ["M4.75 12A7.25 7.25 0 1 0 12 4.75a7.85 7.85 0 0 0-5.43 2.2L4.75 8.75", "M4.75 4.75v4h4"],
  "search": ["M16.6 8.3A6.5 6.5 0 1 1 13.25 4.6", "M15.25 15.25L20 20"],
  "settings": ["M4.5 8h6.75M16.25 8h3.25M4.5 16h3.25M12.75 16h6.75", "M13.75 5.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5z", "M10.25 13.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5z"],
  "sparkle": ["M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8-1.8 5.2-1.8-5.2-5.2-1.8 5.2-1.8z"],
  "star-fav": ["M12 4.2l2.3 4.8 5.2.75-3.8 3.65.9 5.2L12 16.1l-4.6 2.5.9-5.2-3.8-3.65 5.2-.75z"],
  "target": ["M19.05 9.45A7.5 7.5 0 1 1 15.15 5.2", "M12 10.75a1.25 1.25 0 1 0 0 2.5a1.25 1.25 0 0 0 0-2.5z"],
  "thumbs": ["M7.5 4.5h9a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3z", "M10 4.75v14.5", "M6.5 8.25h1.25M6.5 11.25h1.25M6.5 14.25h1.25"],
  "undo": ["M8.75 5.5L4.75 9.5l4 4", "M4.75 9.5h9.25a4.75 4.75 0 0 1 0 9.5H11"],
  "cursor": ["M6.5 4.25v13.6l3.4-3.1 2.3 5 2.2-1-2.3-5h4.7z"],
  "nib": ["M5 19L7.76 11.58L10.02 10.73L13.27 13.98L12.42 16.24z", "M5 19L8.54 15.46", "M10.02 10.73L15.11 5.64A2.3 2.3 0 0 1 18.36 8.89L13.27 13.98"],
  "pencil": ["M5 19l.85-3.85L16.4 4.6a2.05 2.05 0 0 1 2.9 2.9L8.85 18.15z"],
  "bolt": ["M13.25 3.75L5.5 13.25h5.75l-1 7 7.75-9.5h-5.75z"],
  "shapes": ["M8.5 4.75a3.75 3.75 0 1 0 0 7.5a3.75 3.75 0 0 0 0-7.5z", "M13 12.75h6.25V19H13z", "M7.75 13.5l3.5 5.75h-7z"],
  "wave": ["M12 10.8a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 0 0 0-2.4z", "M8.3 15.7a5.25 5.25 0 0 1 0-7.4M15.7 8.3a5.25 5.25 0 0 1 0 7.4", "M5.5 18.5a9.2 9.2 0 0 1 0-13M18.5 5.5a9.2 9.2 0 0 1 0 13"],
  "eraser": ["M8.25 19.25l-3.4-3.4a2 2 0 0 1 0-2.83l7.9-7.9a2 2 0 0 1 2.83 0l4.6 4.6a2 2 0 0 1 0 2.83l-6.7 6.7", "M8.25 19.25h11", "M8.6 9.3l6.6 6.6"],
  "layers": ["M12 4.25l7.75 4.1L12 12.45 4.25 8.35z", "M4.25 12.2L12 16.3l7.75-4.1", "M4.25 16L12 20.1l7.75-4.1"],
  "text": ["M6.25 7.5V5.75h11.5V7.5", "M12 5.75v12.5", "M9.5 18.25h5"],
  "hand": ["M8.5 12.5V6.75a1.5 1.5 0 0 1 3 0V11", "M11.5 10.5V5.5a1.5 1.5 0 0 1 3 0v5", "M14.5 10.75V7a1.5 1.5 0 0 1 3 0v6.75c0 3.6-2.4 6-5.75 6-2.6 0-4-1.2-5.25-3.25l-2-3.4a1.4 1.4 0 0 1 2.3-1.6l1.7 2"],
  "box": ["M6.75 5h10.5A1.75 1.75 0 0 1 19 6.75v10.5A1.75 1.75 0 0 1 17.25 19H6.75A1.75 1.75 0 0 1 5 17.25V6.75A1.75 1.75 0 0 1 6.75 5z", "M8.75 9h6.5", "M12 9v6.5"],
  "al-top": ["M5 5.5h14", "M12 19V9.5M8.75 12.75L12 9.5l3.25 3.25"],
  "al-bottom": ["M5 18.5h14", "M12 5v9.5M8.75 11.25L12 14.5l3.25-3.25"],
  "al-left": ["M5 6.5h14M5 10.25h9M5 14h14M5 17.75h7"],
  "al-center": ["M5 6.5h14M7.5 10.25h9M5 14h14M8.5 17.75h7"],
  "al-right": ["M5 6.5h14M10 10.25h9M5 14h14M12 17.75h7"],
  "al-mid": ["M5 12h14", "M12 4.5v4M10 6.75l2 2 2-2M12 19.5v-4M10 17.25l2-2 2 2"],
  "lock": ["M7.75 10.75h8.5a2.25 2.25 0 0 1 2.25 2.25v4.5a2.25 2.25 0 0 1-2.25 2.25h-8.5A2.25 2.25 0 0 1 5.5 17.5V13a2.25 2.25 0 0 1 2.25-2.25z", "M8.5 10.75V8.25a3.5 3.5 0 0 1 7 0v2.5", "M12 14.15a1.1 1.1 0 1 0 0 2.2a1.1 1.1 0 0 0 0-2.2z"],
  "unlock": ["M7.75 10.75h8.5a2.25 2.25 0 0 1 2.25 2.25v4.5a2.25 2.25 0 0 1-2.25 2.25h-8.5A2.25 2.25 0 0 1 5.5 17.5V13a2.25 2.25 0 0 1 2.25-2.25z", "M8.5 10.75V8.25a3.5 3.5 0 0 1 6.8-1.15", "M12 14.15a1.1 1.1 0 1 0 0 2.2a1.1 1.1 0 0 0 0-2.2z"],
  "max": ["M9.25 6.75h5.5a2.5 2.5 0 0 1 2.5 2.5v5.5a2.5 2.5 0 0 1-2.5 2.5h-5.5a2.5 2.5 0 0 1-2.5-2.5v-5.5a2.5 2.5 0 0 1 2.5-2.5z"],
  "replace": ["M5 8.5h10.5M12.75 5.75L15.5 8.5l-2.75 2.75", "M19 15.5H8.5M11.25 12.75L8.5 15.5l2.75 2.75"],
  "filter": ["M5 7.5h14M8 12h8M10.75 16.5h2.5"],
  "menu": ["M5 7.5h14", "M5 12h14", "M5 16.5h14"],
};

/// I nomi che la barra chiede e che un'altra figura dell'app già disegna.
const ALIAS: Readonly<Record<string, string>> = {
  "svx-rot": "draw-rotate",
  "svx-dup": "draw-duplicate",
};

/// Registra le figure della barra che mancano. Si chiama a ogni montaggio:
/// costa un giro sul catalogo.
export function ensureFloatingBarIcons(): void {
  for (const [name, paths] of Object.entries(FIGURE)) if (icon(name) === "") registerIcon(name, paths);
}

/// Il nome da chiedere a `icon()` per una figura della barra.
export function floatingBarIconName(name: string): string {
  return ALIAS[name] ?? name;
}

/// L'SVG di una figura della barra, o una casella vuota se nessuno la disegna.
/// `size` è il secondo argomento di `ic(nome, px)` del simulatore, dove la
/// figura non ha la misura di serie.
export function floatingBarIcon(name: string, size?: number): string {
  const svg = icon(floatingBarIconName(name));
  if (!svg) return `<span class="ico" data-ico="${name}" aria-hidden="true"></span>`;
  return size === undefined ? svg : svg.replace(/ width="\d+" height="\d+"/, ` width="${size}" height="${size}"`);
}
