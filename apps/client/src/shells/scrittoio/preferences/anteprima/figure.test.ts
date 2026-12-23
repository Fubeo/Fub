// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { themeSeries } from "../../../../theme/theme";
import { paintFace } from "./figure";

it("la card di un carattere ne porta il campione, scritto in quel carattere", () => {
  for (const [face, line, fonts] of [
    ["read", "Le luci arrivano", themeSeries().readingFonts],
    ["ui", "Apri accanto", themeSeries().uiFonts!],
    ["mono", "fn(x) → 0", themeSeries().monoFonts!],
  ] as const) {
    expect(Object.keys(fonts).length).toBeGreaterThan(1);
    for (const [value, family] of Object.entries(fonts)) {
      const art = document.createElement("span");
      paintFace(art, face, value);
      expect(art.textContent).toBe(`Ag${line}`);
      expect(family).not.toBe("");
      expect(art.style.fontFamily.replace(/["']/g, "")).toBe(family.replace(/["']/g, ""));
    }
  }
});

it("una faccia senza disegno lascia il riquadro com'è", () => {
  const art = document.createElement("span");
  paintFace(art, "clock", "h12");
  expect(art.childNodes).toHaveLength(0);
  expect(art.className).toBe("");
});
