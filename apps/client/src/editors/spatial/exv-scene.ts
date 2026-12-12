// Leggere e riscrivere un file `.excalidraw.md` senza perdere niente.
//
// Porta `exParse`/`exToMd`/`exMdWins` del simulatore (`obs-excalidraw.js:60-96`,
// `obs-exv-motore.js:198-211`), con tre protezioni che il simulatore non ha:
//
// - non si rigenera il file: si sostituiscono solo i pezzi cambiati (le sezioni
//   «Text Elements» ed «Element Links» e il contenuto del blocco «Drawing»);
//   intestazione, sezioni sconosciute, `%%` e la coda restano al byte;
// - le chiavi sconosciute della scena (in cima e dentro gli elementi) restano,
//   perché si riscrive l'oggetto letto, non una sua scelta di campi;
// - una scena che non si legge non si riscrive mai (`exvWrite` lancia).
//
// La compressione (`compressed-json`, LZ-String in base64) passa da un
// `ExvCodec` (quello vero è `lz-string.ts`): senza, un file compresso non si
// apre come disegno e resta una nota.
import { EXV_SUFFIX, excalidrawByHeader } from "../core/component-surfaces";

/** Un elemento della scena: i campi che Fub usa; gli altri passano intatti. */
export interface ExvElement {
  id: string;
  type: string;
  isDeleted?: boolean;
  text?: string;
  rawText?: string;
  originalText?: string;
  link?: string | null;
  [key: string]: unknown;
}

export interface ExvScene {
  elements: ExvElement[];
  [key: string]: unknown;
}

/** Comprime e decomprime il blocco `compressed-json` (LZ-String in base64). */
export interface ExvCodec {
  decompress(data: string): string | null;
  compress(json: string): string;
}

export type ExvFault = "no-data" | "no-drawing" | "compressed" | "unreadable";

export type ExvFile =
  | { readonly ok: false; readonly why: ExvFault }
  | {
      readonly ok: true;
      readonly md: string;
      readonly scene: ExvScene;
      readonly compressed: boolean;
      /** Il JSON com'era: se la scena resta questa, il blocco si riscrive identico. */
      readonly json: string;
      /**
       * Il formato dei plugin più vecchi (`# Text Elements` e `# Drawing` senza
       * «Excalidraw Data»): si guarda ma non si riscrive, perché le sue sezioni non
       * sono quelle che `exvWrite` sa aggiornare.
       */
      readonly legacy?: boolean;
    };

const DATA = /(^|\n)(%%\n)?# Excalidraw Data\n/;
const LEGACY = /(^|\n)# Drawing\n/;
const DRAW = /\n##? Drawing\n[^`]*```(compressed-json|json)\n([\s\S]*?)```\n?/;
const TEXTS = /\n## Text Elements\n([\s\S]*?)(?=\n##? |\n%%|$)/;
const LINKS = /\n## Element Links\n([\s\S]*?)(?=\n##? |\n%%|$)/;

/** Fub riconosce un disegno di Excalidraw dal nome o dall'intestazione, come il plugin. */
export function looksLikeExcalidraw(name: string, text?: string): boolean {
  if (name.toLowerCase().endsWith(EXV_SUFFIX)) return true;
  return text !== undefined && excalidrawByHeader(text);
}

/** Legge il file; con `ok:false` non c'è scena e il file non si riscrive. */
export function exvParse(md: string, codec?: ExvCodec): ExvFile {
  const data = DATA.exec(md);
  const legacy = !data && LEGACY.test(md);
  if (!data && !legacy) return { ok: false, why: "no-data" };
  const start = data ? data.index + data[1].length : 0;
  const draw = DRAW.exec(md.slice(start));
  if (!draw) return { ok: false, why: "no-drawing" };
  const compressed = draw[1] === "compressed-json";
  let json: string | null;
  if (compressed) {
    if (!codec) return { ok: false, why: "compressed" };
    try {
      json = codec.decompress(draw[2].replace(/[\r\n]/g, ""));
    } catch {
      json = null;
    }
  } else json = draw[2];
  if (json === null) return { ok: false, why: "unreadable" };
  let scene: unknown;
  try {
    scene = JSON.parse(json);
  } catch {
    return { ok: false, why: "unreadable" };
  }
  if (!isScene(scene)) return { ok: false, why: "unreadable" };
  if (legacy) return { ok: true, md, scene, compressed, json, legacy };
  textWins(scene, md);
  return { ok: true, md, scene, compressed, json };
}

function isScene(value: unknown): value is ExvScene {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const els = (value as { elements?: unknown }).elements;
  return Array.isArray(els) && els.every((e) => typeof e === "object" && e !== null && typeof (e as ExvElement).id === "string");
}

