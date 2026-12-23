// Il motore della griglia: il salto che aspetta il motore (Ctrl+Fine,
// Ctrl+freccia oltre le celle lette), la formula confermata che si prova
// (`engine-formula.ts`), e ciò che si preme intanto. Metodi della classe
// `GridEngine`, montati sul suo prototipo da `engine.ts`
// (`editors/core/mix-methods.ts`).
//
// Un solo cancello (`_afterLeap`) e una sola coda (`_pump`): tasti, appunti e
// comandi dati mentre il motore non ha risposto si tengono in ordine e si
// rifanno uno alla volta, ciascuno quando la griglia è pronta (`_leapReady`).
// Il cancello resta chiuso finché la coda non è vuota: un gesto nuovo va in
// fondo. Ciò che la griglia fa da sé rifacendoli passa (`_inLeap`). Se niente
// aspetta il cancello è un confronto, e tutto resta sincrono.
//
// Un gesto che porta altrove (un clic, Trova, un'altra linguetta) annulla un
// salto, che portava altrove anche lui; una formula confermata invece è già
// scritta per chi l'ha scritta, e il gesto aspetta il suo turno (`_elsewhere`).

import { t } from "../../i18n/strings";
import { composingKey } from "../../kit/ime";
import { clipboardSupports, writeClipboardData, writeClipboardText } from "../../platform/clipboard";
import { wholeKey } from "../../tabella/keys";
import { GO_TO_COMMAND } from "./go-to";
import { landingOf, typingOpens, type EditingState } from "./engine-parts";
import { selectionTsv } from "./operation";
import { refusedText } from "./workbook";
import { namedKey, shortcutCommand, shortcutDialog } from "./shortcuts";
import type { GridEngine } from "./engine";

/// Ciò che si è premuto mentre il salto aspettava: `run` lo rifà, `drop` dice
/// a chi aspetta una risposta che non si farà. `ready`, se c'è, è ciò che il
/// gesto aspetta quando è il suo turno (gli appunti che si leggono).
export interface HeldGesture {
  readonly run: () => void;
  readonly drop?: () => void;
  /// Non è un gesto di chi scrive (il blocco di chi chiude): non fa sembrare
  /// nuovo ciò che si era già premuto (`writesMark`).
  readonly quiet?: boolean;
  ready?: Promise<unknown>;
  /// Vero per ciò che non scrive e non cambia il foglio (uno spostamento, Esc,
  /// un menu): se cade non c'è niente da rifare, e non si dice.
  readonly moves?: Moves;
  /// Il testo battuto o incollato: se cade, l'avviso lo riporta.
  readonly text?: string;
  /// Vero se il gesto nomina un posto del foglio che si vedeva (un clic).
  readonly placed?: boolean;
  /// La disposizione che si vedeva (`SheetLayout`), se è `placed`.
  seen?: string;
}

/// Se un gesto tenuto sposta soltanto; una funzione quando si sa solo dopo.
type Moves = boolean | (() => boolean);
const changes = ({ moves = false }: { readonly moves?: Moves }): boolean => !(typeof moves === "function" ? moves() : moves);

/// Gli appunti di un gesto tenuto: quelli dell'evento valgono solo dentro di
/// lui.
export interface ClipboardGesture {
  readonly clipboardData: Pick<DataTransfer, "getData" | "setData"> | null;
  preventDefault(): void;
}

/// Ciò che la griglia dice quando qualcosa di tenuto non è entrato.
export type LeapNotice = "grid.leap.lost" | "grid.leap.clipboard_late";

/// Una pressione del mouse o della penna tenuta con il suo ultimo movimento e
/// il suo rilascio: ciascuno, chiamato, è l'evento da rifare (`_pinned`).
export interface HeldPress {
  readonly pointer: number;
  readonly down: () => PointerEvent;
  move: (() => PointerEvent) | null;
  up: (() => PointerEvent) | null;
  /// Falso se il puntatore si è annullato invece di alzarsi.
  commit: boolean;
}

