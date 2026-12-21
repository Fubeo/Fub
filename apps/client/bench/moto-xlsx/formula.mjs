// Le coreografie del moto dell'area «formula» (la barra della formula). Le raccoglie
// `motion-rules-xlsx.mjs`; la forma di una coreografia la spiega `motion-rules.mjs`.

/// I gesti che fanno partire un moto dell'area, con quello che lo disfa.
export const CHOREOGRAPHIES = [];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [
  {
    source: "src/editors/grid/formula-aiuti.ts",
    reason: "il campo di una formula che non si legge trema una volta, 220 ms, e torna dov'era: non arriva in uno stato nuovo e non c'è un gesto che lo disfi. Col moto ridotto sta fermo",
  },
];
