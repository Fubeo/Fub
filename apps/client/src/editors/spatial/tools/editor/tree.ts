// L'editor del disegno: l'albero degli oggetti. Un pezzo di createDrawEditor
// (`../editor.ts`): lavora sul contesto che i pezzi condividono.

import type { Lifetime } from "../../../../ui/lifetime";
import { countObjects, describe, keyOf, outlineAll, type OutlineNode } from "../../describe";
import type { Bounds } from "../../scene/geometry";
import { elementChildren, type ContainerNode, type DocumentModel, type ElementPart } from "../../scene/model";
import type { Role } from "../../scene/analysis";
import { auditScene } from "../../scene/read";
import type { ElementItem, Item } from "../../scene/classify";
import { plural, t, type DrawKey } from "../../strings";
import { resourcesFor, symbolsFor, type HeadInfo, type PaintNode, type PaintScene } from "../../painter/paint";
import { miniaturePicture, paintMiniature, shapeCount, type MiniatureBox } from "../../painter/svg-dom";
import { gesture as asGesture } from "../edit";
import { holdsLink, linkTarget, nodeOf } from "../arrange";
import { lookOps, type LookChange } from "../look";
import { SceneIndex, type Unit } from "../hit";
import { HISTORY_LIMIT } from "../history";
import { problemsOf, readingOrder, type AuditCode, type Problem } from "../audit";
import { layerName, renameLayerOps } from "../layers";
import { cleanName, decorativeOps, nameable, nameOps } from "../naming";
import type { TreeDrop, TreeEntry, TreeKind, TreeThumbnail } from "../objects";
import { placeOps, type Place } from "../place";
import { swatchOf } from "../palette";
import type { EditorContext } from "./context";
import { layerTitle } from "./helpers";

/// Quanto aspetta la verifica dell'accessibilità, dopo l'ultimo cambio del
/// disegno, prima di rileggerlo: rileggerlo costa quanto aprirlo.
const AUDIT_MS = 250;

/// Perché una voce dell'albero non si rinomina e non si sposta: è bloccata,
/// o lo è ciò che la contiene, o il suo livello.
type Refusal = "locked" | "container_locked" | "layer_locked";

/// Uno spostamento dall'albero, pronto: i nodi che vanno, il contenitore
/// che li riceve, il posto fra i suoi figli e se sono livelli.
interface Placing {
  readonly moving: readonly ElementPart[];
  readonly parent: ContainerNode;
  readonly at: Place;
  readonly layers: boolean;
}

/// Fino a quante forme una miniatura è viva, con le immagini del vault; fino
/// a quante è un'immagine ferma. Oltre, la riga non ne ha.
const THUMB_LIVE_SHAPES = 200;

const THUMB_PICTURE_SHAPES = 5000;

/// Il riquadro di una miniatura da quello di un oggetto.
function miniatureBox(bounds: Bounds | null): MiniatureBox | null {
  return bounds === null ? null : { x: bounds.min[0], y: bounds.min[1], width: bounds.max[0] - bounds.min[0], height: bounds.max[1] - bounds.min[1] };
}

/// Il tipo di un oggetto per il filtro dell'albero: le forme, i tracciati e
/// le frecce sono «Forme».
function treeKind(role: Role): TreeKind {
  switch (role) {
    case "layer":
    case "group":
    case "link":
    case "stroke":
    case "text":
    case "image":
      return role;
    default:
      return "shape";
  }
}

/// Ciò che l'albero degli oggetti dà agli altri pezzi dell'editor.
export interface TreeContext {
  outlineNow: () => NonNullable<{ readonly items: readonly Item[]; readonly nodes: OutlineNode[]; readonly symbols: ReadonlyMap<string, readonly OutlineNode[]>; readonly byKey: Map<string, OutlineNode>; } | null>;
  describeNode: (node: OutlineNode, unit: Unit | undefined, state?: boolean) => string;
  labelOf: (unit: Unit) => string;
  /// Le voci dell'albero per l'indice e il livello corrente di adesso, e la
  /// selezione mostrata.
  treeShown: {
    readonly index: SceneIndex;
    layer: string | null;
    readonly mode: string;
    readonly entries: TreeEntry[];
    /// Perché una voce non si rinomina e non si sposta.
    readonly refusals: ReadonlyMap<string, Refusal>;
    readonly count: number;
    keys: string;
  } | null;
  syncTree: (now?: boolean) => void;
  /// Le voci dell'albero pronte, senza toccare la pagina (`syncTree` le mostra).
  prepareTree: () => void;
  /// Fa le voci dell'albero per al più `sliceMs` millisecondi; vero quando
  /// sono pronte (o non servono).
  buildTree: (sliceMs: number) => boolean;
  canRename: (key: string) => boolean;
  renameRow: (key: string, name: string) => string | null;
  placing: (keys: readonly string[], drop: TreeDrop) => Placing | DrawKey | null;
  moveRows: (keys: readonly string[], drop: TreeDrop) => readonly string[] | null;
  renameSelection: () => void;
  showHistory: (open: boolean, focus?: boolean) => void;
  syncHistory: () => void;
  showAccess: (open: boolean, focus?: boolean) => void;
  accessNames: Map<string, string>;
  accessName: (key: string) => string;
  syncAccess: (now?: boolean) => void;
  goToObject: (key: string) => void;
  fixProblem: (stale: Problem) => void;
  writeDescription: (key: string, text: string) => boolean;
  writeDecorative: (key: string) => boolean;
  describeImage: (key: string, text: string) => void;
  decorateImage: (key: string) => void;
}

