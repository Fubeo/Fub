// Che cosa può spostare le celle di un foglio. Gli id di righe e colonne di
// una cartella sono la loro posizione (`r3`, `c1`): dopo un inserimento
// nominano la cella accanto, e un testo scritto guardando il foglio di prima
// finirebbe lì. Dove va ogni cella lo sa soltanto il motore: qui non lo si
// ricalcola. Si dice se le celle possono essersi spostate, e nel dubbio sì.
import type { GridCommand } from "../../host/contract";
import { parseGridJournal } from "../../state/grid-journal";
import { changedElsewhere, type ShownWindow } from "./engine-parts";
import type { GridCoordinate } from "./model";

/// I comandi che di sicuro lasciano ogni cella al suo posto: valori e formato.
/// Uno che non è qui può spostare, anche se non si conosce. L'elenco lo prova
/// il motore vero (`celle_ferme.rs`), che lo legge da questo file.
export const STILL_COMMANDS: ReadonlySet<string> = new Set([
  // <fermi>
  "range.setValues", "cell.set", "range.fill",
  "edit.clearAll", "edit.clearFormats", "edit.clearContents", "edit.clearComments", "edit.clearHyperlinks",
  "edit.fillDown", "edit.fillRight", "edit.fillUp", "edit.fillLeft", "edit.autoFill", "edit.fillSeries",
  "home.bold", "home.italic", "home.underline", "home.doubleUnderline", "home.strikethrough",
  "home.superscript", "home.subscript", "home.fontName", "home.fontSize", "home.increaseFontSize",
  "home.decreaseFontSize", "home.fontColor", "home.fillColor", "home.borders", "home.formatCells",
  "home.alignLeft", "home.alignCenter", "home.alignRight", "home.justify", "home.alignTop",
  "home.alignMiddle", "home.alignBottom", "home.wrapText", "home.shrinkToFit", "home.increaseIndent",
  "home.decreaseIndent", "home.orientation", "home.numberFormat", "home.accounting", "home.percent",
  "home.comma", "home.increaseDecimal", "home.decreaseDecimal", "home.cellStyle", "home.rowHeight",
  "home.columnWidth", "home.autofitRowHeight", "home.autofitColumnWidth", "home.defaultWidth",
  "formulas.autoSum", "review.newNote", "review.newComment", "view.zoom", "view.zoom100",
  "view.gridlines", "view.headings", "shape.setText", "fub.pasteFrom",
  // </fermi>
]);

/// Se il comando può spostare delle celle: anche Annulla e Ripeti, che ne
/// tolgono o ne riportano uno qualunque.
export const moves = ({ id }: Pick<GridCommand, "id">): boolean => !STILL_COMMANDS.has(id);

const textOf = ({ id, params, sheet, selection, active }: GridCommand): string => JSON.stringify([id, params, sheet, selection, active]);

/// I comandi di un giornale fino all'ultimo che può spostare: rifatti sugli
/// stessi byte lasciano ogni cella nello stesso posto.
const upToLastMove = (commands: readonly string[], moving: readonly boolean[]): readonly string[] =>
  commands.slice(0, moving.lastIndexOf(true) + 1);

function commandsOf(journal: string): readonly GridCommand[] {
  try {
    return parseGridJournal(journal).commands;
  } catch {
    return [];
  }
}

/// Il comando in testa al giornale che rimette una cartella tenuta in memoria
/// (`cronologia.rs`): coi numeri che gli oggetti avevano allora.
const RESTORE = "fub.restore";

/// La cartella da cui viene il numero di un oggetto.
export interface ObjectFile {
  /// Quante volte il file è cambiato da fuori.
  readonly files: number;
  /// Lo stato rimesso da Annulla oltre un salvataggio, o vuoto.
  readonly numbers: string;
}

/// Dove stanno le celle: `now` nella cartella del provider, `shown` sullo
/// schermo, `coming` nella cartella che si sta aprendo (`null`: non si sa). Due
/// disposizioni uguali sono la stessa: gli stessi byte e gli stessi comandi, e
/// un Annulla riporta quella di prima. Ciò che si scrive porta quella che chi
/// scrive vedeva (`stamp`): se la cartella ne ha un'altra, non entra (`stale`).
export class SheetLayout {
  now = "";
  shown = "";
  /// Che cosa vale per i numeri degli oggetti, adesso e sullo schermo.
  private file: ObjectFile = { files: 0, numbers: "" };
  private shownFile: ObjectFile = this.file;
  coming: string | null = "";
  private readonly stamps = new WeakMap<object, string>();
  /// I byte, con un numero che cambia quando non si sa più che cosa
  /// contengono, e i comandi che un salvataggio ci ha messo.
  private bytes = 0;
  private saved: readonly GridCommand[] = [];
  private base: string | null = null;
  /// Il file è cambiato da fuori: com'era lo schermo, e il giornale.
  private doubt: { readonly shown: readonly ShownWindow[]; readonly journal: string } | null = null;

