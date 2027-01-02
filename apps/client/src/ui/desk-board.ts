// La Scrivania a due colonne della cornice (`fub:desk`, `piano/cornice-margine`, T12).
// Disegna testata, azioni per cominciare, due colonne con divisore trascinabile,
// i cinque riquadri (Appuntate, Recenti, Compiti di oggi, Calendario, Base vera)
// e le misure locali in `desk.sizes`.
import type { ActionRef } from "../host/contract";
import { api } from "../host/ipc";
import { plural, t, type Key } from "../i18n/strings";
import { springValue, type SpringValue } from "../moto/value";
import { calendarGrid, dueLabel, type CalendarPayload } from "./calendar";
import { allCommands, displayBinding, type CommandEntry } from "./commands";
import { customRenderer, registerCustomRenderer, type OnAction } from "./custom";
import { iconEl, registerIcon } from "./icons";
import { openLifetime, type Lifetime } from "./lifetime";
import { activatable } from "./a11y";
import { mountHandover, type DeskHandover } from "./desk-redraw";
import { edgeDrag, gripEyes, liftDrag, type EdgeSnapCandidate } from "./lift";
import { openRuns } from "./margin/motion";
import { showContextMenu, type MenuItem } from "./menu";
import { followNoteFigures, noteFigure } from "./note-figure";
import { notify } from "./notify";
import { setTooltip } from "./tooltip";
import { openVaultRoot, vaultArg } from "../state/vault";
import { exactTime, relativeTime } from "./when";

export const DESK_NS = "fub:desk";
const DESK_SIZES_KEY = "desk.sizes";
const BOX_MIN = 76;
const BOX_MAX = 1600;
const SPLIT_MIN = 0.3;
const SPLIT_MAX = 0.7;
const COMPACT_H = 168;

let iconsReady = false;
export function ensureDeskIcons(): void {
  if (iconsReady) return;
  iconsReady = true;
  const defs: ReadonlyArray<readonly [string, readonly string[]]> = [
    ["type", ["M12 4.5l7.5 7.5-7.5 7.5L4.5 12z"]],
    ["desk", ["M7.25 4.5h2.5a2.75 2.75 0 0 1 2.75 2.75v2.5a2.75 2.75 0 0 1-2.75 2.75h-2.5A2.75 2.75 0 0 1 4.5 9.75v-2.5A2.75 2.75 0 0 1 7.25 4.5z", "M16 4.5h1.75a1.75 1.75 0 0 1 1.75 1.75v1a1.75 1.75 0 0 1-1.75 1.75H16a1.75 1.75 0 0 1-1.75-1.75v-1A1.75 1.75 0 0 1 16 4.5z", "M15.5 12.5h1.25a2.75 2.75 0 0 1 2.75 2.75v1.5a2.75 2.75 0 0 1-2.75 2.75h-1.5a2.75 2.75 0 0 1-2.75-2.75v-1.25", "M6.25 15.5h2a1.75 1.75 0 0 1 1.75 1.75v.5a1.75 1.75 0 0 1-1.75 1.75h-2a1.75 1.75 0 0 1-1.75-1.75v-.5A1.75 1.75 0 0 1 6.25 15.5z"]],
    ["caret-up", ["M7.25 14.25L12 9.5l4.75 4.75"]],
    ["arrow-left", ["M19 12H5.25M10.75 6.5L5.25 12l5.5 5.5"]],
    ["arrow-right", ["M5 12h13.75M13.25 6.5l5.5 5.5-5.5 5.5"]],
  ];
  for (const [name, paths] of defs) {
    try {
      registerIcon(name, paths);
    } catch {
      // Già registrata.
    }
  }
}

interface DeskHeadPayload {
  readonly today: string;
  readonly week: number;
  readonly daily: { readonly doc: string; readonly title: string } | null;
  readonly daily_action: ActionRef;
  readonly late: number;
  readonly today_open: number;
}

interface DeskTilePayload {
  readonly tile: string;
  readonly hide: ActionRef;
  readonly drop: readonly (readonly ActionRef[])[];
  readonly n: number | string | null;
  readonly data: unknown;
}

interface DeskHiddenPayload {
  readonly tile: string;
  readonly show: readonly [ActionRef, ActionRef];
}

export interface DeskBoardPayload {
  readonly v: 1;
  readonly desk: string;
  readonly head: DeskHeadPayload;
  readonly cols: readonly [readonly DeskTilePayload[], readonly DeskTilePayload[]];
  readonly hidden: readonly DeskHiddenPayload[];
  readonly notice?: string;
}

/// Ciò che una Scrivania passa a quella che la ridisegna.
interface DeskMemory {
  readonly vault: string | undefined;
  /// Le misure che si vedevano, o `null` se quelle salvate non erano ancora lette.
  readonly sizes: DeskSizes | null;
  /// Le misure date e non ancora scritte: vincono su quelle che si leggono.
  readonly given: GivenSizes;
  readonly moves: DeskMoves;
}

/// Le mosse in viaggio: dove andrà ogni riquadro chiesto e non ancora
/// ridisegnato, e la coda che le manda una alla volta, così una risposta
/// vecchia non arriva dopo una nuova.
interface DeskMoves {
  readonly to: Map<string, { readonly c: 0 | 1; readonly i: number }>;
  tail: Promise<void> | null;
}

/// L'ultima scrittura chiesta per ogni vault: una rimasta ad aspettare la sua
/// lettura non copre quella di una Scrivania più nuova.
const writeTurns = new Map<string | undefined, number>();

/// Solo ciò che è stato cambiato qui, non la pagina intera.
type GivenSizes = Partial<DeskSizes>;

interface DeskSizes {
  split: number;
  h: Record<string, "fit" | number>;
}

const TILE_META: Readonly<Record<string, { readonly titleKey: Key; readonly icon: string }>> = {
  pinned: { titleKey: "scrivania.tile.pinned", icon: "pin" },
  recent: { titleKey: "scrivania.tile.recent", icon: "clock" },
  tasks: { titleKey: "scrivania.tile.tasks", icon: "task" },
  month: { titleKey: "scrivania.tile.month", icon: "calendar" },
  base: { titleKey: "scrivania.tile.base", icon: "properties" },
};

