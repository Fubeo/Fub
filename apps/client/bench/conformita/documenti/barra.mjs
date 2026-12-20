// La mappa dei documenti, area «barra» (T27): ciò che i comandi del vassoio
// lasciano sulla pagina. I risultati della ricerca (`.dx-hits`) e il
// riquadro del link. Il vassoio stesso è dell'area «ufficio» (T9). Un pezzo
// di `mappa-documenti.mjs`; scene dell'app `documenti-trova` e
// `documenti-link` (nascono con T27).
//
// La barretta sopra la scelta (`.of-mini`) nasce solo da un trascinamento col
// mouse sul palco (una scelta data da `dxSetSel` non la apre, e il
// trascinamento simulato del 2026-12-14 nemmeno), e la cornice di
// intestazione e piè (`.dx-hf`) da un doppio clic sul margine (`dxHFOn` non è
// in `__fub.dxApi`): la scena di T27 li apre col gesto vero e li aggiunge qui.
import { A, ADATTATA, P, LARGHI, apri, attende, clic, scegli, sezione } from "./comuni.mjs";

export const VISTE = {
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
};

export const PEZZI = [
  { id: "barra.risultato", vista: "barra-trova", contesto: "documento", prototipo: `${P} .dx-hits > .dx-r:not([data-cur])`, app: `${A} .dx-hits > .dx-r:not([data-cur])`, proprieta: ["border-radius", "background", "mix-blend-mode"] },
  { id: "barra.risultato-corrente", vista: "barra-trova", contesto: "documento", prototipo: `${P} .dx-hits > .dx-r[data-cur]`, app: `${A} .dx-hits > .dx-r[data-cur]`, proprieta: ["background", "box-shadow"] },
  ...attende("T27", [
    { id: "barra.link", vista: "barra-link", prototipo: ".of-pop.of-form", app: ".of-pop.of-form", proprieta: ["width", "padding", "gap", "border-radius", "background", "box-shadow", "font", "color"] },
    { id: "barra.link-campo", vista: "barra-link", prototipo: ".of-pop.of-form .of-in", app: ".of-pop.of-form .of-in", proprieta: ["height", "padding", "border-radius", "background", "box-shadow", "font", "color"] },
  ]),
];

/// La barretta sopra la scelta compare senza moto (`dxMini` la aggiunge e la
/// toglie, nessuna transizione in `office.css`): nessuna voce.
export const ANIMAZIONI = [];
