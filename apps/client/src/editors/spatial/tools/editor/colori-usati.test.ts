import { describe, expect, it } from "vitest";
import type { ContainerNode } from "../../scene/model";
import { doc } from "../../scene/test-support";
import { gesture, NewIds } from "../edit";
import { LAYER, open } from "../test-support";
import { coloriUsatiNelDisegno, normalizzaColoreHex, ricoloraColoreOps } from "./colori-usati";

const wrap = (body: string) => doc(`${LAYER}${body}</g>`);

describe("tools/editor/colori-usati (Piano 8 T15)", () => {
  it("conta riempimenti e contorni unificando forme equivalenti, esclude none/currentColor e taglia ai primi 8", () => {
    const rects = Array.from({ length: 12 }, (_, i) => {
      const hex = `#${(i + 1).toString(16).padStart(2, "0")}4488`;
      return `<rect id="oc${i}" x="${i * 10}" y="0" width="8" height="8" fill="${hex}"/>`;
    }).join("");
    const source = wrap(
      `<rect id="oa" x="0" y="0" width="20" height="20" fill="#F00" stroke="#00ff00"/>` +
        `<rect id="ob" x="30" y="0" width="20" height="20" fill="#ff0000" stroke="#f00"/>` +
        `<rect id="on" x="60" y="0" width="20" height="20" fill="none" stroke="currentColor"/>` +
        rects,
    );
    const { engine } = open(source);
    const list = coloriUsatiNelDisegno(engine.model!, (node) => engine.revision(node));

    expect(normalizzaColoreHex("#F00")).toBe("#ff0000");
    expect(normalizzaColoreHex("none")).toBeNull();
    expect(normalizzaColoreHex("currentColor")).toBeNull();

    expect(list).toHaveLength(8);
    expect(list[0]).toEqual({ color: "#ff0000", uses: 2, fills: 2, strokes: 1 });
    expect(list.some((c) => c.color === "#00ff00" && c.fills === 0 && c.strokes === 1)).toBe(true);
  });

  it("dopo una modifica conta i colori nuovi, e un livello che non cambia si riprende", () => {
    const source = doc(`${LAYER}<rect id="a" x="0" y="0" width="8" height="8" fill="#ff0000"/></g><g id="l2" fub:layer="Livello 2"><rect id="b" x="0" y="0" width="8" height="8" fill="#00ff00"/></g>`);
    const { engine } = open(source);
    const revision = (node: ContainerNode): number => engine.revision(node);
    const colors = (): string[] => coloriUsatiNelDisegno(engine.model!, revision).map((c) => c.color);
    expect(colors()).toEqual(["#ff0000", "#00ff00"]);
    const first = engine.model!.root.parts.find((part) => typeof part !== "string" && part.kind === "container" && part.facts.id === "l1");
    const applied = engine.apply(gesture([{ op: "set", id: "b", attrs: { fill: "#0000ff" } }])!);
    expect(applied.outcome).toBe("applied");
    expect(colors()).toEqual(["#ff0000", "#0000ff"]);
    // Il primo livello non è cambiato: il suo conto si riprende.
    expect(engine.revision(first as ContainerNode)).toBe(0);
    // Annullare riporta i colori di prima.
    if (applied.outcome === "applied") engine.undo(applied.undo);
    expect(colors()).toEqual(["#ff0000", "#00ff00"]);
  });

  it("ricolora in un passo atomico (annullabile con undo) e rispetta gli oggetti bloccati", () => {
    const source = wrap(
      `<rect id="o1" x="0" y="0" width="20" height="20" fill="#F00" stroke="#0000ff"/>` +
        `<rect id="o2" x="30" y="0" width="20" height="20" fill="#ff0000" stroke="#ff0000"/>` +
        `<rect id="o3" x="60" y="0" width="20" height="20" fill="#ff0000" fub:locked="true"/>`,
    );
    const { engine } = open(source);
    const ids = new NewIds((id) => engine.holder(id) !== null);
    const res = ricoloraColoreOps(engine.model!, "#F00", "#1188cc", ids);

    expect(res.changed).toBe(3); // o1.fill, o2.fill, o2.stroke
    expect(res.lockedSkipped).toBe(1); // o3.fill bloccato
    expect(res.ops).toHaveLength(2); // o1 e o2

    const applied = engine.apply(gesture(res.ops)!);
    expect(applied.outcome).toBe("applied");
    expect(engine.text).toContain('id="o1"');
    expect(engine.text).toContain('fill="#1188cc"');
    // o3 bloccato mantiene il suo #ff0000 originale
    expect(engine.text).toMatch(/id="o3"[^>]*fill="#ff0000"/);

    // Annullare il passo riporta il documento esattamente com'era prima
    if (applied.outcome === "applied") {
      const undone = engine.undo(applied.undo);
      expect(undone.outcome).toBe("applied");
      expect(engine.text).toBe(source);
    }
  });
});
