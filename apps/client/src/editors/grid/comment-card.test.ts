// @vitest-environment happy-dom
// La scheda del commento (`comment-card.ts`): ciò che si scrive nella risposta
// non si perde, comunque vada il comando.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOVER_CLOSE_DELAY_MS, HOVER_OPEN_DELAY_MS } from "../../kit/hover-card";
import { pointer, press } from "../../kit/testing";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { t } from "../../i18n/strings";
import { attachCommentCards } from "./comment-card";

type Run = { readonly ok: boolean; readonly error?: string | null; readonly refusal?: string };

let life: Lifetime;
let asked: [string, Record<string, unknown>][];
let answer: (run: Run) => void;

beforeEach(() => {
  life = openLifetime();
  asked = [];
});
afterEach(() => {
  life.close();
  document.body.replaceChildren();
});

async function open(text: string) {
  const root = document.createElement("div");
  const cell = document.createElement("div");
  cell.className = "grid-cell";
  cell.dataset.comment = "thread";
  const other = document.createElement("div");
  root.append(cell, other);
  document.body.append(root);
  attachCommentCards({
    root,
    lifetime: life,
    comment: () => ({ author: "Ada", text: "Da rivedere", threaded: true, resolved: false, replies: [] }) as never,
    address: () => "B2",
    serves: () => true,
    run: (id, params) => {
      asked.push([id, params]);
      return new Promise((resolve) => { answer = resolve; });
    },
    edit: () => {},
  });
  cell.dispatchEvent(pointer("pointerover"));
  await vi.waitFor(() => expect(document.querySelector(".grid-comment-field")).not.toBeNull(), { timeout: HOVER_OPEN_DELAY_MS * 4 });
  const field = document.querySelector<HTMLTextAreaElement>(".grid-comment-field")!;
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return { field, other };
}
const action = (key: Parameters<typeof t>[0]) =>
  [...document.querySelectorAll<HTMLButtonElement>(".grid-comment-action")].find((each) => each.textContent === t(key))!;

describe("la risposta nella scheda del commento", () => {
  it("resta col puntatore altrove, prima e durante il viaggio", async () => {
    const { field, other } = await open("una risposta");
    const away = async (): Promise<void> => {
      other.dispatchEvent(pointer("pointermove"));
      await new Promise((resolve) => setTimeout(resolve, HOVER_CLOSE_DELAY_MS + 50));
    };
    await away();
    expect(field.isConnected).toBe(true);
    press(field, "Enter");
    press(field, "Enter");
    // In viaggio non si aggiunge niente che poi si perderebbe.
    expect(field.readOnly).toBe(true);
    await away();
    answer({ ok: false, error: "Foglio protetto.", refusal: "grid.reference.protected" });
    await vi.waitFor(() => expect(document.querySelector(".grid-comment-error")?.textContent).toBe("Foglio protetto."));
    expect([field.isConnected, field.readOnly, field.value, asked.length]).toEqual([true, false, "una risposta", 1]);
    press(field, "Enter");
    answer({ ok: true });
    await vi.waitFor(() => expect(field.isConnected).toBe(false));
  });

  it.each([
    ["la scheda", (field: HTMLElement) => { press(field, "Escape"); }],
    ["il foglio", () => { life.close(); }],
  ])("chiusa %s prima del rifiuto, il testo si ridice", async (_name, close) => {
    const { field } = await open("una risposta");
    press(field, "Enter");
    close(field);
    expect(field.isConnected).toBe(false);
    answer({ ok: false, error: "the clipboard is empty" });
    await vi.waitFor(() => expect(document.body.textContent).toContain(`Gli appunti sono vuoti. ${t("grid.workbook.refused_text", { text: "una risposta" })}`));
  });

  it("gli altri gesti aspettano che il testo sia mandato o lasciato", async () => {
    const { field } = await open("una risposta");
    for (const key of ["grid.comment.resolve", "grid.comment.edit", "grid.comment.delete"] as const) action(key).click();
    expect(asked).toEqual([]);
    expect([field.isConnected, document.activeElement === field]).toEqual([true, true]);
    field.value = "";
    action("grid.comment.resolve").click();
    expect(asked).toEqual([["review.resolveComment", { cell: "B2", resolved: true }]]);
  });
});
