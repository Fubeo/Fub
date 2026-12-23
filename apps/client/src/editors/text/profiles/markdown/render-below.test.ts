// @vitest-environment happy-dom
// La resa sotto la sorgente: resta quella di prima mentre si scrive, si rifà
// quando ci si ferma, e chi la toglie la smonta.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type EditorView, WidgetType } from "@codemirror/view";
import { BelowWidget } from "./render-below";

class Card extends WidgetType {
  static drawn: string[] = [];
  static gone: string[] = [];
  constructor(readonly name: string) { super(); }
  eq(other: Card): boolean { return other.name === this.name; }
  toDOM(): HTMLElement {
    Card.drawn.push(this.name);
    const dom = document.createElement("p");
    dom.textContent = this.name;
    return dom;
  }
  destroy(dom: HTMLElement): void { Card.gone.push(dom.textContent!); }
}

describe("la resa sotto la sorgente", () => {
  const view = { requestMeasure: vi.fn() } as unknown as EditorView;
  beforeEach(() => { vi.useFakeTimers(); Card.drawn = []; Card.gone = []; });
  afterEach(() => { vi.useRealTimers(); });

  it("mentre si scrive resta quella di prima; fermandosi si rifà una volta sola", () => {
    const root = new BelowWidget(new Card("Nota")).toDOM(view);
    for (const name of ["Nota l", "Nota lu", "Nota lunga"]) {
      expect(new BelowWidget(new Card(name)).updateDOM(root, view)).toBe(true);
      vi.advanceTimersByTime(300);
    }
    expect(root.textContent).toBe("Nota");
    vi.advanceTimersByTime(200);
    expect(root.textContent).toBe("Nota lunga");
    expect(Card.drawn).toEqual(["Nota", "Nota lunga"]);
    expect(Card.gone).toEqual(["Nota"]);
  });

  it("tolta prima di rifarsi non disegna più niente", () => {
    const root = new BelowWidget(new Card("Nota")).toDOM(view);
    const next = new BelowWidget(new Card("Altra"));
    next.updateDOM(root, view);
    next.destroy(root);
    vi.advanceTimersByTime(1000);
    expect(Card.drawn).toEqual(["Nota"]);
    expect(Card.gone).toEqual(["Nota"]);
  });
});
