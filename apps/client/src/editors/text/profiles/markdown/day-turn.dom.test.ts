// @vitest-environment happy-dom
//
// A mezzanotte, con la nota aperta, le pastiglie di scadenze e promemoria
// dicono il giorno nuovo senza che nessuno scriva.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { emit } from "../../../../state/store";
import { markdownGrammar } from "./grammar";
import { livePreview } from "./livepreview";
import { mountMarkdown } from "./mount";

const DAY = 18;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, DAY, 23, 59));
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

function midnight(): void {
  vi.setSystemTime(new Date(2026, 10, DAY + 1, 0, 0));
  emit("today");
}

it("nella Live la scadenza di ieri diventa rossa e il promemoria dice il giorno", () => {
  const parent = document.createElement("div");
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: "Titolo\n\n- [ ] Scrivi 📅 2026-11-18\n- [ ] Chiama ⏰ 2026-11-18 15:30\n",
      extensions: [markdown({ base: markdownGrammar }), livePreview({ openWikilink() {}, searchTag() {} })],
    }),
  });
  const due = () => parent.querySelector(".cm-fub-due")!.className;
  const reminder = () => parent.querySelector(".cm-fub-reminder")!.textContent;
  expect(due()).toContain("cm-fub-due-near");
  expect(reminder()).toBe("15:30");
  midnight();
  expect(due()).toContain("cm-fub-due-overdue");
  expect(reminder()).toBe("mer 18 nov, 15:30");
  view.destroy();
  // Una nota chiusa non ascolta più.
  expect(() => emit("today")).not.toThrow();
});

it("in Lettura cambia la veste della pastiglia, non la pagina", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const item = (text: string, done = false) => `<li class="task"><input type="checkbox"${done ? " checked" : ""}> ${text}</li>`;
  const stop = mountMarkdown(container, `<ul>${item("Scrivi 📅 2026-11-18")}${item("Leggi 📅 2026-11-18", true)}${item("Vai 📅 2026-11-25")}</ul>`);
  const pills = [...container.querySelectorAll<HTMLElement>(".task-due")];
  const looks = () => pills.map((pill) => pill.className);
  expect(looks()).toEqual(["task-due task-due-near", "task-due", "task-due"]);
  midnight();
  expect(looks()).toEqual(["task-due task-due-overdue", "task-due", "task-due task-due-near"]);
  expect(pills.every((pill) => pill.isConnected)).toBe(true);
  stop();
});
