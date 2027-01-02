// Ciò che i pannelli laterali del documento leggono dal motore (Piano 7 T29):
// le revisioni (`review.changes`), i commenti (`review.comments`) e le
// informazioni del file (`file.info`), tradotti nelle voci che i pannelli
// disegnano. Le funzioni di qui non toccano il DOM: le prove le leggono coi
// dati del motore scritti a mano.
import { resolvedLanguage } from "../../../i18n/strings";
import type { DocCaret, DocPos, DocSelection } from "../engine/protocol";
import type { DocCommentItem, DocCommentReply } from "./comments";
import type { DocPropertiesData } from "./properties";
import type { DocRevisionItem } from "./revisions";

/** Una revisione come la dà `review.changes`. */
export interface EngineChange {
  readonly kind: string;
  readonly start: DocPos;
  readonly end: DocPos;
  readonly text: string;
  readonly author: string | null;
  readonly date: string | null;
}

/** Un commento o una risposta come li dà `review.comments`. */
export interface EngineComment {
  readonly id: number;
  readonly author: string;
  readonly date: string | null;
  readonly resolved: boolean;
  readonly parent: number | null;
  readonly text: string;
  readonly anchor: DocPos | null;
  /** Dove finisce il testo commentato; `null` se il commento non si chiude. */
  readonly end: DocPos | null;
  /** Il testo commentato, accorciato dal ponte. */
  readonly quote: string;
  /** L'inizio sulla carta, in punti; `null` se non è impaginato. */
  readonly at: CommentPlace | null;
}

/** Dove sta l'inizio di un commento sulla carta, in punti. */
export interface CommentPlace extends Pick<DocCaret, "page" | "x" | "top" | "height"> {
  /** Il margine destro della pagina, in punti: la bolla ci sta in mezzo. */
  readonly margin: number;
}

/** Le informazioni del file come le dà `file.info` (i campi che servono qui). */
export interface EngineInfo {
  readonly pages: number;
  readonly words: number;
  readonly paragraphs: number;
  readonly comments: number;
  readonly trackChanges: boolean;
  readonly properties: {
    readonly title: string;
    readonly creator: string;
    readonly lastModifiedBy: string;
    readonly created: string;
    readonly modified: string;
  };
}

/**
 * La revisione `was`, letta da `before`, in `now`: l'unica con lo stesso testo, tipo, autore e ora. Se ce
 * n'erano o ce ne sono due uguali, o non c'è più, `null`: non si accetta alla cieca.
 */
export function sameRevision(was: SideRevision, before: readonly SideRevision[], now: readonly SideRevision[]): SideRevision | null {
  const key = ({ kind, text, text2, author, when }: SideRevision): string => JSON.stringify([kind, text, text2, author, when]);
  const like = (list: readonly SideRevision[]): SideRevision[] => list.filter((one) => key(one) === key(was));
  const found = like(now);
  return found.length === 1 && like(before).length === 1 ? found[0]! : null;
}

/** Una revisione del pannello, con il tratto del documento che copre. */
export interface SideRevision extends DocRevisionItem {
  readonly span: DocSelection;
  /** Il testo tolto e quello aggiunto: rifiutando o accettando, uno dei due va via. */
  readonly del: DocSelection | null;
  readonly ins: DocSelection | null;
}

/** Un filo di commenti del pannello, con il punto del documento a cui sta. */
export interface SideComment extends DocCommentItem {
  readonly anchor: DocPos | null;
  readonly end: DocPos | null;
  readonly at: CommentPlace | null;
}

/** Un'ora come la legge chi guarda, nella lingua della shell (come `rich/side.ts`). */
export function when(at: string | null | undefined): string {
  const date = at ? new Date(at) : null;
  if (!date || Number.isNaN(date.getTime())) return at ?? "";
  return new Intl.DateTimeFormat(resolvedLanguage(), { dateStyle: "medium", timeStyle: "short" }).format(date);
}

const samePos = (a: DocPos, b: DocPos): boolean =>
  a.off === b.off && JSON.stringify(a.story) === JSON.stringify(b.story) && a.path.length === b.path.length && a.path.every((step, i) => step === b.path[i]);

/** Il tipo del pannello per un tipo del motore; `null` per quelli che il pannello non dice a parte. */
function kindOf(kind: string): DocRevisionItem["kind"] {
  switch (kind) {
    case "insert":
    case "moveTo":
      return "ins";
    case "delete":
    case "moveFrom":
      return "del";
    case "format":
      return "fmt";
    default:
      return "other";
  }
}

/**
 * Le revisioni del pannello. Una cancellazione seguita subito da
 * un'inserzione dello stesso autore, dove la prima finisce e la seconda
 * comincia, è una parola cambiata: una voce sola («Cambiato: a → b»), che
 * si accetta e si rifiuta tutta insieme.
 */
export function revisionsOf(list: readonly EngineChange[]): SideRevision[] {
  const out: SideRevision[] = [];
  for (let i = 0; i < list.length; i++) {
    const change = list[i]!;
    const next = list[i + 1];
    const author = change.author ?? "";
    const id = `${i}`;
    if (change.kind === "delete" && next?.kind === "insert" && (next.author ?? "") === author && samePos(change.end, next.start)) {
      out.push({ id, kind: "rep", author, when: when(change.date), text: change.text, text2: next.text, span: { anchor: change.start, focus: next.end }, del: { anchor: change.start, focus: change.end }, ins: { anchor: next.start, focus: next.end } });
      i++;
      continue;
    }
    const kind = kindOf(change.kind);
    const span = { anchor: change.start, focus: change.end };
    out.push({ id, kind, author, when: when(change.date), text: change.text, span, del: kind === "del" ? span : null, ins: kind === "ins" ? span : null });
  }
  return out;
}

