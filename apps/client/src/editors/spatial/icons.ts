// Il catalogo delle icone del disegno: ogni figura `draw-…` sta qui, col
// tratto delle icone della shell (griglia di 24, soltanto tracciati, estremi
// tondi). Gli strumenti, i comandi e i pannelli le chiamano per nome; un test
// vieta di registrarne altrove.
//
// Si registrano una volta per tutte le superfici, al primo editor o pannello
// che le chiede, e restano finché la shell vive, come quelle di serie.

import { icon, registerIcon } from "../../ui/icons";

// Gli strumenti e i comandi.
/// Le icone della barra, col costrutto di `ui/icons.ts`.
const STATE: Readonly<Record<string, readonly string[]>> = {
  "draw-select": ["M6 3v15.5l4.2-4.1 2.9 6.6 2.6-1.1-2.9-6.5H19z"],
  // Una mano aperta: quattro dita e il pollice.
  "draw-hand": ["M8 13V5.5a1.5 1.5 0 0 1 3 0V12", "M11 11V4a1.5 1.5 0 0 1 3 0v7", "M14 11V5.5a1.5 1.5 0 0 1 3 0V13", "M17 9.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-4.6-2.2L4.5 15.6a1.6 1.6 0 0 1 2.4-2.1L8 14.5"],
  // Una lente.
  "draw-zoom": ["M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0", "M15.5 15.5L20 20"],
  "draw-pen": ["M4 20l1-4.5L16 4.5a2.1 2.1 0 0 1 3 3L8 18.5z", "M14 6.5l3 3"],
  "draw-eraser": ["M9 20h11", "M5.5 15.5l9.6-9.6a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L12.5 18.5 9 20l-3.5-1.5a2 2 0 0 1 0-3z", "M10 11l5 5"],
  "draw-rect": ["M4 6h16v12H4z"],
  "draw-ellipse": ["M3 12a9 6.5 0 1 0 18 0a9 6.5 0 1 0-18 0"],
  "draw-line": ["M5 19L19 5"],
  "draw-arrow": ["M5 19L19 5", "M10 5h9v9"],
  // Una «T»: la barra coi due piedini, l'asta e la base.
  "draw-text": ["M5 7.5V5h14v2.5", "M12 5v14", "M9.5 19h5"],
  "draw-highlighter": ["M13.5 3.5l7 7-7 7-7-7z", "M6.5 10.5L3 18l3 3 7.5-3.5", "M15 21h6"],
  // Un foglietto con l'angolo piegato, e due righe.
  "draw-note": ["M5 4h14v10l-5 6H5z", "M14 20v-6h5", "M8 8.5h8", "M8 11.5h4"],
  // Un rettangolo pieno, a tratteggio.
  "draw-cover": ["M4 6h16v12H4z", "M4 11l5-5", "M4 17l11-11", "M10 18l10-10", "M16 18l4-4"],
  "draw-color-more": ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0", "M12 8v8", "M8 12h8"],
  "draw-undo": ["M9 14L4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"],
  "draw-redo": ["M15 14l5-5-5-5", "M20 9H9.5a5.5 5.5 0 0 0 0 11H13"],
  "draw-zoom-in": ["M12 5v14", "M5 12h14"],
  "draw-zoom-out": ["M5 12h14"],
  "draw-fit": ["M4 9V4h5", "M15 4h5v5", "M20 15v5h-5", "M9 20H4v-5"],
  "draw-duplicate": ["M9 9h11v11H9z", "M15 9V4H4v11h5"],
  "draw-group": ["M3 7V3h4", "M17 3h4v4", "M21 17v4h-4", "M7 21H3v-4", "M7 7h6v6H7z", "M11 11h6v6h-6z"],
  "draw-ungroup": ["M3 3h8v8H3z", "M13 13h8v8h-8z"],
  "draw-order": ["M10 14H4V4h10v6", "M10 10h10v10H10z"],
  "draw-align": ["M4 3v18", "M8 6h12v5H8z", "M8 14h7v5H8z"],
  "draw-layers": ["M12 3l9 5-9 5-9-5z", "M3 13l9 5 9-5", "M3 17.5l9 5 9-5"],
  // La scheda Risorse (K6 T10): la figura del prototipo, la stessa di T8.
  "draw-resources": ["M4 4h7v7H4z", "M13 4h7v7h-7z", "M4 13h7v7H4z", "M13 16.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0"],
  "draw-into-layer": ["M12 11l9 5-9 5-9-5z", "M12 2v7", "M9 6l3 3 3-3"],
  "draw-page-grid": ["M3 3h18v18H3z", "M9 3v18", "M15 3v18", "M3 9h18", "M3 15h18"],
  "draw-image": ["M3 5h18v14H3z", "M3 17l5-5 5 5", "M11 15l4-4 6 6", "M14.5 8.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0"],
  "draw-link": ["M9.5 14.5l5-5", "M11 6.5l1.5-1.5a3.5 3.5 0 0 1 5 5L16 11.5", "M8 12.5L6.5 14a3.5 3.5 0 0 0 5 5L13 17.5"],
  "draw-unlink": ["M11 6.5l1.5-1.5a3.5 3.5 0 0 1 5 5L16 11.5", "M8 12.5L6.5 14a3.5 3.5 0 0 0 5 5L13 17.5", "M4 8h2.5", "M8 4v2.5", "M20 16h-2.5", "M16 20v-2.5"],
  "draw-open-link": ["M14 4h6v6", "M20 4l-9 9", "M18 14v6H4V6h6"],
  "draw-to-shape": ["M3 19c2-3 3.5 0 5.5-2.5S12 16 14 13", "M13 3h8v8h-8z"],
  "draw-selection": ["M4 7V4h3", "M10 4h4", "M17 4h3v3", "M20 10v4", "M20 17v3h-3", "M14 20h-4", "M7 20H4v-3", "M4 14v-4"],
  "draw-back": ["M10 6l-6 6 6 6", "M4 12h16"],
  "draw-history": ["M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5", "M3.5 4v4.5H8", "M12 7.5V12l3 2"],
  "draw-access": ["M12 2.75a1.75 1.75 0 1 0 0 3.5a1.75 1.75 0 1 0 0-3.5z", "M5 8.5l7 1.5 7-1.5", "M12 10v4.5", "M8.5 21l3.5-6.5 3.5 6.5"],
  // I simboli: un rombo, come «Crea simbolo», sopra una pila di fogli.
  "draw-symbols": ["M12 2.5l4.5 4.5-4.5 4.5L7.5 7z", "M4.5 14l7.5 4 7.5-4", "M4.5 18l7.5 4 7.5-4"],
};

