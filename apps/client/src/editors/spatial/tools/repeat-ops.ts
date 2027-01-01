// Le ripetizioni nell'editor (Disegni e ripetizioni; formato
// della scena, ripetizioni): espanderle e tenerle vere mentre il disegno
// cambia.
// Ogni comando diventa un `batch` solo, come quelli di `arrange.ts`.
//
// - **Espandi** mette al posto di ogni copia un duplicato del suo originale,
//   con id nuovi, la trasformazione che la copia gli dava e le risorse
//   private copiate, come per un duplicato; poi `fub:repeat` se ne va, e
//   resta un gruppo qualunque. **Separa** fa lo stesso, e porta fuori gli
//   oggetti come da ogni gruppo (`arrange.ts`).
// - **Le copie seguono gli originali nuovi.** Un oggetto che entra in una
//   ripetizione, disegnato, incollato o spostato lì, ne è un originale, e
//   riceve le sue copie nello stesso passo d'annulla.

import { compose } from "../scene/matrix";
import { elementChildren, type ContainerNode, type DocumentModel, type ElementPart } from "../scene/model";
import type { Op } from "../scene/ops";
import { repeatMatrices, type Repeat } from "../scene/repeat";
import type { Elem } from "../scene/serialize";
import { elemOf, Plan, renamed, type Expanding } from "./arrange";
import { relinkCopies } from "./connector-copies";
import { transformValue, type NewIds } from "./edit";
import { lockedAbove, ownMatrix } from "./follow";
import { ResourceCopies } from "./resources";

/// Vero se `node` è una ripetizione: un gruppo con `fub:repeat` che si
/// legge.
export function isRepeatNode(node: ElementPart | null): node is ContainerNode {
  return node !== null && node.kind === "container" && node.details?.role === "group" && node.details.repeat !== undefined;
}

/// Un originale di una ripetizione, con le sue copie in ordine di
/// documento.
export interface Original {
  readonly node: ElementPart;
  readonly copies: readonly ElementPart[];
}

/// Gli originali della ripetizione `container`, in ordine di documento: i
/// figli modificabili con un id, titoli, descrizioni e copie esclusi.
export function repeatOriginals(container: ContainerNode): Original[] {
  const children = elementChildren(container);
  const copies = new Map<string, ElementPart[]>();
  for (const child of children) {
    if (child.details?.role !== "copy") continue;
    const id = child.details.original!;
    copies.set(id, [...(copies.get(id) ?? []), child]);
  }
  const out: Original[] = [];
  for (const child of children) {
    const role = child.details?.role;
    if (role === undefined || role === "title" || role === "desc" || role === "copy" || child.facts.id === null) continue;
    out.push({ node: child, copies: copies.get(child.facts.id) ?? [] });
  }
  return out;
}

/// Le copie di `repeat` per l'originale `original`, come le scrive
/// un'operazione: un `use` con l'id, la trasformazione e `href`.
export function copyElems(repeat: Repeat, original: string, ids: NewIds): Elem[] {
  return repeatMatrices(repeat).map((m) => {
    const attrs: Record<string, string> = { id: ids.next("object") };
    const value = transformValue(m);
    if (value !== null) attrs.transform = value;
    attrs.href = `#${original}`;
    return { tag: "use", attrs };
  });
}

/// Gli elementi che prendono il posto delle copie di `container`: per ogni
/// copia un duplicato del suo originale, con id nuovi, i connettori di
/// dentro rivolti alle copie e la trasformazione che la copia gli dava. Le
/// risorse private si copiano, e le loro operazioni vanno in `plan`. `null`
/// se un originale ha parti che non si copiano.
export const expandCopiesIn: Expanding = (plan, container) => {
  const resources = new ResourceCopies(plan.model, plan.ids, elemOf);
  const out = new Map<ElementPart, Elem>();
  for (const { node, copies } of repeatOriginals(container)) {
    if (copies.length === 0) continue;
    const elem = elemOf(node);
    if (elem === null) return null;
    const own = ownMatrix(node);
    for (const copy of copies) {
      const made = new Map<string, string>();
      const duplicate = resources.adopt(renamed(elem, plan.ids, made));
      if (duplicate === null) return null;
      const linked = relinkCopies([duplicate], made)[0]!;
      const attrs: Record<string, string> = { ...linked.attrs };
      const value = transformValue(compose(ownMatrix(copy), own));
      if (value === null) delete attrs.transform;
      else attrs.transform = value;
      out.set(copy, { ...linked, attrs });
    }
  }
  plan.ops.push(...resources.ops());
  return out;
};

/// Il seguito delle ripetizioni dopo un'operazione che ha toccato
/// `touched`: ogni originale senza copie di una ripetizione toccata, o di
/// quella in cui sta un oggetto toccato, riceve le sue, subito dopo di lui.
/// Una ripetizione bloccata, o in un contenitore bloccato, resta com'è.
/// `null` se non c'è niente da fare.
export function followRepeats(model: DocumentModel, touched: ReadonlySet<string>, find: (id: string) => ElementPart | null, ids: NewIds): Op | null {
  const groups = new Set<ContainerNode>();
  for (const id of touched) {
    const node = find(id);
    if (node === null) continue;
    if (isRepeatNode(node)) groups.add(node);
    if (isRepeatNode(node.parent)) groups.add(node.parent);
  }
  if (groups.size === 0) return null;
  const plan = new Plan(model, ids);
  for (const group of groups) {
    if (group.details?.locked === true || lockedAbove(group)) continue;
    for (const { node, copies } of repeatOriginals(group)) {
      if (copies.length > 0) continue;
      const parent = plan.idOf(group);
      const original = node.facts.id!;
      let after = original;
      for (const elem of copyElems(group.details!.repeat!, original, ids)) {
        plan.ops.push({ op: "add", parent, pos: { after }, elem });
        after = elem.attrs.id!;
      }
    }
  }
  const { ops } = plan.finish([]);
  return ops.length === 0 ? null : ops.length === 1 ? ops[0]! : { op: "batch", ops: [...ops] };
}
