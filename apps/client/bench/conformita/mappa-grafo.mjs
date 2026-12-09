// La mappa di conformità e animazioni del grafo della cornice
// (`piano/cornice-grafo`, T22 + T24): barra del grafo, `.segm`, filtro,
// legenda, palco, riga di stato del grafo, plancia Modifica, grafo locale e
// strada più corta (pillola + linea di metro).
import { PROTOTIPO as PROTOTIPO_CORNICE, STATI, TRADUZIONE, TRADUZIONI, TUTTI } from "./cornice/comuni.mjs";

export const PROTOTIPO = {
  nome: "grafo",
  ramo: "piano/cornice-grafo",
  file: "PLAN-ui/grafo.html",
  radice: "#app",
  comandi: PROTOTIPO_CORNICE.comandi,
};
export { STATI, TRADUZIONE, TRADUZIONI };

const LARGHI = ["chiaro-1100", "scuro-1100"];

async function mostraRigaStatoPrototipo(page) {
  await page.evaluate(() => {
    const f = document.querySelector("footer.pane-status");
    if (!f) return;
    f.dataset.fit = "row";
    const capL = f.querySelector(".cap-l");
    if (capL) capL.style.display = "inline-flex";
  });
}

async function apriGrafoPrototipo(page) {
  // Chiude la barra destra se aperta, così a 1100 px il riquadro del grafo
  // supera la soglia `@container graph (max-width: 560px)` e mostra `.gfilter`.
  const rightPane = page.locator("#right-pane");
  if (await rightPane.isVisible()) {
    await page.click('#topbar [data-act="inspector"]');
    await rightPane.waitFor({ state: "hidden" });
  }
  await page.evaluate(() => {
    window.__fub.show("grafo");
  });
  await page.waitForSelector(".gbar");
  await page.waitForSelector(".glegend button");
  await page.waitForSelector(".gbar .segm > .thumb");
  await mostraRigaStatoPrototipo(page);
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}

async function apriModificaPrototipo(page) {
  await apriGrafoPrototipo(page);
  await page.evaluate(() => {
    window.__fub.graphMode("modifica");
  });
  await page.waitForSelector(".gbench:not([hidden])");
  await page.click('.gbench [data-gact="adv"]');
  await page.waitForSelector('.gsec[data-gsec="nodi"] .gsec-h');
  await page.click('.gsec[data-gsec="nodi"] .gsec-h');
  await page.waitForSelector('.gsec[data-gsec="nodi"] .gsec-b');
  await page.click('.gsec[data-gsec="strumenti"] .gsec-h');
  await page.waitForSelector('.gsec[data-gsec="strumenti"] .tool-c');
  // Seleziona lo snodo principale sul palco così compare `.gcard`.
  await page.evaluate(() => {
    const G = window.__fub.G;
    const b = document.querySelector(".gstage")?.getBoundingClientRect();
    if (!G || !b || !G.w?.n) return;
    let k = 0;
    for (let i = 1; i < G.w.n; i++) {
      if ((G.meta[i]?.deg ?? 0) > (G.meta[k]?.deg ?? 0)) k = i;
    }
    const cv = document.querySelector(".gstage canvas");
    if (!cv) return;
    const x = b.left + G.sx[k];
    const y = b.top + G.sy[k];
    cv.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
    cv.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
  });
  await page.waitForSelector(".gbench .gcard");
  await page.waitForSelector(".gmeter:not([hidden])");
}

async function apriModificaApp(page) {
  await page.click('.gsec[data-gsec="strumenti"] .gsec-h');
  await page.waitForSelector('.gsec[data-gsec="strumenti"] .tool-c');
  const pt = await page.evaluate(() => {
    const snap = window.bench?.grafo?.snapshot?.();
    return snap?.hub ? { x: snap.hub.x, y: snap.hub.y } : null;
  });
  if (pt) {
    await page.mouse.click(pt.x, pt.y);
  }
  await page.waitForSelector(".gbench .gcard");
  await page.waitForSelector(".gmeter:not([hidden])");
}

