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
// - una scena che non si legge non si riscrive mai, e nemmeno una che, riletta
//   da ciò che si sta per scrivere, non sarebbe la stessa (`exvWrite` lancia).
//
// Dove finisce una sezione lo dicono le sue righe (`testo ^id`), non il primo
// titolo: un testo può averne uno dentro, o un `%%`, o tre apici inversi. Un
// titolo che nessun elemento ha è invece di un'altra sezione, e resta.
//
// La compressione (`compressed-json`, LZ-String in base64) passa da un
// `ExvCodec` (quello vero è `lz-string.ts`): senza, un file compresso non si
// apre come disegno e resta una nota.
import { jsonEqual } from "../../kit/json-equal";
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

/** Un pezzo del file: da dove a dove. */
interface Span {
  readonly from: number;
  readonly to: number;
}

/** Una sezione, e ciò che dentro è degli elementi: un titolo può starci solo lì. */
interface Section extends Span {
  readonly own: string;
}

/** Dove stanno nel file i pezzi che Fub riscrive; `null` se la sezione manca. */
interface ExvParts {
  readonly texts: Section | null;
  readonly links: Section | null;
  /** Il contenuto del blocco della scena, fino agli apici che lo chiudono. */
  readonly block: Span;
  /** Dove va una sezione che manca: prima del `%%` che nasconde la scena. */
  readonly before: number;
}

export type ExvFile =
  | { readonly ok: false; readonly why: ExvFault }
  | {
      readonly ok: true;
      /** Il testo del file; di uno CRLF, con gli a capo semplici. */
      readonly md: string;
      readonly scene: ExvScene;
      readonly compressed: boolean;
      /** Il JSON com'era: se la scena resta questa, il blocco si riscrive identico. */
      readonly json: string;
      readonly parts: ExvParts;
      /** Il file va a capo CRLF, e ciò che si riscrive anche. */
      readonly crlf: boolean;
      /** Gli a capo semplici sparsi in un file CRLF (posizioni in `md`): restano com'erano. */
      readonly lone: readonly number[];
      /**
       * Il formato dei plugin più vecchi (`# Text Elements` e `# Drawing` senza
       * «Excalidraw Data»): si guarda ma non si riscrive, perché le sue sezioni non
       * sono quelle che `exvWrite` sa aggiornare.
       */
      readonly legacy?: boolean;
    };

