// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { colorKey, kindPath, themeColors } from "./styles";

describe("grafo/paint/styles", () => {
  it("themeColors legge --gN, ripiega su --syn-* e poi su --accent, e --chip su --bg-elev", () => {
    const el = document.createElement("div");
    el.style.setProperty("--text", "#111111");
    el.style.setProperty("--muted", "#666666");
    el.style.setProperty("--border-strong", "#888888");
    el.style.setProperty("--border", "#cccccc");
    el.style.setProperty("--accent", "#aa2200");
    el.style.setProperty("--accent-wash", "#ffddcc");
    el.style.setProperty("--sheet", "#ffffff");
    el.style.setProperty("--bg-elev", "#f5f5f5");
    el.style.setProperty("--graph-node", "#333333");
    el.style.setProperty("--g1", "#102030");
    el.style.setProperty("--syn-string", "#204060");
    document.body.append(el);

    const C = themeColors(el);
    expect(C.chip).toBe("#f5f5f5");
    expect(C.g[0]).toBe("#102030");
    expect(C.g[1]).toBe("#204060");
    expect(C.g[2]).toBe("#aa2200");
    expect(C.g).toHaveLength(8);

    const k1 = colorKey(C);
    const k2 = colorKey({ ...C });
    const k3 = colorKey({ ...C, accent: "#0000ff" });
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
    el.remove();
  });

  it("kindPath disegna rombo per tag, roundRect per file, arc per note", () => {
    const mock = {
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      roundRect: vi.fn(),
      arc: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    kindPath(mock, { kind: "tag" }, 10, 20, 6);
    expect(mock.moveTo).toHaveBeenCalled();
    expect(mock.lineTo).toHaveBeenCalledTimes(3);
    expect(mock.closePath).toHaveBeenCalled();

    kindPath(mock, { kind: "file" }, 10, 20, 6);
    expect(mock.roundRect).toHaveBeenCalledTimes(1);

    kindPath(mock, { kind: "note" }, 10, 20, 6);
    expect(mock.arc).toHaveBeenCalledTimes(1);
  });
});