async function apriLocalePrototipo(page) {
  await page.evaluate(() => {
    window.__fub.show("mostra");
  });
  const rightPane = page.locator("#right-pane");
  if (!(await rightPane.isVisible())) {
    await page.click('#topbar [data-act="inspector"]');
    await rightPane.waitFor({ state: "visible" });
  }
  await page.click('#right-pane .mtab[aria-label="Grafo"]');
  await page.waitForSelector("#right-pane .lgv .lgv-n");
  await page.waitForSelector("#right-pane .lgv-foot");
}

async function apriStradaLocalePrototipo(page) {
  await apriLocalePrototipo(page);
  await page.evaluate(() => {
    window.__fub.show("barche");
  });
  await page.evaluate(() => {
    window.__fub.gpSet("barche", "riunione");
  });
  await page.waitForSelector("#right-pane .lgv-path:not([hidden]) .lgv-show:not([hidden])");
}

async function apriStradaLocaleApp(page) {
  const usedProbe = await page.evaluate(async () => {
    if (window.bench?.grafo?.selectPath) {
      await window.bench.grafo.selectPath(
        "Progetti/Mostra/Opere/Le barche.md",
        "Riunioni/Riunione del 4 novembre.md",
      );
      return true;
    }
    return false;
  });
  if (!usedProbe) {
    await page.locator('#right-pane .lgv .lgv-n[data-lgv-id="Riunioni/Riunione del 4 novembre.md"]').click({
      modifiers: ["Shift"],
    });
  }
  await page.waitForSelector("#right-pane .lgv-path:not([hidden]) .lgv-show:not([hidden])");
}

async function apriStradaPrototipo(page) {
  await apriGrafoPrototipo(page);
  await page.evaluate(() => {
    window.__fub.gpSet("barche", "riunione", { show: true });
  });
  await page.waitForSelector(".gp-pill");
}

export const VISTE = {
  esplora: {
    stati: TUTTI,
    prototipo: { prepara: apriGrafoPrototipo },
    app: { scena: "grafo-esplora" },
  },
  modifica: {
    stati: TUTTI,
    prototipo: { prepara: apriModificaPrototipo },
    app: { scena: "grafo-modifica", prepara: apriModificaApp },
  },
  locale: {
    stati: TUTTI,
    prototipo: { prepara: apriLocalePrototipo },
    app: { scena: "grafo-locale" },
  },
  strada: {
    stati: TUTTI,
    prototipo: { prepara: apriStradaPrototipo },
    app: { scena: "grafo-strada" },
  },
  "strada-locale": {
    stati: TUTTI,
    prototipo: { prepara: apriStradaLocalePrototipo },
    app: { scena: "grafo-locale", prepara: apriStradaLocaleApp },
  },
};

