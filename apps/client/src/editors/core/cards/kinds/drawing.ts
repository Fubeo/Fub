// La scheda di disegno (E20, T46, ADR 0248): un `.svg` di Fub in una nota,
// che si disegna sul posto.
//
// A riposo il disegno fermo: la scheda d'immagine (`image.ts`) così com'è, un
// `<img>` dal blob, mai l'SVG nel DOM. Da attiva, se il file è un disegno di
// Fub (`fub:version` sulla radice, `isFubDrawing`) e la nota si scrive, la
// porta delle schede (`CardEditorPort`) monta l'editor vero dei disegni sulla
// stessa sessione del file, compatto: la penna, le forme e il testo in una
// fila sopra il foglio, con la barra della selezione
// (`editors/spatial/surface.ts`, `context.compact`). «A tutta pagina» offre
// il resto (`setFullPage`). Si scrive nel `.svg`, mai nella nota: bozze,
// conflitti e salvataggio sono della sessione del disegno, come da un
// riquadro.
//
// Restano un'immagine ferma, senza scrittura: un SVG che non è un disegno di
// Fub (adottarlo riscriverebbe il file da dentro la nota: si fa aprendolo),
// un file oltre il tetto della scheda d'immagine, e un disegno quando la
// superficie dei disegni non c'è (il componente spento: la porta darebbe
// l'editor del sorgente, o niente). La scheda non importa niente di
// `editors/spatial/`: lo riconosce da ciò che la superficie offre.

import type { CanvasNode } from "../../../canvas/model";
import type { EditorSurface } from "../../registry";
import type { CardContext, CardMode, CardRenderer, CardView } from "../contract";
import { WritingSlot } from "./writing-slot";
import { imageCardRenderer, type ImageCardPort, type ImageCardRead } from "./image";

/// Lo spazio dei nomi dei disegni di Fub (`FUB_NS` del formato della scena,
/// `editors/spatial/scene/xml.ts`), qui per non caricare il lettore.
export const DRAWING_NAMESPACE = "https://fubeo.github.io/ns/scene/1";

/// Quanti byte dall'inizio si guardano per trovare la radice: prologo,
/// commenti e doctype stanno ben dentro.
const ROOT_WINDOW = 64 * 1024;

