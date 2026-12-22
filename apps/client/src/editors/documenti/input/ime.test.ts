// @vitest-environment happy-dom
// L'uscita da tastiera dal documento (T24): Esc concede il Tab che porta il fuoco fuori, per due secondi e
// finché non si preme un altro tasto; con `editor.tab-focus` acceso Tab esce sempre. Come nel testo di una
// nota (`core/tab-exit.ts`).
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DxPartContext } from "../context";
import { mountIme } from "./ime";
import type { InputAction } from "./keys";

let applyTabFocus: (on: boolean) => void = () => {};
vi.mock("../../core/tab-exit", () => ({
  TAB_EXIT_MS: 2000,
  watchTabFocus: (apply: (on: boolean) => void) => {
    applyTabFocus = apply;
    return () => {};
  },
}));

function setup(clear: () => Promise<boolean> = async () => true, chosen: unknown = null) {
  const ime = document.createElement("textarea");
  const content = document.createElement("div");
  document.body.append(content, ime);
  const state = { mode: "modifica", readonly: false, selectedObject: null, hf: false, tool: null };
  const ctx = {
    layers: { ime, content },
    state: { get: () => state, subscribe: () => () => {} },
    keys: { depth: () => 0, dispatch: () => false },
    pane: { selection: () => chosen },
  } as unknown as DxPartContext;
  const ran: InputAction[] = [];
  const stop = mountIme(ctx, { run: (action) => (ran.push(action), true), clear, page: () => 500 });
  const press = (key: string, shiftKey = false): boolean => {
    const event = new KeyboardEvent("keydown", { key, shiftKey, cancelable: true, bubbles: true });
    ime.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const said = (): string => ime.nextElementSibling?.textContent ?? "";
  return { ime, ran, stop, press, said };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("la composizione sopra ciò che è scelto", () => {
  it("lo sostituisce: il testo tiene il suo posto nella fila, e parte solo se ciò che era scelto si è tolto", async () => {
    const at = (off: number) => ({ story: "body", path: [0], off });
    const { ime, ran, stop } = setup(async () => false, { anchor: at(0), focus: at(4) });
    ime.dispatchEvent(new CompositionEvent("compositionstart"));
    // happy-dom non porta `data` nell'evento.
    ime.dispatchEvent(Object.defineProperty(new CompositionEvent("compositionend"), "data", { value: "è" }));
    const [action] = ran;
    expect(action).toMatchObject({ command: "text.insert", params: { text: "è" } });
    expect(await (action as { onlyIf?: Promise<boolean> }).onlyIf).toBe(false);
    stop();
  });
});

describe("l'uscita col Tab dal documento (T24)", () => {
  it("di serie Tab rientra nel testo; dopo Esc esce, e il lettore di schermo lo sente", () => {
    const { ran, press, said, stop } = setup();
    expect(press("Tab")).toBe(true);
    expect(ran[ran.length - 1]).toMatchObject({ kind: "cmd", command: "text.tab" });
    press("Escape");
    expect(said()).not.toBe("");
    const before = ran.length;
    expect(press("Tab")).toBe(false);
    expect(press("Tab", true)).toBe(false);
    expect(ran.length).toBe(before);
    stop();
  });

  it("un altro tasto, o due secondi, ritirano l'uscita", () => {
    vi.useFakeTimers();
    const { press, stop } = setup();
    press("Escape");
    press("ArrowLeft");
    expect(press("Tab")).toBe(true);
    press("Escape");
    press("Shift");
    expect(press("Tab")).toBe(false);
    press("Escape");
    vi.advanceTimersByTime(2001);
    expect(press("Tab")).toBe(true);
    stop();
  });

  it("con editor.tab-focus acceso Tab esce sempre ed Esc non annuncia niente", () => {
    const { press, said, ran, stop } = setup();
    applyTabFocus(true);
    expect(press("Tab")).toBe(false);
    press("Escape");
    expect(said()).toBe("");
    expect(ran).toEqual([]);
    stop();
  });

  it("smontato, la frase per il lettore di schermo se ne va", () => {
    const { ime, stop } = setup();
    expect(ime.nextElementSibling?.getAttribute("role")).toBe("status");
    stop();
    expect(ime.nextElementSibling).toBeNull();
  });
});