const DATA = /(^|\n)(%%\n)?# Excalidraw Data\n/;
const LEGACY = /(^|\n)# Drawing\n/;
const FENCE = /```(compressed-json|json)\n/g;
const TEXTS = "\n## Text Elements\n";
const LINKS = "\n## Element Links\n";
/** Dove una sezione può finire: un titolo, o il `%%` che nasconde il resto. */
const EDGE = /\n(?=##? |%%)/g;
/** Il titolo di un'altra sezione: a capo di tutto o dopo una riga vuota, e non è lui la riga `testo ^id`. */
const NEXT = /(?:^|\n\n)((?:##? |%%)[^\n]*)\n/g;
const TITLE = /^(?:##? |%%)/;
/** Le sezioni del plugin: il loro titolo non è mai di un testo, se il testo non lo aveva. */
const PLUGIN = /^##? (?:Text Elements|Element Links|Embedded Files|Drawing)\s*$/;
/** La riga che il plugin mette nella sezione con `addDummyTextElement`. */
const DUMMY = /\n*\^_dummy!_\n+/y;
/** La fine di una riga `testo ^id`: poi una riga vuota, un'altra sezione o la fine. */
const MARK = / \^([^\s^]+)\n(?=\n|$|##? |%%)/g;

const lf = (text: string): string => text.replaceAll("\r\n", "\n");

/** Fub riconosce un disegno di Excalidraw dal nome o dall'intestazione, come il plugin. */
export function looksLikeExcalidraw(name: string, text?: string): boolean {
  if (name.toLowerCase().endsWith(EXV_SUFFIX)) return true;
  return text !== undefined && excalidrawByHeader(text);
}

/** Legge il file; con `ok:false` non c'è scena e il file non si riscrive. */
export function exvParse(text: string, codec?: ExvCodec): ExvFile {
  if (!text.includes("\r\n")) return parse(text, false, [], codec);
  const lone: number[] = [];
  let cut = 0;
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) {
    if (text[at - 1] === "\r") cut++;
    else lone.push(at - cut);
  }
  // Un file con gli a capo semplici può avere dei CRLF dentro i testi: lì sono testo.
  const plain = lone.length ? parse(text, false, [], codec) : null;
  if (plain?.ok) return plain;
  const read = parse(lf(text), true, lone, codec);
  return plain && !read.ok ? plain : read;
}

function parse(md: string, crlf: boolean, lone: readonly number[], codec?: ExvCodec): ExvFile {
  const data = DATA.exec(md);
  const legacy = !data && LEGACY.test(md);
  if (!data && !legacy) return { ok: false, why: "no-data" };
  const start = data ? data.index + data[1].length : 0;
  const found = sceneBlock(md, start, crlf, codec);
  if (typeof found === "string") return { ok: false, why: found };
  const { scene, json, compressed, heading, block } = found;
  const before = beforeHeading(md, heading);
  if (legacy) return { ok: true, md, scene, compressed, json, crlf, lone, parts: { texts: null, links: null, block, before }, legacy };
  const texts = textSection(md, start, before, scene, crlf);
  const links = linkSection(md, start, before, texts, scene, crlf);
  return { ok: true, md, scene, compressed, json, crlf, lone, parts: { texts, links, block, before } };
}

/** Il blocco della scena è spesso nascosto dietro `%%`: le sezioni stanno prima. */
const beforeHeading = (md: string, heading: number): number => (md.slice(Math.max(0, heading - 3), heading) === "\n%%" ? heading - 3 : heading);

interface SceneBlock {
  readonly scene: ExvScene;
  readonly json: string;
  readonly compressed: boolean;
  /** L'a capo prima di `## Drawing`. */
  readonly heading: number;
  readonly block: Span;
}

/**
 * Il blocco della scena: il primo, sotto un titolo «Drawing», che si legge. Un
 * testo del disegno può portare lo stesso titolo o gli stessi apici. Gli apici
 * che lo chiudono sono i primi a inizio riga, perché nel JSON un a capo dentro
 * un testo è scritto `\n`; se così non si legge, i primi che si trovano. Un
 * blocco che sta dentro un testo di uno più avanti è quel testo, non la scena.
 */
function sceneBlock(md: string, start: number, crlf: boolean, codec?: ExvCodec): SceneBlock | ExvFault {
  let fault: ExvFault | null = null;
  let best: SceneBlock | null = null;
  FENCE.lastIndex = start;
  for (let m = FENCE.exec(md); m; m = FENCE.exec(md)) {
    const upTo = md.slice(start, m.index);
    const at = Math.max(upTo.lastIndexOf("\n# Drawing\n"), upTo.lastIndexOf("\n## Drawing\n"));
    if (at < 0 && !upTo.startsWith("# Drawing\n")) continue;
    const compressed = m[1] === "compressed-json";
    const from = m.index + m[0].length;
    const line = md.indexOf("\n```", from - 1);
    for (const to of new Set([line < 0 ? -1 : line + 1, md.indexOf("```", from)])) {
      if (to < 0) continue;
      const read = readScene(md.slice(from, to), compressed, codec);
      if (typeof read === "string") {
        fault ??= read;
        continue;
      }
      const heading = start + Math.max(at, 0);
      if (best) {
        const texts = textSection(md, start, beforeHeading(md, heading), structuredClone(read.scene), crlf);
        if (!texts || best.heading < texts.from || best.heading >= texts.to) break;
      }
      best = { ...read, compressed, heading, block: { from, to } };
      FENCE.lastIndex = to;
      break;
    }
  }
  return best ?? fault ?? "no-drawing";
}

