// Il disegno di un diagramma in uno dei cinque stili: le variabili del tema
// `base` di Mermaid, il CSS che le rifinisce, il carattere incorporato e la
// tavola (carta, trama, margine) attorno all'SVG.
//
// Le tavolozze stanno in `mermaid-styles.ts`, che serve anche al menu degli
// stili e alle strisce di colore; questo modulo serve soltanto quando si
// disegna, e si carica insieme a Mermaid (`ui/mermaid.ts`), fuori dal chunk
// del documento.
//
// Tutto qui è puro — niente DOM, tranne `decorateSvg` che lavora su un
// documento SVG già analizzato — e si prova senza Mermaid.

import type { DiagramStyleId } from "../theme/diagram-style";
import {
  contrast,
  DIAGRAM_FONTS,
  inkTint,
  mix,
  parseHex,
  readableOn,
  seriesBorder,
  seriesLabel,
  type DiagramFont,
  type DiagramPalette,
} from "./mermaid-styles";

/// Un colore di testo solo per tutte le fette di una torta: quello col
/// contrasto minimo più alto fra inchiostro e carta.
function pieLabel(p: DiagramPalette): string {
  const candidates = [p.ink, p.ground, "#ffffff", "#111111"];
  let best = candidates[0]!;
  let bestWorst = 0;
  for (const candidate of candidates) {
    const worst = Math.min(...p.series.map((color) => contrast(candidate, color)));
    if (worst > bestWorst) {
      bestWorst = worst;
      best = candidate;
    }
  }
  return best;
}

/// La regola `@font-face` che porta il carattere dentro l'SVG.
export function fontFaceCss(font: DiagramFont, base64: string): string {
  const { family } = DIAGRAM_FONTS[font];
  return `@font-face{font-family:"${family}";font-style:normal;font-weight:100 900;`
    + `src:url(data:font/woff2;base64,${base64}) format("woff2");}`;
}

// ---------------------------------------------------------------------------
// Le variabili di Mermaid.
// ---------------------------------------------------------------------------

