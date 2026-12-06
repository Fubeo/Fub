// Pastiglia dello stile attivo sul dock (`.fb7-fav-style`) + ripiego nella barra
// alta (`.svb-util-swatch`) quando il dock dei preferiti è spento + popover
// selettore dei 3 lati (`sinistra`/`destra`/`basso`) posizionato da `collision.ts` (`PLAN.md` T7).
// Porting fedele di `PLAN-ui/src/fub-barre.js:326-356, 3704-3717`.
import { t } from "../../i18n/strings";
import type { Lifetime } from "../../ui/lifetime";
import { computePopoverPlacement, type FreeStageBounds, type RectBox } from "./collision";
import { exitInterruptible, playSpringPose } from "./springs";
import type { DockSide, FloatingBarDockStyleSpec } from "./types";

export interface DockSwatchController {
  sync(spec: FloatingBarDockStyleSpec | null, favOn: boolean, side: DockSide): void;
  openSidePopover(anchor: HTMLElement): void;
  closePopover(): void;
  destroy(): void;
}

export interface DockSwatchOptions {
  readonly dockEl: HTMLElement | null;
  readonly utilEl: HTMLElement;
  readonly getFreeBounds: () => FreeStageBounds;
  readonly getEditorRect: () => RectBox;
  readonly getDockSide: () => DockSide;
  readonly onSelectSide: (side: DockSide) => void;
  readonly lifetime: Lifetime;
}

function applyVars(el: HTMLElement, vars: Readonly<Record<string, string>> | undefined): void {
  if (!vars) return;
  for (const [k, v] of Object.entries(vars)) {
    el.style.setProperty(k, v);
  }
}

