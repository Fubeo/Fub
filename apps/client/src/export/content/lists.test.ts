// @vitest-environment happy-dom
// I segni degli elenchi sulla carta (IMP-619): il PDF si scrive dal DOM, e un
// `::marker` del browser non c'è; ogni voce riceve il suo segno vero, che si
// disfa.

import { afterEach, describe, expect, it } from "vitest";
import { ContentChanges } from "./changes";
import { applyListMarks, PRINT_MARK } from "./lists";

function page(html: string): HTMLElement {
  const style = document.createElement("style");
  style.textContent = "li.task { list-style: none; }";
  document.head.append(style);
  const root = document.createElement("article");
  root.className = "print-page";
  root.innerHTML = `<h1>Nota</h1><div class="print-body markdown-rendered">${html}</div>`;
  document.body.append(root);
  return root;
}

afterEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
});

describe("i segni degli elenchi", () => {
  it("una voce puntata riceve il pallino, anche annidata", () => {
    const root = page("<ul><li>uno<ul><li>sotto</li></ul></li><li>due</li></ul>");
    expect(applyListMarks(root, new ContentChanges())).toBe(3);
    const items = [...root.querySelectorAll("li")];
    for (const item of items) {
      expect(item.getAttribute(PRINT_MARK)).toBe("punto");
      expect(item.firstElementChild?.localName).toBe("svg");
      expect(item.firstElementChild?.querySelector("circle")).not.toBeNull();
    }
  });

  it("una voce numerata riceve il numero come testo, dal suo inizio", () => {
    const root = page('<ol start="3"><li>tre</li><li>quattro</li><li value="9">nove</li><li>dieci</li></ol>');
    applyListMarks(root, new ContentChanges());
    const marks = [...root.querySelectorAll("li > .print-mark")].map((mark) => mark.textContent);
    expect(marks).toEqual(["3.", "4.", "9.", "10."]);
    expect(root.querySelector("li")?.getAttribute(PRINT_MARK)).toBe("numero");
  });

  it("i compiti tengono la casella e una voce tolta non conta", () => {
    const root = page('<ol><li hidden>tolta</li><li>prima</li><li class="task"><input type="checkbox"> compito</li><li>terza</li></ol>');
    expect(applyListMarks(root, new ContentChanges())).toBe(2);
    const marks = [...root.querySelectorAll("li > .print-mark")].map((mark) => mark.textContent);
    expect(marks).toEqual(["1.", "3."]);
    expect(root.querySelector("li.task")?.hasAttribute(PRINT_MARK)).toBe(false);
  });

  it("si disfa: la resa torna com'era", () => {
    const html = "<ul><li>uno</li></ul><ol><li>due</li></ol>";
    const root = page(html);
    const before = root.innerHTML;
    const changes = new ContentChanges();
    applyListMarks(root, changes);
    expect(root.innerHTML).not.toBe(before);
    changes.undo();
    expect(root.innerHTML).toBe(before);
  });
});
