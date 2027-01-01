// La scrittura dentro una scheda, una volta sola per la nota e i documenti
// (`note.ts`), i disegni (`drawing.ts`) e le lavagne (`canvas.ts`): l'editor
// si apre nascosto, prende il posto di ciò che la scheda mostra a riposo
// appena è pronto, e se ne va per tre strade.
//
// - **Uscendo** (`leave`): ciò che l'editor tiene va alla sessione e si
//   salva; fino ad allora l'editor resta lì, fermo.
// - **Subito** (`stop`, `destroy`): l'editor si smonta, e la porta porta alla
//   sessione ciò che teneva.
// - **Da sé**: l'editor non arriva, non scrive, o il file se ne va mentre ci
//   si scrive (ciò che c'era è nella bozza della sessione).
//
// Ogni scrittura ha la sua `Lifetime`: un editor, uno stato o un errore che
// arriva quando non è più la sua non tocca la scheda. Ciò che cambia fra le
// specie sta in `WritingSlotKind`.

import { t } from "../../../../i18n/strings";
import { openLifetime, type Lifetime } from "../../../../ui/lifetime";
import { notify } from "../../../../ui/notify";
import type { CardContext, CardEditor, CardEditorPort, CardEditorState } from "../contract";

/// Ciò che una specie di scheda decide della sua scrittura.
export interface WritingSlotKind {
  /// Di chi si parla nella console: «note: il disegno».
  readonly what: string;
  /// Se l'editor arrivato è quello della specie; senza, va bene ogni editor.
  accepts?(editor: CardEditor): boolean;
  /// L'editor c'è e si vede: la scheda nasconde ciò che mostrava a riposo.
  shown(): void;
  /// La scheda torna a ciò che mostra a riposo. `wrote` è falso quando la
  /// scrittura non è mai cominciata o si è fermata di colpo. Non arriva dopo
  /// `destroy` quando un'uscita finisce di salvare.
  back(wrote: boolean): void;
  /// La barra dell'editor per la riga delle opzioni della scheda; senza, gli
  /// strumenti sono dell'editor e la riga resta vuota.
  toolbar?(editor: CardEditor): HTMLElement | null;
}

/// Come si apre una scrittura.
export interface WritingSlotStart {
  /// Il contenitore dell'editor, della specie, e dove va.
  readonly writer: HTMLElement;
  readonly into: HTMLElement;
  readonly compact: boolean;
  /// Dove mettere il cursore; senza, o fuori dal testo, il fuoco e basta.
  readonly point?: { readonly x: number; readonly y: number } | undefined;
  /// Da aspettare prima di chiedere l'editor; `false`: non si apre.
  readonly when?: Promise<boolean>;
}

export class WritingSlot {
  readonly #context: CardContext;
  readonly #kind: WritingSlotKind;
  /// La vita dell'editor in apertura o aperto (chiusa, l'editor si smonta),
  /// il suo contenitore e l'editor, quando c'è.
  #life: Lifetime | null = null;
  #writer: HTMLElement | null = null;
  #editor: CardEditor | null = null;
  /// L'uscita in corso: il salvataggio prima di tornare a riposo.
  #leaving: Promise<void> | null = null;
  #destroyed = false;

  constructor(context: CardContext, kind: WritingSlotKind) {
    this.#context = context;
    this.#kind = kind;
  }

  /// Si scrive, o l'editor sta arrivando.
  get active(): boolean {
    return this.#life !== null;
  }

  /// Si sta uscendo: il salvataggio non è ancora finito.
  get leaving(): boolean {
    return this.#leaving !== null;
  }

  /// L'editor in cui si scrive, quando c'è.
  get editor(): CardEditor | null {
    return this.#editor;
  }

  start(editors: CardEditorPort, { writer, into, compact, point, when }: WritingSlotStart): void {
    const { path } = this.#context;
    const life = openLifetime();
    this.#life = life;
    this.#writer = writer;
    writer.dataset.cardState = "editing";
    // Nascosto finché l'editor non c'è: fino ad allora si vede ciò che c'era.
    writer.hidden = true;
    into.append(writer);
    const open = async (): Promise<CardEditor | null> => {
      if (when && (!(await when) || life.closed)) return null;
      return editors.open(path, writer, { compact, readOnly: false, lifetime: life, heading: null });
    };
    open().then(
      (editor) => this.#opened(life, editor, point),
      (error: unknown) => {
        console.warn(`${this.#kind.what} ${path} non si apre nella scheda`, error);
        this.#opened(life, null);
      },
    );
  }

