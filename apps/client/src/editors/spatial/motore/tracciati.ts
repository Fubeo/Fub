// Gli strumenti dei tracciati visti dall'editor (piano K6, T12; `docs/product/
// drawing-pen.md`). Qui stanno le regole che l'editor ne ricava, senza DOM e
// senza motore:
//
// - **Quali sono.** I ventuno strumenti di «disegnare» della famiglia
//   `tracciati` (`STRUMENTI_DEI_TRACCIATI`): la colonna li sblocca, e con uno
//   di loro un Esc senza niente da chiudere torna alla Selezione.
// - **A più clic.** La penna, la penna intelligente e la curvatura fanno un
//   tracciato clic dopo clic (`A_PIU_CLIC`): al rilascio il gesto manda
//   un'anteprima, e finché il motore dice `busy` il tracciato resta aperto per
//   il clic dopo. Lo chiudono Invio, Esc, o lo strumento cambiato: un passo
//   solo nella cronologia.
// - **I segni.** Fra un clic e l'altro il motore manda i segni del tracciato
//   aperto (`DrawingPreview.overlays`); `segniComeForma` li fa diventare una
//   forma dello strato dell'anteprima, colorata coi token del tema.

import type { DrawingOverlay, DrawingPoint } from "../../../host/contract";
import { resolvedLanguage } from "../../../i18n/strings";
import type { LengthUnit } from "../scene/rulers";
import type { Elem } from "../scene/serialize";
import { t, type DrawKey } from "../strings";
import { toUnit } from "../tools/rulers";

/// I ventuno strumenti di «disegnare» della famiglia `tracciati`, con l'id
/// del motore.
export const STRUMENTI_DEI_TRACCIATI: ReadonlySet<string> = new Set([
  "pen",
  "smartPen",
  "curvature",
  "addAnchor",
  "deleteAnchor",
  "anchorPoint",
  "cornerTool",
  "slideAnchor",
  "extendPath",
  "pencil",
  "smooth",
  "join",
  "sharedEdge",
  "eraser",
  "pathEraser",
  "blobBrush",
  "anchorEraserBrush",
  "scissors",
  "knife",
  "mirrorCut",
  "lineCut",
  "rectCut",
]);

/// Gli strumenti che fanno un tracciato clic dopo clic: il tracciato resta
/// aperto fra un gesto e l'altro finché il motore dice `busy`.
export const A_PIU_CLIC: ReadonlySet<string> = new Set(["pen", "smartPen", "curvature"]);

/// Gli strumenti la cui ultima misura resta sul foglio fino alla misura dopo (la tiene il client):
/// la Misura e Misura e ispeziona, come in VectorCraft.
const TENGONO_LA_MISURA: ReadonlySet<string> = new Set(["measure", "measureInspect"]);

export function tieneLaMisura(id: string | null): boolean {
  return id !== null && TENGONO_LA_MISURA.has(id);
}

// Il colore dei segni sta nella pelle (`skin/draw.css`), non sull'elemento:
// ogni ruolo (selezione, anteprima, guida, misura, prospettiva) ha l'accento,
// come le maniglie di Fub. Qui solo le classi.

const punto = (p: DrawingPoint): string => `${p[0]} ${p[1]}`;

/// I segni geometrici del motore (contorni, linee, punti, maniglie) come un
/// gruppo dello strato dell'anteprima, in coordinate di scena: gli spessori
/// e le misure sono pixel dello schermo, quindi si dividono per lo zoom
/// `scala`. Anche le scritte del motore: le etichette delle guide, le misure
/// accanto al puntatore, le distanze fra due punti (con la loro linea), le
/// righe evidenziate del testo e i campioni di colore. Il riquadro no: lo
/// disegna il gesto (`gesti.ts`). `null` se non c'è niente da disegnare.
/// Le parole delle guide intelligenti del motore (`guides.rs`), e la frase del
/// Pupazzo fuori dal disegno, nella lingua dell'interfaccia.
const PAROLE: Readonly<Record<string, DrawKey>> = {
  anchor: "draw.engine.label.anchor",
  center: "draw.engine.label.center",
  path: "draw.engine.label.path",
  artboard: "draw.engine.label.artboard",
  bleed: "draw.engine.label.bleed",
  guide: "draw.engine.label.guide",
  glyph: "draw.engine.label.glyph",
  intersect: "draw.engine.label.intersect",
  align: "draw.engine.label.align",
  perpendicular: "draw.engine.label.perpendicular",
  tangent: "draw.engine.label.tangent",
  "Pins go on the artwork": "draw.engine.label.offMesh",
};

