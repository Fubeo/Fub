// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mountMarkdownSurface } from "./surface";
import { taskToggleAt } from "./reading-task";

function reading(doc: string) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const ed = mountMarkdownSurface({ paneId: "riquadro", documentId: "notes/current.md", parent }, {
    onChange: () => {},
    onSelectionChange: () => {},
    onOpenWikilink: () => {},
    onOpenPath: () => {},
    onSearchTag: () => {},
    completions: { searchNotes: async () => [], listTags: async () => [] },
  });
  ed.buffer.setDoc(doc);
  ed.setMode("reading");
  const boxes = () => [...parent.querySelectorAll<HTMLInputElement>(
    ":scope > .pane-preview.markdown-rendered input[type=\"checkbox\"]",
  )];
  const done = () => {
    ed.destroy();
    parent.remove();
  };
  return { ed, parent, boxes, done };
}

describe("la casella cliccata in Lettura", () => {
  it("sa cosa scrivere solo dove c'è ancora una casella", () => {
    expect(taskToggleAt("- [ ] a", 3)).toBe("x");
    expect(taskToggleAt("- [x] a", 3)).toBe(" ");
    expect(taskToggleAt("- [X] a", 3)).toBe(" ");
    expect(taskToggleAt("- [🔥] a", 3)).toBe("x");
    expect(taskToggleAt("- [ ] a", 2)).toBeNull();
    expect(taskToggleAt("- a", 1)).toBeNull();
    expect(taskToggleAt("[ ]", 0)).toBeNull();
    expect(taskToggleAt("- [ ] a", 99)).toBeNull();
    expect(taskToggleAt("- [ ] a", 1.5)).toBeNull();
  });

  it("cambia la casella sul posto, senza rifare la pagina", async () => {
    const { ed, parent, boxes, done } = reading("# Titolo\n\n- [ ] uno\n- [x] due\n");
    const title = parent.querySelector(":scope > .pane-preview h1");
    const [first, second] = boxes();
    first!.click();
    await Promise.resolve();
    expect(ed.buffer.getDoc()).toBe("# Titolo\n\n- [x] uno\n- [x] due\n");
    // Gli stessi nodi: la pagina non si è rifatta.
    expect(title!.isConnected).toBe(true);
    expect(boxes()[0]).toBe(first);
    expect(first!.checked).toBe(true);
    expect(first!.parentElement!.dataset.task).toBe("x");
    second!.click();
    await Promise.resolve();
    expect(ed.buffer.getDoc()).toBe("# Titolo\n\n- [x] uno\n- [ ] due\n");
    expect(second!.checked).toBe(false);
    expect(second!.parentElement!.dataset.task).toBe("");
    // L'annulla torna al testo di prima e ridisegna dal buffer.
    expect(ed.undo()).toBe(true);
    expect(ed.buffer.getDoc()).toBe("# Titolo\n\n- [x] uno\n- [x] due\n");
    expect(boxes()[1]!.checked).toBe(true);
    expect(title!.isConnected).toBe(false);
    done();
  });

  it("la scadenza passata non è più urgente quando il compito è fatto, e torna a esserlo", () => {
    const { parent, boxes, done } = reading("- [ ] uno 📅 2020-01-01\n");
    const pill = parent.querySelector(".markdown-rendered .task-due")!;
    expect(pill.className).toBe("task-due task-due-overdue");
    boxes()[0]!.click();
    expect(pill.isConnected).toBe(true);
    expect(pill.className).toBe("task-due");
    boxes()[0]!.click();
    expect(pill.className).toBe("task-due task-due-overdue");
    done();
  });

  it("una casella con un'emoji si spunta intera, e quella dopo risponde ancora", () => {
    const { ed, boxes, done } = reading("- [🔥] uno\n- [ ] due\n");
    boxes()[0]!.click();
    expect(ed.buffer.getDoc()).toBe("- [x] uno\n- [ ] due\n");
    boxes()[1]!.click();
    expect(ed.buffer.getDoc()).toBe("- [x] uno\n- [x] due\n");
    done();
  });

  it("con un blocco che legge le attività del vault ridisegna tutto", () => {
    const { ed, parent, boxes, done } = reading("- [ ] uno\n\n```query\ntask\n```\n");
    const first = boxes()[0];
    expect(parent.querySelector(".block-query")).not.toBeNull();
    first!.click();
    expect(ed.buffer.getDoc()).toBe("- [x] uno\n\n```query\ntask\n```\n");
    expect(first!.isConnected).toBe(false);
    expect(boxes()[0]!.checked).toBe(true);
    done();
  });
});
