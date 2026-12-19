// Parti comuni della mappa dei documenti (`mappa-documenti.mjs`) e, dopo, di
// quella del foglio (T34 del piano `piano/cornice-office`, che importa `STATI`
// e i comandi da qui): il simulatore, gli stati, la traduzione dei token e i
// gesti che portano il simulatore in uno stato.
//
// Il simulatore è quello della cornice nuova (`PLAN-ui/fub-simulatore.html`
// del ramo del piano): i controlli di luce e di larghezza sono `#luce` e
// `#finestra`, come per le mappe della cornice, e i comandi sono i loro
// (`cornice/comuni.mjs`). I pulsanti `[data-set=…]` che il piano nomina sono
// quelli del piano dell'editor incorporato, nascosti: non pilotano la cornice.
// Il documento si apre e si pilota da `window.__fub` (`show`, `DX`, `dxApi`,
// `setMode`), come fanno le scene del piano (`PLAN-ui/scene/scena-*.mjs`).
import { PROTOTIPO as CORNICE, TRADUZIONE as TRADUZIONE_CORNICE } from "../cornice/comuni.mjs";
import { LETTERA as SCENA_LETTERA } from "../../scene/documenti/lettera.mjs";

/// Il simulatore del piano dei documenti: i selettori stanno dentro `#app`,
/// dove nascono anche i riquadri del vassoio (`ofPop` li aggiunge ad `app`).
export const PROTOTIPO = {
  nome: "documenti",
  ramo: "piano/cornice-office",
  file: "PLAN-ui/fub-simulatore.html",
  radice: "#app",
  comandi: CORNICE.comandi,
};

/// Gli stati: chiaro e scuro, largo e stretto. Il largo è la finestra piena
/// del simulatore (l'app a 1280×800); lo stretto è la finestra «Stretta» del
/// simulatore, 760 px, la più stretta che ha (la cornice non scende sotto i
/// 720 px), contro l'app a 700×800 come in `editor/comuni.mjs`. Il telefono
/// manca: il simulatore non ha una finestra da telefono, e la scena del
/// documento sul telefono (T23) si guarda a occhio finché non ce l'ha.
export const STATI = {
  "chiaro-1280": { luce: "light", prototipo: { luce: "light", larghezza: "piena" }, finestra: { width: 1280, height: 800 } },
  "scuro-1280": { luce: "dark", prototipo: { luce: "dark", larghezza: "piena" }, finestra: { width: 1280, height: 800 } },
  "chiaro-700": { luce: "light", prototipo: { luce: "light", larghezza: "760" }, finestra: { width: 700, height: 800 } },
  "scuro-700": { luce: "dark", prototipo: { luce: "dark", larghezza: "760" }, finestra: { width: 700, height: 800 } },
};
export const TUTTI = Object.keys(STATI);
/// Le due luci a finestra larga: i riquadri e i moduli, che non cambiano con
/// la larghezza.
export const LARGHI = ["chiaro-1280", "scuro-1280"];
/// Le due luci a finestra stretta: il vassoio stretto.
export const STRETTI = ["chiaro-700", "scuro-700"];

/// La traduzione dei token: quella della cornice (il simulatore usa già i nomi
/// dei token di Fub), importata e non copiata. Il documento non ne usa altri.
export const TRADUZIONE = TRADUZIONE_CORNICE;
export const TRADUZIONI = {
  interfaccia: TRADUZIONE,
  documento: TRADUZIONE,
};

export const DIMENSIONI = ["width", "height"];
export const ALLINEAMENTO = ["display", "align-items", "justify-content"];

/// Il riquadro col fuoco, dai due lati: nel simulatore `.pane[data-focus]`,
/// nell'app `.pane.focus`.
export const P = ".pane[data-focus]";
export const A = ".pane.focus";

/// Il documento d'esempio del simulatore: la lettera con revisioni, commenti,
/// un'immagine, una tabella e un'equazione.
export const LETTERA = "docx-lettera";

