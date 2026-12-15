// La mappa di conformità della riga di stato del riquadro
// (`piano/cornice-finestra`, T11): `footer.pane-status`, `.status-hints`,
// `.status-hints kbd`, `.cap-r`, `.status-focus-exit`. Percorso e
// salvataggio (`.cap-l`) non ci sono più: il simulatore li spegne sotto il
// foglio (`frame.css` 178) e l'app fa lo stesso; stanno nella testata.
import { STATI, TRADUZIONE, TRADUZIONI, TUTTI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-stato");
export { STATI, TRADUZIONE, TRADUZIONI };

async function mostraRigaPrototipo(page) {
  await page.evaluate(() => {
    const f = document.querySelector("footer.pane-status");
    if (!f) return;
    f.dataset.fit = "row";
    const capL = f.querySelector(".cap-l");
    if (capL) capL.style.display = "inline-flex";
    const hints = f.querySelector(".status-hints");
    if (hints && !hints.querySelector("kbd")) {
      hints.innerHTML = "<kbd>/</kbd> inserisce un blocco";
    }
    const exit = f.querySelector(".status-focus-exit");
    if (exit) exit.hidden = false;
  });
}

async function mostraRigaApp(page) {
  await page.evaluate(async () => {
    const f = document.querySelector("footer.pane-status");
    if (!f) return;
    const hints = f.querySelector(".status-hints");
    if (hints && !hints.querySelector("kbd")) {
      hints.hidden = false;
      hints.innerHTML = '<span class="status-hints-item"><kbd class="status-hints-key">/</kbd> <span class="status-hints-say">inserisce un blocco</span></span>';
    }
    // La riga ricalcola se stessa quando i suggerimenti cambiano (un
    // osservatore, dopo questo script): si aspetta che lo faccia, poi la si
    // accende come il `prepara` del prototipo.
    await new Promise((fatto) => requestAnimationFrame(() => requestAnimationFrame(fatto)));
    f.dataset.fit = "row";
    const exit = f.querySelector(".status-focus-exit");
    if (exit) exit.hidden = false;
  });
}

export const VISTE = {
  stato: {
    stati: TUTTI,
    prototipo: { prepara: mostraRigaPrototipo },
    // I suggerimenti sono spenti di serie, come nel simulatore: la riga
    // accesa davvero è quella della scena coi suggerimenti accesi
    // (`suggerimenti=1`), non una riga riscritta a mano che la riga stessa
    // ridisegna spenta al primo cambiamento.
    app: { scena: "riga-dei-suggerimenti", prepara: mostraRigaApp },
  },
};

export const PEZZI = [
  {
    id: "stato.riga",
    vista: "stato",
    prototipo: "footer.pane-status",
    app: "footer.pane-status",
    proprieta: [
      "height",
      "display",
      "align-items",
      "gap",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "color",
      "font-size",
      "font-variant-numeric",
      "white-space",
    ],
  },
  {
    id: "stato.suggerimenti",
    vista: "stato",
    prototipo: "footer.pane-status .status-hints",
    app: "footer.pane-status .status-hints",
    proprieta: ["flex-grow", "text-align", "overflow-x", "text-overflow"],
  },
  {
    id: "stato.tasto",
    vista: "stato",
    prototipo: "footer.pane-status .status-hints kbd",
    app: "footer.pane-status .status-hints kbd",
    proprieta: [
      "font-size",
      "font-weight",
      "line-height",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "border-radius",
      "background-color",
      "box-shadow",
      "color",
      "white-space",
    ],
  },
  {
    id: "stato.lato-destro",
    vista: "stato",
    prototipo: "footer.pane-status .cap-r",
    app: "footer.pane-status .cap-r",
    proprieta: ["display", "align-items", "gap"],
  },
  {
    id: "stato.esci-concentrazione",
    vista: "stato",
    prototipo: "footer.pane-status .status-focus-exit",
    app: "footer.pane-status .status-focus-exit",
    proprieta: ["background-color", "color", "font-weight"],
  },
];

export const DA_COPRIRE = [];
