// Le viste della mappa del foglio: ogni stato del simulatore che un pezzo
// guarda, col `prepara` preso dalla scena del piano che lo mostra
// (`PLAN-ui/scene/scena-foglio.mjs`: `xl`, `xlsez`, `xlscrivi`, `xlformato`,
// `xldati`, `xltabella`, `xlcommenti`, `xltrova`, `xlfogli`, `xlvarie`,
// `xlvista`) e la scena dell'app che gli corrisponde (`scene/foglio/*.mjs`).
// Le scene dell'app che il T34 non crea nascono col lavoro che porta i loro
// pezzi, detto accanto.
import { LARGHI, STRETTI, X, apri, cella, clicCella, comando, modo, sezione, sezioneApp } from "./comuni.mjs";

const aspetta = (sel) => (page) => page.waitForSelector(sel);

/// Scrive in una cella: clic, poi i tasti, come `xlscrivi`.
async function scrivi(page, a1, testo) {
  await apri(page);
  await clicCella(page, a1);
  await page.keyboard.type(testo);
}

export const VISTE = {
  /// Il foglio aperto, a riposo: il vassoio sulla Home, la barra della
  /// formula, la griglia e il piede (`xl`).
  "xl-aperto": { stati: LARGHI, prototipo: { prepara: (page) => apri(page) }, app: { scena: "foglio-vassoio" } },
  /// Il piede, sulla stessa apertura (`xl`, `xlfogli`).
  "xl-piede": { stati: LARGHI, prototipo: { prepara: (page) => apri(page) }, app: { scena: "foglio-piede" } },
  /// La sezione contestuale Tabella, con la cella nella tabella (`xltabella`).
  "xl-tabella": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await clicCella(page, "C8"); await sezione(page, "table"); } },
    app: { scena: "foglio-vassoio-tabella", prepara: (page) => sezioneApp(page, "table") },
  },
  /// La galleria degli stili di tabella, dalla Home (`xltabella`, `t-style`).
  "xl-galleria": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await clicCella(page, "C8"); await comando(page, "tstyle"); await aspetta(".xl-gal")(page); } },
    app: { scena: "foglio-galleria" },
  },
  /// I simboli (Inserisci → Simbolo). Scena dell'app: nasce con T37.
  "xl-simboli": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await sezione(page, "insert"); await comando(page, "i-sym"); await aspetta(".xl-sym")(page); } },
    app: { scena: "foglio-simboli" },
  },
  /// L'elenco delle funzioni (Inserisci → Funzione). Scena: nasce con T37.
  "xl-funzioni": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await sezione(page, "insert"); await comando(page, "i-fn"); await aspetta(".xl-fnl")(page); } },
    app: { scena: "foglio-funzioni" },
  },
  /// La riga Trova con una ricerca che trova (`xltrova`).
  "xl-trova": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await clicCella(page, "A1");
        await page.keyboard.press("Control+f");
        await page.keyboard.type("graf");
        await aspetta(`${X} .of-find`)(page);
      },
    },
    app: { scena: "foglio-trova" },
  },
  /// Il riquadro dello zoom (`xlvista`).
  "xl-zoom": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await page.locator(`${X} [data-c="zoom"]`).evaluate((e) => e.click()); await aspetta(".xl-zx")(page); } },
    app: { scena: "foglio-zoom" },
  },
  /// Il pennello acceso su una cella (`paint`, Home). Scena dell'app: nasce
  /// con T47.
  "xl-pennello": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await clicCella(page, "C5"); await comando(page, "paint"); await aspetta(`${X}[data-paint]`)(page); } },
    app: { scena: "foglio-pennello" },
  },
  /// Il filtro della colonna B, dal suo pulsante nell'intestazione (`xldati`).
  "xl-filtro": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        const q = await cella(page, "B4");
        await page.mouse.click(q.x + 40, q.y);
        await aspetta(".xl-filter")(page);
      },
    },
    app: { scena: "foglio-filtro" },
  },
  /// Il menu del tasto destro su una cella (`xlvarie`).
  "xl-menu": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await clicCella(page, "A8", { button: "right" }); await aspetta(".context-menu")(page); } },
    app: { scena: "foglio-menu" },
  },
  /// Una formula a metà con un intervallo: la cella in scrittura, la firma
  /// della funzione e i riferimenti a colori (`xlscrivi`).
  "xl-formula": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await scrivi(page, "B16", "=SOMMA(E5:E9"); await aspetta(`${X} .xl-sig`)(page); } },
    app: { scena: "foglio-formula" },
  },
  /// Il completamento dei nomi delle funzioni (`xlscrivi`, «=SOM»). Scena
  /// dell'app: nasce con T39.
  "xl-completa": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await scrivi(page, "B16", "=SOM"); await aspetta(`${X} .xl-ac`)(page); } },
    app: { scena: "foglio-formula-completa" },
  },
  /// Una formula rotta confermata: l'errore sotto la cella (`xlscrivi`).
  "xl-errore": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await scrivi(page, "B18", "=SOMMA(1;"); await page.keyboard.press("Enter"); await aspetta(`${X} .xl-err`)(page); } },
    app: { scena: "foglio-formula-errore" },
  },
  /// Un intervallo scelto con la tastiera (`xlscrivi`).
  "xl-griglia": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await clicCella(page, "E8");
        for (const k of ["ArrowDown", "Shift+ArrowDown", "Shift+ArrowRight"]) await page.keyboard.press(k);
      },
    },
    app: { scena: "foglio-griglia" },
  },
  /// Il cartellino di un commento al passaggio (`xlcommenti`). Scena
  /// dell'app: nasce con T41.
  "xl-nota": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        const q = await cella(page, "D11");
        await page.mouse.move(q.x, q.y);
        await aspetta(`${X} .xl-note`)(page);
      },
    },
    app: { scena: "foglio-nota" },
  },
  /// La Visualizzazione: il vassoio a riposo con la sua riga, la formula
  /// smorzata (`xlvista`).
  "xl-visualizzazione": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await modo(page, "visualizzazione"); } },
    app: { scena: "foglio-visualizzazione" },
  },
  /// Il foglio nella finestra stretta: il vassoio stretto e il piede.
  "xl-stretto": { stati: STRETTI, prototipo: { prepara: (page) => apri(page) }, app: { scena: "foglio-stretto" } },
  /// La miniatura nel commutatore, dopo un altro file (`xlsw`). Scena
  /// dell'app: nasce con T45.
  "xl-commutatore": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await page.evaluate(() => window.__fub.show("docx-lettera"));
        await page.evaluate(() => window.__fub.openSwitcher());
        await aspetta(".xl-th")(page);
      },
    },
    app: { scena: "foglio-commutatore" },
  },
  /// I riquadri «Foglio» della barra destra, con una cella che ha una
  /// formula (`xlsx-side.js`). Scena dell'app: nasce con T46.
  "xl-riquadri": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await clicCella(page, "E16"); await aspetta(".xl-sf")(page); } },
    app: { scena: "foglio-riquadri" },
  },
};
