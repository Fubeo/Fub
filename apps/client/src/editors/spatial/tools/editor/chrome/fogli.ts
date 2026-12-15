// Il foglio che galleggia del disegno nella cornice (Piano 8 T9, `svzFloat` / `svzPlace`),
// costruito sopra `kit/popover.ts`: classi `context-menu draw-foglio`, lato dell'astuccio,
// navigazione con frecce/Home/Fine, Esc che chiude e rende il fuoco all'ancora.

import {
  openPopover,
  type PopoverAnchor,
  type PopoverCloseReason,
  type PopoverHandle,
  type PopoverMotion,
  type PopoverPlacement,
} from "../../../../../kit/popover";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import type { LatoStrumenti } from "../foglio-vuoto";

export interface FloatingSheetOptions {
  readonly anchor: PopoverAnchor;
  readonly content: Node;
  readonly side?: LatoStrumenti;
  readonly placement?: PopoverPlacement;
  readonly className?: string;
  readonly role?: string;
  readonly label?: string;
  readonly lifetime?: Lifetime;
  /// Il foglio si è chiuso, col perché (`outside`: un gesto o il fuoco altrove).
  readonly onClose?: (reason: PopoverCloseReason) => void;
  /// Un'entrata a tempo al posto di quella di serie del popover.
  readonly motion?: PopoverMotion;
}

export interface FloatingSheetHandle {
  readonly popover: PopoverHandle;
  readonly element: HTMLElement;
  close(): void;
}

/// Posizionamento rispetto al lato dell'astuccio (`svzPlace`, `svg-v27.js`).
export function placementForSide(side: LatoStrumenti): PopoverPlacement {
  if (side === "sinistra") return "right";
  if (side === "destra") return "left";
  return "top";
}

export function openFloatingSheet(opts: FloatingSheetOptions): FloatingSheetHandle {
  const life = openLifetime();
  opts.lifetime?.add(() => life.close());
  const placement = opts.placement ?? placementForSide(opts.side ?? "basso");
  const classes = ["context-menu", "draw-foglio", ...(opts.className ? opts.className.split(/\s+/).filter(Boolean) : [])].join(" ");

  const popover = openPopover({
    anchor: opts.anchor,
    content: opts.content,
    placement,
    align: "center",
    gap: 8,
    role: opts.role ?? "dialog",
    label: opts.label,
    className: classes,
    lifetime: life,
    ...(opts.motion ? { motion: opts.motion } : {}),
    onClose: (reason) => {
      opts.onClose?.(reason);
    },
  });

  const surface = popover.element;
  life.listen(surface, "keydown", (ev) => {
    const ke = ev as KeyboardEvent;
    const rows = Array.from(surface.querySelectorAll<HTMLElement>('button[role^="menuitem"]:not([aria-disabled="true"]):not(:disabled)'));
    if (rows.length === 0) return;
    const idx = rows.indexOf(surface.ownerDocument.activeElement as HTMLElement);
    if (ke.key === "ArrowDown") {
      ke.preventDefault();
      rows[(idx + 1 + rows.length) % rows.length]?.focus();
    } else if (ke.key === "ArrowUp") {
      ke.preventDefault();
      rows[(idx - 1 + rows.length) % rows.length]?.focus();
    } else if (ke.key === "Home") {
      ke.preventDefault();
      rows[0]?.focus();
    } else if (ke.key === "End") {
      ke.preventDefault();
      rows[rows.length - 1]?.focus();
    }
  });

  return {
    popover,
    element: surface,
    close() {
      surface.classList.add("draw-foglio-esce");
      popover.close("manual");
      life.close();
    },
  };
}

/// Accende per 1200 ms la casella dell'astuccio dove abita uno strumento (`svzCasa`, T9).
export function highlightDockHome(root: ParentNode, toolId: string, lifetime?: Lifetime): () => void {
  const safeId = toolId.replace(/["\\]/g, "\\$&");
  const target = root.querySelector<HTMLElement>(`[data-tool="${safeId}"]`);
  if (!target) return () => {};
  target.classList.add("draw-astuccio-casa");
  const timer = setTimeout(() => target.classList.remove("draw-astuccio-casa"), 1200);
  const stop = () => {
    clearTimeout(timer);
    target.classList.remove("draw-astuccio-casa");
  };
  lifetime?.add(stop);
  return stop;
}
