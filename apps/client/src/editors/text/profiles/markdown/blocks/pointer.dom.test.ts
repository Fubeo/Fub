// @vitest-environment happy-dom
//
// Dove stanno il «+» e la maniglia: col mouse sul blocco sotto il puntatore,
// al tocco sul blocco del cursore. Prima stavano in `blocks.dom.test.ts`.
import { afterEach, describe, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { history } from "@codemirror/commands";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { livePreview } from "../livepreview";
import { liveReveal } from "../../../live-reveal";
import { blockIdMarks } from "../block-id";
import { blocksMode } from "./index";
import { handlesView } from "./handles";
import { blockModel } from "./model";
import { parsedView } from "../test-support";

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mount(doc: string, anchor = 0): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc,
      selection: { anchor },
      extensions: [
        history(),
        markdown({ base: markdownGrammar }),
        livePreview({ openWikilink() {}, searchTag() {} }),
        Prec.highest(liveReveal.of("mai")),
        blockIdMarks,
        blocksMode({ page: () => "Nota", notify: vi.fn() }),
      ],
    }),
  });
  parsedView(view);
  views.push(view);
  return view;
}

/// Righe alte 20 px, dove happy-dom non misura niente.
function rowsOf20(view: EditorView): void {
  vi.spyOn(view, "lineBlockAt").mockImplementation((pos: number) => {
    const top = (view.state.doc.lineAt(pos).number - 1) * 20;
    return { from: 0, to: 0, top, bottom: top + 20, height: 20, type: 0, widget: null, widgetLineBreaks: 0 } as ReturnType<EditorView["lineBlockAt"]>;
  });
}

