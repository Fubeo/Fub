// Le viste della mappa dell'editor aggiunte dal controllo del 2026-11-28:
// tabella e foglio coi gesti, diagramma, commenti, sbirciata, data e avviso.
// Un pezzo di `bench/conformita/mappa-editor.mjs`, che lo monta accanto a
// `viste.mjs` (che ha già la tabella a riposo e il foglio nella nota).
import { fromTreeDrawer } from "../../scene/gesti-documenti.mjs";
import { chooseMode, openNote } from "../../scene/gesti-scrittura.mjs";
import { TUTTI, fermaAvviso, fermaToast, passo } from "./comuni.mjs";

/// Il prototipo al passo della tabella, col fuoco sulla griglia: i tasti del
/// foglio li ascolta `#tb-grid` (riga 2330 del prototipo).
export async function tabellaConFuoco(page) {
  await passo(page, "La tabella, coi gesti del foglio");
  await page.waitForSelector("#win #tb-grid .tg-sel .tg-fill");
  await page.focus("#win #tb-grid");
}

/// Il menu del diagramma del prototipo, aperto dal passo «Il diagramma, solo
/// il disegno» (`dgMenu` 90 ms dopo aver portato il blocco in vista). A 700 px
/// lo scorrimento della pagina dura di più e chiude il menu appena aperto
/// (ogni `.pop` si chiude allo scorrere): si aspetta che il disegno stia fermo
/// e si ripete il passo, che allora non scorre più.
export async function menuDiagramma(page) {
  await passo(page, "Il diagramma, solo il disegno");
  await page.waitForFunction(
    () =>
      new Promise((fatto) => {
        const y = () => document.querySelector("#win #dg-view")?.getBoundingClientRect().top;
        const prima = y();
        setTimeout(() => fatto(prima !== undefined && y() === prima), 300);
      }),
  );
  await passo(page, "Il diagramma, solo il disegno");
  await page.waitForSelector("#win .pop.dgmenu .dg-sw");
}

/// Il diagramma del prototipo a riposo: il menu che il passo apre lo chiude
/// Esc; il puntatore va via dal disegno.
async function diagrammaARiposo(page) {
  await menuDiagramma(page);
  await page.keyboard.press("Escape");
  // Il menu chiuso resta nel DOM, a misura zero.
  await page.waitForSelector("#win .pop.dgmenu", { state: "hidden" });
  await page.mouse.move(0, 0);
}

