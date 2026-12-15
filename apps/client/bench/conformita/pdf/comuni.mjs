// Parti comuni della mappa del PDF (`mappa-pdf.mjs`, T1 del piano
// `piano/cornice-pdf`): il prototipo, gli stati, i token e i gesti che
// portano i due lati nello stesso punto.
//
// Il prototipo è `PLAN-ui/pdf.html` del ramo del piano: la cornice nuova
// (versione 41) col PDF lungo. Carica il suo motore e i PDF con `fetch`, che
// da `file:` non arriva: la mappa dice `servi` e il banco lo serve da
// `http://fub.test/` (`servi.mjs`). È lo stesso simulatore della cornice dei
// documenti: i controlli di luce e di larghezza sono `#luce` e `#finestra`
// (i comandi di `cornice/comuni.mjs`), il PDF nasce dentro `#app` e si apre
// e si pilota da `window.__fub` (`show`, `focus().pdf`), come fanno le scene
// del piano (`PLAN-ui/scene/scena-pdf.mjs`).
//
// Il piano chiedeva i pulsanti `[data-set=…]` dell'editor e la radice `#win`:
// in `pdf.html` quei pulsanti ci sono ma sono nascosti e pilotano solo
// l'editor vecchio (`#win`, che il PDF aperto nasconde), e la cornice non ha
// una larghezza da telefono (Stretta 760, Media 1100, Piena). Il codice vince
// sul piano: radice `#app`, comandi della cornice, e gli stati del telefono
// mancano finché il prototipo non li ha (scritto nel registro del piano).
import { PROTOTIPO as CORNICE } from "../cornice/comuni.mjs";

export { A, LARGHI, P, STATI, STRETTI, TRADUZIONE, TRADUZIONI, TUTTI } from "../documenti/comuni.mjs";
import { A, LARGHI, P } from "../documenti/comuni.mjs";

/// Il prototipo del piano del PDF.
export const PROTOTIPO = {
  nome: "pdf",
  ramo: "piano/cornice-pdf",
  file: "PLAN-ui/pdf.html",
  servi: true,
  radice: "#app",
  comandi: CORNICE.comandi,
};

/// Le due luci a finestra larga, solo chiaro: la carta di notte con la luce
/// del giorno (con la luce scura la carta è già quella del tema).
export const CHIARI = ["chiaro-1280", "chiaro-700"];

/// Il tempo che il prototipo ha per arrivare al PDF pronto: oltre, è un
/// errore che dice dove si è fermato, non una lettura vuota.
const PRONTO_MS = 20_000;

const dueFotogrammi = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/// Apre il PDF lungo del prototipo nel riquadro col fuoco, aspetta che sia
/// pronto e lo porta alla prima pagina disegnata, come la scena dell'app.
export async function apri(page) {
  await page.evaluate(() => window.__fub.show("pdf-lungo"));
  try {
    await page.waitForFunction(() => window.__fub.focus()?.pdf?.d?.state === "ready", null, { timeout: PRONTO_MS });
  } catch {
    const stato = await page.evaluate(() => {
      const d = window.__fub.focus()?.pdf?.d;
      return d ? `${d.state}${d.error ? `: ${d.error}` : ""}` : "nessun PDF nel riquadro col fuoco";
    });
    throw new Error(`il PDF lungo del prototipo non è pronto dopo ${PRONTO_MS / 1000} s (${stato})`);
  }
  await page.evaluate((p) => {
    const scroll = document.querySelector(`${p} .pdv-scroll`);
    if (scroll) scroll.scrollTop = 0;
  }, P);
  await page.waitForSelector(`${P} .pdv-page[data-n="1"][data-ok]`);
  await dueFotogrammi(page);
}

/// Un clic dato dal DOM: un comando del vassoio non ha bisogno del puntatore.
export async function clic(page, selettore) {
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) throw new Error(`manca ${s}`);
    el.click();
  }, selettore);
  await dueFotogrammi(page);
}

/// Un clic dato dal DOM senza aspettare fotogrammi: il gesto di una voce
/// delle animazioni, che gira a tempo fermo.
export const premi = (page, selettore) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) throw new Error(`manca ${s}`);
    el.click();
  }, selettore);

/// Il fuoco sul PDF: un clic in alto sulla prima pagina, dove non c'è testo
/// né segno.
export async function fuoco(page, radice) {
  const box = await area(page, radice);
  await page.mouse.click(box.x + box.width / 2, box.y + 40);
}