/// Una voce dell'albero di un oggetto senza figli, con ciò che l'ha fatta.
interface KeptEntry {
  readonly node: OutlineNode;
  readonly unit: Unit | undefined;
  readonly under: Refusal | null;
  readonly moves: boolean;
  readonly mode: string;
  readonly entry: TreeEntry;
}

/// Vero se i nodi `a` e `b` danno la stessa voce: la stessa chiave, lo
/// stesso percorso, gli stessi nomi e lo stesso aggancio. L'elemento del
/// disegno è lo stesso per chi chiede.
function sameNode(a: OutlineNode, b: OutlineNode): boolean {
  return (
    a.key === b.key &&
    samePath(a.item.path, b.item.path) &&
    a.name === b.name &&
    a.kind === b.kind &&
    a.target === b.target &&
    a.children.length === b.children.length &&
    a.connection?.from === b.connection?.from &&
    a.connection?.to === b.connection?.to &&
    (a.connection === null) === (b.connection === null) &&
    a.joined?.from === b.joined?.from &&
    a.joined?.to === b.joined?.to &&
    a.joined?.label === b.joined?.label &&
    (a.joined === null) === (b.joined === null)
  );
}

function samePath(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/// Monta l'albero degli oggetti.
export function installTree(ctx: EditorContext): void {
  const {
    has, drawingFonts, measureText, history, surface, tree, historyPanel, accessPanel, historyButton, accessButton, titleInput, images, builder, indexer, editable, isolatedNode,
    currentIndex, newIds, announce, announceSelection, hundredthsText, selectedUnits
  } = ctx;
  // --- L'albero degli oggetti ----------------------------------------------

  /// Il disegno in albero, ricalcolato quando cambia la scena, e i suoi nodi
  /// per chiave.
  let outlined: {
    readonly items: readonly Item[];
    readonly nodes: OutlineNode[];
    readonly symbols: ReadonlyMap<string, readonly OutlineNode[]>;
    readonly byKey: Map<string, OutlineNode>;
  } | null = null;
  const outlineNow = (): NonNullable<typeof outlined> => {
    const items = ctx.engine.scene();
    if (outlined?.items !== items) {
      const model = ctx.engine.model;
      const { nodes, symbols } = outlineAll(items, (item) => (model === null ? null : linkTarget(nodeOf(model, item))));
      const byKey = new Map<string, OutlineNode>();
      const walkNodes = (list: readonly OutlineNode[]): void => {
        for (const node of list) {
          byKey.set(node.key, node);
          walkNodes(node.children);
        }
      };
      walkNodes(nodes);
      // Anche ciò che sta in un simbolo ha il suo nome, per quando lo si
      // modifica.
      for (const content of symbols.values()) walkNodes(content);
      outlined = { items, nodes, symbols, byKey };
    }
    return outlined;
  };
  ctx.outlineNow = outlineNow;

  /// Il nome del colore di ciò che `paints` dipinge, se è uno della
  /// tavolozza: il contorno, o il riempimento se non ne ha.
  const colorOf = (paints: readonly PaintNode[]): string | null => {
    const attrs = new Map(paints[0]?.attrs ?? []);
    const stroke = attrs.get("stroke");
    const value = stroke !== undefined && stroke !== "none" ? stroke : attrs.get("fill");
    const swatch = value === undefined ? null : swatchOf(value);
    return swatch === null ? null : t(swatch.label);
  };

  /// Il nome di un oggetto col suo colore. Uno che non si sceglie, bloccato
  /// o in un livello bloccato, prende il colore da ciò che si dipinge.
  const describeNode = (node: OutlineNode, unit: Unit | undefined, state = true): string => {
    const model = ctx.engine.model;
    const paints = unit?.paints ?? (model === null ? [] : builder.paintsOf(nodeOf(model, node.item)));
    return describe(node, { parts: true, color: colorOf(paints), state });
  };
  ctx.describeNode = describeNode;

  /// Il nome a parole di un oggetto che si sceglie.
  const labelOf = (unit: Unit): string => {
    const node = outlineNow().byKey.get(unit.key);
    return node === undefined ? unit.tag : describeNode(node, unit);
  };
  ctx.labelOf = labelOf;

  /// Le voci dell'albero; il livello di chiave `current` dice che è quello
  /// corrente. Con la selezione avanzata i gruppi e i collegamenti mostrano
  /// i loro figli. I segni bloccano e nascondono, nel disegno che si scrive:
  /// un livello coi livelli, un oggetto con la selezione avanzata, se niente
  /// che lo contiene è bloccato (`under` dice che cosa). Coi livelli ogni
  /// voce si rinomina e si sposta, e ha la sua miniatura: un oggetto
  /// bloccato, o dentro qualcosa di bloccato, lascia in `refusals` il perché
  /// no.
  /// La chiave del livello corrente che l'albero segna. Le voci la leggono
  /// quando si disegnano: cambiare livello non rifà le voci, che in un
  /// disegno grande sono decine di migliaia.
  let currentKey: string | null = null;
  /// Le voci degli oggetti senza figli dell'ultima volta: dopo un tratto in
  /// un disegno grande quasi tutte le righe restano uguali, e rifarne decine
  /// di migliaia costava più di 20 ms. Si cercano per elemento del disegno,
  /// che resta lo stesso anche quando un passo prima di lui sposta il suo
  /// testo; uno che non si sceglie, per voce della scena. Una voce si
  /// riprende solo se tutto ciò che la fa è uguale: l'oggetto che si
  /// sceglie, il percorso, il blocco di chi la contiene, ciò che il livello
  /// offre, il nome e le parole del nodo.
  const kept = new WeakMap<object, KeptEntry>();
  /// La voce di `node`, sotto ciò che blocca `under`. Se ha figli da
  /// mostrare, le loro voci vanno in `children`, e `inner` dice che cosa le
  /// blocca; `undefined` se non ne ha. Un livello non si sceglie mai: non si
  /// chiede all'indice, che per trovarlo cercherebbe il suo id in tutto il
  /// documento.
  const entryOf = (
    node: OutlineNode,
    index: SceneIndex,
    under: Refusal | null,
    refusals: Map<string, Refusal>,
    moves: boolean,
    mode: string,
    children: TreeEntry[],
  ): { readonly entry: TreeEntry; readonly inner?: Refusal | null } => {
    const layer = node.item.role === "layer";
    const unit = layer ? undefined : (index.get(node.key) ?? undefined);
    const holds = node.item.role === "group" || node.item.role === "link";
    const locked = node.item.locked === true;
    const refusal = layer ? null : locked ? "locked" : under;
    if (refusal !== null) refusals.set(node.key, refusal);
    const leaf = !layer && !holds && node.children.length === 0;
    // Lo stesso elemento con lo stesso percorso dà la stessa voce della
    // scena, salvo il posto nel testo, che la riga non usa.
    const anchor: object = unit?.node.kind === "leaf" ? unit.node : node.item;
    if (leaf) {
      const was = kept.get(anchor);
      if (was !== undefined && was.unit === unit && was.under === under && was.moves === moves && was.mode === mode && sameNode(was.node, node)) return { entry: was.entry };
    }
    const inner = under ?? (!locked ? null : layer ? "layer_locked" : "container_locked");
    const opens = layer || (holds && has("selection"));
    const title = layer ? node.name : cleanName(node.item.title ?? "");
    const name = title === null || title === "" ? null : title;
    const entry: TreeEntry = {
      key: node.key,
      layer,
      selectable: unit !== undefined,
      locked,
      hidden: node.item.hidden === true,
      toggles: editable() && (layer ? has("layers") : has("selection") && under === null),
      name,
      renames: editable() && has("layers"),
      moves,
      // Un livello mostra il suo nome, e «Livello «nome»» lo dice a parole
      // (il nome accessibile): non si ripete la parola in ogni riga.
      ...(layer ? { shown: () => name ?? t("draw.kind.layer") } : {}),
      ...(has("layers") ? { thumbnail: () => thumbnailOf(node.item) } : {}),
      kind: treeKind(node.item.role),
      children: opens ? children : [],
      label: () => `${describeNode(node, unit)}${layer && node.key === currentKey ? `, ${t("draw.state.current")}` : ""}`,
    };
    if (layer) Object.defineProperty(entry, "current", { get: () => node.key === currentKey, enumerable: true });
    if (leaf) kept.set(anchor, { node, unit, under, moves, mode, entry });
    return opens ? { entry, inner } : { entry };
  };

  /// Le voci dell'albero, fatte a fette: in un disegno grande, dopo un tratto,
  /// rifarle tutte in un compito passava i 50 ms sul runner della CI, e un
  /// gesto arrivato nel mezzo aspettava. Si va in profondità come le righe
  /// si leggono, e ci si ferma fra una voce e l'altra; si riprende da dove si
  /// era rimasti finché indice, nodi e modo sono quelli. Prima di chiedere
  /// all'indice un oggetto che non tiene già, la sua ricerca per id si porta
  /// avanti a fette anche lei (`SceneIndex.warm`).
  interface Building {
    readonly index: SceneIndex;
    readonly nodes: readonly OutlineNode[];
    readonly mode: string;
    readonly moves: boolean;
    readonly entries: TreeEntry[];
    readonly refusals: Map<string, Refusal>;
    readonly stack: { readonly nodes: readonly OutlineNode[]; readonly under: Refusal | null; readonly out: TreeEntry[]; at: number }[];
  }
  let building: Building | null = null;
  /// Il lavoro delle voci per `index` e `mode`: quello a metà, se è lo
  /// stesso, o uno nuovo.
  const buildingFor = (index: SceneIndex, mode: string): Building => {
    const { nodes, symbol } = treeNodes();
    // Mentre si modifica un simbolo le voci si spostano con «Disponi», non
    // trascinandole.
    const moves = editable() && has("layers") && symbol === null;
    if (building?.index !== index || building.nodes !== nodes || building.mode !== mode || building.moves !== moves) {
      const entries: TreeEntry[] = [];
      building = { index, nodes, mode, moves, entries, refusals: new Map(), stack: [{ nodes, under: null, out: entries, at: 0 }] };
    }
    return building;
  };
  /// Porta avanti `work` fino a `until` (`performance.now()`); vero quando
  /// le voci sono pronte.
  const advance = (work: Building, until: number): boolean => {
    const { stack, index } = work;
    for (let made = 1; stack.length > 0; made++) {
      const top = stack[stack.length - 1]!;
      if (top.at >= top.nodes.length) {
        stack.pop();
        continue;
      }
      const node = top.nodes[top.at]!;
      if (node.item.role !== "layer" && !index.warm(node.key, until)) return false;
      top.at++;
      const children: TreeEntry[] = [];
      const { entry, inner } = entryOf(node, index, top.under, work.refusals, work.moves, work.mode, children);
      top.out.push(entry);
      if (inner !== undefined) stack.push({ nodes: node.children, under: inner, out: children, at: 0 });
      if (made % 64 === 0 && performance.now() >= until) return false;
    }
    return true;
  };

  /// Il riquadro delle miniature dei livelli, lo stesso per tutti perché si
  /// veda dove sta ciascuno: la pagina, o senza pagina tutto il disegno.
  let sheet: { readonly scene: PaintScene; readonly box: MiniatureBox | null } | null = null;
  const sheetOf = (model: DocumentModel): MiniatureBox | null => {
    if (sheet?.scene !== ctx.scene) sheet = { scene: ctx.scene, box: ctx.scene.root.page ?? miniatureBox(indexer.extent(model)) };
    return sheet.box;
  };

  /// La miniatura di una voce dell'albero: ciò che il disegno dipinge per
  /// lei, dentro gli stili di chi la contiene e con le risorse che usa; un
  /// oggetto inquadrato sul suo riquadro, un livello sul foglio. La chiave
  /// cambia quando cambia ciò che si vede: la voce, il testo dei tag di chi
  /// la contiene, che resta anche quando il contenitore si rifà, la radice,
  /// le risorse e il foglio.
  const thumbnailOf = (item: ElementItem): TreeThumbnail | null => {
    const model = ctx.engine.model;
    if (model === null) return null;
    const node = nodeOf(model, item);
    const paints = builder.paintsOf(node);
    if (paints.length === 0) return null;
    const heads: HeadInfo[] = [];
    for (let at = node.parent; at !== null && at !== model.root; at = at.parent) heads.unshift(builder.headInfo(at));
    const root = ctx.scene.root;
    const layer = item.role === "layer";
    const box = layer ? sheetOf(model) : null;
    if (layer && box === null) return null;
    const frame = box === null ? "" : `|${box.x} ${box.y} ${box.width} ${box.height}`;
    const chain = [root.attrs, ...heads.map((head) => head.attrs)];
    const symbols = symbolsFor(paints, ctx.scene.symbols);
    const used = resourcesFor([...paints, ...symbols], chain, ctx.scene.resources);
    const serials = (list: readonly object[]): string => list.map((paint) => builder.serialOf(paint)).join(" ");
    return {
      key: `${builder.serialOf(root)}|${heads.map((head) => head.head + (head.tail ?? "")).join("")}|${serials(paints)}|${serials(used)}|${serials(symbols)}${frame}`,
      draw: (owner) => {
        // Il contenuto dei simboli conta: un'istanza ne disegna tutte le forme.
        const count = shapeCount([...paints, ...symbols], THUMB_PICTURE_SHAPES);
        if (count > THUMB_PICTURE_SHAPES) return null;
        const framed = box ?? miniatureBox(indexer.frameOf(model, node));
        if (framed === null) return null;
        const live = count <= THUMB_LIVE_SHAPES;
        const resolve = live && images !== undefined ? (href: string, life: Lifetime) => images.url(href, life) : undefined;
        const svg = paintMiniature(paints, chain, framed, owner, resolve, used, drawingFonts.live, symbols);
        return live ? svg : miniaturePicture(svg, owner);
      },
    };
  };

  ctx.treeShown = null;

  /// Vero se l'albero si vede. Nell'ispettore dello Scrittoio la scheda dei
  /// livelli resta montata anche dietro un'altra, e rifare l'albero a ogni
  /// scelta in un disegno grande che nessuno guarda rallenta il clic: si
  /// rifà quando torna in vista. Si parte visibili, e l'osservatore lo dice
  /// dopo.
  let treeInView = true;
  if (typeof IntersectionObserver !== "undefined") {
    const viewer = new IntersectionObserver((records) => {
      treeInView = records[records.length - 1]!.isIntersecting;
      if (treeInView) syncTree();
    });
    viewer.observe(tree.element);
    ctx.life.add(() => viewer.disconnect());
  }

  /// Porta l'albero, se è aperto e si vede, alla scena e alla selezione di
  /// adesso; con `now` anche se l'osservatore non l'ha ancora visto
  /// tornare.
  function syncTree(now = false): void {
    if (!prepareTree(now)) return;
    treeStale = false;
    // Il filtro e i nomi vengono coi livelli.
    tree.setFiltering(has("layers"));
    tree.update(ctx.treeShown!.entries, ctx.selection, ctx.treeShown!.count);
  }
  /// Le voci rifatte che l'albero non mostra ancora.
  let treeStale = false;
  /// La prima metà di `syncTree`: ricava le voci dell'albero senza toccare la
  /// pagina. Vero se l'albero va poi rifatto. Dopo un tratto in un disegno
  /// grande le due metà vanno in due compiti, perché insieme passavano i 50 ms
  /// sul runner della CI.
  /// I nodi che l'albero mostra: il disegno, o mentre si modifica un simbolo
  /// il suo contenuto, che non sta sul foglio.
  const treeNodes = (): { readonly nodes: readonly OutlineNode[]; readonly symbol: string | null } => {
    const isolated = isolatedNode();
    const symbol = isolated?.details?.role === "symbol" ? isolated.facts.id : null;
    return { nodes: symbol === null ? outlineNow().nodes : (outlineNow().symbols.get(symbol) ?? []), symbol };
  };

  /// Le voci dipendono anche da ciò che il livello offre e dal disegno che
  /// si scrive.
  const treeMode = (): string => `${editable()} ${has("layers")} ${has("selection")}`;

  /// Fa le voci dell'albero per al più `sliceMs` millisecondi; vero quando
  /// sono pronte, o quando non servono (l'albero non si vede, o è già della
  /// scena di adesso). `prepareTree` poi le prende senza rifarle.
  ctx.buildTree = (sliceMs: number): boolean => {
    if (tree.element.hidden || !treeInView) return true;
    const index = currentIndex();
    const mode = treeMode();
    if (ctx.treeShown?.index === index && ctx.treeShown.mode === mode) return true;
    return advance(buildingFor(index, mode), performance.now() + sliceMs);
  };

  function prepareTree(now = false): boolean {
    if (tree.element.hidden || (!now && !treeInView)) return false;
    const index = currentIndex();
    const keys = ctx.selection.join("\n");
    const layer = has("layers") ? ctx.currentLayer() : null;
    const current = layer === null ? null : keyOf(layer);
    const mode = treeMode();
    const moved = ctx.treeShown !== null && ctx.treeShown.layer !== current;
    currentKey = current;
    if (ctx.treeShown?.index !== index || ctx.treeShown.mode !== mode) {
      // Le voci a metà si finiscono qui, in un colpo.
      const work = buildingFor(index, mode);
      advance(work, Infinity);
      building = null;
      ctx.treeShown = { index, layer: current, mode, entries: work.entries, refusals: work.refusals, count: countObjects(work.nodes), keys: "" };
    } else if (moved) {
      ctx.treeShown.layer = current;
    } else if (ctx.treeShown.keys === keys && !treeStale) {
      return false;
    }
    ctx.treeShown.keys = keys;
    treeStale = true;
    return true;
  }
  ctx.syncTree = syncTree;
  ctx.prepareTree = (): void => void prepareTree();

  /// Vero se la voce `key` si rinomina adesso; se no, lo dice e dice perché.
  /// Un oggetto che il disegno non sa riscrivere lo dice prima che si scriva
  /// il nome.
  function canRename(key: string): boolean {
    const model = ctx.engine.model;
    const outlined = outlineNow().byKey.get(key);
    if (model === null || outlined === undefined || !editable() || !has("layers")) return false;
    const refusal = ctx.treeShown?.refusals.get(key);
    if (refusal !== undefined) {
      announce(t(`draw.rename.${refusal}`));
      return false;
    }
    if (outlined.item.role !== "layer" && !nameable(model, outlined.item)) {
      announce(t("draw.rename.foreign"));
      return false;
    }
    // Nel Completo del motore un livello bloccato non cambia nome (K6 T15, giro 4).
    const layer = outlined.item.role === "layer" ? currentIndex().layers.find((each) => keyOf(each) === key) : undefined;
    const frozen = layer === undefined ? null : ctx.layerFrozen(layer);
    if (frozen !== null) {
      announce(t(frozen));
      return false;
    }
    return true;
  }
  ctx.canRename = canRename;

  /// Dà alla voce `key` il nome `name`, già ripulito: un livello il suo nome,
  /// mai vuoto; un oggetto il suo primo `title`, che un nome vuoto toglie. La
  /// chiave di dopo, che cambia se l'oggetto riceve un id.
  function renameRow(key: string, name: string): string | null {
    const model = ctx.engine.model;
    const outlined = outlineNow().byKey.get(key);
    if (model === null || outlined === undefined || !editable() || !has("layers")) return null;
    ctx.cancelGesture();
    if (outlined.item.role === "layer") {
      const layer = currentIndex().layers.find((each) => keyOf(each) === key);
      if (layer === undefined) return null;
      const next = layerName(name);
      if (next === "") {
        announce(t("draw.layer.name.required"));
        return null;
      }
      if (next === layer.name) {
        announce(t("draw.unchanged"));
        return null;
      }
      // Il livello corrente resta lui anche se riceve un id.
      const before = ctx.currentLayer();
      const isCurrent = before !== null && keyOf(before) === key;
      // Col Completo del motore acceso il nome passa dal motore (K6 T15, giro 4), e arriva
      // dopo: la chiave resta la stessa, perché ci passa solo un livello che ha già il suo id.
      if ((ctx.livelliMotore?.() ?? null) !== null && layer.id !== null) {
        ctx.layerWrite(ctx.layerRename(layer, next, isCurrent));
        return key;
      }
      const arranged = renameLayerOps(model, layer, next, newIds());
      const now = arranged.keys[0] ?? key;
      if (!ctx.writeLayers("draw.action.layer_rename", arranged, isCurrent ? now : null)) return null;
      announce(t("draw.layer.renamed", { name: layerTitle({ ...layer, name: next }) }));
      return now;
    }
    const change = nameOps(model, outlined.item, name, newIds());
    if (change === "foreign") {
      announce(t("draw.rename.foreign"));
      return null;
    }
    if (change.ops.length === 0) return key;
    const now = change.keys[0] ?? key;
    const before = ctx.selection;
    if (ctx.commit("draw.action.name", asGesture(change.ops)) === null) return null;
    // Scelto prima, scelto dopo, anche con l'id nuovo.
    if (now !== key && before.includes(key)) ctx.select(before.map((each) => (each === key ? now : each)));
    const after = outlineNow().byKey.get(now);
    announce(name !== "" ? t("draw.named", { name }) : t("draw.unnamed", { name: after === undefined ? "" : describeNode(after, currentIndex().get(now) ?? undefined, false) }));
    return now;
  }
  ctx.renameRow = renameRow;

  /// Dove `drop` porta le voci `keys` dell'albero: i loro nodi, il
  /// contenitore che le riceve, il posto fra i suoi figli e se sono livelli;
  /// o perché no, a parole. `null` se non c'è niente da dire: il disegno non
  /// si scrive, o le voci non ci sono più.
  const placing = (keys: readonly string[], drop: TreeDrop): Placing | DrawKey | null => {
    const model = ctx.engine.model;
    if (model === null || !editable() || !has("layers") || keys.length === 0) return null;
    const outlined = outlineNow();
    const host = outlined.byKey.get(drop.key);
    if (host === undefined) return null;
    const items: OutlineNode[] = [];
    for (const key of keys) {
      const item = outlined.byKey.get(key);
      if (item === undefined) return null;
      const refusal = ctx.treeShown?.refusals.get(key);
      if (refusal !== undefined) return `draw.move.${refusal}`;
      items.push(item);
    }
    // Un livello va solo alla radice o dentro un livello, dove diventa un
    // sottolivello (formato della scena §3), e da solo; un oggetto non va fra
    // i livelli della radice, ma dentro.
    const layers = items[0]!.item.role === "layer";
    const inside = drop.place === "top" || drop.place === "bottom";
    if (items.some((item) => (item.item.role === "layer") !== layers)) return "draw.move.layers";
    const target = nodeOf(model, host.item);
    const parent = inside ? target : target.parent;
    if (parent === null || parent.kind !== "container") return null;
    const parentIsLayer = parent.details?.role === "layer";
    if (layers ? parent !== model.root && !parentIsLayer : parent === model.root && host.item.role === "layer") return "draw.move.layers";
    const moving = items.map((item) => nodeOf(model, item.item));
    // Né dentro sé stesso, né dentro qualcosa di bloccato, né un
    // collegamento dentro un altro.
    let linked = false;
    for (let at: ContainerNode | null = parent; at !== null && at !== model.root; at = at.parent) {
      if (moving.includes(at)) return "draw.move.inside";
      if (at.details?.locked === true) return at.details.role === "layer" ? "draw.move.into_layer_locked" : "draw.move.into_locked";
      if (at.details?.role === "link") linked = true;
    }
    if (linked && moving.some((node) => holdsLink(node))) return "draw.move.link";
    let at: Place;
    if (drop.place === "top") at = "last";
    else if (drop.place === "bottom") at = "first";
    else if (drop.place === "before") at = { after: target };
    else {
      // Dietro a lui: dopo ciò che gli sta subito dietro.
      const siblings = elementChildren(parent);
      const behind = siblings[siblings.indexOf(target) - 1];
      at = behind === undefined ? "first" : { after: behind };
    }
    return { moving, parent, at, layers };
  };
  ctx.placing = placing;

  /// Porta le voci `keys` dell'albero in `drop`, in un passo della
  /// cronologia, e lo dice; la selezione le segue. Le chiavi di dopo, nello
  /// stesso ordine; `null` se non si sono spostate, e si dice perché.
  function moveRows(keys: readonly string[], drop: TreeDrop): readonly string[] | null {
    const model = ctx.engine.model;
    const plan = placing(keys, drop);
    if (model === null || plan === null) return null;
    if (typeof plan === "string") {
      announce(t(plan));
      return null;
    }
    ctx.cancelGesture();
    const arranged = placeOps(model, plan.moving, plan.parent, plan.at, newIds());
    if (arranged === null) {
      announce(t("draw.move.flat"));
      return null;
    }
    // Lasciato dov'era: niente da scrivere, e niente da dire.
    if (arranged.ops.length === 0) return arranged.keys;
    // Un livello si sposta con tutto ciò che ha; un oggetto prende l'opacità
    // e la visibilità del contenitore in cui entra.
    const looked = ctx.keptLook(arranged, { key: "draw.move.styled", containers: plan.layers ? "keep" : "take" });
    if (looked === null) return null;
    if (plan.layers) {
      // Il livello corrente resta lui, anche se riceve un id.
      const current = ctx.currentLayer();
      const at = current === null ? -1 : keys.indexOf(keyOf(current));
      if (!ctx.writeLayers("draw.action.layer_order", looked, at < 0 ? null : looked.keys[at] ?? null)) return null;
    } else {
      if (ctx.commit("draw.action.place", asGesture(looked.ops)) === null) return null;
      ctx.select(looked.keys);
    }
    announceMove(looked.keys, looked.kept);
    return looked.keys;
  }
  ctx.moveRows = moveRows;

  /// Dice dove sono arrivate le voci `keys`: un livello a che posto dalla
  /// cima, un oggetto dentro che cosa e a che posto dal davanti; poi
  /// `note`, se c'è, con lo spazio davanti.
  const announceMove = (keys: readonly string[], note = ""): void => {
    const outlined = outlineNow();
    const first = outlined.byKey.get(keys[0] ?? "");
    if (first === undefined) return;
    const find = (list: readonly OutlineNode[], parent: OutlineNode | null): { readonly parent: OutlineNode | null; readonly list: readonly OutlineNode[] } | null => {
      for (const node of list) {
        if (node === first) return { parent, list };
        const inner = find(node.children, node);
        if (inner !== null) return inner;
      }
      return null;
    };
    const spot = find(outlined.nodes, null);
    if (spot === null) return;
    if (first.item.role === "layer") {
      const layers = spot.list.filter((node) => node.item.role === "layer");
      const layer = currentIndex().layers.find((each) => keyOf(each) === first.key);
      const name = layer === undefined ? first.name ?? "" : layerTitle(layer);
      announce(`${t("draw.layer.placed", { name, position: layers.length - layers.indexOf(first), total: layers.length })}${note}`);
      return;
    }
    const index = currentIndex();
    const parent = spot.parent;
    const layer = parent?.item.role === "layer" ? index.layers.find((each) => keyOf(each) === parent.key) : undefined;
    const where = parent === null
      ? t("draw.where.root")
      : layer !== undefined
        ? t("draw.where.layer", { name: layerTitle(layer) })
        : t("draw.where.group", { name: describeNode(parent, index.get(parent.key) ?? undefined, false) });
    // I posti si contano dal davanti, come le righe; più oggetti stanno
    // vicini, dal più avanti.
    const total = spot.list.length;
    const front = outlined.byKey.get(keys[keys.length - 1] ?? "") ?? first;
    const from = total - spot.list.indexOf(front);
    const placed = keys.length === 1
      ? t("draw.placed", { name: describeNode(first, index.get(first.key) ?? undefined, false), where, position: from, total })
      : plural(keys.length, "draw.placed.one", "draw.placed.other", { where, from, to: from + keys.length - 1, total });
    announce(`${placed}${note}`);
  };

  /// «Rinomina», e F2 sul foglio su un oggetto che non è un testo: il campo
  /// del nome nell'albero, che si apre.
  function renameSelection(): void {
    if (!has("layers") || !editable()) return;
    const units = selectedUnits();
    if (units.length !== 1) {
      announce(t("draw.rename.none"));
      return;
    }
    if (tree.element.hidden || !treeInView) ctx.showObjects(true);
    syncTree(true);
    tree.rename(units[0]!.key);
  }
  ctx.renameSelection = renameSelection;

  /// Apre o chiude la cronologia; aperta, il fuoco ci va.
  function showHistory(open: boolean, focus = true): void {
    if (open && !has("history")) return;
    // Nell'ispettore: la sua scheda, e il fuoco ci va.
    if (ctx.routed("history", open)) {
      if (open && focus && !historyPanel.element.hidden) historyPanel.focus();
      return;
    }
    if (!open && historyPanel.element.contains(document.activeElement)) surface.focus({ preventScroll: true });
    historyPanel.element.hidden = !open;
    historyButton.setAttribute("aria-expanded", String(open));
    ctx.syncDock();
    if (open) {
      ctx.historyShown = null;
      syncHistory();
      if (focus) historyPanel.focus();
    }
  }
  ctx.showHistory = showHistory;

  /// Porta la cronologia, se è aperta, alla pila di adesso.
  function syncHistory(): void {
    if (historyPanel.element.hidden) return;
    const canEdit = editable();
    if (ctx.historyShown !== null && ctx.historyShown.revision === history.revision && ctx.historyShown.editable === canEdit) return;
    ctx.historyShown = { revision: history.revision, editable: canEdit };
    historyPanel.update({
      steps: history.steps(),
      done: history.done,
      start: history.start,
      trimmed: history.trimmed,
      limit: HISTORY_LIMIT,
      marks: history.marks,
      editable: canEdit,
    });
  }
  ctx.syncHistory = syncHistory;

  /// Apre o chiude la verifica dell'accessibilità; aperta, il fuoco ci va.
  /// Chiusa, dimentica ciò che ha letto.
  function showAccess(open: boolean, focus = true): void {
    if (open && !has("accessibility")) return;
    // Nell'ispettore: la sua scheda, e il fuoco ci va.
    if (ctx.routed("accessibility", open)) {
      if (open && focus && !accessPanel.element.hidden) accessPanel.focus();
      return;
    }
    if (!open && accessPanel.element.contains(document.activeElement)) surface.focus({ preventScroll: true });
    accessPanel.element.hidden = !open;
    accessButton.setAttribute("aria-expanded", String(open));
    ctx.syncDock();
    ctx.accessShown = null;
    if (open) {
      syncAccess(true);
      if (focus) accessPanel.focus();
    } else {
      clearTimeout(ctx.auditTimer);
      ctx.audited = null;
      accessNames.clear();
    }
  }
  ctx.showAccess = showAccess;

  /// I problemi del testo `text`; nessuno se non si legge.
  const auditOf = (text: string): readonly Problem[] => {
    try {
      const audit = auditScene(text);
      return problemsOf(audit.scene, audit.measures);
    } catch {
      return [];
    }
  };

  /// Il nome a parole di ogni oggetto della verifica, come nell'albero, per
  /// chiave: si rifà a ogni disegno nuovo.
  const accessNames = new Map<string, string>();
  ctx.accessNames = accessNames;
  const accessName = (key: string): string => {
    let name = accessNames.get(key);
    if (name === undefined) {
      const node = outlineNow().byKey.get(key);
      name = node === undefined ? key : describeNode(node, currentIndex().get(key) ?? undefined);
      accessNames.set(key, name);
    }
    return name;
  };
  ctx.accessName = accessName;

  /// Vero se la verifica si vede. Nell'ispettore dello Scrittoio la sua
  /// scheda resta montata anche dietro un'altra, e rileggere a ogni cambio
  /// un disegno grande che nessuno guarda ferma la pagina: si rilegge quando
  /// torna in vista. Si parte visibili, e l'osservatore lo dice dopo.
  let accessInView = true;
  if (typeof IntersectionObserver !== "undefined") {
    const viewer = new IntersectionObserver((records) => {
      accessInView = records[records.length - 1]!.isIntersecting;
      if (accessInView) syncAccess(true);
      else clearTimeout(ctx.auditTimer);
    });
    viewer.observe(accessPanel.element);
    ctx.life.add(() => viewer.disconnect());
  }

  /// Porta la verifica, se è aperta e si vede, al disegno di adesso. L'ordine
  /// di lettura segue subito; i problemi di un disegno cambiato si rileggono
  /// un momento dopo l'ultimo cambio, o subito con `now`.
  function syncAccess(now = false): void {
    if (accessPanel.element.hidden || !accessInView) return;
    const text = ctx.engine.text;
    if (ctx.audited === null || ctx.audited.text !== text) {
      clearTimeout(ctx.auditTimer);
      if (now || ctx.audited === null) ctx.audited = { text, problems: auditOf(text) };
      else ctx.auditTimer = setTimeout(() => syncAccess(true), AUDIT_MS);
    }
    const { items, nodes } = outlineNow();
    const selected = ctx.selection.length === 1 ? ctx.selection[0]! : null;
    const canEdit = editable();
    if (ctx.accessShown !== null && ctx.accessShown.problems === ctx.audited.problems && ctx.accessShown.items === items && ctx.accessShown.selected === selected && ctx.accessShown.editable === canEdit) return;
    if (ctx.accessShown?.items !== items) accessNames.clear();
    ctx.accessShown = { problems: ctx.audited.problems, items, selected, editable: canEdit };
    // Un oggetto che non si sceglie, bloccato o fuori dal gruppo isolato, non
    // si corregge da qui: ci si va, e si dice perché.
    const index = currentIndex();
    const problems = ctx.audited.problems.map((problem) =>
      problem.key === null || problem.fix === null || index.get(problem.key) !== null ? problem : { ...problem, fix: null },
    );
    accessPanel.update({ problems, reading: readingOrder(nodes), nameOf: accessName, selected, editable: canEdit });
  }
  ctx.syncAccess = syncAccess;

  /// Il problema `code` dell'oggetto `key` nel disegno di adesso, letto di
  /// nuovo se è cambiato; `null` se non c'è più.
  const problemNow = (code: AuditCode, key: string | null): Problem | null => {
    syncAccess(true);
    return ctx.audited?.problems.find((problem) => problem.code === code && problem.key === key) ?? null;
  };

  /// Sceglie l'oggetto `key` e lo mostra; uno che non si sceglie lo dice.
  function goToObject(key: string): void {
    ctx.cancelGesture();
    const unit = currentIndex().get(key);
    if (unit === null) {
      announce(t("draw.access.unreachable", { name: accessName(key) }));
      return;
    }
    ctx.select([key]);
    ctx.frameBounds(unit.bounds);
    announceSelection();
  }
  ctx.goToObject = goToObject;

  /// La selezione di prima, con l'oggetto `key` che ora si chiama `now`.
  const renamedIn = (key: string, now: string): void => {
    if (now !== key && ctx.selection.includes(key)) ctx.select(ctx.selection.map((each) => (each === key ? now : each)));
  };

  /// Corregge `stale`, com'è nel disegno di adesso, in un passo.
  function fixProblem(stale: Problem): void {
    const problem = problemNow(stale.code, stale.key);
    const fix = problem?.fix ?? null;
    if (problem === null || fix === null) return;
    if (fix.kind === "title") {
      if (has("properties")) ctx.showPanel(true, false);
      titleInput.focus();
      titleInput.select();
      return;
    }
    if (fix.kind === "describe" || !editable()) return;
    const model = ctx.engine.model;
    const unit = problem.key === null ? null : currentIndex().get(problem.key);
    if (model === null || unit === null) return;
    ctx.cancelGesture();
    const change: LookChange = fix.kind === "size" ? { size: fix.size } : fix.paint === "fill" ? { fill: fix.color } : { stroke: fix.color };
    const restyled = lookOps(model, [unit], change, measureText, newIds());
    if (restyled.ops.length === 0) return;
    const name = accessName(unit.key);
    if (ctx.commit(fix.kind === "size" ? "draw.action.font_size" : fix.paint === "fill" ? "draw.action.fill" : "draw.action.outline_color", asGesture(restyled.ops)) === null) return;
    renamedIn(unit.key, restyled.keys[0] ?? unit.key);
    syncAccess(true);
    announce(
      fix.kind === "size"
        ? t("draw.access.fixed.size", { name, size: hundredthsText(fix.size) })
        : t("draw.access.fixed.color", { name, color: fix.color, ratio: hundredthsText(Math.floor(fix.ratio * 100) / 100) }),
    );
  }
  ctx.fixProblem = fixProblem;

  /// Dà all'immagine `key` la descrizione `text`, il suo titolo, in un
  /// passo. Vero se l'ha scritta.
  function writeDescription(key: string, text: string): boolean {
    const model = ctx.engine.model;
    const node = outlineNow().byKey.get(key);
    if (model === null || node === undefined || currentIndex().get(key) === null || !editable()) return false;
    ctx.cancelGesture();
    const change = nameOps(model, node.item, text, newIds());
    if (change === "foreign") {
      announce(t("draw.rename.foreign"));
      return false;
    }
    if (change.ops.length === 0 || ctx.commit("draw.action.describe", asGesture(change.ops)) === null) return false;
    renamedIn(key, change.keys[0] ?? key);
    announce(t("draw.access.described", { text }));
    return true;
  }
  ctx.writeDescription = writeDescription;

  /// Dichiara decorativa l'immagine `key`, in un passo: lo screen reader la
  /// salta. Vero se l'ha dichiarata.
  function writeDecorative(key: string): boolean {
    const model = ctx.engine.model;
    const node = outlineNow().byKey.get(key);
    if (model === null || node === undefined || currentIndex().get(key) === null || !editable()) return false;
    ctx.cancelGesture();
    const name = accessName(key);
    const change = decorativeOps(model, node.item, newIds());
    if (change.ops.length === 0 || ctx.commit("draw.action.decorative", asGesture(change.ops)) === null) return false;
    renamedIn(key, change.keys[0] ?? key);
    announce(t("draw.access.decorated", { name }));
    return true;
  }
  ctx.writeDecorative = writeDecorative;

  /// Dalla verifica: descrive l'immagine `key`, se le serve ancora.
  function describeImage(key: string, text: string): void {
    if (problemNow("S012", key) === null) return;
    if (writeDescription(key, text)) syncAccess(true);
  }
  ctx.describeImage = describeImage;

  /// Dalla verifica: dichiara decorativa l'immagine `key`, se le serve
  /// ancora una descrizione.
  function decorateImage(key: string): void {
    if (problemNow("S012", key) === null) return;
    if (writeDecorative(key)) syncAccess(true);
  }
  ctx.decorateImage = decorateImage;
}