/// Il taglio delle celle scelte, dai due lati. Né il prototipo né l'app
/// leggono il tasto: ascoltano l'evento `cut` della griglia col fuoco (riga
/// 3662 del prototipo, `#copy` di `tabella/frame/frame.ts`). Il banco lo manda
/// lui, con appunti suoi, perché Ctrl X in un Chromium senza schermo non
/// manda il `cut` a una griglia che non è testo modificabile.
async function taglia(page) {
  await page.evaluate(() => {
    const evento = new ClipboardEvent("cut", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(evento);
  });
}

export const VISTE_AREE = {
  /// Le celle tagliate, tratteggiate: il prototipo taglia le tre celle che il
  /// passo sceglie, l'app la cella attiva della scena.
  "tabella-taglio": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await tabellaConFuoco(page);
        await taglia(page);
        await page.waitForSelector("#win #tb-grid .tg-cut:not([hidden])");
      },
    },
    app: {
      scena: "live-14-tabella-attiva",
      prepara: async (page) => {
        await taglia(page);
        await page.waitForSelector(".tb-grid .tb-cut:not([hidden])");
      },
    },
  },
  /// Più celle scelte: il prototipo, che al passo ne sceglie già tre in
  /// colonna, allarga di una colonna (A2:B4); l'app, che parte da una cella,
  /// allarga di una riga in giù. La cella attiva resta la prima.
  "tabella-multipla": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await tabellaConFuoco(page);
        await page.keyboard.press("Shift+ArrowRight");
        await page.waitForSelector("#win #tb-grid .tg-sel.multi");
      },
    },
    app: {
      scena: "live-14-tabella-attiva",
      prepara: async (page) => {
        await page.keyboard.press("Shift+ArrowDown");
        await page.waitForSelector(".tb-grid .tb-sel.is-multi");
      },
    },
  },
  /// Una cella in modifica: F2 dai due lati apre il campo nella cella attiva.
  "tabella-modifica": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await tabellaConFuoco(page);
        await page.keyboard.press("F2");
        await page.waitForSelector("#win #tb-grid .gr-edit");
      },
    },
    app: {
      scena: "live-14-tabella-attiva",
      prepara: async (page) => {
        await page.keyboard.press("F2");
        await page.waitForSelector(".tb-grid .tb-input");
      },
    },
  },
  /// Il menu del diagramma: il prototipo lo apre da sé al passo «Il
  /// diagramma, solo il disegno», l'app dalla scena del menu.
  "diagramma-menu": {
    stati: TUTTI,
    prototipo: {
      prepara: menuDiagramma,
    },
    app: { scena: "diagramma-03-menu" },
  },
  /// Il diagramma a riposo, col menu chiuso: figura, disegno e didascalia.
  diagramma: {
    stati: TUTTI,
    prototipo: { prepara: diagrammaARiposo },
    app: { scena: "diagramma-01-riposo" },
  },
  /// Il sorgente aperto con un errore: il prototipo apre il pannello col
  /// doppio clic e vi scrive una riga sbagliata in testa (l'errore arriva
  /// dopo 300 ms); l'app dalla scena dell'errore alla riga 8.
  "diagramma-sorgente": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await diagrammaARiposo(page);
        await page.dblclick("#win #dg-view");
        await page.waitForSelector("#win .dg.editing #dg-src");
        await page.focus("#win #dg-src");
        await page.keyboard.type("--> (((");
        await page.waitForSelector("#win #dg-err:not([hidden]) b");
        await page.mouse.move(0, 0);
      },
    },
    app: { scena: "diagramma-sorgente-02-errore" },
  },
  /// Il diagramma ingrandito: il prototipo dalla voce «Ingrandisci» del menu,
  /// l'app dalla scena del diagramma ingrandito.
  "diagramma-ingrandito": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await menuDiagramma(page);
        await page.click('#win .pop.dgmenu .m-i[data-do="full"]');
        await page.waitForSelector("#win .dg-full .dg-full-x");
        await page.mouse.move(0, 0);
      },
    },
    app: { scena: "diagramma-sorgente-04-ingrandito" },
  },
  /// Un commento aperto: il prototipo al passo «Un commento, nel testo»
  /// (la discussione sul primo segno), l'app dalla scena della discussione.
  commenti: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Un commento, nel testo");
        await page.waitForSelector("#win .pop .th .th-m");
      },
    },
    app: { scena: "commenti-02-discussione" },
  },
  /// La sbirciata: il prototipo la apre da sé al passo «La sbirciata»;
  /// l'app dal lanciatore, con Alt Invio sulla nota scelta.
  sbirciata: {
    stati: TUTTI,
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
  /// La data di una proprietà: il prototipo al passo «Una data scritta a
  /// parole» (il passo apre il calendario), l'app dalla scena della data.
  data: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Una data scritta a parole");
        await page.waitForSelector("#win .pop .dp .dp-g button.s");
      },
    },
    app: { scena: "proprieta-03-data" },
  },
  /// L'avviso in basso: il prototipo lo mostra dopo «Apri qui» della
  /// sbirciata (4,2 s prima di sparire), l'app dalla scena dell'avviso.
  avviso: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await passo(page, "La sbirciata");
        await page.waitForSelector("#win #peek:not([hidden])");
        await page.click('#win [data-peek="here"]');
        await page.waitForSelector("#win #toast:not([hidden])");
        await fermaAvviso(page);
        await page.mouse.move(0, 0);
      },
    },
    app: { scena: "toast" },
  },
  /// L'avviso con un'azione: il prototipo dopo «Togli dalla nota» sulla
  /// prima proprietà (riga 2814, «Annulla»); l'app con la sua `notify()` e
  /// un'azione, come i gesti che si annullano.
  "avviso-azione": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await page.click("#win [data-pk] >> nth=0");
        await page.click("text=Togli dalla nota");
        await page.waitForSelector("#win #toast:not([hidden]) button");
        await fermaAvviso(page);
        await page.mouse.move(0, 0);
      },
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await page.evaluate(async () => {
          const { notify } = await import("/src/ui/notify.ts");
          notify("Tolta «Tipo».", "info", { label: "Annulla", run: () => {} });
        });
        await page.waitForSelector("#toasts .toast .toast-action");
        await fermaToast(page);
        await page.mouse.move(0, 0);
      },
    },
  },
  /// L'anteprima di un collegamento: il prototipo col passaggio su un
  /// collegamento e Ctrl premuto (riga 3296); l'app in Lettura, sul
  /// collegamento a «Benvenuto» di «Sintassi di Fub», con Ctrl, che la apre
  /// subito.
  anteprima: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await page.hover("#win .lnk[data-note] >> nth=0");
        await page.keyboard.down("Control");
        await page.waitForSelector("#win #hovercard:not([hidden]) h4");
        await page.keyboard.up("Control");
      },
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        // Come la scena `reading`, ma anche nella finestra stretta, dove
        // l'albero sta nel cassetto.
        await fromTreeDrawer(page, () => openNote(page, "Guida/Sintassi di Fub.md"));
        await chooseMode(page, "reading");
        await page.keyboard.down("Control");
        await page.hover('.pane.focus .markdown-rendered a.wikilink[data-wikilink-page="Benvenuto"]');
        await page.waitForSelector(".kit-hover-card .link-card-title");
        await page.keyboard.up("Control");
      },
    },
  },
  /// Lo Stato nella tabella della Base (`[data-cyc]`): il prototipo al passo
  /// «La Base si costruisce a vista», l'app dalla tabella di `Opere.base` col
  /// registro dei tipi (lo Stato è dichiarato, la cella è la pastiglia).
  "base-stato": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await passo(page, "La Base si costruisce a vista");
        await page.waitForSelector("#win #base .opt.st[data-cyc]");
      },
    },
    app: { scena: "base-stato-tabella" },
  },
  /// Il riempimento a metà gesto: la maniglia presa e portata sulla cella
  /// accanto, senza lasciarla. Il prototipo, che al passo sceglie tre celle
  /// in colonna, la porta a destra dell'ultima (riempie in orizzontale, riga
  /// 3647); l'app, che parte da una cella, sotto. Il tasto resta giù mentre
  /// il banco legge.
  "tabella-riempimento": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await tabellaConFuoco(page);
        await manigliaSu(page, "#win #tb-grid .tg-sel .tg-fill", () => {
          const scelte = [...document.querySelectorAll("#win #tb-grid td.sel")];
          const ultima = scelte[scelte.length - 1];
          return `#win #tb-grid td[data-r="${ultima.dataset.r}"][data-c="${+ultima.dataset.c + 1}"]`;
        });
        await page.waitForSelector("#win #tb-grid td.fillp");
      },
    },
    app: {
      scena: "live-14-tabella-attiva",
      prepara: async (page) => {
        await manigliaSu(page, ".tb-grid .tb-fill", () => {
          const attiva = document.querySelector(".tb-grid .tb-cell.is-active");
          return `.tb-grid .tb-cell[data-row="${+attiva.dataset.row + 1}"][data-col="${attiva.dataset.col}"]`;
        });
        await page.waitForSelector(".tb-grid .tb-cell.is-fill");
      },
    },
  },
  /// Le celle di una riga tolta, ferme al primo istante del loro svanire
  /// (`.tg-ghost`, riga 3580 del prototipo; `tabella/frame/motion.ts`
  /// nell'app). Serve il moto pieno: col ridotto nessuno dei due lati crea il
  /// fantasma. Ctrl+«−» toglie le righe scelte dai due lati; il prototipo
  /// ferma le sue corse WAAPI a tempo zero, l'app il suo moto con l'orologio
  /// manuale (`createManualDriver`), che non avanza.
  "tabella-cella-tolta": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await page.click('[data-set="motion"][data-v="pieno"]');
        await tabellaConFuoco(page);
        await page.keyboard.press("Control+-");
        await page.waitForSelector("#win .tg-ghost");
        await page.evaluate(() => {
          for (const corsa of document.getAnimations()) {
            if (!corsa.effect?.target?.classList?.contains("tg-ghost")) continue;
            corsa.pause();
            corsa.currentTime = 0;
          }
        });
      },
    },
    app: {
      scena: "live-14-tabella-attiva",
      prepara: async (page) => {
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await page.evaluate(async () => {
          const moto = await import("/src/moto/index.ts");
          moto.setMotionDriver(moto.createManualDriver());
        });
        // La scena lascia il fuoco sulla griglia; lo si rimette, perché il
        // cambio del moto passa per gli ascoltatori della pagina.
        await page.focus(".tb-grid");
        await page.waitForSelector(".tb-grid:focus-within .tb-cell.is-active");
        await page.keyboard.press("Control+Minus");
        await page.waitForSelector(".tb-frame > .tb-cell[inert]");
      },
    },
  },
  /// Lo Stato di una proprietà aperto (`propEditor`, la `.m` con le
  /// pastiglie): il prototipo al passo «Ogni proprietà col suo editor», che
  /// apre l'editor dello Stato; l'app dalla scena dello Stato.
  "proprieta-stato": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Ogni proprietà col suo editor");
        await page.waitForSelector("#win .pop .m .opt");
      },
    },
    app: { scena: "opzioni-02-stato" },
  },
  /// Il menu di una proprietà, dal suo nome: il prototipo a riposo, col clic
  /// sul nome «Stato»; l'app dalla scena del menu.
  "proprieta-menu": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await passo(page, "A riposo");
        await page.click('#win [data-pk="stato"]');
        await page.waitForSelector("#win .pop .m .m-i");
      },
    },
    app: { scena: "proprieta-06-menu" },
  },
  /// L'avviso con del codice: il prototipo dopo il clic sulla prima etichetta
  /// della testata («Cerca `tag:…` nel vault», riga 4360); l'app con la sua
  /// `notify()` e un pezzo di codice tipizzato (`NoticePart`), la stessa frase.
  "avviso-codice": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await page.click("#win [data-tag] >> nth=0");
        await page.waitForSelector("#win #toast:not([hidden]) code");
        await fermaAvviso(page);
        await page.mouse.move(0, 0);
      },
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await page.evaluate(async () => {
          const { notify, noticeCode } = await import("/src/ui/notify.ts");
          notify(["Cerca ", noticeCode("tag:mostra"), " nel vault, col pannello delle etichette."]);
        });
        await page.waitForSelector("#toasts .toast .toast-text code");
        await fermaToast(page);
        await page.mouse.move(0, 0);
      },
    },
  },
  /// La sbirciata di una nota con un'icona: il prototipo come nella vista
  /// `sbirciata` (la sua nota ha sempre l'icona); l'app dalla nota della Live
  /// con l'icona (`?live=pagina`), aperta nella sbirciata dal lanciatore con
  /// Alt Invio.
  "sbirciata-icona": {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await passo(page, "La sbirciata");
        await page.waitForSelector("#win #peek:not([hidden]) .peek-b .pi");
        await page.mouse.move(0, 0);
      },
    },
    app: {
      scena: "scrittura-a-riposo",
      prepara: async (page) => {
        await page.keyboard.press("Control+o");
        await page.waitForSelector(".launcher-input:focus");
        await page.fill(".launcher-input", "Live");
        await page.waitForSelector('.launcher-row:has-text("Live")');
        await page.keyboard.press("Alt+Enter");
        await page.waitForSelector(".note-peek .note-peek-body .cm-fub-page-icon");
      },
    },
  },
  /// Il pannello dell'icona della pagina (`iconPicker`, righe 2842–2852): il
  /// prototipo al passo «A riposo» col clic sull'icona; l'app dalla scena
  /// della testata, col clic sull'icona della nota. Tutti e due si aprono
  /// sulla scheda Figure, col fuoco nella ricerca.
  icona: {
    stati: TUTTI,
    prototipo: {
      prepara: async (page) => {
        await passo(page, "A riposo");
        await page.click("#win #picon");
        await page.waitForSelector("#win .pop .ip .ip-g button");
        await page.mouse.move(0, 0);
      },
    },
    app: {
      scena: "testata-01-scrittura",
      prepara: async (page) => {
        await page.click(".pane.focus .cm-fub-page-icon");
        await page.waitForSelector(".cm-fub-icon-popover .cm-fub-icon-grid > button");
        await page.waitForSelector(".cm-fub-icon-popover input:focus");
        await page.mouse.move(0, 0);
      },
    },
  },
};

/// Prende la maniglia del riempimento (`maniglia`) e la porta al centro della
/// cella che `bersaglio` sceglie nella pagina, senza lasciare il tasto.
async function manigliaSu(page, maniglia, bersaglio) {
  await page.evaluate((m) => document.querySelector(m).scrollIntoView({ block: "center", inline: "center" }), maniglia);
  await page.waitForTimeout(300);
  const presa = await page.locator(maniglia).boundingBox();
  const cella = await page.locator(await page.evaluate(bersaglio)).boundingBox();
  await page.mouse.move(presa.x + presa.width / 2, presa.y + presa.height / 2);
  await page.mouse.down();
  await page.mouse.move(cella.x + cella.width / 2, cella.y + cella.height / 2, { steps: 6 });
}