// Le proprietà: allinea, ordina, testo, pagina, punte.
/// Le icone del pannello, col costrutto di `ui/icons.ts`.
const PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  "draw-align-left": ["M4 3v18", "M8 6h12v4H8z", "M8 14h7v4H8z"],
  "draw-align-center": ["M12 3v18", "M6 6h12v4H6z", "M8.5 14h7v4h-7z"],
  "draw-align-right": ["M20 3v18", "M4 6h12v4H4z", "M9 14h7v4H9z"],
  "draw-align-top": ["M3 4h18", "M6 8h4v12H6z", "M14 8h4v7h-4z"],
  "draw-align-middle": ["M3 12h18", "M6 6h4v12H6z", "M14 8.5h4v7h-4z"],
  "draw-align-bottom": ["M3 20h18", "M6 4h4v12H6z", "M14 9h4v7h-4z"],
  "draw-distribute-x": ["M4 4v16", "M20 4v16", "M10 7h4v10h-4z"],
  "draw-distribute-y": ["M4 4h16", "M4 20h16", "M7 10h10v4H7z"],
  "draw-order-front": ["M5 4h14", "M12 20V8", "M7 13l5-5 5 5"],
  "draw-order-forward": ["M12 19V6", "M7 11l5-5 5 5"],
  "draw-order-backward": ["M12 5v13", "M7 13l5 5 5-5"],
  "draw-order-back": ["M5 20h14", "M12 4v12", "M7 11l5 5 5-5"],
  "draw-anchor-start": ["M4 6h16", "M4 10h10", "M4 14h16", "M4 18h10"],
  "draw-anchor-middle": ["M4 6h16", "M7 10h10", "M4 14h16", "M7 18h10"],
  "draw-anchor-end": ["M4 6h16", "M10 10h10", "M4 14h16", "M10 18h10"],
  "draw-text-bold": ["M7 5h6a3.5 3.5 0 0 1 0 7H7z", "M7 12h7a3.5 3.5 0 0 1 0 7H7z"],
  "draw-text-italic": ["M10 5h8", "M6 19h8", "M14 5l-4 14"],
  "draw-text-underline": ["M7 4v7a5 5 0 0 0 10 0V4", "M5 20h14"],
  "draw-text-strike": ["M4 12h16", "M16 7.5C15.4 6 13.8 5 12 5c-2.2 0-4 1.2-4 3 0 1.3.8 2.1 2 2.6", "M8 16.5c.6 1.5 2.2 2.5 4 2.5 2.2 0 4-1.2 4-3 0-.7-.2-1.2-.6-1.6"],
  "draw-ratio": ["M9 8V6.5a3 3 0 0 1 6 0V8", "M9 16v1.5a3 3 0 0 0 6 0V16", "M12 10v4"],
  "draw-portrait": ["M7 3h10v18H7z"],
  "draw-landscape": ["M3 7h18v10H3z"],
  "draw-section": ["M8 10l4 4 4-4"],
  // Le punte delle linee: una linea orizzontale con la punta a sinistra
  // (l'inizio) o a destra (la fine). Le icone sono soltanto tratti: una forma
  // piena è il suo contorno con dentro altri contorni a un'unità l'uno
  // dall'altro, che a 16 e a 24 px si vedono come un riempimento.
  "draw-tip-none": ["M3 12h18"],
  "draw-tip-triangle-start": ["M21 12h-9.5", "M11.5 6.5 3 12l8.5 5.5z", "M10.5 8.34 4.84 12l5.66 3.66z", "M9.5 10.18 6.68 12l2.82 1.82z", "M8.5 12h.01"],
  "draw-tip-triangle-end": ["M3 12h9.5", "M12.5 6.5 21 12l-8.5 5.5z", "M13.5 8.34 19.16 12l-5.66 3.66z", "M14.5 10.18 17.32 12l-2.82 1.82z", "M15.5 12h.01"],
  "draw-tip-vee-start": ["M3 12h18", "M9.5 7 3 12l6.5 5"],
  "draw-tip-vee-end": ["M3 12h18", "M14.5 7 21 12l-6.5 5"],
  "draw-tip-circle-start": ["M21 12h-9", "M3 12a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0z", "M4 12a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0z", "M5 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0z", "M6 12a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0z", "M7 12a.5 .5 0 1 0 1 0 .5 .5 0 1 0-1 0z"],
  "draw-tip-circle-end": ["M3 12h9", "M12 12a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0z", "M13 12a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0z", "M14 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0z", "M15 12a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0z", "M16 12a.5 .5 0 1 0 1 0 .5 .5 0 1 0-1 0z"],
  "draw-tip-square-start": ["M21 12h-10", "M3 8h8v8H3z", "M4 9h6v6H4z", "M5 10h4v4H5z", "M6 11h2v2H6z"],
  "draw-tip-square-end": ["M3 12h10", "M13 8h8v8h-8z", "M14 9h6v6h-6z", "M15 10h4v4h-4z", "M16 11h2v2h-2z"],
  "draw-tip-diamond-start": ["M21 12h-8", "M13 12l-5-5-5 5 5 5z", "M11.59 12 8 8.41 4.41 12 8 15.59z", "M10.17 12 8 9.83 5.83 12 8 14.17z", "M7.24 12 8 11.24 8.76 12 8 12.76z"],
  "draw-tip-diamond-end": ["M3 12h8", "M11 12l5-5 5 5-5 5z", "M12.41 12 16 8.41 19.59 12 16 15.59z", "M13.83 12 16 9.83 18.17 12 16 14.17z", "M15.24 12 16 11.24 16.76 12 16 12.76z"],
  "draw-tip-bar-start": ["M21 12H4", "M4 6.5v11"],
  "draw-tip-bar-end": ["M3 12h17", "M20 6.5v11"],
  // Una punta che non è della raccolta: un punto interrogativo al posto della forma.
  "draw-tip-other-start": ["M13 12h8", "M5.6 9.2a2.9 2.9 0 1 1 4.6 2.3c-1.2.8-1.8 1.4-1.8 2.7", "M8.4 17.6h.01"],
  "draw-tip-other-end": ["M3 12h8", "M13.6 9.2a2.9 2.9 0 1 1 4.6 2.3c-1.2.8-1.8 1.4-1.8 2.7", "M16.4 17.6h.01"],
  "draw-tips-swap": ["M4 8h14", "M14.5 4.5 18 8l-3.5 3.5", "M20 16H6", "M9.5 12.5 6 16l3.5 3.5"],
};

