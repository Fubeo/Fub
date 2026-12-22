// La shell: il margine a riquadri, sul computer (barra destra).
// Un pezzo di `bench/scene.mjs`, che le monta dentro `onPage("shell", …)`.
import { openDrawing } from "./gesti-disegno.mjs";
import { openNote } from "./gesti-scrittura.mjs";

const NOTE = "Guida/Sintassi di Fub.md";

/// Apre la scheda di un riquadro dalla porta che usa l'app.
async function showBox(page, viewId) {
  const found = await page.evaluate(async (id) => {
    const { selectInspectorTab } = await import("/src/ui/views.ts");
    return selectInspectorTab(id);
  }, viewId);
  if (!found) throw new Error(`il margine non ha il riquadro «${viewId}»`);
}

/// Aspetta che i riquadri chiesti si vedano, col contenuto disegnato.
async function boxesAre(page, ...ids) {
  for (const id of ids) {
    await page.waitForSelector(`#right-pane .box[data-box="${id}"]:not([hidden]) > .box-b > *`);
  }
  await page.mouse.move(0, 0);
}

export const S_MARGINE = [
  {
    id: "margine-nota",
    title: "Il margine: Struttura e Cronologia di una nota, una sopra l'altra",
    prepare: async (page) => {
      await openNote(page, NOTE);
      await boxesAre(page, "outline", "history");
    },
  },
  {
    id: "margine-vault",
    title: "Il margine: la scheda Agenda del Vault, Calendario e Compiti",
    query: "ispettore=pieno",
    prepare: async (page) => {
      await openNote(page, NOTE);
      await showBox(page, "calendar");
      await boxesAre(page, "calendar", "tasks");
    },
  },
  {
    id: "margine-vuoto",
    title: "Il margine senza un file a fuoco",
    prepare: async (page) => {
      const close = page
        .locator('.pane.focus .pane-head [data-act="pane-close"]:not([disabled]), .pane.focus .tab-close')
        .filter({ visible: true });
      while ((await close.count()) > 0) await close.first().click();
      await page.waitForSelector("#right-pane #stack-empty:not([hidden])");
      await page.mouse.move(0, 0);
    },
  },
  {
    // Senza il Completo le Risorse non ci sono: la scheda tiene il loro posto
    // e mostra le altre.
    id: "margine-disegno",
    title: "Il margine: Livelli, Design e Cronologia di un disegno",
    query: "connectors=6",
    prepare: async (page) => {
      await openDrawing(page);
      await boxesAre(page, "draw.layers", "draw.design", "draw.history");
    },
  },
];
