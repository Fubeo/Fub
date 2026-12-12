// I gesti e i menu dei riquadri del margine (`piano/cornice-margine`, T11):
// altezza (`setH`, `boxResize` con `edgeDrag` e guide), riordino (`liftDrag`,
// `stepBox`), spostamento fra schede (`moveBox`), menu azioni (`boxMenu`) e
// menu «+» (`addMenu`).
import { t, type Key } from "../../i18n/strings";
import type { Lifetime } from "../lifetime";
import { edgeDrag, liftDrag, liftStep, type EdgeSnapCandidate } from "../lift";
import { showContextMenu, type MenuItem } from "../menu";
import { notify } from "../notify";
import {
  ADD_MAX,
  allowedIn,
  BOX_MAX,
  BOX_MIN,
  boxToTab,
  currentTab,
  movedBox,
  picked,
  withBox,
  withHeight,
  withoutBox,
  type BoxHeight,
  type MarginGroup,
  type MarginLayout,
  type MarginView,
} from "./model";
import { marginTabLabel } from "./tabs";

// Le descrizioni del menu «+», dal `MVIEWS` del simulatore.
const DESCRIPTIONS: Readonly<Record<string, Key>> = {
  outline: "margine.vista.outline",
  backlinks: "margine.vista.backlinks",
  history: "margine.vista.history",
  properties: "margine.vista.properties",
  "graph.local": "margine.vista.graph.local",
  "pdf.outline": "margine.vista.pdf.outline",
  "pdf.notes": "margine.vista.pdf.notes",
  "pdf.info": "margine.vista.pdf.info",
  "media.info": "margine.vista.media.info",
  "media.notes": "margine.vista.media.notes",
  "draw.layers": "margine.vista.draw.layers",
  "draw.design": "margine.vista.draw.design",
  "draw.history": "margine.vista.draw.history",
  "draw.accessibility": "margine.vista.draw.accessibility",
  "canvas.cards": "margine.vista.canvas.cards",
  "rich.side.revisions": "margine.vista.rich.side.revisions",
  "rich.side.comments": "margine.vista.rich.side.comments",
  "rich.side.properties": "margine.vista.rich.side.properties",
  tasks: "margine.vista.tasks",
  calendar: "margine.vista.calendar",
  tags: "margine.vista.tags",
  queries: "margine.vista.queries",
};

/** La riga sotto il nome di una vista nel menu «+», se il simulatore ne dà una. */
export function viewDescription(viewId: string): string | undefined {
  const key = DESCRIPTIONS[viewId];
  return key ? t(key) : undefined;
}

/** Tiene `aria-expanded` del pulsante che ha aperto un menu, se ne apre uno. */
function expanded(anchor: HTMLElement, open: boolean): void {
  if (anchor.hasAttribute("aria-haspopup")) anchor.setAttribute("aria-expanded", String(open));
}

export interface MarginBoxesOptions {
  readonly pane: HTMLElement;
  readonly stack: HTMLElement;
  readonly stackBox: HTMLElement;
  readonly mtabs: HTMLElement;
  readonly guide: HTMLElement;
  readonly addBtn: HTMLButtonElement;
  readonly lifetime: Lifetime;
  readonly views: readonly MarginView[];
  readonly titleOf: (viewId: string) => string;
  /** La figura del riquadro, quella del titolo della sua vista. */
  readonly iconOf: (viewId: string) => string | undefined;
  readonly getLayout: () => MarginLayout;
  readonly setLayout: (next: MarginLayout) => void;
  readonly getFileGroup: () => MarginGroup | null;
  readonly onNewTab: (group: MarginGroup) => void;
}

export interface MarginBoxesHandle {
  openAddMenu(anchor: HTMLElement, keyboard: boolean): void;
  setHeight(viewId: string, h: BoxHeight): void;
  stepBox(viewId: string, dir: -1 | 1): void;
  addBox(viewId: string): void;
  removeBox(viewId: string, quiet?: boolean): void;
  moveBox(viewId: string, toTabId: string): void;
}

function visibleBoxes(stack: HTMLElement): HTMLElement[] {
  return [...stack.querySelectorAll<HTMLElement>(":scope > .box[data-box]:not([hidden])")];
}

function boxFit(el: HTMLElement): number {
  const body = el.querySelector<HTMLElement>(":scope > .box-b");
  if (!body) return Math.max(BOX_MIN, el.offsetHeight);
  const cs = getComputedStyle(body);
  const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  return Math.max(BOX_MIN, Math.ceil(el.offsetHeight - body.clientHeight + body.scrollHeight + pad));
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest('input, textarea, select, [contenteditable="true"]') !== null;
}

