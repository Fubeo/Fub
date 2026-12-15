// Il menu ≡ del disegno a due piani (Piano 8 T12, `svzMenu` di `svg-v27.js` 426–455).
//
// Il primo piano ha i gruppi, ognuno con quante voci si possono scegliere dentro («N ›»), le voci
// senza sottomenu e in fondo la nota per trovare un comando al volo. Il secondo piano ha «‹ Menu»,
// il nome del gruppo col suo conteggio e le voci: i sottomenu di secondo livello sono sezioni
// (`.sec`), quelli più profondi si scrivono per esteso («Allinea › A sinistra»).
//
// Differenze dal simulatore, imposte dall'app:
// - le voci sono `MenuItem`, le stesse del menu di prima: tengono la spunta, il tasto, l'icona,
//   `danger` e il perché di una voce spenta (`.svz-why`, che nel simulatore dice sempre «scegli
//   qualcosa»); le voci di primo livello senza sottomenu (il Semplice ne ha) sono righe come quelle
//   del secondo piano;
// - il foglio è quello del kit (`fogli.ts`): Esc, il gesto fuori e il fuoco di ritorno li tiene lui.
//   Ogni piano è un foglio nuovo, come `svzFloat` con `again` nel simulatore;
// - un sottomenu che prepara le sue voci quando serve (`items` è una funzione) mostra «›» senza
//   numero, e le voci arrivano all'apertura del gruppo.

import type { PopoverPlacement } from "../../../../../kit/popover";
import { menuKeys, type MenuItem } from "../../../../../ui/menu";
import { iconEl } from "../../../../../ui/icons";
import { adopt } from "../../../../../kit/owned";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { t } from "../../../strings";
import type { LatoStrumenti } from "../foglio-vuoto";
import { openFloatingSheet, type FloatingSheetHandle } from "./fogli";

/// Una riga del secondo piano: la voce e il nome con cui si mostra.
export interface MenuRow {
  readonly item: MenuItem;
  readonly label: string;
}

/// Una sezione del secondo piano: `title` è `null` per le voci dirette del gruppo.
export interface MenuSection {
  readonly title: string | null;
  readonly rows: readonly MenuRow[];
}

/// La nota in fondo al primo piano, col tasto della ricerca se ce n'è uno.
export interface MenuNote {
  readonly text: string;
  readonly key: string | null;
}

export interface DrawMenuOptions {
  readonly anchor: HTMLElement;
  readonly items: readonly MenuItem[];
  readonly note: MenuNote;
  readonly side?: LatoStrumenti;
  /// Dove si apre rispetto all'ancora; senza, lo dice `side`.
  readonly placement?: PopoverPlacement;
  /// Quanto può essere alto il secondo piano (px): la tavola meno 24 px.
  readonly maxHeight?: () => number;
  readonly lifetime: Lifetime;
  /// Il menu si è chiuso; `fuori` se l'ha chiuso un gesto o il fuoco andato altrove.
  readonly onClose?: (fuori: boolean) => void;
}

export interface DrawMenuHandle {
  readonly closed: boolean;
  /// La superficie del piano aperto.
  element(): HTMLElement | null;
  /// Apre il secondo piano del gruppo `index` del primo piano.
  openGroup(index: number): Promise<void>;
  /// Torna al primo piano, col fuoco sul gruppo di prima.
  back(): void;
  close(): void;
  /// `teardown` gira quando il menu si chiude (subito, se è già chiuso).
  onClosed(teardown: () => void): void;
}

const isLazy = (item: MenuItem): boolean => typeof item.items === "function";
const hasChildren = (item: MenuItem): boolean => item.items !== undefined;

/// Quante voci si possono scegliere dentro `item`, a ogni profondità; le note non contano. Una voce
/// senza sottomenu conta uno; un sottomenu che prepara le voci quando serve conta zero.
export function countMenuLeaves(item: MenuItem): number {
  const children = item.items;
  if (children === undefined) return item.note === true ? 0 : 1;
  if (typeof children === "function") return 0;
  let total = 0;
  for (const child of children) total += countMenuLeaves(child);
  return total;
}

