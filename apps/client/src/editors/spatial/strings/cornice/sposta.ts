// Stringhe della cornice del disegno: sposta, copia con Alt, ripeti con Ctrl+D (Piano 8 T5).

export const SPOSTA_IT = {
  "draw.cornice.move.copied.one": "Copia spostata",
  "draw.cornice.move.copied.other": "{count} copie spostate",
  "draw.cornice.move.copied.step": "Copie spostate",
  "draw.cornice.move.repeated": "Ripetuto lo spostamento",
  "draw.cornice.move.hint.copy": "lascia una copia",
  "draw.cornice.move.hint.copying": "Lasci una copia",
  "draw.cornice.move.hint.straight": "dritto",
  "draw.cornice.move.hint.then": "poi",
  "draw.cornice.move.hint.repeats": "la ripete",
  "draw.cornice.move.key.straight": "Maiusc",
  "draw.cornice.move.key.repeat": "Ctrl D",
} as const;

export const SPOSTA_EN: Record<keyof typeof SPOSTA_IT, string> = {
  "draw.cornice.move.copied.one": "Moved copy",
  "draw.cornice.move.copied.other": "{count} moved copies",
  "draw.cornice.move.copied.step": "Moved copies",
  "draw.cornice.move.repeated": "Repeated move",
  "draw.cornice.move.hint.copy": "leaves a copy",
  "draw.cornice.move.hint.copying": "Leaving a copy",
  "draw.cornice.move.hint.straight": "straight",
  "draw.cornice.move.hint.then": "then",
  "draw.cornice.move.hint.repeats": "repeats it",
  "draw.cornice.move.key.straight": "Shift",
  "draw.cornice.move.key.repeat": "Ctrl D",
};