/// Porta il PDF del riquadro col fuoco in Modifica, dai due lati: un clic
/// in alto sulla pagina per il fuoco e Ctrl E, come `edit` del prototipo.
/// `radice` è il riquadro col fuoco del lato (`P` o `A`).
export async function modifica(page, radice) {
  const sel = `${radice} .pdv`;
  if (await page.evaluate((s) => document.querySelector(s)?.dataset.mode === "modifica", sel)) return;
  await fuoco(page, radice);
  await page.keyboard.press("Control+e");
  await page.waitForSelector(`${sel}[data-mode="modifica"] .pdk`);
  await dueFotogrammi(page);
}

/// Un tratto col puntatore premuto lungo `punti` (coordinate della pagina).
export async function tratto(page, punti, passi = 4) {
  await page.mouse.move(punti[0][0], punti[0][1]);
  await page.mouse.down();
  for (const [x, y] of punti.slice(1)) await page.mouse.move(x, y, { steps: passi });
  await page.mouse.up();
  await dueFotogrammi(page);
}

/// Il riquadro dello scorrimento del PDF, per i gesti sulla pagina. Nel
/// prototipo la finestra stessa scorre (sotto la cornice ci sono le note
/// delle versioni) e un fuoco può spostarla: si riporta in cima prima di
/// misurare, come `page()` di `pdflazo`.
export async function area(page, radice) {
  await page.evaluate(() => window.scrollTo(0, 0));
  return page.locator(`${radice} .pdv-scroll`).boundingBox();
}

/// La parte visibile della prima pagina, per i gesti che disegnano: le
/// misure in proporzione alla pagina tengono i tratti dentro il foglio
/// anche a 700 px, dove la pagina è più stretta (`page()` di `pdflazo`).
export async function pagina(page, radice) {
  const scroll = await area(page, radice);
  const foglio = await page.locator(`${radice} .pdv-page[data-n="1"]`).boundingBox();
  const y = Math.max(foglio.y, scroll.y);
  return { x: foglio.x, y, width: foglio.width, height: Math.min(foglio.y + foglio.height, scroll.y + scroll.height) - y };
}

/// Mette `attende` (il task del piano che porta la parte) su ogni pezzo o
/// voce di un elenco che non lo dice già: il task lo toglie dal suo file.
export function attende(task, voci) {
  return voci.map((v) => ({ attende: `piano/cornice-pdf ${task}`, ...v }));
}

/// La scena dell'app: il PDF lungo aperto (`bench/scene/shell-pdf.mjs`).
export const SCENA = "pdf-lungo";

/// Un pezzo con lo stesso selettore dai due lati, dentro il riquadro col
/// fuoco: le classi `pdv-*`, `pdk-*` e `ink-*` dell'app sono quelle del
/// prototipo.
export const pezzo = (id, vista, selettore, proprieta, altro = {}) => ({
  id,
  vista,
  prototipo: `${P} ${selettore}`,
  app: `${A} ${selettore}`,
  proprieta,
  ...altro,
});

/// Il puntatore sopra un elemento, dai due lati (`gesto` di un pezzo).
export const sopra = (selettore) => ({ tipo: "hover", prototipo: `${P} ${selettore}`, app: `${A} ${selettore}` });

/// Una parte intera che il banco non confronta ancora, con la ragione
/// (`DA_COPRIRE`): il task che la porta la trasforma in pezzi.
export const daCoprire = (id, selettore, perche) => ({ id, prototipo: `${P} ${selettore}`, app: `${A} ${selettore}`, perche });

/// L'entrata di un elemento, dai due lati: `prepara` a tempo vero (dopo il
/// PDF aperto), `gesto` a tempo fermo, poi si campiona `compare` e ciò che
/// dice `elementi` (`[id, selettore, proprietà]`, di base posa e opacità:
/// i moti del prototipo sono molle date da `spring`, non transizioni CSS).
export function entrata({ id, stati = LARGHI, prepara, gesto, compare, elementi }) {
  const posa = ["geometria", "opacity"];
  return {
    id,
    stati,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        if (prepara) await prepara(page, P);
      },
      gesto: (page) => gesto(page, P),
      attende: `${P} ${compare}`,
    },
    app: {
      scena: SCENA,
      ...(prepara ? { prepara: (page) => prepara(page, A) } : {}),
      gesto: (page) => gesto(page, A),
      attende: `${A} ${compare}`,
    },
    elementi: elementi.map(([eid, sel, proprieta = posa]) => ({ id: eid, prototipo: `${P} ${sel}`, app: `${A} ${sel}`, proprieta })),
  };
}