/// Un gruppo del primo piano si mostra se ha qualcosa dentro (un gruppo vuoto no).
export function groupShown(item: MenuItem): boolean {
  return isLazy(item) || countMenuLeaves(item) > 0;
}

function collect(items: readonly MenuItem[], prefix: string, out: MenuRow[]): void {
  for (const child of items) {
    const label = prefix === "" ? child.label : `${prefix} › ${child.label}`;
    if (Array.isArray(child.items)) collect(child.items, label, out);
    else if (!isLazy(child)) out.push({ item: child, label });
  }
}

/// Le sezioni del secondo piano di `children`, come `svzMenu`: le voci dirette in una sezione
/// senza nome, in cima; ogni sottomenu una sezione col suo nome, con le voci più profonde
/// scritte per esteso. Le sezioni vuote non ci sono. Il simulatore mette la sezione senza
/// nome al posto della prima voce diretta; nei suoi menu le voci dirette vengono prima, nel
/// Completo no (`Oggetto` comincia con `Disponi`), e sotto un titolo sembrerebbero sue.
export function groupSections(children: readonly MenuItem[]): MenuSection[] {
  const sections: { title: string | null; rows: MenuRow[] }[] = [];
  let loose: MenuRow[] | null = null;
  for (const child of children) {
    if (Array.isArray(child.items)) {
      const rows: MenuRow[] = [];
      collect(child.items, "", rows);
      if (rows.length > 0) sections.push({ title: child.label, rows });
    } else if (!isLazy(child)) {
      if (loose === null) {
        loose = [];
        sections.unshift({ title: null, rows: loose });
      }
      loose.push({ item: child, label: child.label });
    }
  }
  return sections;
}

async function resolved(item: MenuItem): Promise<MenuItem> {
  const children = item.items;
  if (children === undefined) return item;
  const list = typeof children === "function" ? await children() : children;
  return { ...item, items: await Promise.all(list.map(resolved)) };
}

/// Dice se il gesto di una spunta che resta aperta non è riuscito (`run` di `MenuItem`).
async function failed(outcome: unknown): Promise<boolean> {
  try {
    return (await outcome) === false;
  } catch {
    return true;
  }
}

