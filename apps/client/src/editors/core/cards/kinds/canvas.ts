// La zona lavagna (E25, T47, D15 A): un `.canvas` incorporato in una nota,
// `![[Percorso della visita.canvas|640x300]]`. Il piano libero vive qui, nel
// file della lavagna; la nota tiene soltanto l'embed e resta una colonna.
//
// La scheda mostra la lavagna vera, quella di N6 (`editors/canvas/`), montata
// dalla porta delle schede (`CardEditorPort`) sulla stessa sessione di un
// riquadro, in forma di scheda (`compact`): la pelle della scheda toglie la
// testata, la barra, la colonna degli strumenti e il navigatore, che tornano
// «A tutta pagina» (`skin/live-cards.css`). La scheda non importa niente di
// `editors/canvas/`: la riconosce da ciò che la superficie offre.
//
// - **A riposo** la lavagna in sola lettura, tutta nella scheda (la
//   superficie compatta la rinquadra a ogni misura e a ogni testo nuovo).
//   Il corpo è inerte: la rotella scorre la nota, il clic attiva la scheda.
//   Si mostra anche dove la nota non si scrive (la Lettura, la sola
//   lettura): per questo la scheda ha una sua porta per leggere
//   (`CanvasCardPort.editors`), oltre a quella per scrivere del contesto.
// - **Da attiva**, dove la nota si scrive (`context.editors`), una seconda
//   lavagna, scrivibile, prende il posto della prima appena è pronta: si
//   spostano le schede, si tirano i fili, si scrive con la penna (P, il menu
//   radiale), con la barra della selezione. Si scrive nel `.canvas`, mai
//   nella nota: bozze, conflitti e salvataggio sono della sessione della
//   lavagna, come da un riquadro. Uscendo, ciò che l'editor tiene va alla
//   sessione e la lavagna a riposo, che la segue, lo mostra subito.
// - **Annidata** oltre tre livelli (una lavagna che incorpora la nota che la
//   incorpora) la scheda è un link: il nome del file con «Apri».

import { openLifetime, type Lifetime } from "../../../../ui/lifetime";
import { plural, t } from "../../../../i18n/strings";
import type { CanvasNode } from "../../../canvas/model";
import type { EditorSurface } from "../../registry";
import type { CardContext, CardEditor, CardEditorPort, CardMode, CardRenderer, CardView } from "../contract";
import { WritingSlot } from "./writing-slot";

/// Quante zone lavagna, una dentro l'altra, si mostrano al più: oltre, la
/// scheda è un link (E25, «oltre tre livelli un link»).
export const CANVAS_CARD_MAX_DEPTH = 3;

/// Oltre questi byte la scheda non conta le schede della lavagna per la
/// testata: leggere tutto il testo a ogni cambio peserebbe sulla nota.
const COUNT_MAX_BYTES = 2 * 1024 * 1024;

/// Ciò che la zona lavagna chiede a chi la ospita.
export interface CanvasCardPort {
  /// La porta degli editor della finestra, per la lavagna a riposo, in sola
  /// lettura: c'è anche quando la nota non si scrive. Assente: la scheda
  /// dice che la lavagna si apre con «Apri».
  readonly editors?: CardEditorPort;
  /// Apre la lavagna nella sua linguetta (il link di una lavagna annidata).
  open?(path: string, subpath: string | null): void;
}

/// Se la superficie montata è la lavagna: la famiglia della tela col profilo
/// della lavagna, non il suo sorgente né un disegno.
function isBoard(surface: EditorSurface | null | undefined): surface is EditorSurface {
  return surface != null && surface.family === "canvas" && surface.profile === "canvas";
}

/// Quante schede ha il testo `text` di una lavagna, senza i gruppi, che sono
/// cornici; `null` se non si sa (il
/// testo non è una lavagna, o è troppo grande per contarlo qui).
export function boardCardCount(text: string): number | null {
  if (text.length > COUNT_MAX_BYTES) return null;
  if (text.trim() === "") return 0;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const nodes = (parsed as { nodes?: unknown }).nodes;
    if (nodes === undefined || nodes === null) return 0;
    if (!Array.isArray(nodes)) return null;
    return nodes.filter((node: { type?: unknown } | null) => node?.type !== "group").length;
  } catch {
    return null;
  }
}

