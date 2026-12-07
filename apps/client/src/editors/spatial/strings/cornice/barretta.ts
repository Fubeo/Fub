// Stringhe della cornice del disegno: barretta sopra la scelta (Piano 8 T13).

export const BARRETTA_IT = {
  "draw.cornice.barretta.label": "Azioni sulla scelta",
  "draw.cornice.barretta.nodes": "Punti",
  "draw.cornice.barretta.text": "Scrivi",
  "draw.cornice.barretta.rotate90": "Ruota di 90°",
  "draw.cornice.barretta.more": "Altro",
  "draw.cornice.barretta.done": "Fine",
} as const;

export const BARRETTA_EN: Record<keyof typeof BARRETTA_IT, string> = {
  "draw.cornice.barretta.label": "Selection actions",
  "draw.cornice.barretta.nodes": "Points",
  "draw.cornice.barretta.text": "Edit text",
  "draw.cornice.barretta.rotate90": "Rotate 90°",
  "draw.cornice.barretta.more": "More",
  "draw.cornice.barretta.done": "Done",
};
