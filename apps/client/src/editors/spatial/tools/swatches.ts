// I campioni del documento (livello Standard): colori con un nome che gli
// oggetti usano per riferimento; come si leggono, come si chiamano e
// l'operazione che ne aggiunge uno. E il colore della carta sotto un punto
// (formato della scena, risorse).
//
// - **Un campione è una risorsa:** una sfumatura con un punto solo, un nome
//   e `fub:role="swatch"`, che ogni lettore di SVG mostra. Chi lo usa scrive
//   `url(#id) #rrggbb`, col colore del campione come ripiego.
// - **Le righe e le parole di un testo** non usano campioni, perché il
//   formato non dà loro riferimenti: un testo usa un campione intero, e le
//   parole che scrivono un colore loro lo tengono.

import { Papers, type PaperColor } from "../scene/accessibility";
import { Context, WHITE } from "../scene/analysis";
import type { Point } from "../scene/matrix";
import { elementChildren, readHead, writtenOf, type ContainerNode, type DocumentModel, type ElementPart, type LeafNode } from "../scene/model";
import type { Op } from "../scene/ops";
import { homeOf } from "./resources";
import { length, paint, type Paint, type Rgb } from "../scene/values";
import { NS_SVG } from "../scene/xml";
import { t } from "../strings";
import { plainAttributes } from "./arrange";
import { cleanName, NAME_MAX, nameKey } from "./naming";
import { customColor } from "./palette";

/// Un campione del documento, come lo mostra il pannello.
export interface DocumentSwatch {
  readonly id: string;
  /// Il nome, con gli spazi raccolti da [`cleanName`].
  readonly name: string;
  /// `#rrggbb` minuscolo.
  readonly color: string;
  /// Il percorso del suo `stop`, per un `set` con `part`.
  readonly stop: readonly number[];
  /// Quanti elementi lo mostrano.
  readonly uses: number;
}

/// Un colore che il disegno usa scritto, e non per campione.
export interface UsedColor {
  /// `#rrggbb` minuscolo.
  readonly color: string;
  /// Quanti elementi lo mostrano.
  readonly uses: number;
  /// Quante volte il colore appare come riempimento (facoltativo, usato dal Design).
  readonly fills?: number;
  /// Quante volte il colore appare come contorno (facoltativo, usato dal Design).
  readonly strokes?: number;
}

// ---------------------------------------------------------------------------
// Leggere.
// ---------------------------------------------------------------------------

const heads = new WeakMap<ElementPart, { readonly written: string; readonly attrs: ReadonlyMap<string, string> }>();

/// Gli attributi senza namespace di `node`, letti una volta finché non
/// cambiano.
function attrsOf(node: ElementPart): ReadonlyMap<string, string> {
  const known = heads.get(node);
  const written = writtenOf(node);
  if (known !== undefined && known.written === written) return known.attrs;
  const attrs = plainAttributes(node);
  heads.set(node, { written, attrs });
  return attrs;
}

/// Il percorso dello `stop` del campione `node`; `null` se non si legge.
function stopOf(node: LeafNode): number[] | null {
  const read = readHead(node);
  if (read === null) return null;
  const { doc, element } = read;
  const inner = element.children.filter((child) => doc.element(child) !== null);
  const at = inner.findIndex((child) => {
    const stop = doc.element(child)!;
    return stop.ns === NS_SVG && stop.local === "stop";
  });
  return at < 0 ? null : [at];
}

/// Il campione `node`, una risorsa di una `defs` della radice, se si legge
/// come campione.
function swatchIn(node: ElementPart): Omit<DocumentSwatch, "uses"> | null {
  const id = node.facts.id;
  const swatch = node.details?.role === "resource" ? node.details.swatch : undefined;
  if (node.kind !== "leaf" || id === null || swatch === undefined) return null;
  const stop = stopOf(node);
  return stop === null ? null : { id, name: cleanName(swatch.name), color: swatch.color, stop };
}

/// Le `defs` della radice, dove stanno le risorse.
function rootDefs(model: DocumentModel): ContainerNode[] {
  return elementChildren(model.root).filter((child): child is ContainerNode => child.kind === "container" && child.details?.role === "defs");
}

/// I campioni di `model`, nell'ordine del file, senza contare chi li usa:
/// per il campo di un colore, che li scrive per nome.
export function documentSwatches(model: DocumentModel): Array<Omit<DocumentSwatch, "uses">> {
  const out: Array<Omit<DocumentSwatch, "uses">> = [];
  for (const defs of rootDefs(model)) {
    for (const node of elementChildren(defs)) {
      const swatch = swatchIn(node);
      if (swatch !== null) out.push(swatch);
    }
  }
  return out;
}

