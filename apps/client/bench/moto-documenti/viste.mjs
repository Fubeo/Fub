// Le coreografie del moto dell'area «viste» (i modi e lo zoom). Le raccoglie
// `motion-rules-documenti.mjs`; la forma di una coreografia la spiega `motion-rules.mjs`.

const has = (selector) => (page) => page.evaluate((s) => document.querySelector(s) !== null, selector);
/// Il modo del riquadro a fuoco cambiato come lo cambia il menu del modo.
const docMode = (mode) => (page) =>
  page.evaluate(async (m) => {
    const { setMode } = await import("/src/state/document-controller.ts");
    await setMode(m);
  }, mode);
const shown = (mode) => has(`.dx[data-mode="${mode}"]`);

/// I gesti che fanno partire un moto dell'area, con quello che lo disfa.
export const CHOREOGRAPHIES = [
  {
    id: "documenti-modo",
    title: "Documenti: cambiando modo il palco entra dal basso e si accende, la carta al suo posto",
    sources: ["src/editors/documenti/views/modes.ts"],
    scene: "documenti-lettera",
    act: docMode("writing"),
    arrived: shown("scrittura"),
    undo: docMode("document"),
    returned: shown("pagina"),
    // In Scrittura il motore impagina la colonna sul riquadro (la vista Web):
    // il palco cambia misure di colpo a ogni cambio fra la carta impaginata e
    // la colonna, all'andata come al ritorno, come nel prototipo, dove `dxLay`
    // rifà `d.sw` sulla finestra (PLAN-ui/src/docx-view.js, riga 40).
    prototypeJumps: [
      {
        target: /div\.dx-scroll(?::nth-child\(\d+\))? > div\.dx-stage(?::nth-child\(\d+\))?$/,
        motivo: "fra Pagina e Scrittura il palco prende le misure della colonna che il motore reimpagina, come `d.sw` del prototipo (docx-view.js, riga 40)",
      },
    ],
  },
];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [
  {
    source: "src/editors/documenti/views/zoom.ts",
    reason: "la sfumatura della carta parte dall'interruttore del riquadro dello zoom, che si apre dal pulsante del vassoio (T27): la coreografia nasce con quel pulsante",
  },
];