/// I nomi delle misure del motore (`context.rs`: «W: …», «Angle: …»), prima dei due punti.
const MISURE: Readonly<Record<string, DrawKey>> = {
  W: "draw.engine.measure.W",
  H: "draw.engine.measure.H",
  L: "draw.engine.measure.L",
  D: "draw.engine.measure.D",
  Angle: "draw.engine.measure.Angle",
  Radius: "draw.engine.measure.Radius",
  R1: "draw.engine.measure.R1",
  R2: "draw.engine.measure.R2",
  dX: "draw.engine.measure.dX",
  dY: "draw.engine.measure.dY",
  dZ: "draw.engine.measure.dZ",
  Length: "draw.engine.measure.Length",
  Segment: "draw.engine.measure.Segment",
  Path: "draw.engine.measure.Path",
  Area: "draw.engine.measure.Area",
  Tangent: "draw.engine.measure.Tangent",
  In: "draw.engine.measure.In",
  Out: "draw.engine.measure.Out",
};

/// Le righe di «Misura e ispeziona» (`measure_inspect.rs`) che non sono un nome e un numero.
const RIGHE: readonly (readonly [RegExp, (parti: RegExpExecArray) => string])[] = [
  [/^(Closed|Open) path · (\d+) anchors$/, (p) => t(p[1] === "Closed" ? "draw.engine.inspect.closed" : "draw.engine.inspect.open", { n: p[2]! })],
  [/^Radius: straight$/, () => t("draw.engine.inspect.straight")],
  [
    /^Anchor (\d+) \((smooth|corner)\) · (?:Angle: (.+)|open end)$/,
    (p) => {
      const nodo = t(p[2] === "smooth" ? "draw.engine.inspect.smooth" : "draw.engine.inspect.corner", { n: p[1]! });
      return `${nodo} · ${p[3] === undefined ? t("draw.engine.inspect.end") : `${t("draw.engine.measure.Angle")}: ${p[3]}`}`;
    },
  ],
  [/^(In|Out): (.+) at (.+)$/, (p) => `${t(MISURE[p[1]!]!)}: ${t("draw.engine.inspect.handle", { length: p[2]!, angle: p[3]! })}`],
];

/// I numeri di una misura come si leggono: le lunghezze, che il motore dà in pixel della scena,
/// nell'unità del documento, e la virgola della lingua dell'interfaccia.
function numeriDellaMisura(testo: string, unita: LengthUnit): string {
  const numero = (valore: number, decimali: number): string =>
    new Intl.NumberFormat(resolvedLanguage(), { maximumFractionDigits: decimali }).format(Number(valore.toFixed(decimali)) || 0);
  return testo.replace(/(-?\d+(?:\.\d+)?)( px²| px(?![\p{L}\d])|°|%)/gu, (_tutto, cifre: string, sigla: string) => {
    const valore = Number(cifre);
    if (sigla === " px²") return `${numero(toUnit(toUnit(valore, unita), unita), 2)} ${unita}²`;
    if (sigla === " px") return `${numero(toUnit(valore, unita), 2)} ${unita}`;
    return `${numero(valore, 1)}${sigla}`;
  });
}

/// Lo spessore di un contorno («W: …» da solo, lo strumento Larghezza): resta in pixel, come i campi
/// dello spessore, qualunque sia l'unità del documento.
const SPESSORE = /^W: -?\d+(?:\.\d+)? px$/;

const proprio = (tabella: object, chiave: string): boolean => Object.prototype.hasOwnProperty.call(tabella, chiave);

