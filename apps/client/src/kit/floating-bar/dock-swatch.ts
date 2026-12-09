// Pastiglia dello stile attivo sul dock (`.fb7-fav-style`) + ripiego nella barra
// alta (`.svb-util-swatch`) quando il dock dei preferiti è spento + popover
// selettore dei 3 lati (`sinistra`/`destra`/`basso`) posizionato da `collision.ts` (`PLAN.md` T7).
// Porting fedele di `PLAN-ui/src/fub-barre.js:326-356, 3704-3717`.
import { t } from "../../i18n/strings";
import { iconEl } from "../../ui/icons";
import { usePenCaseIcons } from "../pen-case/icons";
import { floatingBarIconName } from "./icons";
import { Lifetime } from "../../ui/lifetime";
import { computePopoverPlacement, type FreeStageBounds, type RectBox } from "./collision";
import { exitInterruptible, playSpringPose } from "./springs";
import type { DockSide, FloatingBarDockStyleSpec } from "./types";

export interface DockSwatchController {
  sync(spec: FloatingBarDockStyleSpec | null, favOn: boolean, side: DockSide): void;
  /** Apre la scelta del lato; sulla stessa maniglia già aperta la chiude (`pdkPop`). `kb`: aperta dalla tastiera, il fuoco va al lato scelto. */
  openSidePopover(anchor: HTMLElement, kb?: boolean): void;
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
  /** Aspetto e azioni della barra dei preferiti nel menu della maniglia (`fbGripExtraHtml`). */
  readonly favExtras?: {
    readonly getLabels: () => boolean;
    readonly setLabels: (on: boolean) => void;
    readonly customize: (anchor: HTMLElement) => void;
    readonly hide: () => void;
  };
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
  // Le figure dei tre lati (`dock-left`, `dock-bottom`, `dock-right`) sono dell'astuccio.
  lifetime.add(usePenCaseIcons());

