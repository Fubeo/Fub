// Stringhe della cornice del disegno: sposta, copia con Alt, ripeti con Ctrl+D (Piano 8 T5).

export const SPOSTA_IT = {
  "draw.cornice.move.copied.one": "Copia spostata",
  "draw.cornice.move.copied.other": "{count} copie spostate",
  "draw.cornice.move.repeated": "Ripetuto lo spostamento",
} as const;

export const SPOSTA_EN: Record<keyof typeof SPOSTA_IT, string> = {
  "draw.cornice.move.copied.one": "Moved copy",
  "draw.cornice.move.copied.other": "{count} moved copies",
  "draw.cornice.move.repeated": "Repeated move",
};