// Gli oggetti.
/// Le icone dei segni, col costrutto di `ui/icons.ts`: il lucchetto e
/// l'occhio sbarrato.
const OBJECTS: Readonly<Record<string, readonly string[]>> = {
  "draw-lock": ["M6 11h12v9H6z", "M8.5 11V8a3.5 3.5 0 0 1 7 0v3"],
  "draw-eye-off": ["M6.6 8.1C4.6 9.6 3.5 12 3.5 12s3.1 5.75 8.5 5.75c1.55 0 2.9-.45 4.05-1.15", "M10.1 6.45c.6-.13 1.25-.2 1.9-.2 5.4 0 8.5 5.75 8.5 5.75s-.8 1.5-2.3 2.95", "M4.75 4.75l14.5 14.5"],
  "draw-hidden": ["M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z", "M9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0", "M4 4l16 16"],
};

// La cronologia.
/// Le icone del pannello, col costrutto di `ui/icons.ts`: il triangolo del
/// punto di adesso, la bandierina del segno e la croce che lo toglie.
const HISTORY_PANEL: Readonly<Record<string, readonly string[]>> = {
  "draw-here": ["M8 5.5l10 6.5-10 6.5z"],
  "draw-mark": ["M6 21V4", "M6 4h11.5l-2.5 4.5 2.5 4.5H6"],
  "draw-unmark": ["M7 7l10 10", "M17 7L7 17"],
};