/// La scritta di una misura, nella lingua dell'interfaccia e nell'unità del documento. Un numero di
/// quota accanto al puntatore, senza un nome, è già nell'unità del suo stile.
export function misuraDelMotore(testo: string, unita: LengthUnit, conNome: boolean): string {
  if (conNome && /^-?\d/.test(testo) && !/[°%]$/.test(testo)) return testo;
  return scrittaDelMotore(numeriDellaMisura(testo, SPESSORE.test(testo) ? "px" : unita));
}

/// Una scritta del motore tradotta riga per riga: una parola conosciuta diventa la
/// sua, il nome di una misura prima dei due punti il suo; il resto (numeri, nomi
/// delle tavole) resta com'è.
export function scrittaDelMotore(testo: string): string {
  return testo
    .split("\n")
    .map((riga) => {
      if (proprio(PAROLE, riga)) return t(PAROLE[riga]!);
      for (const [forma, scrivi] of RIGHE) {
        const parti = forma.exec(riga);
        if (parti !== null) return scrivi(parti);
      }
      const due = riga.indexOf(": ");
      const nome = due > 0 ? riga.slice(0, due) : "";
      return nome !== "" && proprio(MISURE, nome) ? `${t(MISURE[nome]!)}${riga.slice(due)}` : riga;
    })
    .join("\n");
}

