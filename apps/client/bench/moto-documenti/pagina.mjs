// Le coreografie del moto dell'area «pagina» (la pagina dipinta). Le raccoglie
// `motion-rules-documenti.mjs`; la forma di una coreografia la spiega `motion-rules.mjs`.

const LAYOUT = '.pane.focus .of-tab[data-sec="layout"]';
const ORIENT = '.pane.focus .of-bar[data-sec="layout"] [data-c="orient"]';
/// L'orientamento scelto dal suo menu nella sezione Layout del vassoio, come lo sceglie chi scrive.
const orient = (label) => async (page) => {
  await page.locator(LAYOUT).click();
  await page.locator(ORIENT).click();
  // Il menu chiuso del gesto di prima resta nel DOM, nascosto: conta quello aperto.
  await page.getByRole("menuitemradio", { name: label, exact: true }).locator("visible=true").click();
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

/// I gesti che fanno partire un moto dell'area, con quello che lo disfa.
export const CHOREOGRAPHIES = [
  {
    id: "documenti-carta-verso",
    title: "Documenti: cambiando orientamento la carta nuova sale dal basso e quella di troppo sbiadisce",
    sources: ["src/editors/documenti/surface.ts"],
    scene: "documenti-lettera",
    act: orient("Orizzontale"),
    arrived: wide(true),
    undo: orient("Verticale"),
    returned: async (page) => (await wide(false)(page)) && (await papers(page)) >= 1,
  },
];
/// I file dell'area che muovono qualcosa senza una coreografia, con la ragione.
export const UNCOVERED = [];
