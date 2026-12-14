// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createMoveFeedback } from "./sposta-avviso";

describe("editors/spatial/tools/editor/chrome/sposta-avviso (Piano 8 T5)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("pastiglia e suggerimento come il prototipo: nodi, la parte tenue nello span, muti per lo screen reader", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const fb = createMoveFeedback(host);
    expect(fb.pillEl.hidden).toBe(true);
    expect(fb.hintEl.hidden).toBe(true);
    expect(fb.pillEl.getAttribute("aria-hidden")).toBe("true");
    expect(fb.hintEl.getAttribute("aria-hidden")).toBe("true");

    fb.update({ clientX: 100, clientY: 80, dx: 12, dy: 4, alt: false });
    expect(fb.pillEl.hidden).toBe(false);
    expect(fb.pillEl.textContent).toBe("→ 12  ↓ 4");
    expect(fb.pillEl.style.getPropertyValue("left")).toBe("100px");
    expect(fb.hintEl.innerHTML).toBe("<kbd>Alt</kbd> lascia una copia <span>· <kbd>Maiusc</kbd> dritto</span>");

    fb.update({ clientX: 110, clientY: 90, dx: 12, dy: 4, alt: true });
    expect(fb.hintEl.innerHTML).toBe("<kbd>Alt</kbd> Lasci una copia <span>· poi <kbd>Ctrl D</kbd> la ripete</span>");

    fb.hide();
    expect(fb.pillEl.hidden).toBe(true);
    expect(fb.hintEl.hidden).toBe(true);
    fb.destroy();
    expect(host.childElementCount).toBe(0);
  });
});
