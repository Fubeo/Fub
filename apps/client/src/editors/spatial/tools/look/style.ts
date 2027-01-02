// L'aspetto degli oggetti scelti, lo stile: copiarlo e incollarlo, e i campi e
// i tipi degli stili del disegno (`../look.ts`).

import type { SwatchFacts } from "../../scene/classify";
import type { Bounds } from "../../scene/geometry";
import { elementChildren, type DocumentModel, type ElementPart, type LeafNode } from "../../scene/model";
import type { Elem } from "../../scene/serialize";
import { blendStyle, letterSpacing, nonNegativeLength, paintReference, textDecoration, trim } from "../../scene/values";
import { elemOf, Plan } from "../arrange";
import { NewIds } from "../edit";
import { effectsState, type Effect } from "../effects";
import { geometryBox, type Unit } from "../hit";
import type { Measure } from "../measure";
import { dashOf, dashValue, type Cap, type Inherited } from "../outline";
import { profileWidth } from "../profile";
import { privateResources, resourcesOf } from "../resources";
import { leadingOf, linesOf, seenIn, sizeIn, withLeading, withSpacing } from "../rich";
import { tipsStyleOf, type TipsStyle } from "../tips";
import {
  CONTAINERS,
  FILLED,
  INKED,
  isContainer,
  nodesOf,
  opacityIn,
  OUTLINED,
  ownOf,
  type Part,
  type Parts,
  partsOf,
  passedBy,
  place,
  ratio,
  richOfPart,
  seen,
  sizeOf,
} from "./read";
import { Changes, type Restyled, sameDashes, sameLength, sameSpacing, sameText, shorter } from "./write";

// ---------------------------------------------------------------------------
// Copiare e incollare lo stile.
// ---------------------------------------------------------------------------

/// Il contorno di uno stile, come lo vede l'oggetto copiato.
export interface StyleOutline {
  readonly width: string;
  readonly dashes: string;
  readonly cap: string;
  readonly join: string;
}

/// Il carattere di uno stile, quello del primo carattere del testo:
/// `family` è `""` se nessuno lo scrive.
export interface StyleFont {
  readonly family: string;
  readonly size: number;
  readonly weight: string;
  /// Il corsivo, come lo scrive il file.
  readonly style: string;
  /// La spaziatura delle lettere, in volte il corpo.
  readonly spacing: number;
  readonly underline: boolean;
  readonly strike: boolean;
  /// L'interlinea della seconda riga, in volte il corpo; `null` per un testo
  /// di una riga, e chi la riceve tiene la sua.
  readonly leading: number | null;
}

/// Lo stile di un oggetto, per «Copia stile» e «Incolla stile»: ciò che
/// si vede, come lo scrive il file. Ciò che l'oggetto copiato non ha è
/// `null`, e incollando non cambia.
export interface Style {
  /// Il riempimento: di una forma che ne ha uno, o il colore di un testo.
  readonly fill: string | null;
  /// Il contorno di una forma, o il colore di un tratto a penna.
  readonly stroke: string | null;
  readonly outline: StyleOutline | null;
  /// L'opacità dell'oggetto scelto, da 0 a 1.
  readonly opacity: number;
  /// Il modo di fusione dell'oggetto scelto; `null` per `normal`, che
  /// incollando toglie quello di chi riceve.
  readonly blend: string | null;
  /// Gli effetti dell'oggetto scelto, anche nascosti; `[]` se non ne ha, e
  /// incollando toglie quelli di chi riceve. `null` se ha un filtro d'un altro
  /// programma: chi riceve tiene i suoi.
  readonly effects: readonly Effect[] | null;
  readonly font: StyleFont | null;
  /// Il riquadro della geometria della parte copiata, nelle sue coordinate:
  /// una sfumatura nelle coordinate di chi la usa passa da lui a quello di
  /// chi la riceve. `null` senza colori, o se non si misura.
  readonly box: Bounds | null;
  /// Le risorse private che usano i colori, com'erano, per id.
  readonly resources: ReadonlyMap<string, Elem>;
  /// I campioni che usano i colori, col nome e il colore, per id: in un
  /// altro disegno vale il campione con lo stesso nome e lo stesso colore.
  readonly swatches: ReadonlyMap<string, SwatchFacts>;
  /// Le punte della parte copiata, per capo, o `null` se non può averne:
  /// chi riceve lo stile tiene le sue.
  readonly tips: TipsStyle | null;
}