/// Il testo della lavagna di «Annota» (T49): JSON Canvas con una sola scheda
/// di file, `path` con la sua parte, in alto a sinistra e grande `width` ×
/// `height` (arrotondati, almeno 40). Le chiavi nell'ordine del formato
/// (`docs/reference/canvas-format.md`) e il testo come lo scrive la lavagna:
/// `JSON.stringify` a due spazi e un a capo in fondo. L'inchiostro che la
/// penna ci mette sopra sta nel campo `fub:ink` della scheda, attaccato alla
/// pagina come sulla lavagna: la nota non lo vede mai.
export function annotationBoardText(path: string, subpath: string | null, width: number, height: number): string {
  const size = (value: number): number => (Number.isFinite(value) ? Math.max(40, Math.round(value)) : 400);
  const node = {
    id: `annota-${Date.now().toString(36)}`,
    type: "file",
    file: path,
    ...(subpath ? { subpath } : {}),
    x: 0,
    y: 0,
    width: size(width),
    height: size(height),
  };
  return `${JSON.stringify({ nodes: [node], edges: [] }, null, 2)}\n`;
}

/// Quante zone lavagna contengono già `host`.
function depthOf(host: HTMLElement): number {
  let depth = 0;
  let board: Element | null = host.closest(".canvas-card-board");
  while (board) {
    depth++;
    board = board.parentElement?.closest(".canvas-card-board") ?? null;
  }
  return depth;
}

export function canvasCardRenderer(port: CanvasCardPort): CardRenderer {
  return {
    kinds: ["canvas"],
    mount: (node, host, mode, context) => new CanvasCard(port, node, host, mode, context),
  };
}

class CanvasCard implements CardView {
  readonly #port: CanvasCardPort;
  readonly #context: CardContext;
  readonly #root: HTMLElement;
  #mode: CardMode;
  #destroyed = false;
  /// Annidata troppo a fondo: un link, niente lavagna.
  readonly #deep: boolean;
  /// La lavagna a riposo: il suo contenitore, la sua vita e l'editor in sola
  /// lettura, quando c'è.
  readonly #rest: HTMLElement;
  #restLife: Lifetime | null = null;
  #restEditor: CardEditor | null = null;
  /// Il testo di cui si sono contate le schede l'ultima volta.
  #counted: string | null = null;
  readonly #slot: WritingSlot;

  constructor(port: CanvasCardPort, _node: CanvasNode, host: HTMLElement, mode: CardMode, context: CardContext) {
    this.#port = port;
    this.#context = context;
    this.#mode = mode;
    this.#deep = depthOf(host) >= CANVAS_CARD_MAX_DEPTH;
    this.#root = document.createElement("div");
    this.#root.className = "canvas-card-board";
    this.#root.dataset.cardKind = "canvas";
    this.#rest = document.createElement("div");
    this.#rest.className = "canvas-card-board-rest";
    // A riposo la lavagna si guarda: niente fuoco né gesti dentro di lei.
    this.#rest.inert = true;
    this.#root.append(this.#rest);
    host.append(this.#root);
    this.#slot = new WritingSlot(context, {
      what: "note: la lavagna",
      // Col componente della lavagna spento la porta dà un altro editor.
      accepts: (editor) => isBoard(editor.surface?.()),
      shown: () => {
        this.#rest.hidden = true;
        this.#root.dataset.cardState = "editing";
        this.resize();
      },
      // La lavagna a riposo la sessione l'ha già portata al testo nuovo.
      back: (wrote) => {
        this.#rest.hidden = false;
        delete this.#root.dataset.cardState;
        if (wrote) this.resize();
      },
    });
    context.lifetime.add(() => this.destroy());
    if (this.#deep) this.#showLink();
    else this.#openRest();
  }

