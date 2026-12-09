// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import type { FloatingBarInsets } from "../../kit/floating-bar/types";
import {
  mountSvgFloatingBar,
  SVB_DEFAULTS,
  SVB_FULL_TO_SIMPLE,
  SVB_SIMPLE_TO_FULL,
  svgModulesFull,
  svgModulesSimple,
  svbNormId,
  svbResolveIdForSpace,
} from "./floating-bar-svg";

describe("editors/spatial/floating-bar-svg (Piano 9 T14)", () => {
  it("espone 14 moduli Completo, 5 moduli Semplice e traduce in modo bidirezionale gli id degli strumenti", () => {
    expect(svgModulesFull().length).toBe(14);
    expect(svgModulesSimple().length).toBe(5);
    expect(SVB_DEFAULTS.length).toBe(10);

    expect(svbNormId("tool:rect")).toBe("tool:rectangle");
    expect(svbNormId("tool:rrect")).toBe("tool:roundedRectangle");
    expect(svbNormId("tool:drop")).toBe("tool:eyedropper");
    expect(svbNormId("act:undo")).toBe("act:undo");

    expect(svbResolveIdForSpace("tool:rectangle", false)).toBe("tool:rect");
    expect(svbResolveIdForSpace("tool:rect", true)).toBe("tool:rectangle");
    expect(SVB_FULL_TO_SIMPLE.roundedRectangle).toBe("rrect");
    expect(SVB_SIMPLE_TO_FULL.mark).toBe("blobBrush");
  });

  it("monta SVG Completo con favKey=svg, riserva 36px in basso, utilità search/menu e pastiglia stile dual", () => {
    const el = document.createElement("div");
    const bar = document.createElement("div");
    const dock = document.createElement("div");
    const stage = document.createElement("div");
    el.append(bar, stage, dock);
    document.body.append(el);

    const onSearch = vi.fn();
    const onMenu = vi.fn();
    const openPicker = vi.fn();
    let insets: FloatingBarInsets | null = null;
    const life = openLifetime();

    const fb = mountSvgFloatingBar(
      {
        el,
        bar,
        dock,
        stage,
        isFull: () => true,
        isActive: () => true,
        isReadOnly: () => false,
        resolveToolOrCommand: (id) => ({
          on: id === "tool:pen",
          disabled: false,
          run: vi.fn(),
        }),
        stylePreview: () => ({
          fill: "#cceeda",
          stroke: "#006e46",
          hasFill: true,
          hasStroke: true,
          openPicker,
        }),
        onSearch,
        onMenu,
        exclusions: () => [],
        onInsetsChange: (ins) => {
          insets = ins;
        },
      },
      life,
    );

    expect(fb.key).toBe("svg-full");
    expect(fb.favKey).toBe("svg");
    expect(insets).not.toBeNull();
    expect(insets!.bottom).toBeGreaterThanOrEqual(36);

    bar.querySelector<HTMLButtonElement>('[data-fb-u="search"]')?.click();
    bar.querySelector<HTMLButtonElement>('[data-fb-u="menu"]')?.click();
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onMenu).toHaveBeenCalledTimes(1);

    const styleBtn = dock.querySelector<HTMLButtonElement>(".fb7-fav-style");
    // Markup del simulatore: coppia riempimento/contorno con `--c1`/`--c2`.
    expect(styleBtn?.dataset.fb7Swatch).toBe("pair");
    expect(styleBtn?.querySelector(".fb7-sw-box > .svz-fs-f + .svz-fs-s")).not.toBeNull();
    expect(styleBtn?.style.getPropertyValue("--c2")).toBe("#006e46");
    expect(styleBtn?.style.getPropertyValue("--c1")).toBe("#cceeda");
    styleBtn?.click();
    expect(openPicker).toHaveBeenCalledTimes(1);

    fb.destroy();
    life.close();
    el.remove();
  });
});
