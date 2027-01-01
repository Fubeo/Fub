// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { createTextEngine, type TextEngine } from "./engine";

function editor(): { ed: TextEngine; view: () => EditorView } {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const ed = createTextEngine(parent, { onChange: () => {}, onSelectionChange: () => {} });
  return {
    ed,
    view: () => {
      const v = EditorView.findFromDOM(parent);
      if (!v) throw new Error("l'editor non è montato");
      return v;
    },
  };
}

describe("revealByteOffset", () => {
  it("ferma la correzione di uno scorrimento rimesso appena prima", () => {
    const frames = new Map<number, FrameRequestCallback>();
    let next = 0;
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
      next += 1;
      frames.set(next, run);
      return next;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => void frames.delete(id));
    try {
      const { ed, view } = editor();
      ed.setDoc(Array.from({ length: 200 }, (_, i) => `riga ${i}`).join("\n"));
      const runFrames = (): void => {
        for (const [id, run] of [...frames]) {
          frames.delete(id);
          run(0);
        }
      };
      runFrames();
      const corrections = vi.spyOn(view(), "requestMeasure");
      const corrected = () => corrections.mock.calls.some(([request]) => request?.key === ed);

      ed.restoreScrollAnchor({ offset: 40, top: 0 });
      runFrames();
      expect(corrected()).toBe(true);
      corrections.mockClear();

      ed.restoreScrollAnchor({ offset: 40, top: 0 });
      ed.revealByteOffset(900);
      runFrames();
      expect(corrected()).toBe(false);
      ed.destroy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("porta un offset UTF-8 alla posizione giusta tra caratteri multibyte", () => {
    const { ed, view } = editor();
    const text = "prima 🎯 seconda";
    const before = "prima 🎯 ";

    ed.setDoc(text);
    ed.revealByteOffset(new TextEncoder().encode(before).length);

    expect(view().state.selection.main.anchor).toBe(before.length);
  });

  it("combina UTF-8 e CRLF nel ponte verso la posizione dell'editor", () => {
    const { ed, view } = editor();
    const text = "inizio\r\n🙂 café\r\nfine";
    const before = "inizio\r\n🙂 café\r\n";

    ed.setDoc(text);
    ed.revealByteOffset(new TextEncoder().encode(before).length);

    expect(view().state.selection.main.anchor).toBe("inizio\n🙂 café\n".length);
  });
});