/// Tutte le variabili del tema `base` che i diagrammi leggono. Ogni colore
/// è scritto: nessuno lo deriva Mermaid, che scurirebbe e invertirebbe a modo
/// suo le serie e le etichette.
export function themeVariablesFor(p: DiagramPalette): Record<string, unknown> {
  const font = DIAGRAM_FONTS[p.font];
  const paper = p.paper ?? p.ground;
  const soft = (color: string, amount: number) => mix(color, p.ground, amount);
  const v: Record<string, unknown> = {
    darkMode: p.dark,
    background: paper,
    fontFamily: font.stack,
    fontSize: `${font.size}px`,
    primaryColor: p.primary.fill,
    primaryTextColor: p.primary.text,
    primaryBorderColor: p.primary.border,
    secondaryColor: p.secondary.fill,
    secondaryTextColor: p.secondary.text,
    secondaryBorderColor: p.secondary.border,
    tertiaryColor: p.tertiary.fill,
    tertiaryTextColor: p.tertiary.text,
    tertiaryBorderColor: p.tertiary.border,
    noteBkgColor: p.note.fill,
    noteTextColor: p.note.text,
    noteBorderColor: p.note.border,
    lineColor: p.line,
    arrowheadColor: p.line,
    textColor: p.ink,
    titleColor: p.ink,
    border1: p.primary.border,
    border2: p.tertiary.border,
    mainBkg: p.primary.fill,
    nodeBkg: p.primary.fill,
    nodeBorder: p.primary.border,
    nodeTextColor: p.primary.text,
    clusterBkg: p.cluster.fill,
    clusterBorder: p.cluster.border,
    defaultLinkColor: p.line,
    edgeLabelBackground: paper,
    errorBkgColor: soft(p.accent, 0.18),
    errorTextColor: readableOn(soft(p.accent, 0.18), [p.ink]),
    // Sequenze.
    actorBkg: p.primary.fill,
    actorBorder: p.primary.border,
    actorTextColor: p.primary.text,
    actorLineColor: soft(p.line, 0.6),
    signalColor: p.line,
    signalTextColor: p.ink,
    labelBoxBkgColor: p.secondary.fill,
    labelBoxBorderColor: p.secondary.border,
    labelTextColor: p.secondary.text,
    loopTextColor: p.ink,
    activationBkgColor: p.tertiary.fill,
    activationBorderColor: p.tertiary.border,
    sequenceNumberColor: readableOn(p.line, [paper, p.ink]),
    // Stati.
    labelColor: p.ink,
    stateBkg: p.primary.fill,
    stateLabelColor: p.primary.text,
    labelBackgroundColor: paper,
    altBackground: p.tertiary.fill,
    compositeBackground: paper,
    compositeTitleBackground: p.primary.fill,
    compositeBorder: p.primary.border,
    transitionColor: p.line,
    transitionLabelColor: p.ink,
    specialStateColor: p.line,
    innerEndBackground: p.primary.border,
    // Classi, entità, requisiti.
    classText: p.primary.text,
    attributeBackgroundColorOdd: soft(p.primary.fill, 0.55),
    attributeBackgroundColorEven: p.primary.fill,
    rowOdd: soft(p.primary.fill, 0.55),
    rowEven: p.primary.fill,
    requirementBackground: p.primary.fill,
    requirementBorderColor: p.primary.border,
    requirementBorderSize: String(p.stroke),
    requirementTextColor: p.primary.text,
    relationColor: p.line,
    relationLabelBackground: paper,
    relationLabelColor: p.ink,
    personBkg: p.primary.fill,
    personBorder: p.primary.border,
    // Gantt.
    sectionBkgColor: soft(p.series[0]!, 0.22),
    altSectionBkgColor: paper,
    sectionBkgColor2: soft(p.series[1]!, 0.22),
    excludeBkgColor: soft(p.muted, 0.12),
    taskBorderColor: p.primary.border,
    taskBkgColor: p.primary.fill,
    taskTextColor: p.primary.text,
    taskTextLightColor: p.primary.text,
    taskTextOutsideColor: p.ink,
    taskTextDarkColor: p.ink,
    taskTextClickableColor: p.accent,
    activeTaskBorderColor: p.accent,
    activeTaskBkgColor: p.secondary.fill,
    gridColor: soft(p.line, 0.3),
    doneTaskBkgColor: soft(p.muted, 0.28),
    doneTaskBorderColor: p.muted,
    critBorderColor: p.accent,
    critBkgColor: soft(p.accent, 0.3),
    todayLineColor: p.accent,
    vertLineColor: p.accent,
    // Torta.
    pieTitleTextColor: p.ink,
    pieSectionTextColor: pieLabel(p),
    pieLegendTextColor: p.ink,
    pieStrokeColor: paper,
    pieStrokeWidth: "2px",
    pieOuterStrokeColor: paper,
    pieOuterStrokeWidth: "0px",
    pieOpacity: "1",
    // Percorso utente.
    faceColor: p.note.fill,
    // Quadranti.
    quadrant1Fill: soft(p.series[0]!, 0.2),
    quadrant2Fill: soft(p.series[1]!, 0.2),
    quadrant3Fill: soft(p.series[2]!, 0.2),
    quadrant4Fill: soft(p.series[3]!, 0.2),
    quadrant1TextFill: p.ink,
    quadrant2TextFill: p.ink,
    quadrant3TextFill: p.ink,
    quadrant4TextFill: p.ink,
    quadrantPointFill: p.accent,
    quadrantPointTextFill: p.ink,
    quadrantXAxisTextFill: p.ink,
    quadrantYAxisTextFill: p.ink,
    quadrantInternalBorderStrokeFill: soft(p.line, 0.45),
    quadrantExternalBorderStrokeFill: p.line,
    quadrantTitleFill: p.ink,
    // Grafici.
    xyChart: {
      backgroundColor: paper,
      titleColor: p.ink,
      dataLabelColor: p.ink,
      legendTextColor: p.ink,
      xAxisTitleColor: p.ink,
      xAxisLabelColor: p.muted,
      xAxisTickColor: p.muted,
      xAxisLineColor: p.line,
      yAxisTitleColor: p.ink,
      yAxisLabelColor: p.muted,
      yAxisTickColor: p.muted,
      yAxisLineColor: p.line,
      plotColorPalette: p.series.join(","),
    },
    radar: {
      axisColor: p.line,
      graticuleColor: soft(p.line, 0.5),
      curveOpacity: 0.4,
    },
    // Rami.
    commitLabelColor: p.ink,
    commitLabelBackground: p.secondary.fill,
    tagLabelColor: p.primary.text,
    tagLabelBackground: p.primary.fill,
    tagLabelBorder: p.primary.border,
    // Architettura.
    archEdgeColor: p.line,
    archEdgeArrowColor: p.line,
    archGroupBorderColor: p.cluster.border,
    scaleLabelColor: p.ink,
  };
  for (let i = 0; i < 12; i++) {
    const color = p.series[i % p.series.length]!;
    const label = seriesLabel(p, color);
    v[`cScale${i}`] = color;
    v[`cScaleLabel${i}`] = label;
    v[`cScaleInv${i}`] = label;
    v[`cScalePeer${i}`] = mix(p.ink, color, 0.25);
    v[`pie${i + 1}`] = color;
  }
  for (let i = 0; i < 8; i++) {
    const color = p.series[i]!;
    v[`git${i}`] = color;
    v[`gitInv${i}`] = seriesLabel(p, color);
    v[`gitBranchLabel${i}`] = seriesLabel(p, color);
    v[`fillType${i}`] = inkTint(p, color);
    v[`venn${i + 1}`] = color;
  }
  for (let i = 0; i < 5; i++) {
    v[`surface${i}`] = soft(p.primary.fill, 1 - i * 0.08);
    v[`surfacePeer${i}`] = soft(p.primary.border, 0.5 - i * 0.05);
  }
  return v;
}

