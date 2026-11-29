// Più note scelte insieme nell'albero.
//
// Ctrl/Cmd-clic aggiunge o toglie una nota dalla scelta, Maiusc-clic sceglie
// tutte le note visibili fra l'ultima toccata e questa, Ctrl-Spazio fa come il
// Ctrl-clic da tastiera. Una barra sotto l'albero dice quante sono e offre i
// gesti che hanno senso su un gruppo — **sposta in…**, **in una cartella
// nuova** e **cestina** — più «deseleziona»; Esc la azzera. Un clic normale riprende a funzionare com'è:
// azzera la scelta e apre la nota. Un gesto della barra prende le note scelte
// quando parte, e la scelta resta vuota: le note spostate non restano scelte.
//
// # Solo ciò che si vede
//
// La scelta è sulle note che l'albero disegna adesso. Una cartella che si
// chiude, una rinomina, un vault che cambia: ciò che esce dal DOM esce dalla
// scelta (e una voce che il kernel dice sparita esce subito, con `forget`),
// perché un gesto distruttivo non deve mai toccare una nota che chi lo fa non
// sta guardando.
//
// # Chi fa che cosa
//
// Questo file possiede la scelta e la sua resa. I gesti sulla scelta (cestina,
// sposta) restano dell'esploratore, che li passa dentro: qui non si sa niente
// di sessioni, di cestino o di rinomina.
import { t } from "../i18n/strings";
import type { Lifetime } from "../ui/lifetime";
import type { MenuItem } from "../ui/menu";

export interface TreeSelectionHost {
  /// L'albero (`#file-list`).
  readonly list: HTMLElement;
  /// La nota aperta: la sua riga è già «selezionata» per un altro motivo.
  currentDoc(): string | null;
  /// I tre gesti che portano via le note scelte. Rispondono `false` quando non
  /// è successo niente (il dialogo annullato, la cartella che non nasce): la
  /// scelta allora torna com'era. Qualunque altra risposta vuol dire che il
  /// gesto è partito.
  trash(paths: string[]): Promise<boolean | void>;
  move(paths: string[]): Promise<boolean | void>;
  /// Una cartella nuova, con dentro le note scelte.
  group(paths: string[]): Promise<boolean | void>;
  /// Le note scelte negli appunti dell'albero, per incollarle altrove.
  copy(paths: string[]): void;
  /// I link alle note scelte negli appunti del sistema.
  copyLinks(paths: string[]): Promise<unknown>;
  /// Le note scelte in un PDF solo, nell'ordine della scelta (T78).
  exportPdf?(paths: string[]): Promise<unknown>;
  readonly lifetime: Lifetime;
}

export interface TreeSelection {
  /// Ridisegna lo stato dopo che l'albero è stato rifatto.
  repaint(): void;
  clear(): void;
  paths(): string[];
  /// Una voce che non c'è più (cestinata, rinominata, spostata, anche da
  /// fuori): esce dalla scelta subito, con ciò che le stava sotto, senza
  /// aspettare che l'albero si ridisegni.
  forget(path: string): void;
  /// Il menu del tasto destro su `path` quando è scelta insieme ad altre: i
  /// gesti del gruppo, che valgono per tutte, e quelli che si trovano
  /// scrivendo. `null` se `path` non è in una scelta di almeno due, e allora
  /// vale il menu della nota.
  menuFor(path: string): { readonly items: MenuItem[]; readonly searchable: MenuItem[] } | null;
}