const dueFotogrammi = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/// Apre un documento nel riquadro col fuoco e aspetta la sua pagina.
export async function apri(page, id = LETTERA) {
  await page.evaluate((id) => window.__fub.show(id), id);
  await page.waitForSelector(`${P} .dx-stage`);
  await dueFotogrammi(page);
}

/// Un clic dato dal DOM: i comandi del vassoio non hanno bisogno del
/// puntatore, e un clic di Playwright aspetterebbe che niente li copra.
export async function clic(page, selettore) {
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) throw new Error(`nel simulatore manca ${s}`);
    el.click();
  }, selettore);
  await dueFotogrammi(page);
}

/// Sceglie una sezione del vassoio (`home`, `insert`, `draw`, `layout`,
/// `review`, i contestuali `table` e `obj`).
export async function sezione(page, id) {
  await clic(page, `${P} .of-tab[data-sec="${id}"]`);
  await page.waitForSelector(`${P} .of-bar[data-sec="${id}"]`);
}

/// Sceglie un passo del testo (o mette il cursore al suo inizio, `at`) e dà il
/// fuoco al documento, come `pick` di `scena-ufficio.mjs`.
export async function scegli(page, testo, at = false) {
  const ok = await page.evaluate(
    ([testo, at, id]) => {
      const d = window.__fub.DX[id];
      const api = window.__fub.dxApi;
      for (let i = 0; i < d.S.body.length; i++) {
        const par = d.S.body[i];
        if (par.k !== "p") continue;
        const o = api.dxPText(par).indexOf(testo);
        if (o >= 0) {
          api.dxSetSel(d, { s: "body", p: i, o }, { s: "body", p: i, o: at ? o : o + testo.length });
          api.dxFocus(d);
          return true;
        }
      }
      return false;
    },
    [testo, at, LETTERA],
  );
  if (!ok) throw new Error(`nel documento del simulatore manca «${testo}»`);
  await dueFotogrammi(page);
}

/// Prende un oggetto del documento: per tipo (`img`, `eq`, `shape`…) il primo,
/// oppure per id.
export async function oggetto(page, { tipo, id } = {}) {
  await page.evaluate(
    ([tipo, id, doc]) => {
      const d = window.__fub.DX[doc];
      const scelto = id ?? Object.keys(d.objs).find((k) => d.objs[k].k === tipo);
      if (!scelto) throw new Error(`nel documento del simulatore nessun oggetto ${tipo ?? id}`);
      window.__fub.dxApi.dxObjPick(d, scelto);
      window.__fub.dxApi.dxFocus(d);
    },
    [tipo ?? null, id ?? null, LETTERA],
  );
  await page.waitForSelector(`${P} .dx-frame`);
  await dueFotogrammi(page);
}

/// La lettera con la carta adattata scelta nelle Preferenze: il simulatore la
/// ha accesa all'apertura (`adapt: true`), l'app apre la pagina del file. Le
/// viste che confrontano colori della carta aprono la loro scena così (`query`).
export const ADATTATA = `${SCENA_LETTERA}&carta=adattata`;

/// Il modo del documento: `pagina`, `scrittura`, `lettura`.
export async function modo(page, m) {
  await page.evaluate((m) => window.__fub.setMode(window.__fub.focus(), m), m);
  await page.waitForSelector(`${P} .dx[data-mode="${m}"]`);
  await dueFotogrammi(page);
}

/// Mette `attende` su ogni pezzo o voce di un elenco che non lo dice già: il
/// task che porta l'area lo toglie da qui (lo zoom e la striscia dell'astuccio
/// dicono il loro, `piano/cornice-pdf`).
export function attende(lavoro, voci) {
  return voci.map((v) => ({ attende: lavoro, ...v }));
}

/// Il riquadro di uno stato del vassoio sulla pagina del kit (T9 e T11): ogni
/// stato mostrato sta in un contenitore `[data-kit-of="<stato>"]`, così il
/// selettore dell'app trova lo stato giusto fra quelli della pagina.
export const kit = (stato) => `[data-kit-of="${stato}"]`;