/** Il commento che apre il filo di ognuno; in un giro di genitori, il primo dell'elenco. */
function rootsOf(list: readonly EngineComment[]): Map<number, number> {
  const parents = new Map(list.map((comment) => [comment.id, comment.parent]));
  const roots = new Map<number, number>();
  for (const { id } of list) {
    const climbed = new Set<number>();
    let top = id;
    // Chi è già salito porta dritto alla cima; un genitore che non c'è più è la fine.
    while (!roots.has(top) && !climbed.has(top)) {
      climbed.add(top);
      const parent = parents.get(top);
      if (parent === null || parent === undefined || !parents.has(parent)) break;
      top = parent;
    }
    // Tornati su uno già visto: chi ha cominciato apre il filo.
    const root = roots.get(top) ?? (parents.has(parents.get(top) ?? NaN) ? id : top);
    for (const one of climbed) roots.set(one, root);
  }
  return roots;
}

/**
 * I fili dei commenti: un commento senza genitore apre un filo, le risposte
 * gli si mettono sotto nell'ordine del motore, anche quelle date a una
 * risposta. Una risposta il cui genitore non c'è più resta un filo a sé,
 * invece di sparire.
 */
export function commentsOf(list: readonly EngineComment[]): SideComment[] {
  const roots = rootsOf(list);
  const replies = new Map<number, DocCommentReply[]>();
  for (const comment of list) {
    const root = roots.get(comment.id)!;
    if (root === comment.id) continue;
    const thread = replies.get(root) ?? [];
    thread.push({ author: comment.author, when: when(comment.date), text: comment.text });
    replies.set(root, thread);
  }
  return list
    .filter((comment) => roots.get(comment.id) === comment.id)
    .map((comment) => ({
      id: String(comment.id),
      quote: comment.quote,
      author: comment.author,
      when: when(comment.date),
      text: comment.text,
      replies: replies.get(comment.id) ?? [],
      done: comment.resolved,
      anchor: comment.anchor,
      end: comment.end,
      at: comment.at,
    }));
}

/** Le proprietà del file, con i conti delle revisioni e dei fili. */
export function propertiesOf(info: EngineInfo, revisions: number, threads: number): DocPropertiesData {
  const core = info.properties;
  return {
    title: core.title.trim(),
    author: core.creator,
    lastModifiedBy: core.lastModifiedBy,
    created: core.created ? when(core.created) : "",
    modified: core.modified ? when(core.modified) : "",
    pages: info.pages,
    words: info.words,
    paragraphs: info.paragraphs,
    revisions,
    comments: threads,
  };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isPos = (value: unknown): value is DocPos =>
  isObject(value) && typeof value.off === "number" && Array.isArray(value.path) && (value.story === "body" || isObject(value.story));
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const isPlace = (value: unknown): value is CommentPlace =>
  isObject(value) && [value.page, value.x, value.top, value.height, value.margin].every((n) => typeof n === "number" && Number.isFinite(n));
const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** `review.changes`, letto senza fidarsi: una voce senza posizioni si salta. */
export function readChanges(result: unknown): EngineChange[] {
  if (!Array.isArray(result)) return [];
  return result.flatMap((entry: unknown) => {
    if (!isObject(entry) || !isPos(entry.start) || !isPos(entry.end)) return [];
    return [{
      kind: text(entry.kind),
      start: entry.start,
      end: entry.end,
      text: text(entry.text),
      author: typeof entry.author === "string" ? entry.author : null,
      date: typeof entry.date === "string" ? entry.date : null,
    }];
  });
}

/** `review.comments`, letto senza fidarsi. */
export function readComments(result: unknown): EngineComment[] {
  if (!Array.isArray(result)) return [];
  return result.flatMap((entry: unknown) => {
    if (!isObject(entry) || typeof entry.id !== "number") return [];
    return [{
      id: entry.id,
      author: text(entry.author),
      date: typeof entry.date === "string" && entry.date !== "" ? entry.date : null,
      resolved: entry.resolved === true,
      parent: typeof entry.parent === "number" ? entry.parent : null,
      text: text(entry.text),
      anchor: isPos(entry.anchor) ? entry.anchor : null,
      end: isPos(entry.end) ? entry.end : null,
      quote: text(entry.quote),
      at: isPlace(entry.at) ? entry.at : null,
    }];
  });
}

/** `file.info`, letto senza fidarsi. */
export function readInfo(result: unknown): EngineInfo | null {
  if (!isObject(result)) return null;
  const core = isObject(result.properties) ? result.properties : {};
  return {
    pages: count(result.pages),
    words: count(result.words),
    paragraphs: count(result.paragraphs),
    comments: count(result.comments),
    trackChanges: result.trackChanges === true,
    properties: {
      title: text(core.title),
      creator: text(core.creator),
      lastModifiedBy: text(core.lastModifiedBy),
      created: text(core.created),
      modified: text(core.modified),
    },
  };
}
