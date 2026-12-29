// «Incolla codice» su una lavagna che ha già gli id della lista (LIC T25): la
// traduzione in aggiornamenti o in copie, provata contro il nucleo vero.
import { beforeAll, describe, expect, it } from "vitest";

import { t } from "../../i18n/strings";
import SPEC_RS from "../../../../../crates/fub-canvas-core/src/spec.rs?raw";
import { asCopies, asUpdates, CARD_REFERENCES, codeClashes, NOT_CARD_REFERENCES, placedAt } from "./code-paste";
import { summaryText } from "./code-text";
import type { CanvasDocument } from "./model";
import { canvasCoreReady, openCoreNow, type CanvasCore, type CanvasIntentOp } from "./wasm/core";

beforeAll(async () => {
  await canvasCoreReady();
});

const BRUSH = "pf1 size=3 thinning=0.5 smoothing=0.5 streamline=0.5 taperStart=0 taperEnd=0 capStart=1 capEnd=1 sim=0 pen=ballpoint";
const stroke = (id: string, anchor: Record<string, unknown>, ink = "1 s100 cxy 4000,2500 120,40 95,-10") =>
  ({ id, tool: "pen", brush: BRUSH, color: "#0072b2", anchor, ink });

/** Due schede collegate, un gruppo, un tratto sulla prima e uno libero. */
const SOURCE = JSON.stringify({
  nodes: [
    { id: "g", type: "group", x: -40, y: -40, width: 800, height: 300, label: "G" },
    { id: "a", type: "text", x: 0, y: 0, width: 240, height: 160, text: "uno", "fub:ink": { v: 1, strokes: [stroke("s-a", { kind: "card", width: 240, height: 160 })] } },
    { id: "b", type: "text", x: 400, y: 0, width: 240, height: 160, text: "due", color: "4" },
  ],
  edges: [{ id: "e1", fromNode: "a", toNode: "b", label: "va", toEnd: "none" }],
  "fub:ink": { v: 1, strokes: [stroke("s-free", { kind: "free" }, "1 s100 cxy 80000,30000 1000,0")] },
});

function withCore<T>(source: string, run: (core: CanvasCore, doc: CanvasDocument) => T): T {
  const core = openCoreNow(source);
  if (!core) throw new Error("il nucleo non è carico");
  try {
    return run(core, core.model());
  } finally {
    core.close();
  }
}

/** Il testo che il nucleo scrive per `ops` su `source`. */
function written(source: string, ops: readonly unknown[], seed = 7n): string {
  return withCore(source, (core) => core.preview(core.compile(ops as CanvasIntentOp[], seed).patches));
}

