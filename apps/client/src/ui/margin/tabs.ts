// Le schede del margine (`piano/cornice-margine`, T10):
// due gruppi (file a sinistra, Vault a destra), luce scorrevole `.thumb`,
// raccoglitore `⋯N` quando lo spazio non basta, modifica sul posto di nome e
// figura, menu contestuale, riordino e cancellazione con Annulla.
import { t, type Key } from "../../i18n/strings";
import { createGlider, type Glider } from "../../moto/glider";
import { iconEl } from "../icons";
import { openLifetime, type Lifetime } from "../lifetime";
import { marginIconName, mountMarginIcons } from "./icons";
import { showContextMenu, type MenuItem } from "../menu";
import { notify } from "../notify";
import { setTooltip } from "../tooltip";
import {
  defaultLayout,
  movedTab,
  picked,
  renamedTab,
  TAB_ICONS,
  TAB_NAME_MAX,
  withIcon,
  withoutTab,
  withTab,
  type MarginGroup,
  type MarginLayout,
  type MarginTab,
} from "./model";

export interface MarginTabsOptions {
  readonly container: HTMLElement;
  readonly lifetime: Lifetime;
  readonly getLayout: () => MarginLayout;
  readonly setLayout: (next: MarginLayout) => void;
  readonly getFileGroup: () => MarginGroup | null;
  readonly onOpenAddMenu?: (anchor: HTMLElement, keyboard: boolean) => void;
}

export interface MarginTabsHandle {
  sync(fileGroup: MarginGroup | null, activeTab: MarginTab | null, animate?: boolean): void;
  focus(): boolean;
  startNewTab(group: MarginGroup): void;
}

export function marginTabLabel(tab: MarginTab): string {
  if (tab.name !== null) return tab.name;
  const key = `margine.tab.${tab.id}` as Key;
  const translated = t(key);
  return translated === key ? tab.id : translated;
}

