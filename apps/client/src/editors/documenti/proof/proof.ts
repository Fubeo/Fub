// Il correttore del documento (T31): cosa si controlla, quando, e cosa resta segnato.
//
// Il controllo è quello delle note (`editors/core/proof.ts`, la rotta `fub.proof`): stessa cache, stesse
// impostazioni, stesso dizionario personale. Il motore dà i paragrafi delle pagine in vista e i
// rettangoli delle parole segnate (`proofText`, `proofRects`); la lista dei rilievi si tiene qui.
//
// Due passi, che fanno lo stesso giro:
// - a riposo (`QUIET_MS` dopo l'ultima modifica o l'ultimo scorrimento) si chiede al correttore. I
//   paragrafi non cambiati li ha già la sua cache: parte una richiesta per quelli nuovi soltanto;
// - subito dopo una modifica i segni seguono il testo, senza chiedere niente al correttore: il paragrafo
//   cambiato tiene i rilievi che la modifica non ha toccato. Un giro per volta, anche col tasto giù.
//
// Una risposta vale per la revisione del documento su cui è stata chiesta: se nel frattempo è cambiato
// si scarta, perché la modifica ha già messo in programma il giro dopo.
import { PLACEHOLDER, ignoreKey, proofLanguage, type ProofIssue, type ProofResult } from "../../core/proof";
import { openLifetime } from "../../../ui/lifetime";
import type { Disposer, DxPartContext } from "../context";
import { skipped, type DocProofText } from "../engine/client";
import type { DocPos, DocProofPara, DocProofRange, DocProofRect } from "../engine/protocol";
import { visiblePages } from "../geometry";

/** Quanto si aspetta dopo l'ultima battuta prima di chiedere, come nelle note. */
export const QUIET_MS = 400;
/** I pezzi che il ponte accetta in una domanda (`MAX_PROOF_RANGES` in `proof.rs`). */
const MAX_RANGES = 1024;

/** Del client del correttore serve questo: le prove ne danno uno finto. */
export interface ProofChecker {
  check(segments: readonly string[], language?: string | null, listItems?: readonly boolean[]): Promise<ProofResult | null>;
  addWord(word: string): Promise<string | null>;
  onChange(listener: () => void): () => void;
}

/** Un pezzo segnato: dove sta nel documento e sulla carta. */
export interface ProofMark {
  readonly page: number;
  readonly path: readonly number[];
  /** Byte UTF-8 nel testo del paragrafo, come `DocPos.off`. */
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly issue: ProofIssue;
  readonly rects: readonly DocProofRect[];
}

export interface DocProof {
  marks(): readonly ProofMark[];
  /** Non segnare più questa parola (o questo rilievo) finché il documento è aperto. */
  ignore(mark: ProofMark): void;
  /** La parola nel dizionario del vault; torna l'avviso del comando, se ne ha uno. */
  addWord(mark: ProofMark): Promise<string | null>;
  /** Mette `text` al posto del pezzo, se il documento lo dice ancora. `false` se non ha scritto. */
  replace(mark: ProofMark, text: string): Promise<boolean>;
  dispose: Disposer;
}

interface Para {
  readonly text: string;
  readonly issues: readonly ProofIssue[];
}

/** Da unità UTF-16 a byte UTF-8 nello stesso testo. */
export function utf8Offset(text: string, unit: number): number {
  return new TextEncoder().encode(text.slice(0, unit)).length;
}

