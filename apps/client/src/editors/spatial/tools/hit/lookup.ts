// La visita di un oggetto per trovarne le unità, dentro le risorse e i simboli
// di una scena, con i suoi aiuti sui percorsi e sui figli.

import { compose, IDENTITY, type Matrix } from "../../scene/matrix";
import {
  elementChildren,
  type ContainerNode,
  type DocumentModel,
  type ElementPart,
  type LeafNode,
} from "../../scene/model";
import { clipShapeNode, findClipShape } from "../clip-shapes";
import type { PaintAttr } from "../../painter/paint";
import { Clip } from "../clips";
import type { Style } from "./base";
import { hidden, styleOf, transformOf } from "./shapes";
import { type ForeignBlock, type Nested, OUTSIDE_TREE, type Unit } from "./unit";

/// Dove stanno i figli di un contenitore: il suo percorso, il livello, la
/// matrice dalle sue coordinate a quelle della scena, lo stile che trasmette
/// e i ritagli e le maschere suoi e di chi lo contiene.
interface Context {
  readonly path: readonly number[];
  readonly layer: string | null;
  readonly matrix: Matrix;
  readonly style: Style;
  readonly clips: readonly Clip[] | null;
}

type MakeUnit = (node: ElementPart, path: number[], layer: string | null, parent: Matrix, style: Style, clips: readonly Clip[] | null) => Unit | null;

/// Il blocco estraneo `leaf`, figlio di un contenitore: il suo percorso, la
/// matrice e lo stile del contenitore e i ritagli e le maschere suoi e di chi
/// lo contiene. `null` se non disegna niente.
type MakeForeign = (leaf: LeafNode, path: number[], parent: Matrix, style: Style, clips: readonly Clip[] | null) => ForeignBlock | null;

/// Aggiunge a `outer` i ritagli e le maschere di un contenitore: il nodo, i
/// suoi attributi dipinti, la matrice dalle sue coordinate a quelle della
/// scena e lo stile che trasmette.
type AddClips = (node: ElementPart, attrs: readonly PaintAttr[], matrix: Matrix, style: Style, outer: readonly Clip[] | null) => readonly Clip[] | null;

/// I figli elemento di un contenitore e, se servono, i loro posti.
interface Order {
  readonly children: readonly ElementPart[];
  at: Map<ElementPart, number> | null;
}

/// Trova gli oggetti dentro i gruppi di un documento, per un indice: con
/// `scope` solo quelli dentro il gruppo isolato.
export class Lookup implements Nested {
  private ids: Map<string, ElementPart> | null = null;
  /// La visita che fa la mappa degli id, a metà: in un disegno grande sono
  /// decine di migliaia di elementi, e farla tutta alla prima chiave cercata
  /// per id costava da sola più di 50 ms sul banco rallentato come il runner
  /// della CI. [`warm`] la porta avanti a fette.
  private idWalk: {
    readonly ids: Map<string, ElementPart>;
    readonly stack: { readonly parts: ContainerNode["parts"]; at: number }[];
  } | null = null;
  private readonly contexts = new Map<ContainerNode, Context | null>();
  private readonly foreign = new Map<ContainerNode, readonly ForeignBlock[]>();
  /// I figli elemento di un contenitore e il posto di ognuno, contati la
  /// prima volta che servono: un livello può averne decine di migliaia, e
  /// ricontarli a ogni chiave rendeva l'albero degli oggetti quadratico.
  private readonly orders = new Map<ContainerNode, Order>();

  constructor(
    private readonly model: DocumentModel,
    readonly scope: ContainerNode | null,
    /// Le istanze da cui si entra nei simboli, dalla più esterna.
    private readonly through: readonly LeafNode[],
    private readonly rootStyle: Style,
    private readonly attrsOf: (node: ElementPart) => readonly PaintAttr[] | null,
    private readonly make: MakeUnit,
    private readonly addClips: AddClips,
    /// Le pagine che si annotano: gli altri figli della radice non ci sono.
    private readonly pages: readonly ContainerNode[] | null = null,
    private readonly makeForeign: MakeForeign = () => null,
  ) {}