export const PEZZI = [
  // ── Esplora ──
  {
    id: "grafo.barra",
    vista: "esplora",
    prototipo: ".gbar",
    app: ".gbar",
    proprieta: [
      "height",
      "display",
      "align-items",
      "gap",
      "padding-left",
      "padding-right",
      "background-color",
      "border-bottom-color",
    ],
  },
  {
    id: "grafo.segmenti",
    vista: "esplora",
    prototipo: ".gbar .segm",
    app: ".gbar .segm",
    proprieta: [
      "height",
      "display",
      "align-items",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-radius",
      "background-color",
    ],
  },
  {
    id: "grafo.segmenti-cursore",
    vista: "esplora",
    prototipo: ".gbar .segm > .thumb",
    app: ".gbar .segm > .thumb",
    proprieta: ["border-radius", "background-color", "box-shadow"],
  },
  {
    id: "grafo.pulsante",
    vista: "esplora",
    prototipo: ".gbar .gb",
    app: ".gbar .gb",
    proprieta: ["height", "display", "align-items", "gap", "border-radius", "color", "font-size", "font-weight"],
  },
  {
    id: "grafo.filtro",
    vista: "esplora",
    stati: LARGHI,
    prototipo: ".gbar .gfilter",
    app: ".gbar .gfilter",
    proprieta: ["height", "display", "align-items", "gap", "padding-left", "padding-right", "border-radius", "background-color"],
  },
  {
    id: "grafo.legenda",
    vista: "esplora",
    prototipo: ".glegend",
    app: ".glegend",
    proprieta: [
      "display",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-radius",
      "background-color",
      "box-shadow",
    ],
  },
  {
    id: "grafo.legenda-voce",
    vista: "esplora",
    prototipo: ".glegend button",
    app: ".glegend button",
    proprieta: [
      "display",
      "align-items",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-radius",
      "font-size",
      "color",
    ],
  },
  {
    id: "grafo.palco",
    vista: "esplora",
    prototipo: ".gstage",
    app: ".gstage",
    proprieta: ["overflow-x", "overflow-y", "background-color"],
  },
  {
    id: "grafo.stato-conto",
    vista: "esplora",
    stati: LARGHI,
    prototipo: "footer.pane-status .status-words",
    app: "footer.pane-status .status-words",
    proprieta: ["font-size", "font-variant-numeric", "color", "white-space"],
  },
  // ── Modifica ──
  {
    id: "grafo.plancia",
    vista: "modifica",
    prototipo: ".gbench",
    app: ".gbench",
    proprieta: ["display", "flex-direction", "background-color", "border-left-color", "color", "font-size"],
  },
  {
    id: "grafo.plancia-testa",
    vista: "modifica",
    prototipo: ".deck-h",
    app: ".deck-h",
    proprieta: [
      "display",
      "align-items",
      "justify-content",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-bottom-color",
    ],
  },
  {
    id: "grafo.plancia-stato",
    vista: "modifica",
    prototipo: ".deck-state",
    app: ".deck-state",
    proprieta: ["display", "align-items", "gap", "font-size", "color"],
  },
  {
    id: "grafo.preset",
    vista: "modifica",
    prototipo: '.pers-c[aria-checked="false"]',
    app: '.pers-c[aria-checked="false"]',
    proprieta: [
      "display",
      "flex-direction",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-radius",
      "background-color",
      "box-shadow",
    ],
  },
  {
    id: "grafo.preset-attivo",
    vista: "modifica",
    prototipo: '.pers-c[aria-checked="true"]',
    app: '.pers-c[aria-checked="true"]',
    proprieta: ["border-radius", "background-color", "box-shadow"],
  },
  {
    id: "grafo.manopola-grande",
    vista: "modifica",
    prototipo: ".knob.big",
    app: ".knob.big",
    proprieta: ["display", "gap"],
  },
  {
    id: "grafo.manopola",
    vista: "modifica",
    prototipo: ".gsec-b .knob",
    app: ".gsec-b .knob",
    proprieta: ["display", "gap"],
  },
  {
    id: "grafo.sezione-testa",
    vista: "modifica",
    prototipo: ".gsec-h",
    app: ".gsec-h",
    proprieta: [
      "display",
      "align-items",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "font-size",
      "font-weight",
      "color",
    ],
  },
  {
    id: "grafo.stile",
    vista: "modifica",
    prototipo: ".style-c",
    app: ".style-c",
    proprieta: [
      "display",
      "flex-direction",
      "align-items",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-radius",
      "background-color",
      "box-shadow",
    ],
  },
  {
    id: "grafo.strumento",
    vista: "modifica",
    prototipo: ".tool-c",
    app: ".tool-c",
    proprieta: [
      "display",
      "align-items",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-radius",
      "background-color",
      "box-shadow",
    ],
  },
  {
    id: "grafo.tempo",
    vista: "modifica",
    prototipo: ".gb-time",
    app: ".gb-time",
    proprieta: [
      "display",
      "align-items",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-top-color",
    ],
  },
  {
    id: "grafo.piede",
    vista: "modifica",
    prototipo: ".gb-foot",
    app: ".gb-foot",
    proprieta: [
      "display",
      "align-items",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-top-color",
    ],
  },
  {
    id: "grafo.bottone",
    vista: "modifica",
    prototipo: ".gb-foot .gbtn",
    app: ".gb-foot .gbtn",
    proprieta: ["height", "display", "align-items", "gap", "padding-left", "padding-right", "border-radius", "font-size", "color"],
  },
  {
    id: "grafo.misura",
    vista: "modifica",
    prototipo: ".gmeter",
    app: ".gmeter",
    proprieta: [
      "display",
      "align-items",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-radius",
      "background-color",
      "box-shadow",
      "font-size",
      "font-variant-numeric",
      "color",
    ],
  },
  {
    id: "grafo.scheda",
    vista: "modifica",
    prototipo: ".gcard",
    app: ".gcard",
    proprieta: [
      "display",
      "flex-direction",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-radius",
      "background-color",
      "box-shadow",
    ],
  },

  // ── Grafo locale ──
  {
    id: "grafo.locale",
    vista: "locale",
    prototipo: ".lgv",
    app: ".lgv",
    proprieta: ["display", "flex-direction"],
  },
  {
    id: "grafo.locale-comandi",
    vista: "locale",
    prototipo: ".lgv-ctl",
    app: ".lgv-ctl",
    proprieta: ["display", "flex-direction", "gap", "padding-top", "padding-right", "padding-bottom", "padding-left"],
  },
  {
    id: "grafo.locale-riga",
    vista: "locale",
    prototipo: ".lgv-r",
    app: ".lgv-r",
    proprieta: ["display", "align-items", "justify-content", "gap"],
  },
  {
    id: "grafo.locale-palco",
    vista: "locale",
    prototipo: ".lgv-stage",
    app: ".lgv-stage",
    proprieta: ["overflow-x", "overflow-y"],
  },
  {
    id: "grafo.locale-piede",
    vista: "locale",
    prototipo: ".lgv-foot",
    app: ".lgv-foot",
    proprieta: [
      "display",
      "align-items",
      "justify-content",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-top-color",
    ],
  },
  {
    id: "grafo.locale-frase",
    vista: "locale",
    prototipo: ".lgv-say",
    app: ".lgv-say",
    proprieta: ["font-size", "color", "white-space", "overflow-x", "text-overflow"],
  },
  {
    id: "grafo.locale-strada-btn",
    vista: "locale",
    prototipo: ".lgv-go",
    app: ".lgv-go",
    proprieta: ["height", "display", "align-items", "gap", "padding-left", "padding-right", "border-radius", "font-size", "color"],
  },

  // ── Strada più corta ──
  {
    id: "grafo.strada-pillola",
    vista: "strada",
    prototipo: ".gp-pill",
    app: ".gp-pill",
    proprieta: [
      "display",
      "align-items",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-radius",
      "background-color",
      "box-shadow",
      "font-size",
      "color",
    ],
  },
  {
    id: "grafo.strada-titolo",
    vista: "strada",
    prototipo: ".gp-t",
    app: ".gp-t",
    proprieta: ["font-weight", "white-space", "overflow-x", "text-overflow"],
  },
  {
    id: "grafo.strada-passi",
    vista: "strada",
    prototipo: ".gp-n",
    app: ".gp-n",
    proprieta: ["font-size", "font-variant-numeric", "color", "white-space"],
  },
  {
    id: "grafo.metro-riquadro",
    vista: "strada-locale",
    prototipo: ".lgv-path",
    app: ".lgv-path",
    proprieta: ["display", "flex-direction", "gap", "padding-top", "padding-right", "padding-bottom", "padding-left"],
  },
  {
    id: "grafo.metro-testa",
    vista: "strada-locale",
    prototipo: ".lgv-ph",
    app: ".lgv-ph",
    proprieta: ["display", "align-items", "justify-content", "gap", "font-size", "color"],
  },
  {
    id: "grafo.metro-linea",
    vista: "strada-locale",
    prototipo: ".lgv-metro",
    app: ".lgv-metro",
    proprieta: ["display", "flex-direction", "margin-top", "margin-bottom", "padding-left"],
  },
  {
    id: "grafo.metro-stazione",
    vista: "strada-locale",
    prototipo: ".lgv-st",
    app: ".lgv-st",
    proprieta: ["display", "align-items", "gap"],
  },
  {
    id: "grafo.metro-punto",
    vista: "strada-locale",
    prototipo: ".lgv-dot",
    app: ".lgv-dot",
    proprieta: ["width", "height", "border-radius"],
  },
  {
    id: "grafo.metro-verso",
    vista: "strada-locale",
    prototipo: ".lgv-hop",
    app: ".lgv-hop",
    proprieta: ["font-size", "color"],
  },
  {
    id: "grafo.metro-mostra",
    vista: "strada-locale",
    prototipo: ".lgv-show",
    app: ".lgv-show",
    proprieta: ["display", "align-items", "justify-content", "gap", "height", "border-radius", "font-size", "font-weight", "color"],
  },
];