/** Un carattere che farebbe parte della parola accanto. */
const inWord = (char: string | undefined): boolean => char !== undefined && /[\p{L}\p{M}\p{N}'’]/u.test(char);

/**
 * I rilievi di `was` portati nel testo `now`: quelli prima e dopo la parte cambiata restano, quelli che
 * la modifica tocca cadono, perché non dicono più il vero. Uno spazio scritto subito dopo la parola non
 * la tocca; una lettera sì.
 */
export function followIssues(was: Para, now: string): ProofIssue[] {
  if (was.text === now) return [...was.issues];
  const max = Math.min(was.text.length, now.length);
  let head = 0;
  while (head < max && was.text[head] === now[head]) head++;
  let tail = 0;
  while (tail < max - head && was.text[was.text.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  const shift = now.length - was.text.length;
  return was.issues.flatMap((issue) => {
    if (issue.end < head || (issue.end === head && !inWord(now[head]))) return [issue];
    const from = was.text.length - tail;
    if (issue.start > from || (issue.start === from && !inWord(now[now.length - tail - 1]))) return [{ ...issue, start: issue.start + shift, end: issue.end + shift }];
    return [];
  });
}

const pathKey = (path: readonly number[]): string => path.join(".");
/** Il testo come lo vuole il correttore: un oggetto è un segnaposto, che separa senza essere un errore. */
const proseOf = (para: DocProofPara): string => para.text.replaceAll("\u0001", PLACEHOLDER);

export function createDocProof(ctx: DxPartContext, client: ProofChecker, painted: (marks: readonly ProofMark[]) => void): DocProof {
  const scroller = ctx.pane.scroller;
  const ignored = new Set<string>();
  let marks: readonly ProofMark[] = [];
  /** I rilievi dell'ultima risposta, per paragrafo in vista: li seguono i segni fra un controllo e l'altro. */
  let known = new Map<string, Para>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let generation = 0;
  /** Quanti controlli hanno dato i loro segni: chi segue il testo non scrive sopra uno più nuovo. */
  let checked = 0;
  let following = false;
  let again = false;
  let closed = false;

  const inView = (): number[] => visiblePages(ctx.pane.view(), scroller.scrollTop, scroller.clientHeight, ctx.doc.pageCount(), 0);
  const show = (next: readonly ProofMark[]): void => {
    if (next.length === 0 && marks.length === 0) return;
    marks = next;
    painted(marks);
  };

  /** I paragrafi delle pagine, tutti della stessa revisione, o `null` se il documento è cambiato in mezzo. */
  const read = async (pages: readonly number[]): Promise<{ readonly page: number; readonly text: DocProofText }[] | null> => {
    const texts = await Promise.all(pages.map((page) => ctx.doc.proofText(page)));
    if (texts.some((text) => text.revision !== texts[0]!.revision)) return null;
    return texts.map((text, i) => ({ page: pages[i]!, text }));
  };

  /** Dai rilievi ai segni sulla carta. `null` se il documento è cambiato in mezzo. */
  const place = async (read: readonly { readonly page: number; readonly text: DocProofText }[], issues: ReadonlyMap<string, Para>): Promise<ProofMark[] | null> => {
    const byPage = await Promise.all(read.map(async ({ page, text }) => {
      const found: Omit<ProofMark, "rects">[] = [];
      for (const para of text.paras) {
        for (const issue of issues.get(pathKey(para.path))?.issues ?? []) {
          const word = para.text.slice(issue.start, issue.end);
          if (ignored.has(ignoreKey(issue, word))) continue;
          const start = utf8Offset(para.text, issue.start);
          const end = start + utf8Offset(word, word.length);
          if (start >= end || para.skip.some(([from, to]) => start < to && end > from)) continue;
          found.push({ page, path: para.path, start, end, text: word, issue });
        }
      }
      const asked = found.slice(0, MAX_RANGES);
      if (asked.length === 0) return [];
      const ranges: DocProofRange[] = asked.map(({ path, start, end }) => ({ path, start, end }));
      const answer = await ctx.doc.proofRects(page, ranges);
      if (answer.revision !== text.revision) return null;
      return asked.map((mark, i) => ({ ...mark, rects: answer.rects[i] ?? [] })).filter((mark) => mark.rects.length > 0);
    }));
    return byPage.some((page) => page === null) ? null : byPage.flatMap((page) => page ?? []);
  };

  /** Un controllo a riposo: chiede al correttore i paragrafi in vista, una richiesta per lingua. */
  const check = async (mine: number): Promise<void> => {
    const stale = (): boolean => closed || mine !== generation;
    const pages = await read(inView());
    if (stale() || pages === null) return;
    // Un paragrafo a cavallo di due pagine si chiede una volta.
    const paras = new Map(pages.flatMap(({ text }) => text.paras.map((para) => [pathKey(para.path), para] as const)));
    const byLanguage = new Map<string | null, DocProofPara[]>();
    for (const para of paras.values()) {
      const language = proofLanguage(para.lang);
      byLanguage.set(language, [...(byLanguage.get(language) ?? []), para]);
    }
    const next = new Map<string, Para>();
    await Promise.all([...byLanguage].map(async ([language, group]) => {
      const result = await client.check(group.map(proseOf), language, group.map((para) => para.list));
      group.forEach((para, i) => next.set(pathKey(para.path), { text: para.text, issues: result?.segments[i] ?? [] }));
    }));
    if (stale()) return;
    const placed = await place(pages, next);
    if (stale() || placed === null) return;
    checked++;
    known = next;
    show(placed);
  };

  /** In Lettura i segni non si vedono: non si chiede niente. */
  const reading = (): boolean => ctx.state.get().mode === "lettura";
  const schedule = (delay: number): void => {
    if (closed) return;
    generation++;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (reading()) return;
    timer = setTimeout(() => {
      timer = null;
      const mine = generation;
      // Un guasto del canale non deve rompere la scrittura: si riprova alla prossima battuta.
      check(mine).catch((error: unknown) => {
        if (!closed && mine === generation) console.warn("documenti: il correttore non ha risposto", error);
      });
    }, delay);
  };

  /** I segni dietro al testo appena cambiato, coi rilievi che si hanno già. */
  const follow = async (): Promise<void> => {
    if (following) {
      again = true;
      return;
    }
    if (marks.length === 0 && known.size === 0) return;
    following = true;
    try {
      do {
        again = false;
        const before = checked;
        const pages = await read(inView());
        if (closed || pages === null) continue;
        // Un paragrafo che si è spostato (un Invio sopra di lui) si riconosce dal testo.
        const byText = new Map([...known.values()].map((para) => [para.text, para]));
        const next = new Map<string, Para>();
        for (const { text } of pages) {
          for (const para of text.paras) {
            const was = byText.get(para.text) ?? known.get(pathKey(para.path));
            if (was) next.set(pathKey(para.path), { text: para.text, issues: followIssues(was, para.text) });
          }
        }
        const placed = await place(pages, next);
        // Un controllo finito intanto ha già detto di meglio.
        if (closed || placed === null || before !== checked) continue;
        known = next;
        show(placed);
      } while (again && !closed);
    } catch (error) {
      if (!closed) console.warn("documenti: i segni del correttore non seguono il testo", error);
    } finally {
      following = false;
    }
  };

  const recheck = (): void => schedule(0);
  let pagesSeen = "";
  const moved = (): void => {
    const now = inView().join();
    if (now === pagesSeen) return;
    pagesSeen = now;
    schedule(QUIET_MS);
  };
  const life = openLifetime();
  life.listen(scroller, "scroll", moved, { passive: true });
  life.add(client.onChange(recheck));
  life.add(ctx.doc.subscribe((opened) => {
    if (opened) known = new Map();
    pagesSeen = inView().join();
    schedule(opened ? 0 : QUIET_MS);
    if (!opened) void follow();
  }));
  life.add(ctx.pane.subscribe(moved));
  life.add(ctx.state.subscribe((now, was) => {
    if (now.mode !== was.mode) recheck();
  }));
  const ignore = (mark: ProofMark): void => {
    const key = ignoreKey(mark.issue, mark.text);
    ignored.add(key);
    show(marks.filter((each) => ignoreKey(each.issue, each.text) !== key));
  };

  return {
    marks: () => marks,
    ignore,
    async addWord(mark) {
      // Il segno va via subito: la configurazione nuova arriva dopo.
      ignore(mark);
      try {
        return await client.addWord(mark.text);
      } catch (error) {
        // Non salvata: per il dizionario è ancora un errore, e il segno torna.
        ignored.delete(ignoreKey(mark.issue, mark.text));
        recheck();
        throw error;
      }
    },
    async replace(mark, text) {
      const at = (off: number): DocPos => ({ story: "body", path: mark.path, off });
      // Al turno, dopo le lettere ancora in fila: su un testo nel frattempo cambiato non si scrive niente.
      const selection = async () => {
        const { paras } = await ctx.doc.proofText(mark.page);
        const para = paras.find((each) => pathKey(each.path) === pathKey(mark.path));
        const bytes = para ? new TextEncoder().encode(para.text).slice(mark.start, mark.end) : null;
        return bytes && new TextDecoder().decode(bytes) === mark.text ? { anchor: at(mark.start), focus: at(mark.end) } : null;
      };
      try {
        // `raw`: la parola entra com'è, senza le correzioni automatiche di chi scrive.
        await ctx.doc.cmd("text.insert", { text, raw: true }, { selection });
        return true;
      } catch (error) {
        if (skipped(error)) return false;
        throw error;
      }
    },
    dispose() {
      closed = true;
      if (timer !== null) clearTimeout(timer);
      life.close();
    },
  };
}
