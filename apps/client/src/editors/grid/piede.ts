// Il piede del foglio di calcolo: linguette colorate con l'ombra che scivola,
// «+» per un foglio nuovo, rinomina sul posto e somme della selezione (`PLAN.md` Piano 7 T40).
// Porting tipato di `xlTabs`/`xlTabPlace`/`xlSheetRename`/`xlStats` e di `.xl-foot`
// (`PLAN-ui/src/xlsx-edit.js` 50–55, 328–353, 397–401; `xlsx-ops.js` 432–450).

import { ofNight } from "../../kit/office-bar/palettes";
import { t } from "../../i18n/strings";
import { animate } from "../../moto/animate";
import { createGlider } from "../../moto/glider";
import { motionLevel } from "../../moto/level";
import { SPRINGS } from "../../moto/spring";
import { declareField } from "../../state/open-fields";
import { composingKey } from "../../kit/ime";
import { keepFieldHistory } from "../../ui/field-history";
import { iconEl } from "../../ui/icons";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { piedeText } from "./piede-strings";

export interface FooterSheet {
  readonly id: string;
  readonly name: string;
}

export interface FooterTabColor {
  readonly id: string;
  readonly color: string | null;
}

/// Le somme della selezione, già scritte: le celle piene, quante hanno un
/// numero, e somma e media nel formato con cui il foglio le mostra.
export interface FooterSelectionStats {
  readonly count: number;
  readonly numbers: number;
  readonly sum: string;
  readonly average: string;
}

export interface FooterDeps {
  readonly lifetime?: Lifetime;
  readonly debounceMs?: number;
  readonly readOnly?: () => boolean;
  /// Se il foglio attivo si può rinominare adesso (di serie: non in sola lettura).
  readonly canRename?: () => boolean;
  readonly onSelect: (sheetId: string) => void;
  readonly onInsertSheet?: () => void;
  /// Vero se il nome è stato preso; falso se il foglio lo rifiuta: il campo
  /// resta aperto col nome scritto, come nel prototipo.
  readonly onRenameSheet?: (sheetId: string, name: string) => Promise<boolean> | boolean;
  /// Rende il fuoco alla griglia (dopo un clic su una linguetta o una rinomina).
  readonly onDone?: () => void;
  readonly fetchTabColors?: () => Promise<readonly FooterTabColor[] | null>;
  readonly fetchSelectionStats?: () => Promise<FooterSelectionStats | null>;
}

export interface FooterController {
  setSheets(sheets: readonly FooterSheet[], activeId: string): void;
  select(activeId: string): void;
  refreshTabColors(): void;
  notifySelection(multiCell: boolean): void;
  setReadOnly(readOnly: boolean): void;
  relabel(): void;
  destroy(): void;
}

type Json = Record<string, unknown>;

const asJson = (value: unknown): Json | null => (value && typeof value === "object" ? (value as Json) : null);
const asNumber = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/// Un numero come `xlNum` del prototipo: intero senza decimali, altrimenti due,
/// con le migliaia separate.
export function footerNumber(value: number, locale: string): string {
  const digits = Number.isInteger(value) ? 0 : 2;
  return new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: true }).format(value);
}

/// Le somme del piede dalla risposta di `fub.cellSide`: soltanto per un
/// intervallo contato per intero (`partial` non dice il totale vero). La somma
/// e la media scritte dal provider nel formato della cella attiva (valuta,
/// percentuale) vincono su quelle scritte qui.
export function footerStats(json: unknown, locale: string): FooterSelectionStats | null {
  const side = asJson(json);
  if (!side || side.kind !== "range" || side.partial === true) return null;
  const count = asNumber(side.filled);
  if (count <= 0) return null;
  const stats = asJson(side.stats);
  const numbers = asNumber(stats?.numbers);
  const formatted = asJson(stats?.formatted);
  const say = (key: "sum" | "average"): string => {
    const shown = formatted?.[key];
    return typeof shown === "string" && shown !== "" ? shown : footerNumber(asNumber(stats?.[key]), locale);
  };
  return numbers > 0 ? { count, numbers, sum: say("sum"), average: say("average") } : { count, numbers: 0, sum: "", average: "" };
}

