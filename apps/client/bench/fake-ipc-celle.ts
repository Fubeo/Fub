// La cartella del banco che scrive le celle (`live=schede-vive`).
//
// Il finto di sotto (`src/host/fake.ts`) risponde a `applyGridBytes` con i
// commit registrati, in ordine, e riapre sempre la sessione della fixture: un
// valore scritto nella scheda di foglio della nota tornava al suo valore di
// prima appena la griglia si rileggeva (gesti-editor F-11, F-15). Qui ogni
// patch entra nel giornale della sessione (le voci di cella, versione 1), la
// sessione passa a una revisione nuova, e le finestre mostrano le celle del
// giornale sopra quelle del file. Salvare il giornale lo innesta nei byte,
// come l'host: la cartella riaperta senza giornale mostra i valori salvati.
//
// Non ricalcola: una formula scritta si mostra col suo testo, e le celle che
// la leggono restano com'erano. Un giornale di comandi (versione 2) non lo
// tocca: lo serve il finto di sotto, come prima.
import type { GridApplyRequest, GridBytesSession, GridBytesWindow, GridCommit } from "../src/host/contract";
import type { PluginError } from "../src/host/contract";
import type { Call } from "../src/host/fake";
import { gridJournalText, parseGridJournal, recordGridJournal, type GridJournal } from "../src/state/grid-journal";

type Cell = GridBytesWindow["cells"][number];
type WindowRequest = { revision: string; sheet: string; row_start: number; column_start: number };

/// Le porte del finto di sotto che la cartella usa.
export interface CellPorts {
  openGridBytes(surface: string, doc: string, journal: string, base: string): Promise<GridBytesSession>;
  gridBytesWindow(surface: string, instance: string, request: WindowRequest): Promise<GridBytesWindow>;
  applyGridBytes(surface: string, instance: string, request: GridApplyRequest): Promise<GridCommit>;
  closeGridBytes(surface: string, instance: string): Promise<void>;
}

interface Open {
  journal: GridJournal;
  text: string;
  revision: string;
}

const keyOf = (sheet: string, row: string, column: string) => `${sheet}\u0000${row}\u0000${column}`;
const byteLength = (text: string) => new TextEncoder().encode(text).length;
const NUMBER = /^-?\d+(?:\.\d+)?$/u;

/// La cella con l'input `input`, sopra quella del file o, se il file non ce
/// l'ha, nuova e senza stile.
function cellWith(key: Cell["key"], input: string, base: Cell | undefined): Cell {
  const value: Cell["value"] = input === "" ? { kind: "blank" }
    : NUMBER.test(input) ? { kind: "number", value: Number(input) }
    : { kind: "text", value: input };
  const start: Cell = base ?? {
    key, input: "", style: 0, value: { kind: "blank" }, display: "", lock: null, stale: false, conflict: false,
    data_bar: null, icon: null, comment: null, link: null,
  } as Cell;
  return { ...structuredClone(start), key: { ...key }, input, value, display: input };
}

export class CellWorkbook {
  /// Ciò che i byte sul disco hanno dentro oltre alla fixture: le celle che
  /// i salvataggi hanno innestato.
  readonly #disk = new Map<string, { sheet: string; row: string; column: string; after: string }>();
  readonly #open = new Map<string, Open>();
  #revisions = 0;

  constructor(readonly doc: string, readonly ports: CellPorts, readonly record: (call: Call) => void) {}

  async openGridBytes(surface: string, doc: string, journal: string, base: string): Promise<GridBytesSession> {
    const session = await this.ports.openGridBytes(surface, doc, journal, base);
    if (doc !== this.doc) return session;
    const parsed = parseGridJournal(journal);
    if (parsed.commands.length > 0) return session;
    const revision = this.#disk.size === 0 && parsed.entries.length === 0 ? session.revision : this.#nextRevision();
    this.#open.set(session.instance, { journal: parsed, text: journal, revision });
    return { ...session, revision };
  }

  async gridBytesWindow(surface: string, instance: string, request: WindowRequest): Promise<GridBytesWindow> {
    const window = await this.ports.gridBytesWindow(surface, instance, request);
    const open = this.#open.get(instance);
    if (!open) return window;
    const changed = new Map<string, { sheet: string; row: string; column: string; after: string }>(this.#disk);
    for (const entry of open.journal.entries) changed.set(keyOf(entry.sheet, entry.row, entry.column), entry);
    if (changed.size === 0) return window;
    const rows = new Set(window.rows.map((row) => row.id));
    const columns = new Set(window.columns.map((column) => column.id));
    const cells = new Map(window.cells.map((cell) => [keyOf(cell.key.sheet, cell.key.row, cell.key.column), cell] as const));
    for (const [key, entry] of changed) {
      if (entry.sheet !== window.sheet || !rows.has(entry.row) || !columns.has(entry.column)) continue;
      cells.set(key, cellWith({ sheet: entry.sheet, row: entry.row, column: entry.column }, entry.after, cells.get(key)));
    }
    return { ...window, cells: [...cells.values()] };
  }

  /// Ogni patch entra nel giornale; la risposta riscrive il giornale intero,
  /// come il provider.
  applyGridBytes(surface: string, instance: string, request: GridApplyRequest): Promise<GridCommit> {
    const open = this.#open.get(instance);
    if (!open) return this.ports.applyGridBytes(surface, instance, request);
    this.record({ gate: "applyGridBytes", args: [instance, structuredClone(request)] });
    if (request.revision !== open.revision) {
      return Promise.reject({ kind: "conflict", message: "host fake: la cartella è cambiata sotto" } satisfies PluginError);
    }
    let journal = open.journal;
    // Un `before` che la griglia non sa (`null`) vale come la cella vuota: il
    // finto non confronta i byte.
    for (const patch of request.patches) journal = recordGridJournal(journal, patch.cell, patch.before ?? "", patch.after);
    const before = open.text;
    const text = journal.entries.length === 0 ? "" : gridJournalText(journal);
    open.journal = journal;
    open.text = text;
    open.revision = this.#nextRevision();
    return Promise.resolve({
      revision: open.revision,
      edit: { from: 0, to: byteLength(before), deleted: before, inserted: text },
      invalidation: { kind: "cells", cells: request.patches.map((patch) => ({ ...patch.cell })) },
    });
  }

  closeGridBytes(surface: string, instance: string): Promise<void> {
    this.#open.delete(instance);
    return this.ports.closeGridBytes(surface, instance);
  }

  /// La shell ha salvato `source` sulla cartella: i byte hanno adesso le
  /// celle di quel giornale.
  saved(doc: string, source: string): void {
    if (doc !== this.doc || source === "") return;
    let journal: GridJournal;
    try { journal = parseGridJournal(source); } catch { return; }
    for (const entry of journal.entries) this.#disk.set(keyOf(entry.sheet, entry.row, entry.column), entry);
  }

  #nextRevision(): string {
    this.#revisions += 1;
    return `sha256:${this.#revisions.toString(16).padStart(64, "c")}`;
  }
}