/// Il CSS che Mermaid mette dentro l'SVG, sotto l'id del diagramma: angoli,
/// tratti, pesi. Solo proprietà di pittura e geometria: la misura delle
/// etichette resta quella che Mermaid ha calcolato.
export function themeCssFor(style: DiagramStyleId, p: DiagramPalette): string {
  const r = p.radius;
  const s = p.stroke;
  const rules = [
    `.node rect,.node polygon,.node circle,.node ellipse,.node path{stroke-width:${s}px;}`,
    `.node rect{rx:${r}px;ry:${r}px;}`,
    `.cluster rect{rx:${r + 2}px;ry:${r + 2}px;stroke-width:${s}px;}`,
    // Il tracciato (E26, `.dg-e` del prototipo): uno spessore per tutti gli
    // stili, capi e gomiti tondi; il tratteggio a passi di 4, che i capi tondi
    // non chiudono. Le etichette dei collegamenti stanno su un ritaglio pieno
    // della carta (`.lbg`), nel colore attenuato (`.lt`).
    `.flowchart-link,.edgePath .path,.transition,.relation,.messageLine0,.messageLine1{stroke-width:${p.edge}px;stroke-linecap:round;stroke-linejoin:round;}`,
    `.flowchart-link.edge-pattern-dotted,.flowchart-link.edge-pattern-dashed,.messageLine1{stroke-dasharray:4 4;}`,
    `.edgeLabel,.edgeLabel p,.labelBkg{background-color:${p.paper ?? p.ground};}`,
    `.edgeLabel rect{fill:${p.paper ?? p.ground};opacity:1;rx:5px;ry:5px;}`,
    `.edgeLabel .label text,.edgeLabel .label tspan{fill:${p.muted};}`,
    // Le punte sottili (`decorateSvg`): solo il pieno, nel colore del tratto.
    // Più forte di `[id$="-arrowhead"] path` e di `.marker` di Mermaid.
    `marker path.${ARROW_CLASS}{fill:${p.line};stroke:none;}`,
    `.actor,.note,.labelBox,rect.task,rect.section{rx:${Math.min(r, 8)}px;ry:${Math.min(r, 8)}px;}`,
    `.titleText,.pieTitleText,.cluster-label .nodeLabel{font-weight:600;}`,
    `.actor-man circle,.actor-man line{stroke:${p.primary.border};fill:${p.primary.fill};}`,
    // Sankey: i nodi — i soli rettangoli senza classe — prendono la serie (il
    // motore ha una sua tavolozza fissa), gli archi un velo neutro, le
    // etichette l'inchiostro.
    ...p.series.map((color, i) => `.nodes>.node:nth-child(${p.series.length}n+${i + 1})>rect:not([class]){fill:${color};}`),
    `.node-labels text{fill:${p.ink};}`,
    // Nodi tinti: forma, bordo ed etichetta dallo stesso colore.
    ...nodeHueRules(p),
    // Decisioni e capi col loro colore, quando lo stile li distingue.
    ...shapeRules(p),
    // Gantt: d3 scrive le linee della griglia con `currentColor`, che vince
    // sul colore che Mermaid dà al gruppo.
    `.grid .tick line{stroke:${mix(p.line, p.ground, 0.3)};}`,
    // Percorso utente: facce e bocche nei toni dello stile, e gli attori
    // nella serie (il motore fissa i suoi colori al primo caricamento).
    `.face{stroke:${p.muted};}`,
    `.mouth{stroke:${p.muted};}`,
    ...p.series.slice(0, 6).map((color, i) => `circle.actor-${i}{fill:${color};stroke:${seriesBorder(p, color)};}`),
    `.links .link{mix-blend-mode:normal!important;}`,
    `.mindmap-node .node-bkg,.section-root rect{stroke-width:0;}`,
  ];
  switch (style) {
    case "aurora":
      rules.push(
        `.node rect,.node polygon,.node circle,.node ellipse,.actor,.note,.cluster rect{filter:drop-shadow(0 2px 5px ${p.dark ? "rgba(0,0,0,0.45)" : "rgba(76,29,149,0.16)"});}`,
      );
      break;
    case "blueprint":
      rules.push(
        `.cluster rect{stroke-dasharray:6 4;}`,
        `.node rect,.node polygon,.node circle,.node ellipse{fill-opacity:${p.dark ? 0.85 : 1};}`,
        `.edgeLabel,.edgeLabel p{letter-spacing:0.02em;}`,
      );
      break;
    case "inchiostro":
      rules.push(
        `.cluster rect{stroke-dasharray:1 3;stroke-linecap:round;}`,
      );
      break;
    case "acquerello":
      rules.push(
        `.node rect,.node polygon,.node circle,.node ellipse{stroke-opacity:0.85;}`,
        `.cluster rect{stroke-dasharray:3 3;}`,
      );
      break;
    default:
      break;
  }
  // I colori dati a mano vengono dopo: vincono sullo stile e sulle tinte.
  rules.push(...ownColorRules(p));
  return rules.join("");
}

