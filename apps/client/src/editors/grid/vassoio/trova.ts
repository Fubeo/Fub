// La riga Trova e sostituisci del foglio, sotto la barra della formula: quella
// comune della cornice (`kit/office-bar/find-row.ts`) con le celle del foglio.
//
// Porting di `xlFindOpen` e seguenti (`PLAN-ui/src/xlsx-ops.js` 371-414). Le
// celle le trova il motore (`edit.find` con `all`), una volta ogni parola e
// non a ogni tasto; andare avanti e indietro sposta solo la selezione, perché
// le celle sono già qui. La finestra di prima resta per chi la chiede dalla
// tavolozza: ha più scelte (maiuscole, cella intera, tutta la cartella).
import { composingKey } from "../../../kit/ime";
import { createOfficeFindRow, type OfficeFindRowHandle, type OfficeFindStatus } from "../../../kit/office-bar";
import { springValue } from "../../../moto";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { notify } from "../../../ui/notify";
import type { GridRun } from "../engine-host";
import { parseCellA1 } from "../merges";
import { t } from "./strings";

/// Quanto la tastiera deve stare ferma prima di cercare.
export const FIND_QUIET_MS = 120;

/// Ciò che la riga chiede al motore della griglia.
export interface FindEngine {
  trayHost(): HTMLElement;
  run(id: string, params: string): Promise<GridRun>;
  selectionRefs(): { readonly active: string };
  selectCell(reference: string): void;
  activeSheetId(): string | null;
  /// Il testo del documento: se è un altro, le celle trovate sono vecchie.
  getDoc(): string;
  writable(): boolean;
  command(id: string): boolean;
  focus(): void;
}

export interface GridFind {
  /// Apre la riga, o la riprende se è già aperta; con `replace` anche la
  /// seconda riga.
  open(replace: boolean): void;
  close(): void;
  /// Il foglio può essere cambiato: se lo è, si ricerca la stessa parola.
  refresh(): void;
}

function foundCells(result: string | null): string[] {
  const list = (JSON.parse(result ?? "null") as { results?: unknown } | null)?.results;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item) => {
    const cell = (item as { cell?: unknown } | null)?.cell;
    return typeof cell === "string" ? [cell] : [];
  });
}

/// La prima cella trovata da `active` in poi, riga per riga; la prima di tutte
/// se dopo non ce n'è.
function firstFrom(cells: readonly string[], active: string): number {
  const here = parseCellA1(active);
  if (!here) return 0;
  return Math.max(0, cells.findIndex((cell) => {
    const at = parseCellA1(cell);
    return at !== null && (at.row > here.row || (at.row === here.row && at.column >= here.column));
  }));
}

