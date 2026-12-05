// La mappa di conformità della posa dei riquadri (`piano/cornice-finestra`, T15):
// l'anteprima `.dz-prev` e il cartellino `.dz-tag` + `.dz-tag > em`.
import { STATI, TRADUZIONE, TRADUZIONI, TUTTI, prototipo } from "./cornice/comuni.mjs";

export const PROTOTIPO = prototipo("cornice-posa");
export { STATI, TRADUZIONE, TRADUZIONI };

async function montaPosaPrototipo(page) {
  await page.evaluate(() => {
    const lay = document.getElementById("lay") || document.body;
    const app = document.querySelector(".app") || document.body;
    if (!lay.querySelector(".dz-prev")) {
      const prev = document.createElement("div");
      prev.className = "dz-prev";
      prev.style.cssText = "left:20px;top:40px;width:240px;height:180px;";
      lay.append(prev);
    }
    if (!app.querySelector(".dz-tag")) {
      const tag = document.createElement("div");
      tag.className = "dz-tag";
      tag.innerHTML = "<span>Mostra</span><em>Scambia i due riquadri</em>";
      tag.style.transform = "translate(40px, 60px)";
      app.append(tag);
    }
  });
}

async function montaPosaApp(page) {
  await page.evaluate(() => {
    const panes = document.getElementById("panes") || document.body;
    const app = document.getElementById("app") || document.body;
    if (!panes.querySelector(".dz-prev")) {
      const prev = document.createElement("div");
      prev.className = "dz-prev";
      prev.style.cssText = "left:20px;top:40px;width:240px;height:180px;";
      panes.append(prev);
    }
    if (!app.querySelector(".dz-tag")) {
      const tag = document.createElement("div");
      tag.className = "dz-tag";
      tag.innerHTML = "<span>Mostra</span><em>Scambia i due riquadri</em>";
      tag.style.transform = "translate(40px, 60px)";
      app.append(tag);
    }
  });
}

export const VISTE = {
  posa: {
    stati: TUTTI,
    prototipo: { prepara: montaPosaPrototipo },
    app: { scena: "startup", prepara: montaPosaApp },
  },
};

export const PEZZI = [
  {
    id: "posa.anteprima",
    vista: "posa",
    prototipo: ".dz-prev",
    app: ".dz-prev",
    proprieta: ["border-radius", "background-color", "box-shadow", "pointer-events"],
  },
  {
    id: "posa.cartellino",
    vista: "posa",
    prototipo: ".dz-tag",
    app: ".dz-tag",
    proprieta: [
      "height",
      "padding-top",
      "padding-right",
      "padding-bottom",
      "padding-left",
      "gap",
      "border-radius",
      "background-color",
      "color",
      "font-size",
      "font-weight",
      "box-shadow",
      "white-space",
    ],
  },
  {
    id: "posa.azione",
    vista: "posa",
    prototipo: ".dz-tag > em",
    app: ".dz-tag > em",
    proprieta: ["font-style", "color", "margin-left", "padding-left", "box-shadow"],
  },
];

export const DA_COPRIRE = [];