export const ANIMAZIONI = [
  /// Apertura della plancia «Modifica»: molla `wide` (+28 px → 0, opacità 0 → 1).
  {
    id: "grafo.plancia.apre",
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apriGrafoPrototipo(page);
      },
      gesto: async (page) => {
        await page.evaluate(() => {
          window.__fub.graphMode("modifica");
        });
      },
      attende: ".gbench:not([hidden])",
    },
    app: {
      scena: "grafo-esplora",
      prepara: async (page) => {
        await page.mouse.move(0, 0);
      },
      gesto: async (page) => {
        await page.click(".pane.focus .mode-btn");
        await page.waitForSelector('#context-menu [role="menuitemradio"]');
        await page.locator('#context-menu [role="menuitemradio"]').nth(1).click();
      },
      attende: ".gbench:not([hidden])",
    },
    elementi: [
      {
        id: "plancia",
        prototipo: ".gbench",
        app: ".gbench",
        proprieta: ["geometria", "opacity"],
      },
    ],
  },
  /// Apertura di una sezione delle regolazioni avanzate: `enter(body, -6)`.
  {
    id: "grafo.sezione.apre",
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apriGrafoPrototipo(page);
        await page.evaluate(() => {
          window.__fub.graphMode("modifica");
        });
        await page.waitForSelector(".gbench:not([hidden])");
        await page.click('.gbench [data-gact="adv"]');
        await page.waitForSelector('.gsec[data-gsec="nodi"] .gsec-h');
      },
      gesto: async (page) => {
        await page.click('.gsec[data-gsec="nodi"] .gsec-h');
      },
      attende: '.gsec[data-gsec="nodi"] .gsec-b',
    },
    app: {
      scena: "grafo-modifica",
      prepara: async (page) => {
        await page.click('.gsec[data-gsec="nodi"] .gsec-h');
        await page.waitForSelector('.gsec[data-gsec="nodi"] .gsec-b', { state: "detached" });
      },
      gesto: async (page) => {
        await page.click('.gsec[data-gsec="nodi"] .gsec-h');
      },
      attende: '.gsec[data-gsec="nodi"] .gsec-b',
    },
    elementi: [
      {
        id: "corpo",
        prototipo: '.gsec[data-gsec="nodi"] .gsec-b',
        app: '.gsec[data-gsec="nodi"] .gsec-b',
        proprieta: ["geometria", "opacity"],
      },
    ],
  },
  /// Planata del cursore `.segm > .thumb` sul selettore di profondità del grafo locale.
  {
    id: "grafo.locale.segmento",
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apriLocalePrototipo(page);
      },
      gesto: async (page) => {
        await page.click('.lgv-depth button[data-v="2"]');
      },
      attende: ".lgv-depth > .thumb",
    },
    app: {
      scena: "grafo-locale",
      prepara: async () => {},
      gesto: async (page) => {
        await page.click('.lgv-depth button[data-v="2"]');
      },
      attende: ".lgv-depth > .thumb",
    },
    elementi: [
      {
        id: "cursore",
        prototipo: ".lgv-depth > .thumb",
        app: ".lgv-depth > .thumb",
        proprieta: ["geometria"],
      },
    ],
  },
];

export const DA_COPRIRE = [
  {
    id: "grafo.stato-modo",
    prototipo: "footer.pane-status .status-item--button",
    app: ".pane.focus .mode-btn",
    escluso: "la modalità sta sulla testata del foglio, come nel simulatore",
    perche:
      "il prototipo del grafo (piano/cornice-grafo) mette la modalità nella riga in fondo; il simulatore, più recente e approvato, la mette sulla testata del foglio, ed è lì che sta l'app: i due pezzi non si confrontano più",
  },
];
export const DA_COPRIRE_ANIMAZIONI = [];
