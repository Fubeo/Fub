// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { closeJump, isJumpOpen, openJump } from "./jump";

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  };
}

describe("jump/jump (T5)", () => {
  afterEach(() => {
    closeJump();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("clicks a target when its label is typed, supports Escape and wheel dismissal", () => {
    const app = document.createElement("div");
    app.id = "app";
    app.getBoundingClientRect = () => rect(0, 0, 800, 600);
    document.body.append(app);

    const clicks: string[] = [];
    const b1 = document.createElement("button");
    b1.textContent = "Uno";
    b1.getBoundingClientRect = () => rect(20, 20, 60, 24);
    b1.addEventListener("click", () => clicks.push("uno"));

    const b2 = document.createElement("button");
    b2.textContent = "Due";
    b2.getBoundingClientRect = () => rect(120, 20, 60, 24);
    b2.addEventListener("click", () => clicks.push("due"));

    app.append(b1, b2);

    const hit = (x: number) => (x < 100 ? b1 : b2);
    expect(openJump({ root: app, elementFromPoint: hit })).toBe(true);
    expect(isJumpOpen()).toBe(true);
    expect(app.querySelectorAll(".jump-mark")).toHaveLength(2);

    // La prima lettera di JUMP_ALPHABET è 'a' -> b1
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true }));
    expect(clicks).toEqual(["uno"]);
    expect(isJumpOpen()).toBe(false);

    // Riapertura e chiusura con rotella
    expect(openJump({ root: app, elementFromPoint: hit })).toBe(true);
    document.dispatchEvent(new Event("wheel", { bubbles: true }));
    expect(isJumpOpen()).toBe(false);

    // Chiusura dopo tenuta (> 300ms) al rilascio di Alt
    vi.useFakeTimers();
    expect(openJump({ root: app, heldModifiers: ["Alt"], elementFromPoint: hit })).toBe(true);
    vi.advanceTimersByTime(400);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Alt", bubbles: true }));
    expect(isJumpOpen()).toBe(false);
  });

  it("supports Backspace on multi-letter labels and closes cleanly on Escape", () => {
    const app = document.createElement("div");
    app.id = "app";
    app.getBoundingClientRect = () => rect(0, 0, 800, 600);
    document.body.append(app);

    const buttons: HTMLButtonElement[] = [];
    for (let i = 0; i < 30; i++) {
      const b = document.createElement("button");
      b.dataset.idx = String(i);
      const col = i % 5;
      const row = Math.floor(i / 5);
      b.getBoundingClientRect = () => rect(10 + col * 80, 10 + row * 40, 60, 24);
      app.append(b);
      buttons.push(b);
    }

    const hit = (x: number, y: number) => {
      const col = Math.floor((x - 10) / 80);
      const row = Math.floor((y - 10) / 40);
      return buttons[row * 5 + col] ?? null;
    };

    expect(openJump({ root: app, elementFromPoint: hit })).toBe(true);
    // L'ultima lettera dell'alfabeto ('m') è prefisso delle etichette a 2 lettere
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "m", bubbles: true, cancelable: true }));
    expect(isJumpOpen()).toBe(true);
    expect(app.querySelectorAll(".jump-mark[data-off]").length).toBeGreaterThan(0);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
    expect(app.querySelectorAll(".jump-mark[data-off]").length).toBe(0);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(isJumpOpen()).toBe(false);
  });

  it("Backspace, Delete e Invio chiudono Salta senza passare al campo sotto", () => {
    const app = document.createElement("div");
    app.id = "app";
    app.getBoundingClientRect = () => rect(0, 0, 800, 600);
    document.body.append(app);

    const btn = document.createElement("button");
    btn.textContent = "Uno";
    btn.getBoundingClientRect = () => rect(20, 20, 60, 24);

    const field = document.createElement("textarea");
    field.getBoundingClientRect = () => rect(20, 80, 200, 80);
    const seen: string[] = [];
    field.addEventListener("keydown", (event) => seen.push(event.key));

    app.append(btn, field);
    const hit = () => btn;

    for (const key of ["Backspace", "Delete", "Enter"]) {
      expect(openJump({ root: app, elementFromPoint: hit })).toBe(true);
      const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      field.dispatchEvent(ev);
      expect(isJumpOpen()).toBe(false);
      expect(ev.defaultPrevented).toBe(true);
    }
    expect(seen).toEqual([]);
  });

  it("Ctrl+k chiude Salta lasciando passare la scorciatoia", () => {
    const app = document.createElement("div");
    app.id = "app";
    app.getBoundingClientRect = () => rect(0, 0, 800, 600);
    document.body.append(app);

    const btn = document.createElement("button");
    btn.textContent = "Uno";
    btn.getBoundingClientRect = () => rect(20, 20, 60, 24);

    const field = document.createElement("textarea");
    field.getBoundingClientRect = () => rect(20, 80, 200, 80);
    app.append(btn, field);

    expect(openJump({ root: app, elementFromPoint: () => btn })).toBe(true);
    const ev = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true });
    field.dispatchEvent(ev);
    expect(isJumpOpen()).toBe(false);
    expect(ev.defaultPrevented).toBe(false);
  });

  it("anche con Cmd una scorciatoia chiude Salta e passa, lettera o segno che sia", () => {
    const app = document.createElement("div");
    app.id = "app";
    app.getBoundingClientRect = () => rect(0, 0, 800, 600);
    document.body.append(app);
    const btn = document.createElement("button");
    btn.textContent = "Uno";
    btn.getBoundingClientRect = () => rect(20, 20, 60, 24);
    const clicked = vi.fn();
    btn.addEventListener("click", clicked);
    app.append(btn);

    for (const key of ["a", "o", ",", "1"]) {
      expect(openJump({ root: app, elementFromPoint: () => btn })).toBe(true);
      const code = /[a-z]/.test(key) ? `Key${key.toUpperCase()}` : "";
      const ev = new KeyboardEvent("keydown", { key, code, metaKey: true, bubbles: true, cancelable: true });
      document.body.dispatchEvent(ev);
      expect(isJumpOpen(), key).toBe(false);
      expect(ev.defaultPrevented, key).toBe(false);
    }
    expect(clicked).not.toHaveBeenCalled();
  });
});