function readScene(body: string, compressed: boolean, codec?: ExvCodec): { scene: ExvScene; json: string } | ExvFault {
  if (compressed && !codec) return "compressed";
  try {
    const json = compressed ? codec!.decompress(body.replace(/[\r\n]/g, "")) : body;
    if (json === null) return "unreadable";
    const scene: unknown = JSON.parse(json);
    return isScene(scene) ? { scene, json } : "unreadable";
  } catch {
    return "unreadable";
  }
}

function isScene(value: unknown): value is ExvScene {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const els = (value as { elements?: unknown }).elements;
  return Array.isArray(els) && els.every((e) => typeof e === "object" && e !== null && typeof (e as ExvElement).id === "string");
}

const textOf = (e: ExvElement): string => String(e.rawText ?? e.originalText ?? e.text ?? "");

/** Gli elementi per id, nell'ordine della scena: un id può tornare più volte. */
function grouped(els: readonly ExvElement[]): Map<string, ExvElement[]> {
  const out = new Map<string, ExvElement[]>();
  for (const e of els) {
    const same = out.get(e.id);
    if (same) same.push(e);
    else out.set(e.id, [e]);
  }
  return out;
}
const liveTexts = (scene: ExvScene): ExvElement[] => scene.elements.filter((e) => !e.isDeleted && e.type === "text");
const liveLinks = (scene: ExvScene): ExvElement[] => scene.elements.filter((e) => !e.isDeleted && Boolean(e.link));

const skipLines = (md: string, at: number): number => {
  while (md[at] === "\n") at++;
  return at;
};
/** Il primo confine di sezione da `at`, o `limit`; mai prima di `at`. Dopo un titolo senza niente sotto è `at`. */
function edgeFrom(md: string, at: number, limit: number): number {
  EDGE.lastIndex = at - 1;
  const m = EDGE.exec(md);
  return Math.max(at, m && m.index < limit ? m.index : limit);
}

/**
 * La sezione «Text Elements»: torna dove sta. Il Markdown vince (`exMdWins`):
 * un testo cambiato lì passa nella scena, e le misure del riquadro le ricalcola
 * chi disegna. Un id vale tante righe quanti sono i testi vivi che lo hanno: ciò
 * che segue (la coda che un salvataggio vecchio ha lasciato) non è della
 * sezione, e resta dov'è, come un paragrafo segnato di un'altra sezione.
 */
