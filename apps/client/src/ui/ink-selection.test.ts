// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openInkBar, playInk } from "./ink-selection";

function bar() {
  const stage = document.createElement("div");
  const home = document.createElement("button");
  document.body.append(home, stage);
  const run = vi.fn();
  const escape = vi.fn();
  const made = openInkBar(stage, { run, escape, home });
  const look = { count: 2, color: "#1c1f1e", shape: true, play: true, playing: false };
  made.paint(look);
  const button = (key: string) => made.el.querySelector<HTMLButtonElement>(`[data-ink="${key}"]`)!;
  return { made, run, escape, home, look, button };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("la barretta dei segni presi", () => {
  it("dice i suoi tasti; Esc e Canc valgono da dentro, quelli spenti no", () => {
    const t = bar();
    t.made.paint({ ...t.look, shape: false });
    t.button("shape").click();
    expect(t.run).not.toHaveBeenCalled();
    t.button("color").click();
    expect(t.run.mock.calls[0]![0]).toBe("color");
    t.button("color").dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
    expect(t.run.mock.calls[1]![0]).toBe("del");
    t.button("color").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(t.escape).toHaveBeenCalledOnce();
  });

  it("ridisegnata tiene il fuoco sul tasto, o su quello acceso vicino; chiusa lo ridà", () => {
    const t = bar();
    t.button("shape").focus();
    t.made.paint(t.look);
    expect(document.activeElement).toBe(t.button("shape"));
    t.made.paint({ ...t.look, shape: false });
    expect(document.activeElement).toBe(t.button("play"));
    t.made.close();
    expect(document.activeElement).toBe(t.home);
  });

  it("sta dentro il palco, e fuori vista si nasconde", () => {
    const t = bar();
    Object.defineProperty(t.made.el, "offsetWidth", { value: 100 });
    Object.defineProperty(t.made.el, "offsetHeight", { value: 30 });
    t.made.place([200, 200, 300, 220], 800, 600);
    expect([t.made.el.style.left, t.made.el.style.top]).toEqual(["200px", "160px"]);
    t.made.place([0, 10, 20, 30], 800, 600);
    expect([t.made.el.style.left, t.made.el.style.top]).toEqual(["8px", "40px"]);
    t.made.place([0, 700, 20, 720], 800, 600);
    expect(t.made.el.hidden).toBe(true);
  });
});

describe("il passo di Riproduci", () => {
  it("scrive un segno dopo l'altro con una pausa, e finisce una volta sola", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const paint = vi.fn();
    const end = vi.fn();
    const play = playInk([140, 140], paint, end);
    const at = (now: number): void => frames.shift()!(now);
    at(1000);
    expect(paint).toHaveBeenLastCalledWith(0, 0);
    at(1050);
    expect(paint).toHaveBeenLastCalledWith(0, 70);
    at(1150);
    expect(paint.mock.lastCall![0]).toBe(1);
    expect(paint.mock.lastCall![1]).toBeLessThan(0);
    at(2000);
    expect(paint.mock.lastCall![0]).toBe(2);
    expect(end).toHaveBeenCalledOnce();
    play.stop();
    expect(end).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});
