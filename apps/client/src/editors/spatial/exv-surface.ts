// Superficie `EditorSurface` per Excalidraw (`.excalidraw.md`, `PLAN.md` T18):
// integra `mountExvFloatingBar`, `computeExvRoomBounds`, split sorgente `.exv-src`,
// popup stile posizionato con `computePopoverPlacement`, scheda compatta `.exv-card`
// e scorciatoie `EXV_KEY_SHORTCUTS` soppresse durante la scrittura in `textarea.exv-type`.

import { computePopoverPlacement, type RectBox } from "../../kit/floating-bar/collision";
import { floatingBarHub } from "../../kit/floating-bar/store";
import type { FloatingBarController } from "../../kit/floating-bar/types";
import { openLifetime } from "../../ui/lifetime";
import type { EditorSurface, SurfaceMountContext } from "../core/registry";
import { computeExvRoomBounds, resolveExvShortcut, type ExvSurfaceHost } from "./exv-host";
import { mountExvFloatingBar } from "./floating-bar-exv";
import { EXV_MODES } from "./modes";

export const EXV_FAMILY = "excalidraw";
export const EXV_PROFILE = "exv";

function toRectBox(rect: DOMRect): RectBox {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

export function mountExvSurface(
  context: SurfaceMountContext,
  host: ExvSurfaceHost,
): EditorSurface {
  const life = openLifetime();
  const compact = context.compact === true || host.isCard;

  const root = document.createElement("div");
  root.className = compact ? "exv exv-card" : "exv";
  root.tabIndex = 0;

  const bar = document.createElement("div");
  bar.className = "gbar exv-bar";

  const body = document.createElement("div");
  body.className = "exv-body";

  const stage = document.createElement("div");
  stage.className = "exv-stage";

  const split = document.createElement("aside");
  split.className = "exv-src";
  split.hidden = true;

  const dock = document.createElement("div");
  dock.className = "pdk exv-dock";

  const note = document.createElement("div");
  note.className = "svv-msg";
  note.hidden = true;

  const stylePop = document.createElement("div");
  stylePop.className = "pdk-pop exv-style-pop";
  stylePop.hidden = true;

  body.append(split, stage, dock, note, stylePop);
  root.append(bar, body);
  context.parent.replaceChildren(root);

  let sourceText = "";
  let fb: FloatingBarController | null = null;

  const syncSplit = (): void => {
    const showSplit = !compact && host.splitOpen();
    split.hidden = !showSplit;
    if (fb) {
      const bounds = fb.getFreeBounds();
      const stageRect = toRectBox(body.getBoundingClientRect());
      const splitWidth = showSplit ? Math.round(split.getBoundingClientRect().width) : 0;
      const room = computeExvRoomBounds(
        stageRect,
        bounds,
        floatingBarHub.getDockSide(),
        splitWidth,
        compact,
        note.hidden ? 0 : note.getBoundingClientRect().height,
      );
      stage.style.setProperty("--exv-room-left", `${room.left}px`);
      stage.style.setProperty("--exv-room-top", `${room.top}px`);
      stage.style.setProperty("--exv-room-w", `${room.width}px`);
      stage.style.setProperty("--exv-room-h", `${room.height}px`);
    }
  };

  const openStylePop = (anchor: HTMLElement): void => {
    const wasOpen = !stylePop.hidden;
    stylePop.hidden = wasOpen;
    if (wasOpen) return;
    if (!fb) return;
    const pos = computePopoverPlacement({
      anchor: toRectBox(anchor.getBoundingClientRect()),
      popSize: { width: 248, height: 220 },
      bounds: fb.getFreeBounds(),
      editorRect: toRectBox(body.getBoundingClientRect()),
      dockVisible: fb.state.favOn,
      dockSide: floatingBarHub.getDockSide(),
    });
    stylePop.style.setProperty("--pop-x", `${pos.left}px`);
    stylePop.style.setProperty("--pop-y", `${pos.top}px`);
  };

  if (!compact) {
    fb = mountExvFloatingBar({
      el: root,
      bar,
      dock,
      stage,
      splitEl: () => split,
      host,
      openStylePop,
      lifetime: life,
    });
  } else {
    bar.hidden = true;
    dock.hidden = true;
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.matches("textarea.exv-type") || target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
      return;
    }
    if (resolveExvShortcut(event.key, host)) {
      event.preventDefault();
    }
  };
  life.listen(root, "keydown", onKeyDown);
  life.add(host.subscribe(syncSplit));
  syncSplit();

  return {
    family: EXV_FAMILY,
    profile: EXV_PROFILE,
    surfaceId: context.paneId,
    modes: EXV_MODES,
    // La Visualizzazione viene prima nel menu, ma un disegno si apre ancora in
    // Modifica, come prima che le modalità prendessero l'ordine del simulatore.
    defaultMode: "draw",
    setMode(next) {
      if (!EXV_MODES.some((candidate) => candidate.id === next)) {
        throw new RangeError(`surface mode ${next} is not supported`);
      }
      root.dataset.mode = next;
      fb?.sync();
    },
    buffer: {
      setDoc(text) {
        sourceText = text;
        split.textContent = text;
      },
      syncDoc(update) {
        const text = typeof update === "string" ? update : sourceText;
        sourceText = text;
        split.textContent = text;
      },
      getDoc: () => sourceText,
    },
    focus() {
      root.focus();
    },
    setTheme(theme) {
      root.dataset.theme = theme;
      fb?.sync();
    },
    destroy() {
      fb?.destroy();
      fb = null;
      life.close();
      root.remove();
    },
  };
}
