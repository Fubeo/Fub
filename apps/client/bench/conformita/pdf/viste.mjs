// Le viste della mappa del PDF: come i due lati arrivano allo stesso punto.
// Nel prototipo ogni vista parte da `apri` (il PDF lungo pronto, alla prima
// pagina) e fa i gesti della scena omonima di `PLAN-ui/scene/scena-pdf.mjs`
// (`pdf1`, `pdfzp`, `pdfcarta`, `pdfmini`, `pdfcerca`, `pdftesto`, `pdfmod`,
// `pdfastuccio`, `pdflazo`, `pdfnota`); nell'app parte dalla scena
// `pdf-lungo` (`bench/scene/shell-pdf.mjs`) e fa gli stessi gesti sui
// selettori dell'app, che sono gli stessi del prototipo.
import { A, CHIARI, LARGHI, P, SCENA, TUTTI, apri, area, clic, modifica, pagina, tratto } from "./comuni.mjs";

/// Un clic con `detail: 1`, come `hit` di `pdfcarta`: un clic del puntatore
/// e non della tastiera, senza aspettare che niente copra il bottone.
const colpo = (page, selettore) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) throw new Error(`manca ${s}`);
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  }, selettore);

const zoom = async (page, r) => {
  await clic(page, `${r} [data-pdv="zoom"]`);
  await page.waitForSelector(".pdv-zp");
};

/// Lo zoom a 100 %, scelto dalla sua tacca nel riquadro aperto: lo zoom
/// automatico dipende dalla larghezza del foglio, che fra il prototipo e il
/// banco non è la stessa (la cornice del prototipo a «piena» e a 760 non ha le
/// misure dell'app a 1280 e a 700), e il binario si confronta solo a pari
/// zoom. Il riquadro resta aperto, come nel prototipo.
const zoomCento = async (page, r) => {
  await zoom(page, r);
  await colpo(page, '.pdv-zp [data-zto="100"]');
  await page.waitForFunction((s) => /^100\s?%$/.test(document.querySelector(`${s} .pdv-zoom`)?.textContent?.trim() ?? ""), r);
};

const cartaNotte = async (page, r) => {
  await zoom(page, r);
  await colpo(page, ".pdv-zp [data-zsys]");
  await page.waitForSelector('.pdv-zp [data-zpaper="scura"]');
  await colpo(page, '.pdv-zp [data-zpaper="scura"]');
  await page.waitForSelector(`${r} .pdv[data-paper="notte"]`);
  await page.keyboard.press("Escape");
  await page.waitForSelector(".pdv-zp", { state: "detached" });
};

const miniature = async (page, r) => {
  await clic(page, `${r} [data-pdv="thumbs"]`);
  await page.waitForSelector(`${r} .pdv-th canvas`);
};

const ricerca = async (page, r) => {
  await page.click(`${r} .pdv-find input`);
  await page.keyboard.type("pagina");
  await page.waitForSelector(`${r} .pdv-marks i.on`);
  await page.mouse.move(0, 0);
};

/// Una scelta nel testo della prima pagina: dal primo al terzo pezzo di
/// testo, data dal DOM come la scelta del puntatore (lo stesso `Range`).
const testo = async (page, r) => {
  await page.waitForSelector(`${r} .pdv-page[data-n="1"] .pdv-text span`);
  await page.evaluate((r) => {
    const spans = document.querySelectorAll(`${r} .pdv-page[data-n="1"] .pdv-text span`);
    const range = document.createRange();
    range.setStart(spans[0].firstChild ?? spans[0], 0);
    const ultimo = spans[Math.min(2, spans.length - 1)];
    range.setEnd(ultimo.firstChild ?? ultimo, (ultimo.firstChild ?? ultimo).textContent.length);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }, r);
  await page.waitForSelector(`${r} .pdv-text[data-sel]`);
};

const penna = async (page, r) => {
  await modifica(page, r);
  await clic(page, `${r} .pdk [data-pdk="pen"]`);
  await page.waitForSelector(`${r} .pdk [data-pdk="pen"][aria-pressed="true"]`);
  await clic(page, `${r} .pdk [data-pdk="pen"]`);
  await page.waitForSelector(".pdk-pop");
};

/// Due tratti di penna in alto sulla pagina, poi il lazo che li prende: la
/// barretta del lazo sopra il riquadro preso (`pdflazo`).
const lazo = async (page, r) => {
  await modifica(page, r);
  await clic(page, `${r} .pdk [data-pdk="pen"]`);
  const p = await pagina(page, r);
  const w = p.width;
  const x = p.x + w * 0.12;
  const y = p.y + 150;
  await tratto(page, [[x, y], [x + w * 0.3, y], [x + w * 0.3, y + 90], [x, y + 90], [x, y + 2]], 12);
  await tratto(page, Array.from({ length: 20 }, (_, i) => [x + w * (0.42 + (i * 0.3) / 19), y + 40 + Math.sin(i / 1.4) * 24]), 2);
  await clic(page, `${r} .pdk [data-pdk="lasso"]`);
  await area(page, r);
  const sx = x - w * 0.06;
  const dx = x + w * 0.8;
  await tratto(page, [[sx, y - 30], [dx, y - 30], [dx, y + 130], [sx, y + 130], [sx, y - 28]], 8);
  await page.waitForSelector(`${r} .ink-sel:not([hidden])`);
  await page.mouse.move(0, 0);
};

/// Un foglietto posato e aperto, con una riga scritta (`pdfnota`).
const foglietto = async (page, r) => {
  await modifica(page, r);
  // Il bottone e non il tasto N: l'astuccio dell'app non ha ancora i tasti
  // degli strumenti (T19), e lo stato a cui si arriva è lo stesso.
  await clic(page, `${r} .pdk [data-pdk="note"]`);
  const p = await pagina(page, r);
  await page.mouse.click(p.x + p.width * 0.7, p.y + 220);
  await page.waitForSelector(".pdk-note textarea");
  await page.keyboard.type("Da rivedere con Marta");
};

const vista = (gesti, stati = TUTTI) => ({
  stati,
  prototipo: { prepara: async (page) => { await apri(page); if (gesti) await gesti(page, P); } },
  app: { scena: SCENA, ...(gesti ? { prepara: (page) => gesti(page, A) } : {}) },
});

export const VISTE = {
  "pdf-lettura": vista(null),
  "pdf-zoom": vista(zoomCento),
  "pdf-carta-notte": vista(cartaNotte, CHIARI),
  // Sotto i 470 px di vista la colonna delle miniature se ne va: a 700 non c'è.
  "pdf-miniature": vista(miniature, LARGHI),
  "pdf-ricerca": vista(ricerca),
  "pdf-testo": vista(testo),
  "pdf-modifica": vista(modifica),
  "pdf-astuccio-pop": vista(penna),
  "pdf-lazo": vista(lazo),
  "pdf-foglietto": vista(foglietto),
};