/// La prima parte di `from` che ha un aspetto suo, nell'ordine del
/// documento: una forma, un tratto a penna, un testo o un'immagine; `from`
/// stesso, se lo è. Una parte bloccata dentro di lui non conta; `from`
/// bloccato sì, perché leggerlo non lo cambia.
export function firstPart(from: ElementPart, graphic = false): Part | null {
  let found: Part | null = null;
  const visit = (node: ElementPart, inherited: Inherited): void => {
    const role = node.details?.role;
    if (found !== null || role === undefined || (node !== from && node.details?.locked === true)) return;
    if (CONTAINERS.has(role)) {
      if (node.kind !== "container") return;
      const inner = passedBy(node);
      for (const child of elementChildren(node)) visit(child, inner);
      return;
    }
    if (graphic && role === "text") return;
    if (FILLED.has(role) || OUTLINED.has(role) || INKED.has(role) || role === "image") found = { node, role, own: ownOf(node), inherited };
  };
  visit(from, passedBy(from.parent));
  return found;
}

/// Lo stile di `unit`: quello di `leaf`, una sua forma, o della sua prima
/// parte, con l'opacità dell'oggetto stesso. `null` se non ha parti che si
/// possano copiare.
export function styleOf(model: DocumentModel, unit: Unit, leaf: LeafNode | null = null): Style | null {
  const [node] = nodesOf(model, [unit]);
  return styleFrom(model, node!, leaf ?? node!);
}

/// Lo stile della prima parte di `from`, con l'opacità, la fusione e gli
/// effetti di `node`, l'oggetto che la contiene.
export function styleFrom(model: DocumentModel, node: ElementPart, from: ElementPart): Style | null {
  const part = firstPart(from);
  return part === null ? null : partStyle(model, node, part);
}

/// Lo stile di `part`, con l'opacità, la fusione e gli effetti di `node`,
/// l'oggetto che la contiene.
export function partStyle(model: DocumentModel, node: ElementPart, part: Part): Style {
  const opacity = opacityIn(ownOf(node)) ?? 1;
  const written = ownOf(node).get("style");
  const blend = (written === undefined ? null : blendStyle(written, isContainer(node)))?.blend ?? null;
  const state = effectsState(model, node);
  const size = part.role === "text" ? sizeOf(part) : null;
  const fill = FILLED.has(part.role) ? seen(part, "fill") : null;
  const stroke = OUTLINED.has(part.role) ? seen(part, "stroke") : INKED.has(part.role) ? seen(part, "fill") : null;
  const paints = [fill, stroke].filter((value): value is string => value !== null);
  const elem = paints.some((value) => paintReference(value) !== null) ? elemOf(part.node) : null;
  return {
    fill,
    stroke,
    outline: OUTLINED.has(part.role)
      ? { width: seen(part, "stroke-width"), dashes: seen(part, "stroke-dasharray"), cap: seen(part, "stroke-linecap"), join: seen(part, "stroke-linejoin") }
      : part.role === "width" && part.node.details?.varwidth !== undefined
        ? { width: place(profileWidth(part.node.details.varwidth.profile)), dashes: "none", cap: part.node.details.varwidth.cap, join: part.node.details.varwidth.join }
        : null,
    opacity,
    blend: blend === "normal" ? null : blend,
    effects: state.kind === "none" ? [] : state.kind === "effects" ? state.effects : null,
    font: part.role === "text" && size !== null ? fontOf(part, size) : null,
    box: elem === null ? null : geometryBox(elem),
    resources: privateResources(model, paints, elemOf),
    swatches: swatchesOf(model, paints),
    tips: tipsStyleOf(model, part.node),
  };
}

