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
