// @vitest-environment happy-dom
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { styleDirectiveEdit } from "../../../../theme/diagram-style";
import { titleEdit } from "../../../../ui/mermaid-title";
import { fenceBodyChange } from "./fence-edit";
import { renderMarkdown } from "./render";

/// Il corpo e la posizione che la resa dà al diagramma.
function drawn(doc: string): { body: string; from: number } {
  const host = document.createElement("div");
  host.innerHTML = renderMarkdown(doc).html;
  const code = host.querySelector<HTMLElement>("pre > code.language-mermaid")!;
  return { body: code.textContent!, from: Number(code.parentElement!.dataset.mdFrom) };
}

function titled(doc: string, title: string): string {
  const state = EditorState.create({ doc });
  const { body, from } = drawn(doc);
  const change = fenceBodyChange(state, from, body, titleEdit(body, title)!);
  return change ? state.update({ changes: change }).state.doc.toString() : "RIFIUTATA";
}

describe("la modifica al corpo di un recinto", () => {
  it.each([
    ["da solo", "", ""],
    ["in una citazione", "> ", "> "],
    ["in un riquadro annidato", "> > ", "> > "],
    ["in una voce", "- ", "  "],
    ["in una voce numerata dentro una citazione", "> 1. ", ">    "],
  ])("aggiunge, riscrive e toglie il titolo: %s", (_name, head, rest) => {
    const fence = (...body: string[]) => [`${head}\`\`\`mermaid`, ...body.map((line) => rest + line), `${rest}\`\`\``].join("\n");
    const plain = fence("graph TD", "  A-->B");
    const withTitle = fence("---", "title: Uno", "---", "graph TD", "  A-->B");
    expect(titled(plain, "Uno")).toBe(withTitle);
    expect(titled(withTitle, "Due")).toBe(withTitle.replace("Uno", "Due"));
    expect(titled(withTitle, "")).toBe(plain);
  });

  it("scrive lo stile in una citazione, e una riga vuota senza spazio resta com'è", () => {
    const doc = "> ```mermaid\n>\n> graph TD\n>\n> A-->B\n> ```";
    const state = EditorState.create({ doc });
    const { body, from } = drawn(doc);
    const change = fenceBodyChange(state, from, body, styleDirectiveEdit(body, "aurora")!);
    expect(change).not.toBeNull();
    const after = state.update({ changes: change! }).state.doc.toString();
    expect(drawn(after).body).toContain("%% stile: aurora\n");
    expect(after.split("\n").every((line) => line.startsWith(">"))).toBe(true);
    expect(after.replace(/^> ?%% stile: aurora\n/m, "")).toBe(doc);
  });

  it("non scrive se il testo è cambiato", () => {
    const doc = "> ```mermaid\n> graph TD\n> ```";
    const edit = { from: 0, to: 0, insert: "x" };
    expect(fenceBodyChange(EditorState.create({ doc }), 2, "graph LR\n", edit)).toBeNull();
    expect(fenceBodyChange(EditorState.create({ doc }), 2, "graph TD\na\nb\nc\n", edit)).toBeNull();
  });
});