function openBeside(doc: string): void {
  void import("../state/document-controller-open").then(({ openDocumentBeside }) =>
    openDocumentBeside(doc, "row"),
  );
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function isDeskPayload(raw: unknown): raw is DeskBoardPayload {
  if (!raw || typeof raw !== "object") return false;
  const p = raw as Partial<DeskBoardPayload>;
  if (p.v !== 1 || typeof p.desk !== "string") return false;
  if (!p.head || typeof p.head !== "object" || typeof p.head.today !== "string") return false;
  if (!Array.isArray(p.cols) || p.cols.length !== 2) return false;
  if (!Array.isArray(p.hidden)) return false;
  return true;
}

function parseSizes(raw: unknown): DeskSizes {
  const out: DeskSizes = { split: 0.5, h: {} };
  if (!raw || typeof raw !== "object") return out;
  const r = raw as { v?: unknown; split?: unknown; h?: unknown };
  if (r.v !== 1) return out;
  if (typeof r.split === "number" && Number.isFinite(r.split)) {
    out.split = clamp(r.split, SPLIT_MIN, SPLIT_MAX);
  }
  if (r.h && typeof r.h === "object") {
    for (const [k, v] of Object.entries(r.h as Record<string, unknown>)) {
      if (v === "fit") out.h[k] = "fit";
      else if (typeof v === "number" && Number.isFinite(v)) {
        out.h[k] = Math.round(clamp(v, BOX_MIN, BOX_MAX));
      }
    }
  }
  return out;
}

function tileTitle(id: string): string {
  const meta = TILE_META[id];
  return meta ? t(meta.titleKey) : id;
}

function tileIcon(id: string): string {
  return TILE_META[id]?.icon ?? "page";
}

function setBoxHeight(el: HTMLElement, h: "fit" | number): void {
  if (h === "fit") {
    el.dataset.h = "fit";
    el.style.removeProperty("--h");
  } else {
    el.dataset.h = "px";
    el.style.setProperty("--h", `${Math.round(clamp(h, BOX_MIN, BOX_MAX))}px`);
  }
  sayBoxHeight(el);
}

/// Il bordo in basso dice a chi non vede l'altezza scelta o, se il riquadro
/// segue il contenuto, quella che ha.
function sayBoxHeight(el: HTMLElement): void {
  const shown = el.dataset.h === "px" ? parseFloat(el.style.getPropertyValue("--h")) : el.offsetHeight;
  el.querySelector(".box-size")?.setAttribute("aria-valuenow", String(Math.round(clamp(shown, BOX_MIN, BOX_MAX))));
}

function boxEdges(el: HTMLElement): void {
  const body = el.querySelector<HTMLElement>(".box-b");
  if (!body) return;
  const max = body.scrollHeight - body.clientHeight;
  if (max > 2 && body.scrollTop > 2) el.dataset.up = "";
  else delete el.dataset.up;
  if (max > 2 && body.scrollTop < max - 2) el.dataset.down = "";
  else delete el.dataset.down;
}

function boxFit(el: HTMLElement): number {
  const head = el.querySelector<HTMLElement>(".box-h");
  const rows = el.querySelector<HTMLElement>(".box-rows");
  return Math.max(BOX_MIN, Math.round((head?.offsetHeight ?? 32) + (rows?.scrollHeight ?? 60) + 14));
}

function formatHeadDate(iso: string): string {
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return iso;
  const d = new Date(Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!));
  const dow = (d.getUTCDay() + 6) % 7; // 0 = lun
  const dowKey = `calendario.giorno.${dow}` as Key;
  const monthKey = `calendario.mese.${parts[1]}` as Key;
  return `${capitalize(t(dowKey))} ${parts[2]} ${t(monthKey)} ${parts[0]}`;
}

function buildEmptyBlock(title: string, detail?: string): HTMLElement {
  const div = document.createElement("div");
  div.className = "vuoto";
  const b = document.createElement("b");
  b.textContent = title;
  div.append(b);
  if (detail) div.append(document.createTextNode(detail));
  return div;
}

/// Un gesto per cominciare. La scorciatoia la porta solo «Apri una nota»
/// (`binding`), come nel prototipo (`deskActs`).
function makeActionButton(
  binding: string | null,
  label: string,
  iconName: string,
  primary: boolean,
  onClick: () => void,
  life: Lifetime,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = primary ? "d-act primary" : "d-act";
  btn.append(iconEl(iconName) ?? "", document.createTextNode(label));
  if (binding) {
    const kbd = document.createElement("kbd");
    kbd.textContent = binding;
    btn.append(kbd);
  }
  life.listen(btn, "click", onClick);
  return btn;
}

