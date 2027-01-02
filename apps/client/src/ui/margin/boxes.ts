// I gesti e i menu dei riquadri del margine (`piano/cornice-margine`, T11):
// altezza (`setH`, `boxResize` con `edgeDrag` e guide), riordino (`liftDrag`,
// `stepBox`), spostamento fra schede (`moveBox`), menu azioni (`boxMenu`) e
// menu «+» (`addMenu`).
import { t, type Key } from "../../i18n/strings";
import { motionLevel } from "../../moto/level";
import { stillCopy } from "../../moto/presence";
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
  shownBoxes,
  withBox,
  withHeight,
  withoutBox,
  type BoxHeight,
  type MarginGroup,
  type MarginLayout,
  type MarginView,
} from "./model";
import { marginIconName } from "./icons";
import { canMove, openRuns } from "./motion";
import { marginTabLabel } from "./tabs";
import { withBoxBack } from "./undo";
import type { MarginEdit } from "./vault-layout";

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
  /** Cambia la disposizione. La modifica può rifarsi su un'altra: cerca per id ciò che tocca. */
  readonly change: (edit: MarginEdit) => void;
  readonly getFileGroup: () => MarginGroup | null;
  /** C'è un file a fuoco, anche di un tipo senza schede? */
  readonly hasFile?: () => boolean;
  readonly onNewTab: (group: MarginGroup) => void;
  /** Porta in vista un riquadro della scheda aperta. */
  readonly reveal?: (viewId: string) => void;
  /** L'ultimo riquadro in moto si è fermato: le altezze sono quelle vere. */
  readonly onStill?: () => void;
}

export interface MarginBoxesHandle {
  openAddMenu(anchor: HTMLElement, keyboard: boolean): void;
  setHeight(viewId: string, h: BoxHeight): void;
  stepBox(viewId: string, dir: -1 | 1): void;
  addBox(viewId: string): void;
  removeBox(viewId: string, quiet?: boolean): void;
  moveBox(viewId: string, toTabId: string): void;
  /** Ferma ogni riquadro in moto: è cambiata la scheda, o il file. */
  settle(): void;
  /** La pila è ridisegnata con questi riquadri: ferma chi non c'è più, e l'uscita di chi è tornato. */
  redrawn(shown: ReadonlySet<string>): void;
}

function visibleBoxes(stack: HTMLElement): HTMLElement[] {
  return [...stack.querySelectorAll<HTMLElement>(":scope > .box[data-box]:not([hidden])")];
}

/// L'altezza che mostra tutto il contenuto, né più né meno. Il simulatore somma
/// le sue righe (`.box-rows`), che qui ogni vista disegna a modo suo: il
/// riquadro si mette un momento a `fit`, si legge e torna com'era.
function boxFit(el: HTMLElement): number {
  const { h } = el.dataset;
  const px = el.style.getPropertyValue("--h");
  const scrolled = [el.querySelector<HTMLElement>(":scope > .box-b"), el.parentElement?.parentElement ?? null].map(
    (x) => [x, x?.scrollTop ?? 0] as const,
  );
  el.dataset.h = "fit";
  el.style.removeProperty("--h");
  const height = el.offsetHeight;
  if (h === undefined) delete el.dataset.h;
  else el.dataset.h = h;
  if (px) el.style.setProperty("--h", px);
  for (const [x, top] of scrolled) if (x && x.scrollTop !== top) x.scrollTop = top;
  return Math.max(BOX_MIN, height);
}

const o01 = (v: number): number => Math.min(1, Math.max(0, v));

