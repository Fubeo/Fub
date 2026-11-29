// Le voci del banco delle animazioni dell'editor (`bench/conformita/animazioni.mjs`).
// Un pezzo di `bench/conformita/mappa-editor.mjs`, che lo monta.
//
// # La forma di una voce
//
// Una voce è un gesto e gli elementi che si muovono per lui:
//
// - `id`: parole minuscole e punti (`maniglie.presa-passaggio`);
// - `stati` (facoltativo): di base le due luci a 1280 px (`STATI` di
//   `comuni.mjs`);
// - `contesto` (facoltativo): la traduzione dei token, come per i pezzi
//   (`documento` dentro la pagina);
// - `prototipo` e `app`: `prepara(page)` porta al punto di partenza a tempo
//   vero (per l'app dopo la scena `app.scena` di `bench/scene.mjs`);
//   `gesto(page)` è il gesto che si misura, a tempo fermo; `attende`
//   (facoltativo) un selettore da aspettare dopo il gesto, nella pagina intera;
// - `elementi`: `{ id, prototipo, app, proprieta, corsa? }`. I selettori del
//   prototipo stanno dentro `#win`, quelli dell'app nella pagina; `proprieta`
//   fra `geometria` (il riquadro, trasformazioni comprese: dice traslazione e
//   scala senza chiedere come sono scritte), `opacity` e i colori lunghi
//   (`background-color`, `color`…). `corsa: true` per un elemento che parte da
//   dove l'ha lasciato il gesto (un blocco trascinato): se ne confronta il
//   progresso, non lo scarto di partenza.
//
// Una riga dell'inventario delle animazioni diventa una voce: «elemento» dà gli
// elementi, «causa» il gesto, «proprietà» le proprietà; «da → a», durata,
// ritardo, curva e moto ridotto li misura il banco (`docs/development/
// visual-bench.md`, «Le animazioni»).
import { fromTreeDrawer } from "../../scene/gesti-documenti.mjs";
import { chooseMode, openNote } from "../../scene/gesti-scrittura.mjs";
import { passo } from "./comuni.mjs";
import { menuDiagramma, tabellaConFuoco } from "./viste-aree.mjs";

const MANIGLIA_APP = '.pane.focus .pane-editor .cm-fub-block-handles[data-active="true"] .cm-fub-block-grip';
/// Le righe del documento nell'app: CodeMirror le rifà dopo una modifica, e
/// la riga si ritrova per il suo testo.
const RIGA_APP = ".pane.focus .pane-editor .cm-content > .cm-line";