/// I campioni del disegno che usano i colori `values`, per id.
export function swatchesOf(model: DocumentModel, values: readonly string[]): Map<string, SwatchFacts> {
  const out = new Map<string, SwatchFacts>();
  const ids = values.flatMap((value) => paintReference(value)?.id ?? []);
  if (ids.length === 0) return out;
  const resources = resourcesOf(model);
  for (const id of ids) {
    const swatch = resources.get(id)?.details?.swatch;
    if (swatch !== undefined) out.set(id, swatch);
  }
  return out;
}

/// Il carattere del testo `part`, come lo vede il suo primo carattere.
export function fontOf(part: Part, size: number): StyleFont {
  const rich = richOfPart(part);
  const line = rich?.lines.find((each) => each.spans.some((span) => span.text.trim() !== ""));
  const span = line?.spans.find((each) => each.text.trim() !== "") ?? null;
  const read = (name: string): string => (rich === null || line === undefined ? seen(part, name) : (seenIn(rich, line, span, name) ?? seen(part, name)));
  const own = rich === null || line === undefined ? size : sizeIn(rich, line, span);
  const lines = rich === null || line === undefined ? new Set(textDecoration(part.own.get("text-decoration") ?? "none") ?? []) : linesOf(rich, line, span);
  const leading = rich === null ? null : leadingOf(rich, 1);
  return {
    family: trim(read("font-family")),
    size: Number(place(own)),
    weight: trim(read("font-weight")),
    style: trim(read("font-style")),
    spacing: own > 0 ? ratio((letterSpacing(read("letter-spacing")) ?? 0) / own) : 0,
    underline: lines.has("underline"),
    strike: lines.has("line-through"),
    leading: leading === null ? null : ratio(leading),
  };
}

/// Il primo colore di `values` che si vede: non `none`, non `null`.
export const shown = (...values: Array<string | null>): string | null => values.find((value) => value !== null && trim(value) !== "none") ?? null;

/// Le operazioni che danno `style` a `units`, in un passo: l'opacità, la
/// fusione e gli effetti all'oggetto scelto, il resto alle parti, e a
/// ciascuna ciò che ha. Gli effetti vanno a chi li può avere; gli altri
/// tengono i loro. Il
/// colore di un testo e di un tratto a penna è uno solo: prende quello che
/// si vede dello stile, il riempimento per il testo, il contorno per il
/// tratto. La selezione resta la stessa.
export function styleOps(model: DocumentModel, units: readonly Unit[], style: Style, measure: Measure, ids: NewIds): Restyled {
  const changes = new Changes(new Plan(model, ids), model, measure, style.resources, style.swatches);
  give(changes, partsOf(model, units), style, "all", null);
  return changes.finish(units);
}

/// Quali parti un aspetto raggiunge: tutte, come «Incolla lo stile»; o
/// quelle di uno stile del disegno del suo tipo: uno grafico non tocca il
/// colore e il carattere dei testi, uno di testo tocca soltanto quelli.
export type Scope = "all" | StyleKind;

