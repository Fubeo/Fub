// Il menu del disegno a due piani (`PLAN.md` Piano 8 T12).
// Primo piano: gruppi con il conteggio «N ›» + eventuali voci dirette e nota in fondo.
// Secondo piano: «‹ Menu», titolo del gruppo con N, sezioni per i sottomenu di 2° livello
// e percorso scritto per esteso («Allinea › A sinistra») per i livelli più profondi.

import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import type { MenuItem } from "../../../ui/menu";

export interface FlattenedMenuSection {
  readonly title: string | null;
  readonly items: readonly { readonly item: MenuItem; readonly displayLabel: string }[];
}

export interface DrawMenuSheetOptions {
  readonly host: HTMLElement;
  readonly items: readonly MenuItem[];
  readonly workspace: "simple" | "full";
  readonly searchShortcut?: string;
  readonly returnFocus?: HTMLElement | null;
  readonly lifetime?: Lifetime;
}

export interface DrawMenuSheetHandle {
  readonly el: HTMLElement;
  openGroup(groupIndex: number): void;
  backToRoot(): void;
  close(restoreFocus?: boolean): void;
}

/// Conta quante voci foglia eseguibili stanno dentro una voce (ricorsivamente).
export function countMenuLeaves(item: MenuItem): number {
  if (Array.isArray(item.items)) {
    let total = 0;
    for (const child of item.items) total += countMenuLeaves(child);
    return total;
  }
  return 1;
}

function collectDeepLeaves(
  items: readonly MenuItem[],
  prefix: string,
  out: { readonly item: MenuItem; readonly displayLabel: string }[],
): void {
  for (const child of items) {
    if (Array.isArray(child.items)) {
      const nextPrefix = prefix ? `${prefix} › ${child.label}` : child.label;
      collectDeepLeaves(child.items, nextPrefix, out);
    } else {
      out.push({
        item: child,
        displayLabel: prefix ? `${prefix} › ${child.label}` : child.label,
      });
    }
  }
}

/// Converte un gruppo di primo livello in sezioni pronte per il secondo piano:
/// i figli diretti vanno nella sezione iniziale (`title: null`), i sottomenu di
/// secondo livello diventano sezioni (`.sec`) e i livelli più profondi portano
/// il prefisso «Sotto › Voce».
export function flattenGroupSections(group: MenuItem): readonly FlattenedMenuSection[] {
  const children = Array.isArray(group.items) ? group.items : [];
  const sections: FlattenedMenuSection[] = [];
  let loose: { readonly item: MenuItem; readonly displayLabel: string }[] = [];

  const flushLoose = () => {
    if (loose.length > 0) {
      sections.push({ title: null, items: loose });
      loose = [];
    }
  };

  for (const child of children) {
    if (Array.isArray(child.items)) {
      flushLoose();
      const entries: { readonly item: MenuItem; readonly displayLabel: string }[] = [];
      collectDeepLeaves(child.items, "", entries);
      if (entries.length > 0) {
        sections.push({ title: child.label, items: entries });
      }
    } else {
      loose.push({ item: child, displayLabel: child.label });
    }
  }
  flushLoose();
  return sections;
}

