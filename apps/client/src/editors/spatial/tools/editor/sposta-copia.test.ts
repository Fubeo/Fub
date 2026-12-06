// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createMoveFeedback, createSimpleMoveTracker, formatMovePill } from "./sposta-copia";

describe("editors/spatial/tools/editor/sposta-copia (Piano 8 T5)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("registra, ignora spostamenti nulli e azzera l'ultima mossa", () => {
    const tracker = createSimpleMoveTracker();
    expect(tracker.get()).toBeNull();
    tracker.record(0, 0, false);
    expect(tracker.get()).toBeNull();

    tracker.record(12, -4, true);
    expect(tracker.get()).toEqual({ dx: 12, dy: -4, copia: true });

    tracker.clear();
    expect(tracker.get()).toBeNull();
  });

  it("formatta le frecce del verso e costruisce il suggerimento con nodi <kbd> senza innerHTML", () => {
    expect(formatMovePill(12, 4)).toBe("→ 12  ↓ 4");
    expect(formatMovePill(-8, -3)).toBe("← 8  ↑ 3");

    const host = document.createElement("div");
    document.body.append(host);
    const fb = createMoveFeedback(host);

    fb.update({ clientX: 100, clientY: 80, dx: 12, dy: 4, alt: false });
    expect(fb.pillEl.hidden).toBe(false);
    expect(fb.pillEl.textContent).toBe("→ 12  ↓ 4");
    expect(fb.hintEl.querySelectorAll("kbd")).toHaveLength(2);
    expect(fb.hintEl.textContent).toContain("Maiusc");

    fb.update({ clientX: 110, clientY: 90, dx: 12, dy: 4, alt: true });
    expect(fb.hintEl.textContent).toContain("Lasci una copia");
    expect(fb.hintEl.textContent).toContain("Ctrl D");

    fb.hide();
    expect(fb.pillEl.hidden).toBe(true);
    expect(fb.hintEl.hidden).toBe(true);
    fb.destroy();
  });
});
