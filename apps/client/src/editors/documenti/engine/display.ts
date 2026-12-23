// La lista di disegno di una pagina, come la dà il ponte dei documenti
// (`crates/fub-docx-wasm/src/display.rs`, ADR 0255): i tipi e la guardia che
// la finestra usa prima di dipingere a tasselli con Canvas2D.
//
// Il ponte è codice nostro, ma il JSON attraversa il worker e un cambio del
// motore può spostarne la forma: una voce diversa da quella attesa è un
// difetto da vedere subito, non una pagina dipinta a metà. Tutto è in punti,
// coordinate della pagina, y in giù. Quello che il ponte non sa ancora dire
// (forme, tracciati, segni di formattazione, WordArt) è contato in `skip`.

/** `[x, y, w, h]`. */
export type DisplayRect = readonly [number, number, number, number];

/**
 * Lettere di una faccia: `cl` è `[x, y, testo del gruppo]` per lettera, con
 * la `y` sulla linea di base; il testo di un gruppo di più lettere (una
 * lettera col suo accento staccato) sta alla prima, le altre l'hanno vuoto.
 */
export interface DisplayGlyphs {
  readonly k: "g";
  /**
   * Il numero della faccia nel modulo del worker che ha dato la lista: i suoi
   * byte si chiedono con `face` (vedi `fonts/broker.ts`).
   */
  readonly fi: number;
  /** Famiglia, peso, corsivo, misura in punti. */
  readonly f: string;
  readonly w: number;
  readonly i: boolean;
  readonly z: number;
  readonly c: string;
  readonly a: number;
  readonly cl: readonly (readonly [number, number, string])[];
  /** Grassetto e corsivo finti, solo quando la faccia non li ha. */
  readonly sb?: true;
  readonly si?: true;
  /** Scala orizzontale, solo quando non è 1. */
  readonly xs?: number;
}

/**
 * Una lettera di cui il motore dà solo il numero nella faccia, come il segno
 * di sommatoria di una formula: il contorno `p` (SVG) e il rettangolo `r` che lo contiene nelle
 * unità della faccia, e la matrice `m` che li porta sulla pagina.
 */
export interface DisplayOutline {
  readonly k: "o";
  readonly p: string;
  readonly r: DisplayRect;
  readonly m: readonly [number, number, number, number, number, number];
  /** La misura delle lettere, in punti. */
  readonly z: number;
  readonly c: string;
  readonly a: number;
  readonly sb?: true;
}

export interface DisplayFill {
  readonly k: "f";
  readonly r: DisplayRect;
  readonly c: string;
  readonly a: number;
}

export interface DisplayLine {
  readonly k: "l";
  /** `[x0, y0, x1, y1]`. */
  readonly p: readonly [number, number, number, number];
  readonly w: number;
  readonly c: string;
  readonly a: number;
}

/** Un tratto d'inchiostro, già passato per la penna. */
export interface DisplayInk {
  readonly k: "i";
  readonly p: readonly (readonly [number, number])[];
  readonly w: number;
  readonly c: string;
  readonly a: number;
}

/** Un'immagine: `m` è il nome della parte nel pacchetto. */
export interface DisplayImage {
  readonly k: "m";
  readonly r: DisplayRect;
  readonly m: string;
}

/** Un gruppo trasformato: `m` è la matrice di `setTransform`. */
export interface DisplayTransform {
  readonly k: "t";
  readonly m: readonly [number, number, number, number, number, number];
  readonly d: readonly DisplayItem[];
}

/** Un gruppo ritagliato al rettangolo `r`. */
export interface DisplayClip {
  readonly k: "x";
  readonly r: DisplayRect;
  readonly d: readonly DisplayItem[];
}

/**
 * Un pezzo di tracciato: `[0, x, y]` sposta, `[1, x, y]` linea,
 * `[2, x1, y1, x2, y2, x, y]` curva, `[3]` chiude.
 */
export type DisplayPathSeg =
  | readonly [0, number, number]
  | readonly [1, number, number]
  | readonly [2, number, number, number, number, number, number]
  | readonly [3];

/** Una tappa di sfumatura: posizione 0..1, colore, opacità. */
export type DisplayStop = readonly [number, string, number];

/** Il riempimento di un tracciato: un colore o una sfumatura (lineare da `l`, circolare da `r` `[cx, cy, raggio]`). */
export type DisplayPaint =
  | { readonly c: string; readonly a: number }
  | { readonly l: readonly [number, number, number, number]; readonly t: readonly DisplayStop[] }
  | { readonly r: readonly [number, number, number]; readonly t: readonly DisplayStop[] };

/** Un tracciato: una forma, la cornice di una casella di testo, un grafico. */
export interface DisplayPath {
  readonly k: "p";
  readonly s: readonly DisplayPathSeg[];
  readonly fl?: DisplayPaint;
  /** Il bordo, con `w`, i tratti `ds` e la punta `cp`. */
  readonly sc?: string;
  readonly w?: number;
  readonly ds?: readonly number[];
  readonly cp?: CanvasLineCap;
}

export type DisplayItem =
  | DisplayGlyphs
  | DisplayOutline
  | DisplayFill
  | DisplayLine
  | DisplayInk
  | DisplayImage
  | DisplayTransform
  | DisplayClip
  | DisplayPath;