  resolve(key: string): Unit | null {
    const node = key.startsWith("@") ? this.byPath(key.slice(1)) : this.byId(key);
    if (node === null && !key.startsWith("@")) return this.clipShape(key);
    if (node === null || !pickable(node) || node.details!.locked === true) return null;
    const parent = node.parent;
    if (parent === null || (this.scope !== null && !within(node, this.scope))) return null;
    // Sulle pagine di un PDF un figlio della radice non è un oggetto.
    if (this.pages !== null && parent === this.model.root) return null;
    const context = this.contextOf(parent);
    if (context === null) return null;
    const index = this.indexOf(parent, node);
    if (index < 0) return null;
    const unit = this.make(node, [...context.path, index], context.layer, context.matrix, context.style, context.clips);
    return unit !== null && unit.key === key ? unit : null;
  }

  /// La forma di una maschera di ritaglio con l'id `key`, che «Modifica
  /// maschera» sceglie: nelle coordinate del gruppo che ritaglia, come un suo
  /// figlio messo prima degli altri. Si sceglie dove si sceglie il gruppo; i
  /// ritagli non la tagliano, perché è lei il ritaglio.
  private clipShape(key: string): Unit | null {
    const shape = findClipShape(this.model, key);
    if (shape === null) return null;
    const group = shape.group;
    if (this.scope !== null && group !== this.scope && !within(group, this.scope)) return null;
    if (group.details?.locked === true) return null;
    const context = this.contextOf(group);
    const node = context === null ? null : clipShapeNode(shape);
    if (context === null || node === null) return null;
    const unit = this.make(node, [...context.path, OUTSIDE_TREE], context.layer, context.matrix, context.style, null);
    return unit !== null && unit.key === key ? unit : null;
  }

  childrenOf(container: ContainerNode): Unit[] {
    const role = container.details?.role;
    if (role !== "group" && role !== "link" && role !== "symbol") return [];
    if (this.scope !== null && container !== this.scope && !within(container, this.scope)) return [];
    const context = this.contextOf(container);
    if (context === null) return [];
    const out: Unit[] = [];
    childLoop(container, (child, index) => {
      if (pickable(child) && child.details!.locked !== true) push(out, this.make(child, [...context.path, index], context.layer, context.matrix, context.style, context.clips));
    });
    return out;
  }

  foreignOf(container: ContainerNode): readonly ForeignBlock[] {
    let found = this.foreign.get(container);
    if (found === undefined) {
      found = this.computeForeign(container);
      this.foreign.set(container, found);
    }
    return found;
  }

  /// I blocchi estranei fra i figli di `container`, come [`foreignOf`]: lo
  /// stesso blocco ogni volta, perché la gomma li riconosce così.
  private computeForeign(container: ContainerNode): ForeignBlock[] {
    const role = container.details?.role;
    if (role !== "group" && role !== "link") return [];
    if (this.scope !== null && container !== this.scope && !within(container, this.scope)) return [];
    const context = this.contextOf(container);
    if (context === null) return [];
    const out: ForeignBlock[] = [];
    childLoop(container, (child, index) => {
      if (child.kind !== "leaf" || child.details !== null) return;
      const block = this.makeForeign(child, [...context.path, index], context.matrix, context.style, context.clips);
      if (block !== null) out.push(block);
    });
    return out;
  }

  copiesOf(container: ContainerNode): Unit[] {
    if (container.details?.repeat === undefined) return [];
    if (this.scope !== null && container !== this.scope && !within(container, this.scope)) return [];
    const context = this.contextOf(container);
    if (context === null) return [];
    const out: Unit[] = [];
    childLoop(container, (child, index) => {
      if (child.details?.role === "copy" && child.details.locked !== true) push(out, this.make(child, [...context.path, index], context.layer, context.matrix, context.style, context.clips));
    });
    return out;
  }

  scopeUnit(): Unit | null {
    const scope = this.scope;
    const parent = scope?.parent ?? null;
    if (scope === null || parent === null) return null;
    if (scope.details?.role === "symbol") {
      // Il simbolo ha le coordinate, lo stile e i ritagli che l'istanza dà
      // al suo contenuto, e nessuna trasformazione sua.
      const context = this.contextOf(scope);
      return context === null ? null : this.make(scope, [...context.path], context.layer, context.matrix, context.style, context.clips);
    }
    const context = this.contextOf(parent);
    const index = this.indexOf(parent, scope);
    if (context === null || index < 0 || this.contextOf(scope) === null) return null;
    return this.make(scope, [...context.path, index], context.layer, context.matrix, context.style, context.clips);
  }

