// La scheda di nota: una nota `.md` sulla lavagna si legge, non è un nome.
// Lo stesso corpo serve la scheda di documento (`document.ts`, T44), con la
// sua «specie» (`TextCardFlavor`): un `.docx` o un `.odt` reso in continuo.
//
// La resa non la fa la scheda: arriva da una porta (`NoteCardPort.show`), che
// nella shell è `renderEmbed` più la stessa montatura sicura delle schede di
// testo, fatta in `document-controller.ts` (T12). Così la tela non importa
// niente di `editors/text/` né dell'host.
//
// Si scrive solo con `edit()` (T41, D-7 (b)): la scheda chiede alla porta di
// T40 (`context.editors`) l'editor vero della nota, sulla stessa sessione di
// un riquadro, e lo mette nel corpo al posto della resa; bozze, conflitti e
// salvataggio sono della sessione, l'annulla dell'editor. `leave()` porta il
// testo alla sessione, smonta l'editor e rifà la resa col testo nuovo. Se e
// come si scrive lo dice la specie: la nota col suo editor intero, il
// documento con quello dei documenti, compatto (T44). La riga del titolo dice
// lo stato della sessione con le parole di un riquadro (T96), e la sola
// lettura col perché che dà la porta: è della nota, non della lavagna.
//
// I modi:
//
// - **viva**: chiama `show`; mentre aspetta si legge «Apro…», o resta la resa
//   di prima, inerte, finché arriva quella nuova. Se `show` lancia, la scheda
//   di file di oggi con «Non riesco a mostrare…»; se il file non c'è,
//   `context.missing()`.
// - **ferma**: la resa che c'era resta, `inert`, e la sua `Lifetime` si
//   chiude, quindi senza ascoltatori; una scheda mai stata viva mostra la
//   specie e il percorso, il segnaposto di oggi.
//
// Ogni accensione rifà la resa, perché gli ascoltatori di una resa (i link)
// vivono quanto la sua `Lifetime` e una scheda ferma non ne tiene. Un
// contatore di generazione scarta le risposte tardive: una resa chiesta prima
// di un cambio di modo, di un cambio del file o di `destroy` non tocca più il
// DOM, e la sua `Lifetime` si chiude subito.
//
// La scheda-estratto (T75): una scheda con delle sezioni (`fub:parts`
// `sections`, o il `subpath` `#Titolo`) le rende una sotto l'altra, ognuna
// col suo titolo in piccolo, dal file vero: se la nota cambia, la scheda la
// segue. Una sezione che non c'è più (rinominata, tolta) lascia le altre e
// un avviso con «Scegli di nuovo…» e «Mostra tutta la nota» (i gesti sono
// della tela, `CardContext.excerpt`). Un estratto in v1 si legge e basta:
// per scriverci si apre la nota a lato (S8).

import { isErrorKind } from "../../../../host/errors";
import { t } from "../../../../i18n/strings";
import { formatKindOf, formatNameOf } from "../../../../ui/format-kind";
import { openLifetime, type Lifetime } from "../../../../ui/lifetime";
import { notify } from "../../../../ui/notify";
import type { CardContext, CardEditor, CardEditorState, CardMode, CardRenderer, CardView } from "../contract";
import { excerptSections, sectionHeading, sectionLabel } from "../../../canvas/excerpt";
import type { CanvasNode } from "../../../canvas/model";
import { watchWholeLines, type WholeLines } from "../../../canvas/whole-lines";

/// Ciò che la scheda di nota chiede alla shell.
export interface NoteCardPort {
  /// Rende la nota (o la sola sezione `heading`) dentro `host`. Gli
  /// ascoltatori della resa passano da `life`, che la scheda chiude quando
  /// la resa non è più viva: chiusa `life`, la resa resta in `host`, ferma,
  /// perché la scheda ferma la mostra. Un errore con `kind: "not_found"` vuol
  /// dire che il file non c'è.
  show(path: string, heading: string | null, host: HTMLElement, life: Lifetime): Promise<void>;
  /// Ascolta i cambi del file; restituisce come smettere.
  watch(path: string, changed: () => void): () => void;
  /// Apre il file, per «Apri» della scheda di file; senza, il pulsante non c'è.
  open?(path: string, subpath: string | null): void;
}

