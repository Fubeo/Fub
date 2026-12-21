// La mappa dei documenti, area «barra» (T27): ciò che i comandi del vassoio
// lasciano sulla pagina. I risultati della ricerca (`.dx-hits`), il
// riquadro del link e il modulo dell'intestazione. Il vassoio stesso è dell'area «ufficio» (T9). Un pezzo
// di `mappa-documenti.mjs`; scene dell'app `documenti-trova` e
// `documenti-link` (nascono con T27).
//
// La barretta sopra la scelta (`.of-mini`) nasce solo da un trascinamento col
// mouse sul palco (una scelta data da `dxSetSel` non la apre): i due lati si
// aprono col gesto vero. La cornice di intestazione e piè (`.dx-hf`) nasce da
// un doppio clic sul margine (`dxHFOn` non è in `__fub.dxApi`).
import { A, ADATTATA, P, LARGHI, apri, attende, clic, oggetto, scegli, sezione } from "./comuni.mjs";

/// Trascina il mouse sulla parola scelta, da un capo all'altro.
async function trascina(page) {
  await scegli(page, "Gentile");
  const r = await page.locator(`${P} .dx-sels > .dx-r`).first().boundingBox();
  if (!r) throw new Error("nel simulatore la scelta non si vede");
  const y = r.y + r.height / 2;
  await page.mouse.move(r.x + 1, y);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width - 1, y, { steps: 6 });
  await page.waitForTimeout(80);
  await page.mouse.up();
}

export const VISTE = {
  "barra-mini": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await trascina(page);
        await page.waitForSelector(`${P} .of-mini`);
        await page.mouse.move(0, 0);
      },
    },
    app: { scena: "documenti-mini-barra" },
  },
  "barra-trova": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await scegli(page, "Gentile", true);
        await page.keyboard.press("Control+f");
        await page.keyboard.type("marzo");
        await page.waitForSelector(`${P} .dx-hits > .dx-r`);
      },
    },
    app: { scena: "documenti-trova", query: ADATTATA },
  },
  "barra-link": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await scegli(page, "olio su tela");
        await sezione(page, "insert");
        await clic(page, `${P} [data-c="link"]`);
        await page.waitForSelector(".of-pop.of-form");
      },
    },
    app: { scena: "documenti-link" },
  },
  /// L'immagine «Le barche» presa, con la sua sezione Oggetto aperta.
  "barra-oggetto": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await oggetto(page, { tipo: "img" }); await sezione(page, "obj"); } },
    app: { scena: "documenti-vassoio-oggetto" },
  },
  "barra-intestazione": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await sezione(page, "layout");
        await clic(page, `${P} [data-c="head"]`);
        await page.waitForSelector(".of-pop.of-form .tog");
      },
    },
    app: { scena: "documenti-intestazione" },
  },
};

const BARRETTA = [
  { id: "barra.mini", vista: "barra-mini", prototipo: `${P} .of-mini`, app: `${A} .of-mini`, proprieta: ["height", "padding", "gap", "border-radius", "background", "box-shadow", "color", "display", "align-items"] },
  { id: "barra.mini-pulsante", vista: "barra-mini", prototipo: `${P} .of-mini [data-m="b"]`, app: `${A} .of-mini [data-m="b"]`, proprieta: ["width", "height", "border-radius", "background", "box-shadow", "font", "color"] },
  { id: "barra.mini-figura", vista: "barra-mini", prototipo: `${P} .of-mini [data-m="ink"] svg`, app: `${A} .of-mini [data-m="ink"] svg`, proprieta: ["width", "height", "color"] },
  { id: "barra.mini-filo", vista: "barra-mini", prototipo: `${P} .of-mini .gsep`, app: `${A} .of-mini .gsep`, proprieta: ["width", "height", "margin", "background"] },
];

export const PEZZI = [
  ...BARRETTA,
  { id: "barra.risultato", vista: "barra-trova", contesto: "documento", prototipo: `${P} .dx-hits > .dx-r:not([data-cur])`, app: `${A} .dx-hits > .dx-r:not([data-cur])`, proprieta: ["border-radius", "background", "mix-blend-mode"] },
  { id: "barra.risultato-corrente", vista: "barra-trova", contesto: "documento", prototipo: `${P} .dx-hits > .dx-r[data-cur]`, app: `${A} .dx-hits > .dx-r[data-cur]`, proprieta: ["background", "box-shadow"] },
  { id: "barra.oggetto-testo-intorno", vista: "barra-oggetto", prototipo: `${P} .of-bar[data-sec="obj"] .of-b.of-t[data-c="ow-square"]`, app: `${A} .of-bar[data-sec="obj"] .of-b.of-t[data-c="ow-square"]`, proprieta: ["height", "padding", "gap", "border-radius", "background", "box-shadow", "font", "color"] },
  { id: "barra.oggetto-filo", vista: "barra-oggetto", prototipo: `${P} .of-bar[data-sec="obj"] .gsep`, app: `${A} .of-bar[data-sec="obj"] .gsep`, proprieta: ["width", "height", "margin", "background"] },
  { id: "barra.oggetto-togli", vista: "barra-oggetto", prototipo: `${P} .of-bar[data-sec="obj"] [data-c="o-x"]`, app: `${A} .of-bar[data-sec="obj"] [data-c="o-x"]`, proprieta: ["width", "height", "border-radius", "background", "color"] },
  // Il modulo di «Intestazione» (`dxRunning`): il campo c'è solo col testo
  // semplice, e la lettera dei due lati non ha la stessa intestazione.
  { id: "barra.intestazione", vista: "barra-intestazione", prototipo: ".of-pop.of-form", app: ".of-pop.of-form", proprieta: ["width", "padding", "gap", "border-radius", "background", "box-shadow", "font", "color"] },
  { id: "barra.intestazione-interruttore", vista: "barra-intestazione", prototipo: ".of-pop.of-form > .tog", app: ".of-pop.of-form > .tog", proprieta: ["min-height", "padding", "gap", "border-radius", "font", "color", "display", "align-items", "justify-content"] },
  { id: "barra.intestazione-levetta", vista: "barra-intestazione", prototipo: ".of-pop.of-form > .tog i", app: ".of-pop.of-form > .tog i", proprieta: ["width", "height", "border-radius", "background"] },
  { id: "barra.intestazione-nota", vista: "barra-intestazione", prototipo: ".of-pop.of-form .of-note", app: ".of-pop.of-form .of-note", proprieta: ["margin", "padding", "font", "color"] },
  { id: "barra.intestazione-pulsante", vista: "barra-intestazione", prototipo: '.of-pop.of-form .of-btn[data-x="page"]', app: '.of-pop.of-form .of-btn[data-x="page"]', proprieta: ["height", "padding", "border-radius", "font", "color", "background"] },
  ...attende("T27", [
    { id: "barra.link", vista: "barra-link", prototipo: ".of-pop.of-form", app: ".of-pop.of-form", proprieta: ["width", "padding", "gap", "border-radius", "background", "box-shadow", "font", "color"] },
    { id: "barra.link-campo", vista: "barra-link", prototipo: ".of-pop.of-form .of-in", app: ".of-pop.of-form .of-in", proprieta: ["height", "padding", "border-radius", "background", "box-shadow", "font", "color"] },
  ]),
];

/// La barretta entra con la molla `snap` (`dxMini`), la stessa dei riquadri del
/// vassoio, che la mappa misura già (`ufficio.riquadro-apre`): qui il gesto è un
/// trascinamento, che a tempo fermo non arriva in fondo. Nessuna voce.
export const ANIMAZIONI = [];
