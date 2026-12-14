// Parti comuni della mappa del foglio (`mappa-xlsx.mjs`, T34 del piano
// `piano/cornice-office`): il simulatore, gli stati, la traduzione dei token e
// i gesti che portano il foglio del simulatore in uno stato.
//
// Il simulatore, gli stati e la traduzione sono quelli della mappa dei
// documenti (`documenti/comuni.mjs`), importati e non copiati: lo stesso file
// del piano, le stesse due luci e le stesse due larghezze. Il telefono manca
// come per il documento: il simulatore della cornice non ha una finestra da
// telefono (i suoi comandi di larghezza sono 760, 1100 e piena), e i pezzi
// che si vedono solo a 390 stanno in `DA_COPRIRE` di `stretto.mjs`, con la
// scena dell'app `foglio-telefono` che li mostra.
//
// Il foglio si apre e si pilota da `window.__fub` (`show`, `XL`, `setMode`),
// come le scene del piano (`PLAN-ui/scene/scena-foglio.mjs`): le celle del
// simulatore stanno su una tela, e i punti si calcolano dalle sue misure.
import { PROTOTIPO as DOCUMENTI, STATI, TUTTI, LARGHI, STRETTI, TRADUZIONE, TRADUZIONI, DIMENSIONI, ALLINEAMENTO, P, A, attende } from "../documenti/comuni.mjs";

export { STATI, TUTTI, LARGHI, STRETTI, TRADUZIONE, TRADUZIONI, DIMENSIONI, ALLINEAMENTO, P, A, attende };

export const PROTOTIPO = { ...DOCUMENTI, nome: "xlsx" };

/// Il foglio d'esempio del simulatore: i conti con tre fogli, una tabella, un
/// commento con risposta e le formule fra i fogli. L'app apre `Dati/Conti.xlsx`
/// del banco.
export const CONTI = "xlsx-conti";

/// Il foglio del simulatore, nel riquadro col fuoco.
export const X = `${P} .xl`;

const dueFotogrammi = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/// Apre il foglio nel riquadro col fuoco e aspetta la sua barra.
export async function apri(page, id = CONTI) {
  await page.evaluate((id) => window.__fub.show(id), id);
  await page.waitForSelector(`${X} .xl-foot`);
  // Il simulatore parte con due pannelli affiancati, e il foglio ne prende
  // metà (e nel suo vassoio restano due o tre comandi). Le scene
  // dell'app aprono il foglio da solo: il simulatore chiude l'altro pannello.
  await page.evaluate(() => {
    for (const p of [...window.__fub.PANES]) if (!p.el.hasAttribute("data-focus")) window.__fub.closePane(p);
  });
  await page.waitForFunction(() => window.__fub.PANES.length === 1);
  await dueFotogrammi(page);
}

/// Il centro di una cella («E8»), in coordinate della pagina: la formula di
/// `at` di `scena-foglio.mjs`, che tiene conto dei riquadri bloccati.
export function cella(page, a1, id = CONTI) {
  return page.evaluate(
    ([id, a1]) => {
      const x = window.__fub.XL[id];
      const m = /^([A-Z])(\d+)$/.exec(a1);
      const c = m[1].charCodeAt(0) - 65;
      const r = Number(m[2]) - 1;
      const b = x.body.getBoundingClientRect();
      const fx = c < x.fc ? 0 : x.sx;
      const fy = r < x.fr ? 0 : x.sy;
      return { x: b.left + x.hw + (x.cx[c] + x.cx[c + 1]) / 2 - fx, y: b.top + x.hh + (x.ry[r] + x.ry[r + 1]) / 2 - fy };
    },
    [id, a1],
  );
}

/// Un clic su una cella, col puntatore: la tela non ha un elemento per cella.
export async function clicCella(page, a1, opzioni = {}) {
  const q = await cella(page, a1);
  await page.mouse.click(q.x, q.y, opzioni);
  await dueFotogrammi(page);
}

/// Sceglie una sezione del vassoio del foglio.
export async function sezione(page, id) {
  await page.evaluate((s) => document.querySelector(s).click(), `${X} .of-tab[data-sec="${id}"]`);
  await page.waitForSelector(`${X} .of-bar[data-sec="${id}"]`);
  await dueFotogrammi(page);
}

/// Un comando del vassoio: se a questa larghezza è finito in «Altro», lo si
/// prende da lì (`run` di `scena-foglio.mjs`).
export async function comando(page, id) {
  const b = page.locator(`${X} [data-c="${id}"]:not([data-arrow])`).first();
  // Clic dal DOM, come `sezione`: nel simulatore il riquadro vuoto della
  // cronologia (`.sheet-banner`, `display: flex` anche con `hidden`) sta sopra
  // il vassoio e prenderebbe il clic del mouse.
  if (await b.isVisible()) await b.evaluate((e) => e.click());
  else {
    const nome = await b.getAttribute("aria-label");
    await page.locator(`${X} [data-more]`).first().evaluate((e) => e.click());
    await page.locator(".context-menu").getByText(nome, { exact: true }).evaluate((e) => e.click());
  }
  await dueFotogrammi(page);
}

/// Il vassoio del foglio nell'app: dentro la superficie della griglia.
const BARRA_APP = `${A} .grid-surface .of-bar`;

/// Una sezione del vassoio nell'app, come `sezione` nel simulatore.
export async function sezioneApp(page, id) {
  await page.evaluate((s) => document.querySelector(s).click(), `${A} .grid-surface .of-tab[data-sec="${id}"]`);
  await page.waitForSelector(`${BARRA_APP}[data-sec="${id}"]`);
  await dueFotogrammi(page);
}

/// Un comando del vassoio nell'app, come `comando`: se a questa larghezza è
/// finito in «Altro» (`fit()` lo nasconde), lo si prende da lì.
export async function comandoApp(page, id) {
  const b = page.locator(`${BARRA_APP} [data-c="${id}"]:not([data-arrow])`).first();
  if (await b.isVisible()) await b.click();
  else {
    const nome = await b.getAttribute("aria-label");
    await page.locator(`${BARRA_APP} [data-more]`).first().click();
    await page.locator(".context-menu").getByText(nome, { exact: true }).click();
  }
  await dueFotogrammi(page);
}

/// Il modo del foglio: `visualizzazione`, o quello di serie.
export async function modo(page, m) {
  await page.evaluate((m) => window.__fub.setMode(window.__fub.focus(), m), m);
  await page.waitForSelector(`${X}[data-mode="${m}"]`);
  await dueFotogrammi(page);
}

/// Dal lato dell'app: la superficie del foglio nel riquadro col fuoco.
export const G = `${A} .grid-surface`;
