// Le coreografie del moto dell'area «barra» (il vassoio del documento e la mini-barra). Le raccoglie
// `motion-rules-documenti.mjs`; la forma di una coreografia la spiega `motion-rules.mjs`.

const FIND = ".pane.focus .of-find";

/// I gesti che fanno partire un moto dell'area, con quello che lo disfa.
export const CHOREOGRAPHIES = [
  {
    id: "documenti-trova",
    title: "Documenti: la riga «Trova e sostituisci» scende sotto il vassoio",
    sources: ["src/editors/documenti/bar/find.ts"],
    scene: "documenti-cursore",
    act: (page) => page.keyboard.press("Control+f"),
    arrived: (page) => page.evaluate((s) => document.querySelector(s) !== null, FIND),
    undo: null,
    irreversible: "si chiude di colpo, come nel simulatore: non c'è un'uscita da interrompere",
    track: [FIND],
  },
];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [];
