// Integrazione dell'astuccio nella vista PDF: modalità Modifica, mano, zoom lente e scorciatoie (T19).
import { mountPenCase, type PenCaseHandle } from "../../kit/pen-case";
import { penCaseText } from "../../ui/astuccio-testi";
import type { Lifetime } from "../../ui/lifetime";
import type { PdfNoteColorIt } from "./annotations";
import {
  loadPdfHand,
  notifyHandChange,
  onHandChange,
  PDF_HAND,
  setHandSide,
  setHandTool,
  toolStyleGroup,
  type PdfToolId,
} from "./hand";
import type { PdfModeId, PdfViewState } from "./state";
import { tintColor } from "./marks";
import { createToolContext, type PdfToolContext } from "./tools/context";
import { down as eraserDown } from "./tools/eraser";
import { down as inkDown } from "./tools/ink";
import { clearSelection, deleteSelection, disposeSelection, escapeSelection, down as lassoDown } from "./tools/lasso";
import { down as shapesDown } from "./tools/shapes";
import { closeNote, installNoteClicks, leaveNotes, noteIsOpen, down as noteDown } from "./notes";
import { goToPage } from "./pages";
import { zoomTo } from "./zoom";
import { readSavedPens } from "../../state/saved-pens";
import { saveHandPen, savedForHand, unsavePen, useSavedPen } from "./saved-pens";

const HANDLES = new WeakMap<PdfViewState, { penCase: PenCaseHandle; cancelGesture: () => void }>();

function currentColorWidth(): { color: string | null; width: number | null } {
  const g = toolStyleGroup(PDF_HAND.tool);
  if (g === "pen") return { color: PDF_HAND.style.pen.c, width: PDF_HAND.style.pen.s };
  if (g === "hi") return { color: PDF_HAND.style.hi.c, width: PDF_HAND.style.hi.s };
  if (g === "shape") return { color: PDF_HAND.style.shape.c, width: PDF_HAND.style.shape.s };
  if (g === "note") return { color: PDF_HAND.style.note.c, width: null };
  if (g === "cover") return { color: PDF_HAND.style.cover.c, width: null };
  return { color: null, width: null };
}

function handlePan(ctx: PdfToolContext, e: PointerEvent): void {
  const scroll = ctx.state.els.scroll;
  const x0 = e.clientX;
  const y0 = e.clientY;
  const sl0 = scroll.scrollLeft;
  const st0 = scroll.scrollTop;
  ctx.drag(
    e,
    (ev) => {
      scroll.scrollLeft = sl0 - (ev.clientX - x0);
      scroll.scrollTop = st0 - (ev.clientY - y0);
    },
    () => {},
  );
}

/// Quanto ingrandisce un clic della lente; con Alt o Maiusc rimpicciolisce.
const ZOOM_STEP = 1.5;

function handleZoomClick(ctx: PdfToolContext, e: PointerEvent): void {
  const rect = ctx.state.els.scroll.getBoundingClientRect();
  const factor = e.altKey || e.shiftKey ? 1 / ZOOM_STEP : ZOOM_STEP;
  zoomTo(ctx.state, ctx.state.zoom * factor, e.clientX - rect.left, e.clientY - rect.top);
}

/// Annulla o rifà un passo, e se la pagina cambiata non si vede ci va: ciò che
/// cambia si vede cambiare (`pdkHist` del simulatore).
async function stepHistory(state: PdfViewState, step: "undo" | "redo"): Promise<void> {
  const session = state.annotations;
  if (!session) return;
  closeNote(state);
  if (!(await session[step]()) || !state.on) return;
  const page = session.store.changedPage();
  const at = page === null ? undefined : state.layout.pages[page - 1];
  const top = state.els.scroll.scrollTop;
  if (page !== null && at && (at.top + at.height < top + 40 || at.top > top + state.ch - 40)) goToPage(state, page);
}

export function setAstuccioMode(state: PdfViewState, mode: PdfModeId): void {
  const entry = HANDLES.get(state);
  if (!entry) return;
  entry.cancelGesture();
  closeNote(state);
  clearSelection(state);
  entry.penCase.show(mode === "edit");
}

