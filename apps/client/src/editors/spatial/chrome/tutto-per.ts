// Il foglio «Tutto per questa scelta» a tre colonne bilanciate (`PLAN.md` Piano 8 T15).
// Porting tipato di `svzAllFor` (`PLAN-ui/src/svg-v27.js` 496–516).

import { openLifetime, type Lifetime } from "../../../ui/lifetime";

export interface AllForEntry {
  readonly id: string;
  readonly group: string;
  readonly label: string;
  readonly opensDialog?: boolean;
  readonly shortcut?: string;
  readonly disabled?: boolean;
  readonly disabledReason?: string;
  readonly run: () => void;
}

export interface BalancedColumn<T> {
  readonly groups: readonly { readonly title: string; readonly items: readonly T[] }[];
  readonly weight: number;
}

export interface AllForSheetOptions {
  readonly host: HTMLElement;
  readonly subjectLabel: string;
  readonly entries: readonly AllForEntry[];
  readonly returnFocus?: HTMLElement | null;
  readonly columns?: number;
  readonly lifetime?: Lifetime;
}

export interface AllForSheetHandle {
  readonly el: HTMLElement;
  close(restoreFocus?: boolean): void;
}

/// Ripartisce le sezioni nelle `columnCount` colonne riempiendo sempre la colonna
/// più corta, con lo stesso peso di `svzAllFor` (`items.length + 1.4`).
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
  const cols: { groups: { title: string; items: T[] }[]; weight: number }[] = Array.from(
    { length: count },
    () => ({ groups: [], weight: 0 }),
  );

  for (const [title, items] of byGroup) {
    let shortest = cols[0]!;
    for (const col of cols) {
      if (col.weight < shortest.weight) shortest = col;
    }
    shortest.weight += items.length + 1.4;
    shortest.groups.push({ title, items });
  }
  return cols;
}

export function openAllForSheet(opts: AllForSheetOptions): AllForSheetHandle {
  const life = openLifetime();
  opts.lifetime?.add(() => life.close());

  const doc = opts.host.ownerDocument;
  const colCount = opts.columns ?? 3;
  const balanced = balanceGroupsInColumns(opts.entries, (e) => e.group, colCount);

  const el = doc.createElement("div");
  el.className = "draw-tutto-per svz-all";
  el.setAttribute("role", "menu");
  el.setAttribute("aria-label", "Tutto per questa scelta");

  const head = doc.createElement("div");
  head.className = "svz-flyh";
  const title = doc.createElement("b");
  title.textContent = `Tutto per ${opts.subjectLabel}`;
  const count = doc.createElement("span");
  count.textContent = String(opts.entries.length);
  head.append(title, count);

  const colsWrap = doc.createElement("div");
  colsWrap.className = "svz-cols";
  colsWrap.style.setProperty("--n", String(colCount));

  const flat: AllForEntry[] = [];
  for (const col of balanced) {
    const colEl = doc.createElement("div");
    colEl.className = "svz-col";
    for (const grp of col.groups) {
      const fam = doc.createElement("div");
      fam.className = "svz-fam";
      const sec = doc.createElement("p");
      sec.className = "sec";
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
        btn.dataset.svzr = String(idx);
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
  note.className = "svz-allx";
  const noteText = doc.createElement("span");
  noteText.textContent = "Tutti i comandi che lavorano su ciò che hai scelto, dai menu del disegno e dal Design.";
  note.append(noteText);

  el.append(head, colsWrap, note);
  opts.host.append(el);

  const close = (restoreFocus = true) => {
    if (life.closed) return;
    life.close();
    if (restoreFocus) opts.returnFocus?.focus?.();
  };

  life.listen(el, "click", (ev) => {
    const btn = ev.target instanceof Element ? ev.target.closest<HTMLElement>("[data-svzr]") : null;
    if (!btn || btn.getAttribute("aria-disabled") === "true") return;
    const entry = flat[Number(btn.dataset.svzr)];
    close(false);
    entry?.run();
  });

  life.listen(el, "keydown", (ev) => {
    const ke = ev as KeyboardEvent;
    if (ke.key === "Escape") {
      ke.preventDefault();
      ke.stopPropagation();
      close(true);
    }
  });

  life.add(() => el.remove());
  el.querySelector<HTMLButtonElement>('[data-svzr]:not([aria-disabled="true"])')?.focus();

  return { el, close };
}
