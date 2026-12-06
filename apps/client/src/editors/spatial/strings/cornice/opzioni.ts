// Le stringhe della fila delle opzioni del disegno nella cornice (Piano 8).

export const OPZIONI_CORNICE_IT = {
  "draw.cornice.eyedropper.empty": "Niente sotto il contagocce: tocca una forma colorata.",
  "draw.cornice.eyedropper.applied": "Stile applicato alla selezione.",
  "draw.cornice.eyedropper.picked": "Stile preso per disegnare: {color}.",
} as const;

export const OPZIONI_CORNICE_EN: Record<keyof typeof OPZIONI_CORNICE_IT, string> = {
  "draw.cornice.eyedropper.empty": "Nothing under the eyedropper: tap a colored shape.",
  "draw.cornice.eyedropper.applied": "Style applied to the selection.",
  "draw.cornice.eyedropper.picked": "Style picked for drawing: {color}.",
};
