// Prove per `editors/pdf/annotations.ts` (T17): tutti gli 8 tipi di segno, aggiungi/togli/cambia/scambia/ritira,
// annulla/ripeti, conteggio, sync esterno e compatibilità col formato della lavagna.
import { describe, expect, it, vi } from "vitest";
import { inkPath } from "../../ink/outline";
import { penBrush } from "../../ink/pens";
import { quantizeInk } from "../../ink/sample";
import { SceneEngine } from "../spatial/scene/engine";
import { strokeElem } from "../spatial/tools/edit";
import { noteElem } from "../spatial/tools/note";
import { box, createAnnotationStore, hit, moved, PDF_NOTE } from "./annotations";
import * as backdropModule from "./backdrop";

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

  it("dopo ogni gesto i segni sono quelli del file riletto, e il file non si riapre", () => {
    const names = { fubannId: "Bando.pdf.fubann", pdfId: "Bando.pdf" };
    const store = createAnnotationStore({ source: EMPTY_FUBANN, ...names });
    const texts = [store.text()];
    const step = (done: unknown): void => {
      expect(done).toBeTruthy();
      expect(open).not.toHaveBeenCalled();
      expect(backdrop).not.toHaveBeenCalled();
      const reread = createAnnotationStore({ source: store.text(), ...names });
      open.mockClear();
      backdrop.mockClear();
      expect(store.count()).toBe(reread.count());
      for (const page of [1, 2]) expect(store.items(page)).toEqual(reread.items(page));
      expect(store.notices()).toEqual(reread.notices());
      texts.push(store.text());
    };
    const open = vi.spyOn(SceneEngine, "open");
    const backdrop = vi.spyOn(backdropModule, "readBackdrop");
    try {
      const pen = store.add(1, { k: "pen", c: "#111111", s: 2, pts: [10, 10, 40, 20, 80, 30] })!;
      step(pen);
      const note = store.add(2, { k: "note", c: "giallo", x: 10, y: 10, text: "uno & due" })!;
      step(note);
      step(store.set(2, [{ id: note.id, patch: { x: 30, text: "tre" } }]));
      step(store.swap(1, new Set([pen.id]), [{ k: "rect", c: "#cc2222", s: 2, x: 1, y: 2, w: 30, h: 40 }]).length);
      step(store.del(2, new Set([note.id])));
      const written = [...texts];
      for (let at = written.length - 2; at >= 0; at--) {
        step(store.undo());
        expect(store.text()).toBe(written[at]);
      }
      for (let at = 1; at < written.length; at++) {
        step(store.redo());
        expect(store.text()).toBe(written[at]);
      }
    } finally {
      open.mockRestore();
      backdrop.mockRestore();
    }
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

  describe("cambiare un segno", () => {
    /// Un tratto della lavagna: pressione, tempi e inclinazione veri, l'ora in cui è nato.
    const scritto = (): string => {
      const samples = [0, 1, 2, 3, 4].map((i) => ({ x: 20 + i * 15, y: 40 + i * 4, p: 0.2 + i * 0.1, t: i * 17, a: 60, z: 30 }));
      const pen = strokeElem("otratto1x", "#1c1f1e", penBrush("fountain", 3, true), quantizeInk(samples), "2026-12-01T10:00:00.000Z");
      const seme = createAnnotationStore({ source: EMPTY_FUBANN, fubannId: "Bando.pdf.fubann", pdfId: "Bando.pdf", pageSize: () => [595, 842] });
      seme.add(1, { k: "rect", c: "#cc2222", s: 2, x: 200, y: 300, w: 60, h: 40, id: "odopo001x" });
      const attrs = Object.entries(pen.attrs).map(([k, v]) => `${k}="${v}"`).join(" ");
      return seme.text().replace(/(\s*)<rect /, `$1<path ${attrs.replace(" fill=", ` d="${inkPath(quantizeInk(samples), penBrush("fountain", 3, true))}" fill=`)}/>$1<rect `);
    };
    const apri = (source: string) => createAnnotationStore({ source, fubannId: "Bando.pdf.fubann", pdfId: "Bando.pdf", pageSize: () => [595, 842] });
    const attributo = (xml: string, nome: string): string | null => new RegExp(` ${nome}="([^"]*)"`).exec(/<path [^>]*otratto1x[^>]*>/.exec(xml)?.[0] ?? "")?.[1] ?? null;

    it("ricolorare un tratto gli lascia pressione, tempi, ora e posto nella pila", () => {
      const prima = scritto();
      const store = apri(prima);
      expect(store.items(1).map((m) => m.id)).toEqual(["otratto1x", "odopo001x"]);
      expect(store.set(1, [{ id: "otratto1x", patch: { c: "#d2332b" } }])).toBe(true);
      const dopo = store.text();
      expect(attributo(dopo, "fill")).toBe("#d2332b");
      for (const nome of ["fub:ink", "fub:brush", "fub:at", "d"]) expect(attributo(dopo, nome), nome).toBe(attributo(prima, nome));
      expect(store.items(1).map((m) => m.id)).toEqual(["otratto1x", "odopo001x"]);
      expect(store.undo()).toBe(true);
      expect(store.text()).toBe(prima);
    });

    it("spostare un tratto cambia solo le coordinate, e il contorno le segue", () => {
      const prima = scritto();
      const store = apri(prima);
      const segno = store.items(1)[0]!;
      expect(store.set(1, [{ id: segno.id, patch: moved(segno, 10, -5) }])).toBe(true);
      const nuovo = store.items(1)[0]!;
      expect(nuovo.samples?.map(({ p, t, a, z }) => [p, t, a, z])).toEqual(segno.samples?.map(({ p, t, a, z }) => [p, t, a, z]));
      expect(nuovo.pts?.slice(0, 2)).toEqual([30, 35]);
      expect(attributo(store.text(), "fub:at")).toBe("2026-12-01T10:00:00.000Z");
      expect(attributo(store.text(), "d")).not.toBe(attributo(prima, "d"));
      expect(store.items(1).map((m) => m.id)).toEqual(["otratto1x", "odopo001x"]);
    });

    it("una nota della lavagna si sposta con la sua etichetta, che segue il testo", () => {
      const nota = noteElem("onota001x", [50, 60], "#000000", { body: "Da firmare", label: "Da firmare" });
      const figlio = nota.children![0]!;
      const attrs = Object.entries(nota.attrs).map(([k, v]) => `${k}="${v}"`).join(" ");
      const source = scritto().replace(/(\s*)<rect /, `$1<text ${attrs}><tspan x="${figlio.attrs.x}" dy="0">Da firmare</tspan></text>$1<rect `);
      const store = apri(source);
      const segno = store.items(1).find((m) => m.k === "note")!;
      expect(store.set(1, [{ id: segno.id, patch: { ...moved(segno, 5, 5), text: "Firmata" } }])).toBe(true);
      expect(store.text()).toMatch(/<tspan x="55" dy="0">Firmata<\/tspan>/);
      expect(store.items(1).map((m) => m.id)).toEqual(["otratto1x", "onota001x", "odopo001x"]);
    });
  });

  it("l'evidenziatore si scrive largo com'è, e uno scritto largo quattro volte si rilegge giusto", () => {
    const apri = (source: string) => createAnnotationStore({ source, fubannId: "Bando.pdf.fubann", pdfId: "Bando.pdf", pageSize: () => [595, 842] });
    const store = apri(EMPTY_FUBANN);
    store.add(1, { k: "hi", c: "#ffe066", s: 12, pts: [20, 50, 120, 50] });
    expect(store.text()).toMatch(/fub:brush="[^"]*size=12[ ;"]/);
    expect(store.text()).toContain("fub:at=");
    // Com'era scritto prima: pennello di 48, i tempi inventati e nessuna ora.
    const vecchio = store.text().replace(/ fub:at="[^"]*"/, "").replace("size=12", "size=48");
    const riletto = apri(vecchio);
    const segno = riletto.items(1)[0]!;
    expect(segno.s).toBe(12);
    expect(riletto.set(1, [{ id: segno.id, patch: { c: "#a8ee9a" } }])).toBe(true);
    expect(riletto.text()).toMatch(/fub:brush="[^"]*size=12[ ;"]/);
    expect(riletto.items(1)[0]!.s).toBe(12);
  });

  it("il foglietto nuovo e il suo testo sono un passo solo, e annulla dice la pagina", () => {
    const store = createAnnotationStore({ source: EMPTY_FUBANN, fubannId: "Bando.pdf.fubann", pdfId: "Bando.pdf", pageSize: () => [595, 842] });
    const nota = store.add(3, { k: "note", c: "rosa", x: 10, y: 10, text: "" })!;
    expect(store.complete(3, nota.id, { text: "Ciao", c: "menta" })).toBe(true);
    expect(store.items(3)).toMatchObject([{ id: nota.id, text: "Ciao", c: "menta" }]);
    expect(store.undo()).toBe(true);
    expect(store.changedPage()).toBe(3);
    expect(store.count()).toBe(0);
    expect(store.canUndo()).toBe(false);
  });

  it("se il file non prende il foglietto finito, resta quello di prima col suo passo", () => {
    let commits = 0;
    const store = createAnnotationStore({
      source: EMPTY_FUBANN, fubannId: "Bando.pdf.fubann", pdfId: "Bando.pdf", pageSize: () => [595, 842],
      // Posa, toglie, e al rimettere dice di no.
      onCommit: () => (++commits === 3 ? {} : null),
    });
    const nota = store.add(3, { k: "note", c: "rosa", x: 10, y: 10, text: "prima" })!;
    expect(store.complete(3, nota.id, { text: "Ciao" })).toBe(false);
    expect(store.items(3)).toMatchObject([{ id: nota.id, text: "prima", c: "rosa" }]);
    // Il passo d'annulla è ancora quello della posa, e un altro tentativo riesce.
    expect(store.complete(3, nota.id, { text: "Ciao" })).toBe(true);
    expect(store.undo()).toBe(true);
    expect(store.count()).toBe(0);
  });

  describe("la versione del PDF", () => {
    const facts = (byte: string, pages: number) => ({ digest: "sha256:" + byte.repeat(64), pages });
    const open = (source: string, now: { facts: ReturnType<typeof facts> | null }) =>
      createAnnotationStore({ source, fubannId: "Bando.pdf.fubann", pdfId: "Bando.pdf", pageSize: () => [595, 842], pdfFacts: () => now.facts });
    const COVER = { k: "cover", c: "carta", x: 10, y: 10, w: 50, h: 20 } as const;

    it("il primo gesto la scrive nel file, nello stesso passo d'annulla", () => {
      const store = open(EMPTY_FUBANN, { facts: facts("a", 3) });
      store.add(1, COVER);
      expect(store.text()).toContain(`fub:digest="sha256:${"a".repeat(64)}"`);
      expect(store.text()).toContain('fub:pages="3"');
      expect(store.pdfChange()).toBeNull();
      expect(store.undo()).toBe(true);
      expect(store.text()).toBe(EMPTY_FUBANN);
    });

    it("saputa dopo il primo segno, la scrive il gesto dopo, anche se sposta soltanto", () => {
      const now: { facts: ReturnType<typeof facts> | null } = { facts: null };
      const store = open(EMPTY_FUBANN, now);
      const mark = store.add(1, COVER)!;
      expect(store.text()).not.toContain("fub:digest");
      now.facts = facts("a", 3);
      expect(store.set(1, [{ id: mark.id, patch: { x: 20 } }])).toBe(true);
      expect(store.text()).toContain("fub:digest");
    });

    it("un PDF cambiato si dice con le pagine, e un gesto non lo conferma da sé", () => {
      const now = { facts: facts("a", 3) };
      const store = open(EMPTY_FUBANN, now);
      store.add(1, COVER);
      now.facts = facts("b", 5);
      expect(store.pdfChange()).toEqual({ before: 3, after: 5 });
      store.add(1, { ...COVER, y: 60 });
      expect(store.text()).toContain("a".repeat(64));
      expect(store.pdfChange()).toEqual({ before: 3, after: 5 });
    });
  });

  describe("le forme della lavagna", () => {
    const withShape = (shape: string) =>
      createAnnotationStore({
        source: EMPTY_FUBANN.replace("</svg>", `  <g id="p0001" fub:page="1" fub:page-size="595 842">\n    ${shape}\n  </g>\n</svg>`),
        fubannId: "Bando.pdf.fubann",
        pdfId: "Bando.pdf",
        pageSize: () => [595, 842],
      });

    it.each([
      ['<rect id="s1" x="10" y="10" width="40" height="20" fill="#ffe066" fill-opacity="0.4" stroke="#cc2222" stroke-width="2"/>', { fill: "#ffe066", "fill-opacity": "0.4" }],
      ['<ellipse id="s1" cx="30" cy="20" rx="20" ry="10" fill="#ffe066" stroke="#cc2222" stroke-width="2"/>', { fill: "#ffe066" }],
      ['<line id="s1" x1="10" y1="10" x2="50" y2="20" stroke="#cc2222" stroke-width="2" stroke-opacity="0.5" stroke-dasharray="6 4"/>', { "stroke-opacity": "0.5", "stroke-dasharray": "6 4" }],
      ['<rect id="s1" x="10" y="10" width="40" height="20" fill="#ffe066" fill-opacity="0.4"/>', { "fill-opacity": "0.4" }],
    ])("tengono riempimento, opacità e tratteggio: %s", (shape, look) => {
      const store = withShape(shape);
      const [mark] = store.items(1);
      expect(mark!.look).toEqual(look);
      expect(store.set(1, [{ id: "s1", patch: { x: 12 } }])).toBe(true);
      for (const [name, value] of Object.entries(look)) expect(store.text()).toContain(`${name}="${value}"`);
      expect(store.items(1)[0]!.look).toEqual(look);
    });

    it.each(['transform="rotate(5)"', 'style="opacity:.2"', 'filter="url(#f)"'])("con %s restano nello sfondo", (extra) => {
      const store = withShape(`<rect id="s1" x="10" y="10" width="40" height="20" fill="none" stroke="#cc2222" ${extra}/>`);
      expect(store.items(1)).toEqual([]);
      expect(store.backdrop(1)).toContain('id="s1"');
    });
  });
});
