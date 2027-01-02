// L'editor del disegno: la selezione attraverso un testo che non viene da un
// passo dell'editor (un altro riquadro, il sorgente, il file cambiato da
// fuori). Di un testo così non c'è un'operazione che dica quali oggetti si
// sono spostati (`follow-steps.ts`): un oggetto senza id, che si chiama per
// percorso, si ritrova confrontando i due alberi. La regola è una: chi non si
// ritrova con certezza esce dalla selezione, mai un altro al suo posto.
//
// Un oggetto si ritrova se ha lo stesso testo, o se è cambiato restando al suo
// posto fra gli stessi vicini e con la stessa geometria: gli strumenti di Fub
// spostano con `transform`, mai cambiando la geometria. Con altre modifiche
// nello stesso testo una sua copia può averne preso il posto: chi è cambiato si
// tiene solo se tutti gli altri oggetti con la sua geometria, in tutto il
// disegno, sono quelli di prima.
//
// Un caso non si distingue: «duplica, sposta la copia, cancella l'originale»,
// arrivato in un testo solo, è identico a «sposta l'originale», e così un
// gruppo sciolto e rifatto. Lì la selezione va su chi sta al suo posto.

import { keyOf } from "../../describe";
import type { SceneEngine } from "../../scene/engine";
import { isMeta } from "../../scene/engine/support";
import { elementChildren, rawOf, readHead, tagName, type ContainerNode, type ElementPart, type LeafNode } from "../../scene/model";

/// Gli attributi che sono la figura stessa: con questi cambiati è un altro
/// oggetto, o non si sa.
const GEOMETRY: ReadonlySet<string> = new Set([
  "d", "points", "x", "y", "width", "height", "rx", "ry", "cx", "cy", "r", "x1", "y1", "x2", "y2",
]);

/// Quanti elementi cambiati si leggono, in tutto, per un testo ricevuto. Oltre
/// non si cerca, e chi è cambiato esce: rileggere i tag di migliaia di oggetti
/// fermerebbe l'editor a ogni tasto di un altro riquadro.
const MAX_CHANGED = 500;

/// Quanto si scorre il disegno, in elementi, per cercare le copie di chi è
/// cambiato e serve (`Matcher.sure`); leggere un tag vale `READ_COST`. Oltre
/// non si è certi, e chi è cambiato esce.
const MAX_SCANNED = 500_000;
const READ_COST = 100;