export function mountMarginBoxes(options: MarginBoxesOptions): MarginBoxesHandle {
  const {
    pane,
    stack,
    stackBox,
    mtabs,
    guide,
    addBtn,
    lifetime,
    views,
    titleOf,
    iconOf,
    getLayout,
    setLayout,
    getFileGroup,
    onNewTab,
  } = options;

  const showGuide = (y: number | null, say: string): void => {
    if (y === null) {
      guide.hidden = true;
      return;
    }
    const pr = pane.getBoundingClientRect();
    guide.hidden = false;
    guide.style.top = `${Math.round(y - pr.top)}px`;
    const span = guide.querySelector("span");
    if (span) span.textContent = say;
  };

  const currentActiveTab = () => currentTab(getLayout(), getFileGroup());

  const setHeight = (viewId: string, h: BoxHeight): void => {
    const tab = currentActiveTab();
    if (!tab) return;
    const measured = new Map<string, number>();
    for (const el of visibleBoxes(stack)) {
      const id = el.dataset.box;
      if (id) measured.set(id, Math.max(BOX_MIN, el.offsetHeight || BOX_MIN));
    }
    const next = withHeight(getLayout(), tab.id, viewId, h, measured);
    setLayout(next);
  };

  const stepBox = (viewId: string, dir: -1 | 1): void => {
    const tab = currentActiveTab();
    if (!tab) return;
    const idx = tab.boxes.findIndex((b) => b.view === viewId);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= tab.boxes.length) return;

    const currentEl = stack.querySelector<HTMLElement>(`:scope > .box[data-box="${viewId}"]`);
    const active = document.activeElement;
    const heldCls =
      active instanceof HTMLElement && currentEl?.contains(active)
        ? active.className.split(" ")[0] ?? ""
        : "";

    liftStep(visibleBoxes(stack), () => {
      setLayout(movedBox(getLayout(), tab.id, viewId, nextIdx));
    });

    const afterEl = stack.querySelector<HTMLElement>(`:scope > .box[data-box="${viewId}"]`);
    if (afterEl) {
      if (heldCls) afterEl.querySelector<HTMLElement>(`.${heldCls}`)?.focus({ preventScroll: true });
      afterEl.scrollIntoView?.({ block: "nearest" });
    }
  };

  const addBox = (viewId: string): void => {
    const tab = currentActiveTab();
    if (!tab) return;
    const view = views.find((v) => v.id === viewId);
    if (!view) return;
    const before = getLayout();
    const added = withBox(before, tab.id, view, "fit");
    if (added === before) return;
    setLayout(added);

    const el = stack.querySelector<HTMLElement>(`:scope > .box[data-box="${viewId}"]`);
    if (el && el.offsetHeight > 280) {
      setHeight(viewId, ADD_MAX);
    }
  };

  const removeBox = (viewId: string, quiet = false): void => {
    const tab = currentActiveTab();
    if (!tab) return;
    const idx = tab.boxes.findIndex((b) => b.view === viewId);
    if (idx < 0) return;
    const removedBox = tab.boxes[idx]!;
    const tabId = tab.id;
    const next = withoutBox(getLayout(), tabId, viewId);
    if (next === getLayout()) return;
    setLayout(next);

    if (!quiet) {
      notify(t("margine.menu.togli"), "info", {
        label: t("margine.tab.ripristina"),
        run: () => {
          const cur = getLayout();
          const target = cur.tabs.find((x) => x.id === tabId);
          if (!target || target.boxes.some((b) => b.view === viewId)) return;
          const view = views.find((v) => v.id === viewId);
          if (!view) return;
          const restored = withBox(cur, tabId, view, removedBox.h);
          setLayout(movedBox(restored, tabId, viewId, Math.min(idx, target.boxes.length)));
        },
      });
    }
  };

  const moveBox = (viewId: string, toTabId: string): void => {
    const tab = currentActiveTab();
    if (!tab || tab.id === toTabId) return;
    const layout = getLayout();
    const dst = layout.tabs.find((x) => x.id === toTabId);
    if (!dst || dst.group !== tab.group) return;
    const next = boxToTab(layout, tab.id, viewId, toTabId);
    if (next === layout) return;
    setLayout(next);
    notify(`${titleOf(viewId)} → ${marginTabLabel(dst)}`, "info", {
      label: marginTabLabel(dst),
      run: () => setLayout(picked(getLayout(), toTabId)),
    });
  };

  const openBoxMenu = (el: HTMLElement, anchor: HTMLElement): void => {
    const viewId = el.dataset.box;
    const tab = currentActiveTab();
    if (!viewId || !tab) return;
    const idx = tab.boxes.findIndex((b) => b.view === viewId);
    const box = tab.boxes[idx];
    if (!box) return;

    const layout = getLayout();
    const siblings = layout.tabs.filter((x) => x.group === tab.group && x.id !== tab.id);
    const halfH = Math.max(BOX_MIN, Math.round(((stackBox.clientHeight || 480) - 8) / 2));

    const items: MenuItem[] = [
      {
        label: t("margine.menu.fit"),
        group: t("margine.menu.altezza"),
        heading: true,
        choice: "radio",
        checked: box.h === "fit",
        run: () => setHeight(viewId, "fit"),
      },
      {
        label: t("margine.menu.fill"),
        description: t("margine.menu.fillDesc"),
        group: t("margine.menu.altezza"),
        choice: "radio",
        checked: box.h === "fill",
        run: () => setHeight(viewId, "fill"),
      },
      {
        label: t("margine.menu.half"),
        group: t("margine.menu.altezza"),
        run: () => setHeight(viewId, halfH),
      },
      {
        label: t("margine.menu.up"),
        icon: "margine-caret-up",
        separator: true,
        hint: "Ctrl ⇧ ↑",
        disabled: idx === 0,
        run: () => stepBox(viewId, -1),
      },
      {
        label: t("margine.menu.down"),
        icon: "margine-caret-down",
        hint: "Ctrl ⇧ ↓",
        disabled: idx === tab.boxes.length - 1,
        run: () => stepBox(viewId, 1),
      },
      ...siblings.map((sib, i): MenuItem => ({
        label: marginTabLabel(sib),
        icon: sib.icon,
        group: t("margine.menu.spostaIn"),
        heading: i === 0,
        run: () => moveBox(viewId, sib.id),
      })),
      {
        label: t("margine.menu.togli"),
        icon: "close",
        separator: true,
        danger: true,
        run: () => removeBox(viewId, false),
      },
    ];
    expanded(anchor, true);
    showContextMenu(anchor, items, { label: t("margine.azioni", { name: titleOf(viewId) }), onClose: () => expanded(anchor, false) });
  };

  // Come `addMenu` del simulatore: il titolo del gruppo, poi ogni vista con
  // figura e descrizione, poi le schede nuove.
  const openAddMenu = (anchor: HTMLElement, _keyboard: boolean): void => {
    const tab = currentActiveTab();
    const fg = getFileGroup();
    const fresh = (group: MarginGroup, separator: boolean): MenuItem => ({
      label: group === "vault" ? t("margine.tab.nuovaVault") : t("margine.tab.nuovaPer", { kind: t(`margine.gruppo.${group}` as Key) }),
      icon: "plus",
      separator,
      run: () => onNewTab(group),
    });
    const items: MenuItem[] = [];
    if (!tab) {
      items.push({ label: t("margine.nessunFile.menu"), disabled: true, run: () => {} }, fresh("vault", true));
    } else {
      const heading = tab.group === "vault" ? t("margine.riquadri.vault") : t("margine.riquadri.per", { kind: t(`margine.gruppo.${tab.group}` as Key) });
      const allowedViews = views.filter((v) => allowedIn(v, tab.group));
      allowedViews.forEach((v, i) => {
        const description = viewDescription(v.id);
        items.push({
          label: titleOf(v.id),
          icon: iconOf(v.id),
          ...(description ? { description } : {}),
          group: heading,
          heading: i === 0,
          choice: "checkbox",
          checked: tab.boxes.some((b) => b.view === v.id),
          keep: true,
          run: () => {
            const cur = currentActiveTab();
            if (!cur) return;
            if (cur.boxes.some((b) => b.view === v.id)) removeBox(v.id, true);
            else addBox(v.id);
          },
        });
      });
      if (fg) items.push(fresh(fg, true));
      items.push(fresh("vault", !fg));
    }
    expanded(anchor, true);
    showContextMenu(anchor, items, { label: t("margine.riquadriScheda"), onClose: () => expanded(anchor, false) });
  };

  const startBoxResize = (e: PointerEvent, el: HTMLElement): void => {
    const viewId = el.dataset.box;
    const tab = currentActiveTab();
    if (!viewId || !tab) return;

    const others = visibleBoxes(stack).filter((x) => x !== el);
    const hasOtherFill = tab.boxes.some((b) => b.view !== viewId && b.h === "fill");
    const restHeight = others.reduce((acc, x) => acc + x.offsetHeight + 8, 8);
    const fillH = stackBox.clientHeight - restHeight;

    const cands: EdgeSnapCandidate[] = [];
    if (!hasOtherFill && fillH >= BOX_MIN) {
      cands.push({ h: fillH, say: t("margine.menu.fill"), mode: "fill" });
    }
    cands.push({ h: boxFit(el), say: t("margine.menu.fit"), mode: "fit" });
    for (const o of others) {
      const oid = o.dataset.box;
      if (!oid) continue;
      if (tab.boxes.find((b) => b.view === oid)?.h === "fill") continue;
      cands.push({ h: o.offsetHeight, say: titleOf(oid) });
    }
    const vp = stackBox.getBoundingClientRect();
    const top = el.getBoundingClientRect().top;
    for (const frac of [1 / 3, 0.5, 2 / 3]) {
      const h = Math.round(vp.top + vp.height * frac - top);
      if (h >= BOX_MIN) cands.push({ h, say: t("margine.menu.half") });
    }

    el.dataset.sizing = "";
    edgeDrag(e, {
      el,
      min: BOX_MIN,
      max: BOX_MAX,
      cands,
      apply: (height) => {
        el.dataset.h = "px";
        el.style.setProperty("--h", `${height}px`);
      },
      guide: showGuide,
      done: (height, snap) => {
        delete el.dataset.sizing;
        if (snap?.mode === "fill") setHeight(viewId, "fill");
        else if (snap?.mode === "fit") setHeight(viewId, "fit");
        else setHeight(viewId, height);
      },
    });
  };

  // Gesti puntatore sullo stack: bordo altezza (`.box-size`) e testata (`.box-h`)
  lifetime.listen(stack, "pointerdown", (e) => {
    if (e.button !== 0) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;

    const sizeEl = target.closest<HTMLElement>(".box-size");
    if (sizeEl) {
      const box = sizeEl.closest<HTMLElement>(".box[data-box]");
      if (box) startBoxResize(e, box);
      return;
    }

    const head = target.closest<HTMLElement>(".box-h");
    if (!head || target.closest(".box-more")) return;
    const box = head.closest<HTMLElement>(".box[data-box]");
    const viewId = box?.dataset.box;
    const tab = currentActiveTab();
    if (!box || !viewId || !tab) return;

    liftDrag(e, {
      item: box,
      box: stack,
      items: () => visibleBoxes(stack),
      scroller: stackBox,
      name: titleOf(viewId),
      targets: () => {
        const sibTabs = [...mtabs.querySelectorAll<HTMLElement>(".mtab[data-mtab]:not(.over)")];
        return sibTabs
          .filter((btn) => {
            const id = btn.dataset.mtab;
            if (!id || id === tab.id) return false;
            const found = getLayout().tabs.find((x) => x.id === id);
            return found?.group === tab.group;
          })
          .map((btn) => ({
            el: btn,
            say: btn.getAttribute("aria-label") ?? "",
          }));
      },
      drop: (to) => {
        setLayout(movedBox(getLayout(), tab.id, viewId, to));
      },
      dropOn: (tabEl) => {
        const dstId = tabEl.dataset.mtab;
        if (dstId) moveBox(viewId, dstId);
      },
      click: () => {
        const grip = target.closest<HTMLElement>(".box-grip");
        if (grip) openBoxMenu(box, grip);
      },
    });
  });

  lifetime.listen(stack, "dblclick", (e) => {
    const sizeEl = e.target instanceof Element ? e.target.closest<HTMLElement>(".box-size") : null;
    const viewId = sizeEl?.closest<HTMLElement>(".box[data-box]")?.dataset.box;
    if (viewId) setHeight(viewId, "fit");
  });

  lifetime.listen(stack, "click", (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const more = target.closest<HTMLElement>(".box-more");
    const box = target.closest<HTMLElement>(".box[data-box]");
    if (more && box) {
      openBoxMenu(box, more);
      return;
    }
    const grip = target.closest<HTMLElement>(".box-grip");
    if (grip && box && e.detail === 0) {
      openBoxMenu(box, grip);
    }
  });

  lifetime.listen(addBtn, "click", () => openAddMenu(addBtn, false));

  // Tastiera sui riquadri e sul separatore `.box-size`
  lifetime.listen(stack, "keydown", (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const box = target.closest<HTMLElement>(".box[data-box]");
    const viewId = box?.dataset.box;
    if (!box || !viewId) return;

    if (e.ctrlKey && e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      if (isEditableTarget(target)) return;
      e.preventDefault();
      stepBox(viewId, e.key === "ArrowUp" ? -1 : 1);
      return;
    }

    if (target.classList.contains("box-size")) {
      const step = e.shiftKey ? 64 : 16;
      const curH = box.offsetHeight || BOX_MIN;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHeight(viewId, Math.min(BOX_MAX, curH + step));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setHeight(viewId, Math.max(BOX_MIN, curH - step));
      } else if (e.key === "Home") {
        e.preventDefault();
        setHeight(viewId, BOX_MIN);
      } else if (e.key === "End") {
        e.preventDefault();
        setHeight(viewId, "fit");
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openBoxMenu(box, target as HTMLElement);
      }
    }
  });

  return { openAddMenu, setHeight, stepBox, addBox, removeBox, moveBox };
}
