// La scena `win`: Fub intero, per luce, tinta, barre, spazio e ciò che si vede;
// `cam` stringe sull'angolo del foglio per le voci del tema (simulatore,
// `PV_SCENES.win`).
import { pwHTML, pwPaint } from "./finestrina";
import { fromHtml, registerScene } from "./scene";

registerScene({
  id: "win",
  render: () => fromHtml(`<div class="pv-sc sc-win">${pwHTML()}</div>`),
  paint: (root, { get, item }) => {
    const win = root.querySelector<HTMLElement>(".pw");
    if (!win) return;
    pwPaint(win, get);
    win.dataset.cam = item?.cam ?? "";
  },
});
