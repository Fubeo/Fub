// Il riquadro dello zoom del foglio: quello comune della cornice
// (`kit/office-bar/zoom-box.ts`) con «Zoom selezione» e «100%».
//
// Porting di `xlZoomBox` (`PLAN-ui/src/xlsx-ops.js` 422-426). Il cursore muove
// l'anteprima del motore e il rilascio la scrive, con un comando solo
// (`engine-zoom.ts`).
import { officeZoom, type OfficeZoomBoxHandle } from "../../../kit/office-bar";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { t } from "./strings";

/// I valori del simulatore (`XL_Z`, `xlsx.js` 13). Un file può avere uno zoom
/// fuori da qui: la voce dice quello vero e il cursore resta al bordo.
const BOX = { min: 0.5, max: 2, ticks: [50, 75, 100, 150, 200] } as const;

/// Ciò che il riquadro chiede al motore della griglia.
export interface ZoomEngine {
  zoomPercent(): number;
  previewZoom(percent: number | null): void;
  commitZoom(): void;
  zoomTo(percent: number): void;
  zoom100(): void;
  zoomSelection(): void;
  focus(): void;
}

/// Apre il riquadro su `anchor`; lo stesso pulsante lo richiude (`null`).
export function openGridZoom(anchor: HTMLElement, engine: ZoomEngine, life: Lifetime): OfficeZoomBoxHandle | null {
  // L'ascolto del rilascio, che vive solo mentre il cursore si trascina.
  let dragging: Lifetime | null = null;
  const release = (): void => {
    dragging?.close();
    dragging = null;
    if (!life.closed) engine.commitZoom();
  };
  return officeZoom(anchor, {
    ...BOX,
    get: () => ({ z: engine.zoomPercent() / 100, mode: "" }),
    onZoom: (z, live) => {
      if (!live) {
        engine.zoomTo(Math.round(z * 100));
        return;
      }
      engine.previewZoom(z * 100);
      if (dragging) return;
      // Di solito il rilascio lo dice il cursore (`change`). Se il riquadro si
      // chiude mentre si trascina non lo dice più nessuno, e lo zoom mostrato
      // resterebbe non scritto: allora vale il puntatore che si alza.
      dragging = openLifetime();
      dragging.listen(window, "pointerup", release);
      dragging.listen(window, "pointercancel", release);
    },
    onMode: () => {},
    buildExtra: (host) => {
      host.querySelector("input[type=range]")?.addEventListener("change", release);
      const extra = document.createElement("div");
      extra.className = "of-row xl-zx";
      const button = (id: string, text: string, run: () => void): HTMLButtonElement => {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "of-btn";
        el.dataset.zx = id;
        el.textContent = text;
        el.addEventListener("click", run);
        return el;
      };
      const grow = document.createElement("span");
      grow.className = "grow";
      extra.append(
        button("sel", t("zoom.selection"), () => {
          engine.zoomSelection();
          engine.focus();
        }),
        grow,
        button("100", t("zoom.100"), () => engine.zoom100()),
      );
      host.append(extra);
    },
    lifetime: life,
  });
}