/// Le forme di ogni gruppo di colori dati a mano, come Mermaid 11 le disegna
/// (figli diretti del nodo): i nodi sono rettangoli e tracciati semplici, le
/// decisioni poligoni (il rombo, l'esagono), inizio e fine cerchi, capsule
/// (`outer-path`) e i pallini degli stati. `:nth-child(n)` prende ogni nodo
/// con lo stesso peso delle tinte alternate, che così perdono.
const OWN_SHAPES: Readonly<Record<"nodes" | "decisions" | "ends", readonly string[]>> = {
  nodes: ["rect.label-container", "path.label-container:not(.outer-path)"],
  decisions: ["polygon.label-container"],
  ends: ["circle.label-container", ".outer-path", "circle.state-start"],
};

/// Le decisioni e i capi dello stile (`decision`, `terminal`): forma, bordo e
/// scritta. Il peso resta quello misurato da Mermaid: una scritta più piena
/// uscirebbe dalla sua etichetta.
export function shapeRules(p: DiagramPalette): string[] {
  const rules: string[] = [];
  const node = ".nodes>.node:nth-child(n)";
  for (const [group, look] of [["decisions", p.decision], ["ends", p.terminal]] as const) {
    if (!look) continue;
    const shapes = OWN_SHAPES[group];
    rules.push(
      `${shapes.map((shape) => `${node}>${shape},${node}>${shape} path`).join(",")}{fill:${look.fill};stroke:${look.border};}`,
      `${shapes.map((shape) => `${node}>${shape}~.label text,${node}>${shape}~.label .nodeLabel`).join(",")}{fill:${look.text};color:${look.text};}`,
    );
  }
  return rules;
}

