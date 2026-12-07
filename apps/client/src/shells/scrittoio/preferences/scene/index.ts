// Le 7 scene aggiuntive dell'anteprima dal vivo (`piano/cornice-impostazioni`, T12):
// `foglio`, `scrittura`, `formula`, `griglia`, `vault`, `data`, `firma`.
import { registerScene, type PreviewValues } from "../anteprima/scene";

function simpleScene(
  id: string,
  cls: string,
  lines: number,
  paint?: (root: HTMLElement, values: PreviewValues) => void,
): void {
  registerScene({
    id,
    render: () => {
      const root = document.createElement("div");
      root.className = `pv-scene ${cls}`;
      root.dataset.scene = id;
      root.setAttribute("aria-hidden", "true");
      for (let i = 0; i < lines; i++) {
        const ln = document.createElement("span");
        ln.className = i === 0 ? "pw-line pw-line--h" : "pw-line";
        root.append(ln);
      }
      return root;
    },
    paint: paint ?? (() => {}),
  });
}

export function registerAllExtraScenes(): void {
  simpleScene("foglio", "pv-scene--foglio", 5, (root, values) => {
    const body = values["appearance.body"];
    if (typeof body === "number") root.style.setProperty("--pv-size", `${body}px`);
  });
  simpleScene("scrittura", "pv-scene--scrittura", 4, (root, values) => {
    root.dataset.wrap = String(values["editor.line-wrap"] ?? true);
    root.dataset.spell = String(values["editor.spellcheck"] ?? true);
  });
  simpleScene("formula", "pv-scene--formula", 3);
  simpleScene("griglia", "pv-scene--griglia", 4);
  simpleScene("vault", "pv-scene--vault", 4);
  simpleScene("data", "pv-scene--data", 2);
  simpleScene("firma", "pv-scene--firma", 3);
}

registerAllExtraScenes();
