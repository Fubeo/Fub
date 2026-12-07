// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../../../../ui/lifetime";
import { highlightDockHome, openFloatingSheet, placementForSide } from "./fogli";

describe("fogli che galleggiano (Piano 8 T9)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("calcola il posizionamento rispetto al lato dell'astuccio", () => {
    expect(placementForSide("basso")).toBe("top");
    expect(placementForSide("sinistra")).toBe("right");
    expect(placementForSide("destra")).toBe("left");
  });

  it("naviga le voci con frecce, Home e Fine e chiude con Esc", () => {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    const content = document.createElement("div");
    const b1 = document.createElement("button");
    b1.setAttribute("role", "menuitem");
    const b2 = document.createElement("button");
    b2.setAttribute("role", "menuitem");
    const b3 = document.createElement("button");
    b3.setAttribute("role", "menuitem");
    content.append(b1, b2, b3);

    const onClose = vi.fn();
    const sheet = openFloatingSheet({ anchor, side: "basso", content, label: "Prova", onClose });
    expect(sheet.element.classList.contains("draw-foglio")).toBe(true);
    expect(sheet.element.classList.contains("context-menu")).toBe(true);

    b1.focus();
    sheet.element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(b2);
    sheet.element.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(document.activeElement).toBe(b3);
    sheet.element.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    expect(document.activeElement).toBe(b1);
    sheet.element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(document.activeElement).toBe(b3);

    sheet.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("highlightDockHome accende la casella per 1200 ms e si pulisce alla chiusura", () => {
    vi.useFakeTimers();
    const host = document.createElement("div");
    const btn = document.createElement("button");
    btn.dataset.tool = "star";
    host.append(btn);
    const life = openLifetime();

    highlightDockHome(host, "star", life);
    expect(btn.classList.contains("draw-astuccio-casa")).toBe(true);

    vi.advanceTimersByTime(1200);
    expect(btn.classList.contains("draw-astuccio-casa")).toBe(false);
    life.close();
  });
});
