// Le coreografie del moto dell'area «barra» (il vassoio del documento e la mini-barra). Le raccoglie
// `motion-rules-documenti.mjs`; la forma di una coreografia la spiega `motion-rules.mjs`.
import { trascinaLaScelta } from "../scene/documenti/vassoio.mjs";

const MINI = ".pane.focus .of-mini";

/// I gesti che fanno partire un moto dell'area, con quello che lo disfa.
export const CHOREOGRAPHIES = [
  {
    id: "documenti-mini-barra",
    title: "Documenti: la mini-barra entra sopra il testo scelto col mouse",
    sources: ["src/editors/documenti/bar/mini.ts"],
    scene: "documenti-cursore",
    act: trascinaLaScelta,
    arrived: (page) => page.evaluate((s) => document.querySelector(s) !== null, MINI),
    undo: null,
    irreversible: "se ne va di colpo quando la scelta si chiude, come nel simulatore (docx-cmd.js, `dxMini`): non c'è un'uscita da interrompere",
    track: [MINI],
  },
];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [];
