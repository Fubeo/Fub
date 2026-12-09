// Prove per `editors/pdf/annotations.ts` (T17): tutti gli 8 tipi di segno, aggiungi/togli/cambia/scambia/ritira,
// annulla/ripeti, conteggio, sync esterno e compatibilità col formato della lavagna.
import { describe, expect, it } from "vitest";
import { box, createAnnotationStore, hit, moved, PDF_NOTE } from "./annotations";

const EMPTY_FUBANN = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="Bando.pdf">
  <title>Bando</title>
</svg>
`;

describe("editors/pdf/annotations", () => {
  it("aggiunge e rilegge tutti gli 8 tipi di segno, aggiorna il conteggio e scrive il formato .fubann", () => {
    const store = createAnnotationStore({
      source: EMPTY_FUBANN,
      fubannId: "Bando.pdf.fubann",
      pdfId: "Bando.pdf",
      pageSize: () => [595, 842],
    });
    expect(store.writable()).toBe(true);
    expect(store.count()).toBe(0);

    const pen = store.add(1, { k: "pen", c: "#111111", s: 2, pts: [10, 10, 40, 20, 80, 30] });
    const hi = store.add(1, { k: "hi", c: "#ffe066", s: 12, pts: [20, 50, 120, 50] });
    const rect = store.add(1, { k: "rect", c: "#cc2222", s: 2, x: 10, y: 80, w: 60, h: 40 });
    const ell = store.add(1, { k: "ellipse", c: "#2255cc", s: 2, x: 90, y: 80, w: 50, h: 30 });
    const line = store.add(1, { k: "line", c: "#228844", s: 2, x: 10, y: 140, x2: 100, y2: 160 });
    const arrow = store.add(1, { k: "arrow", c: "#228844", s: 2, x: 10, y: 180, x2: 100, y2: 200 });
    const cover = store.add(1, { k: "cover", c: "carta", x: 10, y: 220, w: 80, h: 24 });
    const note = store.add(1, { k: "note", c: "rosa", x: 200, y: 220, text: "Controllare firma" });

    expect([pen, hi, rect, ell, line, arrow, cover, note].every(Boolean)).toBe(true);
    expect(store.count()).toBe(8);
    expect(store.items(1).map((m) => m.k)).toEqual([
      "pen",
      "hi",
      "rect",
      "ellipse",
      "line",
      "arrow",
      "cover",
      "note",
    ]);

    const xml = store.text();
    expect(xml).toContain('fub:page="1"');
    expect(xml).toContain('fub:tool="highlighter"');
    expect(xml).toContain('fub:shape="arrow"');
    expect(xml).toContain('fill="#ffffff"'); // copertura "carta"
    expect(xml).toContain('fub:note-color="pink"'); // foglietto "rosa"

    // Rilettura da zero produce gli stessi 8 segni con "carta" e "rosa".
    const reloaded = createAnnotationStore({
      source: xml,
      fubannId: "Bando.pdf.fubann",
      pdfId: "Bando.pdf",
    });
    expect(reloaded.count()).toBe(8);
    expect(reloaded.items(1).find((m) => m.k === "cover")?.c).toBe("carta");
    expect(reloaded.items(1).find((m) => m.k === "note")?.c).toBe("rosa");
  });

  it("supporta set, del, swap, retract, undo e redo; sync esterno non entra nell'annulla", () => {
    const store = createAnnotationStore({
      source: EMPTY_FUBANN,
      fubannId: "Bando.pdf.fubann",
      pdfId: "Bando.pdf",
    });
    const r = store.add(1, { k: "rect", c: "#111111", s: 2, x: 10, y: 10, w: 40, h: 30 })!;
    expect(store.set(1, [{ id: r.id, patch: { x: 50, y: 60 } }])).toBe(true);
    expect(store.items(1)[0]!.x).toBe(50);

    // Swap in un passo solo (es. lazo -> forma)
    const swapped = store.swap(1, new Set([r.id]), [{ k: "ellipse", c: "#111111", s: 2, x: 50, y: 60, w: 40, h: 30 }]);
    expect(swapped.length).toBe(1);
    expect(store.items(1)[0]!.k).toBe("ellipse");

    // Undo ripristina il rect, redo torna all'ellipse
    expect(store.undo()).toBe(true);
    expect(store.items(1)[0]!.k).toBe("rect");
    expect(store.redo()).toBe(true);
    expect(store.items(1)[0]!.k).toBe("ellipse");

    // Retract toglie un'aggiunta senza lasciarla nel redo
    const n = store.add(1, { k: "note", c: "giallo", x: 10, y: 10, text: "" })!;
    expect(store.count()).toBe(2);
    expect(store.retract(1, n.id)).toBe(true);
    expect(store.count()).toBe(1);
    expect(store.canRedo()).toBe(false);

    // Delete
    expect(store.del(1, new Set([swapped[0]!.id]))).toBe(true);
    expect(store.count()).toBe(0);

    // Sync esterno aggiorna i segni senza toccare la pila undo
    const beforeUndo = store.canUndo();
    store.sync(EMPTY_FUBANN);
    expect(store.canUndo()).toBe(beforeUndo);
  });

  it("bloccato dalla shell non cambia i segni, annulla compreso; sbloccato torna a scrivere", () => {
    const store = createAnnotationStore({
      source: EMPTY_FUBANN,
      fubannId: "Bando.pdf.fubann",
      pdfId: "Bando.pdf",
    });
    const r = store.add(1, { k: "rect", c: "#111111", s: 2, x: 10, y: 10, w: 40, h: 30 })!;
    const before = store.text();
    let emitted = 0;
    store.subscribe(() => emitted++);
    store.setLocked(true);
    expect(emitted).toBe(1);
    expect(store.writable()).toBe(false);
    expect(store.add(1, { k: "rect", c: "#111111", s: 2, x: 0, y: 0, w: 5, h: 5 })).toBeNull();
    expect(store.set(1, [{ id: r.id, patch: { x: 90 } }])).toBe(false);
    expect(store.del(1, new Set([r.id]))).toBe(false);
    expect(store.undo()).toBe(false);
    expect(store.text()).toBe(before);
    store.setLocked(false);
    expect(store.writable()).toBe(true);
    expect(store.undo()).toBe(true);
    expect(store.count()).toBe(0);
  });

  it("geometria pura: box, hit e moved", () => {
    const n = { id: "a", k: "note" as const, c: "giallo", x: 100, y: 200, text: "ciao" };
    expect(box(n)).toEqual([100, 200, 100 + PDF_NOTE, 200 + PDF_NOTE]);
    expect(hit(n, 110, 210, 2)).toBe(true);
    expect(hit(n, 50, 50, 2)).toBe(false);
    expect(moved(n, 15, -5)).toEqual({ x: 115, y: 195 });
  });
});