function textSection(md: string, start: number, limit: number, scene: ExvScene, crlf: boolean): Section | null {
  const title = md.indexOf(TEXTS, start);
  if (title < 0 || title >= limit + 1) return null;
  const live = liveTexts(scene);
  const said = (e: ExvElement): string => (crlf ? lf(textOf(e)) : textOf(e));
  let from = title + TEXTS.length;
  DUMMY.lastIndex = from;
  if (DUMMY.test(md) && !live.some((e) => /^\n*\^_dummy!_\n/.test(said(e)))) from = Math.min(DUMMY.lastIndex, Math.max(from, limit + 1));
  const body = `${md.slice(from, limit)}\n`;
  const marks = [...body.matchAll(MARK)].map((m) => ({ at: m.index, id: m[1] }));
  /** I testi di ogni id che una riga non ha ancora nominato. */
  const left = grouped(live);
  const known = new Set(left.keys());
  const all = grouped(scene.elements);
  // Il testo com'è nella scena, anche se dentro ha qualcosa che pare un `^id`.
  const whole = (m: { at: number; id: string }, p: number): number =>
    (left.get(m.id) ?? []).findIndex((e) => {
      const text = said(e);
      return [p, skipLines(body, p)].some((q) => m.at - q === text.length && body.startsWith(text, q));
    });
  /**
   * Il pezzo fino alla riga segnata è di un testo cambiato a mano: è il primo
   * della sezione, comincia come lui, o gli si è messo o cambiato il titolo.
   */
  const edited = (p: number, id: string, piece: string): boolean =>
    p === 0 ||
    (left.get(id) ?? []).some((e) => {
      const text = said(e).replace(/^\n+/, "");
      const [first, now] = [text, piece].map((part) => part.split("\n", 1)[0]);
      return first === now || (TITLE.test(now) && (TITLE.test(first) || piece.slice(now.length).replace(/^\n+/, "") === text));
    });
  /** Fra `p` e la riga segnata comincia un'altra sezione: un titolo che l'elemento non ha. */
  const leaves = (p: number, m: { at: number; id: string }): boolean => {
    const its = (all.get(m.id) ?? []).map((e) => `\n${said(e)}\n`);
    const piece = body.slice(skipLines(body, p), m.at);
    const own = known.has(m.id) && edited(p, m.id, piece);
    return [...`${piece}${known.has(m.id) ? "" : "\n"}`.matchAll(NEXT)].some(([, head]) => (!own || PLUGIN.test(head)) && !its.some((text) => text.includes(`\n${head}\n`)));
  };
  const own: string[] = [];
  let p = 0;
  let done = 0;
  for (let i = 0; i < marks.length; ) {
    let at = i;
    let n = -1;
    while (at < marks.length && (n = whole(marks[at], p)) < 0) at++;
    if (at === marks.length) {
      at = i;
      const { id } = marks[at];
      if ((known.has(id) && !left.get(id)!.length) || leaves(p, marks[at])) break;
      n = 0;
      const e = left.get(id)?.[0];
      if (e) {
        const value = body.slice(p, marks[at].at).replace(/^\n+/, "");
        e.rawText = value;
        e.originalText = value;
        e.text = value;
      }
    }
    const { id } = marks[at];
    const end = marks[at].at + ` ^${id}\n`.length;
    own.push(body.slice(p, end));
    if (known.has(id)) {
      left.get(id)!.splice(n, 1);
      done = end - 1;
    }
    p = body[end] === "\n" ? end + 1 : end;
    i = at + 1;
  }
  return { from, to: edgeFrom(md, from + done, limit), own: own.join("\n") };
}

/** La sezione «Element Links»: le righe `id: collegamento` che la scena conosce, poi fino al confine. */
function linkSection(md: string, start: number, limit: number, texts: Span | null, scene: ExvScene, crlf: boolean): Section | null {
  const within = (at: number, end: number): boolean => at >= 0 && at < end;
  // L'a capo prima del titolo può essere quello di «Text Elements», se è vuota.
  let title = md.indexOf(LINKS, texts ? texts.to - 1 : start);
  if (!within(title, limit)) {
    title = md.indexOf(LINKS, start);
    if (!within(title, texts ? texts.from - 1 : limit)) return null;
  }
  const from = title + LINKS.length;
  const left = grouped(liveLinks(scene));
  let p = from;
  for (;;) {
    const q = skipLines(md, p);
    const colon = md.indexOf(": ", q);
    const same = colon < 0 ? undefined : left.get(md.slice(q, colon));
    const links = same?.map((e) => (crlf ? lf(String(e.link)) : String(e.link))) ?? [];
    const n = links.findIndex((link) => md.startsWith(`${link}\n`, colon + 2));
    if (n < 0) break;
    same!.splice(n, 1);
    p = colon + 2 + links[n].length;
  }
  return { from, to: edgeFrom(md, p, limit), own: md.slice(from, p) };
}

const textsBody = (scene: ExvScene): string => liveTexts(scene).map((e) => `${textOf(e)} ^${e.id}\n\n`).join("");