// L'accessibilità.
/// Le icone della gravità, col costrutto di `ui/icons.ts`: il triangolo
/// dell'avviso e il cerchio della nota.
const ACCESSIBILITY_PANEL: Readonly<Record<string, readonly string[]>> = {
  "draw-access-warning": ["M12 3.5L21.5 20H2.5z", "M12 9.5V14", "M12 17v.01"],
  "draw-access-info": ["M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z", "M12 11v5.5", "M12 7.5v.01"],
};

// I suggerimenti.
/// La lampadina, sul reticolo delle icone.
const SUGGESTIONS: Readonly<Record<string, readonly string[]>> = {
  "draw-suggestion": ["M9 18h6", "M10 21h4", "M12 3a6 6 0 0 0-3.8 10.6c.6.5.8 1.2.8 1.9V16h6v-.5c0-.7.2-1.4.8-1.9A6 6 0 0 0 12 3z"],
};

// L'impianto nuovo: la mano e lo zoom, il menu, gli interruttori della vista,
// le schede dell'ispettore, il riempimento e il contorno.
const CHROME: Readonly<Record<string, readonly string[]>> = {
  // Una mano aperta: quattro dita e il pollice.
  "draw-hand": ["M8 13V5.5a1.5 1.5 0 0 1 3 0V11", "M11 10V4.5a1.5 1.5 0 0 1 3 0V11", "M14 10.5V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7h-.5a6 6 0 0 1-4.6-2.2L3.6 15.4a1.5 1.5 0 0 1 2.3-1.9L8 15.5"],
  "draw-zoom": ["M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z", "M15.5 15.5 20 20", "M8 10.5h5", "M10.5 8v5"],
  "draw-menu": ["M4 6h16", "M4 12h16", "M4 18h16"],
  "draw-export": ["M12 4v11", "M8 8l4-4 4 4", "M5 14v5h14v-5"],
  // Due frecce che girano fra i due quadrati di Riempimento e Contorno.
  "draw-swap": ["M7 4h7a3 3 0 0 1 3 3v7", "M14 11l3 3 3-3", "M17 20h-7a3 3 0 0 1-3-3v-7", "M10 13l-3-3-3 3"],
  "draw-none": ["M5 5h14v14H5z", "M5 19 19 5"],
  // La banda in fondo al foglio: `magnet`, `thumbs` e `caret-down` di
  // `icons.js` del simulatore, coi loro tracciati.
  "draw-snap": ["M6.75 5.25v6.5a5.25 5.25 0 0 0 10.5 0v-6.5h-3.5v6.5a1.75 1.75 0 0 1-3.5 0v-6.5z", "M6.75 8.5h3.5M13.75 8.5h3.5"],
  "draw-navigator": ["M7.5 4.5h9a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3z", "M10 4.75v14.5", "M6.5 8.25h1.25M6.5 11.25h1.25M6.5 14.25h1.25"],
  "draw-caret": ["M7.25 9.75L12 14.5l4.75-4.75"],
  "draw-hide-ui": ["M3 5h18v14H3z", "M7 9h0", "M4 4l16 16"],
  "draw-commands": ["M5 8l4 4-4 4", "M12 17h7"],
  "draw-keys": ["M3 6h18v12H3z", "M7 10h.01", "M11 10h.01", "M15 10h.01", "M8 14h8"],
  "draw-design": ["M4 6h10", "M18 6h2", "M4 12h4", "M12 12h8", "M4 18h12", "M20 18h0", "M16 4v4", "M10 10v4", "M18 16v4"],
  "draw-flip-h": ["M12 3v18", "M9 7 4 17h5z", "M15 7l5 10h-5z"],
  "draw-flip-v": ["M3 12h18", "M7 9 17 4v5z", "M7 15l10 5v-5z"],
  "draw-rotate": ["M20 11a8 8 0 1 0-2.3 5.7", "M20 4v7h-7"],
  "draw-simple": ["M4 20l1-4.5L16 4.5a2.1 2.1 0 0 1 3 3L8 18.5z"],
  "draw-more": ["M6 12h.01", "M12 12h.01", "M18 12h.01"],
  // «Tutto per questa scelta» e «Ruota…» (T15): `help`, `plus` e `minus` del simulatore.
  "draw-help": ["M19.25 8.6A8 8 0 1 1 15.4 4.75", "M9.75 9.6a2.35 2.35 0 1 1 3.55 2c-.8.5-1.3 1-1.3 2", "M12 16.75h.01"],
  "draw-step-plus": ["M12 5.25v13.5M5.25 12h13.5"],
  "draw-step-minus": ["M5.25 12h13.5"],
};