/// Le regole dei colori dati a mano: forma, bordo un po' più scuro, scritta
/// chiara o scura secondo il fondo.
export function ownColorRules(p: DiagramPalette): string[] {
  const own = p.own;
  if (!own) return [];
  const rules: string[] = [];
  for (const group of ["nodes", "decisions", "ends"] as const) {
    const color = own[group];
    if (!color) continue;
    const node = ".nodes>.node:nth-child(n)";
    const shapes = OWN_SHAPES[group];
    const label = readableOn(color, [p.ink, "#ffffff", "#111111"]);
    rules.push(
      `${shapes.map((shape) => `${node}>${shape},${node}>${shape} path`).join(",")}{fill:${color};stroke:${seriesBorder(p, color)};}`,
      `${shapes.map((shape) => `${node}>${shape}~.label text,${node}>${shape}~.label .nodeLabel`).join(",")}{fill:${label};color:${label};}`,
    );
  }
  return rules;
}

/// Le tinte alternate dei nodi. Le forme sono i figli diretti con la classe
/// `label-container` (rettangolo, rombo, cerchio); le classi UML, disegnate
/// a tratti, restano del primario.
function nodeHueRules(p: DiagramPalette): string[] {
  const n = Math.min(p.nodeHues, p.series.length);
  const rules: string[] = [];
  for (let i = 0; i < n; i++) {
    const color = p.series[i]!;
    const node = `.nodes>.node:nth-child(${n}n+${i + 1})`;
    rules.push(
      `${node}>rect.label-container,${node}>polygon.label-container,${node}>circle.label-container{fill:${color};stroke:${seriesBorder(p, color)};}`,
      `${node}>.label text,${node}>.label .nodeLabel{fill:${seriesLabel(p, color)};color:${seriesLabel(p, color)};}`,
    );
  }
  return rules;
}

/// Le distanze del prototipo per un flusso dall'alto in basso (`gapR` e
/// `gapN` di `dgSvg`): valgono anche da sinistra a destra, perché la
/// configurazione non conosce l'orientamento del sorgente.
export const FLOW_RANK_SPACING = 58;
export const FLOW_NODE_SPACING = 34;

/// La configurazione di Mermaid per uno stile: tema `base`, variabili, CSS.
export function mermaidStyleConfig(style: DiagramStyleId, p: DiagramPalette): Record<string, unknown> {
  return {
    theme: "base",
    themeVariables: themeVariablesFor(p),
    themeCSS: themeCssFor(style, p),
    fontFamily: DIAGRAM_FONTS[p.font].stack,
    look: "classic",
    // Il tracciato di E26 con ciò che Mermaid permette: tratti dritti coi
    // gomiti arrotondati (`rounded`, raggio fisso di 5 px), uguale in ogni
    // stile, e le distanze del prototipo fra un livello e l'altro e fra due
    // nodi vicini. Il percorso lo sceglie dagre: ciò che non si ottiene è in
    // «I collegamenti» di `docs/product/editor-diagrams.md`.
    flowchart: { curve: "rounded", padding: 14, rankSpacing: FLOW_RANK_SPACING, nodeSpacing: FLOW_NODE_SPACING },
    sankey: { linkColor: mix(p.line, p.ground, 0.45), showValues: true },
    // Il Gantt misura il contenitore della resa, che è fuori pagina: senza una
    // larghezza propria si disegna a 1200 e poi si rimpicciolisce illeggibile.
    // Le date dell'asse sono corte, o a quella larghezza si accavallano; un
    // `axisFormat` nel sorgente vince comunque.
    gantt: {
      useWidth: 760, fontSize: 12, sectionFontSize: 12, barHeight: 22, barGap: 6,
      leftPadding: 88, rightPadding: 96, gridLineStartPadding: 36, axisFormat: "%d/%m",
    },
    journey: { taskFontFamily: DIAGRAM_FONTS[p.font].stack },
  };
}

// ---------------------------------------------------------------------------
// La tavola: carta, trama, margine.
// ---------------------------------------------------------------------------

const SVG_NS = "http://www.w3.org/2000/svg";
/// Il margine della carta attorno al disegno, in unità del viewBox.
export const PAPER_MARGIN = 18;