/// Il colore della carta sotto il punto `at` sul bianco della superficie,
/// `#rrggbb`, come lo legge la verifica del contrasto: la carta della tavola
/// che lo contiene, la prima del disegno fuori da tutte o senza un punto; col
/// riempimento che eredita dalla radice e la sua opacità, il bianco se non
/// c'è o non si vede; `null` se non si sa, come sotto un filtro.
export function paperColor(model: DocumentModel, at: Point | null = null): string | null {
  // Il colore dei campioni, come lo legge la verifica: il primo id vale.
  const swatches = new Map<string, Rgb>();
  for (const defs of rootDefs(model)) {
    for (const node of elementChildren(defs)) {
      const id = node.facts.id;
      const swatch = node.details?.role === "resource" ? node.details.swatch : undefined;
      const color = swatch === undefined ? null : paint(swatch.color);
      if (id !== null && color !== null && color !== "none" && !swatches.has(id)) swatches.set(id, color);
    }
  }
  const root = model.root;
  const context = Context.rootOf((name) => attrsOf(root).get(name), swatches);
  const papers: PaperColor[] = [];
  for (const child of elementChildren(root)) {
    if (child.details?.role !== "paper") continue;
    const attrs = attrsOf(child);
    const len = (name: string): number => length(attrs.get(name) ?? "0") ?? 0;
    papers.push({
      box: [len("x"), len("y"), len("width"), len("height")],
      color: context.childOf((name) => attrs.get(name)).paperColor(),
    });
    if (at === null) break;
  }
  const color = at === null ? (papers.length === 0 ? WHITE : papers[0]!.color) : new Papers(papers).at(at);
  return color === null ? null : hexOf(color);
}

// ---------------------------------------------------------------------------
// I nomi.
// ---------------------------------------------------------------------------

/// Un campione col suo nome, per i nomi: basta l'id e il nome.
type Named = Pick<DocumentSwatch, "id" | "name">;

/// Il problema del nome `name`, già pulito da [`cleanName`], per un
/// campione: vuoto; un colore, che il campo del colore leggerebbe come
/// tale, un codice `#` o «nessuno», e che dopo un cambio di colore direbbe
/// il falso; o di un altro campione. `except` è il campione che si
/// rinomina.
export function swatchNameProblem(swatches: readonly Named[], name: string, except: string | null = null): "empty" | "color" | "taken" | null {
  if (name === "") return "empty";
  const key = nameKey(name);
  if (key === "none" || key === t("draw.properties.none").toLocaleLowerCase() || (name.startsWith("#") && customColor(name) !== null)) return "color";
  return swatches.some((swatch) => swatch.id !== except && nameKey(swatch.name) === key) ? "taken" : null;
}

/// Il primo nome libero da `base`, che non è vuoto: lui, poi `base 2`,
/// `base 3` e così via, entro [`NAME_MAX`] caratteri.
export function freshSwatchName(swatches: readonly Named[], base: string): string {
  const clean = cleanName(base);
  if (swatchNameProblem(swatches, clean) === null) return clean;
  const chars = Array.from(clean);
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`;
    const room = NAME_MAX - suffix.length;
    const name = `${chars.length <= room ? clean : chars.slice(0, room).join("").trimEnd()}${suffix}`;
    if (swatchNameProblem(swatches, name) === null) return name;
  }
}

// ---------------------------------------------------------------------------
// Scrivere.
// ---------------------------------------------------------------------------

/// Il colore `#rrggbb` di un ripiego; `null` per `none`.
function hexOf(value: Paint): string | null {
  return value === "none" ? null : `#${value.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/// Crea le operazioni per aggiungere un campione colore `<linearGradient fub:role="swatch">`
/// in un solo passo della cronologia (Piano 8 T16: consentito anche dal Semplice).
export function addSwatchOps(
  model: DocumentModel,
  color: string,
  baseName: string,
  newId: () => string,
): { readonly ops: readonly Op[]; readonly id: string; readonly name: string } {
  const existing = documentSwatches(model);
  const name = freshSwatchName(existing, baseName);
  const id = newId();
  const home = homeOf(model);
  const hex = color.toLowerCase();
  const ops: Op[] = [
    ...home.prelude,
    {
      op: "add",
      parent: home.parent,
      pos: { last: true },
      elem: {
        tag: "linearGradient",
        attrs: { id, "fub:role": "swatch", "fub:name": name, gradientUnits: "userSpaceOnUse" },
        children: [{ tag: "stop", attrs: { "stop-color": hex } }],
      },
    },
  ];
  return { ops, id, name };
}
