// Le schede del margine (`piano/cornice-margine`, T10):
// due gruppi (file a sinistra, Vault a destra), luce scorrevole `.thumb`,
// raccoglitore `⋯N` quando lo spazio non basta, modifica sul posto di nome e
// figura, menu contestuale, riordino e cancellazione con Annulla.
import { t, type Key } from "../../i18n/strings";
import { animate } from "../../moto/animate";
import { createGlider, type Glider } from "../../moto/glider";
import { DURATION } from "../../moto/spring";
import { keepFieldHistory } from "../field-history";
import { iconEl } from "../icons";
import { declareField } from "../../state/open-fields";
import { openLifetime, type Lifetime } from "../lifetime";
import { marginIconName, mountMarginIcons } from "./icons";
import { showContextMenu, type MenuItem } from "../menu";
import { notify } from "../notify";
import { setTooltip } from "../tooltip";
import {
  groupTab,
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
import { canMove, EASE, openRuns } from "./motion";
import { resetLayout, withoutReset, withTabBack } from "./undo";
import type { MarginEdit } from "./vault-layout";

/// La larghezza minima della scheda scelta col nome accorciato: lo stesso valore della pelle.
const TAB_NAME_MIN = 68;

export interface MarginTabsOptions {
  readonly container: HTMLElement;
  readonly lifetime: Lifetime;
  readonly getLayout: () => MarginLayout;
  /// Cambia la disposizione. La modifica può rifarsi su un'altra: cerca per id ciò che tocca.
  readonly change: (edit: MarginEdit) => void;
  readonly getFileGroup: () => MarginGroup | null;
  /// C'è un file a fuoco, anche di un tipo senza schede?
  readonly hasFile?: () => boolean;
  /// L'id della scheda che nasce adesso, quando il conto della disposizione non basta.
  readonly newTabId?: () => string | undefined;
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
  const { container, lifetime, getLayout, change, getFileGroup, hasFile, newTabId, onOpenAddMenu } = options;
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

  /* ——— quando le schede non ci stanno (`fitTabs` del simulatore) ———
     Prima si accorcia il nome della scheda scelta (fino a TAB_NAME_MIN); poi le
     ultime della fila vanno nel «⋯N» in fondo al loro gruppo, cominciando dal
     gruppo che ne mostra di più (a parità, dal Vault). La scheda ricordata di
     ogni gruppo resta sempre in fila. Se nemmeno così c'è posto, la scheda
     scelta mostra solo la figura. */
  const runs = openRuns(lifetime);
  /// L'inchiostro delle schede: a parte dalle larghezze, perché una corsa
  /// nuova sullo stesso bottone ferma quella di prima.
  const inks = openRuns(lifetime);
  const fitTabs = (instant = true): void => {
    // Una larghezza a metà corsa non è una misura.
    runs.settle();
    const layout = getLayout();
    const fileGroup = getFileGroup();
    const groups = [...container.querySelectorAll<HTMLElement>(".mgroup")].flatMap((el) => {
      const g: MarginGroup | null = el.dataset.g === "vault" ? "vault" : fileGroup;
      const more = el.querySelector<HTMLButtonElement>(".mmore");
      if (!g || !more) return [];
      const pinned = groupTab(layout, g)?.id;
      return [{ g, more, pinned, tabs: [...el.querySelectorAll<HTMLElement>(":scope > .mtab[data-mtab]")] }];
    });
    if (groups.length === 0) return;
    container.classList.remove("tight");
    const ed = container.querySelector<HTMLElement>(".mtab.editing > .mtab-name");
    if (ed) {
      ed.style.maxWidth = "";
      ed.style.minWidth = ed.dataset.least ?? "";
    }
    for (const G of groups) {
      for (const tab of G.tabs) tab.classList.remove("over");
      G.more.hidden = true;
    }
    if (container.clientWidth <= 0) return;

    // Le misure a riposo: niente si stringe, il nome della scelta è intero.
    container.classList.add("fit");
    const row = [...container.querySelectorAll<HTMLElement>(".mgroup")].pop()!;
    const width = new Map(groups.flatMap((G) => G.tabs.map((tab) => [tab, tab.offsetWidth] as const)));
    const edW = ed?.offsetWidth ?? 0;
    const selected = container.querySelector<HTMLElement>('.mgroup[data-g="ctx"] .mtab[aria-selected="true"]:not(.editing)');
    const give = selected ? Math.max(0, (width.get(selected) ?? 0) - TAB_NAME_MIN) : 0;
    // Di quanto la fila esce a destra, accorciato il nome.
    let excess = row.getBoundingClientRect().right - container.getBoundingClientRect().right - give;
    if (excess > 0) {
      const probe = groups[0]!.more;
      probe.hidden = false;
      probe.querySelector("b")!.textContent = "9";
      const moreW = probe.offsetWidth + 2;
      probe.hidden = true;
      const out = (G: (typeof groups)[number]): HTMLElement[] =>
        G.tabs.filter((tab) => !tab.classList.contains("over") && tab.dataset.mtab !== G.pinned);
      while (excess > 0) {
        const G = groups
          .filter((x) => out(x).length > 0)
          .sort((a, b) => out(b).length - out(a).length || (a.g === "vault" ? -1 : 1))[0];
        if (!G) break;
        const tab = out(G).pop()!;
        if (G.more.hidden) {
          G.more.hidden = false;
          excess += moreW;
        }
        tab.classList.add("over");
        excess -= (width.get(tab) ?? 0) + 2;
      }
      for (const G of groups) {
        const n = G.tabs.filter((tab) => tab.classList.contains("over")).length;
        if (n === 0) continue;
        G.more.querySelector("b")!.textContent = String(n);
        const kind = t(`margine.gruppo.${G.g}` as Key);
        G.more.setAttribute(
          "aria-label",
          G.g === "vault"
            ? t(n === 1 ? "margine.altre.vaultUna" : "margine.altre.vault", { n })
            : t(n === 1 ? "margine.altre.perUna" : "margine.altre.per", { n, kind }),
        );
        setTooltip(G.more, t(n === 1 ? "margine.altre.una" : "margine.altre", { n }));
      }
      if (excess > 0 && ed) {
        // Un nome lungo scorre dentro il suo campo, la fila non si taglia.
        const narrowed = Math.max(34, edW - excess);
        excess -= edW - narrowed;
        ed.style.minWidth = "";
        ed.style.maxWidth = `${narrowed}px`;
      }
      if (excess > 0) container.classList.add("tight");
    }
    container.classList.remove("fit");
    placeThumb(instant);
  };

  /// Le larghezze delle schede prima che se ne scelga un'altra, finché il
  /// fotogramma non le confronta con quelle nuove; `null` se la fila cambia
  /// senza una scelta: allora non corre niente (`setTab` del prototipo).
  let before: { widths: Map<string, number>; chosen: string | undefined } | null = null;
  const widths = (): Map<HTMLElement, number> =>
    new Map([...container.querySelectorAll<HTMLElement>("button.mtab[data-mtab]")].map((el) => [el, el.offsetWidth]));
  /// Sceglie una scheda col gesto: la luce ci scorre e le larghezze si danno
  /// il cambio con la molla. La misura qui si fa solo a una scelta, coi bottoni
  /// ancora fermi sullo schermo; un'altra scelta prima del fotogramma tiene la
  /// prima misura.
  const pickTab = (id: string): void => {
    if (canMove() && before === null) {
      before = {
        widths: new Map([...widths()].map(([el, w]) => [el.dataset.mtab!, w])),
        chosen: container.querySelector<HTMLElement>('.mtab[aria-selected="true"]')?.dataset.mtab,
      };
    }
    change((now) => picked(now, id));
    if (fitFrame === 0) before = null;
  };
  const growTabs = (from: NonNullable<typeof before>): void => {
    for (const [el, to] of widths()) {
      const id = el.dataset.mtab!;
      const was = from.widths.get(id) ?? 0;
      // Nel prototipo la scheda resta la stessa e il suo inchiostro cambia con la
      // `transition` del CSS; qui il bottone è nuovo, e quella non parte.
      const on = el.getAttribute("aria-selected") === "true";
      if (on !== (id === from.chosen)) {
        inks.tween(el, [{ color: on ? "var(--muted)" : "var(--text)" }, {}], DURATION.state);
      }
      if (was > 0 && to > 0 && Math.abs(to - was) > 0.5) {
        // `minWidth` non c'è nel prototipo: là la scheda scelta parte già dai
        // suoi 68 px minimi, con un salto. Senza il minimo, `flex` la tiene
        // alla larghezza della corsa: altrimenti la fila la schiaccia.
        runs.spring(el, (k) => ({ width: `${was + (to - was) * k}px`, minWidth: "0px", flex: "0 0 auto" }));
      }
    }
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
    const from = fitAnimate ? before : null;
    before = null;
    fitAnimate = false;
    // La luce legge il suo arrivo prima che le larghezze si mettano a correre.
    fitTabs(from === null);
    if (from) growTabs(from);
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
    animate(menu, { from: { opacity: 0 }, duration: DURATION.state, easing: EASE, lifetime: life });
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

    // Il nome tiene il posto, invisibile, e il campo gli sta sopra: la scheda è
    // larga quanto lo sarà alla fine, e il nome sta dov'era.
    const name = document.createElement("span");
    name.className = "mtab-name";
    const place = document.createTextNode(input.value);
    name.append(place, input);
    box.append(icoBtn, name);
    btn.replaceWith(box);
    // Accorciando il nome la scheda non si stringe: sta in mezzo, e la figura
    // scivolerebbe a ogni lettera tolta.
    if (name.offsetWidth > 0) name.style.minWidth = name.dataset.least = `${name.offsetWidth}px`;

    const editLife = openLifetime();
    renderLife?.add(() => editLife.close());

    // Il menu delle figure vive fuori dalla scheda: chi ci clicca o ci porta il
    // fuoco sta ancora modificando.
    const inside = (node: EventTarget | Node | null): boolean =>
      node instanceof Node && (box.contains(node) || (pickEl?.contains(node) ?? false));

    /// Il nome da scrivere: vuoto, o quello di serie, è nessun nome.
    const written = (): string | null => {
      const raw = input.value.trim();
      return raw.length === 0 || raw === t(`margine.tab.${tab.id}` as Key) ? null : raw;
    };
    const touched = (): boolean => written() !== tab.name || icon !== tab.icon;
    let finished = false;
    // Il fuoco che esce scrive un giro dopo: una ricarica non lo aspetta.
    editLife.add(declareField({
      name: () => marginTabLabel(tab),
      at: () => input,
      holds: () => input.isConnected && touched(),
      text: () => JSON.stringify([input.value, icon]),
      commit: () => finish(true),
    }));
    const finish = (commit: boolean): void => {
      if (finished) return;
      finished = true;
      editingTabId = null;
      editLife.close();
      closeIconPicker();
      lastSig = "";
      if (commit) {
        const nextName = written();
        const chosen = icon === tab.icon ? null : icon;
        change((now) => {
          const named = renamedTab(now, tab.id, nextName);
          return chosen === null ? named : withIcon(named, tab.id, chosen);
        });
      } else {
        // Niente cambia: la fila si ridisegna senza il campo.
        change((now) => now);
      }
      if (!box.isConnected || document.activeElement === document.body || inside(document.activeElement)) {
        container.querySelector<HTMLButtonElement>(`.mtab[data-mtab="${tab.id}"]`)?.focus({ preventScroll: true });
      }
    };

    // La barra si rifà (arrivano i pannelli del documento) e si porta via il
    // campo: ciò che si era scritto vale come uscendone.
    renderLife?.add(() => {
      if (!finished && touched()) finish(true);
    });

    // Il campo cresce col nome: la fila si rimisura a ogni lettera.
    editLife.listen(input, "input", () => {
      place.data = input.value;
      fitTabs();
    });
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
      if (keepFieldHistory(e)) return;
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
    // La luce va dalla scheda al campo (`placeTabs(true)` del prototipo), e un
    // nome più lungo del posto si stringe subito, non alla prima lettera.
    fitTabs(false);
  };

  const tabOf = (id: string): MarginTab | undefined => getLayout().tabs.find((x) => x.id === id);

  /** Toglie la scheda, coi suoi riquadri; a ogni gruppo ne resta almeno una. «Annulla» la rimette. */
  const deleteTab = (id: string): void => {
    const tab = tabOf(id);
    if (!tab || withoutTab(getLayout(), id) === getLayout()) return;
    // Ciò che si toglie si ricorda ogni volta che la modifica si rifà.
    let gone: { readonly tab: MarginTab; readonly index: number; readonly heir: string | undefined } | null = null;
    change((now) => {
      const next = withoutTab(now, id);
      const was = now.tabs.find((x) => x.id === id);
      gone =
        next === now || !was
          ? null
          : {
              tab: was,
              index: now.tabs.filter((x) => x.group === was.group).findIndex((x) => x.id === id),
              heir: groupTab(now, was.group)?.id === id ? groupTab(next, was.group)?.id : undefined,
            };
      return next;
    });
    const boxes = tab.boxes.length;
    notify(
      boxes === 0
        ? t("margine.tab.eliminata", { name: marginTabLabel(tab) })
        : t(boxes === 1 ? "margine.tab.eliminataUno" : "margine.tab.eliminataMolti", { name: marginTabLabel(tab), n: boxes }),
      "info",
      {
        label: t("margine.annulla"),
        run: () => change((now) => (gone ? withTabBack(now, gone.tab, gone.index, gone.heir) : now)),
      },
    );
    // Il bottone che aveva il fuoco non c'è più: va alla scheda che resta scelta.
    if (!document.activeElement || document.activeElement === document.body) focus();
  };

  /** Sposta la scheda di un posto nel suo gruppo; ai capi resta dov'è. */
  const stepTab = (id: string, dir: -1 | 1): void =>
    change((now) => {
      const group = now.tabs.find((x) => x.id === id)?.group;
      const at = now.tabs.filter((x) => x.group === group).findIndex((x) => x.id === id);
      return at < 0 || at + dir < 0 ? now : movedTab(now, id, at + dir);
    });

  /** Il menu di una scheda, come `tabMenuM` del simulatore: nome, riquadri,
      schede nuove, posto, quelle di serie. Il bottone può essere più vecchio
      della disposizione: ogni voce cerca la scheda per id quando si sceglie. */
  const openTabMenu = (id: string, at: HTMLElement | MouseEvent, btn: HTMLButtonElement, keyboard = false): void => {
    const layout = getLayout();
    const tab = tabOf(id);
    if (!tab) return;
    const siblings = layout.tabs.filter((x) => x.group === tab.group);
    const idx = siblings.findIndex((x) => x.id === tab.id);
    const pick = (): void => {
      if (btn.getAttribute("aria-selected") !== "true") pickTab(id);
    };

    const items: MenuItem[] = [
      {
        label: t("margine.tab.nomeFigura"),
        icon: marginIconName("pencil"),
        hint: "F2",
        run: () => {
          pick();
          const now = tabOf(id);
          const fresh = container.querySelector<HTMLButtonElement>(`.mtab[data-mtab="${id}"]`) ?? btn;
          if (now) startEdit(now, fresh);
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
        run: () => stepTab(id, -1),
      },
      {
        label: t("margine.tab.destra"),
        icon: "arrow-right",
        disabled: idx < 0 || idx >= siblings.length - 1,
        run: () => stepTab(id, 1),
      },
      {
        label: t("margine.tab.ripristina"),
        icon: "margine-rimetti",
        separator: true,
        run: () => {
          let before: MarginLayout | null = null;
          change((now) => resetLayout((before = now)));
          notify(t("margine.tab.ripristinate"), "info", {
            label: t("margine.annulla"),
            run: () => change((now) => (before ? withoutReset(now, before) : now)),
          });
        },
      },
      {
        label: t("margine.tab.elimina"),
        icon: "trash",
        danger: true,
        disabled: siblings.length < 2,
        run: () => deleteTab(id),
      },
    ];
    showContextMenu(at, items, { label: t("margine.tab.menuLabel", { name: marginTabLabel(tab) }) });
  };

  const startNewTab = (group: MarginGroup): void => {
    const name = t("margine.tab.nuova");
    const icon = group === "vault" ? "vault" : "note";
    const { id } = withTab(getLayout(), group, name, icon, newTabId?.());
    change((now) => picked(withTab(now, group, name, icon, id).layout, id));
    const btn = container.querySelector<HTMLButtonElement>(`.mtab[data-mtab="${id}"]`);
    const created = tabOf(id);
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
      pickTab(tab.id);
    });
    life.listen(btn, "contextmenu", (e) => {
      e.preventDefault();
      openTabMenu(tab.id, e, btn);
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

    life.listen(more, "click", (e) => {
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
          icon: marginIconName(tab.icon),
          run: () => {
            pickTab(tab.id);
            // Da tastiera il fuoco va alla scheda rientrata in fila.
            if (e.detail === 0) container.querySelector<HTMLElement>(`.mtab[data-mtab="${tab.id}"]`)?.focus({ preventScroll: true });
          },
        }));
      if (items.length === 0) return;
      more.setAttribute("aria-expanded", "true");
      showContextMenu(more, items, {
        label: more.getAttribute("aria-label") ?? t("margine.schede"),
        onClose: () => more.setAttribute("aria-expanded", "false"),
      });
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
      stepTab(tabId, e.key === "ArrowLeft" ? -1 : 1);
      container.querySelector<HTMLButtonElement>(`.mtab[data-mtab="${tabId}"]`)?.focus();
      return;
    }

    // Anche quelle nel «⋯N»: sceglierle le rimette in fila, e poi prendono il fuoco.
    const allBtns = [...container.querySelectorAll<HTMLButtonElement>("button.mtab[data-mtab]")];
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
      deleteTab(tabId);
      return;
    }
    if (tab && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) {
      e.preventDefault();
      openTabMenu(tabId, target, target, true);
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
      pickTab(nextId);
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
      if (next && next !== here) pickTab(next);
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
    const sig = `${fileGroup ?? (hasFile?.() ? "?" : "")}|${activeTab?.id ?? ""}|${layout.tabs.map((x) => `${x.id}:${x.group}:${x.name ?? ""}:${x.icon}`).join(",")}`;
    if (sig === lastSig) return;
    lastSig = sig;

    runs.settle();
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
      const file = hasFile?.() ?? fileGroup !== null;
      none.textContent = t(file ? "margine.nessunaSchedaBreve" : "margine.nessunFileBreve");
      setTooltip(none, t(file ? "margine.nessunaScheda" : "margine.nessunFileTip"));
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

  return { sync, focus, startNewTab };
}
