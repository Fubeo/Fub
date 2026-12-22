// La mappa dei documenti, area «moduli» (T11, T27): il modulo di uno stile
// (`dxStyleForm`), l'elenco degli stili (`.dx-stl`) e quello della formula
// (`dxEqEdit`). Un pezzo di `mappa-documenti.mjs`. Nell'app stanno sulla
// pagina del kit (`kit-documenti`), ognuno nel suo `[data-kit-of=…]`.
import { P, LARGHI, ALLINEAMENTO, apri, clic, kit, oggetto, scegli } from "./comuni.mjs";

const SCENA = "kit-documenti";

async function elencoStili(page) {
  await apri(page);
  await scegli(page, "olio su tela");
  await clic(page, `${P} .of-f[data-c="style"]`);
  await page.waitForSelector(".of-pop.dx-stl");
}

/// Sulla pagina del kit il riquadro si apre col clic vero sul suo pulsante.
async function apreDalKit(page, stato, riquadro) {
  await page.click(`${kit(stato)} [data-kit-apre]`);
  await page.waitForSelector(`${kit(stato)} ${riquadro}`);
}

export const VISTE = {
  /// L'elenco degli stili: ogni stile nel suo carattere, e le due voci in fondo.
  "moduli-stili": {
    stati: LARGHI,
    prototipo: { prepara: elencoStili },
    app: { scena: SCENA, prepara: (page) => apreDalKit(page, "stili", ".of-pop.dx-stl") },
  },
  /// «Modifica stile»: il modulo aperto dall'elenco (`dx31stile`).
  "moduli-stile": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await elencoStili(page);
        await clic(page, ".dx-stl-x");
        await page.waitForSelector(".of-pop.dx-stf");
      },
    },
    // Il modulo, aperto, dà il fuoco al nome come nel simulatore.
    app: { scena: SCENA, prepara: (page) => apreDalKit(page, "stile", ".of-pop.dx-stf") },
  },
  /// La formula: l'equazione presa e Invio (`dx31eq`).
  "moduli-equazione": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await oggetto(page, { id: "eq1" });
        await page.keyboard.press("Enter");
        await page.waitForSelector(".of-pop.dx-eqf");
      },
    },
    // Come per lo stile: il campo della formula ha il fuoco all'apertura.
    app: { scena: SCENA, prepara: (page) => apreDalKit(page, "equazione", ".of-pop.dx-eqf") },
  },
};

