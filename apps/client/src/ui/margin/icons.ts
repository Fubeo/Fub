// Le figure che una scheda del margine può prendere e che il set di serie non
// disegna: i tracciati del prototipo approvato (`icons.js` del simulatore),
// con i punti già sciolti in archi.
//
// Si registrano col prefisso `margine-`: un editor che porta una figura con lo
// stesso nome (l'evidenziatore dell'astuccio) la registra quando si monta, e
// due registrazioni dello stesso nome si escludono. Il nome salvato nella
// disposizione resta quello del simulatore; `marginIconName` lo traduce.
import { icon, iconEl, registerIcon } from "../icons";
import type { Lifetime } from "../lifetime";

export const MARGIN_ICONS: Readonly<Record<string, readonly string[]>> = {
  note: ["M13 3.75H8.5a3 3 0 0 0-3 3v10.5a3 3 0 0 0 3 3h7a3 3 0 0 0 3-3V9.25", "M13 3.75v3.5a2 2 0 0 0 2 2h3.5"],
  branch: ["M7 7.75v8.5", "M17 10.75c0 3.75-10 1.25-10 5.5", "M7 3.75a2 2 0 1 0 0 4a2 2 0 0 0 0-4z", "M7 16.25a2 2 0 1 0 0 4a2 2 0 0 0 0-4z", "M17 6.75a2 2 0 1 0 0 4a2 2 0 0 0 0-4z"],
  task: ["M13.5 4.5H7.5a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-5.5", "M8.75 12.25l3 3L20.25 5.75"],
  comment: ["M14 5H7.5a3 3 0 0 0-3 3v6a3 3 0 0 0 3 3h.75v3.25L12.5 17h4a3 3 0 0 0 3-3v-3.5"],
  gauge: ["M6 17.5a7.5 7.5 0 1 1 12 0", "M12 13l3.25-3.75", "M12 12.5a0.5 0.5 0 1 0 0 1a0.5 0.5 0 0 0 0-1z"],
  bookmark: ["M7.75 4.5h8.5a1.25 1.25 0 0 1 1.25 1.25V19.5L12 16l-5.5 3.5V5.75A1.25 1.25 0 0 1 7.75 4.5z"],
  user: ["M12 5.25a3.25 3.25 0 1 0 0 6.5a3.25 3.25 0 0 0 0-6.5z", "M5.5 19.25a6.5 6.5 0 0 1 13 0"],
  pencil: ["M5 19l.85-3.85L16.4 4.6a2.05 2.05 0 0 1 2.9 2.9L8.85 18.15z"],
  nodes: ["M8.25 6a3.25 3.25 0 1 0 0 6.5a3.25 3.25 0 0 0 0-6.5z", "M19.5 14.75a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0z"],
  cloud: ["M7.5 18.75a4 4 0 0 1-.75-7.93 5.75 5.75 0 0 1 11.2 1.18 3.4 3.4 0 0 1-.7 6.75z"],
  layers: ["M12 4.25l7.75 4.1L12 12.45 4.25 8.35z", "M4.25 12.2L12 16.3l7.75-4.1", "M4.25 16L12 20.1l7.75-4.1"],
  highlighter: ["M6.46 14.85L5.12 16.2L6.74 19.94L9.15 17.54", "M6.46 14.85L6.6 12.73L13.89 5.45A1.5 1.5 0 0 1 16.01 5.45L18.55 7.99A1.5 1.5 0 0 1 18.55 10.11L11.27 17.4L9.15 17.54z", "M8.72 10.61L13.39 15.28"],
  compare: ["M12 4.5v15", "M4.75 8.5h4M4.75 12h4", "M15.25 12h4M15.25 15.5h4"],
  pdf: ["M13 3.75H8.5a3 3 0 0 0-3 3v10.5a3 3 0 0 0 3 3h7a3 3 0 0 0 3-3V9.25", "M13 3.75v3.5a2 2 0 0 0 2 2h3.5", "M8.75 13.25h6.5M8.75 16.5h4"],
  type: ["M12 4.5l7.5 7.5-7.5 7.5L4.5 12z"],
  drop: ["M12 4.25s5.5 5.4 5.5 9.5a5.5 5.5 0 0 1-11 0c0-4.1 5.5-9.5 5.5-9.5z"],
};

/**
 * Le figure dei menu del margine che il set di serie non ha uguali: «Rimetti le
 * schede di serie» porta la freccia che torna indietro del simulatore (`BACK`),
 * non il `restore` delle finestre; «Sposta su/giù» i `caret` del simulatore.
 * Non sono figure da dare a una scheda.
 */
export const MARGIN_MENU_ICONS: Readonly<Record<string, readonly string[]>> = {
  rimetti: ["M4.75 12A7.25 7.25 0 1 0 12 4.75a7.85 7.85 0 0 0-5.43 2.2L4.75 8.75", "M4.75 4.75v4h4"],
  "caret-up": ["M7.25 14.25L12 9.5l4.75 4.75"],
  "caret-down": ["M7.25 9.75L12 14.5l4.75-4.75"],
};

/** Il nome registrato della figura `name` di una scheda: le figure del margine portano il prefisso. */
export function marginIconName(name: string): string {
  return Object.prototype.hasOwnProperty.call(MARGIN_ICONS, name) ? `margine-${name}` : name;
}

/**
 * Il foglio del simulatore davanti al nome di una nota (`rowIcon`): righe e
 * schede della Scrivania e del foglio vuoto. Si registra da sé, perché le
 * schede del margine possono non essere montate.
 */
export function noteIcon(): SVGElement | "" {
  const name = marginIconName("note");
  if (icon(name) === "") registerIcon(name, MARGIN_ICONS.note!);
  return iconEl(name) ?? "";
}

/** Registra per la vita che riceve le figure delle schede, se un'altra vita non le tiene già. */
export function mountMarginIcons(lifetime: Lifetime): void {
  for (const [name, paths] of Object.entries({ ...MARGIN_ICONS, ...MARGIN_MENU_ICONS })) {
    if (icon(`margine-${name}`) !== "") continue;
    lifetime.add(registerIcon(`margine-${name}`, paths));
  }
}