/// Tutte le figure, per nome.
/// Lo spazio di lavoro nella banda (T7): la figura del prototipo, come quella
/// della modalità di Scrittoio 2.
const WORKSPACE: Readonly<Record<string, readonly string[]>> = {
  "draw-workspace": ["M4 5h16v14H4z", "M9 5v14", "M9 10h11"],
};

/// Le figure della colonna e del cassetto (T8) e delle famiglie che il
/// prototipo disegna: `PLAN-ui/disegno-completo.html`, il suo script di
/// `editors/spatial/icons.ts`. Ogni nome che il disegno chiama sta qui.
const COLUMN: Readonly<Record<string, readonly string[]>> = {
  "draw-add-fill": ["M4 4h10v10H4z", "M7 7h4v4H7z", "M18 15v6", "M15 18h6"],
  "draw-add-stroke": ["M4 18L18 4", "M17 15v6", "M14 18h6"],
  "draw-all-tools": ["M4 4h4v4H4z", "M10 4h4v4h-4z", "M16 4h4v4h-4z", "M4 10h4v4H4z", "M10 10h4v4h-4z", "M16 10h4v4h-4z", "M4 16h4v4H4z", "M10 16h4v4h-4z", "M16 16h4v4h-4z"],
  "draw-arc": ["M5 19C5 11 11 5 19 5"],
  "draw-artboard": ["M7 3v18", "M17 3v18", "M3 7h18", "M3 17h18"],
  "draw-blend": ["M3 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0", "M13 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0", "M11 12h2"],
  "draw-brush": ["M20 4c-4 1-8 5-9.5 8l1.5 1.5C15 12 19 8 20 4z", "M10.5 12C8.5 12 7 13.5 7 15.5 7 17 6 18.5 4 19c3 1.5 8 1 8-3.5"],
  "draw-direct-select": ["M8 4v13l3.4-3.3 2.4 5.4 2.1-.9-2.4-5.4H18z", "M3.5 3.5h3v3h-3z"],
  "draw-effects": ["M5 20l3-12h5", "M4.5 13h6", "M14 11l6 8", "M20 11l-6 8"],
  "draw-eyedropper": ["M14 4.5a2.5 2.5 0 0 1 3.5 0l2 2a2.5 2.5 0 0 1 0 3.5L17 12.5 11.5 7z", "M12.5 8l-7 7V19h4l7-7"],
  "draw-flare": ["M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0", "M12 3v4", "M12 17v4", "M3 12h4", "M17 12h4", "M5.6 5.6l2.8 2.8", "M15.6 15.6l2.8 2.8"],
  "draw-puppet-warp": ["M4 17c3-6 6-9 8-9s5 3 8 9", "M12 8m-1.5 0a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0", "M5.5 15.5h3v3h-3z", "M15.5 15.5h3v3h-3z"],
  "draw-free-transform": ["M5 5h14v14H5z", "M3.5 3.5h3v3h-3z", "M17.5 3.5h3v3h-3z", "M3.5 17.5h3v3h-3z", "M17.5 17.5h3v3h-3z"],
  "draw-gradient": ["M4 5h16v14H4z", "M9 5v14", "M13 5v14", "M16 5v14", "M18.5 5v14"],
  "draw-graph": ["M4 20h16", "M6 20v-6", "M10 20V8", "M14 20v-9", "M18 20V5"],
  "draw-grid-polar": ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0", "M7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0", "M12 3v18", "M3 12h18"],
  "draw-grid-rect": ["M4 4h16v16H4z", "M4 9.3h16", "M4 14.7h16", "M9.3 4v16", "M14.7 4v16"],
  // La Bacchetta magica: il bastone in diagonale e le scintille in cima.
  "draw-magic-wand": ["M4 20 14 10", "M15 4v2", "M15 12v2", "M11 8h2", "M17 8h2", "M18.5 4.5l-1 1", "M18.5 11.5l-1-1"],
  // Il Lazo: un riquadro a tratti.
  "draw-lasso": ["M4 7V4h3", "M10 4h4", "M17 4h3v3", "M20 10v4", "M20 17v3h-3", "M14 20h-4", "M7 20H4v-3", "M4 14v-4"],
  "draw-live-paint": ["M6 10l6-6 7 7-6 6z", "M6 10l-1 1a2 2 0 0 0 0 2.8l.2.2", "M19 15s2 2.3 2 3.5a2 2 0 0 1-4 0c0-1.2 2-3.5 2-3.5z"],
  "draw-measure": ["M3 17L17 3l4 4L7 21z", "M7 13l2 2", "M10 10l2 2", "M13 7l2 2"],
  "draw-dimension": ["M4 8v10", "M20 8v10", "M4 13h16", "M7 10.5L4 13l3 2.5", "M17 10.5l3 2.5-3 2.5"],
  "draw-measure-inspect": ["M3 17L13 7l4 4L7 21z", "M6 14l2 2", "M9 11l2 2", "M17.5 3.5a3 3 0 1 1 0 6a3 3 0 1 1 0-6", "M19.6 8.6L22 11"],
  "draw-mesh": ["M4 4h16v16H4z", "M4 12c5-3 11 3 16 0", "M12 4c-3 5 3 11 0 16"],
  "draw-parametric": ["M12 3l8 5v8l-8 5-8-5V8z", "M12 3v18"],
  "draw-pen-nib": ["M12 3l5 8-2.5 5h-5L7 11z", "M12 3v7", "M9.5 20h5"],
  "draw-paintbrush": ["M14 4l6 6-7 7-6-6z", "M7 11c-3 1-4 4-4 9 5 0 8-1 9-4"],
  "draw-pencil": ["M15 4l5 5L9 20H4v-5z", "M12.5 6.5l5 5"],
  "draw-perspective": ["M3 20L12 4l9 16z", "M7.5 12h9", "M12 4v16"],
  // Elaborazione tracciati: due quadrati, il dietro in alto a sinistra e il davanti
  // in basso a destra. La parte che resta è tratteggiata fitta (a 16 px si legge piena),
  // la forma tolta è a tratti; Dividi e Cima staccano i pezzi. Disegnate per Fub:
  // quadrati 2–16 e 8–22, righe a 45° ogni 3, tratti di 1.2.
  "draw-pf-crop": ["M8 8L22 8L22 22L8 22z", "M8 9.5L9.5 8M8 12.5L12.5 8M8 15.5L15.5 8M10.5 16L16 10.5M13.5 16L16 13.5", "M2 2L3.2 2M6.27 2L7.47 2M10.53 2L11.73 2M14.8 2L16 2M16 2L16 3.2M16 6.27L16 7.47M16 10.53L16 11.73M16 14.8L16 16M16 16L14.8 16M11.73 16L10.53 16M7.47 16L6.27 16M3.2 16L2 16M2 16L2 14.8M2 11.73L2 10.53M2 7.47L2 6.27M2 3.2L2 2"],
  "draw-pf-divide": ["M2 2L16 2L16 6.5L6.5 6.5L6.5 16L2 16z", "M9.5 9.5L14.5 9.5L14.5 14.5L9.5 14.5z", "M17.5 8L22 8L22 22L8 22L8 17.5L17.5 17.5z", "M2 3.5L3.5 2M2 6.5L6.5 2M2 9.5L9.5 2M2 12.5L6.5 8M8 6.5L12.5 2M2 15.5L6.5 11M11 6.5L15.5 2M4.5 16L6.5 14M9.5 11L11 9.5M14 6.5L16 4.5M9.5 14L14 9.5M8 18.5L9 17.5M12 14.5L14.5 12M17.5 9L18.5 8M8 21.5L12 17.5M17.5 12L21.5 8M10.5 22L15 17.5M17.5 15L22 10.5M13.5 22L22 13.5M16.5 22L22 16.5M19.5 22L22 19.5"],
  "draw-pf-exclude": ["M2 2L16 2L16 8L22 8L22 22L8 22L8 16L2 16z", "M8 8L16 8L16 16L8 16z", "M2 3.5L3.5 2M2 6.5L6.5 2M2 9.5L9.5 2M2 12.5L12.5 2M2 15.5L8 9.5M9.5 8L15.5 2M4.5 16L8 12.5M12.5 8L16 4.5M8 18.5L10.5 16M16 10.5L18.5 8M8 21.5L13.5 16M16 13.5L21.5 8M10.5 22L22 10.5M13.5 22L22 13.5M16.5 22L22 16.5M19.5 22L22 19.5"],
  "draw-pf-intersect": ["M8 8L16 8L16 16L8 16z", "M8 9.5L9.5 8M8 12.5L12.5 8M8 15.5L15.5 8M10.5 16L16 10.5M13.5 16L16 13.5", "M2 2L3.2 2M6.27 2L7.47 2M10.53 2L11.73 2M14.8 2L16 2M16 2L16 3.2M16 6.27L16 7.47M16 10.53L16 11.73M16 14.8L16 16M16 16L14.8 16M11.73 16L10.53 16M7.47 16L6.27 16M3.2 16L2 16M2 16L2 14.8M2 11.73L2 10.53M2 7.47L2 6.27M2 3.2L2 2", "M8 8L9.2 8M12.27 8L13.47 8M16.53 8L17.73 8M20.8 8L22 8M22 8L22 9.2M22 12.27L22 13.47M22 16.53L22 17.73M22 20.8L22 22M22 22L20.8 22M17.73 22L16.53 22M13.47 22L12.27 22M9.2 22L8 22M8 22L8 20.8M8 17.73L8 16.53M8 13.47L8 12.27M8 9.2L8 8"],
  "draw-pf-merge": ["M2 2L16 2L16 8L22 8L22 22L8 22L8 16L2 16z", "M8 16V8H16", "M2 3.5L3.5 2M2 6.5L6.5 2M2 9.5L9.5 2M2 12.5L12.5 2M2 15.5L15.5 2M4.5 16L16 4.5M7.5 16L16 7.5M8 18.5L18.5 8M8 21.5L21.5 8M10.5 22L22 10.5M13.5 22L22 13.5M16.5 22L22 16.5M19.5 22L22 19.5"],
  "draw-pf-minus": ["M2 2L16 2L16 8L8 8L8 16L2 16z", "M2 3.5L3.5 2M2 6.5L6.5 2M2 9.5L9.5 2M2 12.5L12.5 2M2 15.5L8 9.5M9.5 8L15.5 2M4.5 16L8 12.5M12.5 8L16 4.5", "M8 8L9.2 8M12.27 8L13.47 8M16.53 8L17.73 8M20.8 8L22 8M22 8L22 9.2M22 12.27L22 13.47M22 16.53L22 17.73M22 20.8L22 22M22 22L20.8 22M17.73 22L16.53 22M13.47 22L12.27 22M9.2 22L8 22M8 22L8 20.8M8 17.73L8 16.53M8 13.47L8 12.27M8 9.2L8 8"],
  "draw-pf-minus-back": ["M16 8L22 8L22 22L8 22L8 16L16 16z", "M8 17.5L9.5 16M16 9.5L17.5 8M8 20.5L12.5 16M16 12.5L20.5 8M9.5 22L15.5 16M16 15.5L22 9.5M12.5 22L22 12.5M15.5 22L22 15.5M18.5 22L22 18.5", "M2 2L3.2 2M6.27 2L7.47 2M10.53 2L11.73 2M14.8 2L16 2M16 2L16 3.2M16 6.27L16 7.47M16 10.53L16 11.73M16 14.8L16 16M16 16L14.8 16M11.73 16L10.53 16M7.47 16L6.27 16M3.2 16L2 16M2 16L2 14.8M2 11.73L2 10.53M2 7.47L2 6.27M2 3.2L2 2"],
  "draw-pf-outline": ["M16 6.5V2H2v14h4.5", "M9.5 16H16V9.5", "M14.5 8H8v6.5", "M8 17.5V22h14V8h-4.5"],
  "draw-pf-trim": ["M2 2L16 2L16 5L5 5L5 16L2 16z", "M8 8L22 8L22 22L8 22z", "M2 3.5L3.5 2M2 6.5L6.5 2M2 9.5L5 6.5M6.5 5L9.5 2M2 12.5L5 9.5M9.5 5L12.5 2M2 15.5L5 12.5M8 9.5L9.5 8M12.5 5L15.5 2M8 12.5L12.5 8M8 15.5L15.5 8M8 18.5L18.5 8M8 21.5L21.5 8M10.5 22L22 10.5M13.5 22L22 13.5M16.5 22L22 16.5M19.5 22L22 19.5"],
  "draw-pf-unite": ["M2 2L16 2L16 8L22 8L22 22L8 22L8 16L2 16z", "M2 3.5L3.5 2M2 6.5L6.5 2M2 9.5L9.5 2M2 12.5L12.5 2M2 15.5L15.5 2M4.5 16L16 4.5M7.5 16L16 7.5M8 18.5L18.5 8M8 21.5L21.5 8M10.5 22L22 10.5M13.5 22L22 13.5M16.5 22L22 16.5M19.5 22L22 19.5"],
  "draw-point-corner": ["M4 18L12 7l8 11", "M10.5 5.5h3v3h-3z"],
  "draw-point-cut": ["M4 18c1.5-5 3.5-8 6-8.6", "M14 9.4c2.5.6 4.5 3.6 6 8.6", "M10 4l4 4", "M14 4l-4 4"],
  "draw-point-delete": ["M4 18c1.5-6 4.5-9 8-9s6.5 3 8 9", "M9 4.5h6"],
  "draw-point-join": ["M4 18l6.5-9", "M20 18l-6.5-9", "M10.5 6h3v3h-3z"],
  "draw-point-smooth": ["M4 18c1.5-6 4.5-9 8-9s6.5 3 8 9", "M10.5 7.5h3v3h-3z", "M6 9h12"],
  "draw-polygon": ["M12 3l8.5 6.2-3.2 10H6.7L3.5 9.2z"],
  "draw-rounded-rect": ["M7 6h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z"],
  "draw-warp": ["M4 16c3 0 4-8 8-8s5 8 8 8", "M12 8v-4", "M10 6l2-2 2 2"],
  "draw-twirl": ["M12 12m-2 0a2 2 0 1 0 4 0a4 4 0 1 0-8 0a6 6 0 1 0 12 0a8 8 0 0 0-8-8"],
  "draw-pucker": ["M4 4l5 5", "M20 4l-5 5", "M4 20l5-5", "M20 20l-5-5", "M10 12h4"],
  "draw-bloat": ["M12 12m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0", "M12 9v6", "M9 12h6"],
  "draw-scallop": ["M4 16c1-4 3-4 4 0c1-4 3-4 4 0c1-4 3-4 4 0c1-4 3-4 4 0"],
  "draw-crystallize": ["M4 16l3-7 2 5 3-9 3 9 2-5 3 7"],
  "draw-wrinkle": ["M4 14l2-3 2 4 2-5 2 5 2-3 2 4 2-3 2 2"],
  "draw-reshape": ["M4 18c4 0 5-11 8-11s4 11 8 11", "M10.5 3.5h3v3h-3z"],
  "draw-scale": ["M4 20V10h10v10z", "M10 7V4h10v10h-3", "M14 10l6-6", "M16 4h4v4"],
  "draw-scissors": ["M3.5 6a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0", "M3.5 18a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0", "M8 7.5L20 18", "M8 16.5L20 6"],
  "draw-shape-builder": ["M3 9a6 6 0 1 0 12 0a6 6 0 1 0-12 0", "M9 15a6 6 0 1 0 12 0a6 6 0 1 0-12 0", "M19 3v4", "M17 5h4"],
  "draw-shear": ["M8 5h13l-5 14H3z"],
  "draw-slice": ["M4 4h16v16H4z", "M4 12h16", "M12 4v16"],
  "draw-spiral": ["M12 12a1.5 1.5 0 0 1 3 0 3 3 0 0 1-6 0 4.5 4.5 0 0 1 9 0 6 6 0 0 1-12 0 7.5 7.5 0 0 1 15 0"],
  "draw-star": ["M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"],
  "draw-symbol-spray": ["M6 10h6v10H6z", "M8 10V6h2v4", "M15 6h.01", "M18 4h.01", "M18 8h.01", "M21 6h.01"],
  "draw-area-type": ["M4 4h16v16H4z", "M8 8h8", "M12 8v8"],
  "draw-objects-on-path": ["M3 18c4-8 14-8 18 0", "M5 10h3v3H5z", "M10.5 6h3v3h-3z", "M16 10h3v3h-3z"],
  "draw-type-on-path": ["M3 18c4-8 14-8 18 0", "M9 6h6", "M12 6v7"],
  "draw-type": ["M5 6V4h14v2", "M12 4v16", "M9 20h6"],
  "draw-vertical-type": ["M18 5V3H6v2", "M12 3v8", "M4 21V9", "M2 21h4"],
  "draw-width-tool": ["M3 12c4-6 14-6 18 0", "M3 12c4 6 14 6 18 0", "M12 7v10"],
  "draw-live-paint-bucket": ["m19 11-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0L19 11Z", "m5 2 5 5", "M2 13h15", "M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4Z"],
  "draw-live-paint-selection": ["M12.03 12.68a.5.5 0 0 1 .65-.65l9 3.5a.5.5 0 0 1-.03.94l-3.44 1.07a1 1 0 0 0-.66.66l-1.07 3.44a.5.5 0 0 1-.94.03z", "M3 3h7v7H3z", "M3 14v4", "M14 3h4"],
};

export const DRAW_ICONS: Readonly<Record<string, readonly string[]>> = {
  ...STATE,
  ...PROPERTIES,
  ...OBJECTS,
  ...HISTORY_PANEL,
  ...ACCESSIBILITY_PANEL,
  ...SUGGESTIONS,
  ...CHROME,
  ...WORKSPACE,
  ...COLUMN,
};

/// Registra le figure che mancano. Si chiama a ogni montaggio: costa un giro
/// sul catalogo.
export function ensureDrawIcons(): void {
  for (const [name, paths] of Object.entries(DRAW_ICONS)) if (icon(name) === "") registerIcon(name, paths);
}
