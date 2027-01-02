// I pezzi di un gruppo che il motore del livello Completo ha riscritto: nel
// documento il gruppo ha una ricetta, e dentro tiene le sue `defs` e un `g`
// ritagliato, due blocchi che il formato dei disegni conserva senza leggerli
// (docs/product/drawing-masks.md). Qui il gruppo si rilegge con le sue
// risorse, solo per misurarne i pezzi e sceglierli: a cambiarli è il motore,
// che riscrive il gruppo intero, e niente di ciò che si legge qui si scrive.

import { elementItem, resourceKind, type ElementItem, type ForeignItem, type ResourceKind } from "../scene/classify";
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
  titleOf,
} from "../scene/model";
import { reference } from "../scene/values";
import { OUTSIDE_TREE } from "./hit/unit";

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

/// Chi trova, in `model` com'è adesso, il gruppo riscritto che ha un id in un
/// suo blocco; `null` se non c'è: solo un gruppo con la ricetta del motore ha
/// pezzi che si cambiano. Il documento si visita una volta sola: l'albero
/// degli oggetti chiede ogni pezzo di ogni gruppo.
export function bodyGroups(model: DocumentModel): (id: string) => ContainerNode | null {
  let holders: Map<string, LeafNode> | null = null;
  const groups = new Map<LeafNode, ContainerNode | null>();
  const visit = (container: ContainerNode, out: Map<string, LeafNode>): void => {
    for (const child of elementChildren(container)) {
      if (child.kind === "container") visit(child, out);
      else for (const id of child.ids) if (!out.has(id) && heldInside(child, id)) out.set(id, child);
    }
  };
  const groupOf = (holder: LeafNode): ContainerNode | null => {
    const recipes = recipesOf(model);
    for (let at = holder.parent; at !== null && at.parent !== null; at = at.parent) {
      const own = at.facts.id;
      if (at.details?.role === "group" && own !== null && recipes.some((recipe) => recipe.raw.includes(` for="${own}"`))) return at;
    }
    return null;
  };
  return (id) => {
    if (holders === null) visit(model.root, (holders = new Map()));
    const holder = holders.get(id);
    if (holder === undefined) return null;
    let group = groups.get(holder);
    if (group === undefined) groups.set(holder, (group = groupOf(holder)));
    return group;
  };
}