/// Un salto che aspetta il motore, o una formula confermata che si prova, e la
/// coda di ciò che si è premuto dopo.
export interface Leap {
  readonly next: HeldGesture[];
  /// Una formula confermata ha aspettato qui: ciò che porta altrove va in coda.
  formula: boolean;
  /// La formula si prova perché il fuoco l'ha lasciata, non per un tasto dato
  /// lì: se è rifiutata il fuoco resta dov'è andato (`_leaveLeap`).
  left: boolean;
  /// La cella che era già aperta, senza il fuoco, quando si è chiesto il
  /// salto: finito il salto resta com'è, e il fuoco dov'è.
  open: EditingState | null;
  /// La pressione che aspetta ancora i suoi movimenti.
  press: HeldPress | null;
  /// Qualcosa si è premuto: fino a `done` c'è del testo da aspettare.
  held: boolean;
  /// Vero mentre la griglia rifà un gesto o arriva: il cancello è aperto per
  /// lei, e i suoi spostamenti non annullano il salto.
  inside: boolean;
  /// Il salto che adesso aspetta il motore.
  jump: Promise<void> | null;
  /// Un comando di prima ha portato su un altro foglio: il salto non vale
  /// più, ciò che si è premuto dopo sì.
  lost: boolean;
  /// Cresce a ogni attesa finita della coda: chi salva distingue un foglio
  /// lento da uno che non risponde più (`_heldWritten`).
  steps: number;
  /// Perché ciò che si è premuto non è entrato tutto nel foglio, se la colpa
  /// non è di chi scrive: lo dice anche a chi salva.
  failed: Error | null;
  /// Ciò che una copia tenuta metterà negli appunti: un incolla premuto dopo
  /// prende questo, non gli appunti di prima.
  copied: ReadonlyMap<string, string> | null;
  /// Il campo che riceve una composizione (IME, tasti morti), e la promessa
  /// della sua fine.
  field: HTMLTextAreaElement | null;
  composing: Promise<void> | null;
  /// L'ultima scrittura data prima del salto (`_bytesTickets`).
  readonly tickets: number;
  /// Quando la coda è vuota, o lasciata, e ciò che ha scritto è applicato.
  readonly done: Promise<void>;
  readonly finish: () => void;
}

/// Oltre questi gesti tenuti gli altri si lasciano: un tasto rimasto premuto
/// mentre il motore non risponde non riempie la memoria.
const MAX_HELD = 1_000;

/// Quanto si aspettano, in ms, gli appunti quando è il loro turno nella coda, e
/// quanto chi salva o chiude aspetta un passo che non finisce. Dieci secondi:
/// bastano a rispondere al permesso degli appunti e a una cartella grande che
/// si ricalcola, e chi chiude non resta appeso.
export const HELD_WAIT = 10_000;

/// Aspetta `work` al più `HELD_WAIT`: vero se il tempo è finito prima.
async function overdue(work: Promise<unknown>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<true>((resolve) => { timer = setTimeout(() => resolve(true), HELD_WAIT); });
  try {
    return await Promise.race([work.then(() => false), late]);
  } finally {
    clearTimeout(timer);
  }
}

/// I comandi che portano altrove da sé, dati dalla casella del nome, da «Vai a»
/// e da un collegamento: annullano il salto invece di aspettarlo.
export const GOES_TO: ReadonlySet<string> = new Set([GO_TO_COMMAND, "selection.set"]);

/// I tasti che la griglia prende, con Ctrl o senza (`_keydown`).
const GRID_KEYS = new Set([
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab", "Enter", "F2", "F8", "Home", "End",
  "PageUp", "PageDown", "Delete", "Backspace",
]);

/// Gli appunti che un gesto tenuto riempie o legge, tipo per tipo.
const gestureOf = (board: Map<string, string>): ClipboardGesture => ({
  clipboardData: {
    getData: (type) => board.get(type) ?? "",
    setData: (type, value) => { board.set(type, value); },
  },
  preventDefault: () => {},
});

/// Scrive negli appunti di sistema la promessa di ciò che `board` terrà,
/// perché fuori dal gesto alcuni motori lo negano: `give(true)` quando c'è,
/// `give(false)` se la copia si è lasciata. `written` dice se gli appunti di
/// sistema l'hanno presa: falso per una copia lasciata, un errore se la
/// negano. Lasciata, dove gli appunti accettano una promessa la scrittura
/// rifiuta e quelli di prima restano; altrove non si è scritto niente.
function promiseCopy(board: ReadonlyMap<string, string>, kinds: readonly string[]): { give(taken: boolean): void; written: Promise<boolean> } {
  let give = (_taken: boolean): void => {};
  const taken = new Promise<boolean>((resolve) => { give = resolve; });
  const bytes = async (type: string): Promise<Blob> => {
    if (!await taken) throw new Error("copy dropped");
    return new Blob([board.get(type) ?? ""], { type });
  };
  const types = kinds.filter(clipboardSupports);
  const content = Object.fromEntries(types.map((type) => [type, bytes(type)]));
  for (const blob of Object.values(content)) blob.catch(() => {});
  const writing = types.length
    ? writeClipboardData(content)
    : taken.then((ok) => ok ? writeClipboardText(board.get("text/plain") ?? "") : undefined);
  const written = writing.then(() => taken, async (error: unknown) => {
    if (await taken) throw error;
    return false;
  });
  return { give: (ok) => give(ok), written };
}