export function createGridFind(engine: FindEngine, life: Lifetime): GridFind {
  let row: OfficeFindRowHandle | null = null;
  let rowLife: Lifetime | null = null;
  let canReplace = false;
  let hits: readonly string[] = [];
  /// La parola, il foglio e il testo del documento di cui `hits` sono le celle.
  let found: { readonly what: string; readonly sheet: string | null; readonly doc: string } | null = null;
  let index = -1;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /// Cambia a ogni ricerca: una risposta di una ricerca vecchia si scarta.
  let turn = 0;
  let replacing = false;
  /// Il foglio e il testo dell'ultima ricerca partita.
  let sheet: string | null = null;
  let doc = "";

  const status = (): OfficeFindStatus => ({ current: index + 1, total: hits.length });
  const paint = (): void => {
    row?.setStatus(status());
  };
  const reveal = (): void => {
    const cell = hits[index];
    if (cell !== undefined) engine.selectCell(cell);
  };
  /// Le celle trovate sono della parola scritta adesso, sul foglio di adesso.
  const fresh = (): boolean =>
    found !== null && found.what === row?.input.value && found.sheet === engine.activeSheetId() && found.doc === engine.getDoc();
  const hush = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  /// Cerca la parola scritta. Con `keep` resta dove si era, senza spostare
  /// la selezione: il foglio è cambiato sotto, la persona non ha chiesto
  /// niente.
  const search = async (keep: boolean): Promise<void> => {
    hush();
    const mine = ++turn;
    if (!row) return;
    const what = row.input.value;
    sheet = engine.activeSheetId();
    doc = engine.getDoc();
    const asked = { what, sheet, doc };
    if (what.trim() === "") {
      hits = [];
      found = asked;
      index = -1;
      paint();
      return;
    }
    const answer = await engine.run("edit.find", JSON.stringify({ what, all: true }));
    if (mine !== turn || !row) return;
    if (!answer.ok && answer.refusal !== "grid.find.nothing_found") {
      // Senza ragione il comando non è arrivato: la cartella stava cambiando,
      // e al prossimo aggiornamento si ricerca.
      if (answer.error === null) sheet = null;
      else notify(t("find.failed", { error: answer.error }), "guasto", undefined, { slot: "grid-find" });
      return;
    }
    hits = answer.ok ? foundCells(answer.result) : [];
    found = asked;
    if (hits.length === 0) index = -1;
    else index = keep ? Math.min(Math.max(index, 0), hits.length - 1) : firstFrom(hits, engine.selectionRefs().active);
    paint();
    if (!keep) reveal();
  };

  const step = (by: number): OfficeFindStatus => {
    // Invio prima che la ricerca sia partita: si cerca subito.
    if (timer !== null) {
      void search(false);
    } else if (hits.length > 0) {
      index = (index + by + hits.length) % hits.length;
      reveal();
    }
    return status();
  };

  const replace = async (to: string, all: boolean): Promise<void> => {
    if (!row || replacing) return;
    replacing = true;
    try {
      // La parola, il foglio o il suo contenuto sono cambiati e le celle nuove
      // non sono ancora arrivate: quelle di prima non sono da sostituire.
      const what = row.input.value;
      if (!fresh()) await search(false);
      const cell = hits[index];
      if (!row || row.input.value !== what || !fresh() || cell === undefined) return;
      // Si sostituisce la cella che il conto indica, anche se intanto la
      // selezione è andata altrove.
      if (!all) engine.selectCell(cell);
      const answer = await engine.run("edit.replace", JSON.stringify({ what, with: to, all }));
      if (!answer.ok) {
        if (answer.error !== null) notify(t("find.replace_failed", { error: answer.error }), "guasto");
        return;
      }
      const replaced = (JSON.parse(answer.result ?? "null") as { replaced?: unknown } | null)?.replaced;
      const count = typeof replaced === "number" ? replaced : 0;
      if (all || count === 0) {
        const after = engine.getDoc();
        notify(
          count === 1 ? t("find.replaced.one") : t("find.replaced", { n: String(count) }),
          "info",
          count === 0 ? undefined : {
            label: t("undo"),
            // Solo finché è l'ultima modifica: dopo annullerebbe un'altra.
            run: () => { if (engine.getDoc() === after) engine.command("edit.undo"); },
          },
        );
      }
      await search(true);
      if (all || !row || hits.length === 0) return;
      // La parola c'è ancora nella cella appena cambiata: si va avanti.
      if (hits[index] === cell) index = (index + 1) % hits.length;
      paint();
      reveal();
    } finally {
      replacing = false;
      // Ciò che è cambiato intanto non l'ha ancora ricercato nessuno.
      find.refresh();
    }
  };

  const drop = (): void => {
    hush();
    turn += 1;
    hits = [];
    found = null;
    index = -1;
    row = null;
    rowLife?.close();
    rowLife = null;
  };
  life.add(drop);

  const mount = (): OfficeFindRowHandle => {
    const own = openLifetime();
    canReplace = engine.writable();
    const made = createOfficeFindRow({
      placeholder: () => t("find.row"),
      canReplace,
      onSearch: status,
      onNext: () => step(1),
      onPrev: () => step(-1),
      onReplaceOne: (to) => {
        void replace(to, false);
        return status();
      },
      onReplaceAll: (to) => {
        void replace(to, true);
        return status();
      },
      onClose: () => {
        drop();
        engine.focus();
      },
      lifetime: own,
    });
    // La riga del kit cerca a ogni tasto e direbbe «Nessun risultato» prima
    // della risposta: qui si aspetta la quiete, e il conto cambia con lei.
    own.listen(made.element, "input", (event) => {
      if (event.target !== made.input) return;
      event.stopPropagation();
      hush();
      if (made.input.value.trim() === "") void search(false);
      else timer = setTimeout(() => void search(false), FIND_QUIET_MS);
    }, { capture: true });
    own.listen(made.element, "keydown", (event) => {
      if (composingKey(event)) return;
      const key = event.key.toLowerCase();
      if (key === "escape") {
        event.preventDefault();
        event.stopPropagation();
        made.close();
      } else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && (key === "f" || key === "h")) {
        event.preventDefault();
        event.stopPropagation();
        find.open(key === "h");
      }
      // In cattura: il campo del kit con Esc chiude la riga da sé, e il tasto
      // andrebbe avanti fino alla shell.
    }, { capture: true });
    // Uno scaffale alto zero appena sopra la griglia: la riga ci sta sospesa
    // sopra le celle e non scorre con loro.
    const shelf = document.createElement("div");
    shelf.className = "grid-find-shelf";
    shelf.append(made.element);
    const surface = engine.trayHost().parentElement;
    const viewport = surface?.querySelector(":scope > .grid-viewport");
    if (viewport) viewport.before(shelf);
    else engine.trayHost().after(shelf);
    own.add(() => shelf.remove());
    const { style } = made.element;
    springValue({
      spring: "snap",
      initial: 0,
      onUpdate: (value) => {
        style.opacity = value === 1 ? "" : String(Math.min(1, Math.max(0, value * 1.5)));
        style.transform = value === 1 ? "" : `translateY(${-8 * (1 - value)}px)`;
      },
      lifetime: own,
    }).set(1);
    rowLife = own;
    return made;
  };

  const find: GridFind = {
    open(replaceToo) {
      if (life.closed) return;
      const word = row?.input.value ?? "";
      row ??= mount();
      const second = row.element.querySelector<HTMLElement>(".of-fr2");
      row.open(undefined, replaceToo || second?.hidden === false);
      paint();
      // Ctrl H con la parola già scritta porta a ciò che la sostituisce.
      if (replaceToo && canReplace && word.trim() !== "") {
        row.replaceInput.focus();
        row.replaceInput.select();
      }
    },
    close() {
      row?.close();
    },
    refresh() {
      if (!row || replacing) return;
      if (engine.writable() !== canReplace) {
        // Si è passati in Visualizzazione, o se ne è usciti: la riga si
        // rifà con o senza la sostituzione, e tiene la parola.
        const word = row.input.value;
        const focused = row.element.contains(document.activeElement);
        const before = document.activeElement;
        const shown = { hits, found, index };
        drop();
        // Il conto di prima resta finché la ricerca nuova non risponde.
        ({ hits, found, index } = shown);
        row = mount();
        row.open(word);
        if (!focused && before instanceof HTMLElement) before.focus({ preventScroll: true });
        void search(true);
        return;
      }
      if (timer !== null || row.input.value.trim() === "") return;
      if (engine.activeSheetId() !== sheet || engine.getDoc() !== doc) void search(true);
    },
  };
  return find;
}
