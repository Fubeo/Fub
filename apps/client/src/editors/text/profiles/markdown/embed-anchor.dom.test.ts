// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { EMBED_ARRIVAL } from "./reading-anchor";
import { embedAnchor } from "./embed-anchor";

class EmbedWidget extends WidgetType {
  constructor(readonly height: number) {
    super();
  }
  get estimatedHeight(): number {
    return this.height;
  }
  eq(other: EmbedWidget): boolean {
    return other.height === this.height;
  }
  toDOM(): HTMLElement {
    const el = document.createElement("div");
    el.className = "test-embed";
    el.style.height = `${this.height}px`;
    return el;
  }
}

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function mountWithHeights(embedHeight = 100): {
  view: EditorView;
  setHeight: (h: number) => void;
  scrollAndUpdate: (top: number) => void;
} {
  let currentHeight = embedHeight;
  let scrollTop = 0;
  const doc = "Titolo\n\nEmbed\n\nParagrafo uno\n\nParagrafo due\n\nParagrafo tre";
  const deco = EditorView.decorations.of(
    Decoration.set([
      Decoration.replace({ widget: new EmbedWidget(currentHeight), block: true }).range(8, 13),
    ]),
  );
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc, extensions: [deco, embedAnchor] }),
  });
  views.push(view);

  const boxRect = (top: number, height: number) =>
    ({ top, bottom: top + height, left: 0, right: 600, width: 600, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

  Object.defineProperty(view.scrollDOM, "clientHeight", { configurable: true, get: () => 400 });
  Object.defineProperty(view.scrollDOM, "scrollHeight", { configurable: true, get: () => 2000 });
  Object.defineProperty(view.scrollDOM, "scrollTop", {
    configurable: true,
    get: () => scrollTop,
    set: (next: number) => {
      scrollTop = Math.max(0, next);
    },
  });
  view.scrollDOM.getBoundingClientRect = () => boxRect(100, 400);
  view.contentDOM.getBoundingClientRect = () => boxRect(100 - scrollTop, 2000);
  vi.spyOn(view, "documentTop", "get").mockImplementation(() => 100 - scrollTop);
  vi.spyOn(view, "lineBlockAt").mockImplementation((pos: number) => {
    if (pos <= 7) return { from: 0, to: 6, length: 6, top: 0, height: 20, bottom: 20 } as never;
    if (pos <= 13) return { from: 8, to: 13, length: 5, top: 40, height: currentHeight, bottom: 40 + currentHeight } as never;
    return {
      from: 15,
      to: doc.length,
      length: doc.length - 15,
      top: 40 + currentHeight + 20,
      height: 400,
      bottom: 40 + currentHeight + 420,
    } as never;
  });
  vi.spyOn(view, "lineBlockAtHeight").mockImplementation(() => ({
    from: 8,
    to: 13,
    length: 5,
    top: 40,
    height: currentHeight,
    bottom: 40 + currentHeight,
  }) as never);

  // Stabilizza le misure interne di CodeMirror prima che arrivino gli incorporati.
  const flushMeasure = () => {
    (view as unknown as { measure: (force?: boolean) => void }).measure(true);
  };
  flushMeasure();

  const plugin = (view as unknown as { plugins: { value: { update: (u: unknown) => void } }[] }).plugins.find(
    (entry) => entry.value && typeof entry.value.update === "function",
  )!.value;

  return {
    view,
    setHeight(next: number) {
      currentHeight = next;
      const widget = view.contentDOM.querySelector<HTMLElement>(".test-embed");
      if (widget) widget.style.height = `${next}px`;
      plugin.update({
        docChanged: false,
        transactions: [],
        heightChanged: true,
        geometryChanged: true,
        viewportChanged: false,
      });
      flushMeasure();
    },
    scrollAndUpdate(next: number) {
      scrollTop = next;
      plugin.update({
        docChanged: false,
        transactions: [],
        heightChanged: false,
        geometryChanged: false,
        viewportChanged: true,
      });
      flushMeasure();
    },
  };
}

describe("ancora di lettura durante gli arrivi in Scrittura", () => {
  it("non annulla uno scorrimento del chiamante o del browser mentre l'incorporato è in finestra", () => {
    const { view, scrollAndUpdate, setHeight } = mountWithHeights(100);
    const widget = view.contentDOM.querySelector<HTMLElement>(".test-embed")!;
    const req = vi.spyOn(view, "requestMeasure");
    widget.dispatchEvent(new CustomEvent(EMBED_ARRIVAL, { bubbles: true }));

    scrollAndUpdate(650);
    expect(req.mock.calls.filter((call) => call.length > 0)).toEqual([]);
    expect(view.scrollDOM.scrollTop).toBe(650);

    // Dopo lo scorrimento la tutela si è fermata: un cambio successivo non riporta su.
    setHeight(240);
    expect(req.mock.calls.filter((call) => call.length > 0)).toEqual([]);
    expect(view.scrollDOM.scrollTop).toBe(650);
  });

  it("compensa il salto quando cresce l'incorporato sopra la riga letta senza scorrimenti esterni", () => {
    const { view, setHeight } = mountWithHeights(100);
    const widget = view.contentDOM.querySelector<HTMLElement>(".test-embed")!;
    widget.dispatchEvent(new CustomEvent(EMBED_ARRIVAL, { bubbles: true }));

    setHeight(240);
    expect(view.scrollDOM.scrollTop).toBe(140);
  });
});
