// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DocSelection } from "./engine/protocol";
import { createSelectedText, stepZone } from "./surface-shell";

const at = (off: number) => ({ story: "body", path: [0], off });
const sel = (from: number, to: number) => ({ anchor: at(from), focus: at(to) }) as unknown as DocSelection;

function fakePane() {
  let selection: DocSelection | null = null;
  const listeners = new Set<() => void>();
  return {
    selection: () => selection,
    subscribe: (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)),
    put(next: DocSelection | null) {
      selection = next;
      for (const listener of listeners) listener();
    },
  };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("il testo scelto (T32)", () => {
  it("durante un trascinamento chiede una volta alla volta e tiene solo l'ultima risposta", async () => {
    const pane = fakePane();
    const answers: ((text: string | null) => void)[] = [];
    const ask = vi.fn((_: DocSelection) => new Promise<string | null>((resolve) => answers.push(resolve)));
    const changed = vi.fn();
    const feed = createSelectedText(pane, ask, changed);
    pane.put(sel(0, 1));
    pane.put(sel(0, 2));
    pane.put(sel(0, 3));
    expect(ask).toHaveBeenCalledTimes(1);
    answers[0]!("C");
    await settle();
    expect(feed.read()).toBeNull();
    expect(ask).toHaveBeenCalledTimes(2);
    answers[1]!("Car");
    await settle();
    expect(feed.read()).toEqual({ primary: "Car", secondary: [] });
    expect(changed).toHaveBeenCalledTimes(1);
    // Lo stesso punto ridipinto non chiede di nuovo.
    pane.put(pane.selection());
    expect(ask).toHaveBeenCalledTimes(2);
    feed.close();
  });

  it("un cursore che torna solo mentre il motore risponde non lascia il testo di prima", async () => {
    const pane = fakePane();
    let answer!: (text: string | null) => void;
    const feed = createSelectedText(pane, () => new Promise((resolve) => (answer = resolve)), () => {});
    pane.put(sel(0, 4));
    pane.put(sel(4, 4));
    answer("Cara");
    await settle();
    expect(feed.read()).toBeNull();
    feed.close();
  });

  it("un motore che non risponde vale nessun testo", async () => {
    const pane = fakePane();
    const feed = createSelectedText(pane, async () => Promise.reject(new Error("chiuso")), () => {});
    pane.put(sel(0, 4));
    await settle();
    expect(feed.read()).toBeNull();
    feed.close();
  });
});

describe("F6 nel documento (T32)", () => {
  afterEach(() => document.body.replaceChildren());
  const build = () => {
    const bar = document.createElement("div");
    const button = document.createElement("button");
    bar.append(button);
    const closedFind = document.createElement("div");
    closedFind.hidden = true;
    const page = document.createElement("div");
    page.tabIndex = -1;
    const ime = document.createElement("textarea");
    page.append(ime);
    const outside = document.createElement("button");
    document.body.append(outside, bar, closedFind, page);
    return { button, page, ime, outside, step: (n: 1 | -1) => stepZone(n, [bar, closedFind], page, ime) };
  };

  it("avanti: il vassoio, la pagina, poi la shell; le zone nascoste si saltano", () => {
    const { button, ime, outside, step } = build();
    outside.focus();
    expect(step(1)).toBe(true);
    expect(document.activeElement).toBe(button);
    expect(step(1)).toBe(true);
    expect(document.activeElement).toBe(ime);
    expect(step(1)).toBe(false);
  });

  it("indietro da fuori: la pagina, il vassoio, poi la shell", () => {
    const { button, ime, outside, step } = build();
    outside.focus();
    expect(step(-1)).toBe(true);
    expect(document.activeElement).toBe(ime);
    expect(step(-1)).toBe(true);
    expect(document.activeElement).toBe(button);
    expect(step(-1)).toBe(false);
  });

  it("il testo che non prende il fuoco lo lascia alla pagina", () => {
    const { page, ime, step } = build();
    ime.disabled = true;
    expect(step(-1)).toBe(true);
    expect(page.contains(document.activeElement)).toBe(true);
  });
});
