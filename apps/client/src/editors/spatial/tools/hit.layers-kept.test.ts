// L'indice degli oggetti riprende interi i livelli in cima che un passo non
// ha toccato, e nel livello toccato gli oggetti dei figli rimasti al loro
// posto: ciò che dà deve restare quello che darebbe ricalcolando tutto.

import { describe, expect, it, vi } from "vitest";
import { doc } from "../scene/test-support";
import { PaintBuilder } from "../painter/paint";
import { SceneEngine } from "../scene/engine";
import type { Op } from "../scene/ops";
import { SceneIndexer, type SceneIndex } from "./hit";

const LAYERS =
  '<g id="la" fub:layer="Fondo"><rect id="a1" x="0" y="0" width="10" height="10"/><rect id="a2" x="20" y="0" width="10" height="10"/></g>' +
  '<g id="lb" fub:layer="Sopra"><rect id="b1" x="0" y="40" width="10" height="10"/></g>';

function opened(source: string) {
  const engine = SceneEngine.open(source);
  const builder = new PaintBuilder();
  const indexer = new SceneIndexer(builder, (id) => engine.holder(id));
  const unit = vi.spyOn(indexer as unknown as { unit: (...args: unknown[]) => unknown }, "unit");
  const kept = (): SceneIndex => {
    builder.build(engine);
    return indexer.index(engine.model!, null, [], (node) => engine.revision(node));
  };
  // Lo stesso documento, ricalcolato da capo con un indice nuovo.
  const fresh = (): SceneIndex => {
    const other = new PaintBuilder();
    other.build(engine);
    return new SceneIndexer(other, (id) => engine.holder(id)).index(engine.model!);
  };
  const apply = (op: Op) => expect(engine.apply(op).outcome).toBe("applied");
  return { engine, builder, indexer, kept, fresh, apply, unit };
}

/// Ciò che si può confrontare di un indice: chiave, livello, percorso e
/// riquadro di ogni oggetto, in ordine.
function shape(index: SceneIndex) {
  return index.units.map((unit) => [unit.key, unit.layer, unit.path.join("."), JSON.stringify(unit.bounds)]);
}