/// I colori delle linguette dalla risposta di `fub.sheetTabs`.
export function footerTabColors(json: unknown): FooterTabColor[] | null {
  const sheets = asJson(json)?.sheets;
  if (!Array.isArray(sheets)) return null;
  const out: FooterTabColor[] = [];
  for (const item of sheets) {
    const sheet = asJson(item);
    if (!sheet || typeof sheet.id !== "string") continue;
    out.push({ id: sheet.id, color: typeof sheet.color === "string" && sheet.color !== "" ? sheet.color : null });
  }
  return out;
}

export function mountFooter(host: HTMLElement, deps: FooterDeps): FooterController {
  const life = openLifetime();
  deps.lifetime?.add(() => life.close());

  const doc = host.ownerDocument;
  host.classList.add("xl-foot");

  const tabsEl = doc.createElement("div");
  tabsEl.className = "xl-sheets";
  tabsEl.setAttribute("role", "tablist");

  const thumbEl = doc.createElement("i");
  thumbEl.className = "xl-sthumb";
  thumbEl.setAttribute("aria-hidden", "true");
  tabsEl.append(thumbEl);

  const addBtn = doc.createElement("button");
  addBtn.type = "button";
  addBtn.className = "gb xl-add";
  addBtn.dataset.add = "";
  const plusIcon = iconEl("plus");
  if (plusIcon) addBtn.append(plusIcon);
  else addBtn.textContent = "+";

  const statsEl = doc.createElement("span");
  statsEl.className = "xl-stats";
  statsEl.setAttribute("aria-live", "polite");

  host.replaceChildren(tabsEl, addBtn, statsEl);

  // L'ombra della linguetta attiva scivola con la molla `snap`, come
  // `x.tabSlide(…, 'snap')` del prototipo.
  const glider = createGlider(tabsEl, thumbEl, { spring: SPRINGS.snap, lifetime: life });

  let sheets: readonly FooterSheet[] = [];
  let activeId = "";
  let readOnly = deps.readOnly ? deps.readOnly() : false;
  const tabColors = new Map<string, string | null>();
  let colorGen = 0;
  let statsGen = 0;
  let statsTimer: ReturnType<typeof setTimeout> | null = null;
  let statsShown = "";
  let lastStats: FooterSelectionStats | null = null;
  let editingId: string | null = null;
  /// Il campo del nome aperto: `cancel` lo chiude senza dare il nome,
  /// `forget` smette soltanto di dichiararlo.
  let renaming: { readonly cancel: () => void; readonly forget: () => void } | null = null;
  life.add(() => renaming?.forget());

  const relabel = () => {
    tabsEl.setAttribute("aria-label", piedeText("sheets"));
    addBtn.setAttribute("aria-label", piedeText("insertSheet"));
    addBtn.dataset.tip = piedeText("insertSheet");
    statsShown = "";
  };
  relabel();

  const syncAddButton = () => {
    addBtn.hidden = readOnly || !deps.onInsertSheet;
  };
  syncAddButton();

  const tabOf = (sheetId: string) =>
    tabsEl.querySelector<HTMLButtonElement>(`.xl-st[data-sheet-id="${CSS.escape(sheetId)}"]`);

  const placeThumb = (glide: boolean) => {
    const btn = tabOf(activeId);
    glider.to(btn, { instant: !glide });
    showActive();
  };

  /// La linguetta scelta si porta in vista dentro la fila che scorre.
  const showActive = () => {
    const btn = tabOf(activeId);
    if (btn && typeof btn.scrollIntoView === "function") btn.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  // La finestra che si stringe, o le somme che compaiono, tolgono posto alle
  // linguette: quella scelta resta in vista. Chi le scorre non cambia la
  // misura della fila, e nessuno gliele sposta.
  if (typeof ResizeObserver !== "undefined") {
    let shownWidth = -1;
    const observer = new ResizeObserver(() => {
      const width = tabsEl.clientWidth;
      if (width === shownWidth) return;
      shownWidth = width;
      if (editingId === null) showActive();
    });
    observer.observe(tabsEl);
    life.add(() => observer.disconnect());
  }

  const paintDot = (dot: HTMLElement, color: string | null) => {
    if (color) {
      dot.style.setProperty("--c", color);
      dot.style.setProperty("--cn", ofNight(color));
    } else {
      // `.xl-dot[style]` si accende con un attributo anche vuoto: va tolto.
      dot.removeAttribute("style");
    }
  };

  const applyColorsToDom = () => {
    for (const btn of tabsEl.querySelectorAll<HTMLButtonElement>(".xl-st")) {
      const dot = btn.querySelector<HTMLElement>(".xl-dot");
      if (dot) paintDot(dot, tabColors.get(btn.dataset.sheetId ?? "") ?? null);
    }
  };

  const markSelected = () => {
    for (const btn of tabsEl.querySelectorAll<HTMLButtonElement>(".xl-st")) {
      const on = btn.dataset.sheetId === activeId;
      btn.setAttribute("aria-selected", String(on));
      btn.tabIndex = on ? 0 : -1;
    }
  };

  /// Le linguette dei fogli di adesso. Quella di un foglio che c'era resta il
  /// suo pulsante, e se l'ordine è lo stesso non si muove: chi preme una
  /// linguetta mentre un nome si chiude perderebbe il clic.
  const renderTabs = () => {
    const kept = new Map([...tabsEl.querySelectorAll<HTMLButtonElement>(".xl-st")].map((btn) => [btn.dataset.sheetId, btn]));
    const buttons = sheets.map((s) => {
      const btn = kept.get(s.id) ?? doc.createElement("button");
      btn.type = "button";
      btn.className = "xl-st";
      btn.setAttribute("role", "tab");
      btn.dataset.sheetId = s.id;
      btn.dataset.tip = s.name;
      const dot = btn.querySelector<HTMLElement>(".xl-dot") ?? doc.createElement("i");
      dot.className = "xl-dot";
      paintDot(dot, tabColors.get(s.id) ?? null);
      const label = btn.querySelector<HTMLElement>(".xl-st-name") ?? doc.createElement("span");
      label.className = "xl-st-name";
      label.removeAttribute("style");
      label.textContent = s.name;
      if (!kept.has(s.id)) btn.append(dot, label);
      return btn;
    });
    const next = [thumbEl, ...buttons];
    if (next.length !== tabsEl.children.length || next.some((el, at) => tabsEl.children[at] !== el)) tabsEl.replaceChildren(...next);
    markSelected();
    placeThumb(false);
  };

  const canRename = () => !readOnly && Boolean(deps.onRenameSheet) && (deps.canRename ? deps.canRename() : true);

  const startRename = (sheetId: string) => {
    if (editingId || !canRename()) return;
    const sheet = sheets.find((s) => s.id === sheetId);
    const btn = tabOf(sheetId);
    const span = btn?.querySelector<HTMLElement>(".xl-st-name");
    if (!sheet || !btn || !span) return;
    editingId = sheetId;
    const input = doc.createElement("input");
    input.type = "text";
    input.value = sheet.name;
    input.spellcheck = false;
    input.setAttribute("aria-label", piedeText("sheetName"));
    btn.classList.add("editing");
    // Lo `span` resta e tiene il posto; il campo gli sta sopra, col nome
    // dov'era (`.xl-st.editing > .xl-st-name`).
    const place = doc.createTextNode(sheet.name);
    span.replaceChildren(place, input);
    input.focus();
    input.select();
    placeThumb(false);

    let over = false;
    /// Il foglio sta rispondendo: vero se ha preso il nome.
    let asking: Promise<boolean> | null = null;
    // Uscire dal campo scrive il nome, e chiudere Fub pure.
    const undeclare = declareField({
      name: () => piedeText("sheetName"),
      at: () => (input.isConnected ? input : host),
      holds: () => !over && (asking !== null || (input.isConnected && input.value.trim() !== "" && input.value.trim() !== sheet.name)),
      text: () => (asking ? null : input.value),
      commit: async () => {
        end(true);
        if (await asking === false) throw new Error(t("document.held_refused"));
      },
    });
    /// Chi ha lasciato il nome per un altro campo: il fuoco è suo, non della griglia.
    let gone: Element | null = null;
    const close = () => {
      over = true;
      undeclare();
      renaming = null;
      editingId = null;
      if (life.closed) return;
      const there = doc.activeElement === doc.body ? gone : doc.activeElement;
      const elsewhere = there !== null && there.isConnected && !host.contains(there);
      renderTabs();
      if (!elsewhere) deps.onDone?.();
    };
    const end = (save: boolean) => {
      if (over || asking) return;
      const name = input.value.trim();
      if (!save || name === sheet.name) {
        close();
        return;
      }
      asking = Promise.resolve(deps.onRenameSheet?.(sheetId, name) ?? false).then(
        (taken) => {
          asking = null;
          if (life.closed || over) return true;
          if (taken) {
            close();
            return true;
          }
          // Il nome non va: la linguetta scuote la testa e il campo resta.
          if (motionLevel() !== "reduced") {
            btn.animate?.([{ translate: "0" }, { translate: "-3px" }, { translate: "3px" }, { translate: "0" }], 180);
          }
          if (input.isConnected) input.focus();
          return false;
        },
        () => {
          asking = null;
          if (!life.closed && !over) close();
          return true;
        },
      );
    };

    renaming = {
      // Anche mentre il foglio sta rispondendo: la sua risposta non trova più
      // un campo da chiudere o da rimettere a fuoco.
      cancel: () => {
        if (!over) close();
      },
      // Il foglio non c'è più: una risposta in ritardo non deve chiudere il
      // campo di un'altra linguetta.
      forget: () => {
        over = true;
        undeclare();
      },
    };

    input.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (composingKey(ev) || keepFieldHistory(ev)) return;
      if (ev.key === "Enter") {
        ev.preventDefault();
        end(true);
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        end(false);
      }
    });
    input.addEventListener("input", () => {
      place.data = input.value;
      // Svuotato o quasi, il campo resta largo 48 px (12 stanno fuori dal nome,
      // `.xl-st-name > input`). Aprendolo no: un nome corto allargherebbe la
      // linguetta e sposterebbe le vicine.
      span.style.minWidth = "36px";
      placeThumb(false);
    });
    input.addEventListener("blur", (ev) => {
      gone = ev.relatedTarget instanceof Element ? ev.relatedTarget : null;
      end(true);
    });
    input.addEventListener("click", (ev) => ev.stopPropagation());
    input.addEventListener("dblclick", (ev) => ev.stopPropagation());
  };

  const renderStats = (stats: FooterSelectionStats | null) => {
    lastStats = stats;
    const parts: [string, string][] = [];
    if (stats && stats.count > 0) {
      if (stats.numbers > 1) {
        parts.push([piedeText("average"), stats.average], [piedeText("count"), String(stats.count)], [piedeText("sum"), stats.sum]);
      } else {
        parts.push([piedeText("count"), String(stats.count)]);
      }
    }
    // Come `x.stats.dataset.t` del prototipo: lo stesso testo non si riscrive,
    // e la regione viva non lo ridice.
    const key = JSON.stringify(parts);
    if (key === statsShown) return;
    statsShown = key;
    statsEl.replaceChildren(
      ...parts.map(([label, value]) => {
        const span = doc.createElement("span");
        const bold = doc.createElement("b");
        bold.textContent = value;
        span.append(`${label} `, bold);
        return span;
      }),
    );
  };

  const clearStatsTimer = () => {
    if (statsTimer !== null) {
      clearTimeout(statsTimer);
      statsTimer = null;
    }
  };

  const choose = (id: string, glide: boolean) => {
    if (id === activeId) return;
    activeId = id;
    markSelected();
    placeThumb(glide);
    deps.onSelect(id);
  };

  life.listen(tabsEl, "click", (ev) => {
    const btn = ev.target instanceof Element ? ev.target.closest<HTMLButtonElement>(".xl-st") : null;
    const id = btn?.dataset.sheetId;
    if (!id || btn.classList.contains("editing")) return;
    choose(id, true);
    deps.onDone?.();
  });

  life.listen(tabsEl, "dblclick", (ev) => {
    const btn = ev.target instanceof Element ? ev.target.closest<HTMLButtonElement>(".xl-st") : null;
    const id = btn?.dataset.sheetId;
    if (id) startRename(id);
  });

  life.listen(tabsEl, "keydown", (ev) => {
    const ke = ev as KeyboardEvent;
    if (editingId || (ke.target instanceof Element && ke.target.closest("input"))) return;
    const idx = sheets.findIndex((s) => s.id === activeId);
    if (idx < 0) return;
    let nextIdx = -1;
    if (ke.key === "ArrowRight") nextIdx = Math.min(idx + 1, sheets.length - 1);
    else if (ke.key === "ArrowLeft") nextIdx = Math.max(idx - 1, 0);
    else if (ke.key === "Home") nextIdx = 0;
    else if (ke.key === "End") nextIdx = sheets.length - 1;
    else if (ke.key === "F2") {
      ke.preventDefault();
      startRename(activeId);
      return;
    } else return;
    ke.preventDefault();
    ke.stopPropagation();
    const target = sheets[nextIdx]!;
    choose(target.id, true);
    tabOf(target.id)?.focus();
  });

  life.listen(addBtn, "click", () => {
    if (!readOnly) deps.onInsertSheet?.();
  });

  life.add(() => {
    clearStatsTimer();
    colorGen += 1;
    statsGen += 1;
    editingId = null;
    host.classList.remove("xl-foot");
    host.replaceChildren();
  });

  const refreshTabColors = () => {
    if (!deps.fetchTabColors || life.closed) return;
    const gen = ++colorGen;
    void deps.fetchTabColors().then(
      (list) => {
        if (life.closed || gen !== colorGen || !list) return;
        tabColors.clear();
        for (const item of list) tabColors.set(item.id, item.color);
        applyColorsToDom();
      },
      () => {},
    );
  };

  const notifySelection = (multiCell: boolean) => {
    if (life.closed) return;
    clearStatsTimer();
    const gen = ++statsGen;
    if (!multiCell || !deps.fetchSelectionStats) {
      renderStats(null);
      return;
    }
    statsTimer = setTimeout(() => {
      statsTimer = null;
      void deps.fetchSelectionStats!().then(
        (stats) => {
          if (!life.closed && gen === statsGen) renderStats(stats);
        },
        () => {
          if (!life.closed && gen === statsGen) renderStats(null);
        },
      );
    }, deps.debounceMs ?? 200);
  };

  return {
    setSheets(nextSheets, nextActiveId) {
      const before = new Set(sheets.map((s) => s.id));
      const added = sheets.length > 0 && !before.has(nextActiveId);
      sheets = nextSheets;
      activeId = nextActiveId;
      if (editingId && nextSheets.some((s) => s.id === editingId)) return;
      // Il foglio che si rinominava non c'è più: il suo campo se ne va.
      renaming?.forget();
      renaming = null;
      editingId = null;
      renderTabs();
      // Il foglio appena inserito entra con la molla `soft`, come in `xlSheetAdd`.
      const fresh = added ? tabOf(nextActiveId) : null;
      if (fresh) animate(fresh, { from: { opacity: 0, scale: 0.8 }, spring: "soft" });
    },
    select(nextActiveId) {
      if (activeId === nextActiveId) return;
      activeId = nextActiveId;
      markSelected();
      placeThumb(true);
    },
    refreshTabColors,
    notifySelection,
    setReadOnly(ro) {
      readOnly = ro;
      syncAddButton();
      // Un nome a metà non si può più dare: il campo aperto rifiuterebbe ogni
      // uscita e terrebbe il riquadro.
      if (ro) renaming?.cancel();
    },
    relabel() {
      relabel();
      renderStats(lastStats);
    },
    destroy() {
      life.close();
    },
  };
}
