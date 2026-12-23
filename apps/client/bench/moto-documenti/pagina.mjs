// Le coreografie del moto dell'area «pagina» (la pagina dipinta). Le raccoglie
// `motion-rules-documenti.mjs`; la forma di una coreografia la spiega `motion-rules.mjs`.

const LAYOUT = '.pane.focus .of-tab[data-sec="layout"]';
const ORIENT = '.pane.focus .of-bar[data-sec="layout"] [data-c="orient"]';
/// L'orientamento scelto dal suo menu nella sezione Layout del vassoio, come lo sceglie chi scrive.
/// Il menu ignora la voce già scelta, e lo sa da uno stato che il motore manda dopo la carta: finché
/// dà per scelta quella chiesta lo si richiude e si riapre, o il gesto non farebbe niente.
const orient = (label) => async (page) => {
  await page.locator(LAYOUT).click();
  // Il menu chiuso del gesto di prima resta nel DOM, nascosto: conta quello aperto.
  const item = page.getByRole("menuitemradio", { name: label, exact: true }).locator("visible=true");
  for (let tries = 0; tries < 40; tries++) {
    await page.locator(ORIENT).click();
    if ((await item.getAttribute("aria-checked")) !== "true") return item.click();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(50);
  }
  throw new Error(`il menu dà ancora per scelto «${label}»`);
};
/// Quante pagine dipinte ha il riquadro a fuoco (quelle che sbiadiscono contano finché ci sono).
const papers = (page) => page.evaluate(() => document.querySelectorAll(".pane.focus .dx-paper").length);
/// La prima pagina più larga che alta, o il contrario, e i margini di un momento già spenti:
/// la cornice che il cambio di carta accende per un secondo e mezzo (`states/guides.ts`) è
/// uno stato a tempo, non una corsa, e lo scatto finale non deve coglierla accesa.
const wide = (want) => (page) =>
  page.evaluate((w) => {
    const paper = document.querySelector(".pane.focus .dx-paper");
    if (!paper || document.querySelector(".pane.focus [data-guides]")) return false;
    const { width, height } = paper.getBoundingClientRect();
    return width > height === w;
  }, want);

/// La carta ha preso la forma chiesta: la misura arriva dal motore, un messaggio dopo il gesto.
/// Prima di allora non è partito niente, e il fotogramma misurato dipenderebbe da chi arriva primo.
const shaped = (want) => (page) =>
  page.evaluate((w) => {
    const box = document.querySelector(".pane.focus .dx-paper")?.getBoundingClientRect();
    return box !== undefined && box.width > box.height === w;
  }, want);

/// I gesti che fanno partire un moto dell'area, con quello che lo disfa.
export const CHOREOGRAPHIES = [
  {
    id: "documenti-carta-verso",
    title: "Documenti: cambiando orientamento la pagina rifatta sfuma dentro, la carta nuova sale dal basso e quella di troppo sbiadisce",
    sources: ["src/editors/documenti/surface.ts", "src/editors/documenti/states/guides.ts"],
    scene: "documenti-lettera",
    act: orient("Orizzontale"),
    started: shaped(true),
    arrived: wide(true),
    undo: orient("Verticale"),
    reversing: shaped(false),
    prototypeJumps: [
      {
        target: /div\.dx-papers(?::nth-child\(\d+\))? > div\.dx-paper(?::nth-child\(\d+\))?::after$/,
        motivo:
          "la carta cambia posto e forma in un colpo, a ogni gesto, col velo che le sta sopra: `dxLay` del prototipo scrive `--t`, `--h` e `--u` senza una corsa (docx-view.js, righe 37-68). Che l'opacità del velo prosegua lo provano header-footer.test.ts e surface.test.ts",
      },
    ],
    returned: async (page) => (await wide(false)(page)) && (await papers(page)) >= 1,
  },
];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [];