export function mountTreeSelection(host: TreeSelectionHost): TreeSelection {
  const { list, lifetime } = host;
  const picked = new Set<string>();
  let anchor: string | null = null;

  const bar = document.createElement("div");
  bar.className = "tree-selection";
  bar.setAttribute("role", "toolbar");
  bar.hidden = true;
  const count = document.createElement("span");
  count.className = "tree-selection-count";
  count.setAttribute("aria-live", "polite");
  const button = (label: string, className: string, run: () => void): HTMLButtonElement => {
    const each = document.createElement("button");
    each.type = "button";
    each.className = `tree-selection-action ${className}`;
    each.textContent = label;
    lifetime.listen(each, "click", run);
    return each;
  };
  const move = button("", "tree-selection-move", () => void act(host.move));
  const group = button("", "tree-selection-group", () => void act(host.group));
  const trash = button("", "tree-selection-trash", () => void act(host.trash));
  const clearButton = button("", "tree-selection-clear", () => clear());
  bar.append(count, move, group, trash, clearButton);
  // **Sotto** l'albero, e ferma in fondo alla colonna mentre l'albero scorre.
  // Sopra spingeva giù tutte le righe al primo Ctrl-clic: la riga appena
  // scelta scappava da sotto il puntatore, e il Ctrl-clic dopo cadeva sulla
  // riga di prima e la toglieva (IMP-010). Sotto, nessuna riga si muove.
  list.after(bar);
  lifetime.add(() => bar.remove());
  list.setAttribute("aria-multiselectable", "true");
  lifetime.add(() => list.removeAttribute("aria-multiselectable"));

  /// Le note che l'albero mostra, in ordine di lettura. Cartelle e file che non
  /// sono note non si scelgono: i gesti della barra sono per le note.
  const notes = (): HTMLElement[] =>
    [...list.querySelectorAll<HTMLElement>('li[role="treeitem"]')].filter(
      (li) => li.dataset.path !== undefined && li.querySelector(":scope > .tree-row.note") !== null,
    );

  const label = (): void => {
    bar.setAttribute("aria-label", t("explorer.selection.label"));
    move.textContent = t("explorer.selection.move");
    group.textContent = t("explorer.selection.group");
    trash.textContent = t("explorer.selection.trash");
    clearButton.textContent = t("explorer.selection.clear");
    count.textContent = t("explorer.selection.count", { n: String(picked.size) });
  };

  const repaint = (): void => {
    const visible = notes();
    const here = new Set(visible.map((li) => li.dataset.path!));
    for (const path of [...picked]) if (!here.has(path)) picked.delete(path);
    if (anchor !== null && !here.has(anchor)) anchor = null;
    for (const li of visible) {
      const on = picked.has(li.dataset.path!);
      if (on) {
        li.dataset.picked = "true";
        li.setAttribute("aria-selected", "true");
      } else if (li.dataset.picked !== undefined) {
        delete li.dataset.picked;
        if (li.dataset.path !== host.currentDoc()) li.removeAttribute("aria-selected");
      }
    }
    bar.hidden = picked.size === 0;
    label();
  };

  function clear(): void {
    if (picked.size === 0) return;
    picked.clear();
    anchor = null;
    repaint();
  }

  /// La nota aperta, se l'albero la mostra come nota: la sua riga è già
  /// evidenziata, e chi la vede la conta fra le scelte.
  const shownCurrent = (): string | null => {
    const current = host.currentDoc();
    return current !== null && notes().some((li) => li.dataset.path === current) ? current : null;
  };

  const toggle = (li: HTMLElement): void => {
    const path = li.dataset.path!;
    // Il primo Ctrl-clic dopo un clic semplice tiene anche la nota aperta, come
    // in un gestore di file: la sua riga è evidenziata, e lasciarla fuori dava
    // «5 scelte» con sei righe accese (UX-416).
    if (picked.size === 0) {
      const current = shownCurrent();
      if (current !== null && current !== path) picked.add(current);
    }
    if (picked.has(path)) picked.delete(path);
    else picked.add(path);
    anchor = path;
    repaint();
  };

  const range = (li: HTMLElement): void => {
    const visible = notes();
    const to = visible.indexOf(li);
    // Senza un'ultima toccata, il Maiusc-clic parte dalla nota aperta.
    const start = anchor ?? (picked.size === 0 ? shownCurrent() : null);
    const from = start === null ? -1 : visible.findIndex((each) => each.dataset.path === start);
    if (from < 0) {
      toggle(li);
      return;
    }
    picked.clear();
    const [a, b] = from < to ? [from, to] : [to, from];
    for (const each of visible.slice(a, b + 1)) picked.add(each.dataset.path!);
    repaint();
  };

  /// Un gesto della barra o del menu del gruppo. **Prende** le note scelte nel
  /// momento in cui parte: la scelta si svuota subito, così mentre le note
  /// viaggiano (uno spostamento lungo, IMP-1803) la barra non le offre a un
  /// secondo gesto, e ciò che si sceglie intanto è una scelta nuova, che la
  /// fine di questo gesto non tocca. Se il gesto dice che non è successo
  /// niente e intanto non si è scelto altro, la scelta torna, senza le voci
  /// che nel frattempo sono sparite.
  async function act(run: (paths: string[]) => Promise<boolean | void>): Promise<void> {
    const paths = [...picked];
    if (paths.length === 0) return;
    const fromBar = bar.contains(document.activeElement);
    picked.clear();
    anchor = null;
    repaint();
    let outcome: boolean | void = undefined;
    try {
      outcome = await run(paths);
    } finally {
      if (!lifetime.closed) {
        if (outcome === false && picked.size === 0) {
          for (const path of paths) picked.add(path);
          repaint();
        }
        if (fromBar) backToList();
      }
    }
  }

  function forget(path: string): void {
    let gone = false;
    for (const each of [...picked]) {
      if (each === path || each.startsWith(`${path}/`)) {
        picked.delete(each);
        gone = true;
      }
    }
    if (anchor !== null && (anchor === path || anchor.startsWith(`${path}/`))) anchor = null;
    if (gone) repaint();
  }

  /// La barra si nasconde a scelta vuota: il pulsante premuto da tastiera
  /// perderebbe il fuoco, che cadrebbe su `body` (IMP-154). Torna all'albero,
  /// sulla voce che il tab vi troverebbe. Un fuoco già andato altrove (un
  /// dialogo, il selettore della cartella) non si tocca.
  function backToList(): void {
    const now = document.activeElement;
    if (now instanceof HTMLElement && now !== document.body && now.isConnected && !now.closest("[hidden]")) return;
    const item = list.querySelector<HTMLElement>('li[role="treeitem"][tabindex="0"]')
      ?? list.querySelector<HTMLElement>('li[role="treeitem"]');
    item?.focus({ preventScroll: true });
  }

  const rowOf = (target: EventTarget | null): HTMLElement | null => {
    if (!(target instanceof Element)) return null;
    const li = target.closest<HTMLElement>('li[role="treeitem"]');
    // La riga della nota, non quella di una nota annidata sotto una cartella.
    return li && notes().includes(li) ? li : null;
  };

  lifetime.listen(
    list,
    "click",
    (event) => {
      const li = rowOf(event.target);
      const modified = event.ctrlKey || event.metaKey || event.shiftKey;
      if (li && modified) {
        event.preventDefault();
        event.stopPropagation();
        if (event.shiftKey) range(li);
        else toggle(li);
        return;
      }
      // Un clic normale apre la nota e lascia la scelta: la scelta era di prima.
      if (picked.size > 0) clear();
    },
    { capture: true },
  );
  lifetime.listen(
    list,
    "keydown",
    (event) => {
      if (event.key === " " && event.ctrlKey) {
        const li = rowOf(event.target);
        if (!li) return;
        event.preventDefault();
        event.stopPropagation();
        toggle(li);
      }
    },
    { capture: true },
  );
  lifetime.listen(
    bar.parentElement ?? list,
    "keydown",
    (event) => {
      if (event.key !== "Escape" || picked.size === 0) return;
      const target = event.target;
      if (!(target instanceof Node) || !(list.contains(target) || bar.contains(target))) return;
      event.preventDefault();
      clear();
    },
  );
  lifetime.add(() => picked.clear());
  repaint();

  const menuFor = (path: string): { items: MenuItem[]; searchable: MenuItem[] } | null => {
    if (!picked.has(path) || picked.size < 2) return null;
    return {
      items: [
        { label: t("explorer.selection.move"), run: () => void act(host.move) },
        { label: t("explorer.selection.group_menu"), run: () => void act(host.group) },
        { separator: true, label: t("explorer.selection.copy_links"), run: () => void host.copyLinks([...picked]) },
        ...(host.exportPdf ? [{ label: t("pane.export_pdf"), run: () => void host.exportPdf?.([...picked]) }] : []),
        { separator: true, label: t("explorer.selection.trash"), danger: true, run: () => void act(host.trash) },
      ],
      searchable: [
        { label: t("explorer.selection.copy_files"), run: () => host.copy([...picked]) },
        { label: t("explorer.selection.clear"), run: () => clear() },
      ],
    };
  };

  return { repaint, clear, paths: () => [...picked], forget, menuFor };
}