/// Che cosa mostra la scheda adesso; sta in `data-card-state` della radice.
export type NoteCardState = "placeholder" | "loading" | "content" | "unreadable" | "missing";

/// Il titolo cercato da un `subpath`: `#Titolo` → `Titolo`, `#A#B` → `B` (il
/// titolo più interno, come i link di Obsidian); `#^blocco`, `#` o niente →
/// `null`, cioè la nota intera.
export function noteHeadingOf(subpath: string | null): string | null {
  return subpath === null ? null : sectionHeading(subpath);
}

/// Che cosa cambia fra le schede che mostrano un testo reso dal file: la nota
/// (qui) e il documento di videoscrittura (`document.ts`, T44). Il resto (la
/// resa, i modi, la scrittura sulla sessione, il file che manca) è lo stesso.
export interface TextCardFlavor {
  /// La specie, in `data-card-kind` della radice.
  readonly kind: "note" | "document";
  /// La classe della radice e del contenitore dell'editor, oltre a
  /// `canvas-card-note`; la resa ha la stessa col suffisso `-content`.
  readonly className?: string;
  /// Se la scheda viva scrive nel file `path` con la porta (`edit()`).
  writes(path: string): boolean;
  /// Se la scheda rende le sezioni di un estratto (`fub:parts`, `#Titolo`).
  /// No: la scheda mostra sempre il file intero, e la parte resta scritta.
  readonly sections: boolean;
  /// L'editor senza le sue barre (`CardEditorOptions.compact`).
  readonly compact: boolean;
  /// Prepara il contenitore dell'editor prima che la porta ci monti la
  /// superficie (il documento: l'aspetto del tema).
  prepareWriter?(writer: HTMLElement): void;
  /// La resa `content` del file di `context` è arrivata: ciò che la specie le
  /// mette accanto (il documento troncato: «Apri»), con gli ascoltatori su
  /// `life`. Restituisce i nodi da mostrare dopo la resa.
  after?(content: HTMLElement, life: Lifetime, context: CardContext): readonly Node[];
}

/// La nota: si scrive solo un `.md`, con l'editor intero; un estratto si
/// legge e basta (T75).
const NOTE_FLAVOR: TextCardFlavor = {
  kind: "note",
  writes: (path) => formatKindOf(path) === "note",
  sections: true,
  compact: false,
};

/// Il renderer delle schede di nota.
export function noteCardRenderer(port: NoteCardPort): CardRenderer {
  return {
    kinds: ["note"],
    mount(_node: CanvasNode, host: HTMLElement, mode: CardMode, context: CardContext): CardView {
      return new TextCard(port, host, mode, context, NOTE_FLAVOR);
    },
  };
}

/// Monta il corpo di una scheda di testo reso con la specie `flavor`: lo usa
/// la scheda di documento (T44).
export function mountTextCard(
  port: NoteCardPort,
  host: HTMLElement,
  mode: CardMode,
  context: CardContext,
  flavor: TextCardFlavor,
): CardView {
  return new TextCard(port, host, mode, context, flavor);
}

class TextCard implements CardView {
  readonly #port: NoteCardPort;
  readonly #flavor: TextCardFlavor;
  readonly #context: CardContext;
  readonly #root: HTMLElement;
  /// Il taglio a riga intera della resa ferma (#411).
  readonly #lines: WholeLines;
  #mode: CardMode;
  #state: NoteCardState = "placeholder";
  /// La resa mostrata e la sua vita, aperta solo mentre la scheda è viva.
  #content: HTMLElement | null = null;
  /// Ciò che la specie mostra dopo la resa (`TextCardFlavor.after`).
  #extra: readonly Node[] = [];
  #contentLife: Lifetime | null = null;
  /// La resa in volo e la sua vita; vince solo quella della generazione corrente.
  #pendingLife: Lifetime | null = null;
  /// Gli ascoltatori dello stato mostrato fuori dalla resa («Apri»).
  #stateLife: Lifetime | null = null;
  #generation = 0;
  #unwatch: (() => void) | null;
  #destroyed = false;
  /// Il corpo della scheda, dove sta anche il contenitore dell'editor.
  readonly #host: HTMLElement;
  /// La scrittura (T41): la vita dell'editor in apertura o aperto (chiusa,
  /// l'editor si smonta), il suo contenitore e l'editor, quando c'è.
  #editLife: Lifetime | null = null;
  #writer: HTMLElement | null = null;
  #editor: CardEditor | null = null;
  /// L'uscita in corso: il testo va alla sessione prima di tornare alla resa.
  #leaving: Promise<void> | null = null;