  /// L'editor è arrivato (o no) per la scrittura che ha vita `life`.
  #opened(life: Lifetime, editor: CardEditor | null, point?: WritingSlotStart["point"]): void {
    if (life.closed || this.#life !== life) {
      editor?.destroy();
      return;
    }
    const context = this.#context;
    if (editor === null || this.#kind.accepts?.(editor) === false) {
      // Nessun editor per questo file, o non quello della specie (il suo
      // componente è spento): la scheda resta a leggere.
      editor?.destroy();
      this.stop();
      context.writing?.(null);
      return;
    }
    if (editor.state() === "readonly") {
      // Un file di sola lettura non si scrive: la scheda resta attiva, e la
      // riga del titolo e una notifica dicono perché.
      const reason = this.#readOnlyWhy(editor);
      editor.destroy();
      this.stop();
      context.editState?.("readonly", reason);
      context.writing?.(null);
      notify(reason, "info");
      return;
    }
    this.#editor = editor;
    if (this.#writer) this.#writer.hidden = false;
    this.#kind.shown();
    // Dopo l'uscita la riga del titolo non dice più niente, anche se il
    // salvataggio arriva dopo.
    const report = (state: CardEditorState): void => {
      if (this.#life !== life) return;
      if (state === "readonly" && editor.closed?.() === true) {
        // Il file se n'è andato mentre si scriveva: ciò che c'era è nella
        // bozza della sessione, e la scheda torna a riposo, che dice se manca.
        this.#end(life, true);
        context.editState?.(null);
        context.writing?.(null);
        return;
      }
      if (state === "readonly") context.editState?.("readonly", this.#readOnlyWhy(editor));
      else context.editState?.(state);
    };
    life.add(editor.onState(report));
    report(editor.state());
    context.writing?.({ toolbar: this.#kind.toolbar?.(editor) ?? null });
    if (!(point && editor.focusAtPoint?.(point))) editor.focus();
  }

  /// Perché non si scrive: la porta lo sa con le parole di un riquadro; se non
  /// lo dice, la frase della scheda.
  #readOnlyWhy(editor: CardEditor): string {
    const { path } = this.#context;
    return editor.readOnlyWhy?.() ?? t("canvas.card.readonly_why", { name: path.split("/").pop() || path });
  }

  /// Esce dalla scrittura: ciò che l'editor tiene va alla sessione (e si
  /// salva), poi l'editor si smonta e la scheda torna a riposo.
  leave(): void {
    const life = this.#life;
    if (life === null) return;
    const editor = this.#editor;
    const writer = this.#writer;
    if (editor === null || writer === null) {
      // L'editor non era ancora arrivato: la sua apertura si ferma.
      this.stop();
      return;
    }
    this.#forget();
    // Fino al salvataggio l'editor resta lì, fermo: niente lampo di prima.
    writer.inert = true;
    const leaving = editor
      .leave()
      .catch((error: unknown) => {
        console.warn(`${this.#kind.what} ${this.#context.path} non si salva uscendo`, error);
      })
      .finally(() => {
        if (this.#leaving === leaving) this.#leaving = null;
        life.close();
        writer.remove();
        if (!this.#destroyed) this.#kind.back(true);
      });
    this.#leaving = leaving;
  }

  /// Smette di scrivere subito: l'editor si smonta (la porta porta alla
  /// sessione ciò che teneva) e la scheda torna a riposo.
  stop(): void {
    if (this.#life !== null) this.#end(this.#life, false);
  }

  /// La scheda se ne va: si smette subito, e un'uscita in corso finisce di
  /// salvare senza più toccarla.
  destroy(): void {
    this.#destroyed = true;
    this.stop();
  }

  #end(life: Lifetime, wrote: boolean): void {
    const writer = this.#writer;
    this.#forget();
    life.close();
    writer?.remove();
    this.#kind.back(wrote);
  }

  #forget(): void {
    this.#life = null;
    this.#editor = null;
    this.#writer = null;
  }
}
