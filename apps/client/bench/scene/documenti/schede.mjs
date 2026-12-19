// Le scene delle miniature dei documenti (piano `piano/cornice-office`, T23):
// una nota con tre schede di documento a riposo, con l'editor nuovo acceso
// (`?documenti=wordcraft`): la lettera e il verbale con la prima pagina
// dipinta, il preventivo rotto con l'avviso. Il computer soltanto: la parte
// del telefono aspetta l'interfaccia nuova del telefono (scelta temporanea del
// manutentore). La mappa `conformita/documenti/schede.mjs` confronta la
// miniatura su `documenti-schede`. Un pezzo di `scene/shell-documenti.mjs`.
import { drawWholeLive, openLive } from "../gesti-scrittura.mjs";

const CARDS = '.pane.focus .pane-editor .live-card[data-card-kind="document"]';

/// Le schede di documento della nota, con la miniatura o l'avviso.
async function thumbsReady(page) {
  await openLive(page, [], "top");
  await drawWholeLive(page);
  await page.waitForFunction(
    (selector) => {
      const all = [...document.querySelectorAll(selector)];
      return (
        all.length === 3 &&
        all.every((card) => {
          const th = card.querySelector(".dx-th");
          if (th === null) return false;
          const img = th.querySelector("img");
          return th.hasAttribute("data-broken") || (img !== null && img.complete && img.naturalWidth > 0);
        })
      );
    },
    CARDS,
    { timeout: 30_000 },
  );
}

export const SCENE = [
  {
    id: "documenti-schede",
    title: "Documenti: le schede a riposo con la miniatura della prima pagina; un documento rotto con l'avviso",
    query: "live=schede-documenti&documento=lettera&documenti=wordcraft",
    prepare: thumbsReady,
  },
  {
    id: "documenti-schede-stretta",
    title: "Documenti: le miniature nella finestra minima, 800 px",
    query: "live=schede-documenti&documento=lettera&documenti=wordcraft",
    viewport: { width: 800, height: 800 },
    prepare: thumbsReady,
  },
];