function renderTileBody(
  tile: DeskTilePayload,
  todayIso: string,
  onAction: OnAction,
  life: Lifetime,
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "box-rows";
  const data = tile.data as Record<string, unknown> | null;

  if (!data || data.failed === true) {
    wrap.append(buildEmptyBlock(t("scrivania.tile.failed")));
    return wrap;
  }

  if (tile.tile === "pinned") {
    const items = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
    const more = typeof data.more === "number" ? data.more : 0;
    if (items.length === 0) {
      wrap.append(buildEmptyBlock(t("scrivania.pinned.empty_title"), t("scrivania.pinned.empty_detail")));
      return wrap;
    }
    const grid = document.createElement("div");
    grid.className = "d-cards";
    for (const item of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "d-card";
      const h = document.createElement("span");
      h.className = "d-card-h";
      const b = document.createElement("b");
      b.textContent = String(item.title ?? "");
      const doc = String(item.doc ?? "");
      btn.dataset.doc = doc;
      h.append(noteFigure(doc), b);
      btn.append(h);
      if (typeof item.excerpt === "string" && item.excerpt.trim()) {
        const p = document.createElement("span");
        p.className = "d-card-p";
        p.textContent = item.excerpt;
        btn.append(p);
      }
      const sm = document.createElement("small");
      sm.textContent = String(item.folder || t("scrivania.vault"));
      btn.append(sm);
      const openRef = item.open as ActionRef | undefined;
      life.listen(btn, "click", (e) => {
        if ((e.ctrlKey || e.metaKey) && doc) {
          openBeside(doc);
        } else if (openRef) {
          onAction(openRef, []);
        }
      });
      grid.append(btn);
    }
    wrap.append(grid);
    if (more > 0) {
      const m = document.createElement("div");
      m.className = "d-more";
      m.textContent = plural(more, "scrivania.more.notes.one", "scrivania.more.notes");
      wrap.append(m);
    }
    return wrap;
  }

  if (tile.tile === "recent") {
    const items = Array.isArray(data.items) ? (data.items as Array<Record<string, unknown>>) : [];
    if (items.length === 0) {
      wrap.append(buildEmptyBlock(t("scrivania.recent.empty_title")));
      return wrap;
    }
    for (const item of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "d-row";
      const name = document.createElement("span");
      name.className = "d-name";
      name.textContent = String(item.title ?? "");
      const sm = document.createElement("small");
      const mtime = Number(item.mtime ?? 0);
      const folder = String(item.folder || t("scrivania.vault"));
      sm.textContent = mtime > 0 ? `${relativeTime(mtime)} · ${folder}` : folder;
      if (mtime > 0) setTooltip(sm, exactTime(mtime));
      const doc = String(item.doc ?? "");
      btn.dataset.doc = doc;
      btn.append(noteFigure(doc), name, sm);
      const openRef = item.open as ActionRef | undefined;
      life.listen(btn, "click", (e) => {
        if ((e.ctrlKey || e.metaKey) && doc) {
          openBeside(doc);
        } else if (openRef) {
          onAction(openRef, []);
        }
      });
      wrap.append(btn);
    }
    return wrap;
  }

  if (tile.tile === "tasks") {
    if (data.unserved === true) {
      wrap.append(buildEmptyBlock(t("scrivania.tasks.unserved")));
      return wrap;
    }
    const late = Array.isArray(data.late) ? (data.late as Array<Record<string, unknown>>) : [];
    const today = Array.isArray(data.today) ? (data.today as Array<Record<string, unknown>>) : [];
    const more = typeof data.more === "number" ? data.more : 0;
    const unread = typeof data.unread === "number" ? data.unread : 0;

    if (late.length === 0 && today.length === 0) {
      wrap.append(buildEmptyBlock(t("scrivania.tasks.empty_title"), t("scrivania.tasks.empty_detail")));
    } else {
      const appendGroup = (label: string | null, rows: Array<Record<string, unknown>>, isLate: boolean) => {
        if (rows.length === 0) return;
        if (label !== null) {
          const sub = document.createElement("div");
          sub.className = "d-sub";
          sub.textContent = label;
          wrap.append(sub);
        }
        for (const row of rows) {
          const done = row.done === true;
          const el = document.createElement("div");
          el.className = "d-task";
          el.setAttribute("role", "checkbox");
          el.setAttribute("aria-checked", done ? "true" : "false");
          if (done) el.dataset.done = "";
          // Per ritrovarla dopo un ridisegno (`desk-redraw.ts`).
          el.dataset.doc = String(row.doc ?? "");
          el.dataset.at = String(row.at ?? "");

          const box = document.createElement("i");
          box.className = "row-box";
          box.append(iconEl("check") ?? "");
          if (done) box.dataset.on = "";

          const name = document.createElement("span");
          name.className = "d-name";
          name.textContent = String(row.text ?? "");

          const sm = document.createElement("small");
          if (isLate && typeof row.day === "string") {
            const lateSpan = document.createElement("span");
            lateSpan.className = "late";
            lateSpan.textContent = dueLabel(row.day, todayIso);
            sm.append(lateSpan, document.createTextNode(` · ${String(row.title ?? "")}`));
          } else {
            sm.textContent = String(row.title ?? "");
          }

          el.append(box, name, sm);
          const toggleRef = row.toggle as ActionRef | undefined;
          const trigger = () => {
            if (toggleRef) onAction(toggleRef, []);
          };
          life.listen(el, "click", trigger);
          activatable(el);
          wrap.append(el);
        }
      };
      appendGroup(t("scrivania.tasks.late"), late, true);
      // «Oggi» si dice solo per staccarlo da «In ritardo».
      appendGroup(late.length > 0 ? t("scrivania.tasks.today") : null, today, false);
    }
    if (more > 0) {
      const m = document.createElement("div");
      m.className = "d-more";
      m.textContent = plural(more, "scrivania.more.tasks.one", "scrivania.more.tasks");
      wrap.append(m);
    }
    if (unread > 0) {
      const u = document.createElement("div");
      u.className = "d-more";
      u.textContent = plural(unread, "scrivania.tasks.unread.one", "scrivania.tasks.unread");
      wrap.append(u);
    }
    return wrap;
  }

  if (tile.tile === "month") {
    const grid = calendarGrid(data as unknown as CalendarPayload, {
      onAction,
      lifetime: life,
      keyPrefix: "desk-month",
      // `desk.day` crea la giornaliera che non c'è, col suo modello.
      openMissing: true,
    });
    wrap.append(grid);
    return wrap;
  }

  if (tile.tile === "base") {
    const chosen = data.chosen as { doc: string; title: string } | null | undefined;
    const missing = data.missing as { doc: string; title: string } | null | undefined;
    const noFiles = data.no_files === true;
    const choices = Array.isArray(data.choices)
      ? (data.choices as Array<{ doc: string; title: string }>)
      : [];
    const setRef = data.set as ActionRef | undefined;
    const openRef = data.open as ActionRef | undefined;

    const head = document.createElement("div");
    head.className = "d-base-h";

    const pick = document.createElement("button");
    pick.type = "button";
    pick.className = "d-pick";
    pick.dataset.deskBase = "";
    pick.setAttribute("aria-haspopup", "menu");
    pick.setAttribute("aria-expanded", "false");
    const pickTitle = document.createElement("b");
    pickTitle.textContent = chosen?.title ?? t("scrivania.base.none");
    pick.append(iconEl("type") ?? "", pickTitle, iconEl("caret-down") ?? "");
    life.listen(pick, "click", (e) => {
      e.stopPropagation();
      const items: MenuItem[] = [
        ...choices.map<MenuItem>((c, i) => ({
          label: c.title,
          icon: "type",
          group: t("scrivania.base.menu"),
          heading: i === 0,
          choice: "radio",
          checked: chosen?.doc === c.doc,
          run: () => {
            if (setRef) {
              onAction(setRef, [{ field: "base", value: { type: "text", value: c.doc } }]);
            }
          },
        })),
        {
          label: t("scrivania.base.menu_none"),
          separator: choices.length > 0,
          choice: "radio",
          checked: !chosen,
          run: () => {
            if (setRef) {
              onAction(setRef, [{ field: "base", value: { type: "text", value: "" } }]);
            }
          },
        },
      ];
      showContextMenu(pick, items, { label: t("scrivania.base.menu") });
    });

    const grow = document.createElement("span");
    grow.className = "grow";
    head.append(pick, grow);

    if (chosen) {
      const link = document.createElement("button");
      link.type = "button";
      link.className = "d-link";
      link.textContent = t("scrivania.base.open");
      life.listen(link, "click", (e) => {
        if (e.ctrlKey || e.metaKey) {
          openBeside(chosen.doc);
        } else if (openRef) {
          onAction(openRef, []);
        }
      });
      head.append(link);
    }
    wrap.append(head);

    if (chosen) {
      const basePayload = { base: chosen.doc };
      const renderer = customRenderer("fub:base", basePayload);
      if (renderer) {
        const host = document.createElement("div");
        wrap.append(host);
        const dispose = renderer(host, basePayload, onAction, { container: null, figure: noteFigure });
        if (dispose) life.add(dispose);
      }
    } else if (missing) {
      // Prima di «nessuna Base nel vault»: la Base scelta può essere stata
      // l'unica, e chi la cerca deve sapere quale manca.
      wrap.append(buildEmptyBlock(
        t("scrivania.base.missing_title", { name: missing.title }),
        noFiles ? t("scrivania.base.no_files_detail") : t("scrivania.base.missing_detail"),
      ));
    } else if (noFiles) {
      wrap.append(buildEmptyBlock(t("scrivania.base.no_files_title"), t("scrivania.base.no_files_detail")));
    } else {
      wrap.append(buildEmptyBlock(t("scrivania.base.unchosen_title"), t("scrivania.base.unchosen_detail")));
    }
    return wrap;
  }

  return wrap;
}

