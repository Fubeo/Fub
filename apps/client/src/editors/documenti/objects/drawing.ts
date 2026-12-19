// Un disegno di Fub aperto sopra la pagina (T26): lo stesso editore e la stessa cornice dell'editor dei
// documenti di prima (`rich/drawing.ts`, ADR 0226). «Fine» o Esc scrivono il disegno cambiato in un passo
// di annullamento, col PNG per chi non legge l'SVG: lo disegna il browser, il motore non sa farlo.
//
// Niente si perde in silenzio: un disegno tolto nel frattempo rientra come disegno nuovo, e si dice; se
// il documento non accetta nemmeno quello, l'editor resta aperto.
import { t } from "../../../i18n/strings";
import { textButton } from "../../../kit/button";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { BLANK_PNG, blankDrawingSvg, browserPng, drawingSize, EDITOR_MIN_PX } from "../../rich/drawing-svg";
import type { RichDrawingEditor } from "../../rich/drawing";
import type { DxPartContext } from "../context";
import { DocWorkerCallError } from "../engine/client";
import type { DocObject, DocPos } from "../engine/protocol";

export interface DrawingDeps {
  readonly notify: (message: string, tone?: "info" | "guasto") => void;
  /** Il PNG di un SVG, in base64; `null` se il browser non lo disegna. */
  readonly rasterize?: (svg: string) => Promise<string | null>;
  readonly openEditor?: (host: HTMLElement, svg: string, life: Lifetime) => Promise<RichDrawingEditor>;
  /** Il disegno è entrato nel documento, a questo posto. */
  readonly placed: () => void;
}

interface Session {
  readonly of: { readonly pos: DocPos; readonly svg: string };
  readonly host: HTMLElement;
  readonly life: Lifetime;
  /** Il disegno com'era quando si è aperto. */
  before: string;
  editor: RichDrawingEditor | null;
  saving: Promise<void> | null;
}

export interface DrawingEditor {
  open(object: DocObject): Promise<boolean>;
  /** Un disegno vuoto dove sta il cursore, subito aperto. */
  create(): Promise<void>;
  finish(): Promise<void>;
  isOpen(): boolean;
  /** Se l'elemento sta nell'editor aperto: i suoi tasti non sono del documento. */
  holds(target: EventTarget | null): boolean;
  dispose(): void;
}

