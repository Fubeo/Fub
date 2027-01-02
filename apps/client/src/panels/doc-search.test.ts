// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Page = {
  items: Array<{
    doc: string;
    snippet: string;
    occurrences: Array<{ span: { start: number; end: number }; revision: string }>;
  }>;
  offset: number;
  total: number;
};

const fixture = vi.hoisted(() => ({
  state: { currentDoc: "old.md" as string | null },
  matching: vi.fn(),
  reveal: vi.fn(),
  find: vi.fn(() => false),
  register: vi.fn(),
  pending: [] as Array<{ resolve: (page: Page) => void }>,
}));

vi.mock("../state/store", () => ({ state: fixture.state }));
vi.mock("../host/query", () => ({ matchingDocuments: fixture.matching }));
vi.mock("../state/document-controller", () => ({ reveal: fixture.reveal, findInFocusedSurface: fixture.find }));
vi.mock("../ui/commands", () => ({ registerShellCommand: fixture.register }));
vi.mock("../ui/a11y", () => ({
  trapFocus: (_root: HTMLElement, _close: () => void) => () => {},
}));
vi.mock("../ui/motion", () => ({
  enterSurface: (_element: HTMLElement) => {},
  exitSurface: (_element: HTMLElement, conceal: () => void) => {
    window.setTimeout(conceal, 600);
  },
}));
vi.mock("../ui/tooltip", () => ({ setTooltip: (element: HTMLElement, text: string) => { element.dataset.hint = text; } }));
vi.mock("../i18n/strings", () => ({
  t: (key: string, args: Record<string, string | number> = {}) =>
    args.count === undefined ? key : `${key}:${args.count}`,
}));

import { closeInDocumentSearch, mountDocSearch, openInDocumentSearch } from "./doc-search";

function page(doc: string, offset: number, snippet: string): Page {
  return {
    items: [{
      doc,
      snippet,
      occurrences: [{ span: { start: offset, end: offset + 1 }, revision: "r1" }],
    }],
    offset: 0,
    total: 1,
  };
}

function box(): HTMLElement {
  return document.querySelector<HTMLElement>("#doc-search .palette-box")!;
}

function input(): HTMLInputElement {
  return box().querySelector<HTMLInputElement>("input")!;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.replaceChildren();
  fixture.state.currentDoc = "old.md";
  fixture.matching.mockReset();
  fixture.matching.mockImplementation(
    () => new Promise<Page>((resolve) => fixture.pending.push({ resolve })),
  );
  fixture.pending.length = 0;
  fixture.reveal.mockReset();
});

afterEach(() => {
  closeInDocumentSearch();
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("ciclo di vita della ricerca nella nota", () => {
  it("annulla il debounce chiuso e riusa un solo albero durante l'uscita", () => {
    openInDocumentSearch();
    input().value = "old query";
    input().dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(179);

    closeInDocumentSearch();
    fixture.state.currentDoc = "new.md";
    openInDocumentSearch();

    expect(box().querySelectorAll("input")).toHaveLength(1);
    expect(box().querySelectorAll("ul")).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(fixture.matching).not.toHaveBeenCalled();
    vi.advanceTimersByTime(599);
    expect(document.getElementById("doc-search")).not.toBeNull();
  });

  it("una ricerca riuscita dopo un errore non ne porta più il suggerimento", async () => {
    openInDocumentSearch();
    fixture.matching.mockRejectedValueOnce(new Error("rotto"));
    input().value = "prima";
    input().dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(180);
    await flush();
    const summary = box().querySelector<HTMLElement>(".docsearch-summary")!;
    expect(summary.textContent).toBe("search.unavailable");
    expect(summary.dataset.hint).toBeTruthy();

    input().value = "seconda";
    input().dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(180);
    fixture.pending[0]!.resolve(page("old.md", 10, "trovata"));
    await flush();
    expect(summary.textContent).not.toBe("search.unavailable");
    expect(summary.dataset.hint).toBe("");
  });

  it("scarta una risposta tardiva e il click di un risultato vecchio", async () => {
    openInDocumentSearch();
    input().value = "first";
    input().dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(180);
    expect(fixture.pending).toHaveLength(1);

    fixture.pending[0]!.resolve(page("old.md", 10, "old result"));
    await flush();
    const oldButton = box().querySelector<HTMLButtonElement>("button.search-result")!;

    input().value = "late old";
    input().dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(180);
    expect(fixture.pending).toHaveLength(2);

    closeInDocumentSearch();
    fixture.state.currentDoc = "new.md";
    openInDocumentSearch();
    input().value = "new query";
    input().dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(180);
    expect(fixture.pending).toHaveLength(3);

    fixture.pending[1]!.resolve(page("old.md", 20, "late old result"));
    await flush();
    expect(input().value).toBe("new query");
    expect(box().querySelector("button.search-result")).toBeNull();

    oldButton.click();
    expect(fixture.reveal).not.toHaveBeenCalled();
    expect(input().value).toBe("new query");

    fixture.pending[2]!.resolve(page("new.md", 30, "new result"));
    await flush();
    expect(box().textContent).toContain("new result");

    // Il punto va al documento cercato, nominato: non al riquadro col fuoco.
    box().querySelector<HTMLButtonElement>("button.search-result")!.click();
    expect(fixture.reveal).toHaveBeenCalledWith("new.md", { span: { start: 30, end: 30 } });
  });
});

describe("Invio nella ricerca nella nota", () => {
  const type = (text: string) => {
    input().value = text;
    input().dispatchEvent(new Event("input"));
  };
  const enter = () => input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));

  it("va al primo risultato del testo che c'è, non a quello del testo di prima", async () => {
    openInDocumentSearch();
    type("prima");
    vi.advanceTimersByTime(180);
    fixture.pending[0]!.resolve(page("old.md", 10, "prima"));
    await flush();

    // Il testo nuovo è ancora in attesa: Invio lo cerca subito e aspetta.
    type("dopo");
    enter();
    await flush();
    expect(fixture.reveal).not.toHaveBeenCalled();
    expect(fixture.pending).toHaveLength(2);
    fixture.pending[1]!.resolve(page("old.md", 40, "dopo"));
    await flush();
    expect(fixture.reveal).toHaveBeenCalledExactlyOnceWith("old.md", { span: { start: 40, end: 40 } });
  });

  it("non porta da nessuna parte se intanto si è riscritto o chiuso", async () => {
    openInDocumentSearch();
    type("prima");
    enter();
    type("dopo");
    vi.advanceTimersByTime(180);
    fixture.pending[0]!.resolve(page("old.md", 10, "prima"));
    fixture.pending[1]!.resolve(page("old.md", 40, "dopo"));
    await flush();
    expect(fixture.reveal).not.toHaveBeenCalled();
    enter();
    closeInDocumentSearch();
    await flush();
    expect(fixture.reveal).not.toHaveBeenCalled();
  });
});

describe("Ctrl+F, una sola barra", () => {
  function command(): () => void {
    fixture.register.mockClear();
    mountDocSearch();
    return fixture.register.mock.calls[0]![0].run;
  }

  it("dove la superficie ha la sua barra apre quella, e il modale non c'è", () => {
    fixture.find.mockReturnValueOnce(true);
    command()();
    expect(fixture.find).toHaveBeenCalled();
    expect(document.getElementById("doc-search")).toBeNull();
  });

  it("dove non ce l'ha, in Lettura, cerca nella nota col motore della ricerca", () => {
    fixture.find.mockReturnValueOnce(false);
    command()();
    expect(document.querySelector("#doc-search .palette-box")).not.toBeNull();
  });
});