export function renderDeskBoard(
  payload: DeskBoardPayload,
  onAction: OnAction,
): DeskHandover<DeskMemory> {
  ensureDeskIcons();
  const lifetime = openLifetime();

  if (payload.notice === "changed") notify(t("scrivania.notice.changed"), "info");
  else if (payload.notice === "read_only") notify(t("scrivania.notice.read_only"), "guasto");
  else if (payload.notice === "failed") notify(t("scrivania.notice.failed"), "guasto");

  let sizes: DeskSizes = { split: 0.5, h: {} };
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  /// Il vault di questa Scrivania: una scrittura che parte dopo un cambio di
  /// vault resta sua.
  const vault = openVaultRoot();
  let given: GivenSizes = {};
  const withGiven = (under: DeskSizes): DeskSizes =>
    ({ split: given.split ?? under.split, h: { ...under.h, ...given.h } });
  /// La lettura delle misure salvate. Si scrive solo quando si conoscono
  /// (`known`: lette, o avute dalla Scrivania di prima): quelle mai toccate,
  /// ancora di serie, coprirebbero le salvate. Una lettura fallita si ritenta
  /// alla prossima scrittura.
  let read: Promise<void> | null = null;
  let known = false;
  const readSizes = (): Promise<void> => read = api
    .viewState(DESK_SIZES_KEY, ...vaultArg(vault))
    .then((raw) => {
      known = true;
      const next = withGiven(parseSizes(raw));
      // Ciò che ha dato la Scrivania di prima lo scrive lei: tenerlo coprirebbe
      // per sempre le misure lette dopo.
      if (saveTimer === null) given = {};
      // Una pagina già smontata deve ancora scrivere ciò che le è stato dato.
      if (lifetime.closed) sizes = next;
      else showSizes(next);
    })
    .catch(() => {})
    .finally(() => { read = null; });
  const writeSizes = async (): Promise<void> => {
    if (saveTimer !== null) clearTimeout(saveTimer);
    saveTimer = null;
    const turn = (writeTurns.get(vault) ?? 0) + 1;
    writeTurns.set(vault, turn);
    if (read !== null || !known) await (read ?? readSizes());
    // Intanto una Scrivania più nuova ha scritto le sue: queste sono vecchie.
    if (!known || writeTurns.get(vault) !== turn) return;
    given = {};
    await api.setViewState(DESK_SIZES_KEY, { v: 1, split: sizes.split, h: sizes.h }, ...vaultArg(vault)).catch(() => {});
  };
  const saveSizes = (changed: GivenSizes): void => {
    given = { ...given, ...changed, h: { ...given.h, ...changed.h } };
    if (saveTimer !== null) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void writeSizes(), 250);
  };
  // Un gesto ridisegna la pagina intera: una misura appena data si scrive prima.
  lifetime.add(() => {
    if (saveTimer !== null) void writeSizes();
  });

  const root = document.createElement("div");
  root.className = "desk-view";

  const scroller = document.createElement("div");
  scroller.className = "d-scroll";
  scroller.tabIndex = -1;

  const page = document.createElement("article");
  page.className = "d-page";
  page.dataset.flip = "";

  // Testata
  const head = document.createElement("header");
  head.className = "d-head";
  const eyebrow = document.createElement("p");
  eyebrow.className = "d-eyebrow";
  const weekSpan = document.createElement("span");
  weekSpan.textContent = t("scrivania.week", { week: payload.head.week });
  eyebrow.append(document.createTextNode(`${formatHeadDate(payload.head.today)} `), weekSpan);

  const title = document.createElement("h1");
  title.className = "d-title";
  title.textContent = t("scrivania.title");

  const leadParts: string[] = [];
  if (payload.head.today_open === 1) {
    leadParts.push(t("scrivania.lead.today_one", { n: 1 }));
  } else if (payload.head.today_open > 1) {
    leadParts.push(t("scrivania.lead.today_many", { n: payload.head.today_open }));
  } else {
    leadParts.push(t("scrivania.lead.today_none"));
  }
  if (payload.head.late > 0) {
    leadParts.push(t("scrivania.lead.late", { n: payload.head.late }));
  }
  leadParts.push(
    payload.head.daily
      ? t("scrivania.lead.daily_exists")
      : t("scrivania.lead.daily_missing"),
  );
  const lead = document.createElement("p");
  lead.className = "d-lead";
  lead.textContent = `${capitalize(leadParts.join(" · "))}.`;
  head.append(eyebrow, title, lead);

  // Azioni per cominciare
  const acts = document.createElement("div");
  acts.className = "d-acts";
  acts.setAttribute("role", "group");
  acts.setAttribute("aria-label", t("scrivania.acts.group"));
  const cmds = allCommands();
  const findCmd = (id: string): CommandEntry | null => cmds.find((c) => c.id === id) ?? null;

  const newCmd = findCmd("shell.note.new");
  if (newCmd) {
    acts.append(
      makeActionButton(null, t("scrivania.acts.new"), "compose", true, () => void newCmd.run?.(), lifetime),
    );
  }
  acts.append(
    makeActionButton(
      null,
      t("scrivania.acts.daily"),
      "calendar",
      false,
      () => onAction(payload.head.daily_action, []),
      lifetime,
    ),
  );
  const tplCmd = findCmd("note.from_template");
  if (tplCmd) {
    acts.append(
      makeActionButton(null, t("scrivania.acts.template"), "template", false, () => void tplCmd.run?.(), lifetime),
    );
  }
  const openCmd = findCmd("shell.switcher");
  if (openCmd) {
    acts.append(
      makeActionButton(
        displayBinding(openCmd.binding),
        t("scrivania.acts.open"),
        "search",
        false,
        () => void openCmd.run?.(),
        lifetime,
      ),
    );
  }

  // Board a due colonne + divisore
  const board = document.createElement("div");
  board.className = "d-board";
  board.style.setProperty("--dsplit", sizes.split.toFixed(4));

  const colEls: [HTMLElement, HTMLElement] = [
    document.createElement("div"),
    document.createElement("div"),
  ];
  for (const colEl of colEls) {
    colEl.className = "d-col";
    colEl.dataset.empty = t("scrivania.col.empty");
  }

  const splitEl = document.createElement("i");
  splitEl.className = "d-split";
  splitEl.setAttribute("role", "separator");
  splitEl.setAttribute("aria-orientation", "vertical");
  splitEl.tabIndex = 0;
  splitEl.setAttribute("aria-label", t("scrivania.split.label"));
  splitEl.setAttribute("aria-valuenow", String(Math.round(sizes.split * 100)));
  setTooltip(splitEl, t("scrivania.split.tip"));

  board.append(colEls[0], colEls[1], splitEl);

  const emptyEl = document.createElement("div");
  emptyEl.className = "vuoto d-empty";
  const emptyB = document.createElement("b");
  emptyB.textContent = t("scrivania.empty.title");
  emptyEl.append(emptyB, document.createTextNode(t("scrivania.empty.detail")));
  emptyEl.hidden = payload.cols[0].length + payload.cols[1].length > 0;

  const backEl = document.createElement("div");
  backEl.className = "d-back";
  backEl.hidden = payload.hidden.length === 0;
  if (payload.hidden.length > 0) {
    const lbl = document.createElement("span");
    lbl.textContent = t("scrivania.back.label");
    backEl.append(lbl);
    for (const h of payload.hidden) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "d-chip";
      chip.dataset.deskShow = h.tile;
      chip.append(iconEl(tileIcon(h.tile)) ?? "", document.createTextNode(tileTitle(h.tile)));
      lifetime.listen(chip, "click", () => {
        const col = colEls[1].offsetHeight < colEls[0].offsetHeight ? 1 : 0;
        onAction(h.show[col]!, []);
      });
      backEl.append(chip);
    }
  }

  const guide = document.createElement("div");
  guide.className = "mguide dguide";
  guide.hidden = true;
  guide.setAttribute("aria-hidden", "true");
  const guideLine = document.createElement("i");
  const guideSay = document.createElement("span");
  guide.append(guideLine, guideSay);

  const showGuide = (y: number | null, say: string): void => {
    if (y === null) {
      guide.hidden = true;
      return;
    }
    const r = root.getBoundingClientRect();
    guide.style.top = `${Math.round(y - r.top)}px`;
    guideSay.textContent = say;
    guide.hidden = false;
  };

  const allTiles = (): HTMLElement[] => [...board.querySelectorAll<HTMLElement>(".d-col > .tile")];

  let shownSplit = sizes.split;
  const showSplit = (split: number): void => {
    shownSplit = split;
    board.style.setProperty("--dsplit", split.toFixed(4));
    for (const el of allTiles()) boxEdges(el);
  };
  // Le corse del divisore (`runSpring` del prototipo): larga verso metà e metà,
  // morbida a ogni freccia. La misura salvata è già quella d'arrivo.
  const toHalf = springValue({ spring: "wide", initial: shownSplit, onUpdate: showSplit, lifetime });
  const toStep = springValue({ spring: "soft", initial: shownSplit, onUpdate: showSplit, lifetime });
  const stopSplit = (): void => {
    toHalf.stop();
    toStep.stop();
  };
  /// Il divisore mentre lo si trascina: si vede, ma la misura scelta cambia al
  /// rilascio, e chi ridisegna o scrive intanto usa ancora quella.
  const previewSplit = (split: number): void => {
    stopSplit();
    splitEl.setAttribute("aria-valuenow", String(Math.round(split * 100)));
    showSplit(split);
  };
  const applySplit = (next: number, run: SpringValue | null = null): void => {
    stopSplit();
    sizes.split = clamp(next, SPLIT_MIN, SPLIT_MAX);
    splitEl.setAttribute("aria-valuenow", String(Math.round(sizes.split * 100)));
    if (run) {
      run.jump(shownSplit);
      run.set(sizes.split);
    } else {
      showSplit(sizes.split);
    }
    saveSizes({ split: sizes.split });
  };

  const heights = openRuns(lifetime);
  /// L'altezza di un riquadro, scritta e salvata; con `moving` ci arriva con la
  /// molla Morbido (`tileH` del prototipo). Chi trascina il bordo ci è già.
  const setTileHeight = (id: string, next: "fit" | number, moving = true): void => {
    sizes.h[id] = next === "fit" ? "fit" : Math.round(clamp(next, BOX_MIN, BOX_MAX));
    const el = board.querySelector<HTMLElement>(`.tile[data-tile="${CSS.escape(id)}"]`);
    if (el) {
      const from = el.offsetHeight;
      heights.stop(el);
      setBoxHeight(el, sizes.h[id]!);
      boxEdges(el);
      const to = el.offsetHeight;
      if (moving && Math.abs(to - from) > 0.5) {
        heights.spring(el, (k) => ({ height: `${from + (to - from) * k}px` }));
      }
    }
    saveSizes({ h: { [id]: sizes.h[id]! } });
  };

  let moves: DeskMoves = { to: new Map(), tail: null };
  const findTilePos = (id: string): { c: 0 | 1; i: number; tile: DeskTilePayload } | null => {
    for (const c of [0, 1] as const) {
      const i = payload.cols[c].findIndex((x) => x.tile === id);
      if (i >= 0) return { ...(moves.to.get(id) ?? { c, i }), tile: payload.cols[c][i]! };
    }
    return null;
  };

  /// Sposta un riquadro; `false` se lì non c'è un posto. Un tasto ripetuto
  /// prima del ridisegno parte da dove la mossa di prima lo porterà.
  const moveTile = (id: string, c: 0 | 1, i: number): boolean => {
    const ref = findTilePos(id)?.tile.drop[c]?.[i];
    if (!ref) return false;
    const queue = moves;
    const place = { c, i };
    queue.to.set(id, place);
    const send = async (): Promise<void> => {
      // Nel frattempo ne è arrivata una più nuova per lo stesso riquadro.
      if (queue.to.get(id) !== place) return;
      try {
        await onAction(ref, []);
      } finally {
        if (queue.to.get(id) === place) queue.to.delete(id);
      }
    };
    const run = (queue.tail ? queue.tail.then(send) : send()).catch(() => {});
    queue.tail = run;
    void run.then(() => {
      if (queue.tail === run) queue.tail = null;
    });
    return true;
  };

  /// Il posto accanto, nell'altra colonna: alla stessa altezza, o in fondo.
  const besidePlace = (pos: { i: number; tile: DeskTilePayload }, col: 0 | 1): number =>
    Math.min(pos.i, (pos.tile.drop[col]?.length ?? 1) - 1);

  const openTileMenu = (tileEl: HTMLElement, anchor: HTMLElement): void => {
    const id = tileEl.dataset.tile;
    if (!id) return;
    const pos = findTilePos(id);
    if (!pos) return;
    const name = tileTitle(id);
    const curH = sizes.h[id] ?? "fit";
    const otherCol: 0 | 1 = pos.c === 0 ? 1 : 0;

    const items: MenuItem[] = [
      {
        label: t("scrivania.menu.fit"),
        group: t("scrivania.menu.height"),
        heading: true,
        choice: "radio",
        checked: curH === "fit",
        run: () => setTileHeight(id, "fit"),
      },
      {
        label: t("scrivania.menu.compact"),
        description: t("scrivania.menu.compact_desc"),
        group: t("scrivania.menu.height"),
        choice: "radio",
        checked: curH === COMPACT_H,
        run: () => setTileHeight(id, COMPACT_H),
      },
      {
        label: t("scrivania.menu.up"),
        separator: true,
        icon: "caret-up",
        hint: "Ctrl ⇧ ↑",
        disabled: pos.i === 0,
        run: () => void moveTile(id, pos.c, pos.i - 1),
      },
      {
        label: t("scrivania.menu.down"),
        icon: "caret-down",
        hint: "Ctrl ⇧ ↓",
        disabled: pos.tile.drop[pos.c]?.[pos.i + 1] === undefined,
        run: () => void moveTile(id, pos.c, pos.i + 1),
      },
      {
        label: pos.c === 0 ? t("scrivania.menu.right") : t("scrivania.menu.left"),
        icon: pos.c === 0 ? "arrow-right" : "arrow-left",
        hint: pos.c === 0 ? "Ctrl ⇧ →" : "Ctrl ⇧ ←",
        run: () => void moveTile(id, otherCol, besidePlace(pos, otherCol)),
      },
      {
        label: t("scrivania.menu.hide"),
        separator: true,
        icon: "close",
        danger: true,
        run: () => {
          onAction(pos.tile.hide, []);
          const undoShow: ActionRef = {
            action: "desk.show",
            payload: { tile: id, col: pos.c },
          };
          notify(t("scrivania.toast.hidden", { name }), "info", {
            label: t("scrivania.toast.undo"),
            run: () => onAction(undoShow, []),
          });
        },
      },
    ];
    showContextMenu(anchor, items, { label: t("scrivania.menu.label", { name }) });
  };

  // Monta i riquadri nelle due colonne
  for (const colIdx of [0, 1] as const) {
    for (const tile of payload.cols[colIdx]) {
      const el = document.createElement("section");
      el.className = "box tile";
      el.dataset.tile = tile.tile;
      const name = tileTitle(tile.tile);
      el.setAttribute("aria-label", name);

      const header = document.createElement("header");
      header.className = "box-h";

      const grip = document.createElement("button");
      grip.type = "button";
      grip.className = "box-grip";
      grip.setAttribute("aria-label", t("scrivania.tile.grip_label", { name }));
      grip.setAttribute("aria-haspopup", "menu");
      setTooltip(grip, t("scrivania.tile.grip_tip"));
      grip.append(iconEl(tileIcon(tile.tile)) ?? "", gripEyes());

      const b = document.createElement("b");
      b.className = "box-t";
      b.textContent = name;

      const count = document.createElement("span");
      count.className = "box-n";
      if (tile.tile === "month" && tile.data && typeof tile.data === "object") {
        const m = Number((tile.data as { month?: unknown }).month ?? 0);
        if (m >= 1 && m <= 12) {
          count.textContent = t(`calendario.mese.${m}` as Key).slice(0, 3);
        }
      } else if (tile.n !== null && tile.n !== undefined && tile.n !== "") {
        count.textContent = String(tile.n);
      }

      const grow = document.createElement("span");
      grow.className = "grow";

      const moreBtn = document.createElement("button");
      moreBtn.type = "button";
      moreBtn.className = "titlebar-btn box-more";
      moreBtn.dataset.tileMenu = "";
      moreBtn.setAttribute("aria-haspopup", "menu");
      moreBtn.setAttribute("aria-expanded", "false");
      moreBtn.setAttribute("aria-label", t("scrivania.tile.more_label", { name }));
      setTooltip(moreBtn, t("scrivania.tile.more_tip"));
      moreBtn.append(iconEl("more") ?? "");
      lifetime.listen(moreBtn, "click", (e) => {
        e.stopPropagation();
        openTileMenu(el, moreBtn);
      });

      header.append(grip, b, count, grow, moreBtn);

      const body = document.createElement("div");
      body.className = "box-b tile-b";
      const rows = renderTileBody(tile, payload.head.today, onAction, lifetime);
      body.append(rows);

      const sizeHandle = document.createElement("i");
      sizeHandle.className = "box-size";
      sizeHandle.setAttribute("role", "separator");
      sizeHandle.setAttribute("aria-orientation", "horizontal");
      sizeHandle.setAttribute("aria-valuemin", String(BOX_MIN));
      sizeHandle.setAttribute("aria-valuemax", String(BOX_MAX));
      sizeHandle.tabIndex = 0;
      sizeHandle.setAttribute("aria-label", t("scrivania.tile.size_label", { name }));
      setTooltip(sizeHandle, t("scrivania.tile.size_tip"));

      el.append(header, body, sizeHandle);
      setBoxHeight(el, sizes.h[tile.tile] ?? "fit");

      lifetime.listen(body, "scroll", () => boxEdges(el), { passive: true });
      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => {
          boxEdges(el);
          sayBoxHeight(el);
        });
        ro.observe(body);
        ro.observe(rows);
        lifetime.add(() => ro.disconnect());
      }

      colEls[colIdx].append(el);
    }
  }

  // Divisore colonne
  let abortSplit: ((teardown: boolean) => void) | null = null;
  lifetime.add(() => abortSplit?.(true));
  lifetime.listen(splitEl, "pointerdown", (e) => {
    if (e.button !== 0) return;
    abortSplit?.(false);
    e.preventDefault();
    const pointerId = e.pointerId;
    try {
      splitEl.setPointerCapture?.(pointerId);
    } catch {
      // Puntatore non catturabile: gli ascolti sono comunque su `window`.
    }
    // Presa a metà corsa, resta dov'è: la misura è quella che si vede.
    const caught = shownSplit !== sizes.split;
    const startSplit = shownSplit;
    if (caught) previewSplit(startSplit);
    splitEl.dataset.drag = "";
    const app = document.getElementById("app");
    if (app) app.dataset.resizing = "";
    const r = board.getBoundingClientRect();
    const x0 = e.clientX;
    let moved = false;
    let ended = false;
    const dragLife = openLifetime();

    const cleanup = (): void => {
      dragLife.close();
      abortSplit = null;
      if (splitEl.hasPointerCapture?.(pointerId)) {
        try {
          splitEl.releasePointerCapture?.(pointerId);
        } catch {
          // Già rilasciato.
        }
      }
      delete splitEl.dataset.drag;
      if (app) delete app.dataset.resizing;
    };
    const cancel = (teardown: boolean): void => {
      if (ended) return;
      ended = true;
      cleanup();
      // La misura scelta non è mai cambiata: un annullamento la fa rivedere.
      if (!teardown && (moved || caught)) previewSplit(sizes.split);
    };
    abortSplit = cancel;

    dragLife.listen(window, "pointermove", (ev) => {
      if (ev.pointerId !== pointerId) return;
      if (!moved && ev.clientX === x0) return;
      moved = true;
      const denom = Math.max(1, r.width - 14);
      const v = clamp((ev.clientX - r.left - 7) / denom, SPLIT_MIN, SPLIT_MAX);
      previewSplit(Math.abs(v - 0.5) * denom < 9 ? 0.5 : v);
    });
    dragLife.listen(window, "pointerup", (ev) => {
      if (ev.pointerId !== pointerId || ended) return;
      ended = true;
      cleanup();
      if (moved || caught) applySplit(shownSplit);
    });
    dragLife.listen(window, "pointercancel", (ev) => {
      if (ev.pointerId !== pointerId) return;
      cancel(false);
    });
    dragLife.listen(
      window,
      "keydown",
      (ev) => {
        if (ev.key !== "Escape") return;
        // Esc si consuma solo se il divisore si è davvero mosso.
        if (moved) {
          ev.preventDefault();
          ev.stopPropagation();
        }
        cancel(false);
      },
      { capture: true },
    );
    dragLife.listen(window, "blur", () => cancel(false));
  });
  lifetime.listen(splitEl, "dblclick", () => applySplit(0.5, toHalf));
  lifetime.listen(splitEl, "keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation();
    applySplit(sizes.split + (e.key === "ArrowRight" ? 0.04 : -0.04), toStep);
  });

  // Trascinamento riquadri e ridimensionamento bordi
  lifetime.listen(root, "pointerdown", (e) => {
    if (e.button !== 0) return;
    const target = e.target instanceof Element ? e.target : null;
    const tileEl = target?.closest<HTMLElement>(".tile[data-tile]");
    const id = tileEl?.dataset.tile;
    if (!tileEl || !id) return;

    if (target?.closest(".box-size")) {
      e.preventDefault();
      heights.stop(tileEl);
      const top = tileEl.getBoundingClientRect().top;
      const cands: EdgeSnapCandidate[] = [
        { h: boxFit(tileEl), say: t("scrivania.guide.fit"), mode: "fit" },
      ];
      for (const other of allTiles()) {
        if (other === tileEl) continue;
        const oid = other.dataset.tile ?? "";
        const oName = tileTitle(oid);
        const r = other.getBoundingClientRect();
        if (other.parentElement !== tileEl.parentElement) {
          cands.push({ h: Math.round(r.bottom - top), say: t("scrivania.guide.flush", { name: oName }) });
        }
        cands.push({ h: Math.round(r.height), say: t("scrivania.guide.same", { name: oName }) });
      }
      const prevH = sizes.h[id] ?? "fit";
      edgeDrag(e, {
        el: tileEl,
        min: BOX_MIN,
        max: BOX_MAX,
        cands,
        apply: (h) => {
          setBoxHeight(tileEl, h);
          boxEdges(tileEl);
        },
        guide: showGuide,
        done: (h, snap) => {
          setTileHeight(id, snap?.mode === "fit" ? "fit" : h, false);
        },
        cancel: () => {
          setBoxHeight(tileEl, prevH);
          boxEdges(tileEl);
        },
        lifetime,
      });
      return;
    }

    const headEl = target?.closest<HTMLElement>(".box-h");
    if (!headEl || target?.closest(".box-more")) return;
    const grip = target?.closest<HTMLElement>(".box-grip");
    e.preventDefault();
    grip?.focus({ preventScroll: true });
    const pos = findTilePos(id);
    if (!pos) return;
    liftDrag(e, {
      item: tileEl,
      lists: () => colEls.map((box) => ({ box, items: [...box.querySelectorAll<HTMLElement>(":scope > .tile")] })),
      scroller,
      name: tileTitle(id),
      slot: (s) => s.classList.add("tile"),
      drop: (to, col) => {
        if (col === 0 || col === 1) moveTile(id, col, to);
      },
      click: grip ? () => openTileMenu(tileEl, grip) : undefined,
      lifetime,
    });
  });

  // Il clic del puntatore sulla presa lo dà `liftDrag`; quello di Invio, Spazio
  // e lettori di schermo non ha pressioni (`detail` 0) e passa di qui.
  lifetime.listen(root, "click", (e) => {
    const grip = e.detail === 0 && e.target instanceof Element ? e.target.closest<HTMLElement>(".box-grip") : null;
    const tileEl = grip?.closest<HTMLElement>(".tile[data-tile]");
    if (grip && tileEl) openTileMenu(tileEl, grip);
  });

  lifetime.listen(root, "dblclick", (e) => {
    const sizeEl = e.target instanceof Element ? e.target.closest(".box-size") : null;
    const id = sizeEl?.closest<HTMLElement>(".tile[data-tile]")?.dataset.tile;
    if (id) setTileHeight(id, "fit");
  });

  lifetime.listen(root, "keydown", (e) => {
    const target = e.target instanceof HTMLElement ? e.target : null;
    const tileEl = target?.closest<HTMLElement>(".tile[data-tile]");
    const id = tileEl?.dataset.tile;
    if (!tileEl || !id) return;
    const pos = findTilePos(id);
    if (!pos) return;

    if (e.ctrlKey && e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const nextIdx = pos.i + (e.key === "ArrowUp" ? -1 : 1);
      if (!moveTile(id, pos.c, nextIdx)) return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.ctrlKey && e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const targetCol: 0 | 1 = e.key === "ArrowLeft" ? 0 : 1;
      if (targetCol === pos.c) return;
      if (!moveTile(id, targetCol, besidePlace(pos, targetCol))) return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (target?.matches(".box-size")) {
      const step = e.shiftKey ? 64 : 16;
      // Il passo parte dall'altezza scelta, non da dove è arrivata la corsa.
      const chosen = sizes.h[id];
      const cur = (typeof chosen === "number" ? chosen : tileEl.offsetHeight) || BOX_MIN;
      if (e.key === "ArrowDown") setTileHeight(id, Math.min(BOX_MAX, cur + step));
      else if (e.key === "ArrowUp") setTileHeight(id, Math.max(BOX_MIN, cur - step));
      else if (e.key === "Home") setTileHeight(id, BOX_MIN);
      else if (e.key === "End") setTileHeight(id, "fit");
      else return;
      e.preventDefault();
      e.stopPropagation();
    }
  });

  page.append(head, acts, board, emptyEl, backEl);
  scroller.append(page);
  root.append(scroller, guide);

  followNoteFigures(root, lifetime);

  const showSizes = (next: DeskSizes): void => {
    sizes = next;
    stopSplit();
    showSplit(sizes.split);
    splitEl.setAttribute("aria-valuenow", String(Math.round(sizes.split * 100)));
    for (const el of allTiles()) {
      const tid = el.dataset.tile;
      if (tid && sizes.h[tid] !== undefined) {
        setBoxHeight(el, sizes.h[tid]!);
        boxEdges(el);
      }
    }
  };

  // Carica misure locali salvate (split + altezze) in modo asincrono
  void readSizes();

  return {
    element: root,
    teardown: () => lifetime.close(),
    memory: () => ({ vault, sizes: known ? sizes : null, given, moves }),
    adopt: (from) => {
      // La Scrivania di un altro vault non ha niente da dare a questa.
      if (from.vault !== vault) return;
      moves = from.moves;
      given = { ...from.given, ...given, h: { ...from.given.h, ...given.h } };
      // Lette già qui, sono più fresche di quelle che si vedevano prima.
      const under = known ? sizes : from.sizes ?? sizes;
      const settled = known;
      known ||= from.sizes !== null;
      showSizes(withGiven(under));
      if (settled && saveTimer === null) given = {};
    },
  };
}

let registered = false;
export function registerDeskBoardRenderer(): void {
  if (registered) return;
  registered = true;
  registerCustomRenderer(
    DESK_NS,
    (host, payload, onAction) => mountHandover(host, renderDeskBoard(payload as DeskBoardPayload, onAction)),
    isDeskPayload,
  );
}
