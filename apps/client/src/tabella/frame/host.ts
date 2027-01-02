// Ciò che la cornice della Tabella (`frame.ts`) chiede a chi ospita la
// tabella: soli tipi.

import type { TableAlign, TableCaps, TableClipboard, TableEdit, TableMenuEntry, TableSize } from "../adapter";
import type { TableTarget } from "../commands";
import type { TableFormat } from "../keys";

/// Ciò che la cornice chiede a chi ospita la tabella.
export interface TableFrameHost {
  size(): TableSize;
  caps(): TableCaps;
  /// Il testo di una cella, com'è scritto: quello che si modifica e si copia.
  cellText(row: number, column: number): string;
  /// Il testo di una cella per i conti, senza i segni del formato attorno
  /// («**20**» conta 20). Senza, vale `cellText`.
  countedText?(row: number, column: number): string;
  /// Mette in `into` la resa di una cella; senza, il testo nudo.
  renderCell?(row: number, column: number, into: HTMLElement): void;
  /// Monta ciò che la resa delle celle chiede; ridà lo smontaggio.
  hydrate?(container: HTMLElement): () => void;
  align?(column: number): TableAlign;
  readOnly(): boolean;
  /// Fa il cambio. `select` è dove sta la selezione dopo, anche se la
  /// tabella si ridisegna da capo. `false` se adesso non si può.
  apply(edit: TableEdit, select: TableTarget): boolean;
  /// Il testo della cella aperta mentre si scrive, come un cambio `set`:
  /// l'ospite lo porta nel suo documento a ogni battuta, senza chiudere la
  /// cella e senza toccare la selezione. Così ciò che si vede nella cella è
  /// già nel documento (bozza, salvataggio). Senza, la cella si scrive
  /// soltanto alla conferma.
  draft?(edit: TableEdit): boolean;
  undo(): void;
  redo(): void;
  /// Se il tasto chiede annulla o ripeti di ciò che si è scritto nel campo aperto, lo fa sulla sua pila e risponde `true`; senza, il tasto resta al browser.
  fieldHistory?(event: KeyboardEvent): boolean;
  /// Esce dalla tabella, prima o dopo; `block` (Esc) la lascia scelta come
  /// blocco dove l'ospite lo sa fare, altrimenti dopo.
  leave(where: "before" | "after" | "block"): void;
  /// Un clic con Ctrl su un link o un tag in una cella: `true` se l'ha seguito.
  activate?(event: MouseEvent): boolean;
  /// Un'enfasi sulle celle scelte; `false` se il formato non l'ha.
  format?(which: TableFormat): boolean;
  /// La stessa enfasi sul testo scelto nel campo della cella aperta.
  formatInput?(which: TableFormat, input: HTMLInputElement): void;
  /// Il menu col tasto destro, come dati: lo disegna l'ospite.
  openMenu(entries: readonly TableMenuEntry[], at: { readonly x: number; readonly y: number }): void;
  /// Le voci dell'ospite in fondo al menu (il link di una cella).
  extraMenu?(): readonly TableMenuEntry[];
  writeClipboard(data: TableClipboard): Promise<void>;
  /// Un avviso breve per chi scrive (un gesto che con più intervalli non si
  /// fa). Senza, il gesto rifiutato tace.
  notice?(text: string): void;
  /// La lingua della tabella (quella che la nota dichiara, per esempio), o
  /// `null`: la serie e la somma la usano dove due letture sono possibili
  /// («mar» martedì o marzo, «1.000» mille o uno). Senza, vale quella di Fub.
  language?(): string | null;
  focused?(): void;
  changed?(): void;
  /// `false` se la griglia non è una fermata del Tab: una tabella dentro un
  /// testo si raggiunge con le frecce, come il testo attorno, e il Tab
  /// dall'ultima cella che aggiunge una riga non trattiene chi scorre la
  /// pagina. Senza, la griglia è una fermata.
  readonly tabStop?: boolean;
}