function linksBody(scene: ExvScene): string {
  const live = liveLinks(scene);
  const ordered = [...live.filter((e) => e.type !== "text"), ...live.filter((e) => e.type === "text")];
  return ordered.map((e) => `${e.id}: ${e.link}\n\n`).join("");
}

/**
 * Riscrive il file con la scena `scene` (di solito `file.scene`, modificata sul
 * posto). Cambia solo testi, collegamenti e blocco della scena; se la scena è
 * la stessa il blocco resta al byte. Lancia se il file non era leggibile, se
 * serve comprimere senza `codec`, o se ciò che scriverebbe, riletto, non
 * darebbe la stessa scena: chi salva tiene il file com'era.
 */
export function exvWrite(file: ExvFile, scene: ExvScene, codec?: ExvCodec): string {
  if (!file.ok) throw new Error(`exvWrite: il file non si legge (${file.why})`);
  if (file.legacy) throw new Error("exvWrite: il formato vecchio si guarda soltanto");
  const { md, parts } = file;
  const edits: Array<Span & { text: string }> = [];
  const section = (span: Section | null, title: string, full: string, before: number): void => {
    // La riga vuota prima di ciò che segue c'è già, tranne sotto un titolo vuoto.
    const body = md[span?.to ?? before] === "#" ? full : full.replace(/\n$/, "");
    if (span) {
      const old = md.slice(span.from, span.to);
      if (old === full || old === full.replace(/\n$/, "")) return;
      const own = new Set(span.own.split("\n"));
      if (old.split("\n").some((line) => /^##? /.test(line) && !own.has(line))) throw new Error("exvWrite: una sezione del file sparirebbe");
      edits.push({ from: span.from, to: span.to, text: body });
    } else if (full !== "") edits.push({ from: before, to: before, text: title + body });
  };
  section(parts.texts, TEXTS, textsBody(scene), parts.before);
  section(parts.links, LINKS, linksBody(scene), parts.texts?.to ?? parts.before);
  if (!jsonEqual(scene, JSON.parse(file.json))) {
    if (file.compressed && !codec) throw new Error("exvWrite: serve il compressore");
    const json = JSON.stringify(scene, null, "\t");
    // Tre apici inversi in un testo chiuderebbero il blocco, per Fub e per il plugin.
    const data = file.compressed ? compressLines(codec!.compress(json)) : json.replaceAll("```", "\\u0060\\u0060\\u0060");
    edits.push({ ...parts.block, text: `${data}\n` });
  }
  let out = "";
  let at = 0;
  const crlf = (text: string): string => (file.crlf ? text.replaceAll("\n", "\r\n") : text);
  let lone = 0;
  const keep = (to: number): void => {
    for (; lone < file.lone.length && file.lone[lone] < to; lone++) {
      const line = file.lone[lone];
      if (line < at) continue;
      out += `${crlf(md.slice(at, line))}\n`;
      at = line + 1;
    }
    out += crlf(md.slice(at, to));
  };
  // `sort` è stabile: due sezioni che mancano entrano nell'ordine del plugin.
  for (const edit of edits.sort((a, b) => a.from - b.from)) {
    keep(edit.from);
    out += file.crlf ? crlf(lf(edit.text)) : edit.text;
    at = edit.to;
  }
  keep(md.length);
  if (edits.length) {
    const back = exvParse(out, codec);
    if (!back.ok || !finite(scene) || !jsonEqual(back.scene, scene)) throw new Error("exvWrite: riletto, il disegno non sarebbe lo stesso");
  }
  return out;
}

/** Nessun numero che il JSON scriverebbe `null`. */
function finite(value: unknown): boolean {
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || value === null) return true;
  return Object.values(value).every(finite);
}

/** Come il plugin: righe di 256 caratteri separate da una riga vuota. */
function compressLines(z: string): string {
  let r = "";
  for (let i = 0; i < z.length; i += 256) r += `${z.slice(i, i + 256)}\n\n`;
  return r.trim();
}
