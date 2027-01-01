// I pezzi di un gruppo che il motore del livello Completo ha riscritto: nel
// documento il gruppo ha una ricetta, e dentro tiene le sue `defs` e un `g`
// ritagliato, due blocchi che il formato dei disegni conserva senza leggerli
// (docs/product/drawing-masks.md). Qui il gruppo si rilegge con le sue
// risorse, solo per misurarne i pezzi e sceglierli: a cambiarli è il motore,
// che riscrive il gruppo intero, e niente di ciò che si legge qui si scrive.

import { resourceKind, type ResourceKind } from "../scene/classify";
import {
  buildFragment,
  type ContainerNode,
  type DocumentModel,
  elementChildren,
  type ElementPart,
  type LeafNode,
  parseFragment,
  rawOf,
  readHead,
  scopeOf,
} from "../scene/model";
import { reference } from "../scene/values";

/// Il contenuto di un gruppo riscritto, letto con le sue risorse.
export interface Body {
  /// Il gruppo nel documento.
  readonly origin: ContainerNode;
  /// Il gruppo riletto: non sta nel documento, ma il suo genitore sì.
  readonly group: ContainerNode;
  /// Le risorse delle sue `defs`, per id.
  readonly resources: ReadonlyMap<string, LeafNode>;
}

/// Il contenuto di ogni gruppo riletto, per chi ne cerca le risorse.
const BODIES = new WeakMap<ContainerNode, Body>();

/// Vero se `holder`, l'elemento che porta l'id `id`, è un blocco che il
/// formato dei disegni conserva senza leggerlo: l'id è di ciò che sta dentro.
export function heldInside(holder: ElementPart | null, id: string): boolean {
  return holder !== null && holder.kind === "leaf" && holder.details === null && holder.facts.id !== id;
}

/// Il gruppo riscritto che ha `id` in un suo blocco; `null` se non c'è: solo
/// un gruppo con la ricetta del motore ha pezzi che si cambiano.
export function bodyGroupOf(model: DocumentModel, id: string): ContainerNode | null {
  const holder = findIn(model.root, (node) => node.kind === "leaf" && node.ids.includes(id) && heldInside(node, id));
  if (holder === null) return null;
  const recipes = elementChildren(model.root).filter((child): child is LeafNode => child.kind === "leaf" && child.facts.local === "metadata");
  for (let at = holder.parent; at !== null && at.parent !== null; at = at.parent) {
    const own = at.facts.id;
    if (at.details?.role === "group" && own !== null && recipes.some((recipe) => recipe.raw.includes(` for="${own}"`))) return at;
  }
  return null;
}

/// Il contenuto di `origin`, un gruppo riscritto; `null` se non si rilegge.
export function readBody(origin: ContainerNode): Body | null {
  const parent = origin.parent;
  const fragment = parent === null ? null : parseFragment(rawOf(origin), scopeOf(parent));
  if (parent === null || fragment === null) return null;
  // Le risorse delle `defs` del gruppo, per leggere chi le usa.
  const kinds = new Map<string, ResourceKind>();
  const collect = (at: number): void => {
    const element = fragment.doc.element(at);
    if (element === null) return;
    for (const child of element.children) {
      const inner = fragment.doc.element(child);
      if (inner === null) continue;
      const id = inner.attrs.find((each) => each.name === "id")?.value;
      const kind = element.local === "defs" ? resourceKind(inner.local) : null;
      if (id !== undefined && kind !== null) kinds.set(id, kind);
      collect(child);
    }
  };
  collect(fragment.id);
  const resolve = (id: string): ResourceKind | null => kinds.get(id) ?? null;
  const group = buildFragment(fragment, parent, resolve);
  if (group.kind !== "container" || group.details?.role !== "group") return null;
  let root = parent;
  while (root.parent !== null) root = root.parent;
  const resources = new Map<string, LeafNode>();
  const read = (container: ContainerNode): void => {
    for (const child of elementChildren(container)) {
      if (child.kind === "container") read(child);
      else if (child.details === null && child.facts.local === "defs") {
        // Le stesse `defs` come figlie della radice, dove le risorse si leggono.
        const alone = parseFragment(child.raw, scopeOf(container));
        const defs = alone === null ? null : buildFragment(alone, root, resolve);
        if (defs === null || defs.kind !== "container") continue;
        for (const each of elementChildren(defs)) {
          if (each.kind === "leaf" && each.facts.id !== null && each.details?.role === "resource") resources.set(each.facts.id, each);
        }
      }
    }
  };
  read(group);
  const body: Body = { origin, group, resources };
  BODIES.set(group, body);
  return body;
}

/// Il gruppo riletto che contiene `node`, o che è `node`; `null` se `node`
/// sta nel documento.
export function bodyOf(node: ElementPart): Body | null {
  for (let at: ElementPart | null = node; at !== null; at = at.parent) {
    const body = at.kind === "container" ? BODIES.get(at) : undefined;
    if (body !== undefined) return body;
  }
  return null;
}

/// Il pezzo di `body` con l'id `id`; `null` se non c'è.
export function bodyPiece(body: Body, id: string): ElementPart | null {
  return findIn(body.group, (node) => node.facts.id === id);
}

/// La forma che ritaglia, scelta con l'id del suo `clipPath`: nel gruppo
/// riscritto la forma non ne ha uno suo. Diventa un figlio di `user`, il
/// gruppo che ritaglia. `null` se `id` non è un ritaglio di `body`, o se non
/// ha una forma sola.
export function bodyClipShape(body: Body, id: string): { readonly node: LeafNode; readonly user: ContainerNode } | null {
  const clip = body.resources.get(id);
  if (clip === undefined || clip.facts.local !== "clipPath") return null;
  const user = findIn(body.group, (node) => {
    const head = readHead(node);
    const written = head?.element.attrs.find((each) => each.local === "clip-path" && (head.doc.namespaces[each.ns] ?? "") === "");
    return written !== undefined && reference(written.value) === id;
  });
  if (user === null || user.kind !== "container") return null;
  const scope = scopeOf(clip.parent!);
  const read = parseFragment(clip.raw, scope);
  const shapes = read === null ? [] : read.doc.children(read.id).filter((each) => read.doc.element(each) !== null);
  if (read === null || shapes.length !== 1) return null;
  const bare = buildFragment({ doc: read.doc, id: shapes[0]! }, user);
  if (bare.kind !== "leaf" || bare.facts.id !== null) return null;
  const named = parseFragment(bare.raw.replace(/^<[^\s/>]+/, (tag) => `${tag} id="${id}"`), scope);
  const node = named === null ? null : buildFragment(named, user);
  return node !== null && node.kind === "leaf" && node.details !== null ? { node, user } : null;
}

function findIn(container: ContainerNode, fits: (node: ElementPart) => boolean): ElementPart | null {
  for (const child of elementChildren(container)) {
    if (fits(child)) return child;
    const inner = child.kind === "container" ? findIn(child, fits) : null;
    if (inner !== null) return inner;
  }
  return null;
}
