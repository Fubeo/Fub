// Le coreografie del moto dell'area «oggetti» (gli oggetti). Le raccoglie
// `motion-rules-documenti.mjs`; la forma di una coreografia la spiega `motion-rules.mjs`.

/// I gesti che fanno partire un moto dell'area, con quello che lo disfa.
export const CHOREOGRAPHIES = [];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [
  {
    source: "src/editors/documenti/objects/frame.ts",
    reason:
      "la molla della cornice parte da «Testo intorno», che sta solo nel menu dell'oggetto: il suo moto si mescolerebbe a quello del menu; la coreografia nasce col pulsante della sezione Oggetto nella barra (T27)",
  },
];