describe("code-paste", () => {
  it("la lavagna copiata e incollata su sé stessa: tutto preso; aggiornando niente cambia", () => {
    withCore(SOURCE, (core, doc) => {
      const ops = JSON.parse(core.describe()) as unknown[];
      const clashes = codeClashes(doc, ops);
      expect(clashes).toEqual({ ok: true, clashes: { cards: ["g", "a", "b"], edges: ["e1"], strokes: 2 } });
      const update = asUpdates(doc, ops);
      expect([...update.updated]).toEqual(["g", "a", "b"]);
      const report = core.check(update.ops, 7n);
      expect(report.ok).toBe(true);
      expect(written(SOURCE, update.ops)).toBe(SOURCE);
    });
  });

  it("aggiornando, i campi cambiati si scrivono e i tratti cambiati si sostituiscono con lo stesso id", () => {
    withCore(SOURCE, (core, doc) => {
      const ops = JSON.parse(core.describe()) as Array<Record<string, unknown>>;
      const text = JSON.stringify(ops)
        .replace('"uno"', '"UNO"')
        .replace('"va"', '"vai"')
        .replace("1 s100 cxy 80000,30000 1000,0", "1 s100 cxy 80000,30000 2000,0");
      const update = asUpdates(doc, JSON.parse(text) as unknown[]);
      expect(core.check(update.ops, 7n).ok).toBe(true);
      const after = withCore(written(SOURCE, update.ops), (_, model) => model);
      expect(after.nodes.find((node) => node.id === "a")).toMatchObject({ text: "UNO", x: 0, y: 0 });
      expect(after.edges).toEqual([expect.objectContaining({ id: "e1", fromNode: "a", toNode: "b", label: "vai", toEnd: "none" })]);
      const free = (after as unknown as { "fub:ink": { strokes: Array<{ id: string; ink: string }> } })["fub:ink"].strokes;
      expect(free).toEqual([expect.objectContaining({ id: "s-free", ink: "1 s100 cxy 80000,30000 2000,0" })]);
    });
  });

  /** La lavagna con tre tratti liberi uno sull'altro, più quelli di `more`. */
  const stacked = (...more: unknown[]): string => JSON.stringify({
    nodes: [], edges: [],
    "fub:ink": { v: 1, strokes: [...["s1", "s2", "s3"].map((id) => stroke(id, { kind: "free" })), ...more] },
  });
  type Inked = { "fub:ink": { strokes: Array<{ id: string; color: string }> } };
  const looks = (source: string): string[] =>
    (JSON.parse(source) as Inked)["fub:ink"].strokes.map((item) => `${item.id} ${item.color}`);
  const red = (id: string) => ({ ...stroke(id, { kind: "free" }), color: "#d55e00" });

  it("aggiornando, un tratto cambiato resta sotto a quelli che aveva sopra, e uno nuovo va in cima", () => {
    const source = stacked();
    withCore(source, (core, doc) => {
      const list = [{ op: "add_strokes", layer: "board", strokes: [red("nuovo"), red("s2")] }];
      const update = asUpdates(doc, list, core.inkLayers());
      const report = core.check(update.ops as CanvasIntentOp[], 7n);
      expect(report.ok).toBe(true);
      // Riscrivere i tratti di sopra non li conta come cambiati.
      expect(summaryText(report.summary!, update.updated, update.restacked))
        .toBe([t("canvas.paste_code.strokes_added.one"), t("canvas.paste_code.strokes_changed.one")].join(", "));
      expect(looks(written(source, update.ops))).toEqual(["s1 #0072b2", "s2 #d55e00", "s3 #0072b2", "nuovo #d55e00"]);
    });
  });

  it("aggiornando, un tratto che Fub non disegna resta com'è e non ferma la lista", () => {
    const kept = { ...stroke("ignoto", { kind: "free" }), tool: "pennarello-di-domani" };
    const source = stacked(kept);
    withCore(source, (core, doc) => {
      const update = asUpdates(doc, [{ op: "add_strokes", layer: "board", strokes: [red("s2")] }], core.inkLayers());
      expect(core.check(update.ops as CanvasIntentOp[], 7n).ok).toBe(true);
      const after = JSON.parse(written(source, update.ops)) as Inked;
      expect(after["fub:ink"].strokes.filter((item) => item.id !== "ignoto").map((item) => item.id)).toEqual(["s1", "s2", "s3"]);
      expect(after["fub:ink"].strokes.find((item) => item.id === "ignoto")).toEqual(kept);
    });
  });

  it("aggiornando, il testo di un'altra scheda che nomina i tratti non cambia l'ordine sulla scheda", () => {
    const own = (id: string) => stroke(id, { kind: "card", width: 240, height: 160 });
    const source = JSON.stringify({
      nodes: [{ id: "a", type: "text", x: 0, y: 0, width: 240, height: 160, text: "uno", "fub:ink": { v: 1, strokes: ["s1", "s2"].map(own) } }],
      edges: [],
    });
    withCore(source, (core, doc) => {
      const layer = core.inkLayers()[0]!.layer;
      const update = asUpdates(doc, [
        { op: "add_strokes", layer, strokes: [{ ...own("s1"), color: "#d55e00" }] },
        { op: "add_card", node: { id: "n", type: "text", x: 400, y: 0, width: 240, height: 160, text: 'la chiave "fub:ink" del file' } },
      ], core.inkLayers());
      expect(core.check(update.ops as CanvasIntentOp[], 7n).ok).toBe(true);
      const after = JSON.parse(written(source, update.ops)) as { nodes: Inked[] };
      expect(after.nodes[0]!["fub:ink"].strokes.map((item) => `${item.id} ${item.color}`)).toEqual(["s1 #d55e00", "s2 #0072b2"]);
    });
  });

  it("aggiornando, una lista che cancella altri tratti dello stesso livello resta valida", () => {
    const source = stacked();
    withCore(source, (core, doc) => {
      const update = asUpdates(doc, [
        { op: "erase_strokes", layer: "board", ids: ["s3"] },
        { op: "add_strokes", layer: "board", strokes: [red("s1")] },
      ], core.inkLayers());
      expect(core.check(update.ops as CanvasIntentOp[], 7n).ok).toBe(true);
      expect(looks(written(source, update.ops)).sort()).toEqual(["s1 #d55e00", "s2 #0072b2"]);
    });
  });

  it("come copie: ids nuovi per schede e archi, i riferimenti seguono, i tratti liberi presi perdono l'id", () => {
    withCore(SOURCE, (core, doc) => {
      const ops = JSON.parse(core.describe()) as unknown[];
      const copies = asCopies(doc, ops, 7n);
      expect(copies).toEqual(asCopies(doc, ops, 7n));
      const report = core.check(copies, 7n);
      expect(report.ok).toBe(true);
      const after = withCore(written(SOURCE, copies), (_, model) => model);
      expect(after.nodes).toHaveLength(6);
      expect(after.edges).toHaveLength(2);
      const fresh = after.nodes.slice(3);
      expect(fresh.map((node) => node.id).filter((id) => ["g", "a", "b"].includes(id))).toEqual([]);
      const byText = (text: string) => fresh.find((node) => (node as { text?: string }).text === text)!;
      const edge = after.edges[1]!;
      expect([edge.fromNode, edge.toNode]).toEqual([byText("uno").id, byText("due").id]);
      // Il tratto della scheda va con la copia della scheda.
      expect((byText("uno") as unknown as { "fub:ink"?: { strokes: unknown[] } })["fub:ink"]?.strokes).toHaveLength(1);
      const free = (after as unknown as { "fub:ink": { strokes: Array<{ id: string }> } })["fub:ink"].strokes;
      expect(free).toHaveLength(2);
      expect(free[1]!.id).not.toBe("s-free");
    });
  });

  it("incollare due volte un tratto di una scheda con lo stesso seme gli dà due id diversi", () => {
    const ops = [{ op: "add_strokes", layer: { node: "a" }, strokes: [stroke("s-a", { kind: "card", width: 240, height: 160 })] }];
    const once = withCore(SOURCE, (_, doc) => written(SOURCE, asCopies(doc, ops, 7n)));
    withCore(once, (core, doc) => {
      const again = asCopies(doc, ops, 7n);
      expect(core.check(again as never, 7n)).toMatchObject({ ok: true });
    });
  });

  it("i riferimenti di un'operazione seguono la copia, i lati di `sides` no", () => {
    withCore(SOURCE, (_, doc) => {
      const copies = asCopies(doc, [
        { op: "add_card", id: "a", text: "x" },
        { op: "connect", from: "a", to: "b", sides: { from: "right", to: "left" } },
        { op: "move", ids: ["a", "b"], dx: 10, dy: 0 },
      ], 7n) as Array<Record<string, unknown>>;
      const fresh = copies[0]!.id as string;
      expect(fresh).toMatch(/^[0-9a-f]{16}$/);
      expect(copies[1]).toEqual({ op: "connect", from: fresh, to: "b", sides: { from: "right", to: "left" } });
      expect(copies[2]).toEqual({ op: "move", ids: [fresh, "b"], dx: 10, dy: 0 });
    });
  });

  it("una scheda contro un arco o un altro tipo non si traduce", () => {
    withCore(SOURCE, (_, doc) => {
      expect(codeClashes(doc, [{ op: "add_card", id: "e1", text: "x" }]))
        .toEqual({ ok: false, kind: { index: 0, id: "e1", kind: "edge" } });
      expect(codeClashes(doc, [{ op: "connect", id: "a", from: "a", to: "b" }]))
        .toEqual({ ok: false, kind: { index: 0, id: "a", kind: "text" } });
      expect(codeClashes(doc, [{ op: "add_card", id: "g", text: "x" }]))
        .toEqual({ ok: false, kind: { index: 0, id: "g", kind: "group" } });
      expect(codeClashes(doc, [{ op: "add_card", text: "x" }])).toEqual({ ok: true, clashes: null });
    });
  });
});

