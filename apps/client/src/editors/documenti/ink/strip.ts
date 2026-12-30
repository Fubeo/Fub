// L'astuccio del documento (`dxkMake`, `dxkPaint`, `dxkTool`, `dxkClick`,
// `dxkKey`, `dxkShow` di `PLAN-ui/src/docx-bar.js` 18-105): lo stesso del PDF
// (`kit/pen-case/`), senza le famiglie della mano e delle forme. C'è con la
// sezione Disegna, fuori dalla Lettura e nei file che si possono cambiare;
// aprendo riprende l'ultimo attrezzo (la penna la prima volta), chiudendo lo
// posa. Il lato, la penna, i colori e gli spessori sono la mano di tutta
// l'app (`PDF_HAND`): una penna scelta qui si ritrova nel PDF. Le penne
// salvate sono le stesse del PDF e della lavagna (`pdf/saved-pens.ts`).
import { mountPenCase, type PenCaseHandle, type PenCaseTool } from "../../../kit/pen-case";
import { ofNight } from "../../../kit/office-bar";
import { onLanguage } from "../../../i18n/strings";
import { penCaseText } from "../../../ui/astuccio-testi";
import { openLifetime } from "../../../ui/lifetime";
import { loadPdfHand, notifyHandChange, onHandChange, PDF_HAND, setHandSide, type PdfToolStyle } from "../../pdf/hand";
import { saveHandPen, savedForHand, unsavePen, useSavedPen, type PenGroup } from "../../pdf/saved-pens";
import { readSavedPens } from "../../../state/saved-pens";
import { DX_ATTR } from "../attrs";
import type { Disposer, DxPartContext, DxStateValue } from "../context";
import type { InkEngineState } from "./engine-state";
import { docInkText } from "./strings";

/**
 * Gli attrezzi che questa parte tiene in mano (`state.tool`). Il lazo prende i segni (`lasso.ts`); quello
 * degli oggetti (`DX_LASSO_TOOL`, Alt e trascinare) è un altro attrezzo, della parte degli oggetti.
 */
export type InkTool = "pen" | "hi" | "eraser" | "lasso";

export function isInkTool(tool: string | null): tool is InkTool {
  return tool === "pen" || tool === "hi" || tool === "eraser" || tool === "lasso";
}

/** L'attrezzo dell'astuccio per `state.tool`. */
export function caseTool(tool: string | null): PenCaseTool {
  return isInkTool(tool) ? tool : "select";
}

/** I tasti dell'astuccio (`DXK_TOOLS`): V, P, Maiusc P, E, Maiusc V. */
export function keyTool(key: string, shift: boolean): PenCaseTool | null {
  const k = key.toLowerCase();
  if (k === "v") return shift ? "lasso" : "select";
  if (k === "p") return shift ? "hi" : "pen";
  if (k === "e" && !shift) return "eraser";
  return null;
}

/** L'inchiostro sulla carta di adesso: di notte la penna scura schiarisce (`ofNight`), l'evidenziatore no. */
export function inkTint(state: Pick<DxStateValue, "ink">, color: string): string {
  return state.ink === "dark" ? ofNight(color) : color;
}

export interface Strip {
  readonly handle: PenCaseHandle;
  visible(): boolean;
}