export const ANIMAZIONI = [
  /// Il puntatore che arriva sulla presa della maniglia: il fondo e
  /// l'inchiostro passano al velo d'accento (una transizione CSS di 120 ms), e
  /// gli occhi si ingrandiscono del 12 % con un piccolo rimbalzo (160 ms,
  /// `cubic-bezier(0.3, 1.5, 0.5, 1)`). Prototipo righe 854–857; app
  /// `skin/document.css`, la presa dei Blocchi. Si parte col puntatore già
  /// sul blocco (le maniglie accese), non nell'angolo: lì le maniglie si
  /// spengono.
  {
    id: "maniglie.presa-passaggio",
    contesto: "documento",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Al passaggio");
        await page.waitForSelector("#win #gutter.on");
        await page.hover('#win .blk[data-id="punto"]');
        await page.waitForSelector("#win #gutter.on");
      },
      gesto: (page) => page.hover("#win #g-grip"),
    },
    app: {
      scena: "blocchi-01-passaggio",
      gesto: (page) => page.hover(MANIGLIA_APP),
    },
    elementi: [
      { id: "presa", prototipo: "#g-grip", app: MANIGLIA_APP, proprieta: ["background-color", "color"] },
      { id: "occhi", prototipo: "#g-grip svg.ea", app: `${MANIGLIA_APP} .cm-fub-block-grip-eyes svg`, proprieta: ["geometria"] },
    ],
  },
  /// Il tasto destro su una selezione: il menu nasce dal punto del clic
  /// (scala 0,94 → 1 e opacità), poi le parti arrivano una dopo l'altra dal
  /// basso, 15 ms fra l'una e l'altra; l'icona della testata ha un suo piccolo
  /// salto. Prototipo righe 1277–1298 (`cxin`, `cxrow`, `cxpop`); app
  /// `ui/menu-enter.ts`, `enterAtPoint`. Si parte dalla selezione già fatta e dal
  /// menu chiuso con Esc: la copia del prototipo che svanisce (`.pop.cx.out`,
  /// tolta dal suo `onfinish`) se n'è già andata.
  {
    id: "menu.entrata-selezione",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Il tasto destro");
        await page.waitForSelector("#win .pop.cx .m-tiles");
        await page.keyboard.press("Escape");
        // Il menu si nasconde (`hidden`), la copia che svanisce se ne va.
        await page.waitForFunction(() => !document.querySelector("#win .pop.cx:not([hidden])"));
        // Il passo apre il menu da sé su una selezione sotto la piega: la si
        // porta in vista, che il puntatore ci possa arrivare.
        await page.evaluate(() => getSelection().anchorNode.parentElement.scrollIntoView({ block: "center" }));
      },
      gesto: (page) => tastoDestroSullaSelezione(page),
      attende: "#win .pop.cx:not(.out) .m-tiles",
    },
    app: {
      scena: "menu-selezione",
      prepara: async (page) => {
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => !document.querySelector("#context-menu"));
      },
      gesto: (page) => tastoDestroSullaSelezione(page),
      attende: "#context-menu .menu-clipboard",
    },
    elementi: [
      { id: "menu", prototipo: ".pop.cx:not(.out)", app: "#context-menu", proprieta: ["geometria", "opacity"] },
      { id: "testata", prototipo: ".pop.cx:not(.out) .m.fresh > .m-head", app: "#context-menu > .menu-head", proprieta: ["geometria", "opacity"] },
      { id: "testata-icona", prototipo: ".pop.cx:not(.out) .m-head .ic", app: "#context-menu > .menu-head > svg", proprieta: ["geometria", "opacity"] },
      { id: "appunti", prototipo: ".pop.cx:not(.out) .m.fresh > .m-tiles", app: "#context-menu > .menu-clipboard", proprieta: ["geometria", "opacity"] },
      { id: "voce-1", prototipo: ".pop.cx:not(.out) .m-l > :nth-child(1)", app: "#context-menu .menu-items > :nth-child(2)", proprieta: ["geometria", "opacity"] },
      { id: "voce-2", prototipo: ".pop.cx:not(.out) .m-l > :nth-child(2)", app: "#context-menu .menu-items > :nth-child(3)", proprieta: ["geometria", "opacity"] },
      { id: "piede", prototipo: ".pop.cx:not(.out) .m.fresh > .m-find", app: "#context-menu > .menu-foot", proprieta: ["geometria", "opacity"] },
    ],
  },
  /// La pastiglia della voce accesa che passa alla voce dopo con ↓: scivola in
  /// 150 ms con `cubic-bezier(.2, .8, .2, 1)`. Prototipo righe 1271 e
  /// 2617–2622 (`.m-hl`); app `ui/menu.ts`, `slide`. La prima ↓ accende la
  /// prima voce (la pastiglia ci salta, senza corsa); la seconda è il gesto.
  {
    id: "menu.pastiglia-voce",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Il tasto destro");
        await page.waitForSelector("#win .pop.cx .m-tiles");
        await page.waitForTimeout(600);
        await page.keyboard.press("ArrowDown");
        await page.waitForSelector("#win .m-l .act");
      },
      gesto: (page) => page.keyboard.press("ArrowDown"),
    },
    app: {
      scena: "menu-selezione",
      prepara: async (page) => {
        await page.waitForTimeout(600);
        await page.keyboard.press("ArrowDown");
        await page.waitForSelector("#context-menu .menu-items .menu-lit");
      },
      gesto: (page) => page.keyboard.press("ArrowDown"),
    },
    elementi: [{ id: "pastiglia", prototipo: ".pop.cx .m-hl", app: "#context-menu .menu-glide", proprieta: ["geometria", "opacity"] }],
  },
  /// Il menu aperto da un pulsante (il menu della pagina): scende di 4 px da
  /// scala 0,98 e trasparente, in 140 ms con `cubic-bezier(.2, .8, .2, 1)`.
  /// Prototipo righe 469–471 (`popin`) e 4346; app `ui/motion.ts`, la
  /// superficie `.context-menu`.
  {
    id: "menu.tendina",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "A riposo");
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.click("#win #page-menu"),
      attende: "#win .pop:not(.cx):not([hidden]) .m",
    },
    app: {
      scena: "startup",
      gesto: (page) => page.click(".pane.focus [data-pane-menu]"),
      attende: "#context-menu .menu-head",
    },
    elementi: [{ id: "menu", prototipo: ".pop:not(.cx):not([hidden])", app: "#context-menu", proprieta: ["geometria", "opacity"] }],
  },
  /// Il pannello del «/» che si apre scrivendo la barra su una riga vuota:
  /// come ogni pannello (`popin`, 140 ms), e le voci arrivano insieme.
  /// Prototipo righe 470–471 e 3141; app `panels/slash/panel.ts`. Si parte
  /// dal passo già aperto, chiuso con Esc e senza la barra.
  {
    id: "slash.entrata",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Il «/»");
        await page.waitForSelector("#win .pop.slash:not([hidden])");
        await page.keyboard.press("Escape");
        await page.keyboard.press("Backspace");
        await page.waitForFunction(() => !document.querySelector("#win .pop.slash:not([hidden])"));
      },
      gesto: (page) => page.keyboard.type("/"),
      attende: "#win .pop.slash:not([hidden])",
    },
    app: {
      scena: "slash-01-aperto",
      prepara: async (page) => {
        await page.keyboard.press("Escape");
        await page.keyboard.press("Backspace");
        await page.waitForFunction(() => !document.querySelector(".slash-panel"));
      },
      gesto: (page) => page.keyboard.type("/"),
      attende: ".slash-panel",
    },
    elementi: [{ id: "pannello", prototipo: ".pop.slash:not([hidden])", app: ".slash-panel", proprieta: ["geometria", "opacity"] }],
  },
  /// La sbirciata che si apre con Alt e il clic su un link: entra da destra,
  /// 24 px e trasparente, 220 ms; col moto ridotto c'è e basta. Prototipo
  /// righe 577–578 e 3287 (`slidein`); app `state/note-peek.ts`.
  {
    id: "sbirciata.entrata",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "A riposo");
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.click('#win .lnk[data-note="Biblioteca civica"]:visible >> nth=0', { modifiers: ["Alt"] }),
      attende: "#win #peek:not([hidden])",
    },
    app: {
      scena: "launcher-files",
      gesto: (page) => page.keyboard.press("Alt+Enter"),
      attende: ".note-peek",
    },
    elementi: [{ id: "sbirciata", prototipo: "#peek", app: ".note-peek", proprieta: ["geometria", "opacity"] }],
  },
  /// L'avviso in basso: sale di 8 px da trasparente in 200 ms con
  /// `cubic-bezier(.2, .8, .2, 1)`. Prototipo righe 631 e 635 (`toastin`);
  /// app `ui/motion.ts`, la superficie `.toast`.
  {
    id: "avviso.entrata",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "La sbirciata");
        await page.waitForSelector("#win #peek:not([hidden])");
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.click('#win [data-peek="here"]'),
      attende: "#win #toast:not([hidden])",
    },
    app: {
      scena: "startup",
      gesto: (page) =>
        page.evaluate(async () => {
          const { notify } = await import("/src/ui/notify.ts");
          notify("Apre «Biblioteca civica» in questo riquadro.", "info");
        }),
      attende: "#toasts .toast",
    },
    elementi: [{ id: "avviso", prototipo: "#toast", app: "#toasts .toast", proprieta: ["geometria", "opacity"] }],
  },
  /// Il velo dello spazio comandi con Ctrl O: sfuma in 120 ms `ease-out`.
  /// Prototipo righe 559–560 (`fade`); app
  /// `shells/scrittoio/launcher/launcher.ts`. La scatola esce dalla pillola
  /// (PLAN T82), non scende come `kin`: non è una voce.
  {
    id: "lanciatore.velo",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "A riposo");
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.keyboard.press("Control+o"),
      attende: "#win .veil:not([hidden])",
    },
    app: {
      scena: "startup",
      gesto: (page) => page.keyboard.press("Control+o"),
      attende: ".launcher-veil",
    },
    elementi: [{ id: "velo", prototipo: ".veil:not([hidden])", app: ".launcher-veil", proprieta: ["opacity"] }],
  },
  /// L'anteprima di un link con Ctrl: come ogni pannello (`popin`) ma in
  /// `ease-out`, 140 ms. Prototipo righe 555 e 3295; app `kit/hover-card.ts`
  /// e `kit/popover.ts`.
  {
    id: "anteprima.entrata",
    prototipo: {
      prepara: async (page) => {
        await page.mouse.move(0, 0);
        await page.keyboard.down("Control");
      },
      gesto: (page) => page.hover("#win .lnk[data-note] >> nth=0"),
      attende: "#win #hovercard:not([hidden]) h4",
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await fromTreeDrawer(page, () => openNote(page, "Guida/Sintassi di Fub.md"));
        await chooseMode(page, "reading");
        await page.mouse.move(0, 0);
        await page.keyboard.down("Control");
      },
      gesto: (page) => page.hover('.pane.focus .markdown-rendered a.wikilink[data-wikilink-page="Benvenuto"]'),
      attende: ".kit-hover-card .link-card-title",
    },
    elementi: [{ id: "anteprima", prototipo: "#hovercard", app: ".kit-hover-card", proprieta: ["geometria", "opacity"] }],
  },
  /// La posa di un blocco trascinato un posto più giù: il blocco scende dal
  /// punto in cui era in mano al suo posto nuovo e il vicino sale nel posto
  /// lasciato, 340 ms con `cubic-bezier(0.22, 1.12, 0.36, 1)` (un piccolo
  /// oltre). Prototipo `endDrag`, righe 3011–3017; app
  /// `blocks/motion.ts`, `SETTLE_MS` e `SETTLE_EASING`. Il trascinamento si
  /// fa a tempo vero e si aspetta che il blocco in mano raggiunga il
  /// puntatore; il gesto misurato è il rilascio. Il blocco parte da dove l'ha
  /// lasciato la mano, che non è un punto del disegno: `corsa: true`.
  {
    id: "blocchi.posa-trascinato",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "A riposo");
        await page.evaluate(() => document.querySelector('#win .blk[data-id="task1"]').scrollIntoView({ block: "center" }));
        await trascinaDiUnPosto(page, {
          riga: '#win .blk[data-id="task1"]',
          testo: null,
          presa: "#win #g-grip",
          vicino: '#win .blk[data-id="task2"]',
          inMano: "#win .lift.up",
        });
      },
      gesto: (page) => page.mouse.up(),
    },
    app: {
      scena: "blocchi-01-passaggio",
      prepara: (page) =>
        trascinaDiUnPosto(page, {
          riga: RIGA_APP,
          testo: "Prenotare",
          presa: MANIGLIA_APP,
          vicino: RIGA_APP,
          testoVicino: "Comprare i biglietti",
          inMano: ".cm-fub-block-lift",
        }),
      gesto: (page) => page.mouse.up(),
    },
    elementi: [
      { id: "blocco", prototipo: '.blk[data-id="task1"]', app: { css: RIGA_APP, testo: "Prenotare" }, proprieta: ["geometria"], corsa: true },
      { id: "vicino", prototipo: '.blk[data-id="task2"]', app: { css: RIGA_APP, testo: "Comprare i biglietti" }, proprieta: ["geometria"] },
    ],
  },
  /// Il puntatore sull'icona della pagina: il fondo dell'icona si accende in
  /// 120 ms e gli strumenti della testata compaiono in 150 ms. Prototipo righe
  /// 284–287 (`.picon`, `.ptools`); app `skin/document-page.css`. Si parte
  /// col puntatore nell'angolo, fuori dalla pagina.
  {
    id: "pagina.icona-passaggio",
    contesto: "documento",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "A riposo");
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.hover("#win #picon"),
    },
    app: {
      scena: "blocchi-05-pagina",
      prepara: (page) => page.mouse.move(0, 0),
      gesto: (page) => page.hover(".pane.focus .cm-fub-page-icon"),
    },
    elementi: [
      { id: "icona", prototipo: "#picon", app: ".pane.focus .cm-fub-page-icon", proprieta: ["background-color"] },
      { id: "strumenti", prototipo: ".ptools", app: ".pane.focus .cm-fub-page-tools", proprieta: ["opacity"] },
    ],
  },
  /// Il puntatore sulla copertina: i suoi strumenti compaiono in 150 ms.
  /// Prototipo righe 280–281 (`.cover-act`); app `skin/document-page.css`,
  /// `.cm-fub-page-cover-tools`. Il puntatore va a sinistra in alto nella
  /// copertina, lontano dall'icona.
  {
    id: "pagina.copertina-passaggio",
    contesto: "documento",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "A riposo");
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.hover("#win #cover", { position: { x: 200, y: 30 } }),
    },
    app: {
      scena: "blocchi-05-pagina",
      prepara: (page) => page.mouse.move(0, 0),
      gesto: (page) => page.hover(".pane.focus .cm-fub-page-cover", { position: { x: 200, y: 30 } }),
    },
    elementi: [{ id: "strumenti", prototipo: ".cover-act", app: ".pane.focus .cm-fub-page-cover-tools", proprieta: ["opacity"] }],
  },
  /// Il puntatore su una bolla dei commenti al margine: sale di 1 px in
  /// 150 ms. Prototipo righe 455–456 (`.bub`); app `skin/document-meta.css`,
  /// `.cm-fub-comment-bubble`.
  {
    id: "commenti.bolla-passaggio",
    contesto: "documento",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Un commento, nel testo");
        await page.waitForSelector("#win .margin .bub:not(.on)");
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.hover("#win .margin .bub:not(.on)"),
    },
    app: {
      scena: "commenti-02-discussione",
      prepara: (page) => page.mouse.move(0, 0),
      gesto: (page) => page.hover(".cm-fub-comment-bubble:not([data-active])"),
    },
    elementi: [{ id: "bolla", prototipo: ".margin .bub:not(.on)", app: ".cm-fub-comment-bubble:not([data-active])", proprieta: ["geometria"] }],
  },
  /// Il blocco spostato con la tastiera (Ctrl Maiusc ↓ col cursore dentro):
  /// lui e il vicino si scambiano il posto in 260 ms con
  /// `cubic-bezier(0.2, 0.8, 0.2, 1)`. Prototipo `flip`, righe 2912–2916;
  /// app `blocks/motion.ts`, `SWAP_MS` e `SWAP_EASING`.
  {
    id: "blocchi.scambio-tastiera",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "A riposo");
        await page.evaluate(() => document.querySelector('#win .blk[data-id="task1"]').scrollIntoView({ block: "center" }));
        await page.click('#win .blk[data-id="task1"] .bc');
      },
      gesto: (page) => page.keyboard.press("Control+Shift+ArrowDown"),
    },
    app: {
      scena: "blocchi-01-passaggio",
      prepara: (page) => cliccaNellaRiga(page, "Prenotare"),
      gesto: (page) => page.keyboard.press("Control+Shift+ArrowDown"),
    },
    elementi: [
      { id: "blocco", prototipo: '.blk[data-id="task1"]', app: { css: RIGA_APP, testo: "Prenotare" }, proprieta: ["geometria"] },
      { id: "vicino", prototipo: '.blk[data-id="task2"]', app: { css: RIGA_APP, testo: "Comprare i biglietti" }, proprieta: ["geometria"] },
    ],
  },
  /// La spunta di un'attività: la casella pulsa (scala 0,8 → 1,08 → 1, in
  /// 260 ms). Prototipo riga 4362 (`.chk`); app `blocks/motion.ts`,
  /// `CHECK_KEYFRAMES` e `CHECK_MS`. Il segno di spunta che entra
  /// (`::before`) il banco non lo campiona: lo prova `motion.test.ts`.
  {
    id: "blocchi.casella-spunta",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "A riposo");
        await page.evaluate(() => document.querySelector('#win .blk[data-id="task1"]').scrollIntoView({ block: "center" }));
      },
      gesto: (page) => page.click('#win .blk[data-id="task1"] .chk'),
    },
    app: {
      scena: "blocchi-01-passaggio",
      gesto: (page) => page.click(".pane.focus .cm-content .cm-fub-checkbox >> nth=0"),
    },
    elementi: [{ id: "casella", prototipo: '.blk[data-id="task1"] .chk', app: ".pane.focus .cm-content .cm-fub-checkbox", proprieta: ["geometria"] }],
  },
  /// Il puntatore che arriva su una tabella senza fuoco: le barre «aggiungi
  /// una riga» e «aggiungi una colonna» compaiono sfumando in 120 ms (prima
  /// scattavano). Prototipo `.tg-add`, righe 875–877 e 896; app `.tb-add`,
  /// `skin/tabella.css`. Si parte senza fuoco e col puntatore lontano.
  {
    id: "tabella.aggiungi-compare",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "La tabella, coi gesti del foglio");
        await page.waitForSelector("#win #tb-grid .tg-sel .tg-fill");
        await senzaFuoco(page);
      },
      gesto: (page) => page.hover("#win #tb-grid .gr td.hd"),
    },
    app: {
      scena: "live-14-tabella-attiva",
      prepara: senzaFuoco,
      gesto: (page) => page.hover(".pane.focus .tb-grid tbody td.tb-cell"),
    },
    elementi: [{ id: "riga", prototipo: ".tg-add.row", app: '.pane.focus .tb-add[data-add="row"]', proprieta: ["opacity"] }],
  },
  /// Il fuoco che entra nella tabella: le lettere delle colonne compaiono in
  /// 120 ms. Prototipo `.gr-let`, righe 714 e 717; app `.tb-letter`,
  /// `skin/tabella.css`. Il gesto è un clic su una cella, dai due lati.
  {
    id: "tabella.lettere-fuoco",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "La tabella, coi gesti del foglio");
        await page.waitForSelector("#win #tb-grid .tg-sel .tg-fill");
        await senzaFuoco(page);
      },
      gesto: (page) => page.click('#win #tb-grid .gr td[data-r="1"][data-c="1"]'),
    },
    app: {
      scena: "live-14-tabella-attiva",
      prepara: senzaFuoco,
      gesto: (page) => page.click(".pane.focus .tb-grid tbody tr:nth-child(2) td.tb-cell:nth-of-type(2)"),
    },
    elementi: [
      { id: "lettera", prototipo: ".gr-let", app: ".pane.focus .tb-grid .tb-letter:nth-child(2)", proprieta: ["opacity"] },
    ],
  },
  /// Una riga aggiunta in fondo dalla barra: le sue celle entrano scendendo
  /// di 12 px e sfumando in 240 ms, il suo numero compare (prima il numero
  /// scattava). Prototipo `anim()`, righe 3567–3580; app `playChange` di
  /// `tabella/frame/motion.ts`. Si parte col fuoco nella tabella, le barre
  /// accese.
  {
    id: "tabella.riga-nuova",
    prototipo: {
      prepara: async (page) => {
        await tabellaConFuoco(page);
        await page.hover("#win .tg-add.row");
      },
      gesto: (page) => page.click("#win .tg-add.row"),
    },
    app: {
      scena: "live-14-tabella-attiva",
      prepara: (page) => page.hover('.pane.focus .tb-add[data-add="row"]'),
      gesto: (page) => page.click('.pane.focus .tb-add[data-add="row"]'),
    },
    elementi: [
      { id: "cella", prototipo: "#tb-grid .gr tr:last-child td:first-child", app: ".pane.focus .tb-grid tbody tr:last-child td.tb-cell", proprieta: ["geometria", "opacity"] },
      { id: "numero", prototipo: ".gr-num span:last-child", app: ".pane.focus .tb-grid tbody tr:last-child .tb-rowhead", proprieta: ["opacity"] },
    ],
  },
  /// «Ingrandisci» dal menu del diagramma: il fondo sfuma in 200 ms, il
  /// disegno cresce da 0,96 della sua misura e appare in 240 ms, con la curva
  /// `cubic-bezier(0.16, 1, 0.3, 1)`. Prototipo `.dg-full` (righe 956 e 961) e
  /// `dgFull` (riga 3871); app `ui/lightbox.ts`, l'opzione `diagram`.
  {
    id: "diagramma.ingrandisci",
    prototipo: {
      prepara: menuDiagramma,
      gesto: (page) => page.click('#win .pop.dgmenu .m-i[data-do="full"]'),
      attende: "#win .dg-full .dg-svg",
    },
    app: {
      scena: "diagramma-03-menu",
      gesto: (page) => page.click(".diagram-menu [data-action='enlarge']"),
      attende: ".lightbox-diagram .zoom-content",
    },
    elementi: [
      { id: "fondo", prototipo: ".dg-full", app: ".lightbox.lightbox-diagram", proprieta: ["opacity"] },
      { id: "disegno", prototipo: ".dg-full .dg-svg", app: ".lightbox-diagram .zoom-stage", proprieta: ["geometria", "opacity"] },
    ],
  },
  /// Una nota trascinata sopra un giorno del calendario: il giorno prende il
  /// velo d'accento in 120 ms (prima scattava). Prototipo `.cal > div`, righe
  /// 431 e 437; app `.base-cal-day`, `skin/base-views.css`. Il trascinamento
  /// del browser non si tiene fermo a metà: il banco manda lui `dragstart` e
  /// `dragover` (come la scena `base-calendario-trascina`).
  {
    id: "base.calendario-sopra",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Bacheca e calendario");
        // Il passo del giro rimette la bacheca dopo 60 ms: il calendario
        // si apre solo dopo, o il passo lo richiude.
        await page.waitForTimeout(200);
        await page.click('#win [data-bv="calendario"]');
        await page.waitForSelector('#win .cal [data-day="2026-11-06"]');
        await page.evaluate(() => document.querySelector('#win .cal [data-day="2026-11-06"]').scrollIntoView({ block: "center" }));
      },
      // Il prototipo accende il giorno a ogni `dragover`, senza guardare gli appunti.
      gesto: (page) => sopra(page, null, '#win .cal [data-day="2026-11-06"]'),
    },
    app: {
      scena: "base-calendario",
      gesto: (page) =>
        sopra(page, '.pane.focus .base-cal-event[data-doc="Opere/Ritratto di signora.md"]', '.pane.focus .base-cal-day[data-day="2026-08-06"]'),
    },
    elementi: [
      { id: "giorno", prototipo: '.cal [data-day="2026-11-06"]', app: '.pane.focus .base-cal-day[data-day="2026-08-06"]', proprieta: ["background-color"] },
    ],
  },
  /// Il pannello dell'icona della pagina: come ogni pannello (`popin`, 140 ms
  /// con `cubic-bezier(.2, .8, .2, 1)`, da 4 px sopra, scala 0,98 e
  /// trasparente). Prototipo righe 2842–2852 e 2568; app
  /// `page/icon-picker.ts`, col moto di `openPopover` del kit.
  {
    id: "pagina.icona-pannello",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "A riposo");
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.click("#win #picon"),
      attende: "#win .pop .ip .ip-g button",
    },
    app: {
      scena: "testata-01-scrittura",
      gesto: (page) => page.click(".pane.focus .cm-fub-page-icon"),
      attende: ".cm-fub-icon-popover .cm-fub-icon-grid > button",
    },
    elementi: [{ id: "pannello", prototipo: ".pop:has(> .ip)", app: ".kit-popover.cm-fub-icon-popover", proprieta: ["geometria", "opacity"] }],
  },

  // ── formule ed Esporta PDF (`docs/misure/animazioni-editor/formule-esporta-pdf.md`) ──
  /// Riga 8: il riquadro della formula in riga entra in 140 ms da 4 px sopra e
  /// da 0,98 (`popin`, prototipo righe 470–471 e 2568); l'app con il moto a
  /// tempo del popover (`md/math-live.ts`). Si parte dalla formula chiusa con
  /// Esc: la chiusura è di colpo dai due lati.
  {
    id: "formula.riquadro-entrata",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "La formula si tocca");
        await page.waitForSelector("#win .pop.mxpop:not([hidden]) .mx");
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => !document.querySelector("#win .pop.mxpop:not([hidden])"));
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.locator('#win .blk[data-id="p-luce"] .mth').nth(2).click(),
      attende: "#win .pop.mxpop:not([hidden]) .mx",
    },
    app: {
      scena: "formula-01-riga",
      prepara: async (page) => {
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => !document.querySelector(".cm-fub-mx-popover"));
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.locator(".pane.focus .cm-content .cm-fub-math").first().click(),
      attende: ".cm-fub-mx-popover .cm-fub-mx",
    },
    elementi: [{ id: "riquadro", prototipo: ".pop.mxpop", app: ".cm-fub-mx-popover", proprieta: ["geometria", "opacity"] }],
  },
  /// Riga 4: il puntatore su un simbolo della tavolozza: il velo in 100 ms
  /// (prototipo riga 999, `.mx-s`; app `skin/math.css`, `.cm-fub-mx-tile`).
  {
    id: "formula.simbolo-passaggio",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "La formula si tocca");
        await page.waitForSelector("#win .mx-quick .mx-s");
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.hover("#win .mx-quick .mx-s:first-child"),
    },
    app: {
      scena: "formula-01-riga",
      gesto: (page) => page.hover(".cm-fub-mx-quick .cm-fub-mx-tile:first-child"),
    },
    elementi: [{ id: "simbolo", prototipo: ".mx-quick .mx-s:first-child", app: ".cm-fub-mx-quick .cm-fub-mx-tile:first-child", proprieta: ["background-color"] }],
  },
  /// Riga 5: «Tutti» apre la tavolozza e la freccia gira in 150 ms (prototipo
  /// riga 1003; app `.cm-fub-mx-all-icon`, disegnata all'inverso).
  {
    id: "formula.tutti-freccia",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "La formula si tocca");
        await page.waitForSelector("#win .mx-all");
        await page.mouse.move(0, 0);
      },
      gesto: (page) => page.click("#win .mx-all"),
    },
    app: {
      scena: "formula-01-riga",
      gesto: (page) => page.click(".cm-fub-mx-all"),
    },
    elementi: [{ id: "freccia", prototipo: ".mx-all .i", app: ".cm-fub-mx-all-icon", proprieta: ["geometria"] }],
  },
  /// Righe 13 e 14: un colore della carta scelto nella tavolozza: il foglio
  /// cambia colore in 200 ms (`.px-slot`, prototipo riga 1066; app
  /// `skin/export-moto.css`). Si parte con la riga «Carta» aperta.
  {
    id: "esporta.carta",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Esporta in PDF: le pagine vere");
        await page.waitForSelector("#win .px:not([hidden]) .px-slot");
        await page.click('#win [data-col="paper"]');
        await page.waitForSelector('#win [data-colset="paper"][data-v="#fbf5e9"]');
        await page.mouse.move(0, 0);
        await page.waitForTimeout(400);
      },
      gesto: (page) => page.click('#win [data-colset="paper"][data-v="#fbf5e9"]'),
    },
    app: {
      scena: "esporta-pdf-temi",
      prepara: async (page) => {
        await page.click("#export-color-carta");
        await page.waitForSelector("#export-swatch-carta-fbf5e9");
        await page.mouse.move(0, 0);
        await page.waitForTimeout(400);
      },
      gesto: (page) => page.click("#export-swatch-carta-fbf5e9"),
    },
    elementi: [{ id: "foglio", prototipo: ".px-slot", app: ".export-slot", proprieta: ["background-color"] }],
  },
  /// Riga 14: un colore del testo scelto: l'inchiostro dei paragrafi della
  /// pagina cambia in 200 ms (`.px-pg *`, prototipo riga 1066).
  {
    id: "esporta.testo",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Esporta in PDF: le pagine vere");
        await page.waitForSelector("#win .px:not([hidden]) .px-slot");
        await page.click('#win [data-col="ink"]');
        await page.waitForSelector('#win [data-colset="ink"][data-v="#1f4f8f"]');
        await page.mouse.move(0, 0);
        await page.waitForTimeout(400);
      },
      gesto: (page) => page.click('#win [data-colset="ink"][data-v="#1f4f8f"]'),
    },
    app: {
      scena: "esporta-pdf-temi",
      prepara: async (page) => {
        await page.click("#export-color-testo");
        await page.waitForSelector("#export-swatch-testo-1f4f8f");
        await page.mouse.move(0, 0);
        await page.waitForTimeout(400);
      },
      gesto: (page) => page.click("#export-swatch-testo-1f4f8f"),
    },
    elementi: [{ id: "paragrafo", prototipo: ".px-slot .px-pg p", app: ".export-slot .print-body > p", proprieta: ["color"] }],
  },
  /// Riga 18: una sezione chiusa che si apre: il corpo scende di 4 px e
  /// appare in 200 ms (`px-in`, prototipo riga 1152; app `export-in`).
  {
    id: "esporta.sezione-apertura",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Esporta in PDF: le pagine vere");
        await page.waitForSelector("#win .px:not([hidden]) .px-slot");
        await page.waitForTimeout(400);
      },
      gesto: (page) => page.click('#win .px-sec[data-sec="pagina"] .px-sh'),
    },
    app: {
      scena: "esporta-pdf",
      prepara: (page) => page.waitForTimeout(400),
      gesto: (page) => page.click('.export-section[data-section="pagina"] .export-section-head'),
    },
    elementi: [
      { id: "corpo", prototipo: '.px-sec[data-sec="pagina"] .px-sb', app: '.export-section[data-section="pagina"] .export-section-body', proprieta: ["geometria", "opacity"] },
    ],
  },
  /// Riga 24: la tavolozza di un colore che si apre: 180 ms, la stessa
  /// entrata (`.px-pal`, prototipo riga 1178).
  {
    id: "esporta.tavolozza-apertura",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Esporta in PDF: le pagine vere");
        await page.waitForSelector("#win .px:not([hidden]) .px-slot");
        await page.waitForTimeout(400);
      },
      gesto: (page) => page.click('#win [data-col="ink"]'),
    },
    app: {
      scena: "esporta-pdf-temi",
      prepara: (page) => page.waitForTimeout(400),
      gesto: (page) => page.click("#export-color-testo"),
    },
    elementi: [{ id: "tavolozza", prototipo: '.px-col[data-hl="ink"] .px-pal', app: "#export-color-palette-testo", proprieta: ["geometria", "opacity"] }],
  },
  /// Riga 16: «Regola: Caratteri» dal menu di un paragrafo della pagina: la
  /// sezione si apre e lampeggia col velo dell'accento per 900 ms
  /// (`px-flash`, prototipo righe 1148 e 4650; app `export-flash`).
  {
    id: "esporta.sezione-lampo",
    prototipo: {
      prepara: async (page) => {
        await passo(page, "Esporta in PDF: le pagine vere");
        await page.waitForSelector("#win .px:not([hidden]) .px-slot");
        await page.locator('#win .px-slot .px-it[data-t="p"]').first().click();
        await page.waitForSelector("#win .pop:not([hidden]):not(.out) .m-i");
        await page.waitForTimeout(400);
      },
      gesto: (page) => page.locator("#win .pop:not([hidden]):not(.out) .m-i", { hasText: "Regola: Caratteri" }).click(),
    },
    app: {
      scena: "esporta-pdf",
      prepara: async (page) => {
        await page.locator(".export-slot .print-body > p").first().click();
        await page.waitForSelector("#context-menu [role^=menuitem]");
        await page.waitForTimeout(400);
      },
      gesto: (page) => page.locator("#context-menu [role^=menuitem]", { hasText: "Regola: Caratteri" }).click(),
      attende: '.export-section[data-section="caratteri"].is-flash',
    },
    elementi: [{ id: "sezione", prototipo: '.px-sec[data-sec="caratteri"]', app: '.export-section[data-section="caratteri"]', proprieta: ["background-color"] }],
  },
];

