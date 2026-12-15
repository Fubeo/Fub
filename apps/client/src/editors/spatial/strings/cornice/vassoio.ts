// Stringhe della cornice del disegno: vassoio (Piano 8).

export const VASSOIO_IT = {
  "draw.cornice.vassoio.zoom": "Zoom",
  "draw.cornice.vassoio.fit": "Adatta",
  "draw.cornice.vassoio.frame": "Inquadra la scelta",
  "draw.cornice.vassoio.sizes": "Misure",
} as const;

export const VASSOIO_EN: Record<keyof typeof VASSOIO_IT, string> = {
  "draw.cornice.vassoio.zoom": "Zoom",
  "draw.cornice.vassoio.fit": "Fit",
  "draw.cornice.vassoio.frame": "Frame the selection",
  "draw.cornice.vassoio.sizes": "Sizes",
};
