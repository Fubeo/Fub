// La mappa di conformità e animazioni della campanella e degli avvisi volanti
// (`piano/cornice-finestra`, T13): pulsante `.status-notice` a riposo (`data-n="0"`),
// con anello indeterminato (`data-at="ind"`), e avviso volante `.toast-f`.
import { STATI, TRADUZIONE, TRADUZIONI, TUTTI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-avvisi");
export { STATI, TRADUZIONE, TRADUZIONI };

async function azzeraCampanellaPrototipo(page) {
  await page.evaluate(() => {
    const b = document.querySelector(".status-notice");
    if (!b) return;
    b.dataset.n = "0";
    b.removeAttribute("data-at");
    b.querySelector(".at-dot")?.remove();
  });
}

export const VISTE = {
  /// La campanella a riposo (nessun avviso non letto, opacity 0.62).
  campanella: {
    stati: TUTTI,
    prototipo: { prepara: azzeraCampanellaPrototipo },
    app: { scena: "startup" },
  },
};

export const PEZZI = [
  {
    id: "avvisi.campanella",
    vista: "campanella",
    prototipo: ".status-notice",
    app: "#notify-button.status-notice",
    proprieta: ["width", "height", "border-radius", "opacity"],
  },
];

export const ANIMAZIONI = [
  {
    id: "avvisi.campanella.hover",
    stati: ["chiaro-1100", "scuro-1100"],
    prototipo: {
      prepara: async (page) => {
        await azzeraCampanellaPrototipo(page);
        await page.mouse.move(0, 0);
      },
      gesto: async (page) => {
        await page.hover(".status-notice");
      },
      attende: ".status-notice",
    },
    app: {
      scena: "startup",
      prepara: async (page) => {
        await page.mouse.move(0, 0);
      },
      gesto: async (page) => {
        await page.hover("#notify-button.status-notice");
      },
      attende: "#notify-button.status-notice",
    },
    elementi: [
      {
        id: "campanella",
        prototipo: ".status-notice",
        app: "#notify-button.status-notice",
        proprieta: ["opacity"],
      },
    ],
  },
];

export const DA_COPRIRE = [];
