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

  /// Un foglio con un campo e due voci, e il tasto premuto dove si dice.
  function conCampo(type: string) {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    const content = document.createElement("div");
    const field = document.createElement("input");
    field.type = type;
    const rows = ["una", "due"].map((name) => {
      const row = document.createElement("button");
      row.setAttribute("role", "menuitem");
      row.textContent = name;
      return row;
    });
    content.append(field, ...rows);
    const sheet = openFloatingSheet({ anchor, content, label: "Prova" });
    const press = (target: HTMLElement, key: string): KeyboardEvent => {
      target.focus();
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event;
    };
    return { sheet, field, rows, press };
  }

  it("Inizio e Fine in un campo restano del testo; su e giù portano alle voci", () => {
    const { sheet, field, rows, press } = conCampo("text");
    for (const key of ["Home", "End"]) {
      expect(press(field, key).defaultPrevented, key).toBe(false);
      expect(document.activeElement).toBe(field);
    }
    press(field, "ArrowUp");
    expect(document.activeElement, "da fuori, in su, l'ultima").toBe(rows[1]);
    press(field, "ArrowDown");
    expect(document.activeElement).toBe(rows[0]);
    sheet.close();
  });

  it("in un campo numerico le frecce cambiano il numero", () => {
    const { sheet, field, press } = conCampo("number");
    for (const key of ["ArrowUp", "ArrowDown"]) {
      expect(press(field, key).defaultPrevented, key).toBe(false);
      expect(document.activeElement).toBe(field);
    }
    sheet.close();
  });

  it("chiuso dal popover, il foglio smette di ascoltare", () => {
    const { sheet, rows, press } = conCampo("text");
    const element = sheet.element;
    sheet.popover.close("manual");
    document.body.append(element);
    expect(press(rows[0]!, "ArrowDown").defaultPrevented).toBe(false);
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
