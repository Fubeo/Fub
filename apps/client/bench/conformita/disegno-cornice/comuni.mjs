// Parti comuni delle mappe del disegno nella cornice (`mappa-disegno-cornice-
// <parte>.mjs`, piano `piano/cornice-disegno`): il simulatore, gli stati, la
// traduzione dei token e i gesti che aprono il disegno nel simulatore.
//
// Il simulatore è quello del piano (`PLAN-ui/fub-simulatore.html` del ramo
// `piano/cornice-disegno`). Come per i documenti, luce e larghezza si scelgono
// coi controlli della cornice (`#luce`, `#finestra`): i pulsanti `[data-set=…]`
// che il piano nomina appartengono all'editor incorporato, nascosto, e non
// pilotano la cornice (scritto nel registro del piano). Il simulatore non ha
// una finestra da telefono: lo stato a 390 px resta fuori (`TELEFONO`).
import { PROTOTIPO as CORNICE, TRADUZIONE as TRADUZIONE_CORNICE } from "../cornice/comuni.mjs";

/// Il simulatore del piano per la parte `parte`: i selettori stanno sotto
/// `#app`, come nelle mappe della cornice.
export function prototipo(parte) {
  return {
    nome: `disegno-cornice-${parte}`,
    ramo: "piano/cornice-disegno",
    file: "PLAN-ui/fub-simulatore.html",
    radice: "#app",
    comandi: CORNICE.comandi,
  };
}

/// Chiaro e scuro, largo e stretto: la finestra piena del simulatore contro
/// l'app a 1280×800, la «Stretta» del simulatore (760 px, la più stretta che
/// ha) contro l'app a 700×800, come per i documenti.
export const STATI = {
  "chiaro-1280": { luce: "light", prototipo: { luce: "light", larghezza: "piena" }, finestra: { width: 1280, height: 800 } },
  "scuro-1280": { luce: "dark", prototipo: { luce: "dark", larghezza: "piena" }, finestra: { width: 1280, height: 800 } },
  "chiaro-700": { luce: "light", prototipo: { luce: "light", larghezza: "760" }, finestra: { width: 700, height: 800 } },
  "scuro-700": { luce: "dark", prototipo: { luce: "dark", larghezza: "760" }, finestra: { width: 700, height: 800 } },
};
export const TUTTI = Object.keys(STATI);

/// Lo stato a 390 px che il piano chiede: il simulatore della cornice non ha
/// una finestra da telefono, e il guscio del telefono è di
/// `piano/cornice-finestra`. Le mappe lo nominano finché manca.
export const TELEFONO = "telefono (390×800): il simulatore della cornice non ha una finestra da telefono; il guscio lo porta piano/cornice-finestra";

/// La traduzione dei token: quella della cornice, importata e non copiata; i
/// task che portano ruoli nuovi del disegno (T7) la estendono qui.
export const TRADUZIONE = TRADUZIONE_CORNICE;
export const TRADUZIONI = { interfaccia: TRADUZIONE, documento: TRADUZIONE };

/// Il riquadro col fuoco, dai due lati.
export const P = ".pane[data-focus]";
export const A = ".pane.focus";

/// Il disegno d'esempio del simulatore.
export const PIANTA = "svg-pianta";

const dueFotogrammi = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/// Aspetta che nel simulatore non giri nessuna animazione.
async function fermo(page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"), null, { timeout: 5000 }).catch(() => {});
  await dueFotogrammi(page);
}

/// Apre il disegno nel riquadro col fuoco, nello spazio `spazio` (`simple` o
/// `full`); con `modo: "modifica"` un clic sulla tavola e Ctrl E. Un simulatore
/// che non risponde a `__fub.show` dà un errore chiaro, non un'attesa infinita.
export async function apriNelPrototipo(page, { spazio = "simple", modo, file = PIANTA } = {}) {
  await page.evaluate(([id, spazio]) => {
    const fub = window.__fub;
    if (typeof fub?.show !== "function" || typeof fub?.setPut !== "function") {
      throw new Error("il simulatore non ha __fub.show o __fub.setPut: non è quello del piano del disegno");
    }
    fub.setPut("draw.workspace", spazio);
    fub.show(id);
  }, [file, spazio]);
  await page.waitForSelector(`${P} .svv-page`, { timeout: 10000 });
  if (modo === "modifica") {
    const tavola = await page.locator(`${P} .svv-board`).first().boundingBox();
    if (tavola) await page.mouse.click(tavola.x + 8, tavola.y + 8);
    // Il Completo apre il disegno già in modifica: Ctrl E lo riporterebbe
    // alla vista.
    const inModifica = () => page.evaluate((p) => document.querySelector(`${p} [data-mode]`)?.dataset.mode === "modifica", P);
    if (!(await inModifica())) await page.keyboard.press("Control+e");
    await page.waitForFunction((p) => document.querySelector(`${p} [data-mode]`)?.dataset.mode === "modifica", P, { timeout: 10000 });
  }
  await fermo(page);
}

/// Il moto ridotto del simulatore.
export async function motoRidotto(page) {
  await page.evaluate(() => {
    document.documentElement.classList.add("moto-ridotto");
    document.querySelectorAll(".win").forEach((el) => { el.dataset.motion = "ridotto"; });
  });
}

/// Mette `attende` su ogni pezzo che non lo dice già.
export function attende(lavoro, voci) {
  return voci.map((v) => ({ attende: lavoro, ...v }));
}
