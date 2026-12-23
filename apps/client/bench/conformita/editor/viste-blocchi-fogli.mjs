// Le viste della mappa dell'editor per i blocchi Live e i fogli stretti
// (controllo del 2026-11-28, parte 2). Un pezzo di `editor/viste.mjs`, che le
// monta in `VISTE`.
import { FOGLI, TUTTI, passo } from "./comuni.mjs";
import { fromTreeDrawer } from "../../scene/gesti-documenti.mjs";
import { chooseMode, openNote } from "../../scene/gesti-scrittura.mjs";

/// Il prototipo al passo «A riposo», con la nota della mostra: tutti i suoi
/// tipi di blocco stanno lì, gli stessi in ogni passo.
async function aRiposo(page) {
  await passo(page, "A riposo");
  await page.waitForSelector("#win .blk[data-t='callout'] .callout");
}

/// Il prototipo nel foglio stretto, a riposo, con la barra di formato.
async function nelFoglio(page) {
  await passo(page, "A riposo");
  await page.waitForSelector("#win #fbar .fb.ins");
}

export const VISTE_BLOCCHI_FOGLI = {
  /// I blocchi di testo della Live: paragrafo, titolo, compiti, richiamo e
  /// collegamento. Il prototipo a riposo; l'app dalla panoramica della Live,
  /// che ha gli stessi tipi in una nota sola.
  "blocchi-live": {
    stati: TUTTI,
    prototipo: { prepara: aRiposo },
    app: { scena: "live-01-panoramica" },
  },
  /// Il richiamo come lo scrive il renderer, dalla Lettura: in Scrittura uno di
  /// sole righe di testo è fatto di righe, senza una scheda da misurare.
  "blocchi-richiamo": {
    stati: TUTTI,
    prototipo: { prepara: aRiposo },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await fromTreeDrawer(page, () => openNote(page, "Guida/Sintassi di Fub.md"));
        await chooseMode(page, "reading");
        await page.waitForSelector(".pane.focus .markdown-rendered .callout");
      },
    },
  },
  /// Il ripiegabile chiuso: la riga del titolo e la sua freccia.
  "blocchi-ripiegabile": {
    stati: TUTTI,
    prototipo: { prepara: aRiposo },
    app: { scena: "live-24-ripiegabile" },
  },
  /// L'immagine con la didascalia. Il prototipo la ha a riposo, l'app solo
  /// scelta: si confrontano gli stili che la scelta non tocca (gli angoli
  /// dell'immagine, la didascalia).
  "blocchi-immagine": {
    stati: TUTTI,
    prototipo: { prepara: aRiposo },
    app: { scena: "live-22-immagine-selezionata" },
  },
  /// La trasclusione a riposo (non in scrittura), col puntatore sopra dai due
  /// lati: l'app ha la scena del passaggio, il prototipo il suo `.tx`.
  "blocchi-trasclusione": {
    stati: TUTTI,
    prototipo: { prepara: aRiposo },
    app: { scena: "trasclusione-viva-01-passaggio" },
  },
  /// Le maniglie col puntatore sopra il «+» e la presa: come la vista
  /// `maniglie`, ma a sé, perché ogni passaggio finisce col puntatore a
  /// riposo e spegne le maniglie che gli altri pezzi leggono.
  "maniglie-sopra": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Al passaggio");
        await page.waitForSelector("#win #gutter.on");
      },
    },
    app: { scena: "blocchi-01-passaggio" },
  },
  /// I pezzi della Live che le altre scene non hanno: la persona, la
  /// scadenza lontana, la casella del compito e la scheda di una nota. Il
  /// prototipo a riposo li ha nel compito «Mandare l'elenco» e in fondo alla
  /// nota (`B0`); l'app dalla scena che li mette in una nota sola.
  "live-pezzi": {
    stati: TUTTI,
    prototipo: { prepara: aRiposo },
    app: { scena: "live-31-pezzi" },
  },
  /// Il ripiegabile aperto: il prototipo lo tiene chiuso, e il clic sulla sua
  /// freccia (riga 4365) lo apre; poi il puntatore torna a riposo. L'app
  /// dalla stessa scena dei pezzi, col ripiegabile scritto aperto.
  "live-ripiegabile-aperto": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await aRiposo(page);
        await page.click("#win .blk[data-id='prev'] .tw");
        await page.waitForSelector("#win .blk.open[data-id='prev'] .toggle-b");
        await page.mouse.move(0, 0);
      },
    },
    app: { scena: "live-31-pezzi" },
  },
  /// L'editor dentro un foglio stretto della cornice (620, 540, 400 e 340
  /// px): il prototipo montato come nel simulatore della cornice, con le sue
  /// regole (`comuni.mjs`, `nelFoglio`); l'app con il foglio a fuoco largo
  /// quanto il foglio del prototipo, nella scena della barra di formato.
  foglio: {
    stati: FOGLI,
    prototipo: { prepara: nelFoglio },
    app: { scena: "barra-formato" },
  },
  /// La stessa vista con la testata della nota dal lato dell'app, che nella
  /// scena della barra di formato non ha la copertina.
  "foglio-testata": {
    stati: FOGLI,
    prototipo: { prepara: nelFoglio },
    app: { scena: "testata-01-scrittura" },
  },
  /// La sbirciata nel foglio stretto: il prototipo la apre da sé al passo «La
  /// sbirciata»; l'app dal lanciatore, con Alt Invio sulla nota scelta, nel
  /// riquadro già stretto. Gli stessi passi della vista `sbirciata`.
  "foglio-sbirciata": {
    stati: FOGLI,
    prototipo: {
      prepara: async (page) => {
        await passo(page, "La sbirciata");
        await page.waitForSelector("#win #peek:not([hidden]) .peek-b h3");
        await page.mouse.move(0, 0);
      },
    },
    app: {
      scena: "launcher-files",
      prepara: async (page) => {
        await page.keyboard.press("Alt+Enter");
        await page.waitForSelector(".note-peek .note-peek-body .cm-fub-page-title");
        await page.mouse.move(0, 0);
      },
    },
  },
};
