// La selezione avanzata (livello Standard), per quanto non tocca il foglio:
// scegliere gli oggetti simili a quelli scelti, invertire la selezione, e
// bloccare o nascondere gli oggetti uno per uno, con le operazioni che li
// sbloccano e li mostrano tutti.
//
// - **Simili, a ogni profondità.** Stesso riempimento, contorno o spessore
//   come li legge il pannello delle proprietà (`look.ts`); stesso tipo come
//   lo nomina l'albero degli oggetti, con l'evidenziatore distinto dalla
//   penna; stesso strumento, per i tratti a mano libera, che vuol dire la
//   stessa penna o lo stesso evidenziatore con la stessa punta; stesso
//   livello. Si sceglie anche dentro i gruppi, come in Illustrator: un
//   gruppo conta solo se fra gli oggetti scelti ce n'è uno. Il livello
//   guarda gli oggetti in cima.
// - **Invertire** sceglie tutto il resto: dove un oggetto scelto sta in un
//   gruppo, gli altri del gruppo e non il gruppo intero.
// - **Bloccare e nascondere** scrivono `fub:locked="true"` e
//   `display="none"` sull'oggetto (formato della scena, §3), in un `batch`
//   solo. «Sblocca tutto» e «Mostra tutto» valgono per ciò che si vede e si
//   può cambiare: gli oggetti dei livelli visibili e sbloccati, anche dentro
//   i gruppi, e dentro il gruppo isolato se ce n'è uno. Un gruppo bloccato si
//   sblocca prima di ciò che contiene, nello stesso `batch`; dentro un gruppo
//   bloccato non si mostra niente, e dentro uno nascosto non si sblocca
//   niente, perché non si vedrebbe.

import { parseInkBrush } from "../../../ink/brush";
<<<<<<< 603fda77e32d76659cb4b1f81bb3c093967e1b3f
import { elementChildren, type ContainerNode, type DocumentModel, type ElementPart } from "../scene/model";
import type { Op } from "../scene/ops";
import { fubAttributes, nodeOf, Plan, type Arranged } from "./arrange";
=======
import { elementChildren, pathOf, tagName, type ContainerNode, type DocumentModel, type ElementPart } from "../scene/model";
import type { Op } from "../scene/ops";
import { fubAttributes, nodeOf, type Arranged } from "./arrange";
>>>>>>> origin/fix/disegno-nomi-contorni-effetti
import type { NewIds } from "./edit";
import { lockedAbove } from "./follow";
import type { SceneIndex, Unit } from "./hit";
import { lookOf } from "./look";

/// Che cosa hanno in comune gli oggetti simili.
export type Likeness = "fill" | "stroke" | "width" | "kind" | "tool" | "layer";

/// Uno stato che un oggetto ha da solo: bloccato o nascosto.
export type Flag = "locked" | "hidden";

const CONTAINERS: ReadonlySet<string> = new Set(["group", "link"]);

/// Gli oggetti che si scelgono, a ogni profondità, in ordine di documento:
/// chi contiene viene prima di ciò che contiene.
export function allUnits(index: SceneIndex): Unit[] {
  const out: Unit[] = [];
  const visit = (units: readonly Unit[]): void => {
    for (const unit of units) {
      out.push(unit);
      visit(index.children(unit));
    }
  };
  visit(index.units);
  return out;
}

/// La punta di un tratto a mano libera: lo spessore del suo pennello.
function tipOf(node: ElementPart): string {
  try {
    return String(parseInkBrush(fubAttributes(node).get("brush") ?? "").size);
  } catch {
    return "";
  }
}

/// Ciò che di `unit` conta per `by`, come chiave; `null` se non ne ha.
export function likenessOf(model: DocumentModel, index: SceneIndex, unit: Unit, by: Likeness): string | null {
  const stroke = unit.role === "stroke" ? unit.node.details?.stroke ?? null : null;
  switch (by) {
    case "fill":
      return lookOf(model, [unit]).fill.value;
    case "stroke":
      return lookOf(model, [unit]).stroke.value;
    case "width": {
      const width = lookOf(model, [unit]).width.value;
      return width === null ? null : String(width);
    }
    case "kind":
      return stroke === null ? unit.role : `stroke ${stroke.tool}`;
    case "tool":
      return stroke === null ? null : `${stroke.tool} ${tipOf(unit.node)}`;
    case "layer": {
      const layer = index.layers.find((each) => each.path[0] === unit.path[0]);
      return layer === undefined ? "" : String(layer.path[0]);
    }
  }
}

/// Vero se fra `chosen` c'è qualcosa da cui cercare i simili per `by`.
export function hasLikeness(model: DocumentModel, index: SceneIndex, chosen: readonly Unit[], by: Likeness): boolean {
  return chosen.some((unit) => likenessOf(model, index, unit, by) !== null);
}

/// «Scegli quelli uguali» del Design: stesso tipo, stesso riempimento e
/// stesso contorno, tutti e tre insieme.
export const SAME: readonly Likeness[] = ["kind", "fill", "stroke"];

/// La chiave di `unit` per tutti i `by` insieme; `null` se non ne ha nessuna.
function likenessKey(model: DocumentModel, index: SceneIndex, unit: Unit, by: readonly Likeness[]): string | null {
  const parts = by.map((each) => likenessOf(model, index, unit, each));
  return parts.every((part) => part === null) ? null : parts.map((part) => part ?? "").join("\u0000");
}