  let sepEl: HTMLElement | null = null;
  let dockBtn: HTMLButtonElement | null = null;
  let utilBtn: HTMLButtonElement | null = null;
  let activeSpec: FloatingBarDockStyleSpec | null = null;
  let popEl: HTMLElement | null = null;
  let popOpen = false;
  let cancelExit: (() => void) | null = null;
  // Chi ha aperto il riquadro (`v.popBy` del simulatore) e l'ascolto del clic fuori.
  let popBy: HTMLElement | null = null;
  let offOutside: (() => void) | null = null;
  const releaseAnchor = (): void => {
    offOutside?.();
    offOutside = null;
    popBy?.removeAttribute("aria-expanded");
    popBy = null;
  };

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
    releaseAnchor();
    popEl?.remove();
    popEl = null;
    popOpen = false;
    cancelExit = null;
  };

  const closePopover = (): void => {
    if (!popEl || !popOpen) return;
    popOpen = false;
    releaseAnchor();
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

  const openSidePopover = (anchor: HTMLElement, kb = false): void => {
    // Come `pdkPop`: la stessa maniglia sul riquadro aperto lo chiude.
    const again = popOpen && popBy === anchor;
    cancelExit?.();
    removePopoverNow();
    if (again) return;

    // Come `pdkPopFill(v)` con `kind === 'side'` del simulatore (pdf-tools.js): la fila dei tre
    // lati con le icone, poi l'aspetto della barra dei preferiti e le sue azioni.
    const pop = doc.createElement("div");
    pop.className = "pdk-pop";
    pop.dataset.kind = "side";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", t("barra.dock.lato"));

    const row = doc.createElement("div");
    row.className = "pdk-row";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", t("barra.dock.dove"));

    const curSide = opts.getDockSide();
    const choices: readonly [DockSide, string, "barra.dock.sinistra" | "barra.dock.destra" | "barra.dock.basso"][] = [
      ["sinistra", "dock-left", "barra.dock.sinistra"],
      ["basso", "dock-bottom", "barra.dock.basso"],
      ["destra", "dock-right", "barra.dock.destra"],
    ];

    for (const [side, iconName, key] of choices) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "pdk-sd";
      btn.dataset.sideChoice = side;
      btn.setAttribute("aria-pressed", String(curSide === side));
      btn.setAttribute("aria-label", t(key));
      btn.dataset.tip = t(key);
      const svg = iconEl(iconName);
      if (svg) {
        // `ic(i, 20)` del simulatore: le figure dei lati sono di 20 px.
        svg.setAttribute("width", "20");
        svg.setAttribute("height", "20");
        btn.append(svg);
      }
      btn.addEventListener("click", () => {
        opts.onSelectSide(side);
        closePopover();
      });
      row.append(btn);
    }
    pop.append(row);

    const extras = opts.favExtras;
    if (extras) {
      const look = doc.createElement("div");
      look.className = "pdk-pop-sec";
      const lbl = doc.createElement("span");
      lbl.className = "pdk-pop-lbl";
      lbl.textContent = t("barra.dock.aspetto");
      const seg = doc.createElement("div");
      seg.className = "pdk-pop-seg";
      seg.setAttribute("role", "group");
      seg.setAttribute("aria-label", t("barra.dock.aspetto_barra"));
      const labels = extras.getLabels();
      for (const [on, key] of [
        [false, "barra.dock.solo_icone"],
        [true, "barra.dock.con_nomi"],
      ] as const) {
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.dataset.favLabels = String(on);
        btn.setAttribute("aria-pressed", String(labels === on));
        btn.textContent = t(key);
        btn.addEventListener("click", () => {
          extras.setLabels(on);
          for (const b of seg.querySelectorAll<HTMLElement>("button")) {
            b.setAttribute("aria-pressed", String(b === btn));
          }
        });
        seg.append(btn);
      }
      look.append(lbl, seg);

      const acts = doc.createElement("div");
      acts.className = "pdk-pop-sec";
      const act = (iconName: string, key: "barra.menu.personalizza" | "barra.dock.nascondi", run: () => void): void => {
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.className = "svb-grip-act";
        const svg = iconEl(floatingBarIconName(iconName));
        if (svg) btn.append(svg);
        const span = doc.createElement("span");
        span.textContent = t(key);
        btn.append(span);
        btn.addEventListener("click", () => {
          removePopoverNow();
          run();
        });
        acts.append(btn);
      };
      act("settings", "barra.menu.personalizza", () => extras.customize(anchor));
      act("eyeoff", "barra.dock.nascondi", () => extras.hide());
      pop.append(look, acts);
    }

    const host = dockEl?.parentElement ?? utilEl.parentElement ?? doc.body;
    host.append(pop);
    popEl = pop;
    popOpen = true;

    const anchorRect = anchor.getBoundingClientRect();
    const editorRect = opts.getEditorRect();
    const bounds = opts.getFreeBounds();
    const placed = computePopoverPlacement({
      anchor: anchorRect,
      popSize: { width: pop.offsetWidth || 220, height: pop.offsetHeight || (extras ? 196 : 52) },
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

    popBy = anchor;
    anchor.setAttribute("aria-expanded", "true");
    // Esc chiude e torna alla maniglia; un clic fuori (non sulla maniglia, che fa da sé) chiude.
    pop.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      closePopover();
      anchor.focus({ preventScroll: true });
    });
    const outside = (e: Event): void => {
      const target = e.target instanceof Node ? e.target : null;
      if (target && (pop.contains(target) || anchor.contains(target))) return;
      closePopover();
    };
    // Una vita per ogni apertura: la chiude `releaseAnchor`, anche allo smontaggio.
    const outsideLife = new Lifetime();
    outsideLife.listen(doc, "pointerdown", outside, { capture: true });
    offOutside = () => outsideLife.close();
    if (kb) pop.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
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
