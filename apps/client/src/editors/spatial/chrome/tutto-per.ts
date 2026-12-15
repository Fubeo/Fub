// Il foglio «Tutto per questa scelta» (Piano 8 T15, `svzAllFor` di
// `svg-v27.js` 504–520 nel simulatore): tutti i comandi che lavorano sulla
// scelta, una sezione per il posto dove abitano, in tre colonne riempite a
// turno nella più corta. Galleggia accanto al pulsante che lo apre, sul foglio
// del disegno (`fogli.ts`); Invio o un clic eseguono la voce e chiudono, Esc
// chiude e rende il fuoco al pulsante.

import { iconEl } from "../../../ui/icons";
import type { Lifetime } from "../../../ui/lifetime";
import { t } from "../strings";
import { openFloatingSheet } from "../tools/editor/chrome/fogli";

export interface AllForEntry {
  readonly id: string;
  /// La sezione: il posto dove il comando abita.
  readonly group: string;
  readonly label: string;
  /// Apre una finestra: il nome prende «…».
  readonly opensDialog?: boolean;
  readonly shortcut?: string;
  readonly disabled?: boolean;
  /// Perché è spenta, per il suggerimento.
  readonly disabledReason?: string;
  readonly run: () => void;
}

export interface BalancedColumn<T> {
  readonly groups: readonly { readonly title: string; readonly items: readonly T[] }[];
  readonly weight: number;
}

export interface AllForSheetOptions {
  /// Il pulsante che lo apre: il foglio gli sta accanto e gli rende il fuoco.
  readonly anchor: HTMLElement;
  /// Di chi sono i comandi: il nome dell'oggetto scelto, o «N oggetti».
  readonly subjectLabel: string;
  readonly entries: readonly AllForEntry[];
  readonly columns?: number;
  readonly lifetime?: Lifetime;
}

export interface AllForSheetHandle {
  readonly el: HTMLElement;
  close(): void;
}

/// Ripartisce le sezioni nelle `columnCount` colonne riempiendo sempre la
/// colonna più corta, col peso di `svzAllFor` (le voci più 1,4 per la testata).
export function balanceGroupsInColumns<T>(
  entries: readonly T[],
  groupOf: (entry: T) => string,
  columnCount = 3,
): readonly BalancedColumn<T>[] {
  const byGroup = new Map<string, T[]>();
  for (const entry of entries) {
    const g = groupOf(entry);
    let bucket = byGroup.get(g);
    if (!bucket) {
      bucket = [];
      byGroup.set(g, bucket);
    }
    bucket.push(entry);
  }
  const count = Math.max(1, columnCount);
  const cols: { groups: { title: string; items: T[] }[]; weight: number }[] = Array.from({ length: count }, () => ({ groups: [], weight: 0 }));
  for (const [title, items] of byGroup) {
    let shortest = cols[0]!;
    for (const col of cols) if (col.weight < shortest.weight) shortest = col;
    shortest.weight += items.length + 1.4;
    shortest.groups.push({ title, items });
  }
  return cols;
}

export function openAllForSheet(opts: AllForSheetOptions): AllForSheetHandle {
  const doc = opts.anchor.ownerDocument;
  const colCount = opts.columns ?? 3;
  const balanced = balanceGroupsInColumns(opts.entries, (e) => e.group, colCount);
  const content = doc.createElement("div");
  content.className = "draw-tutto-per-in";

  const head = doc.createElement("div");
  head.className = "draw-tutto-per-h";
  const title = doc.createElement("b");
  title.textContent = t("draw.design.allfor.title", { what: opts.subjectLabel });
  const count = doc.createElement("span");
  count.textContent = String(opts.entries.length);
  head.append(title, count);

  const colsWrap = doc.createElement("div");
  colsWrap.className = "draw-tutto-per-cols";
  colsWrap.style.setProperty("--n", String(colCount));
  const flat: AllForEntry[] = [];
  for (const col of balanced) {
    const colEl = doc.createElement("div");
    colEl.className = "draw-tutto-per-col";
    for (const grp of col.groups) {
      const fam = doc.createElement("div");
      fam.className = "draw-tutto-per-fam";
      fam.setAttribute("role", "group");
      fam.setAttribute("aria-label", grp.title);
      const sec = doc.createElement("p");
      sec.className = "draw-tutto-per-sec";
      sec.textContent = grp.title;
      const badge = doc.createElement("span");
      badge.textContent = String(grp.items.length);
      sec.append(badge);
      fam.append(sec);
      for (const entry of grp.items) {
        const idx = flat.push(entry) - 1;
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.setAttribute("role", "menuitem");
        btn.dataset.tuttoPer = String(idx);
        if (entry.disabled) {
          btn.setAttribute("aria-disabled", "true");
          if (entry.disabledReason) btn.title = entry.disabledReason;
        }
        const labelSpan = doc.createElement("span");
        labelSpan.textContent = entry.opensDialog ? `${entry.label}…` : entry.label;
        btn.append(labelSpan);
        if (entry.shortcut) {
          const kbd = doc.createElement("kbd");
          kbd.textContent = entry.shortcut;
          btn.append(kbd);
        }
        fam.append(btn);
      }
      colEl.append(fam);
    }
    colsWrap.append(colEl);
  }

  const note = doc.createElement("div");
  note.className = "draw-tutto-per-x";
  const help = iconEl("draw-help");
  if (help !== null) note.append(help);
  const noteText = doc.createElement("span");
  noteText.textContent = t("draw.design.allfor.note");
  note.append(noteText);
  content.append(head, colsWrap, note);

  // Il foglio rende da sé il fuoco al pulsante e ne tiene `aria-expanded`.
  const sheet = openFloatingSheet({
    anchor: opts.anchor,
    content,
    placement: "left",
    className: "draw-tutto-per",
    role: "menu",
    label: t("draw.design.all"),
    ...(opts.lifetime === undefined ? {} : { lifetime: opts.lifetime }),
  });
  const el = sheet.element;
  const close = (): void => sheet.close();

  content.addEventListener("click", (ev) => {
    const btn = ev.target instanceof Element ? ev.target.closest<HTMLElement>("[data-tutto-per]") : null;
    if (!btn || btn.getAttribute("aria-disabled") === "true") return;
    const entry = flat[Number(btn.dataset.tuttoPer)];
    close();
    entry?.run();
  });
  content.querySelector<HTMLButtonElement>('[data-tutto-per]:not([aria-disabled="true"])')?.focus({ preventScroll: true });
  return { el, close };
}
