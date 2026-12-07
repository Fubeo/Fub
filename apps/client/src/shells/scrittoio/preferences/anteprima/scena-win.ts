// La scena `win`: la finestra in miniatura per le pagine Tema, Colore e Spazio (T9).
import { registerScene, type PreviewValues } from "./scene";

function buildWin(): HTMLElement {
  const root = document.createElement("div");
  root.className = "pw-win";
  root.setAttribute("aria-hidden", "true");

  const rail = document.createElement("div");
  rail.className = "pw-rail";
  for (let i = 0; i < 4; i++) {
    const dot = document.createElement("span");
    dot.className = i === 0 ? "pw-dot pw-dot--on" : "pw-dot";
    rail.append(dot);
  }

  const side = document.createElement("div");
  side.className = "pw-side";
  for (let i = 0; i < 5; i++) {
    const line = document.createElement("span");
    line.className = i === 1 ? "pw-row pw-row--on" : "pw-row";
    side.append(line);
  }

  const sheet = document.createElement("div");
  sheet.className = "pw-sheet";
  const head = document.createElement("div");
  head.className = "pw-head";
  const body = document.createElement("div");
  body.className = "pw-body";
  for (let i = 0; i < 4; i++) {
    const ln = document.createElement("span");
    ln.className = i === 0 ? "pw-line pw-line--h" : "pw-line";
    body.append(ln);
  }
  const tray = document.createElement("div");
  tray.className = "pw-tray";
  sheet.append(head, body, tray);

  root.append(rail, side, sheet);
  return root;
}

function paintWin(root: HTMLElement, values: PreviewValues): void {
  const density = String(values["appearance.density"] ?? "comfortable");
  const bars = String(values["appearance.bars"] ?? "light");
  const accent = values["appearance.accent"];
  root.dataset.density = density;
  root.dataset.bars = bars;
  if (typeof accent === "number" && Number.isFinite(accent)) {
    root.style.setProperty("--pv-hue", String(accent));
  } else {
    root.style.removeProperty("--pv-hue");
  }
}

export function registerWinScene(): void {
  registerScene({
    id: "win",
    render: buildWin,
    paint: paintWin,
  });
}

registerWinScene();