  /// La lavagna a riposo, in sola lettura, sulla sessione del file.
  #openRest(): void {
    const editors = this.#port.editors;
    if (!editors) {
      this.#showMessage(t("canvas.card.board_unavailable"));
      return;
    }
    const life = openLifetime();
    this.#restLife = life;
    this.#root.dataset.cardBoard = "loading";
    editors
      .open(this.#context.path, this.#rest, { compact: true, readOnly: true, lifetime: life, heading: null })
      .then(
        (editor) => this.#restOpened(life, editor),
        (error: unknown) => {
          console.warn(`note: la lavagna ${this.#context.path} non si mostra nella scheda`, error);
          this.#restOpened(life, null);
        },
      );
  }

  #restOpened(life: Lifetime, editor: CardEditor | null): void {
    if (life.closed || this.#restLife !== life) {
      editor?.destroy();
      return;
    }
    const surface = editor?.surface?.();
    if (editor === null || !isBoard(surface)) {
      // Il componente della lavagna spento, o un file che non si apre come
      // lavagna: la scheda lo dice, e «Apri» resta nella testata.
      editor?.destroy();
      life.close();
      this.#restLife = null;
      this.#showMessage(t("canvas.card.board_unavailable"));
      return;
    }
    this.#restEditor = editor;
    this.#root.dataset.cardBoard = "board";
    life.add(editor.onState(() => {
      // Il file se n'è andato: la nota dice «File mancante».
      if (editor.closed?.() === true) this.#context.missing();
    }));
    const status = surface.status;
    if (status) life.add(status.subscribe(() => this.#count()));
    this.#count();
    this.resize();
  }

  /// Le schede della lavagna, per la testata della nota («4 schede»).
  #count(): void {
    const text = this.#restEditor?.surface?.()?.buffer?.getDoc() ?? null;
    if (text === null || text === this.#counted) return;
    this.#counted = text;
    const count = boardCardCount(text);
    this.#context.summary?.(count === null ? null : plural(count, "canvas.card.board_count.one", "canvas.card.board_count", { n: count }));
  }

  #showMessage(text: string): void {
    this.#root.dataset.cardBoard = "unavailable";
    const message = document.createElement("div");
    message.className = "canvas-card-board-message";
    message.textContent = text;
    this.#rest.replaceChildren(message);
  }

  /// Annidata oltre tre livelli: il nome del file, che si apre.
  #showLink(): void {
    this.#root.dataset.cardBoard = "link";
    const name = this.#context.path.split("/").pop() || this.#context.path;
    const line = document.createElement("div");
    line.className = "canvas-card-board-message";
    line.textContent = t("canvas.card.board_deep", { name });
    this.#rest.inert = false;
    this.#rest.replaceChildren(line);
    const open = this.#port.open;
    if (!open) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "kit-button";
    button.dataset.kind = "normal";
    button.textContent = t("canvas.card.open");
    const { path, subpath } = this.#context;
    this.#context.lifetime.listen(button, "click", (event: MouseEvent) => {
      event.stopPropagation();
      open.call(this.#port, path, subpath);
    });
    this.#rest.append(button);
  }

  setMode(mode: CardMode): void {
    if (this.#destroyed || mode === this.#mode) return;
    this.#mode = mode;
    // Una scheda ferma non scrive: ciò che l'editor tiene va alla sessione.
    if (mode !== "live") this.#slot.stop();
  }

  resize(): void {
    if (this.#destroyed) return;
    const full = this.#context.fullPage?.() === true;
    for (const editor of [this.#restEditor, this.#slot.editor]) {
      const surface = editor?.surface?.();
      if (isBoard(surface)) surface.setFullPage?.(full);
    }
  }

  leave(): void {
    this.#slot.leave();
  }

  edit(): boolean {
    if (this.#slot.active) return true;
    const editors = this.#context.editors;
    if (this.#destroyed || this.#deep || this.#slot.leaving || this.#mode !== "live" || !editors) return false;
    if (this.#root.dataset.cardBoard === "unavailable") return false;
    const writer = document.createElement("div");
    writer.className = "canvas-card-board-editor";
    this.#slot.start(editors, { writer, into: this.#root, compact: true });
    return true;
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#slot.destroy();
    this.#restLife?.close();
    this.#restLife = null;
    this.#restEditor = null;
    this.#root.remove();
  }
}
