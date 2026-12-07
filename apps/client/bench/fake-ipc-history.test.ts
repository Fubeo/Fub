import { describe, expect, it } from "vitest";
import { acceptsHistoryTree, HISTORY_TREE_NS, type HistoryTreePayload } from "../src/host/contract-history";
import { createFakeHistoryModel } from "./fake-ipc-history";

function payloadOf(node: { node: string; ns?: string; payload?: unknown }): HistoryTreePayload {
  expect(node.node).toBe("custom");
  expect(node.ns).toBe(HISTORY_TREE_NS);
  expect(acceptsHistoryTree(node.payload)).toBe(true);
  return node.payload as HistoryTreePayload;
}

describe("fake-ipc-history", () => {
  it("rende un payload conforme a fub:history-tree con rami, piega e testo conservato", () => {
    const model = createFakeHistoryModel();
    const p = payloadOf(model.render("Nota.md"));
    expect(p.versions.length).toBe(11);
    expect(p.versions.some((v) => typeof v.note === "string")).toBe(true);
    expect(p.head).toBe(p.versions[0]!.ts);
  });

  it("restore_now su un ramo sposta head e offre undo; undo_restore torna alla testa di prima", () => {
    const model = createFakeHistoryModel();
    const initial = payloadOf(model.render("Nota.md"));
    const prevHead = initial.head!;
    const branchTip = initial.versions.find((v) => v.ts !== prevHead && !v.note)!;

    const afterRestore = model.action("Nota.md", "restore_now", { doc: "Nota.md", ts: branchTip.ts });
    expect(afterRestore.kind).toBe("replace");
    if (afterRestore.kind !== "replace") return;
    const p1 = payloadOf(afterRestore.root);
    expect(p1.head).toBe(branchTip.ts);
    expect(p1.undo?.ts).toBe(branchTip.ts);

    const afterUndo = model.action("Nota.md", "undo_restore", { doc: "Nota.md" });
    expect(afterUndo.kind).toBe("replace");
    if (afterUndo.kind !== "replace") return;
    const p2 = payloadOf(afterUndo.root);
    expect(p2.head).toBe(prevHead);
    expect(p2.undo).toBeUndefined();
  });

  it("preview e compare aprono l'anteprima e copy restituisce l'intento appunti", () => {
    const model = createFakeHistoryModel();
    const initial = payloadOf(model.render("Nota.md"));
    const target = initial.versions[2]!;

    const u1 = model.action("Nota.md", "compare", { doc: "Nota.md", ts: target.ts });
    expect(u1.kind).toBe("replace");
    if (u1.kind !== "replace") return;
    const p1 = payloadOf(u1.root);
    expect(p1.preview?.ts).toBe(target.ts);
    expect(p1.preview?.compare).toBe(true);
    expect(typeof p1.preview?.current).toBe("string");

    const u2 = model.action("Nota.md", "copy", { doc: "Nota.md", ts: target.ts });
    expect(u2.kind).toBe("custom");
    if (u2.kind === "custom") {
      expect(u2.ns).toBe("fub.clipboard.text");
    }
  });

  it("modalità binario produce anteprima binary senza toggle né copy", () => {
    const model = createFakeHistoryModel("binario");
    const initial = payloadOf(model.render("allegato.pdf"));
    const target = initial.versions[1]!;
    const u = model.action("allegato.pdf", "preview", { doc: "allegato.pdf", ts: target.ts });
    expect(u.kind).toBe("replace");
    if (u.kind !== "replace") return;
    const p = payloadOf(u.root);
    expect(p.preview?.kind).toBe("binary");
    expect(p.preview?.toggle).toBeUndefined();
    expect(p.preview?.copy).toBeUndefined();
  });
});
