// Le coreografie del moto dell'area «stati» (gli stati del documento). Le raccoglie
// `motion-rules-documenti.mjs`; la forma di una coreografia la spiega `motion-rules.mjs`.

/// I gesti che fanno partire un moto dell'area, con quello che lo disfa.
export const CHOREOGRAPHIES = [];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [
  {
    source: "src/editors/documenti/states/guides.ts",
    reason: "parte da solo quando la carta cambia misura e finisce da solo: non c'è un gesto che lo disfa; lo prova header-footer.test.ts",
  },
  {
    source: "src/editors/documenti/states/bands.ts",
    reason: "la fascia chiusa si spegne e non torna finché l'app resta aperta: non c'è un gesto che la disfa; la chiusura la prova states.test.ts",
  },
];