function svgElement(doc: Document, name: string, attributes: Record<string, string | number>): Element {
  const element = doc.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

/// Le percentuali di una torta hanno un colore solo in Mermaid; qui ognuna
/// prende quello leggibile sulla sua fetta. Fette e testi nascono dagli stessi
/// dati, nello stesso ordine.
function sliceLabels(root: Element, p: DiagramPalette): void {
  const slices = root.querySelectorAll("path.pieCircle");
  root.querySelectorAll("text.slice").forEach((label, i) => {
    const color = slices[i]?.getAttribute("fill") ?? "";
    if (parseHex(color)) label.setAttribute("style", `${label.getAttribute("style") ?? ""};fill:${seriesLabel(p, color)}`);
  });
}

// ---------------------------------------------------------------------------
// Le punte.
// ---------------------------------------------------------------------------

/// La punta del prototipo (`#dg-arr`): sottile, con l'incavo, nella scatola
/// 10 × 10, la cima a 9.6 sull'asse. Quella d'inizio è la stessa, girata.
const ARROW_END = "M0.6 1.4L9.6 5 0.6 8.6 2.6 5z";
const ARROW_START = "M9.4 1.4L0.4 5 9.4 8.6 7.4 5z";
/// La grandezza della punta in unità del disegno (`markerWidth` del prototipo).
const ARROW_SIZE = 9;
/// Mermaid accorcia di 4 un collegamento con la punta (`arrow_point`): la
/// cima, che prima toccava il nodo, si ferma a 1.8 dal bordo, dove il
/// prototipo la ferma (`GAP` 2, meno lo sbalzo della sua cima).
const POINT_OFFSET = 4;
const ARROW_GAP = 1.8;
/// Dove cade la fine del tratto nella scatola della punta: dentro il pieno,
/// fra l'incavo e la cima, così il capo tondo non si vede.
const ARROW_REF_END = 9.6 - ((POINT_OFFSET - ARROW_GAP) * 10) / ARROW_SIZE;
const ARROW_REF_START = 0.4 + ((POINT_OFFSET - ARROW_GAP) * 10) / ARROW_SIZE;
/// La punta delle sequenze, in unità del disegno: la stessa forma, con la
/// cima dove Mermaid la mette (10, sulla linea della vita).
const SEQUENCE_ARROW = "M1.9 1.76L10 5 1.9 8.24 3.7 5z";
/// La classe delle punte rifatte, che il CSS del disegno lascia senza bordo.
export const ARROW_CLASS = "fub-arrow";

/// Le punte piene e larghe di Mermaid diventano quelle sottili del prototipo:
/// i marcatori `point` dei flussi (fine e inizio) e la freccia delle
/// sequenze. Solo i marcatori nelle `defs`, che tutti i collegamenti
/// condividono: il costo non cresce con gli archi. Le altre punte (classi,
/// entità, stati, croci, cerchi) dicono qualcosa con la forma, e restano.
function thinArrows(root: Element): void {
  const shape = (marker: Element, d: string, refX: number | null, size: number | null) => {
    const path = marker.querySelector(":scope > path");
    if (!path) return;
    path.setAttribute("d", d);
    // Solo il pieno, nel colore del tratto: il bordo la ingrosserebbe. Via
    // lo spessore in linea di Mermaid; la classe la toglie al bordo
    // (`.fub-arrow` in `themeCssFor`).
    path.removeAttribute("style");
    path.classList.add(ARROW_CLASS);
    if (refX !== null) marker.setAttribute("refX", refX.toFixed(3));
    if (size !== null) {
      marker.setAttribute("markerWidth", String(size));
      marker.setAttribute("markerHeight", String(size));
    }
  };
  for (const marker of root.querySelectorAll("marker")) {
    const id = marker.getAttribute("id") ?? "";
    const box = marker.getAttribute("viewBox")?.trim();
    if (id.endsWith("-pointEnd") && box === "0 0 10 10") shape(marker, ARROW_END, ARROW_REF_END, ARROW_SIZE);
    else if (id.endsWith("-pointStart") && box === "0 0 10 10") shape(marker, ARROW_START, ARROW_REF_START, ARROW_SIZE);
    else if (id.endsWith("-arrowhead") && box === undefined) shape(marker, SEQUENCE_ARROW, null, null);
  }
}

/// Mette carta e carattere dentro l'SVG di Mermaid: il margine, la trama sotto
/// il disegno, la regola `@font-face` in testa; dà alle etichette delle fette
/// un colore leggibile, e ai collegamenti le punte sottili. Restituisce la
/// larghezza naturale nuova, o `null` se non cambia (niente carta, o un
/// viewBox illeggibile).
export function decorateSvg(doc: Document, p: DiagramPalette, fontCss: string | null): number | null {
  const root = doc.documentElement;
  if (root.localName !== "svg" || root.namespaceURI !== SVG_NS) return null;
  sliceLabels(root, p);
  thinArrows(root);
  if (fontCss) {
    const style = svgElement(doc, "style", {});
    style.textContent = fontCss;
    root.insertBefore(style, root.firstChild);
  }
  const box = (root.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  if (box.length !== 4 || box.some((n) => !Number.isFinite(n)) || box[2]! <= 0 || box[3]! <= 0) return null;
  if (p.paper === null) return null;
  const m = PAPER_MARGIN;
  const [x, y, w, h] = [box[0]! - m, box[1]! - m, box[2]! + 2 * m, box[3]! + 2 * m];
  root.setAttribute("viewBox", `${x} ${y} ${w} ${h}`);
  const declared = /max-width:\s*([\d.]+)px/.exec(root.getAttribute("style") ?? "");
  if (declared) root.setAttribute("style", (root.getAttribute("style") ?? "").replace(declared[0], `max-width: ${w}px`));
  for (const [name, grow] of [["width", w], ["height", h]] as const) {
    const value = root.getAttribute(name);
    if (value !== null && /^[\d.]+(px)?$/.test(value)) root.setAttribute(name, String(grow));
  }

  const defs = svgElement(doc, "defs", {});
  const id = `${root.getAttribute("id") ?? "fub"}-paper`;
  let paint = p.paper;
  if (p.texture === "grid" && p.texture2) {
    const minor = svgElement(doc, "pattern", { id: `${id}-minor`, width: 12, height: 12, patternUnits: "userSpaceOnUse" });
    minor.append(svgElement(doc, "path", { d: "M 12 0 L 0 0 0 12", fill: "none", stroke: p.texture2, "stroke-width": 0.5 }));
    const major = svgElement(doc, "pattern", { id, x, y, width: 60, height: 60, patternUnits: "userSpaceOnUse" });
    major.append(
      svgElement(doc, "rect", { width: 60, height: 60, fill: p.paper }),
      svgElement(doc, "rect", { width: 60, height: 60, fill: `url(#${id}-minor)` }),
      svgElement(doc, "path", { d: "M 60 0 L 0 0 0 60", fill: "none", stroke: p.texture2, "stroke-width": 1.1 }),
    );
    defs.append(minor, major);
    paint = `url(#${id})`;
  } else if (p.texture === "glow" || p.texture === "paper") {
    const gradient = svgElement(doc, "radialGradient", {
      id, cx: "50%", cy: p.texture === "glow" ? "35%" : "45%", r: p.texture === "glow" ? "75%" : "85%",
    });
    const inner = p.texture === "glow" ? (p.texture2 ?? p.paper) : p.paper;
    const outer = p.texture === "glow" ? p.paper : (p.texture2 ?? p.paper);
    gradient.append(
      svgElement(doc, "stop", { offset: "0%", "stop-color": inner }),
      svgElement(doc, "stop", { offset: "100%", "stop-color": outer }),
    );
    defs.append(gradient);
    paint = `url(#${id})`;
  }
  // Lo stile in linea vince sulle regole di Mermaid che dipingono i `rect`.
  const sheet = svgElement(doc, "rect", { x, y, width: w, height: h, style: `fill:${paint}`, class: "fub-paper" });
  const after = fontCss ? root.firstChild?.nextSibling ?? null : root.firstChild;
  root.insertBefore(defs, after);
  root.insertBefore(sheet, defs.nextSibling);
  return Math.ceil(w);
}