/// Dà `style` alle parti `parts`, in `changes`: soltanto i campi di `only`,
/// o tutti se è `null`, e a ciascuna parte ciò che ha.
export function give(changes: Changes, parts: Parts, style: Style, scope: Scope, only: ReadonlySet<StyleField> | null): void {
  const has = (field: StyleField): boolean => only === null || only.has(field);
  if (scope !== "text") {
    for (const part of parts.chosen) {
      if (has("opacity")) changes.opacity(part, style.opacity);
      if (has("blend")) changes.blend(part, style.blend ?? "normal");
    }
    if (style.effects !== null && has("effects")) changes.giveEffects(parts.chosen, style.effects);
  }
  if (has("fill")) {
    for (const part of parts.fills) {
      if (scope !== "all" && (part.role === "text") !== (scope === "text")) continue;
      const value = part.role === "text" && scope === "all" ? shown(style.fill, style.stroke) : style.fill;
      if (value !== null) changes.paint(part, "fill", value, style.box);
    }
  }
  for (const part of scope === "text" ? [] : parts.strokes) {
    const outline = style.outline;
    if (INKED.has(part.role)) {
      if (has("stroke")) {
        const value = shown(style.stroke, style.fill);
        if (value !== null) changes.paint(part, "fill", value, style.box);
      }
      // Una linea a spessore variabile prende lo spessore, gli estremi e gli
      // angoli, e il suo profilo resta.
      if (part.role !== "width" || outline === null || !parts.widths.includes(part) || !(has("width") || has("cap") || has("join"))) continue;
      const width = has("width") ? nonNegativeLength(outline.width) : profileWidth(part.node.details!.varwidth!.profile);
      if (width !== null && width > 0) changes.widthTo(part, width, { cap: has("cap") ? outline.cap : "", join: has("join") ? outline.join : "" });
      continue;
    }
    if (style.stroke !== null && has("stroke")) changes.paint(part, "stroke", style.stroke, style.box);
    if (style.tips !== null && (has("tipStart") || has("tipEnd"))) changes.tips(part, { start: has("tipStart") ? style.tips.start : null, end: has("tipEnd") ? style.tips.end : null });
    if (outline === null) continue;
    if (has("width")) changes.write(part, "stroke-width", outline.width, sameLength);
    if (has("dashes")) changes.write(part, "stroke-dasharray", dashesFor(outline, has("width") ? outline.width : seen(part, "stroke-width"), has("cap") ? outline.cap : seen(part, "stroke-linecap")), sameDashes);
    if (has("cap")) changes.write(part, "stroke-linecap", outline.cap, sameText);
    if (has("join")) changes.write(part, "stroke-linejoin", outline.join, sameText);
    changes.arrow(part);
  }
  const font = style.font;
  if (font === null || scope === "graphic") return;
  for (const part of parts.texts) {
    if (has("family")) changes.textWrite(part, "font-family", font.family);
    if (has("weight")) changes.textWrite(part, "font-weight", font.weight);
    if (has("italic")) changes.textWrite(part, "font-style", font.style);
    // Il corpo prima della spaziatura e dell'interlinea, che si misurano su
    // di lui.
    if (has("size")) changes.textWrite(part, "font-size", place(font.size));
    if (has("spacing") && !changes.text(part, (rich) => shorter(part, withSpacing(rich, font.spacing), "letter-spacing"))) {
      const size = has("size") ? font.size : sizeOf(part);
      if (size !== null) changes.write(part, "letter-spacing", place(font.spacing * size), sameSpacing);
    }
    if (has("underline")) changes.textEmphasis(part, "underline", font.underline);
    if (has("strike")) changes.textEmphasis(part, "strike", font.strike);
    if (has("leading") && font.leading !== null) changes.text(part, (rich) => (rich.lines.length > 1 ? withLeading(rich, font.leading!) : rich));
  }
}

/// Gli estremi di un contorno come li scrive il file; quelli di SVG se non
/// si leggono.
export const capIn = (value: string): Cap => {
  const text = trim(value);
  return text === "round" || text === "square" ? text : "butt";
};

/// Il tratteggio di `outline`, uno stile, su un contorno spesso `width` con
/// gli estremi `cap`: com'è scritto sul contorno dello stile, e uno del menu
/// sugli altri, con le stesse proporzioni in spessori.
export function dashesFor(outline: StyleOutline, width: string, cap: string): string {
  if (width === outline.width && cap === outline.cap) return outline.dashes;
  const from = nonNegativeLength(outline.width);
  const to = nonNegativeLength(width);
  const dash = from === null || !(from > 0) ? null : dashOf(outline.dashes, from, capIn(outline.cap));
  return dash === null || to === null || !(to > 0) ? outline.dashes : dashValue(dash, to, capIn(cap));
}

// ---------------------------------------------------------------------------
// Gli stili del disegno.
// ---------------------------------------------------------------------------

/// Un campo di uno stile del disegno: ciò che può dire, e in che cosa chi lo
/// segue può esserne diverso.
export type StyleField =
  | "fill"
  | "stroke"
  | "width"
  | "dashes"
  | "cap"
  | "join"
  | "tipStart"
  | "tipEnd"
  | "opacity"
  | "blend"
  | "effects"
  | "family"
  | "size"
  | "weight"
  | "italic"
  | "underline"
  | "strike"
  | "spacing"
  | "leading";

/// Il tipo di uno stile del disegno: di testo o grafico.
export type StyleKind = "text" | "graphic";
