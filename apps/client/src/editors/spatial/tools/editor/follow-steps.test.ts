// Le operazioni che `follow-steps.ts` crede ferme: nessuna deve inserire o
// togliere un elemento, o i percorsi di chi viene dopo passano a un altro.
import { describe, expect, it } from "vitest";
import { SceneEngine } from "../../scene/engine";
import { elementChildren, tagName, type ElementPart } from "../../scene/model";
import type { Op } from "../../scene/ops";
import { doc } from "../../scene/test-support";
import { LAYER } from "../test-support";
import { STILL } from "./follow-steps";

const TESTO = "ot1t1t1t1";
const FORMA = "oa1a1a1a1";
const GRUPPO = "ob2b2b2b2";
const VUOTO = "oc3c3c3c3";
const SFUMATURA = "gd4d4d4d4";
const DISEGNO = doc(
  `<title>P</title><defs><linearGradient id="${SFUMATURA}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000000"/><stop offset="1" stop-color="#ffffff"/></linearGradient></defs>`
  + `${LAYER}<rect id="${FORMA}" x="1" y="2" width="3" height="4" fill="url(#${SFUMATURA})"/><text id="${TESTO}" x="1" y="2" fill="#000000" font-size="16"><tspan x="1" dy="0">uno</tspan></text>`
  + `<g id="${GRUPPO}"><rect x="5" y="2" width="3" height="4" fill="#000000"/></g><g id="${VUOTO}"/><rect x="9" y="2" width="3" height="4" fill="#000000"/></g>`,
);

const CASI: Readonly<Record<string, readonly Op[]>> = {
  set: [
    { op: "set", id: FORMA, attrs: { fill: "#ff0000" } },
    { op: "set", id: FORMA, tag: "path", attrs: { x: null, y: null, width: null, height: null, d: "M1 2L4 6Z" } },
    { op: "set", id: GRUPPO, attrs: { transform: "translate(1 2)" } },
    { op: "set", id: VUOTO, attrs: { "fub:name": "Vuoto" } },
    { op: "set", id: SFUMATURA, attrs: { x2: "0.5" } },
    { op: "set", id: SFUMATURA, part: [1], attrs: { "stop-color": "#00ff00" } },
  ],
  text: [
    { op: "text", id: TESTO, lines: ["due", "righe"] },
    { op: "text", id: TESTO, lines: [["Il testo ", { text: "segue", attrs: { "font-weight": "bold" } }]] },
  ],
  ident: [
    { op: "ident", path: [2, 4], tag: "rect", id: "oe5e5e5e5" },
    { op: "ident", path: [2, 0], tag: "rect", id: null },
  ],
  page: [{ op: "page", viewBox: "0 0 50 50" }],
  anchor: [{ op: "anchor", digest: `sha256:${"a".repeat(64)}`, pages: 3 }],
};

/// L'albero dei figli che contano nei percorsi: di una foglia non si guarda
/// dentro.
const forma = (node: ElementPart): unknown => (node.kind === "container" ? [tagName(node) === "svg" ? "svg" : "g", elementChildren(node).map(forma)] : "foglia");

describe("le operazioni ferme", () => {
  it("hanno tutte il loro caso", () => {
    expect(Object.keys(CASI).sort()).toEqual([...STILL].sort());
  });

  it.each(Object.values(CASI).flat().map((op) => [JSON.stringify(op).slice(0, 90), op] as const))("%s non sposta nessun percorso, né annullata", (_nome, op) => {
    const engine = SceneEngine.open(DISEGNO);
    const prima = forma(engine.model!.root);
    const fatto = engine.apply(op);
    expect(fatto).toMatchObject({ outcome: "applied" });
    expect(engine.text).not.toBe(DISEGNO);
    expect(forma(engine.model!.root)).toEqual(prima);
    if (fatto.outcome !== "applied") return;
    engine.undo(fatto.undo);
    expect(engine.text).toBe(DISEGNO);
    expect(forma(engine.model!.root)).toEqual(prima);
  });
});
