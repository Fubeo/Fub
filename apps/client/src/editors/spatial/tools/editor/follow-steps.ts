// L'editor del disegno: la selezione attraverso un passo scritto. Un oggetto
// senza id si chiama per percorso (`keyOf`), e un passo che toglie o aggiunge
// qualcosa prima di lui dà il suo percorso a un altro: senza seguirlo, Canc
// toglierebbe quello sbagliato (#579).

import { keyOf } from "../../describe";
import { elementChildren, type ContainerNode, type ElementPart } from "../../scene/model";
import type { Op } from "../../scene/ops";

/// Le operazioni di `op`, una dopo l'altra, senza i gruppi.
function* flat(op: Op): Generator<Op> {
  if (op.op !== "batch") yield op;
  else for (const inner of op.ops) yield* flat(inner);
}

/// Le operazioni che non spostano nessun percorso: riscrivono un elemento, o
/// il tag di un contenitore, dove sta. `meta` no: il titolo e la descrizione
/// sono figli della radice, e scriverli o toglierli sposta tutti gli altri.
export const STILL: ReadonlySet<Op["op"]> = new Set(["set", "text", "ident", "page", "anchor"]);

/// I percorsi dei nodi, coi figli di ogni contenitore letti una volta sola.
function pathReader(): (node: ElementPart) => number[] {
  const places = new Map<ContainerNode, Map<ElementPart, number>>();
  return (node) => {
    const path: number[] = [];
    for (let at = node; at.parent !== null; at = at.parent) {
      let known = places.get(at.parent);
      if (known === undefined) places.set(at.parent, (known = new Map(elementChildren(at.parent).map((child, i) => [child, i]))));
      path.push(known.get(at) ?? -1);
    }
    return path.reverse();
  };
}

/// Segue `keys` attraverso un passo che sta per scriversi, annullarsi o
/// ripetersi: si chiama prima, e ciò che rende si chiama dopo con ciò che si è
/// scritto davvero (`written`) e, dopo un annulla o un ripeti, con la sua
/// inversa; dice di ogni chiave quella di adesso, o `null`. Un oggetto tolto, o
/// riscritto senza che si sappia più qual è, non c'è più: mai un altro al suo
/// posto. Chi prende un id si chiama con quello, chi lo perde col suo percorso.
/// `nodeOf` trova il nodo di una chiave; `null` per chi si segue solo per id.
export function stepFollower(
  keys: readonly string[],
  nodeOf: (key: string) => ElementPart | null,
): (written: Op, inverse?: Op) => (key: string) => string | null {
  const nodes = new Map<string, ElementPart>();
  const pathNow = pathReader();
  for (const key of keys) {
    const node = nodeOf(key);
    // Un oggetto che si mostra dove non sta (dentro un simbolo) non si segue.
    if (node !== null && keyOf({ id: node.facts.id, path: pathNow(node) }) === key) nodes.set(key, node);
  }
  return (written, inverse) => {
    // Gli id dati e tolti prima di ogni spostamento dicono da sé a chi vanno.
    const named = new Map<string, string | null>();
    let still = true;
    for (const each of flat(written)) {
      still &&= STILL.has(each.op);
      if (still && each.op === "ident") named.set(keyOf({ id: null, path: each.path }), each.id);
    }
    // Chi perde l'id lo nomina l'inversa, che glielo ridà. Con dei percorsi
    // spostati non si sa più dov'è.
    const lost = new Map<string, string>();
    if (still && inverse !== undefined) {
      for (const each of flat(inverse)) {
        if (each.op !== "ident" || each.id === null) continue;
        const path = keyOf({ id: null, path: each.path });
        if (named.get(path) === null) lost.set(each.id, path);
      }
    }
    const pathAfter = pathReader();
    return (key) => {
      const node = nodes.get(key);
      const id = named.get(key);
      if (id && node !== undefined) return id;
      const path = node === undefined ? [-1] : pathAfter(node);
      if (!path.includes(-1)) return keyOf({ id: node!.facts.id, path });
      if (!key.startsWith("@")) return lost.get(key) ?? key;
      return still || node === undefined ? key : null;
    };
  };
}

/// Le chiavi di `keys` attraverso un passo, senza chi non c'è più. `nodeOf` si
/// chiama solo per i percorsi: un id resta com'è, e l'indice non serve.
export function followSteps(
  keys: readonly string[],
  nodeOf: (key: string) => ElementPart | null,
): (written: Op, inverse?: Op) => string[] {
  const followed = stepFollower(keys, (key) => (key.startsWith("@") ? nodeOf(key) : null));
  return (written, inverse) => {
    const follow = followed(written, inverse);
    return keys.flatMap((key) => follow(key) ?? []);
  };
}