export function wireAstuccio(state: PdfViewState, life: Lifetime): void {
  void loadPdfHand();
  const ctx = createToolContext(state, life);
  let cancelActive: (() => void) | null = null;
  // La vista si chiude: il testo di un foglietto si salva o si dice, la barretta del lazo se ne va.
  life.add(() => {
    leaveNotes(state);
    disposeSelection(state);
  });

  const penCase = mountPenCase({
    stage: state.els.stage,
    text: penCaseText(),
    read: () => {
      const { color, width } = currentColorWidth();
      const store = state.annotations?.store;
      return {
        tool: PDF_HAND.tool,
        nav: PDF_HAND.nav,
        shape: PDF_HAND.shape,
        side: PDF_HAND.side,
        penKind: PDF_HAND.penKind,
        color,
        width,
        group: toolStyleGroup(PDF_HAND.tool),
        canUndo: state.annotations?.canUndo() ?? false,
        canRedo: state.annotations?.canRedo() ?? false,
        writable: store ? store.writable() : true,
        trace: { pen: tintColor(state, PDF_HAND.style.pen.c), hi: PDF_HAND.style.hi.c },
        saved: savedForHand((color) => tintColor(state, color)),
      };
    },
    onTool: (tool) => setHandTool(tool),
    onSide: (side) => setHandSide(side),
    onPenKind: (pen) => {
      PDF_HAND.penKind = pen;
      notifyHandChange();
    },
    onColor: (color) => {
      const g = toolStyleGroup(PDF_HAND.tool);
      if (g === "pen") PDF_HAND.style.pen.c = color;
      else if (g === "hi") PDF_HAND.style.hi.c = color;
      else if (g === "shape") PDF_HAND.style.shape.c = color;
      else if (g === "note") PDF_HAND.style.note.c = color as PdfNoteColorIt;
      else if (g === "cover") PDF_HAND.style.cover.c = color;
      notifyHandChange();
    },
    onWidth: (width) => {
      const g = toolStyleGroup(PDF_HAND.tool);
      if (g === "pen") PDF_HAND.style.pen.s = width;
      else if (g === "hi") PDF_HAND.style.hi.s = width;
      else if (g === "shape") PDF_HAND.style.shape.s = width;
      notifyHandChange();
    },
    onUndo: () => {
      void stepHistory(state, "undo");
    },
    onRedo: () => {
      void stepHistory(state, "redo");
    },
    onUseSaved: (index) => useSavedPen(index),
    onSave: () => saveHandPen(),
    onUnsave: unsavePen,
    life,
  });
  // Le penne salvate (anche quelle della lavagna) arrivano dallo stato della vista.
  void readSavedPens().then(() => {
    if (!life.closed) penCase.paint();
  });

  HANDLES.set(state, {
    penCase,
    cancelGesture: () => {
      cancelActive?.();
      cancelActive = null;
    },
  });

  // Aggiorna l'astuccio quando cambia la mano condivisa o lo store
  life.add(
    onHandChange(() => {
      if (state.els.root.dataset.tool !== PDF_HAND.tool) clearSelection(state);
      state.els.root.dataset.tool = PDF_HAND.tool;
      penCase.paint();
    }),
  );
  life.add(state.onEvent("ann", () => penCase.paint()));
  if (state.annotations) life.add(state.annotations.onHistory(() => penCase.paint()));
  // Di notte il segno sotto la punta schiarisce con l'inchiostro sulla carta.
  life.add(state.onEvent("tone", () => penCase.paint()));

  // Gesti sulle pagine in modalità Modifica
  const onPointerDown = (e: PointerEvent): void => {
    if (state.mode !== "edit" || e.button !== 0 || !e.isPrimary || state.doc.state !== "ready" || ctx.busy()) return;
    // Il gesto è dello strumento: niente selezione del testo né trascinamento
    // nativo, che a metà tratto manderebbero un `pointercancel` (`pdkDown`).
    e.preventDefault();
    state.els.scroll.focus({ preventScroll: true });
    const tool = PDF_HAND.tool;
    // Il dito sposta sempre le pagine, qualunque strumento ci sia in mano: si scrive con la penna o col mouse.
    if (e.pointerType === "touch") {
      handlePan(ctx, e);
      return;
    }
    // Un clic fuori dal foglietto aperto lo chiude; col foglietto in mano
    // non ne posa subito un altro.
    if (noteIsOpen(state) && !(e.target as Element | null)?.closest?.(".pdk-note")) {
      closeNote(state);
      if (tool === "note") return;
    }
    if (tool === "hand") {
      handlePan(ctx, e);
      return;
    }
    if (tool === "zoom") {
      handleZoomClick(ctx, e);
      return;
    }
    const hit = ctx.pageAtEvent(e);
    if (!hit) {
      if (tool === "select" || tool === "lasso") clearSelection(state);
      return;
    }
    if (tool === "pen" || tool === "hi") inkDown(ctx, e, hit);
    else if (tool === "eraser") eraserDown(ctx, e, hit);
    else if (tool === "rect" || tool === "ellipse" || tool === "line" || tool === "arrow" || tool === "cover") shapesDown(ctx, e, hit);
    else if (tool === "lasso" || tool === "select") lassoDown(ctx, e, hit);
    else if (tool === "note") noteDown(ctx, e, hit);
  };
  state.els.scroll.addEventListener("pointerdown", onPointerDown);
  installNoteClicks(state, life);
  life.add(() => state.els.scroll.removeEventListener("pointerdown", onPointerDown));

  // Scorciatoie tastiera in modalità Modifica (`pdkKey`)
  const KEY_TO_TOOL: Readonly<Record<string, PdfToolId>> = {
    v: "select",
    h: "hand",
    z: "zoom",
    p: "pen",
    e: "eraser",
    r: "rect",
    o: "ellipse",
    l: "line",
    n: "note",
    c: "cover",
  };
  const SHIFT_KEY_TO_TOOL: Readonly<Record<string, PdfToolId>> = {
    p: "hi",
    v: "lasso",
    l: "arrow",
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (state.doc.state !== "ready") return;
    if (e.key === "Escape" && noteIsOpen(state)) {
      e.preventDefault();
      e.stopPropagation();
      closeNote(state);
      return;
    }
    if (state.mode !== "edit") return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
      return;
    }
    const low = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && low === "z") {
      e.preventDefault();
      void stepHistory(state, e.shiftKey ? "redo" : "undo");
      return;
    }
    if ((e.ctrlKey || e.metaKey) && low === "y") {
      e.preventDefault();
      void stepHistory(state, "redo");
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape") {
      if (escapeSelection(state)) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      if (deleteSelection(state)) e.preventDefault();
      return;
    }
    const mapped = e.shiftKey ? SHIFT_KEY_TO_TOOL[low] : KEY_TO_TOOL[low];
    if (mapped) {
      e.preventDefault();
      setHandTool(mapped);
    }
  };
  state.els.root.addEventListener("keydown", onKeyDown);
  life.add(() => {
    state.els.root.removeEventListener("keydown", onKeyDown);
    HANDLES.delete(state);
  });

  state.els.root.dataset.tool = PDF_HAND.tool;
  penCase.show(state.mode === "edit");
}