/// Se `bytes` è un disegno di Fub: il primo elemento `svg` del file lega il prefisso
/// dello spazio dei nomi dei disegni e ha la sua `version`. È lo stesso segno
/// che la superficie legge (`status: "fubdraw"`); un falso sì lo corregge la
/// superficie, che in una scheda mostra un SVG estraneo com'è.
export function isFubDrawing(bytes: Uint8Array): boolean {
  if (bytes.byteLength === 0) return false;
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, ROOT_WINDOW));
  // Commenti e istruzioni prima della radice non contano.
  const text = head.replace(/<!--[\s\S]*?-->/g, "").replace(/<\?[\s\S]*?\?>/g, "");
  const root = /<(?:([A-Za-z_][\w.-]*):)?svg\b([^>]*)>/.exec(text);
  if (!root) return false;
  const attributes = root[2] ?? "";
  for (const bound of attributes.matchAll(/\bxmlns:([A-Za-z_][\w.-]*)\s*=\s*(["'])(.*?)\2/g)) {
    if (bound[3] !== DRAWING_NAMESPACE) continue;
    const prefix = bound[1]!.replace(/[.]/g, "\\.");
    if (new RegExp(`(?:^|\\s)${prefix}:version\\s*=\\s*(["'])\\s*\\d+\\s*\\1`).test(attributes)) return true;
  }
  return false;
}

/// Se la superficie montata è l'editor dei disegni: della famiglia della
/// tela, con la modalità per disegnare e il cambio di misura delle schede.
/// L'editor del sorgente, col componente dei disegni spento, non lo è.
function drawsInCard(surface: EditorSurface | null | undefined): surface is EditorSurface & { setFullPage(full: boolean): void } {
  return surface != null && surface.family === "canvas" && surface.modes.some((mode) => mode.id === "draw") && typeof surface.setFullPage === "function";
}

export function drawingCardRenderer(port: ImageCardPort): CardRenderer {
  return {
    kinds: ["drawing"],
    mount: (node, host, mode, context) => new DrawingCard(port, node, host, mode, context),
  };
}

/// Che cosa la scheda sa del file: non ancora letto, disegno di Fub, o no.
type Known = "unknown" | "drawing" | "other";

class DrawingCard implements CardView {
  readonly #context: CardContext;
  readonly #root: HTMLElement;
  readonly #picture: CardView;
  #mode: CardMode;
  #known: Known = "unknown";
  /// Chi aspetta di sapere se è un disegno (`edit()` prima della lettura).
  #waiting: Array<() => void> = [];
  /// L'ultima lettura è fallita: `edit()` non aspetta finché non ne parte una nuova.
  #readFailed = false;
  /// Cresce a ogni lettura avviata: un esito vecchio non tocca la lettura nuova.
  #readGen = 0;
  #destroyed = false;
  readonly #slot: WritingSlot;

  constructor(port: ImageCardPort, node: CanvasNode, host: HTMLElement, mode: CardMode, context: CardContext) {
    this.#context = context;
    this.#mode = mode;
    this.#root = document.createElement("div");
    this.#root.className = "canvas-card-drawing";
    this.#root.dataset.cardKind = "drawing";
    host.append(this.#root);
    this.#slot = new WritingSlot(context, {
      what: "note: il disegno",
      // Col componente dei disegni spento la porta dà un altro editor: la
      // scheda resta il disegno fermo.
      accepts: (editor) => drawsInCard(editor.surface?.()),
      shown: () => {
        this.#root.dataset.cardState = "editing";
        this.resize();
      },
      // Il disegno fermo lo rilegge la scheda d'immagine, dal salvataggio.
      back: () => {
        delete this.#root.dataset.cardState;
      },
    });
    // La lettura della scheda d'immagine dice anche se è un disegno di Fub.
    const reading: ImageCardPort = {
      ...port,
      read: async (path) => {
        const mine = ++this.#readGen;
        this.#readFailed = false;
        try {
          const read: ImageCardRead | null = await port.read(path);
          if (mine === this.#readGen && !this.#destroyed) {
            this.#learn(read === null ? "other" : isFubDrawing(read.bytes) ? "drawing" : "other");
          }
          return read;
        } catch (error) {
          if (mine === this.#readGen) {
            this.#readFailed = true;
            this.#wake();
          }
          throw error;
        }
      },
    };
    this.#picture = imageCardRenderer(reading).mount(node, this.#root, mode, context);
    context.lifetime.add(() => this.destroy());
  }

  #learn(known: Known): void {
    this.#known = known;
    this.#root.dataset.cardDrawing = known === "drawing" ? "fub" : "foreign";
    this.#wake();
  }

  #wake(): void {
    const waiting = this.#waiting;
    this.#waiting = [];
    if (this.#destroyed) return;
    for (const wake of waiting) wake();
  }

  setMode(mode: CardMode): void {
    if (this.#destroyed || mode === this.#mode) return;
    this.#mode = mode;
    // Una scheda ferma non disegna: ciò che l'editor tiene va alla sessione.
    if (mode !== "live") this.#slot.stop();
    this.#picture.setMode(mode);
  }

  resize(): void {
    if (this.#destroyed) return;
    this.#picture.resize?.();
    const surface = this.#slot.editor?.surface?.();
    if (drawsInCard(surface)) surface.setFullPage(this.#context.fullPage?.() === true);
  }

  contentAspect(): number | null {
    return this.#picture.contentAspect?.() ?? null;
  }

  leave(): void {
    this.#slot.leave();
  }

  edit(): boolean {
    if (this.#slot.active) return true;
    const editors = this.#context.editors;
    if (this.#destroyed || this.#slot.leaving || this.#mode !== "live" || !editors) return false;
    if (this.#known === "other") return false;
    const writer = document.createElement("div");
    writer.className = "canvas-card-drawing-editor";
    const known = this.#known === "unknown" && !this.#readFailed
      ? new Promise<void>((wake) => this.#waiting.push(wake))
      : Promise.resolve();
    // Un SVG qualunque resta l'immagine che è.
    const when = known.then(() => this.#known === "drawing");
    this.#slot.start(editors, { writer, into: this.#root, compact: true, when });
    return true;
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#slot.destroy();
    this.#waiting = [];
    this.#picture.destroy();
    this.#root.remove();
  }
}