export function segniComeForma(segni: readonly DrawingOverlay[], scala: number, unita: LengthUnit): Elem | null {
  const k = scala > 0 && Number.isFinite(scala) ? 1 / scala : 1;
  const tratto = (width: number, dashed: boolean): Record<string, string> => ({
    class: "draw-engine-line",
    "stroke-width": String(width),
    "vector-effect": "non-scaling-stroke",
    ...(dashed ? { "stroke-dasharray": `${4 * k} ${3 * k}` } : {}),
  });
  const punti: Elem[] = [];
  const linee: Elem[] = [];
  const fondi: Elem[] = [];
  const scritte: Elem[] = [];
  // Una scritta in pixel dello schermo, col primo carattere su `at`. Il motore
  // va a capo con `\n` («W: …» sopra «H: …»): ogni riga è un `tspan` sotto
  // l'altra, perché un `text` SVG non va a capo da solo.
  const scritta = (at: DrawingPoint, testo: string, classe: string): Elem => ({
    tag: "text",
    attrs: { x: String(at[0]), y: String(at[1]), "font-size": String(11 * k), class: classe },
    children: testo.split("\n").map((riga, i) => ({
      tag: "tspan",
      attrs: { x: String(at[0]), dy: i === 0 ? "0" : String(13 * k) },
      text: riga,
    })),
  });
  // Una guida sensibile del motore come nel prototipo (`svxOverlay`): la riga
  // del colore delle guide, 8 px più lunga ai due capi, con una crocetta di
  // 6 px su ogni capo. In pixel dello schermo, quindi per `k`.
  const guida = (a: DrawingPoint, b: DrawingPoint): void => {
    const lungo = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = lungo > 0 ? (b[0] - a[0]) / lungo : 0;
    const uy = lungo > 0 ? (b[1] - a[1]) / lungo : 0;
    const oltre = 8 * k;
    const da: DrawingPoint = [a[0] - ux * oltre, a[1] - uy * oltre];
    const fino: DrawingPoint = [b[0] + ux * oltre, b[1] + uy * oltre];
    linee.push({ tag: "path", attrs: { d: `M${punto(da)} L${punto(fino)}`, class: "draw-engine-guide", "shape-rendering": "crispEdges", "stroke-width": "1", "vector-effect": "non-scaling-stroke" } });
    const c = 3 * k;
    for (const q of [a, b]) {
      linee.push({
        tag: "path",
        attrs: {
          d: `M${q[0] - c} ${q[1] - c} L${q[0] + c} ${q[1] + c} M${q[0] + c} ${q[1] - c} L${q[0] - c} ${q[1] + c}`,
          class: "draw-engine-gx",
          "stroke-width": "1.25",
          "vector-effect": "non-scaling-stroke",
        },
      });
    }
  };
  // Il punto a cui il gesto si aggancia: un cerchio vuoto di 4,5 px.
  const puntoDAggancio = (at: DrawingPoint): void => {
    punti.push({
      tag: "circle",
      attrs: { cx: String(at[0]), cy: String(at[1]), r: String(4.5 * k), class: "draw-engine-snapdot", "stroke-width": "1.5", "vector-effect": "non-scaling-stroke" },
    });
  };
  for (const segno of segni) {
    switch (segno.kind) {
      case "path":
        linee.push({ tag: "path", attrs: { d: segno.d, ...tratto(segno.width, segno.dashed) } });
        break;
      case "line":
        if (segno.role === "guide" && !segno.dashed) {
          guida(segno.a, segno.b);
          break;
        }
        linee.push({ tag: "path", attrs: { d: `M${punto(segno.a)} L${punto(segno.b)}`, ...tratto(1, segno.dashed) } });
        break;
      case "anchor": {
        if (segno.role === "guide") {
          puntoDAggancio(segno.at);
          break;
        }
        const lato = segno.size * k;
        punti.push({
          tag: "rect",
          attrs: {
            x: String(segno.at[0] - lato / 2),
            y: String(segno.at[1] - lato / 2),
            width: String(lato),
            height: String(lato),
            class: segno.filled ? "draw-engine-point draw-engine-point-pieno" : "draw-engine-point",
            "stroke-width": "1",
            "vector-effect": "non-scaling-stroke",
          },
        });
        break;
      }
      case "curve_point":
        if (segno.role === "guide") {
          puntoDAggancio(segno.at);
          break;
        }
        punti.push({
          tag: "circle",
          attrs: {
            cx: String(segno.at[0]),
            cy: String(segno.at[1]),
            r: String((segno.size * k) / 2),
            class: segno.filled ? "draw-engine-point draw-engine-point-pieno" : "draw-engine-point",
            "stroke-width": "1",
            "vector-effect": "non-scaling-stroke",
          },
        });
        break;
      case "handle":
        punti.push({
          tag: "circle",
          attrs: { cx: String(segno.at[0]), cy: String(segno.at[1]), r: String(3 * k), class: "draw-engine-handle" },
        });
        break;
      case "label":
        scritte.push(scritta(segno.at, scrittaDelMotore(segno.text), "draw-engine-text draw-engine-label"));
        break;
      case "measure":
        scritte.push(scritta(segno.at, misuraDelMotore(segno.text, unita, true), "draw-engine-text"));
        break;
      case "distance":
        linee.push({ tag: "path", attrs: { d: `M${punto(segno.a)} L${punto(segno.b)}`, ...tratto(1, false) } });
        scritte.push(scritta([(segno.a[0] + segno.b[0]) / 2, (segno.a[1] + segno.b[1]) / 2], misuraDelMotore(segno.text, unita, false), "draw-engine-text draw-engine-label"));
        break;
      case "highlight":
        fondi.push({ tag: "path", attrs: { d: `M${segno.quad.map(punto).join(" L")} Z`, class: "draw-engine-highlight" } });
        break;
      case "swatch": {
        const lato = (segno.selected ? 12 : 10) * k;
        punti.push({
          tag: "rect",
          attrs: {
            x: String(segno.at[0] - lato / 2),
            y: String(segno.at[1] - lato / 2),
            width: String(lato),
            height: String(lato),
            // Il colore è il dato del campione, non del tema.
            fill: segno.color,
            class: segno.selected ? "draw-engine-swatch draw-engine-swatch-scelto" : "draw-engine-swatch",
            "stroke-width": segno.selected ? "2" : "1",
            "vector-effect": "non-scaling-stroke",
          },
        });
        break;
      }
      default:
        break;
    }
  }
  if (fondi.length === 0 && linee.length === 0 && punti.length === 0 && scritte.length === 0) return null;
  // Le evidenziazioni sotto, poi le linee, i punti e sopra tutto le scritte.
  return { tag: "g", attrs: { class: "draw-engine-marks" }, children: [...fondi, ...linee, ...punti, ...scritte] };
}
