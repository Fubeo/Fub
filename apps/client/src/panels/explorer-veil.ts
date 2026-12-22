// Il velo della cartella, la pastiglia della riga scelta e i puntini dei file
// aperti nell'albero (`PLAN-ui/src/tree.js` 79, 100, 116; `tree.css` 43–47, 87–91).
//
// Monta un solo `i.tree-veil` e un solo `i.sel-glide` nella lista dell'albero:
// - il velo segue la cartella aperta su cui passa il puntatore (o che ha il
//   fuoco), misurando solo al cambio di cartella (O(1) su 10 000 righe);
// - la pastiglia scorre sulla riga `aria-selected="true"` con `createGlider`;
// - ogni file aperto porta `.row-open` accanto al nome (tenue se nascosto,
//   d'accento se visibile in un riquadro).
import { t } from "../i18n/strings";
import { GLIDE, createGlider, motionLevel, springValue } from "../moto";
import { activeDoc, documents, layout } from "../state/layout";
import { on } from "../state/store";
import { openLifetime } from "../ui/lifetime";
import { setTooltip } from "../ui/tooltip";

export interface OpenDocsSnapshot {
  open: ReadonlySet<string>;
  visible: ReadonlySet<string>;
}

export interface ExplorerVeilOptions {
  openDocs?: () => OpenDocsSnapshot;
}

export interface ExplorerVeilHandle {
  readonly veilEl: HTMLElement;
  readonly glideEl: HTMLElement;
  sync(animate?: boolean): void;
  activeFolder(): HTMLElement | null;
  destroy(): void;
}

/// I file aperti nei riquadri e quelli visibili in primo piano.
export function currentOpenDocs(): OpenDocsSnapshot {
  const open = new Set<string>();
  const visible = new Set<string>();
  for (const [id, pane] of Object.entries(layout.panes)) {
    for (const doc of documents(pane)) open.add(doc);
    const active = activeDoc(id);
    if (active) visible.add(active);
  }
  return { open, visible };
}

/// La distanza verticale di `el` rispetto all'antenato `host` senza forzare
/// layout multipli quando il genitore è già `host`.
function offsetTopIn(el: HTMLElement, host: HTMLElement): number {
  let top = 0;
  let cur: HTMLElement | null = el;
  while (cur && cur !== host) {
    top += cur.offsetTop;
    cur = cur.offsetParent as HTMLElement | null;
  }
  return top;
}

/// La cartella aperta più vicina a un bersaglio dentro `list`.
function openFolderOf(target: EventTarget | null, list: HTMLElement): HTMLElement | null {
  if (!(target instanceof Element) || !list.contains(target)) return null;
  const item = target.closest<HTMLElement>('li[role="treeitem"][aria-expanded="true"]');
  return item && list.contains(item) ? item : null;
}

/// Aggiorna i puntini `.row-open` sui file aperti dentro `list`.
export function markOpenRows(list: HTMLElement, snap: OpenDocsSnapshot): void {
  for (const row of list.querySelectorAll<HTMLElement>(".tree-row")) {
    const li = row.closest<HTMLElement>('li[role="treeitem"]');
    const path = li?.dataset.page ?? row.dataset.path;
    if (!path) continue;
    const isOpen = snap.open.has(path);
    let mark = row.querySelector<HTMLElement>(":scope > .row-open");
    if (!isOpen) {
      mark?.remove();
      continue;
    }
    const name = row.querySelector<HTMLElement>(":scope > .row-name");
    if (!name) continue;
    const isVisible = snap.visible.has(path);
    if (!mark) {
      mark = document.createElement("span");
      mark.className = "row-open";
      mark.setAttribute("aria-hidden", "true");
      mark.append(document.createElement("i"));
      name.after(mark);
    }
    mark.toggleAttribute("data-vis", isVisible);
    setTooltip(mark, t(isVisible ? "finestra.tree.open_visible" : "finestra.tree.open_hidden"));
  }
}