// I selettori `app` sono quelli del prototipo (`.dx-stf`, `.dx-eqf`, `data-v`,
// `data-x`): i moduli dell'app (`editors/documenti/bar/style-form.ts` e
// `insert.ts`) portano il DOM del simulatore, salvo il pulsante che conferma,
// `.go` nel simulatore, che nell'app si chiama `.of-btn-pri` in tutto il vassoio.
export const PEZZI = [
  { id: "moduli.stili-voce", vista: "moduli-stili", prototipo: ".dx-stl .of-opt:not(.dx-stl-x)", app: `${kit("stili")} .dx-stl .of-opt:not(.dx-stl-x)`, proprieta: ["min-height", "padding", "border-radius"] },
  { id: "moduli.stili-altro", vista: "moduli-stili", prototipo: ".dx-stl .dx-stl-x .of-ot", app: `${kit("stili")} .dx-stl .dx-stl-x .of-ot`, proprieta: ["font", "color"] },
  { id: "moduli.stile", vista: "moduli-stile", prototipo: ".of-pop.dx-stf", app: `${kit("stile")} .of-pop.dx-stf`, proprieta: ["width", "padding", "gap", "border-radius", "background", "box-shadow", "font", "color"] },
  { id: "moduli.stile-anteprima", vista: "moduli-stile", prototipo: ".dx-stf .dx-stf-pv", app: `${kit("stile")} .dx-stf .dx-stf-pv`, proprieta: ["height", "padding", "border-radius", "background", "box-shadow", "color"] },
  { id: "moduli.stile-etichetta", vista: "moduli-stile", prototipo: ".dx-stf > label", app: `${kit("stile")} .dx-stf > label`, proprieta: ["gap", "font", "color"] },
  { id: "moduli.stile-campo", vista: "moduli-stile", prototipo: '.dx-stf .of-in[data-v="name"]', app: `${kit("stile")} .dx-stf .of-in[data-v="name"]`, proprieta: ["height", "padding", "border-radius", "background", "box-shadow", "font", "color"] },
  { id: "moduli.stile-scelta", vista: "moduli-stile", prototipo: '.dx-stf .dx-sel[data-v="f"]', app: `${kit("stile")} .dx-stf .dx-sel[data-v="f"]`, proprieta: ["height", "padding", "border-radius", "background-color", "font", "color"] },
  { id: "moduli.stile-riga", vista: "moduli-stile", prototipo: ".dx-stf .dx-stf-row", app: `${kit("stile")} .dx-stf .dx-stf-row`, proprieta: ["gap", ...ALLINEAMENTO] },
  { id: "moduli.stile-numero", vista: "moduli-stile", prototipo: ".dx-stf .dx-stf-n", app: `${kit("stile")} .dx-stf .dx-stf-n`, proprieta: ["width"] },
  { id: "moduli.stile-segmenti", vista: "moduli-stile", prototipo: ".dx-stf .dx-seg", app: `${kit("stile")} .dx-stf .dx-seg`, proprieta: ["gap", "padding", "border-radius", "background", "box-shadow"] },
  { id: "moduli.stile-segmento", vista: "moduli-stile", prototipo: '.dx-stf .dx-segb[data-t="i"]', app: `${kit("stile")} .dx-stf .dx-segb[data-t="i"]`, proprieta: ["width", "height", "border-radius", "font", "color", "background"] },
  { id: "moduli.stile-colori", vista: "moduli-stile", prototipo: ".dx-stf .dx-stf-c", app: `${kit("stile")} .dx-stf .dx-stf-c`, proprieta: ["gap"] },
  { id: "moduli.stile-conferma", vista: "moduli-stile", prototipo: '.dx-stf .of-btn.go[data-x="ok"]', app: `${kit("stile")} .dx-stf .of-btn.of-btn-pri[data-x="ok"]`, proprieta: ["height", "padding", "border-radius", "font", "color", "background"] },
  { id: "moduli.stile-annulla", vista: "moduli-stile", prototipo: '.dx-stf .of-btn[data-x="no"]', app: `${kit("stile")} .dx-stf .of-btn[data-x="no"]`, proprieta: ["height", "padding", "border-radius", "font", "color", "background"] },
  { id: "moduli.formula", vista: "moduli-equazione", prototipo: ".of-pop.dx-eqf", app: `${kit("equazione")} .of-pop.dx-eqf`, proprieta: ["width", "padding", "gap", "border-radius", "background", "box-shadow"] },
  { id: "moduli.formula-campo", vista: "moduli-equazione", prototipo: ".dx-eqf .dx-eqi", app: `${kit("equazione")} .dx-eqf .dx-eqi`, proprieta: ["min-height", "padding", "border-radius", "background", "box-shadow", "font", "color"] },
  { id: "moduli.formula-tasti", vista: "moduli-equazione", prototipo: ".dx-eqf .dx-eqk", app: `${kit("equazione")} .dx-eqf .dx-eqk`, proprieta: ["gap", "grid-template-columns"] },
  { id: "moduli.formula-tasto", vista: "moduli-equazione", prototipo: '.dx-eqf .dx-eqb:nth-child(2)', app: `${kit("equazione")} .dx-eqf .dx-eqb:nth-child(2)`, proprieta: ["height", "border-radius", "background", "box-shadow", "font", "color"] },
  { id: "moduli.formula-nota", vista: "moduli-equazione", prototipo: ".dx-eqf .of-note", app: `${kit("equazione")} .dx-eqf .of-note`, proprieta: ["padding", "font", "color"] },
  { id: "moduli.formula-codice", vista: "moduli-equazione", prototipo: ".dx-eqf .of-note code", app: `${kit("equazione")} .dx-eqf .of-note code`, proprieta: ["padding", "border-radius", "background", "font"] },
];

/// I moduli non hanno moti loro: nascono come ogni riquadro del vassoio
/// (`ufficio.riquadro-apre`).
export const ANIMAZIONI = [];
