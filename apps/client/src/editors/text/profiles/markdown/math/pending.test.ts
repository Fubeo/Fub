import { describe, expect, it } from "vitest";
import { pendingStep } from "./pending";

const rules = { reads: () => true, inTable: true };

describe("uscire dalle parentesi che crescono", () => {
  it("«\\right|» chiude anche dove una riga di tabella ha scritto \\vert", () => {
    for (const close of ["|", "\\vert "]) {
      const open = "\\left\\vert a";
      const tex = `${open}\\right\\right${close}`;
      const out = pendingStep({ tex, caret: open.length + "\\right".length }, open.length, "|", rules);
      const closed = `${open}\\right\\vert `;
      expect(out).toEqual({ kind: "edit", state: { tex: closed, caret: closed.length } });
    }
  });

  it("fuori da una parentesi aperta «\\right» non entra da solo", () => {
    const tex = "a\\right";
    expect(pendingStep({ tex, caret: tex.length }, 1, "]", rules)).toBe("end");
  });
});