export interface PageDisplay {
  /** Misure della pagina in punti. */
  readonly w: number;
  readonly h: number;
  readonly d: readonly DisplayItem[];
  /** Quante voci di `d`, dalla prima, sono dell'intestazione e del piè di pagina. */
  readonly hf?: number;
  /** Voci che il ponte non sa ancora dire. */
  readonly skip: number;
  /** Di una fascia soltanto (`paint/bands.ts`): da dove a dove vale, in punti. */
  readonly y?: readonly [number, number];
}

/**
 * Gruppi dentro gruppi oltre questa profondità non sono una pagina vera: la
 * guardia li rifiuta invece di scendere senza fine.
 */
export const MAX_DISPLAY_DEPTH = 64;

const COLOR = /^#[0-9a-f]{6}$/;

/** I comandi e i numeri che il ponte scrive in un contorno. */
const OUTLINE = /^M[MLQCZ\d\s.,-]*$/;

type Fields = Readonly<Record<string, unknown>>;

function isObject(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNumbers(value: unknown, length: number): boolean {
  return Array.isArray(value) && value.length === length && value.every(isNumber);
}

/** Colore e opacità, che quasi ogni voce ha. */
function isPaint(item: Fields): boolean {
  return typeof item.c === "string" && COLOR.test(item.c) && isNumber(item.a) && item.a >= 0 && item.a <= 1;
}

function isGlyph(value: unknown): boolean {
  return Array.isArray(value) && value.length === 3 && isNumber(value[0]) && isNumber(value[1]) && typeof value[2] === "string";
}

function isGlyphs(item: Fields): boolean {
  return (
    typeof item.fi === "number" &&
    Number.isSafeInteger(item.fi) &&
    item.fi >= 0 &&
    typeof item.f === "string" &&
    isNumber(item.w) &&
    typeof item.i === "boolean" &&
    isNumber(item.z) &&
    isPaint(item) &&
    Array.isArray(item.cl) &&
    item.cl.every(isGlyph) &&
    (item.sb === undefined || item.sb === true) &&
    (item.si === undefined || item.si === true) &&
    (item.xs === undefined || isNumber(item.xs))
  );
}

/** Quanti numeri segue ogni comando di un tracciato. */
const SEG_NUMBERS = [2, 2, 6, 0] as const;

function isSeg(value: unknown): boolean {
  if (!Array.isArray(value) || value.length === 0) return false;
  const [op, ...rest] = value as unknown[];
  return (op === 0 || op === 1 || op === 2 || op === 3) && rest.length === SEG_NUMBERS[op] && rest.every(isNumber);
}

function isStop(value: unknown): boolean {
  return Array.isArray(value) && value.length === 3 && isNumber(value[0]) && typeof value[1] === "string" && COLOR.test(value[1]) && isNumber(value[2]) && value[2] >= 0 && value[2] <= 1;
}

function isPathFill(value: unknown): boolean {
  if (!isObject(value)) return false;
  if ("c" in value) return isPaint(value);
  const stops = Array.isArray(value.t) && value.t.length > 0 && value.t.every(isStop);
  return stops && ("l" in value ? isNumbers(value.l, 4) : isNumbers(value.r, 3));
}

const CAPS: readonly unknown[] = ["butt", "square", "round"];

function isPath(item: Fields): boolean {
  return (
    Array.isArray(item.s) &&
    item.s.every(isSeg) &&
    (item.fl === undefined || isPathFill(item.fl)) &&
    (item.sc === undefined || (typeof item.sc === "string" && COLOR.test(item.sc) && isNumber(item.w))) &&
    (item.ds === undefined || (Array.isArray(item.ds) && item.ds.every(isNumber))) &&
    (item.cp === undefined || CAPS.includes(item.cp))
  );
}

function isItems(value: unknown, depth: number): boolean {
  return depth <= MAX_DISPLAY_DEPTH && Array.isArray(value) && value.every((item) => isItem(item, depth));
}

function isItem(value: unknown, depth: number): boolean {
  if (!isObject(value)) return false;
  switch (value.k) {
    case "g":
      return isGlyphs(value);
    case "o":
      return (
        typeof value.p === "string" &&
        OUTLINE.test(value.p) &&
        isNumbers(value.r, 4) &&
        isNumbers(value.m, 6) &&
        isNumber(value.z) &&
        isPaint(value) &&
        (value.sb === undefined || value.sb === true)
      );
    case "f":
      return isNumbers(value.r, 4) && isPaint(value);
    case "l":
      return isNumbers(value.p, 4) && isNumber(value.w) && isPaint(value);
    case "i":
      return Array.isArray(value.p) && value.p.every((p) => isNumbers(p, 2)) && isNumber(value.w) && isPaint(value);
    case "m":
      return isNumbers(value.r, 4) && typeof value.m === "string";
    case "t":
      return isNumbers(value.m, 6) && isItems(value.d, depth + 1);
    case "x":
      return isNumbers(value.r, 4) && isItems(value.d, depth + 1);
    case "p":
      return isPath(value);
    default:
      return false;
  }
}

/** Vero se `value` è la lista di una pagina come la scrive il ponte. */
export function isPageDisplay(value: unknown): value is PageDisplay {
  return (
    isObject(value) &&
    isNumber(value.w) &&
    isNumber(value.h) &&
    Number.isInteger(value.skip) &&
    (value.skip as number) >= 0 &&
    isItems(value.d, 0) &&
    (value.y === undefined || (Array.isArray(value.y) && value.y.length === 2 && value.y.every(isNumber))) &&
    (value.hf === undefined || (Number.isInteger(value.hf) && (value.hf as number) >= 0 && (value.hf as number) <= (value.d as readonly unknown[]).length))
  );
}
