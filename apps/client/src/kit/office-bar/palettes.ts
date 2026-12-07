// Tavolozze e schiarimento notturno per il vassoio d'ufficio (`PLAN-ui/src/office.js`, T9).
export type OfficeSwatch = readonly [label: string, hex: string];

export const OF_INK: readonly OfficeSwatch[] = [
  ["Nero", "#1d1d1b"],
  ["Grigio scuro", "#5f6661"],
  ["Rosso scuro", "#9b2226"],
  ["Rosso", "#d93a2b"],
  ["Arancione", "#e07a12"],
  ["Giallo scuro", "#b08900"],
  ["Verde", "#2f8f46"],
  ["Verde acqua", "#00897b"],
  ["Azzurro", "#2e9bd6"],
  ["Blu", "#2563c9"],
  ["Blu scuro", "#1e3a8a"],
  ["Viola", "#7b3fb5"],
  ["Porpora", "#a2308f"],
  ["Rosa", "#d6417f"],
  ["Grigio chiaro", "#a9b0ab"],
  ["Bianco", "#ffffff"],
] as const;

export const OF_MARK: readonly OfficeSwatch[] = [
  ["Giallo", "#ffe66b"],
  ["Verde chiaro", "#b6f0c1"],
  ["Turchese", "#a5efe6"],
  ["Azzurro", "#b9e2fb"],
  ["Viola", "#dcc8f7"],
  ["Rosa", "#fbc4d8"],
  ["Arancione", "#ffd19a"],
  ["Grigio chiaro", "#e3e6e4"],
] as const;

export const OF_FILL: readonly OfficeSwatch[] = [
  ["Giallo", "#fff3bf"],
  ["Arancione", "#ffe3c2"],
  ["Rosso", "#fbd5d0"],
  ["Rosa", "#f8d4e4"],
  ["Viola", "#e6daf8"],
  ["Blu", "#d4e4fb"],
  ["Azzurro", "#d2eefb"],
  ["Verde acqua", "#cdeee9"],
  ["Verde", "#d3efd9"],
  ["Verde chiaro", "#e6f4c9"],
  ["Grigio chiaro", "#eceeed"],
  ["Grigio scuro", "#c9cfcb"],
  ["Giallo scuro", "#f2c94c"],
  ["Verde brillante", "#7fd18b"],
  ["Turchese", "#6fd0e0"],
  ["Blu scuro", "#8fb3ef"],
] as const;

function ofRgb(hex: string): [number, number, number] {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Porting letterale di `ofNight` (`office.js`): schiarisce un inchiostro per la carta scura. */
export function ofNight(hex: string): string {
  const rgb = ofRgb(hex).map((x) => x / 255);
  const lightness = (Math.max(...rgb) + Math.min(...rgb)) / 2;
  const want = lightness < 0.2 ? 0.84 : 0.68;
  const factor = lightness >= want ? 0 : (want - lightness) / (1 - lightness);
  const out = rgb.map((x) => Math.round((x + (1 - x) * factor) * 255));
  return `rgb(${out.join(" ")})`;
}