/// Un'altezza a molla da `from` a `to`. `flex` ferma chi è a filo, che
/// altrimenti seguirebbe lo spazio e non la corsa. `minHeight` non c'è nel
/// prototipo: là chi entra o esce si ferma ai 76 px minimi di `.box`, e fa
/// d'un colpo il resto della strada.
const heightPose =
  (from: number, to: number) =>
  (k: number): Keyframe => ({ height: `${from + (to - from) * k}px`, minHeight: "0px", flex: "0 0 auto" });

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
    change,
    getFileGroup,
    hasFile,
    onNewTab,
    reveal,
    onStill,
  } = options;

  const runs = openRuns(lifetime, onStill);
  // A parte: fermare i riquadri non spegne la scheda che si è appena accesa.
  const flashes = openRuns(lifetime);
  /// Le immagini dei riquadri che escono, per vista.
  const leaving = new Map<string, HTMLElement>();
  const boxOf = (viewId: string): HTMLElement | null =>
    stack.querySelector<HTMLElement>(`:scope > .box[data-box="${viewId}"]`);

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
  /// Le view che ci sono: un riquadro senza la sua non si vede, e chi riordina
  /// conta i posti che si vedono.
  const available = new Set(views.map((v) => v.id));

  /// Un'altezza che cambia non salta: il riquadro cresce o si stringe, e gli
  /// altri gli vanno dietro (`setH` del prototipo). `pick` riceve l'altezza a
  /// riposo: a metà di una corsa quella che si vede non è di nessuno, e non
  /// deve finire nella disposizione.
  /// Differenza dal prototipo: là una seconda altezza chiesta a metà corsa si
  /// misura sulla prima corsa, che copre l'arrivo, e alla fine salta.
  const resize = (viewId: string, pick: (rest: number) => BoxHeight): void => {
    const tab = currentActiveTab();
    if (!tab) return;
    const all = visibleBoxes(stack);
    const moves = canMove();
    const was = moves ? all.map((el) => el.offsetHeight) : [];
    runs.settle();
    const measured = new Map<string, number>();
    for (const el of all) {
      const id = el.dataset.box;
      if (id) measured.set(id, Math.max(BOX_MIN, el.offsetHeight || BOX_MIN));
    }
    const h = pick(measured.get(viewId) ?? BOX_MIN);
    change((now) => withHeight(now, tab.id, viewId, h, measured));
    if (!moves) return;
    // Prima tutte le letture, poi le corse: una corsa partita sporca il layout.
    const next = all.map((el) => el.offsetHeight);
    all.forEach((el, i) => {
      if (!el.hidden && Math.abs(next[i]! - was[i]!) > 0.5) runs.spring(el, heightPose(was[i]!, next[i]!));
    });
  };
  const setHeight = (viewId: string, h: BoxHeight): void => resize(viewId, () => h);

  /// Fa uscire il riquadro che `act` toglie da questa scheda (`removeBox` del
  /// prototipo). Là il riquadro vero resta finché non si è chiuso; qui la
  /// disposizione cambia subito e a uscire è una sua immagine inerte, nel suo
  /// posto nella pila: non prende fuoco né clic, e un secondo gesto, un
  /// ridisegno o «Annulla» trovano già lo stato nuovo.
  const leave = (viewId: string, act: () => void): void => {
    const el = boxOf(viewId);
    const height = el && !el.hidden && canMove() ? el.offsetHeight : 0;
    if (!el || height === 0) {
      act();
      return;
    }
    // Se stava ancora entrando, esce da dov'era.
    const opacity = runs.moving().includes(el) ? parseFloat(getComputedStyle(el).opacity) : 1;
    const copy = stillCopy(el);
    act();
    if (!el.hidden || !el.isConnected) return;
    const ghost = copy.node;
    delete ghost.dataset.box;
    delete ghost.dataset.viewId;
    el.after(ghost);
    copy.restoreScroll();
    leaving.set(viewId, ghost);
    runs.spring(
      ghost,
      (k) => ({
        height: `${height * (1 - o01(k))}px`,
        minHeight: "0px",
        marginBottom: `${-8 * o01(k)}px`,
        flex: "0 0 auto",
        opacity: opacity * (1 - o01(k * 1.6)),
        overflow: "hidden",
      }),
      {
        presence: true,
        onEnd: () => {
          ghost.remove();
          if (leaving.get(viewId) === ghost) leaving.delete(viewId);
        },
      },
    );
  };

  /// Il riquadro che esce aveva il fuoco (il suo menu lo rende al bottone):
  /// passa al vicino, o al «+», invece di cadere in cima alla pagina.
  const handFocus = (viewId: string, act: () => void): void => {
    const el = boxOf(viewId);
    const active = document.activeElement;
    const held = el !== null && el.contains(active);
    const all = visibleBoxes(stack);
    const at = el ? all.indexOf(el) : -1;
    act();
    if (!held || (el.isConnected && !el.hidden)) return;
    // Il gesto può averlo già portato altrove.
    if (document.activeElement !== active && document.activeElement !== document.body) return;
    const near = [...all.slice(at + 1), ...all.slice(0, Math.max(0, at)).reverse()].find((x) => x.isConnected && !x.hidden);
    (near?.querySelector<HTMLElement>(".box-grip") ?? addBtn).focus({ preventScroll: true });
  };

  let viewFrame = 0;
  lifetime.add(() => cancelAnimationFrame(viewFrame));
  const intoView = (el: HTMLElement): void => {
    if (el.hidden || !el.isConnected) return;
    el.scrollIntoView?.({ block: "nearest", behavior: motionLevel() === "reduced" ? "auto" : "smooth" });
  };

  /// Le altezze ferme mentre si trascina: chi è a filo non si allarga nel posto
  /// lasciato libero, e i posti restano dove il puntatore li ha visti.
  let frozen: HTMLElement[] = [];
  const thaw = (): void => {
    for (const el of frozen) {
      el.style.height = "";
      el.style.flex = "";
    }
    frozen = [];
  };
  const freeze = (): void => {
    runs.settle();
    frozen = visibleBoxes(stack);
    const heights = frozen.map((el) => el.offsetHeight);
    frozen.forEach((el, i) => {
      el.style.height = `${heights[i]}px`;
      el.style.flex = "0 0 auto";
    });
  };
  lifetime.add(thaw);

  const stepBox = (viewId: string, dir: -1 | 1): void => {
    const tab = currentActiveTab();
    if (!tab) return;
    const rows = shownBoxes(tab, available);
    const idx = rows.findIndex((b) => b.view === viewId);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= rows.length) return;

    const currentEl = stack.querySelector<HTMLElement>(`:scope > .box[data-box="${viewId}"]`);
    const active = document.activeElement;
    const heldCls =
      active instanceof HTMLElement && currentEl?.contains(active)
        ? active.className.split(" ")[0] ?? ""
        : "";

    liftStep(visibleBoxes(stack), () => {
      change((now) => {
        const there = now.tabs.find((x) => x.id === tab.id);
        const at = there ? shownBoxes(there, available).findIndex((b) => b.view === viewId) : -1;
        return at < 0 || at + dir < 0 ? now : movedBox(now, tab.id, viewId, at + dir, available);
      });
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
    if (withBox(getLayout(), tab.id, view, "fit") === getLayout()) return;
    // Rimesso mentre esce: riparte dall'altezza a cui era arrivato.
    const from = leaving.get(viewId)?.offsetHeight ?? 0;
    change((now) => withBox(now, tab.id, view, "fit"));

    const el = boxOf(viewId);
    if (!el || el.hidden) return;
    // Un riquadro lungo nasce a un'altezza comoda: il resto si scorre.
    if (el.offsetHeight > 280) change((now) => withHeight(now, tab.id, viewId, ADD_MAX, new Map()));

    const height = canMove() ? el.offsetHeight : 0;
    if (height > 0) {
      runs.spring(
        el,
        (k) => ({
          height: `${height * o01(k)}px`,
          minHeight: "0px",
          flex: "0 0 auto",
          opacity: o01(k * 1.4),
          overflow: "hidden",
        }),
        {
          from: Math.min(1, from / height),
          presence: true,
          // Il fotogramma dopo il gesto porta in vista un riquadro ancora
          // basso: arrivato alla sua altezza ne può restare fuori un pezzo.
          onEnd: (natural) => {
            if (natural) intoView(el);
          },
        },
      );
    }
    cancelAnimationFrame(viewFrame);
    viewFrame = requestAnimationFrame(() => intoView(el));
  };

  const removeBox = (viewId: string, quiet = false): void => {
    const tab = currentActiveTab();
    if (!tab) return;
    if (!tab.boxes.some((b) => b.view === viewId)) return;
    // Ciò che si toglie si ricorda ogni volta che la modifica si rifà:
    // «Annulla» rimette quello che c'era davvero.
    let gone: { readonly h: BoxHeight; readonly index: number } | null = null;
    const take = (): void =>
      change((now) => {
        const boxes = now.tabs.find((x) => x.id === tab.id)?.boxes ?? [];
        const index = boxes.findIndex((b) => b.view === viewId);
        gone = index < 0 ? null : { h: boxes[index]!.h, index };
        return withoutBox(now, tab.id, viewId);
      });
    handFocus(viewId, () => leave(viewId, take));

    if (!quiet) {
      notify(t("margine.tolto", { name: titleOf(viewId) }), "info", {
        label: t("margine.annulla"),
        run: () => {
          const view = views.find((v) => v.id === viewId);
          if (view) change((now) => (gone ? withBoxBack(now, tab, view, gone.h, gone.index) : now));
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
    const show = (): void => {
      change((now) => picked(now, toTabId));
      reveal?.(viewId);
    };
    // C'è già: spostarlo lo farebbe sparire da qui senza dire niente. La
    // scheda si apre e il riquadro si vede.
    if (dst.boxes.some((b) => b.view === viewId)) {
      show();
      return;
    }
    if (boxToTab(layout, tab.id, viewId, toTabId) === layout) return;
    handFocus(viewId, () => leave(viewId, () => change((now) => boxToTab(now, tab.id, viewId, toTabId))));
    // La scheda d'arrivo si accende un attimo: dice dov'è finito.
    const arrival = [...mtabs.querySelectorAll<HTMLElement>(".mtab[data-mtab]")].find((x) => x.dataset.mtab === toTabId);
    if (arrival) flashes.tween(arrival, [{ color: "var(--accent)" }, { color: "var(--accent)", offset: 0.6 }, {}], 900);
    notify(t("margine.spostato", { name: titleOf(viewId), tab: marginTabLabel(dst) }), "info", {
      label: t("margine.mostra"),
      run: show,
    });
  };

  const openBoxMenu = (el: HTMLElement, anchor: HTMLElement): void => {
    const viewId = el.dataset.box;
    const tab = currentActiveTab();
    if (!viewId || !tab) return;
    const rows = shownBoxes(tab, available);
    const idx = rows.findIndex((b) => b.view === viewId);
    const box = rows[idx];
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
        disabled: idx === rows.length - 1,
        run: () => stepBox(viewId, 1),
      },
      ...siblings.map((sib, i): MenuItem => ({
        label: marginTabLabel(sib),
        icon: marginIconName(sib.icon),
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
      items.push({ label: t(hasFile?.() ? "margine.nessunaScheda" : "margine.nessunFile.menu"), disabled: true, run: () => {} }, fresh("vault", true));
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
    // Le guide si misurano a riposo.
    runs.settle();

    const others = visibleBoxes(stack).filter((x) => x !== el);
    const hasOtherFill = shownBoxes(tab, available).some((b) => b.view !== viewId && b.h === "fill");
    const restHeight = others.reduce((acc, x) => acc + x.offsetHeight + 8, 8);
    const fillH = stackBox.clientHeight - restHeight;

    const cands: EdgeSnapCandidate[] = [];
    if (!hasOtherFill && fillH >= BOX_MIN) {
      cands.push({ h: fillH, say: t("margine.guida.fondo"), mode: "fill" });
    }
    cands.push({ h: boxFit(el), say: t("margine.guida.contenuto"), mode: "fit" });
    for (const o of others) {
      const oid = o.dataset.box;
      if (!oid) continue;
      if (tab.boxes.find((b) => b.view === oid)?.h === "fill") continue;
      cands.push({ h: o.offsetHeight, say: t("margine.guida.come", { name: titleOf(oid) }) });
    }
    const vp = stackBox.getBoundingClientRect();
    const top = el.getBoundingClientRect().top;
    for (const [frac, say] of [
      [1 / 3, "margine.guida.terzo"],
      [1 / 2, "margine.guida.meta"],
      [2 / 3, "margine.guida.dueTerzi"],
    ] as const) {
      const h = Math.round(vp.top + vp.height * frac - top);
      if (h >= BOX_MIN) cands.push({ h, say: t(say) });
    }

    const prevH = el.dataset.h;
    const prevPx = el.style.getPropertyValue("--h");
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
        if (snap?.mode === "fill") setHeight(viewId, "fill");
        else if (snap?.mode === "fit") setHeight(viewId, "fit");
        else setHeight(viewId, height);
      },
      cancel: () => {
        if (prevH === undefined) delete el.dataset.h;
        else el.dataset.h = prevH;
        if (prevPx) el.style.setProperty("--h", prevPx);
        else el.style.removeProperty("--h");
      },
      lifetime,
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
        const { tabs } = getLayout();
        return [...mtabs.querySelectorAll<HTMLElement>(".mtab[data-mtab]:not(.over)")].flatMap((btn) => {
          const to = tabs.find((x) => x.id === btn.dataset.mtab);
          if (!to || to.id === tab.id || to.group !== tab.group) return [];
          return [{ el: btn, say: t("margine.spostaQui", { tab: marginTabLabel(to) }) }];
        });
      },
      freeze,
      thaw,
      drop: (to) => {
        change((now) => movedBox(now, tab.id, viewId, to, available));
      },
      dropOn: (tabEl) => {
        const dstId = tabEl.dataset.mtab;
        if (dstId) moveBox(viewId, dstId);
      },
      click: () => {
        const grip = target.closest<HTMLElement>(".box-grip");
        if (grip) openBoxMenu(box, grip);
      },
      lifetime,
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
      if (e.key === "ArrowDown") {
        e.preventDefault();
        resize(viewId, (rest) => Math.min(BOX_MAX, rest + step));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        resize(viewId, (rest) => Math.max(BOX_MIN, rest - step));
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

  const redrawn = (shown: ReadonlySet<string>): void => {
    for (const el of runs.moving()) if (el instanceof HTMLElement && el.hidden) runs.stop(el);
    for (const [viewId, ghost] of [...leaving]) if (shown.has(viewId)) runs.stop(ghost);
  };

  return { openAddMenu, setHeight, stepBox, addBox, removeBox, moveBox, settle: runs.settle, redrawn };
}
