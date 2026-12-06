// La mappa di conformità della scheda dei workspace nel lanciatore
// (`piano/cornice-finestra`, T17): `.wsv-cur`, `.wsv-card`, `.wsv-map`,
// `.wsv-p`, `.wsv-p[data-on]`, `.wsv-h`, `.wsv-l`.
import { STATI, TRADUZIONE, TRADUZIONI, TUTTI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-workspace");
export { STATI, TRADUZIONE, TRADUZIONI };

async function montaWorkspacePrototipo(page) {
  await page.evaluate(() => {
    const app = document.querySelector(".app") || document.body;
    const host = document.createElement("div");
    host.className = "win-k";
    host.style.cssText = "position:fixed;left:40px;top:40px;width:300px;z-index:99;display:block;";
    host.innerHTML =
      '<div class="k-i" style="display:flex"><span class="wsv-cur">corrente</span></div>' +
      '<div class="wsv-card"><div class="wsv-map">' +
      '<div class="wsv-p" data-on style="left:0;top:0;width:50%;height:100%"><div class="wsv-h"><span class="wsv-n">Mostra</span></div><i class="wsv-l"></i><i class="wsv-l s"></i></div>' +
      '<div class="wsv-p" style="left:50%;top:0;width:50%;height:100%"><div class="wsv-h"><span class="wsv-n">Appunti</span></div><i class="wsv-l"></i></div>' +
      '</div></div>';
    app.append(host);
  });
  await page.waitForSelector(".wsv-card");
}

async function montaWorkspaceApp(page) {
  await page.evaluate(() => {
    const app = document.getElementById("app") || document.body;
    if (app.querySelector(".wsv-card")) return;
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:40px;top:40px;width:300px;z-index:99;";
    host.innerHTML =
      '<span class="wsv-cur">corrente</span>' +
      '<div class="wsv-card"><div class="wsv-map">' +
      '<div class="wsv-p" data-on style="left:0;top:0;width:50%;height:100%"><div class="wsv-h"><span class="wsv-n">Mostra</span></div><i class="wsv-l"></i><i class="wsv-l s"></i></div>' +
      '<div class="wsv-p" style="left:50%;top:0;width:50%;height:100%"><div class="wsv-h"><span class="wsv-n">Appunti</span></div><i class="wsv-l"></i></div>' +
      '</div></div>';
    app.append(host);
  });
  await page.waitForSelector(".wsv-card");
}

export const VISTE = {
  workspace: {
    stati: TUTTI,
    prototipo: { prepara: montaWorkspacePrototipo },
    app: { scena: "startup", prepara: montaWorkspaceApp },
  },
};

export const PEZZI = [
  {
    id: "workspace.badge",
    vista: "workspace",
    prototipo: ".wsv-cur",
    app: ".wsv-cur",
    proprieta: ["padding-top", "padding-right", "padding-bottom", "padding-left", "border-radius", "font-size", "font-weight"],
  },
  {
    id: "workspace.mappa",
    vista: "workspace",
    prototipo: ".wsv-map",
    app: ".wsv-map",
    proprieta: ["border-radius"],
  },
  {
    id: "workspace.riquadro",
    vista: "workspace",
    prototipo: ".wsv-p:not([data-on])",
    app: ".wsv-p:not([data-on])",
    proprieta: ["gap", "padding-top", "padding-right", "padding-bottom", "padding-left", "border-radius", "background-color"],
  },
  {
    id: "workspace.riquadro-attivo",
    vista: "workspace",
    prototipo: ".wsv-p[data-on]",
    app: ".wsv-p[data-on]",
    proprieta: ["border-radius", "background-color"],
  },
  {
    id: "workspace.testata",
    vista: "workspace",
    prototipo: ".wsv-p[data-on] .wsv-h",
    app: ".wsv-p[data-on] .wsv-h",
    proprieta: ["gap", "margin-bottom", "font-size", "font-weight"],
  },
  {
    id: "workspace.riga",
    vista: "workspace",
    prototipo: ".wsv-l:not(.s)",
    app: ".wsv-l:not(.s)",
    proprieta: ["height", "border-radius"],
  },
];

export const DA_COPRIRE = [];