export const leapMethods = {
  /// Chiede al motore dove porta un salto, e ci va con `land` (`null`: non lo
  /// dice). Da subito è uno spostamento della persona: la risposta di un
  /// comando dato prima non mette più la sua selezione. Uno spostamento
  /// venuto dopo lo annulla, con ciò che si è premuto dietro di lui. Un salto
  /// rifatto dalla coda è un passo della coda.
  _askLeap(this: GridEngine, id: string, params: string, land: (landing: ReturnType<typeof landingOf>) => void): void {
    const running = this._leaping;
    if (running?.inside) {
      this._moves += 1;
      running.jump = this._jumpTo(running, id, params, land);
      return;
    }
    this._dropLeap();
    this._leapNotice = null;
    this._leapText = null;
    this._moves += 1;
    const leap = this._openLeap();
    leap.open = this._editing;
    leap.jump = this._jumpTo(leap, id, params, land);
    void this._pump(leap);
  },

  /// Chiude il cancello; chi lo chiude avvia poi la coda (`_pump`).
  _openLeap(this: GridEngine): Leap {
    let finish = (): void => {};
    const done = new Promise<void>((resolve) => { finish = resolve; });
    const leap: Leap = {
      next: [], formula: false, left: false, open: null, press: null, held: false, inside: false, jump: null, lost: false, steps: 0, failed: null, copied: null,
      field: null, composing: null, tickets: this._bytesTickets, done, finish,
    };
    this._leaping = leap;
    return leap;
  },

  /// Una formula confermata si prova (`_checking`): ciò che si preme da adesso
  /// va in coda dietro di lei, e chi salva la aspetta. Il fuoco lascia il suo
  /// campo, così nessun tasto né gli appunti la toccano; se è rifiutata ci
  /// torna, salvo che se ne fosse già andato da sé (`_leaveLeap`).
  _awaitFormula(this: GridEngine): void {
    const running = this._leaping;
    if (running) {
      running.formula = true;
      running.held = true;
      return;
    }
    this._forgetLeapNotice();
    const leap = this._openLeap();
    leap.formula = true;
    leap.held = true;
    const focused = document.activeElement;
    if (this._cellEditorHost.contains(focused) || this._formulaHost.contains(focused)) this._viewport.focus({ preventScroll: true });
    leap.left = !this._viewport.contains(document.activeElement);
    this._pendingChanged();
    void this._pump(leap);
  },

  /// `work` può spostare le celle (una riga inserita, un ordinamento, un
  /// comando che non si conosce): finché non ha risposto e il foglio non si è
  /// riletto, ciò che si preme va in coda, e si rifà sul foglio nuovo.
  _holdMoves(this: GridEngine, work: Promise<unknown>): void {
    const moving: Promise<void> = Promise.all([this._moving, work.catch(() => {})]).then(() => {
      if (this._moving === moving) this._moving = null;
    });
    this._moving = moving;
    if (this._destroyed) return;
    const running = this._leaping;
    if (running) {
      running.formula = true;
      return;
    }
    const leap = this._openLeap();
    leap.formula = true;
    leap.open = this._editing;
    void this._pump(leap);
  },

  /// Vero se un gesto che porta altrove aspetta il suo turno: una formula si
  /// prova, o si rifà ciò che si è premuto dopo di lei. Non mentre un salto
  /// chiesto dopo aspetta: quello si annulla.
  _waitsFormula(this: GridEngine): boolean {
    const leap = this._leaping;
    return Boolean(leap?.formula && !leap.inside && (this._checking || !leap.jump));
  },

  /// Il cancello della sola formula, per ciò che porta altrove: vero se `run`
  /// si fa al suo turno. Un salto in attesa non lo ferma.
  _afterFormula(this: GridEngine, run: () => void, drop?: () => void, moves: Moves = true, placed = false): boolean {
    return this._waitsFormula() && this._afterLeap(run, { drop, moves, placed });
  },

  /// `run` dopo aver confermato la cella che la coda ha lasciato aperta. È per
  /// i gesti dati da fuori della cella (un menu, Trova, una linguetta): senza
  /// attesa il fuoco che la lascia l'ha già confermata (`_commitAfterBlur`),
  /// ma rifacendo la coda il fuoco non si muove.
  _closed(this: GridEngine, run: () => void): () => void {
    const closed = (): void => {
      if (this._triedFirst(closed, { moves: true })) return;
      this._finishEditing(true, "input", false);
      run();
    };
    return closed;
  },

  /// Il cancello di ciò che porta altrove: vero se `run` si fa al suo turno,
  /// dietro la formula; altrimenti annulla il salto, e chi chiama fa.
  _elsewhere(this: GridEngine, run: () => void, placed = false): boolean {
    if (this._afterFormula(this._closed(run), undefined, true, placed)) return true;
    this._dropLeap();
    return false;
  },

  async _jumpTo(this: GridEngine, leap: Leap, id: string, params: string, land: (landing: ReturnType<typeof landingOf>) => void): Promise<void> {
    leap.lost = false;
    let read: string | null = null;
    for (;;) {
      const epoch = this._bytesEpoch;
      const opening = this._bytesOpening;
      read = await this.query(id, params);
      // La cartella si riapriva (dopo un salvataggio): risponde quella nuova.
      if (read !== null || this._leaping !== leap || (!opening && epoch === this._bytesEpoch)) break;
      await this._providerCommitTail;
    }
    leap.jump = null;
    if (this._leaping !== leap || leap.lost) return;
    const from = this._selection;
    try {
      this._inLeap(() => land(landingOf(read)));
    } catch (error) {
      console.error(error);
      // Non è arrivato: ciò che si è premuto finirebbe nella cella di prima.
      if (this._selection === from) this._dropLeap();
    }
  },

  /// Rifà la coda, un gesto alla volta, e chiude il salto quando è vuota. Un
  /// gesto che si rompe non ferma gli altri.
  async _pump(this: GridEngine, leap: Leap): Promise<void> {
    try {
      for (;;) {
        await this._leapReady(leap);
        // Un clic dato sul foglio di prima può cadere su un'altra cella: ciò
        // che si è scritto dopo di lui non ci va.
        const { seen } = leap.next[0] ?? {};
        if (this._leaping === leap && seen !== undefined && seen !== this._layout.shown && leap.next.some(changes)) {
          this._loseLeap(leap);
          return;
        }
        const gesture = this._leaping === leap ? leap.next.shift() : undefined;
        if (!gesture) return;
        try {
          this._inLeap(gesture.run);
        } catch (error) {
          console.error(error);
          gesture.drop?.();
        }
      }
    } catch (error) {
      console.error(error);
    } finally {
      if (this._leaping === leap) this._closeLeap(leap);
    }
  },

  /// Aspetta che la griglia sia pronta per il gesto dopo: la parola composta
  /// finita, il salto arrivato, la formula provata, la cartella riaperta, la
  /// cella attiva letta. Torna anche quando il salto si è lasciato.
  async _leapReady(this: GridEngine, leap: Leap): Promise<void> {
    let reads = 0;
    while (this._leaping === leap) {
      const next = leap.next[0];
      leap.steps += 1;
      if (leap.composing) await leap.composing;
      else if (leap.jump) await leap.jump;
      else if (this._checking) {
        // Una formula rifiutata resta aperta: i tasti dopo non sono suoi. La
        // prova ha già il suo tempo massimo (`validateOnCommit`): dopo, la
        // formula si conferma.
        if (!await this._checking.done && this._leaping === leap) this._loseLeap(leap, true);
      } else if (this._moving) await this._moving;
      else if (!next) return;
      else if (this._bytesOpening) {
        await this._providerCommitTail;
        reads = 0;
      } else if (!this._bytes) {
        // La cartella non si è riaperta: non c'è dove scrivere.
        this._loseLeap(leap);
      } else if (next.ready) {
        const { ready } = next;
        const late = await overdue(ready.catch(() => {}));
        next.ready = undefined;
        // Questo passo si salta; ciò che viene dopo si fa.
        if (late && this._leaping === leap) {
          leap.next.shift()?.drop?.();
          this._sayLeap("grid.leap.clipboard_late");
        }
      } else if (reads < 3 && this._workbook && !this._windowAt(this._active())) {
        // Una lettura può essere partita prima dello spostamento; una che non
        // arriva la dice l'avviso della griglia, e il gesto si fa lo stesso.
        reads += 1;
        this._ensureVisible(this._active());
        await this._loadViewport();
      } else return;
    }
  },

  /// Esegue `run` come un passo della coda, se c'è: il cancello non lo ferma,
  /// e i suoi spostamenti non annullano il salto.
  _inLeap(this: GridEngine, run: () => void): void {
    const leap = this._leaping;
    if (!leap || leap.inside) {
      run();
      return;
    }
    leap.inside = true;
    try {
      run();
    } finally {
      leap.inside = false;
    }
  },

  /// Dà il fuoco a `target`, una cella aperta o il foglio. Mentre un salto
  /// aspetta il fuoco non entra nella cella che la coda apre: resta al foglio,
  /// così ogni tasto passa dal cancello, e chi scrive in un altro campo ci
  /// resta. La cella lo prende alla fine (`_leaveLeap`).
  _takeFocus(this: GridEngine, target: { focus(): void }): void {
    if (!this._leaping) target.focus();
    else if (!this._fieldElsewhere() && !this._viewport.contains(document.activeElement)) this._viewport.focus({ preventScroll: true });
  },

  /// Chi ha il fuoco fuori dalle celle e lo tiene, se c'è: un campo in cui si
  /// scrive, o qualunque cosa fuori dalla griglia (un menu, un altro riquadro).
  _fieldElsewhere(this: GridEngine): HTMLElement | null {
    const field = document.activeElement;
    if (!(field instanceof HTMLElement) || field === document.body || this._viewport.contains(field)) return null;
    return !this._root.contains(field) || field.matches("input, textarea, [contenteditable='true']") ? field : null;
  },

  /// La coda è vuota: il cancello si apre.
  _closeLeap(this: GridEngine, leap: Leap): void {
    this._leaping = null;
    for (const gesture of leap.next.splice(0)) gesture.drop?.();
    this._leaveLeap(leap);
    this._settleLeap(leap);
  },

  /// Finito il salto, la cella (o la barra) che la coda ha lasciato aperta
  /// prende il fuoco; se chi scrive è in un altro campo si conferma, come
  /// quando il fuoco se ne va. La barra della formula si prende da sé la
  /// bozza, e una formula che non è entrata resta aperta: se chi scriveva l'ha
  /// lasciata senza Invio il fuoco non si riprende, nemmeno da niente (`body`)
  /// o da un pulsante. Dalle celle sì: un tasto dato lì è della cella aperta.
  _leaveLeap(this: GridEngine, leap: Leap): void {
    this._closeHeldField(leap);
    if (this._destroyed || !this._editing || this._editing === leap.open) return;
    if (leap.failed) this._editing.kept = true;
    if (leap.failed && leap.left && !this._viewport.contains(document.activeElement)) return;
    const elsewhere = this._fieldElsewhere();
    if (!elsewhere) this.focus();
    else if (!leap.failed && !this._formulaHost.contains(elsewhere)) {
      const editing = this._editing;
      this._notGiven(() => this._confirmChecked(editing, () => this._finishEditing(true, "input", false)));
    }
  },

  /// Il salto non può andare avanti: ciò che si è premuto dopo si lascia, e
  /// lo si dice se c'è qualcosa da rifare. A chi salva si dice prima di tutto
  /// della formula rimasta aperta (`refused`): è lei che ferma il resto.
  _loseLeap(this: GridEngine, leap: Leap, refused = false): void {
    leap.failed = refused && this._editing ? new Error("grid.leap.formula") : new Error("grid.leap.lost");
    const lost = leap.next.some(changes);
    const texts: string[] = [];
    leap.next.forEach(({ text }, index) => {
      if (!text) return;
      // Le lettere di fila sono un testo solo.
      if (leap.next[index - 1]?.text) texts[texts.length - 1] += text;
      else texts.push(text);
    });
    const text = refusedText(texts.map((after) => ({ after })), this._decimal);
    this._dropLeap();
    if (text !== null) {
      // Resta detto quanto l'avviso della coda, non quanto quello del foglio.
      this._refusedWrite(t("grid.leap.lost"), text);
      this._refusedSaid = null;
      this._leapText = text;
    }
    if (lost) this._sayLeap("grid.leap.lost");
  },

  /// Un avviso su ciò che si era premuto, dietro quelli del foglio: ha un
  /// posto suo, perché una scrittura della coda non lo tolga, e se ne va
  /// quando si ricomincia a scrivere.
  _sayLeap(this: GridEngine, key: LeapNotice): void {
    if (this._destroyed) return;
    this._leapNotice = [...new Set([...this._leapNotice ?? [], key])];
    this._showNotice();
  },

  /// Annulla il salto che aspetta, con ciò che si è premuto dopo e non si è
  /// ancora rifatto: la persona è andata altrove. `closing`: non l'ha chiesto
  /// lei (il foglio si smonta, il documento è un altro), e chi salva sa che
  /// quel testo è rimasto fuori.
  _dropLeap(this: GridEngine, closing = false): void {
    const leap = this._leaping;
    if (!leap || (leap.inside && !this._destroyed)) return;
    if (closing && leap.held) leap.failed ??= leap.next.some(changes) ? new Error("grid.leap.lost") : new Error("grid.leap.dropped");
    this._leaping = null;
    for (const gesture of leap.next.splice(0)) gesture.drop?.();
    this._leaveLeap(leap);
    this._settleLeap(leap);
  },

  /// Il salto è finito quando ciò che ha scritto è applicato: chi aspettava la
  /// coda aspetta fino ad allora (`_heldWritten`). Per tutti gli altri il testo
  /// non è più tenuto: è nel giornale, o è una scrittura in viaggio.
  _settleLeap(this: GridEngine, leap: Leap): void {
    const end = (): void => {
      leap.finish();
    };
    if (leap.held) this._pendingChanged();
    if (this._destroyed || this._bytesTickets === leap.tickets) {
      end();
      return;
    }
    this._leapWrites += 1;
    void this._writesSettled().then(() => {
      this._leapWrites -= 1;
      end();
    });
  },

  /// Quando le scritture date finora sono applicate, anche quelle che una
  /// riapertura riporta sulla sessione nuova.
  async _writesSettled(this: GridEngine): Promise<void> {
    do await this._providerCommitTail; while (this._bytesOpening && !this._destroyed);
  },

  /// Vero se c'è qualcosa di premuto che aspetta un salto o una formula in
  /// prova. Ciò che ha già scritto non è più tenuto (`inFlight`).
  holding(this: GridEngine): boolean {
    const leap = this._leaping;
    return Boolean(leap && (leap.held || leap.composing));
  },

  /// Una battuta o un gesto nuovo di chi scrive (`writesMark`), non un passo
  /// della coda che rifà ciò che si era già premuto.
  _countGiven(this: GridEngine): void {
    if (!this._leaping?.inside) this._given += 1;
  },

  /// Esegue `run`, che scrive un testo già contato quando si è battuto.
  _notGiven(this: GridEngine, run: () => void): void {
    const given = this._given;
    try {
      run();
    } finally {
      this._given = given;
    }
  },

  /// Si ricomincia a scrivere: l'avviso di ciò che non era entrato se ne va.
  _forgetLeapNotice(this: GridEngine): void {
    if (this._leaping || !this._leapNotice) return;
    this._leapNotice = null;
    this._leapText = null;
    this._showNotice();
  },

  /// Quando ciò che si è premuto dopo il salto è scritto e applicato.
  /// Rifiuta se non lo sarà, o se la coda non fa un passo da `HELD_WAIT`:
  /// allora resta tenuto, e si scrive quando il foglio risponde.
  async _heldWritten(this: GridEngine, leap: Leap): Promise<void> {
    for (;;) {
      const { steps } = leap;
      if (!await overdue(leap.done)) break;
      if (leap.steps === steps) throw new Error("grid.leap.waiting");
    }
    if (leap.failed) throw leap.failed;
  },

  /// `work`, una scrittura data dalla coda o dietro di lei: rifiuta se non
  /// finisce in `HELD_WAIT`. Resta in coda, e finisce quando può.
  async _inTime(this: GridEngine, work: Promise<unknown>): Promise<void> {
    if (await overdue(work)) throw new Error("grid.leap.waiting");
  },

  /// Fa `run` dopo ciò che si è già premuto, con la cella aperta confermata, e
  /// prima di ciò che si preme da adesso; subito se nessun salto aspetta.
  /// Anche se il salto si annulla: così la Visualizzazione chiude il foglio
  /// fra i gesti di prima e quelli di dopo. Se invece una cella è rimasta
  /// aperta perché la sua formula è rifiutata, non si fa: `refused` lo dice.
  afterHeld(this: GridEngine, run: () => void, refused?: () => void): void {
    let leap = this._leaping;
    const held: Omit<HeldGesture, "run"> = {
      moves: true,
      quiet: true,
      drop: () => {
        if (leap?.failed && this._editing && !this._readOnly && !this._destroyed) refused?.();
        else step();
      },
    };
    const step = (): void => {
      if (this._destroyed) return;
      // Anche la cella aperta dietro il salto: la sua formula prima si prova.
      if (this._triedFirst(step, held)) {
        leap = this._leaping;
        return;
      }
      const editing = this._editing;
      if (editing && editing.draft !== editing.original) this._finishEditing(true, "input", false);
      this._finishObjectText(true);
      run();
    };
    if (!leap || leap.inside) step();
    else this._holdGesture(leap, { run: step, ...held });
  },

  /// Il cancello: vero se un salto aspetta ancora il motore, e allora `run`
  /// si fa al suo turno, da dove è arrivato.
  _afterLeap(this: GridEngine, run: () => void, rest: Omit<HeldGesture, "run"> = {}): boolean {
    const leap = this._leaping;
    if (!leap || leap.inside) return false;
    if (leap.next.length >= MAX_HELD) {
      rest.drop?.();
      if (changes(rest)) this._sayLeap("grid.leap.lost");
      return true;
    }
    this._holdGesture(leap, { run, ...rest });
    return true;
  },

  _holdGesture(this: GridEngine, leap: Leap, gesture: HeldGesture): void {
    if (gesture.placed) gesture.seen = this._layout.shown;
    leap.next.push(gesture);
    if (!gesture.quiet) this._countGiven();
    if (leap.held) return;
    leap.held = true;
    this._pendingChanged();
  },

  /// Un tasto premuto mentre il salto aspetta. Vero se la griglia lo ha
  /// preso; gli altri (Ctrl+S, Ctrl+C prima del suo evento, Maiusc da solo)
  /// vanno dove vanno sempre.
  _leapKey(this: GridEngine, event: KeyboardEvent): boolean {
    const leap = this._leaping;
    if (!leap || leap.inside) return false;
    if (composingKey(event) || event.key === "Process" || event.key === "Dead") {
      // Il testo lo scrive il browser: gli serve un campo, e la cella dove
      // andrà non si sa ancora.
      if (this._readOnly) this._noticeReadOnly();
      else this._openHeldField(leap);
      return true;
    }
    // Dietro una formula Esc è un tasto come gli altri: toglie ciò che si è
    // aperto dopo di lei, non lei.
    if (event.key === "Escape" && !this._waitsFormula()) {
      // Anche la cella che la coda ha già aperto si chiude, prima che la fine
      // del salto la confermi.
      if (this._editing?.owner === "cell") this._finishEditing(false, "input");
      this._dropLeap();
      event.preventDefault();
      return true;
    }
    if (typingOpens(event)) this._afterLeap(() => this._replayText(event.key), { text: event.key });
    else if (event.key === "Escape" || this._takesKey(event)) this._afterLeap(() => this._replayKey(event), { moves: !this._keyChanges(event) });
    else return false;
    event.preventDefault();
    return true;
  },

  /// Se la griglia prende questo tasto, quando nessun salto aspetta
  /// (`_keydown`).
  _takesKey(this: GridEngine, event: KeyboardEvent): boolean {
    const modifier = event.ctrlKey || event.metaKey;
    if (GRID_KEYS.has(namedKey(event)) || wholeKey(event)) return true;
    if (modifier && (["z", "y", "a"].includes(event.key.toLowerCase()) || (event.altKey && event.code === "Digit5"))) return true;
    const context = this._shortcutContext();
    const command = shortcutCommand(event, context);
    if (!command && !shortcutDialog(event, context)) return false;
    // In sola lettura l'accordo che la griglia non dà resta della shell.
    return !this._readOnly || Boolean(command && this._allowed(command.id)) || !this._options.shellOwns?.(event);
  },

  /// Se un tasto che la griglia prende cambia il foglio, invece di spostarsi,
  /// scegliere o aprire una finestra.
  _keyChanges(this: GridEngine, event: KeyboardEvent): boolean {
    const name = namedKey(event);
    if (name === "Delete" || name === "Backspace") return true;
    if ((event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase())) return true;
    const command = GRID_KEYS.has(name) ? null : shortcutCommand(event, this._shortcutContext());
    return command !== null && this._changes(command.id);
  },

  /// Rifà del testo tenuto, una lettera alla volta come battuta.
  _replayText(this: GridEngine, text: string): void {
    for (const key of text) this._replayKey(new KeyboardEvent("keydown", { key }));
  },

  /// Una composizione mentre il salto aspetta si scrive in un campo suo,
  /// fuori vista: spostarla dopo la romperebbe. Finita, il suo testo si tiene
  /// al suo posto fra gli altri tasti.
  _openHeldField(this: GridEngine, leap: Leap): void {
    if (leap.field) {
      leap.field.focus({ preventScroll: true });
      return;
    }
    const field = document.createElement("textarea");
    field.className = "sr-only";
    field.tabIndex = -1;
    field.spellcheck = false;
    field.setAttribute("aria-label", t("grid.surface"));
    const take = (): void => {
      const text = field.value;
      field.value = "";
      if (text && this._leaping === leap) this._afterLeap(() => this._replayText(text), { text });
    };
    let ended = (): void => {};
    const end = (): void => {
      take();
      leap.composing = null;
      ended();
    };
    field.addEventListener("compositionstart", () => {
      leap.composing = new Promise((resolve) => { ended = resolve; });
      this._countGiven();
      // Anche una parola ancora a metà è testo da aspettare.
      leap.held = true;
      this._pendingChanged();
    });
    field.addEventListener("compositionend", end);
    field.addEventListener("blur", end);
    field.addEventListener("input", () => { if (!leap.composing) take(); });
    leap.field = field;
    this._viewport.append(field);
    field.focus({ preventScroll: true });
  },

  _closeHeldField(this: GridEngine, leap: Leap): void {
    const field = leap.field;
    if (!field) return;
    leap.field = null;
    const focused = document.activeElement === field;
    if (focused && !this._destroyed) this.focus();
    field.remove();
  },

  /// Copia, Taglia e Incolla mentre il salto aspetta: vero se li ha presi. Con
  /// una cella aperta dalla coda valgono per il suo testo, come sempre.
  /// L'incolla porta i dati che c'erano al gesto.
  _leapClipboard(this: GridEngine, kind: "copy" | "cut" | "paste", event: ClipboardEvent): boolean {
    const leap = this._leaping;
    const data = event.clipboardData;
    if (!leap || leap.inside || !data) return false;
    if (event.target instanceof Element && event.target.closest(".grid-object-text-editor")) return false;
    event.preventDefault();
    if (kind === "paste") {
      const own = new Map(["text/plain", "text/html"].map((type) => [type, data.getData(type)]));
      const copied = leap.copied;
      return this._afterLeap(() => {
        const board = new Map(copied?.size ? copied : own);
        if (this._editing) this._typeText(board.get("text/plain") ?? "");
        else this._paste(gestureOf(board));
      }, { text: own.get("text/plain") });
    }
    const board = new Map<string, string>();
    leap.copied = board;
    const { give, written } = promiseCopy(board, ["text/plain", "text/html"]);
    written.catch(() => {
      if (!this._destroyed) this._refuse(t("clipboard.failed"));
    });
    return this._afterLeap(() => {
      if (this._editing) this._copyTyped(kind, board);
      else if (kind === "copy") this._copy(gestureOf(board));
      else this._cut(gestureOf(board));
      give(board.size > 0);
    }, { drop: () => give(false), moves: kind === "copy" });
  },

  /// Il testo scelto nella cella aperta, o la riga del cursore se non se n'è
  /// scelto, come fa il campo; Taglia lo toglie.
  _copyTyped(this: GridEngine, kind: "copy" | "cut", board: Map<string, string>): void {
    const editor = this._openEditor();
    if (!editor) return;
    let text = editor.selections().primary.text;
    if (text) {
      if (kind === "cut") editor.deleteSelection();
    } else {
      const { head, lineBefore } = editor.cursorContext();
      const from = head - lineBefore.length;
      text = editor.getDoc().replace(/\r\n?/gu, "\n").slice(from).split("\n", 1)[0] ?? "";
      if (text && kind === "cut") editor.applyUserEdit(from, from + text.length, "");
    }
    if (!text) return;
    const html = document.createElement("span");
    html.textContent = text;
    board.set("text/plain", text);
    board.set("text/html", html.outerHTML);
  },

  /// Scrive `text` nella cella aperta come battuta: al posto del testo
  /// scelto, col cursore dopo.
  _typeText(this: GridEngine, text: string): void {
    this._openEditor()?.typeText(text);
  },

  /// Copia o Taglia dal menu, come testo separato da tabulazioni. Taglia
  /// svuota ciò che ha copiato, quando gli appunti l'hanno preso, anche se
  /// intanto la selezione è altrove; su un altro foglio lo lascia. Rifiuta se
  /// gli appunti non lo prendono.
  copyCells(this: GridEngine, kind: "copy" | "cut"): Promise<void> {
    const board = new Map<string, string>();
    let clear = (): void => {};
    const take = (): boolean => {
      this._finishEditing(true, "input", false);
      // Come Ctrl+C e Ctrl+X: più intervalli non si copiano insieme, e Taglia
      // svuoterebbe anche quelli che non ha copiato.
      if (this._others.length) {
        this._refuse(t("grid.multi.refused"));
        return false;
      }
      board.set("text/plain", selectionTsv(this._selection, (position) => this._cellAt(position)));
      const sheet = this.activeSheetId();
      const selection = this._selection;
      const seen = this._layout.shown;
      if (kind === "cut") clear = () => {
        if (!this._destroyed && this.activeSheetId() === sheet && this._layout.shown === seen) this._clearSelection(selection, []);
      };
      return true;
    };
    const editing = this._editing;
    // Una formula aperta si prova: la copia aspetta dietro di lei.
    if (editing && !this._leaping && this._needsTrial(editing)) {
      this._confirmChecked(editing, () => this._finishEditing(true, "input", false));
    }
    const leap = this._leaping;
    if (!leap || leap.inside) {
      if (!take()) return Promise.resolve();
      return writeClipboardText(board.get("text/plain") ?? "").then(() => clear());
    }
    leap.copied = board;
    const { give, written } = promiseCopy(board, ["text/plain"]);
    let taken = false;
    const settled = written.then((ok) => { taken = ok; });
    this._afterLeap(() => {
      give(take());
    }, { drop: () => give(false), moves: true });
    // Nella coda, dopo gli appunti e prima di ciò che si preme dopo: una
    // cella riscritta intanto non si svuota.
    if (kind === "cut") this._afterLeap(() => { if (taken) clear(); }, { ready: settled });
    return settled;
  },

  /// Incolla dal menu il testo che gli appunti stanno leggendo (`null`: non
  /// ce n'è): dalla cella attiva, o nella cella aperta. Rifiuta se la lettura
  /// rifiuta.
  pasteCells(this: GridEngine, text: Promise<string | null>): Promise<void> {
    const leap = this._leaping;
    const copied = leap && !leap.inside ? leap.copied : null;
    let read: string | null = null;
    const reading = text.then((value) => { read = value; });
    const paste = (): void => {
      const value = copied?.get("text/plain") ?? read;
      if (value === null || this._readOnly || this._destroyed) return;
      if (this._editing) this._typeText(value);
      else this._pasteTsv(value);
    };
    if (this._afterLeap(paste, { ready: reading })) return reading;
    return reading.then(() => { if (!this._afterLeap(paste)) paste(); });
  },
};
export type LeapMethods = typeof leapMethods;