export function mountMarginTabs(options: MarginTabsOptions): MarginTabsHandle {
  const { container, lifetime, getLayout, setLayout, getFileGroup, onOpenAddMenu } = options;
  mountMarginIcons(lifetime);

  let thumbEl = container.querySelector<HTMLElement>(":scope > .thumb");
  if (!thumbEl) {
    thumbEl = document.createElement("i");
    thumbEl.className = "thumb";
    thumbEl.setAttribute("aria-hidden", "true");
    container.prepend(thumbEl);
  }
  const glider: Glider = createGlider(container, thumbEl, { lifetime });

  let editingTabId: string | null = null;
  let lastSig = "";
  let renderLife: Lifetime | null = null;
  lifetime.add(() => {
    renderLife?.close();
    renderLife = null;
  });

  const placeThumb = (instant: boolean): void => {
    const selected = container.querySelector<HTMLElement>('.mtab[aria-selected="true"]:not(.over)');
    glider.to(selected, { instant });
  };

  const fitTabs = (): void => {
    const groups = container.querySelectorAll<HTMLElement>(".mgroup");
    if (groups.length === 0) return;
    container.classList.remove("tight");
    for (const btn of container.querySelectorAll<HTMLElement>(".mtab.over")) {
      btn.classList.remove("over");
    }
    for (const more of container.querySelectorAll<HTMLElement>(".mmore")) {
      more.hidden = true;
    }

    const avail = container.clientWidth;
    if (avail <= 0) return;

    container.classList.add("fit");
    const overflowed = (): boolean => container.scrollWidth > avail + 1;

    for (const gKey of ["ctx", "vault"] as const) {
      const grp = container.querySelector<HTMLElement>(`.mgroup[data-g="${gKey}"]`);
      if (!grp) continue;
      const moreBtn = grp.querySelector<HTMLButtonElement>(".mmore");
      const btns = [...grp.querySelectorAll<HTMLButtonElement>(".mtab:not(.mmore)")];
      const hidden: HTMLButtonElement[] = [];
      for (let i = btns.length - 1; i >= 0 && overflowed(); i--) {
        const candidate = btns[i]!;
        if (candidate.getAttribute("aria-selected") === "true") continue;
        candidate.classList.add("over");
        hidden.push(candidate);
        if (moreBtn) {
          moreBtn.hidden = false;
          const b = moreBtn.querySelector("b");
          if (b) b.textContent = String(hidden.length);
        }
      }
    }

    if (overflowed()) {
      container.classList.add("tight");
    }
    container.classList.remove("fit");
    placeThumb(true);
  };

  // `sync` non misura subito: la misura delle schede e della pastiglia legge
  // il layout, e lì costringe il browser a ricalcolare l'intera pagina mentre
  // l'avvio la sta ancora costruendo (tre volte a ogni avvio, circa 50 ms a
  // CPU 4×, e ognuna si butta col nodo dopo). Una richiesta di fotogramma la
  // fa una volta sola prima del disegno, quando il layout serve comunque: lo
  // schermo non vede mai le schede non sistemate. Senza fotogrammi (test
  // senza `requestAnimationFrame`) misura subito come prima.
  let fitFrame = 0;
  let fitAnimate = false;
  const fitNow = (): void => {
    fitFrame = 0;
    fitTabs();
    placeThumb(!fitAnimate);
    fitAnimate = false;
  };
  const scheduleFit = (animateThumb: boolean): void => {
    fitAnimate ||= animateThumb;
    const view = container.ownerDocument.defaultView;
    if (!view || typeof view.requestAnimationFrame !== "function") {
      fitNow();
      return;
    }
    if (fitFrame === 0) fitFrame = view.requestAnimationFrame(fitNow);
  };
  lifetime.add(() => {
    if (fitFrame !== 0) container.ownerDocument.defaultView?.cancelAnimationFrame(fitFrame);
    fitFrame = 0;
  });

  // Le figure della scheda in una griglia da sei, sotto il bottone della
  // figura (`iconPick` del simulatore, `.context-menu.icon-pick`): un clic
  // sceglie e il fuoco torna nel campo del nome, che resta aperto.
  let pickEl: HTMLElement | null = null;
  let pickLife: Lifetime | null = null;
  const closeIconPicker = (): void => {
    pickLife?.close();
    pickLife = null;
    pickEl?.remove();
    pickEl = null;
  };
  lifetime.add(closeIconPicker);
  const openIconPicker = (anchor: HTMLElement, current: string, pick: (icon: string) => void): void => {
    closeIconPicker();
    const life = openLifetime();
    pickLife = life;
    const menu = document.createElement("div");
    menu.className = "context-menu icon-pick";
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", t("margine.tab.figura"));
    for (const iconName of TAB_ICONS) {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "option");
      b.dataset.icon = iconName;
      b.setAttribute("aria-selected", String(iconName === current));
      const label = t(`margine.figura.${iconName}` as Key);
      b.setAttribute("aria-label", label);
      setTooltip(b, label);
      const svg = iconEl(marginIconName(iconName));
      if (svg) b.append(svg);
      menu.append(b);
    }
    document.body.append(menu);
    const at = anchor.getBoundingClientRect();
    const left = Math.max(6, Math.min(at.left - 6, window.innerWidth - menu.offsetWidth - 6));
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(at.bottom + 6)}px`;
    pickEl = menu;
    // Il fuoco resta nel campo del nome.
    life.listen(menu, "mousedown", (e) => e.preventDefault());
    life.listen(menu, "click", (e) => {
      const target = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-icon]") : null;
      const chosen = target?.dataset.icon;
      if (!chosen) return;
      for (const b of menu.querySelectorAll<HTMLElement>("[data-icon]")) {
        b.setAttribute("aria-selected", String(b === target));
      }
      pick(chosen);
    });
    life.listen(menu, "keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        pick(current);
      }
    });
  };

  // La scheda si modifica dov'è, come nel prototipo (`editTab` del simulatore):
  // il bottone lascia il posto a uno `span` (un campo dentro un `<button>` non si
  // scrive in tutti i motori), la figura diventa un bottone che apre le figure,
  // il nome un campo. Nome e figura si salvano insieme: Invio, uscire dal campo
  // o un gesto altrove confermano; Esc lascia tutto com'era.
  const startEdit = (tab: MarginTab, btn: HTMLButtonElement): void => {
    if (editingTabId !== null) return;
    editingTabId = tab.id;
    const box = document.createElement("span");
    box.className = "mtab editing";
    box.dataset.mtab = tab.id;
    box.setAttribute("aria-selected", btn.getAttribute("aria-selected") ?? "true");

    const icoBtn = document.createElement("button");
    icoBtn.type = "button";
    icoBtn.className = "mtab-ico";
    icoBtn.setAttribute("aria-label", t("margine.tab.figura"));
    icoBtn.setAttribute("aria-haspopup", "listbox");
    let icon = tab.icon;
    const paintIcon = (): void => {
      const svg = iconEl(marginIconName(icon)) ?? iconEl("outline");
      icoBtn.replaceChildren(...(svg ? [svg] : []));
    };
    paintIcon();

    const input = document.createElement("input");
    input.type = "text";
    input.className = "mtab-in";
    input.maxLength = TAB_NAME_MAX;
    input.value = marginTabLabel(tab);
    input.spellcheck = false;
    input.autocomplete = "off";
    input.setAttribute("aria-label", t("margine.tab.nome"));

    box.append(icoBtn, input);
    btn.replaceWith(box);

    const editLife = openLifetime();
    renderLife?.add(() => editLife.close());

    // Il menu delle figure vive fuori dalla scheda: chi ci clicca o ci porta il
    // fuoco sta ancora modificando.
    const inside = (node: EventTarget | Node | null): boolean =>
      node instanceof Node && (box.contains(node) || (pickEl?.contains(node) ?? false));

    let finished = false;
    const finish = (commit: boolean): void => {
      if (finished) return;
      finished = true;
      editingTabId = null;
      editLife.close();
      closeIconPicker();
      lastSig = "";
      if (commit) {
        const raw = input.value.trim();
        const defKey = `margine.tab.${tab.id}` as Key;
        const nextName = raw.length === 0 || raw === t(defKey) ? null : raw;
        let next = renamedTab(getLayout(), tab.id, nextName);
        if (icon !== tab.icon) next = withIcon(next, tab.id, icon);
        setLayout(next);
      } else {
        setLayout(getLayout());
      }
      if (!box.isConnected || document.activeElement === document.body || inside(document.activeElement)) {
        container.querySelector<HTMLButtonElement>(`.mtab[data-mtab="${tab.id}"]`)?.focus({ preventScroll: true });
      }
    };

    editLife.listen(icoBtn, "click", (e) => {
      e.stopPropagation();
      if (pickEl) {
        closeIconPicker();
        input.focus();
        return;
      }
      openIconPicker(icoBtn, icon, (picked) => {
        icon = picked;
        paintIcon();
        closeIconPicker();
        input.focus();
      });
    });
    editLife.listen(box, "keydown", (e) => {
      // La tastiera della scheda (frecce, riordino) non deve muoversi mentre si scrive.
      e.stopPropagation();
      if (e.key === "Enter" && e.target === input) {
        // Senza preventDefault l'Invio arriverebbe anche alla scheda appena
        // ridisegnata, e la riaprirebbe.
        e.preventDefault();
        finish(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      }
    });
    // Durante `focusout` il fuoco non è ancora arrivato: si guarda dopo.
    editLife.listen(box, "focusout", () => {
      const timer = setTimeout(() => {
        if (!finished && !inside(document.activeElement)) finish(true);
      }, 0);
      editLife.add(() => clearTimeout(timer));
    });
    // Un gesto altrove conferma, come uscire dal campo.
    editLife.listen(
      document,
      "pointerdown",
      (e) => {
        if (!inside(e.target)) finish(true);
      },
      { capture: true },
    );

    input.focus();
    input.select();
  };

  /** Toglie la scheda, coi suoi riquadri; a ogni gruppo ne resta almeno una. «Annulla» la rimette. */
  const deleteTab = (tab: MarginTab): void => {
    const prev = getLayout();
    if (prev.tabs.filter((x) => x.group === tab.group).length < 2) return;
    const next = withoutTab(prev, tab.id);
    if (next === prev) return;
    setLayout(next);
    const boxes = tab.boxes.length;
    notify(
      boxes === 0
        ? t("margine.tab.eliminata", { name: marginTabLabel(tab) })
        : t(boxes === 1 ? "margine.tab.eliminataUno" : "margine.tab.eliminataMolti", { name: marginTabLabel(tab), n: boxes }),
      "info",
      { label: t("margine.annulla"), run: () => setLayout(prev) },
    );
  };

  /** Il menu di una scheda, come `tabMenuM` del simulatore: nome, riquadri, schede nuove, posto, quelle di serie. */
  const openTabMenu = (tab: MarginTab, at: HTMLElement | MouseEvent, btn: HTMLButtonElement, keyboard = false): void => {
    const layout = getLayout();
    const siblings = layout.tabs.filter((x) => x.group === tab.group);
    const idx = siblings.findIndex((x) => x.id === tab.id);
    const pick = (): void => {
      if (btn.getAttribute("aria-selected") !== "true") setLayout(picked(getLayout(), tab.id));
    };

    const items: MenuItem[] = [
      {
        label: t("margine.tab.nomeFigura"),
        icon: marginIconName("pencil"),
        hint: "F2",
        run: () => {
          pick();
          const fresh = container.querySelector<HTMLButtonElement>(`.mtab[data-mtab="${tab.id}"]`) ?? btn;
          startEdit(tab, fresh);
        },
      },
      ...(onOpenAddMenu
        ? [
            {
              label: t("margine.tab.aggiungiRiquadro"),
              icon: "plus",
              run: () => {
                pick();
                const add = container.closest(".insp-head")?.querySelector<HTMLElement>('[data-act="box-add"]');
                onOpenAddMenu(add ?? btn, keyboard);
              },
            },
          ]
        : []),
      {
        label:
          tab.group === "vault"
            ? t("margine.tab.nuovaVault")
            : t("margine.tab.nuovaPer", { kind: t(`margine.gruppo.${tab.group}` as Key) }),
        icon: "plus",
        run: () => startNewTab(tab.group),
      },
      {
        label: t("margine.tab.sinistra"),
        icon: "arrow-left",
        separator: true,
        disabled: idx <= 0,
        run: () => setLayout(movedTab(getLayout(), tab.id, idx - 1)),
      },
      {
        label: t("margine.tab.destra"),
        icon: "arrow-right",
        disabled: idx < 0 || idx >= siblings.length - 1,
        run: () => setLayout(movedTab(getLayout(), tab.id, idx + 1)),
      },
      {
        label: t("margine.tab.ripristina"),
        icon: "margine-rimetti",
        separator: true,
        run: () => {
          const prev = getLayout();
          setLayout(defaultLayout());
          notify(t("margine.tab.ripristinate"), "info", { label: t("margine.annulla"), run: () => setLayout(prev) });
        },
      },
      {
        label: t("margine.tab.elimina"),
        icon: "trash",
        danger: true,
        disabled: siblings.length < 2,
        run: () => deleteTab(tab),
      },
    ];
    showContextMenu(at, items, { label: t("margine.tab.menuLabel", { name: marginTabLabel(tab) }) });
  };

  const startNewTab = (group: MarginGroup): void => {
    const { layout: next, id } = withTab(getLayout(), group, t("margine.tab.nuova"), "note");
    setLayout(picked(next, id));
    const btn = container.querySelector<HTMLButtonElement>(`.mtab[data-mtab="${id}"]`);
    const created = getLayout().tabs.find((x) => x.id === id);
    if (btn && created) startEdit(created, btn);
  };

  const makeTabButton = (tab: MarginTab, selected: boolean, life: Lifetime): HTMLButtonElement => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mtab";
    btn.setAttribute("role", "tab");
    btn.dataset.mtab = tab.id;
    btn.setAttribute("aria-selected", String(selected));
    btn.tabIndex = selected ? 0 : -1;
    const label = marginTabLabel(tab);
    const vault = tab.group === "vault";
    btn.setAttribute("aria-label", vault ? t("margine.tab.ariaVault", { name: label }) : label);
    setTooltip(
      btn,
      selected && !vault ? t("margine.tab.altroClic") : vault ? t("margine.tab.tipVault", { name: label }) : label,
    );
    const svg = iconEl(marginIconName(tab.icon)) ?? iconEl("outline");
    if (svg) btn.append(svg);
    const span = document.createElement("span");
    span.textContent = label;
    btn.append(span);

    life.listen(btn, "click", () => {
      if (editingTabId === tab.id) return;
      if (selected && tab.group !== "vault") {
        startEdit(tab, btn);
        return;
      }
      setLayout(picked(getLayout(), tab.id));
    });
    life.listen(btn, "contextmenu", (e) => {
      e.preventDefault();
      openTabMenu(tab, e, btn);
    });
    return btn;
  };

  const makeMoreButton = (gKey: "ctx" | "vault", life: Lifetime): HTMLButtonElement => {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "mtab mmore";
    more.setAttribute("role", "tab");
    more.setAttribute("aria-selected", "false");
    more.dataset.more = gKey;
    more.tabIndex = -1;
    more.hidden = true;
    more.setAttribute("aria-haspopup", "menu");
    more.setAttribute("aria-expanded", "false");
    const svg = iconEl("more");
    if (svg) more.append(svg);
    const count = document.createElement("b");
    more.append(count);

    life.listen(more, "click", () => {
      const grp = more.closest<HTMLElement>(".mgroup");
      if (!grp) return;
      const hiddenIds = [...grp.querySelectorAll<HTMLButtonElement>(".mtab.over")]
        .map((b) => b.dataset.mtab)
        .filter((id): id is string => Boolean(id));
      const layout = getLayout();
      const items: MenuItem[] = hiddenIds
        .map((id) => layout.tabs.find((x) => x.id === id))
        .filter((x): x is MarginTab => Boolean(x))
        .map((tab) => ({
          label: marginTabLabel(tab),
          icon: tab.icon,
          run: () => setLayout(picked(getLayout(), tab.id)),
        }));
      if (items.length > 0) showContextMenu(more, items, { label: t("margine.schede") });
    });
    return more;
  };

  // Navigazione da tastiera tra le schede e riordino con Ctrl+Shift+←/→
  lifetime.listen(container, "keydown", (e) => {
    if (editingTabId !== null) return;
    const target = e.target instanceof Element ? e.target.closest<HTMLButtonElement>(".mtab[data-mtab]") : null;
    if (!target) return;
    const tabId = target.dataset.mtab;
    if (!tabId) return;

    if (e.ctrlKey && e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const layout = getLayout();
      const tab = layout.tabs.find((x) => x.id === tabId);
      if (!tab) return;
      const sibs = layout.tabs.filter((x) => x.group === tab.group);
      const idx = sibs.findIndex((x) => x.id === tabId);
      const nextIdx = e.key === "ArrowLeft" ? idx - 1 : idx + 1;
      if (nextIdx < 0 || nextIdx >= sibs.length) return;
      e.preventDefault();
      setLayout(movedTab(layout, tabId, nextIdx));
      container.querySelector<HTMLButtonElement>(`.mtab[data-mtab="${tabId}"]`)?.focus();
      return;
    }

    const allBtns = [...container.querySelectorAll<HTMLButtonElement>(".mtab[data-mtab]:not(.over)")];
    const idx = allBtns.indexOf(target);
    if (idx < 0) return;
    const tab = getLayout().tabs.find((x) => x.id === tabId);
    if (tab && e.key === "F2") {
      e.preventDefault();
      startEdit(tab, target);
      return;
    }
    if (tab && e.key === "Delete") {
      e.preventDefault();
      deleteTab(tab);
      return;
    }
    if (tab && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) {
      e.preventDefault();
      openTabMenu(tab, target, target, true);
      return;
    }
    // Ai capi della fila le frecce si fermano, come nel simulatore: non si ricomincia dall'altra parte.
    let next: HTMLButtonElement | undefined;
    if (e.key === "ArrowRight") next = allBtns[idx + 1];
    else if (e.key === "ArrowLeft") next = allBtns[idx - 1];
    else if (e.key === "Home") next = allBtns[0];
    else if (e.key === "End") next = allBtns[allBtns.length - 1];
    else return;

    e.preventDefault();
    const nextId = next?.dataset.mtab;
    if (nextId) {
      setLayout(picked(getLayout(), nextId));
      container.querySelector<HTMLButtonElement>(`.mtab[data-mtab="${nextId}"]`)?.focus();
    }
  });

  // La rotella sopra un gruppo passa alla scheda vicina, come `mtabsEl` del
  // simulatore: somma i giri, scatta a 50 e non più spesso di 70 ms, si ferma
  // ai capi; sopra un gruppo che non ha la scheda scelta torna alla sua.
  // Differenza voluta: l'accumulo si azzera dopo 350 ms dall'ultimo giro, non
  // dall'ultimo scatto; nel simulatore un touchpad (giri piccoli) non scatta mai.
  const wheel = { acc: 0, at: -Infinity, last: -Infinity };
  lifetime.listen(
    container,
    "wheel",
    (e) => {
      if (editingTabId !== null) return;
      const grp = e.target instanceof Element ? e.target.closest<HTMLElement>(".mgroup") : null;
      if (!grp) return;
      const ids = [...grp.querySelectorAll<HTMLButtonElement>(".mtab[data-mtab]")]
        .map((b) => b.dataset.mtab)
        .filter((id): id is string => Boolean(id));
      if (ids.length === 0) return;
      e.preventDefault();
      const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (e.timeStamp - wheel.last > 350) wheel.acc = 0;
      wheel.last = e.timeStamp;
      wheel.acc += d;
      if (Math.abs(wheel.acc) < 50 || e.timeStamp - wheel.at < 70) return;
      const here = grp.querySelector<HTMLButtonElement>('.mtab[data-mtab][aria-selected="true"]')?.dataset.mtab;
      const at = here ? ids.indexOf(here) : -1;
      const layout = getLayout();
      const group = layout.tabs.find((x) => x.id === ids[0])?.group;
      const kept = group === "vault" ? layout.vtab : group ? layout.last[group] : undefined;
      const next =
        at < 0
          ? kept && ids.includes(kept) ? kept : ids[0]
          : ids[Math.min(ids.length - 1, Math.max(0, at + Math.sign(wheel.acc)))];
      wheel.acc = 0;
      wheel.at = e.timeStamp;
      if (next && next !== here) setLayout(picked(getLayout(), next));
    },
    { passive: false },
  );

  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => fitTabs());
    ro.observe(container);
    lifetime.add(() => ro.disconnect());
  }

  const sync = (
    fileGroup: MarginGroup | null,
    activeTab: MarginTab | null,
    animateThumb = true,
  ): void => {
    if (editingTabId !== null) return;
    const layout = getLayout();
    const sig = `${fileGroup ?? ""}|${activeTab?.id ?? ""}|${layout.tabs.map((x) => `${x.id}:${x.group}:${x.name ?? ""}:${x.icon}`).join(",")}`;
    if (sig === lastSig) return;
    lastSig = sig;

    renderLife?.close();
    const life = openLifetime();
    renderLife = life;

    // Preserva `.thumb` in cima al container.
    for (const child of [...container.children]) {
      if (child !== thumbEl) child.remove();
    }

    const ctxGroup = document.createElement("div");
    ctxGroup.className = "mgroup";
    ctxGroup.dataset.g = "ctx";
    ctxGroup.setAttribute("role", "presentation");

    const ctxTabs = fileGroup ? layout.tabs.filter((tab) => tab.group === fileGroup) : [];
    if (!fileGroup || ctxTabs.length === 0) {
      const none = document.createElement("span");
      none.className = "mnone";
      none.textContent = t("margine.nessunFileBreve");
      setTooltip(none, t("margine.nessunFileTip"));
      ctxGroup.append(none);
    } else {
      for (const tab of ctxTabs) {
        ctxGroup.append(makeTabButton(tab, activeTab?.id === tab.id, life));
      }
      ctxGroup.append(makeMoreButton("ctx", life));
    }
    container.append(ctxGroup);

    const spacer = document.createElement("span");
    spacer.className = "grow";
    spacer.setAttribute("role", "presentation");
    container.append(spacer);

    const vaultGroup = document.createElement("div");
    vaultGroup.className = "mgroup";
    vaultGroup.dataset.g = "vault";
    vaultGroup.setAttribute("role", "presentation");
    for (const tab of layout.tabs.filter((tab) => tab.group === "vault")) {
      vaultGroup.append(makeTabButton(tab, activeTab?.id === tab.id, life));
    }
    vaultGroup.append(makeMoreButton("vault", life));
    container.append(vaultGroup);

    scheduleFit(animateThumb);
  };

  const focus = (): boolean => {
    const activeBtn =
      container.querySelector<HTMLButtonElement>('.mtab[aria-selected="true"]') ??
      container.querySelector<HTMLButtonElement>(".mtab[data-mtab]");
    if (!activeBtn) return false;
    activeBtn.focus();
    return true;
  };

  void getFileGroup;
  return { sync, focus, startNewTab };
}