export function openDrawMenuSheet(opts: DrawMenuSheetOptions): DrawMenuSheetHandle {
  const life = openLifetime();
  opts.lifetime?.add(() => life.close());

  const doc = opts.host.ownerDocument;
  // Filtra gruppi con sottomenu vuoti
  const visibleRoot = opts.items.filter((item) => !Array.isArray(item.items) || countMenuLeaves(item) > 0);

  const el = doc.createElement("div");
  el.setAttribute("role", "menu");
  el.setAttribute("aria-label", "Menu del disegno");
  opts.host.append(el);

  let activeGroupIndex: number | null = null;
  let lastFocusedGroupIndex = 0;

  const close = (restoreFocus = true) => {
    if (life.closed) return;
    life.close();
    if (restoreFocus) opts.returnFocus?.focus?.();
  };

  const focusableRows = (): HTMLButtonElement[] =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('button[role^="menuitem"]'));

  const runLeaf = (item: MenuItem, btn: HTMLButtonElement) => {
    if (item.disabled) return;
    if (item.choice && item.keep) {
      const nextChecked = !item.checked;
      item.checked = nextChecked;
      btn.setAttribute("aria-checked", String(nextChecked));
      void item.run?.();
      return;
    }
    close(false);
    void item.run?.();
  };

  const buildLeafButton = (item: MenuItem, displayLabel: string): HTMLButtonElement => {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.setAttribute(
      "role",
      item.choice === "radio" ? "menuitemradio" : item.choice === "checkbox" ? "menuitemcheckbox" : "menuitem",
    );
    if (item.choice) btn.setAttribute("aria-checked", String(Boolean(item.checked)));
    if (item.disabled) {
      btn.setAttribute("aria-disabled", "true");
      if (item.description) btn.title = item.description;
    }
    if (item.danger) btn.dataset.danger = "true";

    const labelSpan = doc.createElement("span");
    labelSpan.textContent = displayLabel;
    btn.append(labelSpan);

    if (item.hint) {
      const kbd = doc.createElement("kbd");
      kbd.textContent = item.hint;
      btn.append(kbd);
    }

    btn.addEventListener("click", () => runLeaf(item, btn));
    return btn;
  };

  const renderRoot = (focusIndex = 0) => {
    activeGroupIndex = null;
    el.className = "draw-menu-foglio svz-menu";
    const frag = doc.createDocumentFragment();

    visibleRoot.forEach((item, index) => {
      if (Array.isArray(item.items)) {
        const count = countMenuLeaves(item);
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.setAttribute("role", "menuitem");
        btn.setAttribute("aria-haspopup", "menu");
        btn.dataset.svzg = String(index);
        const name = doc.createElement("span");
        name.textContent = item.label;
        const badge = doc.createElement("i");
        badge.className = "svz-sub";
        badge.textContent = `${count} ›`;
        btn.append(name, badge);
        btn.addEventListener("click", () => openGroup(index));
        frag.append(btn);
      } else {
        frag.append(buildLeafButton(item, item.label));
      }
    });

    const note = doc.createElement("p");
    note.className = "menu-note";
    const shortcut = opts.searchShortcut ?? "Ctrl /";
    note.textContent =
      opts.workspace === "full"
        ? `Tutti i comandi del Motore del disegno, nei suoi menu. Per trovarne uno al volo: ${shortcut}`
        : `Per trovare un comando al volo: ${shortcut}`;
    frag.append(note);

    el.replaceChildren(frag);
    const rows = focusableRows();
    const target = rows[Math.min(focusIndex, Math.max(0, rows.length - 1))];
    target?.focus();
  };

  const openGroup = (groupIndex: number) => {
    const group = visibleRoot[groupIndex];
    if (!group || !Array.isArray(group.items)) return;
    activeGroupIndex = groupIndex;
    lastFocusedGroupIndex = groupIndex;
    el.className = "draw-menu-gruppo svz-subm";

    const frag = doc.createDocumentFragment();
    const backBtn = doc.createElement("button");
    backBtn.type = "button";
    backBtn.setAttribute("role", "menuitem");
    backBtn.dataset.svzg = "";
    backBtn.textContent = "‹ Menu";
    backBtn.addEventListener("click", () => renderRoot(lastFocusedGroupIndex));
    frag.append(backBtn);

    const header = doc.createElement("p");
    header.className = "sec";
    header.textContent = group.label;
    const total = doc.createElement("span");
    total.textContent = String(countMenuLeaves(group));
    header.append(total);
    frag.append(header);

    const sections = flattenGroupSections(group);
    for (const sec of sections) {
      if (sec.title) {
        const secEl = doc.createElement("p");
        secEl.className = "sec";
        secEl.textContent = sec.title;
        frag.append(secEl);
      }
      for (const entry of sec.items) {
        frag.append(buildLeafButton(entry.item, entry.displayLabel));
      }
    }

    el.replaceChildren(frag);
    const rows = focusableRows();
    (rows[1] ?? rows[0])?.focus();
  };

  life.listen(el, "keydown", (ev) => {
    const ke = ev as KeyboardEvent;
    const rows = focusableRows();
    const curIdx = rows.indexOf(doc.activeElement as HTMLButtonElement);

    if (ke.key === "Escape") {
      ke.preventDefault();
      ke.stopPropagation();
      close(true);
      return;
    }
    if (ke.key === "ArrowDown" && rows.length > 0) {
      ke.preventDefault();
      rows[(curIdx + 1 + rows.length) % rows.length]?.focus();
      return;
    }
    if (ke.key === "ArrowUp" && rows.length > 0) {
      ke.preventDefault();
      rows[(curIdx - 1 + rows.length) % rows.length]?.focus();
      return;
    }
    if (ke.key === "Home" && rows.length > 0) {
      ke.preventDefault();
      rows[0]?.focus();
      return;
    }
    if (ke.key === "End" && rows.length > 0) {
      ke.preventDefault();
      rows[rows.length - 1]?.focus();
      return;
    }
    if (ke.key === "ArrowRight" && activeGroupIndex === null) {
      const active = doc.activeElement as HTMLElement | null;
      if (active?.dataset.svzg && active.dataset.svzg !== "") {
        ke.preventDefault();
        openGroup(Number(active.dataset.svzg));
      }
      return;
    }
    if ((ke.key === "ArrowLeft" || ke.key === "Backspace") && activeGroupIndex !== null) {
      ke.preventDefault();
      renderRoot(lastFocusedGroupIndex);
    }
  });

  life.add(() => el.remove());
  renderRoot(0);

  return {
    el,
    openGroup,
    backToRoot: () => renderRoot(lastFocusedGroupIndex),
    close,
  };
}