/// Un clic in fondo al testo della riga che contiene `testo`, a tempo vero:
/// il cursore entra nel blocco.
async function cliccaNellaRiga(page, testo) {
  const punto = await page.evaluate(
    ([c, t]) => {
      const el = [...document.querySelectorAll(c)].find((e) => e.getClientRects().length > 0 && e.textContent.includes(t));
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return [r.right - 8, r.top + r.height / 2];
    },
    [RIGA_APP, testo],
  );
  if (!punto) throw new Error(`manca la riga «${testo}»`);
  await page.mouse.click(punto[0], punto[1]);
}

/// Toglie il fuoco dalla pagina e porta il puntatore nell'angolo: la tabella
/// a riposo, senza barre né lettere.
async function senzaFuoco(page) {
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
}

/// Un trascinamento del browser a metà: `dragstart` sulla nota presa e
/// `dragover` sul bersaglio, con gli stessi appunti.
async function sopra(page, presa, bersaglio) {
  await page.evaluate(
    ([p, b]) => {
      const transfer = new DataTransfer();
      if (p) document.querySelector(p).dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: transfer }));
      document.querySelector(b).dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: transfer }));
    },
    [presa, bersaglio],
  );
}

/// Di quanto il puntatore va oltre il centro del vicino (px): abbastanza da
/// cambiare posto, e da lasciare il blocco in mano lontano dal suo posto nuovo
/// (il prototipo ve lo accosta entro 36 px, la calamita), perché la posa abbia
/// una corsa da misurare; non tanto da superare anche il blocco dopo.
const MOLTO = 14;