const textOf = (e: ExvElement): string => e.rawText ?? e.originalText ?? e.text ?? "";

/** Le righe `testo ^id` della sezione «Text Elements». */
function textEntries(body: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const re = /([\s\S]*?) \^([\w-]+)\n(?:\n|$)/g;
  const sec = `${body}\n`;
  let r: RegExpExecArray | null;
  while ((r = re.exec(sec))) out.push([r[2], r[1].replace(/^\n+/, "")]);
  return out;
}

/**
 * Il Markdown vince (`exMdWins`): un testo cambiato nella sezione «Text
 * Elements» passa nella scena. Le misure del riquadro le ricalcola chi disegna.
 */
function textWins(scene: ExvScene, md: string): void {
  const m = TEXTS.exec(md);
  if (!m) return;
  const by = new Map(scene.elements.map((e) => [e.id, e]));
  for (const [id, text] of textEntries(m[1])) {
    const el = by.get(id);
    if (!el || el.type !== "text" || el.isDeleted) continue;
    if (textOf(el) === text) continue;
    el.rawText = text;
    el.originalText = text;
    el.text = text;
  }
}

function textsBody(scene: ExvScene): string {
  let s = "";
  for (const e of scene.elements) if (!e.isDeleted && e.type === "text") s += `${textOf(e)} ^${e.id}\n\n`;
  return s;
}

function linksBody(scene: ExvScene): string {
  const live = scene.elements.filter((e) => !e.isDeleted && e.link);
  const ordered = [...live.filter((e) => e.type !== "text"), ...live.filter((e) => e.type === "text")];
  return ordered.map((e) => `${e.id}: ${e.link}\n\n`).join("");
}

/** Sostituisce il corpo di una sezione, o la aggiunge prima di `before` se manca. */
function withSection(md: string, re: RegExp, title: string, body: string, before: number): string {
  const m = re.exec(md);
  if (m) {
    const at = m.index + `\n## ${title}\n`.length;
    const old = m[1];
    if (old === body || old === body.replace(/\n$/, "")) return md;
    return md.slice(0, at) + body.replace(/\n$/, "") + md.slice(at + old.length);
  }
  if (body === "") return md;
  return `${md.slice(0, before)}\n## ${title}\n${body.replace(/\n$/, "")}${md.slice(before)}`;
}

/**
 * Riscrive il file con la scena `scene` (di solito `file.scene`, modificata sul
 * posto). Cambia solo testi, collegamenti e blocco della scena; se la scena è
 * la stessa il blocco resta al byte. Lancia se il file non era leggibile o se
 * serve comprimere senza `codec`.
 */
export function exvWrite(file: ExvFile, scene: ExvScene, codec?: ExvCodec): string {
  if (!file.ok) throw new Error(`exvWrite: il file non si legge (${file.why})`);
  if (file.legacy) throw new Error("exvWrite: il formato vecchio si guarda soltanto");
  let md = file.md;
  const json = JSON.stringify(scene, null, "\t");
  const same = json === JSON.stringify(JSON.parse(file.json), null, "\t");
  if (!same) {
    if (file.compressed && !codec) throw new Error("exvWrite: serve il compressore");
    const start = DATA.exec(md)!;
    const from = start.index + start[1].length;
    const draw = DRAW.exec(md.slice(from))!;
    const bodyAt = from + draw.index + draw[0].indexOf("\n", draw[0].indexOf("```")) + 1;
    const data = file.compressed ? compressLines(codec!.compress(json)) : json;
    md = `${md.slice(0, bodyAt)}${data}\n${md.slice(bodyAt + draw[2].length)}`;
  }
  const drawAt = (): number => {
    const start = DATA.exec(md)!;
    const from = start.index + start[1].length;
    const at = from + DRAW.exec(md.slice(from))!.index;
    // Il blocco della scena è spesso nascosto dietro `%%`: le sezioni nuove vanno prima.
    return md.slice(at - 3, at) === "\n%%" ? at - 3 : at;
  };
  md = withSection(md, TEXTS, "Text Elements", textsBody(scene), drawAt());
  const linksAt = (): number => {
    const t = TEXTS.exec(md);
    return t ? t.index + t[0].length : drawAt();
  };
  md = withSection(md, LINKS, "Element Links", linksBody(scene), linksAt());
  return md;
}

/** Come il plugin: righe di 256 caratteri separate da una riga vuota. */
function compressLines(z: string): string {
  let r = "";
  for (let i = 0; i < z.length; i += 256) r += `${z.slice(i, i + 256)}\n\n`;
  return r.trim();
}