export function createDockStyleSwatch(opts: DockSwatchOptions): DockSwatchController {
  const { dockEl, utilEl, lifetime } = opts;
  const doc = utilEl.ownerDocument;

  let sepEl: HTMLElement | null = null;
  let dockBtn: HTMLButtonElement | null = null;
  let utilBtn: HTMLButtonElement | null = null;
  let activeSpec: FloatingBarDockStyleSpec | null = null;
  let popEl: HTMLElement | null = null;
  let popOpen = false;
  let cancelExit: (() => void) | null = null;

  if (dockEl) {
    sepEl = doc.createElement("i");
    sepEl.className = "fb7-fav-sep";
    sepEl.setAttribute("aria-hidden", "true");

    dockBtn = doc.createElement("button");
    dockBtn.type = "button";
    dockBtn.className = "fb7-fav-style";
    dockBtn.dataset.fb7DockStyle = "1";
    dockBtn.setAttribute("aria-haspopup", "dialog");
    dockBtn.setAttribute("aria-label", t("barra.dock.stile"));

    lifetime.listen(dockBtn, "click", () => {
      if (!activeSpec || activeSpec.disabled || !dockBtn) return;
      activeSpec.run(dockBtn);
    });
    lifetime.listen(dockBtn, "contextmenu", (e) => {
      e.preventDefault();
      if (dockBtn) openSidePopover(dockBtn);
    });

    dockEl.append(sepEl, dockBtn);
  }

  utilBtn = doc.createElement("button");
  utilBtn.type = "button";
  utilBtn.className = "gb svb-util-swatch";
  utilBtn.dataset.fb7UtilStyle = "1";
  utilBtn.setAttribute("aria-haspopup", "dialog");
  utilBtn.setAttribute("aria-label", t("barra.dock.stile"));
  utilBtn.hidden = true;
  lifetime.listen(utilBtn, "click", () => {
    if (!activeSpec || activeSpec.disabled || !utilBtn) return;
    activeSpec.run(utilBtn);
  });
  utilEl.prepend(utilBtn);

  const removePopoverNow = (): void => {
    popEl?.remove();
    popEl = null;
    popOpen = false;
    cancelExit = null;
  };

  const closePopover = (): void => {
    if (!popEl || !popOpen) return;
    popOpen = false;
    const node = popEl;
    cancelExit = exitInterruptible(
      node,
      {
        kind: "closeMore",
        keyframes: [
          { opacity: 1, transform: "scale(1)" },
          { opacity: 0, transform: "scale(0.96)" },
        ],
        isStillClosing: () => !popOpen,
      },
      () => {
        if (popEl === node) {
          node.remove();
          popEl = null;
        }
      },
      lifetime,
    );
  };

  const openSidePopover = (anchor: HTMLElement): void => {
    cancelExit?.();
    removePopoverNow();

    const pop = doc.createElement("div");
    pop.className = "pdk-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", t("barra.dock.lato"));

    const sec = doc.createElement("div");
    sec.className = "pdk-pop-sec";
    const lbl = doc.createElement("span");
    lbl.className = "pdk-pop-lbl";
    lbl.textContent = t("barra.dock.lato");

    const seg = doc.createElement("div");
    seg.className = "pdk-pop-seg";
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", t("barra.dock.lato"));

    const curSide = opts.getDockSide();
    const choices: readonly [DockSide, "barra.dock.sinistra" | "barra.dock.destra" | "barra.dock.basso"][] = [
      ["sinistra", "barra.dock.sinistra"],
      ["destra", "barra.dock.destra"],
      ["basso", "barra.dock.basso"],
    ];

    for (const [side, key] of choices) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.dataset.sideChoice = side;
      btn.setAttribute("aria-pressed", String(curSide === side));
      btn.textContent = t(key);
      btn.addEventListener("click", () => {
        opts.onSelectSide(side);
        closePopover();
      });
      seg.append(btn);
    }

    sec.append(lbl, seg);
    pop.append(sec);

    const host = dockEl?.parentElement ?? utilEl.parentElement ?? doc.body;
    host.append(pop);
    popEl = pop;
    popOpen = true;

    const anchorRect = anchor.getBoundingClientRect();
    const editorRect = opts.getEditorRect();
    const bounds = opts.getFreeBounds();
    const placed = computePopoverPlacement({
      anchor: anchorRect,
      popSize: { width: 220, height: 84 },
      bounds,
      editorRect,
      dockVisible: dockEl ? !dockEl.hidden : false,
      dockSide: curSide,
      preferAbove: curSide === "basso",
    });

    pop.style.setProperty("left", `${placed.left}px`);
    pop.style.setProperty("top", `${placed.top}px`);
    pop.style.setProperty("max-height", `${placed.maxHeight}px`);
    pop.dataset.flippedY = String(placed.flippedY);

    playSpringPose(pop, "bloom", { scale: 0.94, opacity: 0 }, { scale: 1, opacity: 1 }, lifetime);
  };

  const sync = (spec: FloatingBarDockStyleSpec | null, favOn: boolean, _side: DockSide): void => {
    activeSpec = spec;
    const showDockSwatch = Boolean(dockEl && dockBtn && sepEl && spec && favOn);
    if (sepEl) sepEl.hidden = !showDockSwatch;
    if (dockBtn) {
      dockBtn.hidden = !showDockSwatch;
      if (showDockSwatch && spec) {
        dockBtn.dataset.fb7Swatch = spec.swatchKind;
        dockBtn.disabled = Boolean(spec.disabled);
        dockBtn.setAttribute("aria-label", spec.label);
        dockBtn.dataset.tip = spec.tip ?? spec.label;
        dockBtn.innerHTML = spec.html;
        applyVars(dockBtn, spec.vars);
      }
    }

    const showUtilFallback = Boolean(utilBtn && spec && !favOn);
    if (utilBtn) {
      utilBtn.hidden = !showUtilFallback;
      if (showUtilFallback && spec) {
        utilBtn.className = spec.fallbackCls ? `gb svb-util-swatch ${spec.fallbackCls}` : "gb svb-util-swatch";
        utilBtn.dataset.fb7Swatch = spec.swatchKind;
        utilBtn.disabled = Boolean(spec.disabled);
        utilBtn.setAttribute("aria-label", spec.shortLabel ?? spec.label);
        utilBtn.dataset.tip = spec.tip ?? spec.label;
        utilBtn.innerHTML = spec.fallbackHtml ?? spec.html;
        applyVars(utilBtn, spec.vars);
      }
    }
  };

  const destroy = (): void => {
    cancelExit?.();
    removePopoverNow();
    sepEl?.remove();
    dockBtn?.remove();
    utilBtn?.remove();
  };
  lifetime.add(destroy);

  return {
    sync,
    openSidePopover,
    closePopover,
    destroy,
  };
}