  /// Dove stanno i figli di `container`; `null` se lì non si sceglie: se il
  /// contenitore non sta nel documento, o se lui o uno che lo contiene è
  /// bloccato o nascosto.
  contextOf(container: ContainerNode): Context | null {
    let context = this.contexts.get(container);
    if (context === undefined) {
      context = this.compute(container);
      this.contexts.set(container, context);
    }
    return context;
  }

  private compute(container: ContainerNode): Context | null {
    if (container === this.model.root) return { path: [], layer: null, matrix: IDENTITY, style: this.rootStyle, clips: null };
    const parent = container.parent;
    const details = container.details;
    if (parent === null || details === null || details.locked === true) return null;
    if (details.role === "symbol") return this.symbolContext(container);
    // Sulle pagine di un PDF i gruppi della pagina fanno da livelli, e gli
    // altri figli della radice non ci sono.
    const page = this.pages !== null && parent === this.model.root;
    if (page && !this.pages!.includes(container)) return null;
    const isLayer = page || details.role === "layer";
    // Un livello sta alla radice, un sottolivello in un livello (formato della scena §3).
    if (isLayer ? parent !== this.model.root && parent.details?.role !== "layer" : details.role !== "group" && details.role !== "link") return null;
    const index = this.indexOf(parent, container);
    const outer = index < 0 ? null : this.contextOf(parent);
    const attrs = this.attrsOf(container);
    if (outer === null || attrs === null || hidden(attrs)) return null;
    const matrix = compose(outer.matrix, transformOf(attrs));
    const style = styleOf(outer.style, attrs);
    return {
      path: [...outer.path, index],
      layer: isLayer ? container.facts.id : outer.layer,
      matrix,
      style,
      clips: this.addClips(container, attrs, matrix, style, outer.clips),
    };
  }

  /// Dove sta il contenuto di `symbol`: dove lo mette la sua istanza fra
  /// quelle da cui si entra, che si sceglie dove sta. `null` senza.
  private symbolContext(symbol: ContainerNode): Context | null {
    const instance = this.through.find((each) => each.details?.role === "instance" && each.details.symbol === symbol.facts.id);
    const parent = instance?.parent ?? null;
    if (instance === undefined || parent === null || instance.details!.locked === true || this.indexOf(parent, instance) < 0) return null;
    if (this.pages !== null && parent === this.model.root) return null;
    const outer = this.contextOf(parent);
    const attrs = this.attrsOf(instance);
    if (outer === null || attrs === null || hidden(attrs)) return null;
    const matrix = compose(outer.matrix, transformOf(attrs));
    const style = styleOf(outer.style, attrs);
    return { path: symbolPath(symbol), layer: outer.layer, matrix, style, clips: this.addClips(instance, attrs, matrix, style, outer.clips) };
  }

  private byPath(text: string): ElementPart | null {
    if (!/^\d+(\.\d+)*$/.test(text)) return null;
    let node: ElementPart = this.model.root;
    for (const step of text.split(".")) {
      if (node.kind !== "container") return null;
      const child: ElementPart | undefined = this.orderOf(node).children[Number(step)];
      if (child === undefined) return null;
      node = child;
    }
    return node;
  }

  /// I figli elemento di `container`, nell'ordine del documento, e il posto
  /// di ognuno.
  private orderOf(container: ContainerNode): Order {
    let order = this.orders.get(container);
    if (order === undefined) {
      const children = elementChildren(container);
      order = { children, at: null };
      this.orders.set(container, order);
    }
    return order;
  }

  /// Il posto di `node` fra i figli elemento di `parent`; -1 se non c'è.
  private indexOf(parent: ContainerNode, node: ElementPart): number {
    const order = this.orderOf(parent);
    // Con pochi figli basta cercarlo; con molti si contano i posti una volta.
    if (order.children.length <= 32) return order.children.indexOf(node);
    if (order.at === null) order.at = new Map(order.children.map((child, index) => [child, index]));
    return order.at.get(node) ?? -1;
  }

  /// Vero se [`resolve`] risponde a `key` senza cercarla per id in tutto il
  /// documento; se no, porta avanti la mappa degli id fino a `until`
  /// (`performance.now()`), e dice se è pronta.
  warm(key: string, until: number): boolean {
    return key.startsWith("@") || this.buildIds(until);
  }