export function openDrawMenu(opts: DrawMenuOptions): DrawMenuHandle {
  const life = openLifetime();
  // `adopt`: chiuso il menu, la vita dell'editor non trattiene più le sue voci.
  life.add(adopt(opts.lifetime, () => life.close()));
  const doc = opts.anchor.ownerDocument;
  const roots = opts.items.filter((item) => !hasChildren(item) || groupShown(item));

  let sheet: FloatingSheetHandle | null = null;
  let switching = false;
  let closed = false;
  let lastGroup = -1;
  // I clic sulle spunte che restano aperte, per voce.
  const clicks = new WeakMap<MenuItem, number>();
  // Il piano chiesto per ultimo: un gruppo pigro che arriva dopo un altro gesto non lo copre.
  let turn = 0;

  // Esc o un gesto fuori. Il fuoco torna al ≡ se non è andato altrove: WebKitGTK non mette il
  // fuoco su un pulsante cliccato, e il foglio lo renderebbe al corpo della pagina.
  const finish = (fuori = false): void => {
    if (closed) return;
    closed = true;
    opts.anchor.setAttribute("aria-expanded", "false");
    life.close();
    // Chiuso da una voce, il fuoco rimasto sul corpo torna all'ancora; chiuso da un
    // gesto o dal fuoco andato altrove resta dove l'ha messo chi l'ha spostato.
    const now = doc.activeElement;
    if (!fuori && (now === null || now === doc.body) && opts.anchor.isConnected) opts.anchor.focus({ preventScroll: true });
    opts.onClose?.(fuori);
  };
  life.add(() => {
    const open = sheet;
    sheet = null;
    open?.close();
    if (!closed) {
      closed = true;
      opts.anchor.setAttribute("aria-expanded", "false");
      opts.onClose?.(false);
    }
  });

  const mount = (content: HTMLElement, className: string): HTMLElement => {
    const old = sheet;
    switching = true;
    old?.close();
    switching = false;
    const opened = openFloatingSheet({
      anchor: opts.anchor,
      ...(opts.side === undefined ? {} : { side: opts.side }),
      ...(opts.placement === undefined ? {} : { placement: opts.placement }),
      content,
      role: "dialog",
      label: t("draw.cornice.menu.label"),
      className,
      lifetime: life,
      onClose: (reason) => {
        if (!switching && sheet === opened) finish(reason === "outside");
      },
    });
    sheet = opened;
    opts.anchor.setAttribute("aria-expanded", "true");
    return opened.element;
  };

  const leaf = (row: MenuRow, inGroup: boolean): HTMLButtonElement => {
    const { item } = row;
    const button = doc.createElement("button");
    button.type = "button";
    button.setAttribute("role", item.choice === undefined ? "menuitem" : `menuitem${item.choice}`);
    if (item.choice !== undefined) button.setAttribute("aria-checked", String(item.checked === true));
    if (item.disabled === true) button.setAttribute("aria-disabled", "true");
    if (item.danger === true) button.classList.add("danger");
    const glyph = item.icon === undefined ? null : iconEl(item.icon);
    if (glyph !== null) {
      glyph.classList.add("ico");
      button.append(glyph);
    }
    const name = doc.createElement("span");
    name.textContent = row.label;
    name.title = row.label;
    button.append(name);
    if (item.disabled === true && item.description) {
      const why = doc.createElement("i");
      why.className = "svz-why";
      why.textContent = item.description;
      // Il motivo intero, anche quando la riga lo taglia.
      why.title = item.description;
      button.append(why);
    } else if (inGroup) {
      const where = doc.createElement("span");
      where.className = "svz-where";
      button.append(where);
    }
    if (item.hint) {
      const kbd = doc.createElement("kbd");
      kbd.textContent = menuKeys(item.hint);
      button.append(kbd);
      button.setAttribute("aria-keyshortcuts", item.hint);
    }
    button.addEventListener("click", () => void choose(item, button));
    return button;
  };

  const choose = async (item: MenuItem, button: HTMLButtonElement): Promise<void> => {
    if (item.disabled === true || closed) return;
    if (item.choice === "checkbox" && item.keep === true) {
      const was = item.checked === true;
      item.checked = !was;
      button.setAttribute("aria-checked", String(!was));
      const mine = (clicks.get(item) ?? 0) + 1;
      clicks.set(item, mine);
      // Torna indietro solo se nessun clic è venuto dopo: un fallimento vecchio non disfa uno nuovo.
      if ((await failed(item.run?.())) && clicks.get(item) === mine) {
        item.checked = was;
        if (button.isConnected) button.setAttribute("aria-checked", String(was));
      }
      return;
    }
    close();
    void item.run?.();
  };

  const list = (className: string): HTMLElement => {
    const wrap = doc.createElement("div");
    wrap.className = className;
    // Il menu è l'elenco; il foglio che lo porta è un dialogo col suo nome, come
    // il menu col campo di `ui/menu.ts`: un `role=menu` sul `body`, fuori dai
    // punti di riferimento della pagina, non è una regione per chi legge (axe `region`).
    wrap.setAttribute("role", "menu");
    wrap.setAttribute("aria-label", t("draw.cornice.menu.label"));
    return wrap;
  };

  const focusRow = (surface: HTMLElement, pick: (rows: HTMLButtonElement[]) => HTMLButtonElement | undefined): void => {
    const rows = [...surface.querySelectorAll<HTMLButtonElement>('button[role^="menuitem"]')];
    (pick(rows) ?? rows[0])?.focus({ preventScroll: true });
  };

  const showRoot = (focusGroup: number): void => {
    if (closed) return;
    turn += 1;
    const wrap = list("draw-menu-elenco");
    roots.forEach((item, index) => {
      if (!hasChildren(item)) {
        if (item.note === true) {
          const note = doc.createElement("p");
          note.className = "menu-note";
          note.textContent = item.label;
          wrap.append(note);
        } else wrap.append(leaf({ item, label: item.label }, false));
        return;
      }
      const count = countMenuLeaves(item);
      const button = doc.createElement("button");
      button.type = "button";
      button.setAttribute("role", "menuitem");
      button.setAttribute("aria-haspopup", "menu");
      button.dataset.gruppo = String(index);
      if (!isLazy(item)) button.setAttribute("aria-label", t("draw.cornice.menu.group", { name: item.label, count: String(count) }));
      const name = doc.createElement("span");
      name.textContent = item.label;
      name.title = item.label;
      const sub = doc.createElement("i");
      sub.className = "svz-sub";
      sub.textContent = isLazy(item) ? "›" : `${count} ›`;
      button.append(name, sub);
      button.addEventListener("click", () => void openGroup(index));
      wrap.append(button);
    });
    const note = doc.createElement("p");
    note.className = "menu-note";
    note.append(opts.note.text);
    if (opts.note.key !== null) {
      const kbd = doc.createElement("kbd");
      kbd.textContent = opts.note.key;
      note.append(" ", kbd);
    }
    wrap.append(note);
    const surface = mount(wrap, "draw-menu-foglio");
    surface.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowRight") return;
      const group = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-gruppo]");
      if (group === null || group === undefined) return;
      event.preventDefault();
      void openGroup(Number(group.dataset.gruppo));
    });
    focusRow(surface, (rows) =>
      focusGroup < 0 ? rows.find((row) => row.getAttribute("aria-disabled") !== "true") : rows.find((row) => row.dataset.gruppo === String(focusGroup)),
    );
  };

  const openGroup = async (index: number): Promise<void> => {
    const source = roots[index];
    if (source === undefined || !hasChildren(source) || closed) return;
    const mine = (turn += 1);
    let group: MenuItem;
    try {
      group = await resolved(source);
    } catch {
      return;
    }
    if (closed || mine !== turn) return;
    lastGroup = index;
    const children = Array.isArray(group.items) ? group.items : [];
    const wrap = list("draw-menu-elenco");
    const back = doc.createElement("button");
    back.type = "button";
    back.setAttribute("role", "menuitem");
    back.dataset.indietro = "";
    const caret = iconEl("caret-left");
    if (caret !== null) {
      caret.classList.add("ico");
      caret.setAttribute("width", "14");
      caret.setAttribute("height", "14");
      back.append(caret);
    }
    const backName = doc.createElement("span");
    backName.textContent = t("draw.cornice.menu.back");
    back.append(backName);
    back.addEventListener("click", () => showRoot(lastGroup));
    const head = doc.createElement("p");
    head.className = "sec";
    head.append(group.label);
    const total = doc.createElement("span");
    total.textContent = String(countMenuLeaves(group));
    head.append(total);
    wrap.append(back, head);
    for (const section of groupSections(children)) {
      if (section.title !== null) {
        const sec = doc.createElement("p");
        sec.className = "sec";
        sec.textContent = section.title;
        wrap.append(sec);
      }
      for (const row of section.rows) {
        if (row.item.note === true) {
          const note = doc.createElement("p");
          note.className = "menu-note";
          note.textContent = row.label;
          wrap.append(note);
        } else wrap.append(leaf(row, true));
      }
    }
    const surface = mount(wrap, "draw-menu-gruppo");
    const view = doc.defaultView;
    const tall = Math.round(Math.min((view?.innerHeight ?? 0) * 0.7, opts.maxHeight?.() ?? Number.POSITIVE_INFINITY));
    if (Number.isFinite(tall) && tall > 0) surface.style.maxHeight = `${tall}px`;
    sheet?.popover.reposition();
    surface.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "Backspace") return;
      event.preventDefault();
      showRoot(lastGroup);
    });
    focusRow(surface, (rows) => rows.find((row) => !row.hasAttribute("data-indietro") && row.getAttribute("aria-disabled") !== "true"));
  };

  const close = (): void => {
    if (closed) return;
    const open = sheet;
    sheet = null;
    closed = true;
    open?.close();
    opts.anchor.setAttribute("aria-expanded", "false");
    life.close();
    opts.onClose?.(false);
  };

  showRoot(-1);

  return {
    get closed() {
      return closed;
    },
    element: () => sheet?.element ?? null,
    openGroup,
    back: () => showRoot(lastGroup),
    close,
    onClosed: (teardown) => {
      if (closed) teardown();
      else life.add(teardown);
    },
  };
}