/// Prende un blocco per la maniglia e lo porta oltre il centro del vicino di
/// sotto, a tempo vero, senza lasciarlo: prima il puntatore sulla riga e
/// l'attesa che la maniglia le arrivi accanto (si sposta un fotogramma dopo),
/// poi i 4 px che fanno partire il trascinamento, poi la discesa. Finisce
/// quando il blocco in mano ha raggiunto il puntatore.
async function trascinaDiUnPosto(page, { riga, testo, presa, vicino, testoVicino = null, inMano }) {
  const scatola = (css, t) =>
    page.evaluate(
      ([c, x]) => {
        const el = [...document.querySelectorAll(c)].find((e) => e.getClientRects().length > 0 && (!x || e.textContent.includes(x)));
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      },
      [css, t],
    );
  const r = await scatola(riga, testo);
  const v = await scatola(vicino, testoVicino);
  if (!r || !v) throw new Error("manca la riga da trascinare o il suo vicino");
  await page.mouse.move(r.x + Math.min(r.w / 2, 120), r.y + r.h / 2);
  await page.waitForFunction(
    ([p, y0, y1]) => {
      const g = [...document.querySelectorAll(p)].find((e) => e.getClientRects().length > 0);
      if (!g) return false;
      const b = g.getBoundingClientRect();
      return b.top + b.height / 2 >= y0 && b.top + b.height / 2 <= y1;
    },
    [presa, r.y, r.y + r.h],
  );
  const g = await scatola(presa, null);
  const x = g.x + g.w / 2;
  const y = g.y + g.h / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 12, { steps: 4 });
  await page.mouse.move(x, y + (v.y + v.h / 2) - (r.y + r.h / 2) + MOLTO, { steps: 12 });
  await page.waitForSelector(inMano);
  // Il blocco in mano insegue il puntatore per qualche fotogramma.
  await page.waitForTimeout(600);
}

/// Il tasto destro al centro della selezione di adesso: lo stesso gesto dai
/// due lati, dove la selezione è.
async function tastoDestroSullaSelezione(page) {
  const punto = await page.evaluate(() => {
    const s = getSelection();
    if (!s.rangeCount || s.isCollapsed) return null;
    const r = s.getRangeAt(0).getClientRects()[0];
    return r ? [r.left + r.width / 2, r.top + r.height / 2] : null;
  });
  if (!punto) throw new Error("manca la selezione su cui premere il tasto destro");
  await page.mouse.click(punto[0], punto[1], { button: "right" });
}

/// Le differenze vere trovate dal banco e non ancora corrette (la forma in
/// `confronto-animazioni.mjs`, `copertureAnimazioni`). Oggi nessuna.
export const DA_COPRIRE_ANIMAZIONI = [];