export function mountStrip(ctx: DxPartContext, engine: InkEngineState): { strip: Strip; dispose: Disposer } {
  const { root, chrome, ime } = ctx.layers;
  const life = openLifetime();
  void loadPdfHand();
  let last: PenCaseTool = "pen";
  let shown = false;
  let escLayer: Disposer | null = null;

  const take = (tool: PenCaseTool): void => {
    if (tool === "select") {
      last = "select";
      ctx.state.set({ tool: null });
      ime.focus({ preventScroll: true });
      return;
    }
    if (isInkTool(tool)) ctx.state.set({ tool });
  };
  const styleOf = (): PdfToolStyle | null => {
    const tool = ctx.state.get().tool;
    return tool === "pen" ? PDF_HAND.style.pen : tool === "hi" ? PDF_HAND.style.hi : null;
  };

  const groupOf = (): PenGroup => {
    const tool = ctx.state.get().tool;
    return tool === "pen" || tool === "hi" ? tool : null;
  };

  const text = () => {
    const kit = penCaseText();
    return { ...kit, toolbar: docInkText("toolbar"), tools: { ...kit.tools, eraser: docInkText("eraser") } };
  };

  const handle = mountPenCase({
    stage: chrome,
    families: false,
    text: text(),
    read: () => {
      const state = ctx.state.get();
      const tool = caseTool(state.tool);
      const group = groupOf();
      const style = styleOf();
      const now = engine.get();
      return {
        tool,
        nav: PDF_HAND.nav,
        shape: PDF_HAND.shape,
        side: PDF_HAND.side,
        penKind: PDF_HAND.penKind,
        color: style?.c ?? null,
        width: style?.s ?? null,
        group,
        canUndo: now?.undo ?? false,
        canRedo: now?.redo ?? false,
        writable: !state.readonly,
        trace: { pen: inkTint(state, PDF_HAND.style.pen.c), hi: PDF_HAND.style.hi.c },
        saved: savedForHand((color) => inkTint(state, color), group),
      };
    },
    onTool: take,
    onSide: (side) => {
      setHandSide(side);
      if (shown) {
        root.dataset[DX_ATTR.dxk] = side;
        ctx.state.set({ dock: side });
      }
    },
    onPenKind: (pen) => {
      PDF_HAND.penKind = pen;
      notifyHandChange();
    },
    onColor: (color) => {
      const style = styleOf();
      if (!style) return;
      style.c = color;
      notifyHandChange();
    },
    onWidth: (width) => {
      const style = styleOf();
      if (!style) return;
      style.s = width;
      notifyHandChange();
    },
    onUndo: () => void ctx.doc.undo(-1).catch(() => {}),
    onRedo: () => void ctx.doc.undo(1).catch(() => {}),
    onUseSaved: (index) => useSavedPen(index, (tool) => {
      take(tool);
      notifyHandChange();
    }),
    onSave: () => saveHandPen(groupOf()),
    onUnsave: unsavePen,
    life,
  });
  handle.element.classList.add("dxk");
  life.add(onLanguage(() => handle.setText(text())));
  // Le penne salvate (anche quelle della lavagna) arrivano dallo stato della vista.
  void readSavedPens().then(() => {
    if (!life.closed) handle.paint();
  });

  const popOpen = (): boolean => chrome.querySelector(".pdk-pop") !== null;
  // Esc: chiude il riquadro dell'astuccio, se no posa l'attrezzo e si torna a scrivere.
  // Lo strato c'è finché un attrezzo di questa parte è in mano; i segni presi col lazo ne hanno uno sopra.
  const pushEsc = (): void => {
    escLayer = ctx.keys.push({
      close: () => {
        escLayer = null;
        if (popOpen()) {
          handle.closePop();
          pushEsc();
        } else take("select");
      },
    });
  };
  const syncEsc = (): void => {
    const want = shown && isInkTool(ctx.state.get().tool);
    if (want && escLayer === null) pushEsc();
    else if (!want && escLayer !== null) {
      escLayer();
      escLayer = null;
    }
  };
  const syncTool = (tool: string | null): void => {
    const now = root.dataset[DX_ATTR.tool];
    if (isInkTool(tool)) root.dataset[DX_ATTR.tool] = tool;
    else if (isInkTool(now ?? null)) delete root.dataset[DX_ATTR.tool];
  };

  const wanted = (s: DxStateValue): boolean => s.tab === "draw" && s.mode !== "lettura" && !s.readonly && !s.broken;
  const show = (on: boolean): void => {
    if (on === shown) return;
    shown = on;
    handle.show(on);
    if (on) {
      root.dataset[DX_ATTR.dxk] = PDF_HAND.side;
      take(last);
      ctx.state.set({ dock: PDF_HAND.side });
      // Il fuoco va al foglio, dove valgono V P E; resta dov'è se è già nel riquadro (le schede del vassoio).
      const active = document.activeElement;
      if (!root.contains(active) || active === ime) ctx.pane.scroller.focus({ preventScroll: true });
    } else {
      delete root.dataset[DX_ATTR.dxk];
      const tool = ctx.state.get().tool;
      ctx.state.set({ dock: null, ...(tool !== null ? { tool: null } : {}) });
    }
    syncEsc();
  };

  life.add(ctx.state.subscribe((state, before) => {
    if (state.tool !== before.tool) {
      syncTool(state.tool);
      if (shown) last = caseTool(state.tool);
    }
    show(wanted(state));
    syncEsc();
    if (state.tool !== before.tool || state.ink !== before.ink || state.readonly !== before.readonly) handle.paint();
  }));
  life.add(onHandChange(() => {
    if (shown && root.dataset[DX_ATTR.dxk] !== PDF_HAND.side) {
      root.dataset[DX_ATTR.dxk] = PDF_HAND.side;
      ctx.state.set({ dock: PDF_HAND.side });
    }
    handle.paint();
  }));
  life.add(engine.subscribe(() => handle.paint()));

  // I tasti valgono senza Ctrl, Alt e Cmd, fuori dai campi e dai riquadri; nel campo nascosto della
  // tastiera solo con un attrezzo in mano, perché lì senza attrezzo si scrive (`dxkKey`). Si guardano
  // in cattura, prima che il campo li scriva.
  life.listen(root, "keydown", (event: KeyboardEvent) => {
    if (!shown || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("input, select, [contenteditable='true'], .pdk-pop, .of-pop, .ink-sel")) return;
    if (target instanceof HTMLTextAreaElement && (target !== ime || ctx.state.get().tool === null)) return;
    const tool = keyTool(event.key, event.shiftKey);
    if (tool === null) return;
    event.preventDefault();
    event.stopPropagation();
    take(tool);
  }, { capture: true });

  show(wanted(ctx.state.get()));
  syncTool(ctx.state.get().tool);

  return {
    strip: { handle, visible: () => shown },
    dispose: () => {
      escLayer?.();
      escLayer = null;
      if (shown) {
        delete root.dataset[DX_ATTR.dxk];
        if (isInkTool(root.dataset[DX_ATTR.tool] ?? null)) delete root.dataset[DX_ATTR.tool];
      }
      life.close();
      handle.element.remove();
    },
  };
}
