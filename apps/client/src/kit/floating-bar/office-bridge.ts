// Ponte strutturale condiviso tra gli adattatori Office (`docx`/`odt`, `xlsx`/`ods`)
// e il vassoio `kit/office-bar/bar.ts` (`PLAN.md` T15–T16).

import { t } from "../../i18n/strings";
import { icon as shellIcon } from "../../ui/icons";
import type { DockSide, FloatingBarItem } from "./types";

export interface OfficeControlLike<S = Record<string, unknown>> {
  readonly id: string;
  readonly name: string;
  readonly key?: string;
  readonly icon?: string;
  readonly glyph?: string;
  readonly gcls?: string;
  readonly text?: string;
  readonly on?: (st: S) => boolean;
  readonly off?: (st: S) => string | false | null | undefined;
  readonly val?: (st: S) => string;
  readonly color?: (st: S) => string | null | undefined;
  readonly fig?: (st: S) => string;
  readonly when?: (st: S) => boolean;
  readonly run?: (btn: HTMLElement, ev?: Event) => void;
  readonly open?: (btn: HTMLElement, ev?: Event) => void;
  readonly arrow?: (btn: HTMLElement) => void;
  readonly menu?: (st: S) => readonly unknown[];
}

export type OfficeItemLike<S = Record<string, unknown>> = "|" | OfficeControlLike<S>;

export interface OfficeSectionLike<S = Record<string, unknown>> {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly ctx?: boolean;
  readonly when?: (st: S) => boolean;
  readonly items: readonly OfficeItemLike<S>[];
}

export interface OfficeBarSpecLike<S = Record<string, unknown>> {
  readonly left?: readonly OfficeItemLike<S>[];
  readonly sections: readonly OfficeSectionLike<S>[];
  readonly state?: () => S;
}

export interface OfficeBarControllerLike {
  readonly el: HTMLElement;
  sync: () => void;
  say: (textOrHtml: string) => void;
  setSection: (id: string, animate?: boolean) => void;
}

export const FB_OFFICE_SHORT: Readonly<Record<string, string>> = {
  b: "Grassetto", i: "Corsivo", u: "Sottol.", s: "Barrato", ink: "Colore", hl: "Evidenzia", fill: "Sfondo",
  bord: "Bordi", style: "Stile", font: "Carattere", size: "Misura", fmt: "Formato", cur: "Valuta", pct: "Percent.",
  "dec+": "+ Decimali", "dec-": "− Decimali", clear: "Pulisci", ul: "Puntato", ol: "Numerato",
  "al-l": "Sinistra", "al-c": "Centra", "al-r": "Destra", "al-j": "Giustifica",
  "va-t": "In alto", "va-m": "Centro vert.", "va-b": "In basso",
  "ind-": "Rientro −", "ind+": "Rientro +", ls: "Interlinea", sum: "Somma", "f-sum": "Somma", sortf: "Ordina",
  cond: "Condiz.", tstyle: "Tabella", "i-table": "Tabella", "i-fn": "Funzione", "i-chk": "Casella",
  "i-sym": "Simbolo", "i-cm": "Commento", "f-fn": "Funzione", "f-show": "Formule", "f-calc": "Calcola",
  "d-az": "A → Z", "d-za": "Z → A", "d-filter": "Filtro", "d-clear": "Pulisci", "d-dup": "Duplicati",
  "r-new": "Commento", "r-del": "Elimina", "r-prev": "Prec.", "r-next": "Succ.",
  "v-freeze": "Blocca", "v-grid": "Griglia", "v-heads": "Intestaz.", "v-zsel": "Zoom sel.",
  "t-head": "Intestaz.", "t-total": "Totale", "t-band": "Alternate", "t-style": "Stili",
  "t-dup": "Duplicati", "t-drop": "Intervallo",
  marg: "Margini", orient: "Orienta", paper: "Foglio", head: "Intestaz.", foot: "Piè pag.", pnum: "Numero",
  track: "Registra", "rv-a": "Accetta", "rv-r": "Rifiuta", "rv-p": "Prec.", "rv-n": "Succ.",
  "rv-all": "Tutte", cm: "Commento",
  "k-play": "Riproduci", "k-shape": "In forma", "k-auto": "Forma auto", "k-hide": "Nascondi",
};