/// Un attributo scritto fra apici, con spazi attorno all'uguale o dopo un a capo.
const UNUSUAL = /['\t\r\n]|\s=|=\s/;

/// Quanti oggetti di un gruppo cambiato si cercano altrove: una copia del
/// gruppo li ha tutti.
const SAMPLED = 3;

/// I figli di un contenitore, prima e dopo: `to` dice, del figlio che era a un
/// posto, a che posto sta adesso (-1: non si sa); `changed` se è cambiato, e
/// allora vale solo dopo `Matcher.sure`.
interface Children {
  readonly olds: readonly ElementPart[];
  readonly news: readonly ElementPart[];
  readonly to: Int32Array;
  readonly changed: Uint8Array;
}

/// La chiave nel testo di `after` di un oggetto che nel testo di `before` si
/// chiama `key`; `null` se non si ritrova con certezza. Un id resta com'è. I
/// due alberi si confrontano una volta sola per chi chiede più chiavi, e solo
/// se una è un percorso.
export function textFollower(before: SceneEngine, after: SceneEngine): (key: string) => string | null {
  let matcher: Matcher | null = null;
  return (key) => {
    if (!key.startsWith("@")) return key;
    let old = before.model?.root as ElementPart | undefined;
    let now = after.model?.root as ElementPart | undefined;
    if (old === undefined || now === undefined) return null;
    matcher ??= new Matcher(before, after);
    const path: number[] = [];
    for (const step of key.slice(1).split(".")) {
      if (old.kind !== "container" || now.kind !== "container") return null;
      const children = matcher.of(old, now);
      const at = children.to[Number(step)] ?? -1;
      if (at < 0 || !matcher.sure(children, Number(step))) return null;
      path.push(at);
      old = children.olds[Number(step)]!;
      now = children.news[at]!;
    }
    return keyOf({ id: now.facts.id, path });
  };
}

/// Le chiavi di `keys` nel testo di `after`, senza chi non si ritrova.
export function followText(keys: readonly string[], before: SceneEngine, after: SceneEngine): string[] {
  const follow = textFollower(before, after);
  return keys.flatMap((key) => follow(key) ?? []);
}

class Matcher {
  private readonly known = new Map<ContainerNode, { readonly now: ContainerNode; readonly children: Children }>();
  private readonly verdicts = new Map<ElementPart, boolean>();
  private left = MAX_CHANGED;
  private scans = MAX_SCANNED;
  private leaves: { readonly olds: readonly LeafNode[]; readonly news: readonly LeafNode[] } | null = null;

  constructor(
    private readonly before: SceneEngine,
    private readonly after: SceneEngine,
  ) {}

  /// I figli di `old` e quelli di `now`, che può essere lo stesso contenitore.
  of(old: ContainerNode, now: ContainerNode): Children {
    const known = this.known.get(old);
    if (known?.now === now) return known.children;
    const children = this.match(elementChildren(old), elementChildren(now));
    this.known.set(old, { now, children });
    return children;
  }

  /// Il figlio che era al posto `at` è davvero quello che `to` dice, e non una
  /// copia. Si guarda solo per chi serve: scorre tutto il disegno.
  sure(children: Children, at: number): boolean {
    if (children.changed[at] === 0) return true;
    const old = children.olds[at]!;
    let verdict = this.verdicts.get(old);
    if (verdict === undefined) {
      const now = children.news[children.to[at]!]!;
      verdict = old.kind === "container" || now.kind === "container"
        ? old.kind === "container" && now.kind === "container" && this.groupStays(old, now)
        : old.kind === "leaf" && now.kind === "leaf" && this.copiesStay(old, now);
      this.verdicts.set(old, verdict);
    }
    return verdict;
  }

  /// Tutte le foglie dei due disegni.
  private all(): { readonly olds: readonly LeafNode[]; readonly news: readonly LeafNode[] } {
    return (this.leaves ??= { olds: leavesOf(this.before), news: leavesOf(this.after) });
  }

  /// Gli altri oggetti con la geometria di `old`, in tutto il disegno, sono
  /// quelli di prima: nessuna sua copia è arrivata, andata o cambiata.
  private copiesStay(old: LeafNode, now: LeafNode): boolean {
    const shape = readShape(old);
    if (shape === null) return false;
    const { olds, news } = this.all();
    const before = this.copies(olds, old, shape);
    const after = before === null ? null : this.copies(news, now, shape);
    // Fra due identici non si sa quale dei due è cambiato.
    if (before === null || after === null || before.includes(withoutId(old))) return false;
    return before.length === after.length && before.every((raw, i) => raw === after[i]);
  }

  /// I testi, senza id e in ordine, delle foglie con la figura `shape` tranne
  /// `except`; `null` se il disegno è troppo grande per cercarle.
  private copies(leaves: readonly LeafNode[], except: LeafNode, shape: Shape): string[] | null {
    this.scans -= leaves.length;
    if (this.scans < 0) return null;
    // Prima gli attributi, che si cercano nel testo; il tag si legge solo se
    // ci sono, o se sono scritti in un altro modo (apici, spazi). Dal posto
    // alla misura, che più oggetti hanno uguale.
    const wanted = [...shape.geometry].reverse().map(([name, value]) => ({ text: ` ${name}="${value}"`, value }));
    const found: string[] = [];
    for (const leaf of leaves) {
      if (leaf === except || !wanted.every(({ text, value }) => leaf.raw.includes(text) || (leaf.raw.includes(value) && UNUSUAL.test(leaf.raw)))) continue;
      this.scans -= READ_COST;
      if (this.scans < 0) return null;
      if (readShape(leaf)?.figure === shape.figure) found.push(withoutId(leaf));
    }
    return found.sort();
  }

  /// Il gruppo cambiato `now` non è una copia di `old`: gli oggetti rimasti
  /// dentro non sono, in tutto il disegno, più di prima.
  private groupStays(old: ContainerNode, now: ContainerNode): boolean {
    const { olds, to, changed } = this.of(old, now);
    let sampled = 0;
    for (let at = 0; at < olds.length && sampled < SAMPLED; at++) {
      if (to[at]! < 0 || changed[at] === 1) continue;
      let node: ElementPart | undefined = olds[at]!;
      while (node?.kind === "container") node = elementChildren(node).find(drawn);
      if (node === undefined || node.kind !== "leaf" || !drawn(node)) continue;
      sampled++;
      const { olds: were, news: are } = this.all();
      this.scans -= were.length + are.length;
      if (this.scans < 0) return false;
      const raw = withoutId(node);
      const count = (leaves: readonly LeafNode[]): number => leaves.reduce((sum, leaf) => sum + (leaf.raw.length >= raw.length && withoutId(leaf) === raw ? 1 : 0), 0);
      if (count(are) > count(were)) return false;
    }
    return true;
  }

  private match(olds: readonly ElementPart[], news: readonly ElementPart[]): Children {
    const to = new Int32Array(olds.length).fill(-1);
    const taken = new Uint8Array(news.length);
    const changed = new Uint8Array(olds.length);
    const pair = (old: number, now: number): void => {
      to[old] = now;
      taken[now] = 1;
    };
    // Lo stesso id.
    const byId = new Map<string, number>();
    news.forEach((node, at) => {
      if (node.facts.id !== null) byId.set(node.facts.id, at);
    });
    olds.forEach((node, at) => {
      const same = node.facts.id === null ? undefined : byId.get(node.facts.id);
      if (same !== undefined) pair(at, same);
    });
    // Senza id, lo stesso testo: i gemelli, nell'ordine, solo se ci sono
    // ancora tutti. Se ne manca o ne avanza uno non si sa quale.
    const twins = groupsOf(news, twinKey);
    for (const [raw, group] of groupsOf(olds, twinKey)) {
      const same = twins.get(raw);
      if (same?.length === group.length) group.forEach((at, i) => pair(at, same[i]!));
    }
    // Un livello senza id col suo nome, se è l'unico a chiamarsi così.
    const layers = groupsOf(news, (node, at) => (taken[at] === 1 ? null : this.layerName(node)));
    for (const [name, group] of groupsOf(olds, (node, at) => (to[at]! >= 0 || node.facts.id !== null ? null : this.layerName(node)))) {
      const same = layers.get(name);
      if (group.length === 1 && same?.length === 1 && this.newlyNamed(news[same[0]!]!)) pair(group[0]!, same[0]!);
    }
    this.changed({ olds, news, to, changed }, taken);
    return { olds, news, to, changed };
  }

  private layerName(node: ElementPart): string | null {
    if (node.kind !== "container" || node.details?.role !== "layer" || this.left <= 0) return null;
    this.left--;
    return attributesOf(node)?.get("fub:layer") ?? null;
  }

  /// `node` non ha un id, o ne ha uno che nel testo di prima non era di nessuno.
  private newlyNamed(node: ElementPart): boolean {
    return node.facts.id === null || this.before.holder(node.facts.id) === null;
  }

  /// Gli oggetti cambiati al loro posto: nei tratti di fratelli soli che hanno
  /// gli stessi vicini di prima e sono tanti quanti prima, ciascuno col suo.
  private changed({ olds, news, to, changed }: Children, taken: Uint8Array): void {
    // I tratti del testo nuovo, per il vicino che li precede.
    const gaps = new Map<number, number>();
    for (let at = 0; at < news.length; at++) {
      if (taken[at] === 1) continue;
      const start = at;
      while (at < news.length && taken[at] === 0) at++;
      gaps.set(start - 1, at);
    }
    if (gaps.size === 0) return;
    for (let at = 0; at < olds.length; at++) {
      if (to[at]! >= 0) continue;
      const start = at;
      while (at < olds.length && to[at]! < 0) at++;
      const from = start === 0 ? -1 : to[start - 1]!;
      const end = gaps.get(from);
      const next = at === olds.length ? news.length : to[at]!;
      const count = at - start;
      if (end === undefined || end !== next || end - from - 1 !== count || count * 2 > this.left) continue;
      this.left -= count * 2;
      this.inPlace(olds.slice(start, at), news.slice(from + 1, end)).forEach((same, i) => {
        if (!same) return;
        to[start + i] = from + 1 + i;
        changed[start + i] = 1;
      });
    }
  }

  /// Quali di `olds` possono essere ancora l'oggetto di `news` allo stesso
  /// posto: per le foglie manca di sapere delle copie (`sure`).
  private inPlace(olds: readonly ElementPart[], news: readonly ElementPart[]): boolean[] {
    return olds.map((old, i) => {
      const now = news[i]!;
      const was = readShape(old);
      const is = readShape(now);
      if (was === null || is === null || was.figure !== is.figure || !this.newlyNamed(now)) return false;
      // Chi perde l'id senza un passo che lo dica non si segue.
      if (old.facts.id !== null || old.details === null || now.details === null) return false;
      const names = new Set([...was.attrs.keys(), ...is.attrs.keys()]);
      let differences = 0;
      for (const name of names) if (was.attrs.get(name) !== is.attrs.get(name)) differences++;
      if (differences > 1) return false;
      if (old.kind === "container" && now.kind === "container") return this.sameGroup(old, now, differences > 0, olds.length === 1);
      if (old.kind !== "leaf" || now.kind !== "leaf") return false;
      if (was.geometry.length === 0) return false;
      return differences === 0 || old.raw.slice(old.openLength) === now.raw.slice(now.openLength);
    });
  }

  /// `now` è ancora il gruppo `old`: lo dicono i suoi oggetti, non il titolo né
  /// le parti estranee. Ne restano più della metà; se è solo nel suo tratto,
  /// basta che non ne sia andato, o arrivato, nessun altro. Col tag cambiato,
  /// ci devono essere tutti.
  private sameGroup(old: ContainerNode, now: ContainerNode, changed: boolean, alone: boolean): boolean {
    const children = this.of(old, now);
    const { olds, news, to } = children;
    const were = olds.filter(drawn).length;
    const are = news.filter(drawn).length;
    const enough = (kept: number): boolean => {
      if (kept === 0) return false;
      if (changed) return alone && kept === were && kept === are;
      return kept * 2 > Math.max(were, are) || (alone && (kept === were || kept === are));
    };
    // Prima quelli rimasti uguali; gli altri solo se non bastano.
    const found = olds.flatMap((node, at) => (to[at]! >= 0 && drawn(node) ? [at] : []));
    if (!enough(found.length)) return false;
    let kept = found.filter((at) => children.changed[at] === 0).length;
    for (const at of found) {
      if (enough(kept)) return true;
      if (children.changed[at] === 1 && this.sure(children, at)) kept++;
    }
    return enough(kept);
  }
}

/// Un oggetto del disegno: non un titolo o una descrizione, né una parte
/// estranea.
const drawn = (node: ElementPart): boolean => node.details !== null && !isMeta(node);

/// Ciò che fa di due elementi senza id due gemelli.
const twinKey = (node: ElementPart): string | null => (node.facts.id === null ? rawOf(node) : null);

/// I posti dei `nodes`, per la chiave che `key` dà loro; `null` non conta.
function groupsOf(nodes: readonly ElementPart[], key: (node: ElementPart, at: number) => string | null): Map<string, number[]> {
  const groups = new Map<string, number[]>();
  nodes.forEach((node, at) => {
    const name = key(node, at);
    if (name === null) return;
    const group = groups.get(name);
    if (group === undefined) groups.set(name, [at]);
    else group.push(at);
  });
  return groups;
}

/// Il tag di un elemento letto per confrontarlo.
interface Shape {
  /// Gli attributi, tranne l'id.
  readonly attrs: ReadonlyMap<string, string>;
  /// Il nome del tag e la geometria.
  readonly figure: string;
  readonly geometry: readonly (readonly [name: string, value: string])[];
}

function readShape(node: ElementPart): Shape | null {
  const attrs = attributesOf(node);
  if (attrs === null) return null;
  const geometry = [...attrs].filter(([name]) => GEOMETRY.has(name)).sort(([a], [b]) => (a < b ? -1 : 1));
  return { attrs, figure: JSON.stringify([node.kind, tagName(node), geometry]), geometry };
}

/// Il testo di una foglia senza il suo id, scritto con l'uno o l'altro apice.
/// Si scorrono gli attributi interi: un `id=` dentro il valore di un altro resta.
const withoutId = (leaf: LeafNode): string => {
  if (leaf.facts.id === null) return leaf.raw;
  const head = leaf.raw.slice(0, leaf.openLength);
  const bare = head.replace(/\s+([^\s=/>"']+)\s*=\s*(?:"[^"]*"|'[^']*')/g, (whole, name: string) => (name === "id" ? "" : whole));
  return bare + leaf.raw.slice(leaf.openLength);
};

function leavesOf(engine: SceneEngine): LeafNode[] {
  const leaves: LeafNode[] = [];
  const walk = (node: ElementPart): void => {
    if (node.kind === "leaf") leaves.push(node);
    else if (node.kind === "container") elementChildren(node).forEach(walk);
  };
  if (engine.model !== null) walk(engine.model.root);
  return leaves;
}

/// Gli attributi di `node`, tranne l'id; `null` se il suo tag non si legge.
function attributesOf(node: ElementPart): Map<string, string> | null {
  const head = readHead(node);
  if (head === null) return null;
  return new Map(head.element.attrs.filter((attr) => attr.name !== "id").map((attr) => [attr.name, attr.value]));
}