  constructor(port: NoteCardPort, host: HTMLElement, mode: CardMode, context: CardContext, flavor: TextCardFlavor) {
    this.#port = port;
    this.#flavor = flavor;
    this.#context = context;
    this.#mode = mode;
    this.#host = host;
    this.#root = document.createElement("div");
    this.#root.className = this.#classes();
    this.#root.dataset.cardKind = flavor.kind;
    host.append(this.#root);
    this.#lines = watchWholeLines(this.#root, context.lifetime);
    this.#unwatch = port.watch(context.path, () => this.#changed());
    context.lifetime.add(() => this.destroy());
    this.#showPlaceholder();
    if (mode === "live") this.#render();
    else this.#root.inert = true;
  }

  setMode(mode: CardMode): void {
    if (this.#destroyed || mode === this.#mode) return;
    this.#mode = mode;
    if (mode === "live") {
      this.#root.inert = false;
      this.#render();
      return;
    }
    this.#root.inert = true;
    // Una scheda ferma non scrive: il testo va alla sessione (lo fa la porta
    // smontando l'editor) e la resa torna.
    this.#stopEditing();
    this.#cancelPending();
    this.#contentLife?.close();
    this.#contentLife = null;
    this.#stateLife?.close();
    this.#stateLife = null;
    // Una resa mai arrivata non lascia «Apro…» su una scheda ferma.
    if (this.#state === "loading") this.#showPlaceholder();
  }

  enter(): boolean {
    // Si entra per scorrere e scegliere il testo: c'è solo se c'è una resa,
    // o se sta arrivando.
    return !this.#destroyed && this.#mode === "live" && (this.#state === "content" || this.#state === "loading");
  }

  leave(): void {
    // Lo scorrimento della resa resta dov'è: la radice non si tocca. Se si
    // scriveva, si esce anche dalla scrittura.
    this.#leaveEditing();
  }

  edit(_from?: EventTarget | null, point?: { readonly x: number; readonly y: number }): boolean {
    if (this.#editLife !== null) return true;
    const editors = this.#context.editors;
    if (this.#destroyed || this.#leaving !== null || this.#mode !== "live" || !editors) return false;
    // La specie dice se si scrive (un documento sulla lavagna si legge e
    // basta, D-14 (a)); un estratto si legge, in v1 (T75): si scrive aprendo
    // la nota a lato.
    if (!this.#flavor.writes(this.#context.path)) return false;
    if (this.#sections().length > 0) return false;
    if (this.#state !== "content" && this.#state !== "loading") return false;
    const life = openLifetime();
    this.#editLife = life;
    const writer = document.createElement("div");
    writer.className = this.#classes();
    writer.dataset.cardKind = this.#flavor.kind;
    writer.dataset.cardState = "editing";
    // Nascosto finché l'editor non c'è: fino ad allora si vede la resa.
    writer.hidden = true;
    this.#flavor.prepareWriter?.(writer);
    this.#writer = writer;
    this.#host.append(writer);
    let opened: Promise<CardEditor | null>;
    try {
      opened = editors.open(this.#context.path, writer, {
        compact: this.#flavor.compact,
        readOnly: false,
        lifetime: life,
        heading: null,
      });
    } catch (error) {
      opened = Promise.reject(error);
    }
    opened.then(
      (editor) => this.#opened(life, editor, point),
      (error: unknown) => {
        console.warn(`canvas: la nota ${this.#context.path} non si scrive`, error);
        this.#opened(life, null);
      },
    );
    return true;
  }

  /// L'editor è arrivato (o no) per la scrittura che ha vita `life`.
  #opened(life: Lifetime, editor: CardEditor | null, point?: { readonly x: number; readonly y: number }): void {
    if (life.closed || this.#editLife !== life) {
      editor?.destroy();
      return;
    }
    if (editor === null) {
      // Nessun editor per questo file: la scheda resta a leggere.
      this.#stopEditing();
      this.#context.writing?.(null);
      return;
    }
    if (editor.state() === "readonly") {
      // Una nota di sola lettura non si scrive: la scheda resta attiva per
      // scorrere e copiare, la riga del titolo e una notifica dicono perché,
      // con le parole di un riquadro (la porta le sa).
      const reason = this.#readOnlyWhy(editor);
      editor.destroy();
      this.#stopEditing();
      this.#context.editState?.("readonly", reason);
      this.#context.writing?.(null);
      notify(reason, "info");
      return;
    }
    this.#editor = editor;
    const writer = this.#writer;
    if (writer) writer.hidden = false;
    this.#root.hidden = true;
    // Dopo l'uscita la riga del titolo non dice più niente, anche se il
    // salvataggio arriva dopo.
    const report = (state: CardEditorState): void => {
      if (this.#editLife !== life) return;
      if (state === "readonly" && editor.closed?.() === true) {
        // Il file se n'è andato mentre si scriveva: il testo è nella bozza
        // della sessione, e la scheda torna alla resa, che dice se manca.
        this.#stopEditing();
        this.#context.editState?.(null);
        this.#context.writing?.(null);
        if (this.#mode === "live") this.#render();
        return;
      }
      if (state === "readonly") this.#context.editState?.("readonly", this.#readOnlyWhy(editor));
      else this.#context.editState?.(state);
    };
    life.add(editor.onState(report));
    report(editor.state());
    this.#context.writing?.({ toolbar: editor.toolbar?.() ?? null });
    if (!(point && editor.focusAtPoint?.(point))) editor.focus();
  }

  /// Perché la nota non si scrive: la porta lo sa con le parole di un
  /// riquadro; se non lo dice, la frase della scheda.
  #readOnlyWhy(editor: CardEditor): string {
    return editor.readOnlyWhy?.() ?? t("canvas.card.readonly_why", { name: baseName(this.#context.path) });
  }

  /// Esce dalla scrittura: il testo va alla sessione (e si salva), poi
  /// l'editor si smonta e la resa torna col testo nuovo.
  #leaveEditing(): void {
    const life = this.#editLife;
    if (life === null) return;
    const editor = this.#editor;
    const writer = this.#writer;
    this.#editLife = null;
    this.#editor = null;
    this.#writer = null;
    if (editor === null || writer === null) {
      // L'editor non era ancora arrivato: la sua apertura si ferma.
      life.close();
      writer?.remove();
      return;
    }
    // Fino al salvataggio l'editor resta lì, fermo: niente lampo della resa
    // vecchia.
    writer.inert = true;
    const leaving = editor.leave().catch((error: unknown) => {
      console.warn(`canvas: la nota ${this.#context.path} non si salva uscendo`, error);
    }).finally(() => {
      if (this.#leaving === leaving) this.#leaving = null;
      life.close();
      writer.remove();
      if (this.#destroyed) return;
      this.#root.hidden = false;
      if (this.#mode === "live") this.#render();
    });
    this.#leaving = leaving;
  }

  /// Smette di scrivere subito: l'editor si smonta (la porta porta alla
  /// sessione il testo che teneva) e la resa torna com'era.
  #stopEditing(): void {
    const life = this.#editLife;
    if (life === null) return;
    const writer = this.#writer;
    this.#editLife = null;
    this.#editor = null;
    this.#writer = null;
    life.close();
    writer?.remove();
    this.#root.hidden = false;
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#stopEditing();
    this.#generation += 1;
    this.#cancelPending();
    this.#contentLife?.close();
    this.#contentLife = null;
    this.#stateLife?.close();
    this.#stateLife = null;
    const unwatch = this.#unwatch;
    this.#unwatch = null;
    unwatch?.();
    this.#root.remove();
  }

  #changed(): void {
    if (this.#destroyed) return;
    // Da ferma non si fa niente: ogni accensione rifà la resa dal file. Mentre
    // si scrive l'editor segue la sessione da sé, e la resa si rifà uscendo.
    if (this.#editLife !== null || this.#leaving !== null) return;
    if (this.#mode === "live") this.#render();
  }

  /// Le sezioni che la scheda mostra; vuoto per il file intero.
  #sections(): string[] {
    if (!this.#flavor.sections) return [];
    return excerptSections(this.#context.parts ?? null, this.#context.subpath);
  }

  #classes(): string {
    return this.#flavor.className ? `canvas-card-note ${this.#flavor.className}` : "canvas-card-note";
  }

  #render(): void {
    this.#cancelPending();
    const generation = ++this.#generation;
    const life = openLifetime();
    this.#pendingLife = life;
    const target = document.createElement("div");
    target.className = this.#flavor.className ? `canvas-card-note-content ${this.#flavor.className}-content` : "canvas-card-note-content";
    // Una resa che c'è già resta, ferma, fino alla nuova: niente lampo di «Apro…».
    if (this.#content === null) this.#setState("loading", [this.#message(t("canvas.card.loading"), "canvas-card-loading")]);
    else this.#content.inert = true;

    const sections = this.#sections();
    if (sections.length > 0) {
      this.#renderSections(sections, generation, life, target);
      return;
    }
    this.#show(null, target, life).then(
      () => this.#shown(generation, life, target),
      (error: unknown) => this.#failed(generation, life, error),
    );
  }

  /// `show` della porta, che non lancia mai fuori dalla promessa.
  #show(heading: string | null, host: HTMLElement, life: Lifetime): Promise<void> {
    try {
      return this.#port.show(this.#context.path, heading, host, life);
    } catch (error) {
      return Promise.reject(error);
    }
  }

  /// Le sezioni di un estratto, una sotto l'altra, ognuna col suo titolo in
  /// piccolo. Quelle che la nota non ha più (`not_found` di una sezione)
  /// vanno nell'avviso, in fondo; se mancano tutte, la nota intera dice se
  /// manca il file o solo le sezioni. Un altro errore: la scheda di file.
  #renderSections(keys: readonly string[], generation: number, life: Lifetime, target: HTMLElement): void {
    const parts = keys.map((key) => {
      const section = document.createElement("section");
      section.className = "canvas-excerpt-section";
      section.dataset.section = key;
      const title = document.createElement("span");
      title.className = "canvas-excerpt-section-title";
      title.textContent = sectionLabel(key);
      const body = document.createElement("div");
      body.className = "canvas-excerpt-section-body";
      section.append(title, body);
      return { key, section, shown: this.#show(sectionHeading(key), body, life) };
    });
    void Promise.allSettled(parts.map((part) => part.shown)).then(async (results) => {
      if (!this.#current(generation, life)) return;
      const gone = (result: PromiseSettledResult<void>): boolean => result.status === "rejected" && isErrorKind(result.reason, "not_found");
      const broken = results.find((result): result is PromiseRejectedResult => result.status === "rejected" && !gone(result));
      if (broken) {
        this.#failed(generation, life, broken.reason);
        return;
      }
      const missing = parts.filter((_, index) => gone(results[index]!));
      if (missing.length === parts.length) {
        // Nessuna sezione: o manca il file, o le ha perse tutte. Lo dice la
        // nota intera, resa in un posto che non si vede e subito chiusa.
        const probe = openLifetime();
        try {
          await this.#show(null, document.createElement("div"), probe);
        } catch (error) {
          this.#failed(generation, life, error);
          return;
        } finally {
          probe.close();
        }
        if (!this.#current(generation, life)) return;
      }
      for (const part of parts) {
        if (!missing.includes(part)) target.append(part.section);
      }
      if (missing.length > 0) target.append(this.#missingNotice(missing.map((part) => part.key), life));
      this.#shown(generation, life, target);
    });
  }

  /// L'avviso delle sezioni che non ci sono più, coi gesti della tela.
  #missingNotice(keys: readonly string[], life: Lifetime): HTMLElement {
    const notice = document.createElement("div");
    notice.className = "canvas-excerpt-missing";
    notice.setAttribute("role", "status");
    const names = keys.map((key) => sectionHeading(key) ?? key);
    const text = names.length === 1
      ? t("canvas.excerpt.section_missing", { name: names[0]! })
      : t("canvas.excerpt.sections_missing", { names: names.join(", ") });
    notice.append(this.#message(text, "canvas-excerpt-missing-text"));
    const actions = this.#context.excerpt;
    if (!actions) return notice;
    const row = document.createElement("div");
    row.className = "canvas-excerpt-missing-actions";
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const one = document.createElement("button");
      one.type = "button";
      one.className = "kit-button";
      one.dataset.kind = "normal";
      one.textContent = label;
      life.listen(one, "click", (event) => {
        event.stopPropagation();
        run();
      });
      return one;
    };
    const chooseAgain = actions.chooseAgain;
    if (chooseAgain) row.append(button(t("canvas.excerpt.choose_again"), () => chooseAgain.call(actions)));
    row.append(button(t("canvas.excerpt.show_note"), () => actions.showWhole()));
    notice.append(row);
    return notice;
  }

  /// La resa `target` è arrivata: se è ancora quella attesa, si vede.
  #shown(generation: number, life: Lifetime, target: HTMLElement): void {
    if (!this.#current(generation, life)) return;
    this.#pendingLife = null;
    this.#contentLife?.close();
    this.#contentLife = life;
    this.#content = target;
    let extra: readonly Node[] = [];
    try {
      extra = this.#flavor.after?.(target, life, this.#context) ?? [];
    } catch (error) {
      console.warn(`canvas: la scheda di ${this.#context.path} non completa la resa`, error);
    }
    this.#extra = extra;
    this.#setState("content", [target, ...extra]);
  }

  /// La resa non è arrivata: il file manca, o non si mostra.
  #failed(generation: number, life: Lifetime, error: unknown): void {
    if (!this.#current(generation, life)) return;
    this.#pendingLife = null;
    life.close();
    this.#contentLife?.close();
    this.#contentLife = null;
    this.#content = null;
    this.#extra = [];
    if (isErrorKind(error, "not_found")) {
      this.#showFileCard("missing");
      this.#context.missing();
    } else {
      this.#showFileCard("unreadable");
    }
  }

  /// Vera se la risposta è ancora quella attesa; sennò ne chiude la vita.
  #current(generation: number, life: Lifetime): boolean {
    if (!this.#destroyed && generation === this.#generation) return true;
    life.close();
    return false;
  }

  #cancelPending(): void {
    this.#generation += 1;
    this.#pendingLife?.close();
    this.#pendingLife = null;
  }

  #setState(state: NoteCardState, children: readonly Node[], life: Lifetime | null = null): void {
    this.#stateLife?.close();
    this.#stateLife = life;
    this.#state = state;
    this.#root.dataset.cardState = state;
    this.#root.replaceChildren(...children);
    // Le righe nuove: il taglio si rifà (la radice non cambia misura).
    this.#lines.refit();
  }

  /// Il segnaposto di oggi: la specie e il percorso. Una resa di prima resta.
  #showPlaceholder(): void {
    if (this.#content !== null) {
      this.#content.inert = true;
      this.#setState("content", [this.#content, ...this.#extra]);
      return;
    }
    this.#setState("placeholder", [this.#placeholder()]);
  }

  /// La scheda di file di oggi: specie e percorso; se il file c'è ma non si
  /// mostra, il perché e «Apri». Per il file mancante decide la tela (T16).
  #showFileCard(state: "unreadable" | "missing"): void {
    const children: Node[] = [this.#placeholder()];
    const open = this.#port.open;
    let life: Lifetime | null = null;
    if (state === "unreadable") {
      const reason = t("canvas.card.unreadable", { name: baseName(this.#context.path) });
      children.push(this.#message(reason, "canvas-card-message"));
    }
    if (state === "unreadable" && open !== undefined) {
      life = openLifetime();
      const button = document.createElement("button");
      button.type = "button";
      button.className = "canvas-file-link internal-path";
      button.textContent = t("canvas.card.open");
      const path = this.#context.path;
      const subpath = this.#context.subpath;
      life.listen(button, "click", (event) => {
        event.stopPropagation();
        open.call(this.#port, path, subpath);
      });
      children.push(button);
    }
    this.#setState(state, children, life);
  }

  #placeholder(): HTMLElement {
    const kind = formatKindOf(this.#context.path) ?? "note";
    return this.#message(`${formatNameOf(kind)} · ${this.#context.path}`, "canvas-media-placeholder");
  }

  #message(text: string, className: string): HTMLElement {
    const span = document.createElement("span");
    span.className = className;
    span.textContent = text;
    return span;
  }
}

function baseName(path: string): string {
  return path.split("/").pop() || path;
}