export function officeIconHtml(name?: string): string {
  if (!name) return "";
  const svg = shellIcon(name);
  return svg || `<span class="ico" data-ico="${name}" aria-hidden="true"></span>`;
}

export function createOfficeDock(stageEl: HTMLElement, side: DockSide = "sinistra"): HTMLElement {
  const dock = document.createElement("div");
  dock.className = "pdk fb-dock";
  dock.dataset.side = side;
  dock.dataset.favbar = "on";
  dock.setAttribute("role", "toolbar");
  dock.setAttribute("aria-label", t("barra.dock.etichetta"));
  const grip = document.createElement("button");
  grip.type = "button";
  grip.className = "pdk-grip";
  grip.setAttribute("aria-label", t("barra.dock.lato"));
  grip.setAttribute("aria-haspopup", "dialog");
  dock.append(grip);
  stageEl.append(dock);
  return dock;
}

export function indexOfficeSpec<S>(spec: OfficeBarSpecLike<S>): {
  readonly cmdMap: Map<string, OfficeControlLike<S>>;
  readonly cmdGroup: Map<string, string>;
} {
  const cmdMap = new Map<string, OfficeControlLike<S>>();
  const cmdGroup = new Map<string, string>();
  for (const item of spec.left ?? []) {
    if (item !== "|") {
      cmdMap.set(item.id, item);
      cmdGroup.set(item.id, "hist");
    }
  }
  for (const sec of spec.sections) {
    const grp = sec.id === "home" ? "fmt" : sec.id === "draw" ? "tool" : "act";
    for (const item of sec.items) {
      if (item !== "|") {
        cmdMap.set(item.id, item);
        cmdGroup.set(item.id, grp);
      }
    }
  }
  return { cmdMap, cmdGroup };
}

export function resolveOfficeControl<S>(
  ctrl: OfficeControlLike<S>,
  group: string,
  curSt: S,
  opts: {
    readonly forceDisabledReason?: string | null;
    readonly beforeRun?: (id: string) => void;
    readonly afterRun?: () => void;
    readonly openMenu?: (anchor: HTMLElement, ctrl: OfficeControlLike<S>, st: S) => void;
  } = {},
): FloatingBarItem | null {
  if (ctrl.when && !ctrl.when(curSt)) return null;
  const why = opts.forceDisabledReason ?? (ctrl.off ? ctrl.off(curSt) : false);
  const icoName = ctrl.fig ? ctrl.fig(curSt) : ctrl.icon;
  const colVal = ctrl.color ? ctrl.color(curSt) ?? "" : "";
  const valStr = ctrl.val ? ctrl.val(curSt) : undefined;
  const opensPop = Boolean(ctrl.menu || ctrl.open || ctrl.val);
  return {
    id: ctrl.id,
    group,
    label: ctrl.text || ctrl.name,
    short: FB_OFFICE_SHORT[ctrl.id] || ctrl.text || ctrl.name,
    fullLabel: ctrl.name,
    key: ctrl.key ?? "",
    icon: officeIconHtml(icoName),
    hasColor: Boolean(ctrl.color),
    color: colVal || undefined,
    val: valStr,
    on: ctrl.on ? Boolean(ctrl.on(curSt)) : false,
    disabled: Boolean(why),
    disabledReason: typeof why === "string" ? why : undefined,
    isAction: !ctrl.on,
    opensPop,
    run: (anchor) => {
      if (why) return;
      opts.beforeRun?.(ctrl.id);
      if (ctrl.menu && opts.openMenu) {
        opts.openMenu(anchor, ctrl, curSt);
      } else if (ctrl.open) {
        ctrl.open(anchor);
      } else if (ctrl.run) {
        ctrl.run(anchor);
      }
      opts.afterRun?.();
    },
  };
}
