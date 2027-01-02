// @vitest-environment happy-dom
// Invio su una nota riportata scelta come blocco: si scrive lì dentro, e la
// scelta del blocco nella nota che ospita finisce soltanto a editor aperto. E i
// link della nota riportata partono dalla sua cartella.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import type { DocumentSource } from "../../../../host/contract";

const query = vi.hoisted(() => ({
  renderEmbed: vi.fn(),
  matchingDocuments: vi.fn(),
  searchExpression: vi.fn((input: string) => ({ text: input })),
  settings: vi.fn(async () => []),
}));
vi.mock("../../../../host/query", () => query);

import { DocumentSessionCollection, type DocumentSessionApi } from "../../../../state/document-session";
import { blockSelection } from "./blocks";
import { mountMarkdownSurface } from "./surface";
import { parsedView } from "./test-support";

const HOST = "Prima.\n\n![[Riunioni/n#Decisioni]]\n\nDopo.\n";

const done: (() => void)[] = [];
beforeEach(() => {
  query.renderEmbed.mockResolvedValue({ doc_id: "Riunioni/n.md", html: "<p>Uno.</p>", parts: [] });
});
afterEach(() => {
  for (const close of done.splice(0)) close();
  document.body.replaceChildren();
});

/// La nota che ospita in Scrittura, con la trasclusione scelta come blocco;
/// `source` è come l'origine arriva dal disco.
async function chosen(source: Promise<DocumentSource>): Promise<{ view: EditorView; inner: () => HTMLElement | null }> {
  const api: DocumentSessionApi = {
    readDocument: vi.fn(() => source),
    openDocument: vi.fn(() => source),
    writeDocument: vi.fn(async () => "rev-2"),
    resourceWrite: vi.fn(async () => ({ revision: "rev-byte" })),
    saveDraft: vi.fn(async () => {}),
    discardDraft: vi.fn(async () => {}),
    documentClosed: vi.fn(async () => {}),
  };
  const parent = document.createElement("div");
  document.body.append(parent);
  const surface = mountMarkdownSurface({ paneId: "riquadro", documentId: "Ospite.md", parent }, {
    onChange() {},
    onSelectionChange() {},
    onOpenWikilink() {},
    onOpenWikilinkBeside() {},
    onOpenPath() {},
    onPeekLink() {},
    onSearchTag() {},
    completions: { searchNotes: async () => [], listTags: async () => [] },
    transclusion: { sessions: new DocumentSessionCollection(api), held: () => false, shownInPane: () => false, conflict() {} },
  });
  done.push(() => surface.destroy());
  surface.setMode("live_preview");
  surface.buffer.setDoc(HOST);
  const view = EditorView.findFromDOM(parent)!;
  parsedView(view);
  view.focus();
  view.dispatch({ selection: { anchor: HOST.indexOf("![[") + 1 } });
  press(view, "Escape");
  expect(view.state.field(blockSelection)).not.toBeNull();
  await vi.waitFor(() => expect(parent.querySelector("[data-transclusion]")).not.toBeNull());
  return { view, inner: () => parent.querySelector<HTMLElement>(".transclusion-editor") };
}

const press = (view: EditorView, key: string) => runScopeHandlers(view, new KeyboardEvent("keydown", { key }), "editor");
const origin = (text: string): DocumentSource => ({ text, revision: "rev-1", format_id: "markdown", source_kind: "text", text_kind: "source" });

it("aperto l'editor, il blocco della nota che ospita non è più scelto", async () => {
  let arrive!: (source: DocumentSource) => void;
  const { view, inner } = await chosen(new Promise((resolve) => { arrive = resolve; }));
  expect(press(view, "Enter")).toBe(true);
  // Finché l'origine non arriva il blocco resta scelto: una lettera battuta
  // intanto non prende il posto della trasclusione.
  expect(view.state.field(blockSelection)).not.toBeNull();
  arrive(origin("## Decisioni\n\n- Uno.\n"));
  await vi.waitFor(() => expect(inner()).not.toBeNull());
  await vi.waitFor(() => expect(view.state.field(blockSelection)).toBeNull());
  expect(inner()).not.toBeNull();
  expect(view.state.doc.toString()).toBe(HOST);
});

it("se il tratto non c'è più non si apre niente, e il blocco resta scelto", async () => {
  const { view, inner } = await chosen(Promise.resolve(origin("Niente titoli.\n")));
  expect(press(view, "Enter")).toBe(true);
  await vi.waitFor(() => expect(view.dom.querySelector(".transclusion-notice")?.textContent).toContain("non c'è più"));
  expect(inner()).toBeNull();
  expect(view.state.field(blockSelection)).not.toBeNull();
});

it("un link Markdown della nota riportata si apre e si sbircia dalla sua cartella", async () => {
  query.renderEmbed.mockResolvedValue({
    doc_id: "Riunioni/n.md",
    html: '<p><a class="internal-path" href="Spese.md" data-path="Spese.md">Spese</a> <a class="wikilink" data-wikilink-page="Budget">Budget</a></p>',
    parts: [],
  });
  const opened: unknown[] = [];
  const peeked: unknown[] = [];
  const parent = document.createElement("div");
  document.body.append(parent);
  const surface = mountMarkdownSurface({ paneId: "riquadro", documentId: "Ospite.md", parent }, {
    onChange() {},
    onSelectionChange() {},
    onOpenWikilink(page) { opened.push(page); },
    onOpenPath(path, from) { opened.push([path, from]); },
    onPeekLink(link) { peeked.push(link.kind === "path" ? link.path : link.page); },
    onSearchTag() {},
    completions: { searchNotes: async () => [], listTags: async () => [] },
  });
  done.push(() => surface.destroy());
  surface.buffer.setDoc("Prima.\n\n![[Riunioni/n]]\n");
  surface.setMode("reading");
  await vi.waitFor(() => expect(parent.querySelector(".embed-loaded a.internal-path")).not.toBeNull());
  const click = (selector: string, altKey = false) => parent.querySelector(`.embed-loaded ${selector}`)!
    .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, altKey }));
  click("a.internal-path");
  await vi.waitFor(() => expect(opened).toEqual([["Spese.md", "Riunioni/n.md"]]));
  click("a.internal-path", true);
  click("a.wikilink", true);
  await vi.waitFor(() => expect(peeked).toEqual(["Spese.md", "Budget"]));
  expect(opened).toHaveLength(1);
});