// La regola al tocco (T26a, E18 «Al tocco»): senza un puntatore che passi
// sopra le cose, il «+» e la maniglia stanno sul blocco del cursore.
describe("col mouse e al tocco", () => {
  /// Un sistema finto: `pointer` dice se c'è un puntatore (`any-hover`), e
  /// `connect` lo cambia come un mouse collegato o staccato.
  function screen(pointer: boolean) {
    const listeners = new Set<() => void>();
    const query = {
      get matches() {
        return pointer;
      },
      media: "(any-hover: hover)",
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    };
    const other = (media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal("matchMedia", (media: string) => (media === "(any-hover: hover)" ? query : other(media)));
    return {
      connect(next: boolean) {
        pointer = next;
        for (const listener of [...listeners]) listener();
      },
      listeners,
    };
  }
  afterEach(() => vi.unstubAllGlobals());

  /// Il testo del blocco che le maniglie servono adesso.
  const served = (view: EditorView): string | null => {
    const index = view.plugin(handlesView)!.current();
    if (index < 0) return null;
    const block = view.state.field(blockModel).blocks[index]!;
    return view.state.sliceDoc(block.from, block.to);
  };
  const keyOfText = (view: EditorView, text: string) => {
    const block = view.state.field(blockModel).blocks.find((each) => view.state.sliceDoc(each.from, each.to) === text)!;
    return { from: block.from, depth: block.depth };
  };

  it("la maniglia segue il cursore, e il passaggio non la sposta", () => {
    screen(false);
    const view = mount("Uno\n\nDue\n\nTre", 1);
    view.focus();
    const handles = view.plugin(handlesView)!;
    expect(view.dom.classList.contains("cm-fub-blocks-touch")).toBe(true);
    expect(handles.hoverable).toBe(false);
    expect(served(view)).toBe("Uno");
    view.dispatch({ selection: { anchor: 6 } });
    expect(served(view)).toBe("Due");
    // Dopo un tocco il sistema manda anche gli eventi del mouse: un blocco
    // «sotto il puntatore» non porta via la maniglia dal cursore.
    handles.hovered = keyOfText(view, "Tre");
    expect(served(view)).toBe("Due");
    // Senza il fuoco (il dito è andato altrove) non c'è.
    view.contentDOM.blur();
    expect(served(view)).toBeNull();
  });

  // UX-614, come il prototipo (`showGutter` solo dal `mousemove`): col mouse
  // la maniglia del blocco col cursore non si vede; compare, accesa, sul
  // blocco sotto il puntatore, e uscito il puntatore torna spenta.
  it("col mouse la maniglia va dove passa il puntatore, non resta sul blocco del cursore (UX-614)", () => {
    screen(true);
    const view = mount("Uno\n\nDue\n\nTre", 1);
    view.focus();
    // Righe alte 20 px: il punto `y` cade sulla riga `y / 20`.
    const lineAtY = (y: number) => view.state.doc.line(Math.min(view.state.doc.lines, Math.floor(y / 20) + 1));
    vi.spyOn(view, "posAtCoords").mockImplementation(((coords: { x: number; y: number }) => lineAtY(coords.y).from + 1) as EditorView["posAtCoords"]);
    vi.spyOn(view, "coordsAtPos").mockImplementation((pos: number) => {
      const top = (view.state.doc.lineAt(pos).number - 1) * 20;
      return { left: 100, right: 101, top, bottom: top + 20 };
    });
    rowsOf20(view);
    const root = view.dom.querySelector<HTMLElement>(".cm-fub-block-handles")!;
    const grip = root.querySelector<HTMLElement>(".cm-fub-block-grip")!;
    const settle = () => (view as unknown as { measure(): void }).measure();
    settle();
    // Il cursore su «Uno», il puntatore altrove: le maniglie ci sono ma spente
    // (`data-active` falso: il CSS le tiene a opacità 0).
    expect(served(view)).toBe("Uno");
    expect(root.dataset.active).toBe("false");
    // Il mouse passa su «Tre» (riga 5): la maniglia va lì, accesa.
    view.scrollDOM.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 120, clientY: 4 * 20 + 5 }));
    settle();
    expect(served(view)).toBe("Tre");
    expect(root.dataset.active).toBe("true");
    expect(grip.getAttribute("aria-label")).toContain("Tre");
    // Poi su «Due»: la segue.
    view.scrollDOM.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 120, clientY: 2 * 20 + 5 }));
    settle();
    expect(served(view)).toBe("Due");
    expect(root.dataset.active).toBe("true");
    // Uscito il puntatore, torna al cursore ma spenta.
    view.scrollDOM.dispatchEvent(new MouseEvent("mouseleave"));
    settle();
    expect(served(view)).toBe("Uno");
    expect(root.dataset.active).toBe("false");
  });

  it("col puntatore vale il puntatore, anche se arriva a nota aperta", () => {
    const system = screen(false);
    const view = mount("Uno\n\nDue\n\nTre", 1);
    view.focus();
    const handles = view.plugin(handlesView)!;
    // Un tablet a cui si collega un mouse: la regola cambia subito.
    system.connect(true);
    expect(view.dom.classList.contains("cm-fub-blocks-touch")).toBe(false);
    expect(handles.hoverable).toBe(true);
    handles.hovered = keyOfText(view, "Tre");
    expect(served(view)).toBe("Tre");
    // Staccato, si torna al cursore, e il passaggio di prima non conta più.
    system.connect(false);
    expect(view.dom.classList.contains("cm-fub-blocks-touch")).toBe(true);
    expect(handles.hovered).toBeNull();
    expect(served(view)).toBe("Uno");
    // Chiusa la nota, il sistema non ha più nessuno da avvisare.
    view.destroy();
    views.splice(views.indexOf(view), 1);
    expect(system.listeners.size).toBe(0);
  });

  it("il dito tenuto 300 ms prende il blocco, con un colpetto; un movimento prima scorre", () => {
    vi.useFakeTimers();
    try {
      const vibrate = vi.fn(() => true);
      vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { vibrate }));
      screen(false);
      const view = mount("Uno\n\nDue\n\nTre", 1);
      rowsOf20(view);
      const handles = view.plugin(handlesView)!;
      handles.shown = keyOfText(view, "Uno");
      const grip = view.dom.querySelector<HTMLElement>(".cm-fub-block-grip")!;
      const finger = (type: string, y: number) =>
        grip.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 7, pointerType: "touch", clientX: 0, clientY: y }));
      // Il dito si muove prima dei 300 ms: è uno scorrimento, il gesto non parte.
      finger("pointerdown", 10);
      vi.advanceTimersByTime(100);
      finger("pointermove", 30);
      vi.advanceTimersByTime(400);
      expect(handles.drag).toBeNull();
      expect(view.scrollDOM.querySelector(".cm-fub-block-lift")).toBeNull();
      expect(vibrate).not.toHaveBeenCalled();
      // Tenuto fermo: a 299 ms ancora niente, a 300 il blocco è in mano.
      handles.shown = keyOfText(view, "Uno");
      finger("pointerdown", 10);
      vi.advanceTimersByTime(299);
      expect(handles.drag?.moving).toBe(false);
      vi.advanceTimersByTime(1);
      expect(handles.drag?.moving).toBe(true);
      expect(view.dom.classList.contains("cm-fub-blocks-dragging")).toBe(true);
      expect(vibrate).toHaveBeenCalledTimes(1);
      handles.endDrag(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