  /// La mappa degli id, in ordine di documento: il primo elemento con un id
  /// vale. Si ferma a `until`; vero quando è finita.
  private buildIds(until: number): boolean {
    if (this.ids !== null) return true;
    this.idWalk ??= { ids: new Map(), stack: [{ parts: this.model.root.parts, at: 0 }] };
    const { ids, stack } = this.idWalk;
    for (let seen = 1; stack.length > 0; seen++) {
      const top = stack[stack.length - 1]!;
      if (top.at >= top.parts.length) {
        stack.pop();
        continue;
      }
      const part = top.parts[top.at++]!;
      if (typeof part === "string" || part.kind === "other") continue;
      if (part.facts.id !== null && !ids.has(part.facts.id)) ids.set(part.facts.id, part);
      if (part.kind === "container") stack.push({ parts: part.parts, at: 0 });
      if (seen % 256 === 0 && performance.now() >= until) return false;
    }
    this.ids = ids;
    this.idWalk = null;
    return true;
  }

  private byId(id: string): ElementPart | null {
    this.buildIds(Infinity);
    return this.ids!.get(id) ?? null;
  }
}

/// Vero se `node` è un oggetto, nel posto dove sta: non la carta, il titolo,
/// la descrizione, un livello, le risorse con la loro `defs`, una copia in
/// una ripetizione o un blocco estraneo.
export function pickable(node: ElementPart): boolean {
  const role = node.details?.role;
  return role !== undefined && !NOT_PICKABLE.has(role);
}

const NOT_PICKABLE: ReadonlySet<string> = new Set(["paper", "board", "title", "desc", "layer", "defs", "resource", "copy"]);

/// Vero se il percorso `a` viene dopo `b` nel documento: sta più in alto.
export function later(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return a.length > b.length;
}

/// Il percorso di `symbol` nel documento: la sua `defs` fra i figli della
/// radice, e lui fra quelli della `defs`.
export function symbolPath(symbol: ContainerNode): number[] {
  const defs = symbol.parent!;
  return [elementChildren(defs.parent!).indexOf(defs), elementChildren(defs).indexOf(symbol)];
}

/// Vero se nel contenuto di `symbol`, anche attraverso le istanze di altri
/// simboli, c'è un collegamento; `known` ricorda i simboli già visti.
export function hasLink(symbol: ContainerNode, known: Map<ContainerNode, boolean>): boolean {
  const seen = known.get(symbol);
  if (seen !== undefined) return seen;
  // Un ciclo non c'è, ma un documento rotto non deve girare per sempre.
  known.set(symbol, false);
  let found = false;
  const visit = (container: ContainerNode): void => childLoop(container, (child) => {
    if (found || child.details === null) return;
    if (child.details.role === "link") found = true;
    else if (child.kind === "container") visit(child);
    else if (child.details.role === "instance") {
      const target = defsChild(child, child.details.symbol!, (node) => node.kind === "container" && node.details?.role === "symbol");
      if (target !== null && hasLink(target as ContainerNode, known)) found = true;
    }
  });
  visit(symbol);
  known.set(symbol, found);
  return found;
}

/// Il figlio di una `defs` della radice del documento di `from` con l'id
/// `id` che `fits` accetta; `null` se non c'è.
export function defsChild(from: ElementPart, id: string, fits: (node: ElementPart) => boolean): ElementPart | null {
  let root = from.parent;
  while (root !== null && root.parent !== null) root = root.parent;
  if (root === null) return null;
  for (const defs of elementChildren(root)) {
    if (defs.kind !== "container" || defs.details?.role !== "defs") continue;
    for (const child of elementChildren(defs)) if (child.facts.id === id && fits(child)) return child;
  }
  return null;
}

/// Vero se `node` sta dentro `container`, a qualunque profondità.
function within(node: ElementPart, container: ContainerNode): boolean {
  for (let current = node.parent; current !== null; current = current.parent) if (current === container) return true;
  return false;
}

export function push<T>(out: T[], unit: T | null): void {
  if (unit !== null) out.push(unit);
}

// ---------------------------------------------------------------------------
// Lettura degli attributi dipinti.
// ---------------------------------------------------------------------------

export function childLoop(container: ContainerNode, visit: (child: ElementPart, index: number) => void): void {
  let index = 0;
  for (const part of container.parts) {
    if (typeof part === "string" || part.kind === "other") continue;
    visit(part, index++);
  }
}
