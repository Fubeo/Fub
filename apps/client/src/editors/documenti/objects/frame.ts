// La cornice di ciò che è scelto (T26, da `dxOver` del prototipo): un oggetto ha la sua, con le maniglie;
// più oggetti ne hanno una sola tratteggiata intorno a tutti. La veste `skin/docx.css`.
import { animate } from "../../../moto";
import { openLifetime } from "../../../ui/lifetime";
import { DX_ATTR } from "../attrs";
import type { DxPartContext } from "../context";
import type { DocObject } from "../engine/protocol";
import { boxStyle } from "../geometry";
import { HANDLES, turned, type Box } from "./handles";

/** Il tipo come lo chiama il prototipo. */
export function frameKind(object: DocObject): string {
  if (object.svg !== null) return "svg";
  if (object.textBox) return "tb";
  return { image: "img", shape: "shape", text: "tb", group: "group", graphic: "graphic", equation: "eq" }[object.kind];
}

/** Il rettangolo dritto che contiene un oggetto, anche ruotato. */
export function bounds(object: DocObject): Box {
  const a = turned(object.w / 2, object.h / 2, object.deg);
  const b = turned(object.w / 2, -object.h / 2, object.deg);
  const w = 2 * Math.max(Math.abs(a.x), Math.abs(b.x));
  const h = 2 * Math.max(Math.abs(a.y), Math.abs(b.y));
  return { x: object.x + object.w / 2 - w / 2, y: object.y + object.h / 2 - h / 2, w, h };
}

/** Il rettangolo intorno a tutti, nella pagina del primo; `tops` sono le cime delle pagine, se ne toccano più d'una. */
export function around(objects: readonly DocObject[], tops: readonly number[] = []): Box {
  const top = (object: DocObject): number => tops[object.page] ?? 0;
  const boxes = objects.map((object) => {
    const b = bounds(object);
    return { ...b, y: b.y + top(object) - top(objects[0] ?? object) };
  });
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

export interface Frame {
  /** Gli oggetti scelti; nessuno toglie la cornice. */
  show(objects: readonly DocObject[]): void;
  /** La cornice dove sta andando l'oggetto, mentre lo si trascina; `null` torna al suo posto. */
  preview(box: Box | null): void;
  /** Un posto nuovo dato da una scelta, non dalla mano: la cornice ci arriva con una molla. */
  settle(): void;
  el(): HTMLElement | null;
  dispose(): void;
}

export function createFrame(ctx: DxPartContext): Frame {
  const life = openLifetime();
  let el: HTMLElement | null = null;
  let shape = "";
  let shown: readonly DocObject[] = [];
  let held: Box | null = null;

  const draw = (): void => {
    const first = shown[0];
    if (!first) {
      el?.remove();
      el = null;
      shape = "";
      return;
    }
    const several = shown.length > 1;
    const kind = several ? "" : frameKind(first);
    const next = several ? "several" : `${kind}|${first.resizable}`;
    if (!el || shape !== next) {
      el?.remove();
      shape = next;
      el = document.createElement("div");
      el.className = several ? "dx-r dx-lsel" : "dx-r dx-frame";
      if (!several) {
        el.dataset[DX_ATTR.k] = kind;
        if (first.resizable) {
          for (const name of HANDLES) {
            const handle = document.createElement("i");
            handle.dataset[DX_ATTR.h] = name;
            el.append(handle);
          }
        }
      }
      ctx.layers.content.append(el);
    }
    const box = held ?? (several ? around(shown, ctx.pane.view().tops) : first);
    const turn = several || first.deg === 0 ? "" : `;rotate:${first.deg}deg`;
    el.style.cssText = `${boxStyle(ctx.pane.view(), { page: first.page, x: box.x, y: box.y, w: box.w, h: box.h })}${turn}`;
  };

  life.add(ctx.pane.subscribe(draw));
  return {
    show(objects) {
      shown = objects;
      held = null;
      draw();
    },
    preview(box) {
      held = box;
      draw();
    },
    settle() {
      if (el) animate(el, { from: { opacity: 0, scale: 0.96 }, to: { opacity: 1, scale: 1 }, spring: "soft", lifetime: life, whenReduced: "fade" });
    },
    el: () => el,
    dispose() {
      life.close();
      el?.remove();
      el = null;
    },
  };
}
