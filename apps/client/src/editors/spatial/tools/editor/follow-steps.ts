// L'editor del disegno: la selezione attraverso un passo scritto. Un oggetto
// senza id si chiama per percorso (`keyOf`), e un passo che toglie o aggiunge
// qualcosa prima di lui dà il suo percorso a un altro: senza seguirlo, Canc
// toglierebbe quello sbagliato (#579).

import { keyOf } from "../../describe";
import { pathOf, type ElementPart } from "../../scene/model";
import type { Op } from "../../scene/ops";
import type { SceneIndex } from "../hit";

/// Le operazioni di `op`, una dopo l'altra, senza i gruppi.
function* flat(op: Op): Generator<Op> {
  if (op.op !== "batch") yield op;
  else for (const inner of op.ops) yield* flat(inner);
}

/// Le operazioni che non spostano nessun percorso.
const STILL: ReadonlySet<Op["op"]> = new Set(["set", "text", "ident", "page", "meta", "anchor"]);

/// Le chiavi di `keys` dopo il passo `op`, che sta per scriversi: si chiama
/// prima, e ciò che rende si chiama dopo con ciò che si è scritto davvero. Un
/// oggetto tolto, o riscritto senza che si sappia più qual è, non c'è più: mai
/// un altro al suo posto. Senza chiavi per percorso non guarda niente.
export function followSteps(
  keys: readonly string[],
  index: () => SceneIndex,
  op: Op,
): (written: Op) => string[] {
  const nodes = new Map<string, ElementPart>();
  for (const key of keys) {
    if (!key.startsWith("@")) continue;
    const unit = index().get(key);
    // Un oggetto che si mostra dove non sta (dentro un simbolo) non si segue.
    if (unit !== null && keyOf({ id: null, path: pathOf(unit.node) }) === key) nodes.set(key, unit.node);
  }
  if (nodes.size === 0) return () => [...keys];
  // Gli id dati prima di ogni spostamento dicono da sé a chi vanno.
  const named = new Map<string, string>();
  for (const each of flat(op)) {
    if (!STILL.has(each.op)) break;
    if (each.op === "ident" && each.id !== null) named.set(keyOf({ id: null, path: each.path }), each.id);
  }
  return (written) => {
    let still = true;
    for (const each of flat(written)) still &&= STILL.has(each.op);
    return keys.flatMap((key) => {
      const node = nodes.get(key);
      if (node === undefined) return [key];
      const id = named.get(key);
      if (id !== undefined) return [id];
      const path = pathOf(node);
      if (!path.includes(-1)) return [keyOf({ id: node.facts.id, path })];
      return still ? [key] : [];
    });
  };
}