/// Gli oggetti simili a `chosen` per `by` (uno o più criteri insieme),
/// `chosen` compresi, in ordine di documento; `null` se nessuno di `chosen`
/// ha qualcosa da confrontare.
export function similarTo(model: DocumentModel, index: SceneIndex, chosen: readonly Unit[], by: Likeness | readonly Likeness[]): Unit[] | null {
  const all: readonly Likeness[] = typeof by === "string" ? [by] : by;
  const wanted = new Set<string>();
  for (const unit of chosen) {
    const key = likenessKey(model, index, unit, all);
    if (key !== null) wanted.add(key);
  }
  if (wanted.size === 0) return null;
  const containers = chosen.some((unit) => CONTAINERS.has(unit.role));
  const pool = by === "layer" ? index.units : allUnits(index).filter((unit) => containers || !CONTAINERS.has(unit.role));
  return pool.filter((unit) => {
    const key = likenessKey(model, index, unit, all);
    return key !== null && wanted.has(key);
  });
}

/// Vero se `outer` contiene `inner`, a qualunque profondità.
function holds(outer: Unit, inner: Unit): boolean {
  return inner.path.length > outer.path.length && outer.path.every((step, at) => inner.path[at] === step);
}

/// Tutto ciò che si sceglie tranne `chosen`, in ordine di documento: di un
/// gruppo che contiene un oggetto scelto, gli altri oggetti.
export function inverseOf(index: SceneIndex, chosen: readonly Unit[]): Unit[] {
  const keys = new Set(chosen.map((unit) => unit.key));
  const out: Unit[] = [];
  const visit = (units: readonly Unit[]): void => {
    for (const unit of units) {
      if (keys.has(unit.key)) continue;
      if (chosen.some((each) => holds(unit, each))) visit(index.children(unit));
      else out.push(unit);
    }
  };
  visit(index.units);
  return out;
}

/// Blocca o sblocca, nasconde o mostra `nodes`, in un `batch`: tocca solo
/// quelli che cambiano. Le chiavi sono quelle degli oggetti cambiati.
export function flagOps(nodes: readonly ElementPart[], flag: Flag, on: boolean, ids: NewIds): Arranged {
  const idents: Op[] = [];
  const ops: Op[] = [];
  const keys: string[] = [];
  for (const node of nodes) {
    if ((node.details?.[flag] === true) === on) continue;
    const id = node.facts.id ?? ids.next("object");
    // Dentro un gruppo bloccato l'id si scrive solo dopo che il gruppo è
    // sbloccato; gli altri id vengono prima di tutto.
    if (node.facts.id === null) (lockedAbove(node) ? ops : idents).push({ op: "ident", path: pathOf(node), tag: tagName(node), id });
    ops.push({ op: "set", id, attrs: flag === "locked" ? { "fub:locked": on ? "true" : null } : { display: on ? "none" : null } });
    keys.push(id);
  }
<<<<<<< 603fda77e32d76659cb4b1f81bb3c093967e1b3f
  const done = plan.finish(keys);
  if (on) return done;
  // Dentro un contenitore bloccato un id non si dà: ognuno riceve il suo
  // quando tocca a lui, dopo lo sblocco di chi lo contiene.
  const naming = new Map<string, Op>();
  for (const op of done.ops) if (op.op === "ident" && op.id !== null) naming.set(op.id, op);
  const ops = plan.ops.flatMap((op): Op[] => {
    const name = op.op === "set" ? naming.get(op.id) : undefined;
    return name === undefined ? [op] : [name, op];
  });
  return { ops, keys };
=======
  return { ops: [...idents, ...ops], keys };
>>>>>>> origin/fix/disegno-nomi-contorni-effetti
}

/// I nodi di `units`, per [`flagOps`].
export function nodesOf(model: DocumentModel, units: readonly Unit[]): ElementPart[] {
  return units.map((unit) => nodeOf(model, unit));
}

/// Gli oggetti bloccati o nascosti che «Sblocca tutto» e «Mostra tutto»
/// cambiano, in ordine di documento: dentro `scope`, il gruppo isolato, o in
/// tutto il disegno. I livelli bloccati o nascosti restano come sono, e
/// così ciò che contengono.
export function flagged(model: DocumentModel, scope: ContainerNode | null, flag: Flag): ElementPart[] {
  const other: Flag = flag === "locked" ? "hidden" : "locked";
  const out: ElementPart[] = [];
  const visit = (container: ContainerNode): void => {
    for (const child of elementChildren(container)) {
      const details = child.details;
      if (details === null) continue;
      if (details.role === "layer") {
        const layer = details.layer;
        if (child.kind === "container" && layer !== undefined && !layer.locked && !layer.hidden) visit(child);
        continue;
      }
      if (details.role === "paper" || details.role === "board" || details.role === "title" || details.role === "desc" || details.role === "defs") continue;
      if (details[flag] === true) out.push(child);
      if (child.kind === "container" && CONTAINERS.has(details.role) && details[other] !== true) visit(child);
    }
  };
  visit(scope ?? model.root);
  return out;
}