describe("l'indice riprende i livelli che il passo non tocca", () => {
  it("un passo in un livello rifà solo i suoi oggetti, e l'indice è quello di prima ricalcolato", () => {
    const s = opened(doc(LAYERS));
    expect(shape(s.kept())).toEqual(shape(s.fresh()));
    s.apply({ op: "set", id: "b1", attrs: { width: "30" } });
    s.unit.mockClear();
    const after = s.kept();
    expect(s.unit).toHaveBeenCalledTimes(1);
    expect(shape(after)).toEqual(shape(s.fresh()));
    expect(after.get("b1")!.bounds).toEqual(s.fresh().get("b1")!.bounds);
  });

  it("un passo nel livello ripreso prima lo rifà", () => {
    const s = opened(doc(LAYERS));
    s.kept();
    // Un passo nell'altro livello: il primo si riprende.
    s.apply({ op: "set", id: "b1", attrs: { width: "30" } });
    s.unit.mockClear();
    s.kept();
    expect(s.unit.mock.calls.map((call) => (call[0] as { facts: { id: string } }).facts.id)).toEqual(["b1"]);
    s.apply({ op: "set", id: "a1", attrs: { width: "50" } });
    expect(shape(s.kept())).toEqual(shape(s.fresh()));
    s.apply({ op: "remove", target: "a2" });
    expect(shape(s.kept())).toEqual(shape(s.fresh()));
    expect(s.kept().get("a2")).toBeNull();
  });

  it("bloccare o spostare un livello cambia ciò che si riprende", () => {
    const s = opened(doc(LAYERS));
    s.kept();
    s.apply({ op: "set", id: "la", attrs: { "fub:locked": "true" } });
    expect(s.kept().get("a1")).toBeNull();
    expect(shape(s.kept())).toEqual(shape(s.fresh()));
    s.apply({ op: "set", id: "la", attrs: { "fub:locked": null } });
    s.apply({ op: "set", id: "lb", attrs: { transform: "translate(5 5)" } });
    expect(shape(s.kept())).toEqual(shape(s.fresh()));
    // Tolto il primo livello, il secondo cambia posto: i suoi percorsi pure.
    s.apply({ op: "remove", target: "la" });
    expect(shape(s.kept())).toEqual(shape(s.fresh()));
    expect(s.kept().get("b1")!.path).toEqual([0, 0]);
  });

  it("un livello con un blocco estraneo si rifà sempre, anche se ora non disegna niente", () => {
    const s = opened(doc('<g id="la" fub:layer="Fondo"><use href="#b1"/><rect id="a1" x="0" y="0" width="10" height="10"/></g><g id="lb" fub:layer="Sopra"><rect id="b1" x="0" y="40" width="10" height="10" display="none"/></g>'));
    s.kept();
    s.kept();
    s.apply({ op: "set", id: "b1", attrs: { display: null } });
    const after = s.kept();
    expect(after.foreign.length).toBe(s.fresh().foreign.length);
    expect(after.foreign.length).toBeGreaterThan(0);
  });

  it("nel livello toccato, i figli rimasti al loro posto riprendono l'oggetto di prima", () => {
    const s = opened(doc(LAYERS));
    const before = s.kept();
    s.apply({ op: "add", parent: "la", pos: { last: true }, elem: { tag: "rect", attrs: { id: "onnnnnnnn", x: "40", y: "0", width: "10", height: "10" } } });
    s.unit.mockClear();
    const after = s.kept();
    expect(s.unit.mock.calls.map((call) => (call[0] as { facts: { id: string } }).facts.id)).toEqual(["onnnnnnnn"]);
    expect(after.get("a1")).toBe(before.get("a1"));
    expect(shape(after)).toEqual(shape(s.fresh()));
    // Uno cambiato si rifà, gli altri no.
    s.apply({ op: "set", id: "a2", attrs: { width: "15" } });
    s.unit.mockClear();
    expect(shape(s.kept())).toEqual(shape(s.fresh()));
    expect(s.unit.mock.calls.map((call) => (call[0] as { facts: { id: string } }).facts.id)).toEqual(["a2"]);
  });

  it("chi cambia posto, una testa del livello cambiata o un ritaglio rifanno gli oggetti", () => {
    const s = opened(doc(LAYERS));
    s.kept();
    // Tolto il primo, il secondo cambia percorso.
    s.apply({ op: "remove", target: "a1" });
    expect(shape(s.kept())).toEqual(shape(s.fresh()));
    expect(s.kept().get("a2")!.path).toEqual([0, 0]);
    s.apply({ op: "set", id: "la", attrs: { transform: "translate(7 3)" } });
    expect(shape(s.kept())).toEqual(shape(s.fresh()));
    expect(s.kept().get("a2")!.bounds).toEqual(s.fresh().get("a2")!.bounds);
    // Un oggetto bloccato esce dall'indice, sbloccato ci rientra.
    s.apply({ op: "set", id: "a2", attrs: { "fub:locked": "true" } });
    expect(s.kept().get("a2")).toBeNull();
    s.apply({ op: "set", id: "a2", attrs: { "fub:locked": null } });
    expect(shape(s.kept())).toEqual(shape(s.fresh()));
    s.apply({ op: "set", id: "lb", attrs: { opacity: "0.5" } });
    expect(shape(s.kept())).toEqual(shape(s.fresh()));
  });

  it("un livello che il disegno dipinge in un altro modo si rifà", () => {
    const s = opened(doc(LAYERS));
    s.kept();
    s.apply({ op: "set", id: "b1", attrs: { width: "30" } });
    // Come se il primo livello entrasse in uno strato immagine: non dipinge
    // più i suoi gruppi.
    const paintsOf = s.builder.paintsOf.bind(s.builder);
    vi.spyOn(s.builder, "paintsOf").mockImplementation((node) => (node.kind === "container" && node.facts.id === "la" ? [] : paintsOf(node)));
    s.unit.mockClear();
    s.kept();
    expect(s.unit.mock.calls.map((call) => (call[0] as { facts: { id: string } }).facts.id).sort()).toEqual(["a1", "a2", "b1"]);
  });

  it("un livello con oggetti che rimandano ad altri elementi si rifà sempre", () => {
    const CLIP = '<defs id="fub-defs"><clipPath id="r1" fub:role="private"><rect id="cr" x="0" y="0" width="5" height="5"/></clipPath></defs>';
    const s = opened(doc(`${CLIP}<g id="la" fub:layer="Fondo"><rect id="a1" x="0" y="0" width="10" height="10" clip-path="url(#r1)"/></g><g id="lb" fub:layer="Sopra"><rect id="b1" x="0" y="40" width="10" height="10"/></g>`));
    s.kept();
    s.apply({ op: "set", id: "b1", attrs: { width: "30" } });
    s.unit.mockClear();
    expect(shape(s.kept())).toEqual(shape(s.fresh()));
    expect(s.unit.mock.calls.map((call) => (call[0] as { facts: { id: string } }).facts.id).sort()).toEqual(["a1", "b1"]);
    // Si guarda una volta sola che non si può riprendere, non a ogni passo.
    const plain = vi.spyOn(s.indexer as unknown as { plainLayer: (...args: unknown[]) => boolean }, "plainLayer");
    s.apply({ op: "set", id: "b1", attrs: { width: "40" } });
    s.kept();
    s.apply({ op: "set", id: "b1", attrs: { width: "50" } });
    s.kept();
    expect(plain).not.toHaveBeenCalled();
  });
});

describe("i livelli senza l'indice", () => {
  it("sono quelli dell'indice, anche con un sottolivello, bloccati o spostati, e non fanno nessun oggetto", () => {
    const s = opened(doc(LAYERS.replace("</g>", '<g id="lc" fub:layer="Dentro"><rect id="c1" x="0" y="60" width="5" height="5"/></g></g>')));
    const same = () => {
      s.builder.build(s.engine);
      s.unit.mockClear();
      const alone = s.indexer.layers(s.engine.model!);
      expect(s.unit).not.toHaveBeenCalled();
      expect(alone).toEqual(s.fresh().layers);
    };
    same();
    s.apply({ op: "set", id: "lb", attrs: { "fub:locked": "true", transform: "translate(5 5)" } });
    same();
    s.apply({ op: "remove", target: "la" });
    same();
  });
});
