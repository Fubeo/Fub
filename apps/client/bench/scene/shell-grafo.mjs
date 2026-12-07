// La shell: le quattro scene del grafo della cornice (T22).
// Un pezzo di `bench/scene.mjs`, che le monta dentro `onPage("shell", …)`.
import { waitForGraphToSettle } from "./gesti-documenti.mjs";

async function openGraph(page) {
  const rightPane = page.locator("#right-pane");
  if (await rightPane.isVisible()) {
    await page.click("#toggle-inspector");
    await rightPane.waitFor({ state: "hidden" });
  }
  await page.click('#views-ribbon .rail-btn-main[data-panel="graph"]');
  await page.waitForSelector("canvas.graph-main");
  await page.waitForSelector(".gbar");
  await waitForGraphToSettle(page);
}

async function openLocalGraphTab(page) {
  await showLocalGraphBox(page);
  await page.waitForSelector("#right-pane .lgv .lgv-n");
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}

/// Apre il margine e la scheda col riquadro del grafo locale.
async function showLocalGraphBox(page) {
  const rightPane = page.locator("#right-pane");
  if (!(await rightPane.isVisible())) {
    await page.click("#toggle-inspector");
    await rightPane.waitFor({ state: "visible" });
  }
  const box = page.locator('#right-pane .box[data-box="graph.local"]');
  if (!(await box.isVisible())) {
    const tab = page.locator('#right-pane .mtab[data-mtab="n3"]');
    if ((await tab.count()) > 0 && (await tab.isVisible())) {
      await tab.click();
    } else if ((await tab.count()) > 0) {
      const name = await tab.getAttribute("aria-label");
      await page.click('#right-pane .mgroup[data-g="ctx"] .mmore');
      await page.getByRole("menuitem", { name, exact: true }).click();
    } else {
      await page.click('#right-pane .inspector-tab[data-view-id="graph.local"]');
    }
    await box.waitFor({ state: "visible" });
  }
}

export const S_GRAFO = [
  {
    id: "grafo-esplora",
    title: "Il grafo della cornice: vista Esplora",
    query: "grafo=cornice",
    prepare: async (page) => {
      await openGraph(page);
      await page.waitForSelector(".glegend button");
    },
  },
  {
    id: "grafo-modifica",
    title: "Il grafo della cornice: plancia Modifica con regolazioni avanzate",
    query: "grafo=cornice",
    prepare: async (page) => {
      await openGraph(page);
      await page.click("footer.pane-status .status-mode");
      await page.waitForSelector('#context-menu [role="menuitemradio"]');
      await page.locator('#context-menu [role="menuitemradio"]').nth(1).click();
      await page.waitForSelector(".gbench");
      await page.click('.gbench [data-gact="adv"]');
      await page.waitForSelector('.gsec[data-gsec="nodi"] .gsec-h');
      await page.click('.gsec[data-gsec="nodi"] .gsec-h');
      await page.waitForSelector('.gsec[data-gsec="nodi"] .gsec-b');
      await waitForGraphToSettle(page);
    },
  },
  {
    id: "grafo-locale",
    title: "Il grafo locale nel margine destro: anelli dei vicini",
    query: "grafo=locale&grafoVault=cornice",
    prepare: async (page) => {
      await openLocalGraphTab(page);
    },
  },
  {
    id: "grafo-strada",
    title: "La strada più corta nel grafo grande e nella linea di metro locale",
    query: "grafo=locale&grafoVault=cornice",
    prepare: async (page) => {
      await openLocalGraphTab(page);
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
      await page.waitForSelector("#right-pane .lgv-path:not([hidden]) .lgv-metro");
      await page.click("#right-pane .lgv-show");
      await page.waitForSelector("canvas.graph-main");
      await page.waitForSelector(".gp-pill");
      await waitForGraphToSettle(page);
      // Riporta il fuoco sul riquadro della nota affiancato così il margine
      // mostra `.lgv-metro` mentre il grafo grande affiancato mostra `.gp-pill`.
      const notePane = page.locator(".pane:has(.pane-editor)").first();
      if ((await notePane.count()) > 0) {
        // Il fuoco passa al riquadro della nota da tastiera, non con un
        // click: in alto a sinistra del riquadro ora c'è la sua testata (il
        // click aprirebbe il commutatore delle schede), e fino a 1100 px il margine è un
        // cassetto il cui velo prende il click. Scegliere un altro riquadro
        // chiude il cassetto; poi il margine torna (o resta) sulla scheda del
        // grafo locale: ogni riquadro ricorda la sua.
        const drawer = await page.isVisible("#inspector-scrim");
        await notePane.focus();
        if (drawer) await page.locator("#right-pane").waitFor({ state: "hidden" });
        await showLocalGraphBox(page);
        await page.waitForSelector("#right-pane .lgv-path:not([hidden]) .lgv-metro");
      }
      await page.waitForSelector(".gp-pill");
    },
  },
];