export function createDrawing(ctx: DxPartContext, deps: DrawingDeps): DrawingEditor {
  let session: Session | null = null;
  let dead = false;
  const png = async (svg: string): Promise<string> => (await (deps.rasterize ?? browserPng)(svg).catch(() => null)) ?? BLANK_PNG;
  const openEditor = deps.openEditor ?? (async (host, svg, life) => (await import("../../rich/drawing-editor")).openDrawingEditor(host, svg, life));

  const close = (which: Session): void => {
    if (session !== which) return;
    session = null;
    const focused = which.host.contains(document.activeElement);
    which.life.close();
    if (focused && !dead) ctx.layers.ime.focus({ preventScroll: true });
  };

  /** Sopra l'oggetto, alla sua misura o almeno a quella dove l'editor sta, e sempre in vista. */
  const place = (host: HTMLElement, object: DocObject): void => {
    const view = ctx.pane.view();
    const body = ctx.layers.chrome;
    const stage = ctx.layers.stage.getBoundingClientRect();
    const frame = body.getBoundingClientRect();
    const w = Math.min(Math.max(EDITOR_MIN_PX.w, object.w * view.u), body.clientWidth || Infinity);
    const h = Math.min(Math.max(EDITOR_MIN_PX.h, object.h * view.u), body.clientHeight || Infinity);
    const x = stage.left - frame.left + object.x * view.u;
    const y = stage.top - frame.top + ((view.tops[object.page] ?? 0) + object.y) * view.u;
    host.style.width = `${w}px`;
    host.style.height = `${h}px`;
    host.style.left = `${Math.max(0, Math.min(x, body.clientWidth - w))}px`;
    host.style.top = `${Math.max(0, Math.min(y, body.clientHeight - h))}px`;
  };

  const toggleLarge = (): void => {
    if (!session) return;
    const grown = session.host.classList.toggle("rich-drawing-large");
    const grow = session.host.querySelector<HTMLElement>(".rich-drawing-grow");
    if (grow?.lastChild) grow.lastChild.textContent = t(grown ? "rich.drawing.small" : "rich.drawing.large");
    session.editor?.fit();
  };

  const write = async (which: Session, svg: string): Promise<void> => {
    // Il PNG si prepara nella fila dei comandi: un tasto premuto intanto non passa avanti al disegno.
    const drawn = png(svg);
    try {
      await ctx.doc.setDrawing(drawn.then((data) => ({ of: which.of, svg, png: data })));
    } catch (error) {
      if (!(error instanceof DocWorkerCallError) || error.code !== "failed") throw error;
      const size = drawingSize(svg);
      await ctx.doc.setDrawing({ svg, png: await drawn, ...(size ?? {}) });
      deps.notify(t("rich.drawing.copied"));
    }
  };

  const finish = async (): Promise<void> => {
    const which = session;
    if (!which) return;
    if (which.saving) return which.saving;
    const svg = which.editor?.text() ?? which.before;
    if (svg === which.before) return close(which);
    which.host.setAttribute("aria-busy", "true");
    which.saving = write(which, svg).then(
      () => {
        close(which);
        if (!dead) deps.placed();
      },
      (error: unknown) => {
        which.saving = null;
        which.host.removeAttribute("aria-busy");
        console.warn("documenti: il disegno non è entrato", error);
        deps.notify(t("rich.drawing.refused"), "guasto");
        // Esc ha già tolto il suo livello: torna, perché l'editor è ancora aperto.
        if (session === which) layer(which);
      },
    );
    return which.saving;
  };

  /** Esc, quando l'editor dei disegni non l'ha usato per sé, vale «Fine». */
  const layer = (which: Session): void => {
    which.life.add(ctx.keys.push({ close: () => void finish() }));
  };

  const open = async (object: DocObject): Promise<boolean> => {
    if (object.svg === null || dead) return false;
    await finish();
    if (session || dead) return false;
    const bytes = await ctx.doc.media(object.svg).catch(() => null);
    if (session || dead) return false;
    if (!bytes) {
      deps.notify(t("rich.drawing.unopenable"), "guasto");
      return false;
    }
    const svg = new TextDecoder().decode(bytes);
    const life = openLifetime();
    const host = document.createElement("div");
    host.className = "rich-drawing-editor";
    host.setAttribute("role", "dialog");
    host.setAttribute("aria-label", t("rich.drawing.editing"));
    const bar = document.createElement("div");
    bar.className = "rich-drawing-bar";
    const title = document.createElement("span");
    title.className = "rich-drawing-title";
    title.textContent = t("rich.drawing.editing");
    const large = textButton({ label: t("rich.drawing.large"), onPress: toggleLarge, lifetime: life });
    large.classList.add("rich-drawing-grow");
    const done = textButton({ label: t("rich.drawing.done"), kind: "primary", onPress: () => void finish(), lifetime: life });
    bar.append(title, large, done);
    const board = document.createElement("div");
    board.className = "rich-drawing-stage";
    host.append(bar, board);
    place(host, object);
    ctx.layers.chrome.append(host);
    life.add(() => host.remove());
    const mine: Session = { of: { pos: object.pos, svg: object.svg }, host, life, before: svg, editor: null, saving: null };
    session = mine;
    layer(mine);
    try {
      const editor = await openEditor(board, svg, life);
      if (session !== mine) return false;
      mine.editor = editor;
      mine.before = editor.text();
      editor.focus();
      return true;
    } catch (error) {
      console.warn("documenti: il disegno non si apre", error);
      close(mine);
      if (!dead) deps.notify(t("rich.drawing.unopenable"), "guasto");
      return false;
    }
  };

  return {
    open,
    async create() {
      await finish();
      if (session || dead) return;
      const svg = blankDrawingSvg();
      const size = drawingSize(svg);
      try {
        const { result } = await ctx.doc.setDrawing(png(svg).then((data) => ({ svg, png: data, ...(size ?? {}) })));
        deps.placed();
        const { objects } = await ctx.doc.objects({ pos: [(result as { readonly pos: DocPos }).pos] });
        if (objects[0]) await open(objects[0]);
      } catch (error) {
        console.warn("documenti: il disegno nuovo non è entrato", error);
        deps.notify(t("rich.drawing.refused"), "guasto");
      }
    },
    finish,
    isOpen: () => session !== null,
    holds: (target) => session !== null && target instanceof Node && session.host.contains(target),
    dispose() {
      // Il riquadro che si chiude col disegno aperto lo scrive: la sessione salva dopo.
      void finish();
      dead = true;
      if (session && !session.saving) close(session);
      else if (session) {
        session.host.remove();
      }
    },
  };
}
