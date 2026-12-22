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

/// L'interruttore «Carta adattata» del riquadro dello zoom, che il pulsante del
/// vassoio apre nella preparazione della scena e che resta aperto per i due gesti.
const ZOOM = ".pane.focus .of-bar .of-zb";
const ADAPT = ".of-pop.of-zoom [data-adapt]";
const toggleAdapted = (page) => page.locator(ADAPT).click();
/// La carta com'è: adattata (di notte, scura) o quella bianca del file, detta
/// sia dall'interruttore sia dal guscio, che l'inchiostro lo scrive per ultimo.
const adapted = (want) => (page) =>
  page.evaluate(
    ([toggle, on]) =>
      document.querySelector(toggle)?.getAttribute("aria-checked") === String(on) &&
      document.querySelector(`.pane.focus .dx[data-paper="${on ? "adapt" : "white"}"][data-ink="${on ? "dark" : "light"}"]`) !== null,
    [ADAPT, want],
  );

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
  {
    id: "documenti-carta-adattata",
    title: "Documenti: «Carta adattata» nel riquadro dello zoom cambia la carta, che torna con una dissolvenza",
    sources: ["src/editors/documenti/views/zoom.ts"],
    scene: "documenti-lettera",
    setup: async (page) => {
      await page.locator(ZOOM).click();
      await page.locator(ADAPT).waitFor({ state: "visible" });
    },
    act: toggleAdapted,
    arrived: adapted(true),
    undo: toggleAdapted,
    returned: adapted(false),
  },
];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [];
