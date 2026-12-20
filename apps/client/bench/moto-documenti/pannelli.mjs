// Le coreografie del moto dell'area «pannelli» (Revisioni, Commenti, Proprietà). Le raccoglie
// `motion-rules-documenti.mjs`; la forma di una coreografia la spiega `motion-rules.mjs`.

/// I gesti che fanno partire un moto dell'area, con quello che lo disfa.
export const CHOREOGRAPHIES = [];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [
  {
    source: "src/editors/documenti/side/bubbles.ts",
    reason: "la bolla entra quando un commento è appena nato: il gesto cambia il documento, e disfarlo lo cambia un'altra volta; l'arrivo lo prova side/index.test.ts",
  },
  {
    source: "src/editors/documenti/side/glows.ts",
    reason: "il lampo sfuma da sé e il velo finisce col documento cambiato: nessun gesto li disfa, e che non resti niente lo prova side/index.test.ts",
  },
  {
    source: "src/editors/documenti/side/index.ts",
    reason: "la risposta entra nel filo quando il motore l'ha scritta: non c'è un gesto che la disfa; il filo che la mostra lo prova side/index.test.ts",
  },
];
