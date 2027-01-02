// @vitest-environment happy-dom
// La scheda Emoji quando i suoi dati non si caricano: lo dice, e riprova.

import { afterEach, expect, it, vi } from "vitest";
import { markdown } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownGrammar } from "../grammar";
import { livePreview } from "../livepreview";
import { blocksMode } from "../blocks/index";
import { parsedView } from "../test-support";
import "../../../../../i18n/strings";

const data = vi.hoisted(() => ({ broken: true }));
vi.mock("../emoji-data", async (original) => {
  if (data.broken) throw new Error("rete giù");
  return await original();
});

afterEach(() => document.body.replaceChildren());

it("le emoji non caricate si dicono, e la ricerca riprova", async () => {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: "---\nicon: fub:book\n---\nTesto",
      extensions: [markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} }), blocksMode({ page: () => "Nota" })],
    }),
  });
  parsedView(view);
  view.dom.querySelector<HTMLButtonElement>(".cm-fub-page-icon")!.click();
  const panel = document.querySelector<HTMLElement>(".cm-fub-icon-popover")!;
  panel.querySelectorAll<HTMLButtonElement>("[role=tab]")[1]!.click();
  const grid = panel.querySelector(".cm-fub-icon-grid")!;
  await vi.waitFor(() => expect(grid.textContent).toContain("Le emoji non si sono caricate"));
  data.broken = false;
  const input = panel.querySelector<HTMLInputElement>(".cm-fub-icon-search input")!;
  input.value = "cuore";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await vi.waitFor(() => expect(grid.querySelectorAll("button").length).toBeGreaterThan(0));
  view.destroy();
});