  private keyOf(journal: readonly GridCommand[]): string {
    const all = [...this.saved, ...journal];
    return JSON.stringify([this.bytes, ...upToLastMove(all.map(textOf), all.map(moves))]);
  }

  /// Un documento nuovo.
  reset(base: string | null, journal: string): void {
    this.bytes += 1;
    this.saved = [];
    this.base = base;
    this.doubt = null;
    this.coming = this.keyOf(commandsOf(journal));
  }

  /// La cartella si riapre da `before` ad `after`. `saving`: i byte nuovi li
  /// scrive un salvataggio di Fub, e ciò che manca ad `after` è dentro di loro.
  /// Byte nuovi per un'altra ragione sono un file cambiato da fuori.
  reopen(base: string | null, before: string, after: string, saving: boolean, shown: () => readonly ShownWindow[]): void {
    if (base !== this.base) {
      this.base = base;
      const old = commandsOf(before);
      const left = commandsOf(after);
      const gone = old.length - left.length;
      if (saving && gone >= 0 && left.every((command, index) => textOf(command) === textOf(old[gone + index]!))) {
        this.saved = [...this.saved, ...old.slice(0, gone)];
      } else this.outside(shown(), before);
    }
    this.coming = this.doubt ? null : this.keyOf(commandsOf(after));
  }

  /// I byte non sono quelli che si aspettavano.
  outside(shown: readonly ShownWindow[], journal: string): void {
    this.doubt ??= { shown, journal };
    this.coming = null;
  }

  /// La cartella è aperta su `journal`, e si sono lette `windows`: un file
  /// cambiato da fuori ha le celle dov'erano soltanto se non si vede niente di
  /// diverso, a parte la cella `open` che si scrive.
  opened(journal: string, windows: readonly ShownWindow[], open: GridCoordinate | undefined): void {
    const { doubt } = this;
    this.doubt = null;
    if (!doubt) return;
    this.file = { ...this.file, files: this.file.files + 1 };
    const given = (text: string): string => commandsOf(text).map(textOf).join();
    const known = given(doubt.journal) === given(journal) && doubt.shown.length > 0 && !changedElsewhere(doubt.shown, windows, open);
    if (known) return;
    this.bytes += 1;
    this.saved = [];
  }

  /// Il giornale confermato ha i comandi `journal`.
  confirm(journal: readonly GridCommand[]): void {
    this.now = this.keyOf(journal);
    this.coming = this.now;
    const numbers = journal[0]?.id === RESTORE ? textOf(journal[0]) : "";
    if (numbers !== this.file.numbers) this.file = { ...this.file, numbers };
  }

  /// Un Annulla o un Ripeti ha rimesso una cartella con altri numeri, e lo
  /// schermo mostra ancora quelli di prima.
  renumbered(): boolean {
    return this.file.numbers !== this.shownFile.numbers;
  }

  /// Dove si è visto un oggetto: sullo schermo, o con `now` nella cartella di
  /// adesso, che si sta per mostrare.
  sight(now = false): ObjectFile {
    const seen = { ...(now ? this.file : this.shownFile) };
    this.stamps.set(seen, now ? this.now : this.shown);
    return seen;
  }

  /// Vero se i numeri letti in `seen` nominano ancora gli stessi oggetti,
  /// nella stessa sessione: adesso, o con `shown` sullo schermo.
  sameNumbers(seen: ObjectFile, shown = false): boolean {
    return seen.numbers === (shown ? this.shownFile : this.file).numbers;
  }

  /// Vero se da `seen` il file è cambiato da fuori: le celle possono essere al
  /// loro posto, gli oggetti no.
  otherFile(seen: ObjectFile): boolean {
    return seen.files !== this.file.files;
  }

  /// Lo schermo mostra la cartella di adesso: vero se le celle possono essersi
  /// spostate.
  see(): boolean {
    this.shownFile = this.file;
    if (this.shown === this.now) return false;
    this.shown = this.now;
    return true;
  }

  /// Vero se ciò che si vede è già di una disposizione passata.
  behind(): boolean {
    return this.shown !== this.now || this.coming !== this.now;
  }

  stamp(...items: readonly object[]): void {
    for (const item of items) this.stamps.set(item, this.shown);
  }

  /// `item` non nomina celle: vale ovunque siano.
  settle(item: object): void {
    this.stamps.set(item, this.now);
  }

  stale(item: object): boolean {
    return this.stamps.get(item) !== this.now;
  }
}