/** I campi di ogni operazione di `OPS` (spec.rs) con un tipo che può portare id: `id`, `ids`, `layer`, `node`, `edge`, `patch`, `InkOn`. */
function specIdFields(source: string): Map<string, string[]> {
  const start = source.indexOf("pub const OPS");
  const body = source.slice(start, source.indexOf("\n];", start));
  const out = new Map<string, string[]>();
  for (const block of body.split(/\n {4}OpSpec \{/).slice(1)) {
    const name = /name: "([a-z_]+)"/.exec(block)![1]!;
    const fields = [
      ...block.matchAll(/(?:(?:required|optional)\(|FieldSpec\s*\{\s*name:)\s*"([a-zA-Z_]+)",\s*(?:kind:\s*)?FieldKind::([A-Za-z]+)/g),
    ]
      .filter((match) => ["Id", "Ids", "Layer", "Node", "Edge", "Patch", "InkOn"].includes(match[2]!))
      .map((match) => match[1]!);
    out.set(name, fields);
  }
  return out;
}

describe("i riferimenti delle copie e `OPS` del nucleo", () => {
  it("ogni campo id di `OPS` è un riferimento o non lo è, dichiarato; la tabella non nomina campi che `OPS` non ha", () => {
    const spec = specIdFields(SPEC_RS);
    expect(spec.size).toBeGreaterThan(20);
    expect(spec.get("align")).toEqual(["ids"]);
    for (const [op, fields] of spec) {
      const declared = new Set([...(CARD_REFERENCES[op] ?? []), ...(NOT_CARD_REFERENCES[op] ?? [])].map((path) => path.split(".")[0]));
      for (const field of fields) expect(declared.has(field), `${op}.${field}`).toBe(true);
    }
    for (const [op, paths] of Object.entries({ ...CARD_REFERENCES, ...NOT_CARD_REFERENCES })) {
      expect(spec.has(op), op).toBe(true);
      for (const path of paths) expect(spec.get(op), `${op}.${path}`).toContain(path.split(".")[0]);
    }
    for (const [op, paths] of Object.entries(NOT_CARD_REFERENCES)) {
      for (const path of paths) expect(CARD_REFERENCES[op] ?? [], `${op}.${path}`).not.toContain(path);
    }
  });

  it("`align.to` uguale a un id copiato non si rinomina; `ids` sì", () => {
    const source = JSON.stringify({
      nodes: [{ id: "left", type: "text", x: 0, y: 0, width: 100, height: 60, text: "l" }],
      edges: [],
    });
    withCore(source, (core, doc) => {
      const copies = asCopies(doc, [
        { op: "add_card", id: "left", text: "copia", x: 0, y: 200 },
        { op: "add_card", id: "other", text: "altra", x: 300, y: 200 },
        { op: "align", ids: ["left", "other"], to: "left" },
      ], 7n) as Array<Record<string, unknown>>;
      const fresh = copies[0]!.id as string;
      expect(fresh).not.toBe("left");
      expect(copies[2]).toEqual({ op: "align", ids: [fresh, "other"], to: "left" });
      expect(core.check(copies, 7n).ok).toBe(true);
    });
  });

  it("con `place` il blocco si sposta come Ctrl+V: le schede e, con un `move_strokes`, i tratti liberi", () => {
    withCore(SOURCE, (core, doc) => {
      const ops = JSON.parse(core.describe()) as unknown[];
      const at = { x: 1000, y: 800 };
      const copies = asCopies(doc, ops, 7n, placedAt(at));
      expect(core.check(copies, 7n).ok).toBe(true);
      const after = withCore(written(SOURCE, copies), (_, model) => model);
      const fresh = after.nodes.slice(3);
      // L'angolo del blocco (schede e tratti) cade in `at`: il gruppo è il più in alto a sinistra.
      const group = fresh.find((node) => node.type === "group")!;
      expect([group.x, group.y]).toEqual([at.x, at.y]);
      const dx = at.x - -40;
      const dy = at.y - -40;
      for (const [index, node] of fresh.entries()) {
        const original = after.nodes[index]!;
        expect([node.x, node.y]).toEqual([original.x + dx, original.y + dy]);
      }
      const free = (after as unknown as { "fub:ink": { strokes: Array<{ id: string; ink: string }> } })["fub:ink"].strokes;
      expect(free).toHaveLength(2);
      const head = (ink: string) => ink.split(" ")[3]!.split(",").map(Number);
      expect(head(free[1]!.ink)).toEqual([head(free[0]!.ink)[0]! + dx * 100, head(free[0]!.ink)[1]! + dy * 100]);
    });
  });

  it("un tratto libero con un id nuovo è seguito da ciò che la lista gli fa dopo; prima della sua nascita no", () => {
    withCore(SOURCE, (core, doc) => {
      const free = (JSON.parse(SOURCE) as { "fub:ink": { strokes: unknown[] } })["fub:ink"].strokes[0]!;
      const copies = asCopies(doc, [
        { op: "restyle_strokes", layer: "board", ids: ["s-free"], color: "#0072b2" },
        { op: "add_strokes", layer: "board", strokes: [free] },
        { op: "move_strokes", layer: "board", ids: ["s-free"], dx: 10, dy: 0 },
        { op: "restyle_strokes", layer: "board", ids: ["s-free"], color: "#d55e00" },
        { op: "erase_strokes", layer: "a", ids: ["s-free"] },
        { op: "erase_strokes", layer: "board", ids: ["s-free"] },
      ], 7n) as Array<{ ids?: string[]; strokes?: Array<{ id: string }> }>;
      const fresh = copies[1]!.strokes![0]!.id;
      expect(fresh).not.toBe("s-free");
      expect(copies.map((op) => op.ids?.[0])).toEqual(["s-free", undefined, fresh, fresh, "s-free", fresh]);
      // Il tratto della lavagna resta: si toglie la copia.
      const after = JSON.parse(written(SOURCE, [copies[1], copies[5]])) as { "fub:ink": { strokes: Array<{ id: string }> } };
      expect(after["fub:ink"].strokes.map((stroke) => stroke.id)).toEqual(["s-free"]);
      expect(core.check(copies.slice(0, 4), 7n).ok).toBe(true);
    });
  });

  it("un tratto che la scheda ha già prende un id nuovo, e ciò che viene dopo lo segue", () => {
    withCore(SOURCE, (core, doc) => {
      const node = (JSON.parse(SOURCE) as { nodes: Array<{ id: string; "fub:ink"?: { strokes: unknown[] } }> }).nodes.find((item) => item.id === "a")!;
      const ops = [
        { op: "add_strokes", layer: { node: "a" }, strokes: [node["fub:ink"]!.strokes[0]!] },
        { op: "restyle_strokes", layer: { node: "a" }, ids: ["s-a"], color: "#d55e00" },
        { op: "move_strokes", layer: { node: "a" }, to: "board", ids: ["s-a"], dx: 0, dy: 0 },
        { op: "erase_strokes", layer: "board", ids: ["s-a"] },
      ];
      expect(core.check(ops, 7n).ok).toBe(false);
      const copies = asCopies(doc, ops, 7n) as Array<{ ids?: string[]; strokes?: Array<{ id: string }> }>;
      const fresh = copies[0]!.strokes![0]!.id;
      expect(fresh).not.toBe("s-a");
      expect(copies.slice(1).map((op) => op.ids)).toEqual([[fresh], [fresh], [fresh]]);
      expect(core.check(copies, 7n).ok).toBe(true);
    });
  });

  it("un tratto disegnato sulla scheda copiata va sulla copia, non sull'originale", () => {
    withCore(SOURCE, (core, doc) => {
      const copies = asCopies(doc, [
        { op: "add_card", id: "a", text: "copia", x: 0, y: 240, width: 240, height: 160 },
        { op: "draw", on: "a", shape: { kind: "line", x1: 10, y1: 10, x2: 120, y2: 10 } },
        { op: "erase_along", on: "a", points: [[35, 25], [50, 25]], size: 20 },
      ], 7n) as Array<Record<string, unknown>>;
      const fresh = copies[0]!.id as string;
      expect(fresh).not.toBe("a");
      expect(copies[1]!.on).toBe(fresh);
      expect(copies[2]!.on).toBe(fresh);
      expect(core.check(copies, 7n).ok).toBe(true);
      const before = (doc.nodes.find((node) => node.id === "a") as unknown as { "fub:ink": { strokes: Array<{ id: string }> } })["fub:ink"].strokes;
      const after = withCore(written(SOURCE, copies), (_, model) => model);
      const original = (after.nodes.find((node) => node.id === "a") as unknown as { "fub:ink": { strokes: Array<{ id: string }> } })["fub:ink"].strokes;
      expect(original.map((item) => item.id)).toEqual(["s-a"]);
      expect(original).toEqual(before);
    });
  });

  it("la pagina di una scheda copiata segue la copia", () => {
    withCore(SOURCE, (_, doc) => {
      const copies = asCopies(doc, [
        { op: "add_card", id: "a", text: "x" },
        { op: "draw", on: { card: "a", page: 2 }, points: [[10, 20], [30, 40]] },
        { op: "erase_along", on: { card: "a", page: 2 }, points: [[10, 20], [30, 40]], size: 8 },
      ], 7n) as Array<Record<string, unknown>>;
      const fresh = copies[0]!.id as string;
      expect(fresh).not.toBe("a");
      expect(copies[1]!.on).toEqual({ card: fresh, page: 2 });
      expect(copies[2]!.on).toEqual({ card: fresh, page: 2 });
    });
  });

  it("le parole auto e board non sono id", () => {
    const source = JSON.stringify({
      nodes: [
        { id: "board", type: "text", x: 0, y: 0, width: 120, height: 80, text: "b" },
        { id: "auto", type: "text", x: 200, y: 0, width: 120, height: 80, text: "a" },
      ],
      edges: [],
    });
    withCore(source, (core, doc) => {
      const copies = asCopies(doc, [
        { op: "add_card", id: "board", text: "copia b", x: 0, y: 200 },
        { op: "add_card", id: "auto", text: "copia a", x: 200, y: 200 },
        { op: "draw", on: "board", points: [[10, 10], [50, 10]] },
        { op: "draw", on: "auto", points: [[10, 30], [50, 30]] },
        { op: "erase_along", on: "board", points: [[10, 10], [50, 10]], size: 8 },
      ], 7n) as Array<Record<string, unknown>>;
      expect(copies[0]!.id).not.toBe("board");
      expect(copies[1]!.id).not.toBe("auto");
      expect(copies[2]!.on).toBe("board");
      expect(copies[3]!.on).toBe("auto");
      expect(copies[4]!.on).toBe("board");
      expect(core.check(copies, 7n).ok).toBe(true);
    });
  });

  it("con place i tratti disegnati in coordinate della lavagna si spostano col blocco", () => {
    withCore(SOURCE, (core, doc) => {
      const input = [
        { op: "add_card", id: "a", text: "copia", x: 10, y: 20, width: 240, height: 160 },
        { op: "draw", points: [[10, 20, 0.7], [30, 40]] },
        { op: "draw", on: "board", shape: { kind: "line", x1: 1, y1: 2, x2: 11, y2: 22 } },
        { op: "draw", on: "board", shape: { kind: "arrow", x1: 3, y1: 4, x2: 33, y2: 44 } },
        { op: "draw", on: "board", shape: { kind: "rect", x: 5, y: 6, width: 70, height: 80 } },
        { op: "draw", on: "board", shape: { kind: "ellipse", x: 7, y: 8, width: 90, height: 100 } },
        { op: "draw", on: "board", shape: { kind: "polygon", points: [[1, 2], [30, 2], [15, 25]] } },
        { op: "draw", on: "board", shape: { kind: "star", cx: 50, cy: 60, r: 20, tips: 5 } },
        { op: "erase_along", on: "auto", points: [[12, 34], [56, 78]], size: 16 },
        { op: "draw", on: "a", points: [[5, 10, 0.4], [25, 30]] },
      ];
      const copies = asCopies(doc, input, 7n, placedAt({ x: 110, y: 220 })) as Array<Record<string, unknown>>;
      const fresh = copies[0]!.id as string;
      expect(fresh).not.toBe("a");
      expect([copies[0]!.x, copies[0]!.y]).toEqual([110, 220]);
      expect(copies[1]).toEqual({ op: "draw", points: [[110, 220, 0.7], [130, 240]] });
      expect(copies[2]).toEqual({ op: "draw", on: "board", shape: { kind: "line", x1: 101, y1: 202, x2: 111, y2: 222 } });
      expect(copies[3]).toEqual({ op: "draw", on: "board", shape: { kind: "arrow", x1: 103, y1: 204, x2: 133, y2: 244 } });
      expect(copies[4]).toEqual({ op: "draw", on: "board", shape: { kind: "rect", x: 105, y: 206, width: 70, height: 80 } });
      expect(copies[5]).toEqual({ op: "draw", on: "board", shape: { kind: "ellipse", x: 107, y: 208, width: 90, height: 100 } });
      expect(copies[6]).toEqual({ op: "draw", on: "board", shape: { kind: "polygon", points: [[101, 202], [130, 202], [115, 225]] } });
      expect(copies[7]).toEqual({ op: "draw", on: "board", shape: { kind: "star", cx: 150, cy: 260, r: 20, tips: 5 } });
      expect(copies[8]).toEqual({ op: "erase_along", on: "auto", points: [[112, 234], [156, 278]], size: 16 });
      expect(copies[9]).toEqual({ op: "draw", on: fresh, points: [[5, 10, 0.4], [25, 30]] });
      expect(core.check(copies, 7n).ok).toBe(true);
      // L'oggetto ricevuto non si modifica mai.
      expect(input[1]).toEqual({ op: "draw", points: [[10, 20, 0.7], [30, 40]] });
      expect(input[6]).toEqual({ op: "draw", on: "board", shape: { kind: "polygon", points: [[1, 2], [30, 2], [15, 25]] } });
    });
  });

  it("con place una geometria malformata torna invariata senza eccezioni", () => {
    withCore(SOURCE, (_, doc) => {
      const copies = asCopies(doc, [
        { op: "add_card", id: "a", text: "copia", x: 10, y: 20 },
        { op: "draw", points: [["x", 20]] },
        { op: "draw", on: "board", shape: { kind: "triangle", x: 1, y: 2 } },
        { op: "draw", on: "board", shape: { kind: "line", x1: 1, y1: "no", x2: 10, y2: 20 } },
      ], 7n, placedAt({ x: 110, y: 220 }));
      expect(copies[1]).toEqual({ op: "draw", points: [["x", 20]] });
      expect(copies[2]).toEqual({ op: "draw", on: "board", shape: { kind: "triangle", x: 1, y: 2 } });
      expect(copies[3]).toEqual({ op: "draw", on: "board", shape: { kind: "line", x1: 1, y1: "no", x2: 10, y2: 20 } });
    });
  });
});