export function mountExplorerVeil(
  list: HTMLElement,
  options: ExplorerVeilOptions = {},
): ExplorerVeilHandle {
  const life = openLifetime();
  const readOpenDocs = options.openDocs ?? currentOpenDocs;

  const veilEl = document.createElement("i");
  veilEl.className = "tree-veil";
  veilEl.setAttribute("aria-hidden", "true");

  const glideEl = document.createElement("i");
  glideEl.className = "sel-glide";
  glideEl.setAttribute("aria-hidden", "true");

  const ensureChrome = (): void => {
    if (!list.contains(veilEl)) list.prepend(veilEl);
    if (!list.contains(glideEl)) list.prepend(glideEl);
  };
  ensureChrome();

  const glider = createGlider(list, glideEl, { lifetime: life });
  life.add(() => glider.dispose());

  let curY = 0;
  let curW = 0;
  let curH = 0;
  const paintVeil = (): void => {
    veilEl.style.transform = `translate(0px, ${curY.toFixed(2)}px)`;
    veilEl.style.width = `${Math.max(0, curW).toFixed(2)}px`;
    veilEl.style.height = `${Math.max(0, curH).toFixed(2)}px`;
  };

  const ySpring = springValue({
    spring: GLIDE,
    initial: 0,
    onUpdate: (v) => {
      curY = v;
      paintVeil();
    },
    lifetime: life,
  });
  const hSpring = springValue({
    spring: GLIDE,
    initial: 0,
    onUpdate: (v) => {
      curH = v;
      paintVeil();
    },
    lifetime: life,
  });

  let hovered: HTMLElement | null = null;
  let focused: HTMLElement | null = null;
  let active: HTMLElement | null = null;
  let hideTimer: number | undefined;
  let syncing = false;

  life.add(() => window.clearTimeout(hideTimer));

  const placeVeil = (animate: boolean): void => {
    const candidate = hovered ?? focused;
    const valid = candidate !== null
      && candidate.isConnected
      && list.contains(candidate)
      && candidate.getAttribute("aria-expanded") === "true"
      ? candidate
      : null;

    if (!valid) {
      if (active !== null || veilEl.hasAttribute("data-on")) {
        active = null;
        veilEl.removeAttribute("data-on");
        window.clearTimeout(hideTimer);
        hideTimer = window.setTimeout(() => {
          ySpring.stop();
          hSpring.stop();
        }, 220);
      }
      return;
    }

    window.clearTimeout(hideTimer);
    const wasOff = active === null;
    active = valid;
    const top = offsetTopIn(valid, list);
    const width = list.clientWidth;
    const height = valid.offsetHeight;
    curW = width;

    if (!animate || wasOff || motionLevel() === "reduced") {
      ySpring.jump(top);
      hSpring.jump(height);
      paintVeil();
    } else {
      ySpring.set(top);
      hSpring.set(height);
      paintVeil();
    }
    veilEl.setAttribute("data-on", "");
  };

  const placeSelection = (animate: boolean): void => {
    const selected = list.querySelector<HTMLElement>('li[role="treeitem"][aria-selected="true"] > .tree-row');
    glider.to(selected, { instant: !animate });
  };

  const sync = (animate = true): void => {
    if (life.closed || syncing) return;
    syncing = true;
    try {
      ensureChrome();
      markOpenRows(list, readOpenDocs());
      placeSelection(animate);
      placeVeil(animate);
    } finally {
      syncing = false;
    }
  };

  life.listen(list, "pointerover", (event) => {
    const next = openFolderOf(event.target, list);
    if (next === hovered) return;
    hovered = next;
    placeVeil(true);
  });

  life.listen(list, "pointerleave", () => {
    if (hovered === null) return;
    hovered = null;
    placeVeil(true);
  });

  life.listen(list, "focusin", (event) => {
    const next = openFolderOf(event.target, list);
    if (next === focused) return;
    focused = next;
    placeVeil(true);
  });

  life.listen(list, "focusout", (event) => {
    const related = (event as FocusEvent).relatedTarget;
    if (related instanceof Node && list.contains(related)) return;
    if (focused === null) return;
    focused = null;
    placeVeil(true);
  });

  const observer = new MutationObserver(() => sync(true));
  observer.observe(list, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-selected", "aria-expanded"],
  });
  life.add(() => observer.disconnect());
  // `layout` cambia anche ad ogni cambio di scheda: aggiorna i puntini dei
  // file aperti senza interrompere con `instant: true` la corsa della pastiglia.
  life.add(on("layout", () => {
    if (!life.closed) markOpenRows(list, readOpenDocs());
  }));
  life.add(on("active-doc", () => {
    queueMicrotask(() => {
      if (!life.closed) sync(true);
    });
  }));

  sync(false);

  return {
    veilEl,
    glideEl,
    sync,
    activeFolder: () => active,
    destroy: () => {
      life.close();
      veilEl.remove();
      glideEl.remove();
    },
  };
}

const mounted = new WeakMap<HTMLElement, ExplorerVeilHandle>();

/// Monta una sola volta il velo e la pastiglia su `list`, alla prima riga
/// disegnata. Li smonta `releaseExplorerVeil`, che chiama chi possiede l'albero.
export function ensureExplorerVeil(list: HTMLElement): ExplorerVeilHandle {
  const existing = mounted.get(list);
  if (existing) return existing;
  const handle = mountExplorerVeil(list);
  mounted.set(list, handle);
  return handle;
}

/// Smonta il velo di `list`: senza, l'osservatore dell'albero e l'ascolto della
/// finestra restano vivi dopo la chiusura del pannello, e con loro la shell.
export function releaseExplorerVeil(list: HTMLElement): void {
  mounted.get(list)?.destroy();
  mounted.delete(list);
}
