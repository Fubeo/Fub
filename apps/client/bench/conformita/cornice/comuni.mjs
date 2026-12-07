// Parti comuni a tutte le mappe di conformità della cornice nuova
// (`piano/cornice-finestra` e piani derivati). Ogni mappa `mappa-cornice-<x>.mjs`
// importa `prototipo`, `STATI`, `TUTTI`, `TRADUZIONE` e `TRADUZIONI` da qui.

/// Il prototipo «Fub, la cornice nuova»: istantanea del 29/11/2026 su
/// `piano/cornice-finestra`. Le singole mappe usano `prototipo("cornice-<area>")`.
export const PROTOTIPO = {
  nome: "cornice-base",
  ramo: "piano/cornice-finestra",
  file: "PLAN-ui/fub-simulatore.html",
  radice: "#app",
  comandi: async (page, stato) => {
    // Nel simulatore `.piano { display: flex }` batte `[hidden]` dello stile
    // del browser e copre la pagina: nasconderlo lascia passare clic e hover.
    await page.evaluate(() => {
      const piano = document.getElementById("piano");
      if (piano?.hidden) piano.style.display = "none";
    });
    await page.click(`#luce [data-v="${stato.luce}"]`);
    await page.click(`#finestra [data-v="${stato.larghezza}"]`);
    await page.click('#passo [data-v="1"]');
    if (stato.moto === "ridotto") {
      await page.evaluate(() => {
        document.documentElement.classList.add("moto-ridotto");
        document.querySelectorAll(".win").forEach((el) => { el.dataset.motion = "ridotto"; });
      });
    }
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
  },
};

export function prototipo(nome) {
  return { ...PROTOTIPO, nome };
}

/// Gli stati della cornice: chiaro e scuro × finestra larga (1100) e stretta (760).
export const STATI = {
  "chiaro-1100": { luce: "light", prototipo: { luce: "light", larghezza: "1100" }, finestra: { width: 1100, height: 800 } },
  "scuro-1100": { luce: "dark", prototipo: { luce: "dark", larghezza: "1100" }, finestra: { width: 1100, height: 800 } },
  "chiaro-760": { luce: "light", prototipo: { luce: "light", larghezza: "760" }, finestra: { width: 760, height: 800 } },
  "scuro-760": { luce: "dark", prototipo: { luce: "dark", larghezza: "760" }, finestra: { width: 760, height: 800 } },
};

export const TUTTI = Object.keys(STATI);

/// La traduzione dei nomi del prototipo in quelli dell'app (tabella «Come leggere»
/// di `PLAN.md`). I token colore hanno già gli stessi nomi di `sheet-light.css`
/// e `sheet-dark.css`.
export const TRADUZIONE = {
  "--line": ["--border"],
  "--side-w": ["--sidebar-w"],
  "--insp-w": ["--inspector-w"],
  "--state": ["--duration-state"],
  "--f-mono": ["--font-mono"],
};

export const TRADUZIONI = {
  interfaccia: TRADUZIONE,
  documento: TRADUZIONE,
};

export const DIMENSIONI = ["width", "height"];
export const ALLINEAMENTO = ["display", "align-items", "justify-content"];