/// I blocchi `metadata` della radice, dove stanno le ricette.
function recipesOf(model: DocumentModel): LeafNode[] {
  return elementChildren(model.root).filter((child): child is LeafNode => child.kind === "leaf" && child.facts.local === "metadata");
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

/// Ciò che la ricetta di un gruppo dice del suo corpo: se il motore lo ritaglia
/// e se il gruppo ha un aspetto suo (un effetto, un riempimento).
interface GroupRecipe {
  readonly clip: boolean;
  readonly styled: boolean;
}

/// La ricetta dell'elemento `id`, se è quella di un gruppo; `null` se non c'è,
/// se non si legge, o se è di un oggetto solo: anche un rettangolo con
/// un'ombra nel file è un `g`, e soltanto la ricetta dice che non è un gruppo
/// (docs/reference/scene-format-recipe.md).
function groupRecipe(model: DocumentModel, id: string): GroupRecipe | null {
  const mark = ` for="${id}"`;
  for (const { raw } of recipesOf(model)) {
    const at = raw.indexOf(mark);
    const open = at < 0 ? -1 : raw.indexOf(">", at);
    const close = open < 0 ? -1 : raw.indexOf("<", open);
    if (close < 0) continue;
    try {
      const { node } = JSON.parse(atob(raw.slice(open + 1, close))) as { node?: { appearance?: unknown; kind?: { type?: unknown; clip?: unknown } } };
      return node?.kind?.type === "group" ? { clip: node.kind.clip === true, styled: node.appearance !== undefined } : null;
    } catch {
      return null;
    }
  }
  return null;
}

/// Un pezzo come voce della scena, col suo nodo: il percorso passa per
/// `OUTSIDE_TREE`, e `nodeOf` dà `node` senza seguirlo.
export interface PieceItem extends ElementItem {
  readonly node: ElementPart;
}

/// Le voci dei pezzi di un gruppo, con ciò che le ha fatte: chi lo contiene,
/// il suo posto e il suo testo.
interface KeptItems {
  readonly parent: ContainerNode | null;
  readonly place: string;
  readonly raw: string;
  readonly items: readonly (PieceItem | ForeignItem)[];
}

const ITEMS = new WeakMap<ContainerNode, KeptItems>();

/// I pezzi di `origin`, il gruppo della voce `item`, che il formato dei disegni
/// conserva senza leggerli, in ordine di documento e coi loro figli; vuoto se
/// il motore non l'ha riscritto o se è un oggetto solo. I `g` che il motore
/// mette fra il gruppo e i pezzi, per il ritaglio e gli effetti, non ci sono.
/// Le voci hanno il posto nel testo del gruppo, e servono a mostrarle e a
/// sceglierle: a cambiarle è il motore.
export function bodyItems(model: DocumentModel, origin: ElementPart, item: ElementItem): readonly (PieceItem | ForeignItem)[] {
  if (origin.kind !== "container" || origin.details?.role !== "group" || origin.facts.id === null) return [];
  const raw = rawOf(origin);
  const place = `${item.path.join(".")} ${item.bytes[0]}`;
  const was = ITEMS.get(origin);
  if (was !== undefined && was.parent === origin.parent && was.place === place && was.raw === raw) return was.items;
  const recipe = groupRecipe(model, origin.facts.id);
  const body = recipe === null ? null : readBody(origin);
  const items: (PieceItem | ForeignItem)[] = [];
  const add = (node: ElementPart, at: readonly number[], index: number): void => {
    const { bytes, utf16 } = item;
    if (node.details === null) {
      items.push({ kind: "foreign", parentPath: at, elements: [index, index + 1], bytes, utf16, indent: "" });
      return;
    }
    const own = [...at, index];
    // Il nome di un contenitore viene dai figli, come nella scena.
    const title = node.kind === "container" ? titleOf(node) : null;
    items.push({ ...elementItem(title === null ? node.details : { ...node.details, title }, own, { bytes, utf16 }, "", null), node });
    if (node.kind === "container") elementChildren(node).forEach((child, next) => add(child, own, next));
  };
  if (recipe !== null && body !== null) {
    const top = [...item.path, OUTSIDE_TREE];
    piecesOf(origin, body.group, recipe).forEach((node, index) => add(node, top, index));
  }
  ITEMS.set(origin, { parent: origin.parent, place, raw, items });
  return items;
}

/// I pezzi di `group`, la rilettura di `origin`: i figli che nel documento non
/// si leggono o, se il motore li ha messi in un `g` suo, quelli del `g`.
function piecesOf(origin: ContainerNode, group: ContainerNode, recipe: GroupRecipe): readonly ElementPart[] {
  const inDocument = elementChildren(origin);
  const children = elementChildren(group);
  const unread = children.filter((child, at) => inDocument[at]?.details === null && child.details !== null);
  const first = unread[0];
  if (first === undefined || unread.length > 1 || first.kind !== "container" || first.details?.role !== "group") return unread;
  // Il `g` del motore è l'unico del gruppo; uno fra altri è un oggetto.
  const alone = children.every((child) => child === first || child.details === null || child.details.role === "title" || child.details.role === "desc");
  if (!recipe.clip && !(recipe.styled && alone)) return unread;
  let wrapper = first;
  // Ogni effetto è un `g` in più, attorno a uno solo.
  while (readHead(wrapper)?.element.attrs.some((each) => each.name === "filter") === true) {
    const inner = elementChildren(wrapper);
    if (inner.length !== 1 || inner[0]!.kind !== "container") break;
    wrapper = inner[0]!;
  }
  return elementChildren(wrapper);
}

function findIn(container: ContainerNode, fits: (node: ElementPart) => boolean): ElementPart | null {
  for (const child of elementChildren(container)) {
    if (fits(child)) return child;
    const inner = child.kind === "container" ? findIn(child, fits) : null;
    if (inner !== null) return inner;
  }
  return null;
}
