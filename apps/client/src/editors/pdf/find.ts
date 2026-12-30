// Ricerca progressiva nel documento PDF (T10).
// Portata da `PLAN-ui/src/pdf-view.js` (righe 353-410, 532-535).
import { t } from "../../i18n/strings";
import type { Lifetime } from "../../ui/lifetime";
import type { PdfDoc, PdfTextItem } from "./doc";
import { PDV } from "./layout";
import { PDV_FAM, pdvMeas } from "./measure";
import { goToPage } from "./pages";
import type { PdfPageRec, PdfViewState } from "./state";

export const FIND_YIELD_EVERY = 12;
export const FIND_MAX_HITS = PDV.HITS;

export interface PdfFindRectPct {
  readonly leftPct: number;
  readonly topPct: number;
  readonly widthPct: number;
  readonly heightPct: number;
}

export interface PdfFindMatch {
  readonly page: number;
  readonly start: number;
  readonly length: number;
  readonly rects: readonly PdfFindRectPct[];
}

export interface PdfFindHandle {
  focus(): boolean;
  clear(): void;
  next(): void;
  prev(): void;
}

interface PageTextIndex {
  readonly items: readonly PdfTextItem[];
  readonly starts: readonly number[];
  readonly low: string;
}

const INDEX_CACHE = new WeakMap<PdfDoc, (PageTextIndex | undefined)[]>();
const HANDLES = new WeakMap<PdfViewState, PdfFindHandle>();

async function getPageIndex(doc: PdfDoc, pageIndex: number): Promise<PageTextIndex> {
  let list = INDEX_CACHE.get(doc);
  if (!list) {
    list = [];
    INDEX_CACHE.set(doc, list);
  }
  const cached = list[pageIndex];
  if (cached) return cached;

  const items = await doc.text(pageIndex);
  const starts: number[] = [];
  let joined = "";
  for (let i = 0; i < items.length; i++) {
    starts.push(joined.length);
    const it = items[i]!;
    joined += it.s;
    if (it.eol) joined += " ";
  }
  const built: PageTextIndex = { items, starts, low: joined.toLowerCase() };
  list[pageIndex] = built;
  return built;
}

function spanRectsPct(
  idx: PageTextIndex,
  start: number,
  end: number,
  pageW: number,
  pageH: number,
): PdfFindRectPct[] {
  const ctx = pdvMeas();
  const rects: PdfFindRectPct[] = [];
  if (idx.starts.length === 0 || pageW <= 0 || pageH <= 0) return rects;

  let k = 0;
  let hi = idx.starts.length - 1;
  while (k < hi) {
    const m = (k + hi + 1) >> 1;
    if (idx.starts[m]! <= start) k = m;
    else hi = m - 1;
  }

  const kx = 100 / pageW;
  const ky = 100 / pageH;

  for (; k < idx.items.length && idx.starts[k]! < end; k++) {
    const it = idx.items[k]!;
    const itemStart = idx.starts[k]!;
    const s0 = Math.max(0, start - itemStart);
    const s1 = Math.min(it.s.length, end - itemStart);
    if (s1 <= s0 || !it.w) continue;

    let x0 = (s0 / Math.max(1, it.s.length)) * it.w;
    let x1 = (s1 / Math.max(1, it.s.length)) * it.w;
    if (ctx) {
      const fam = PDV_FAM[(it.f as "m" | "s" | "r")] ?? "serif";
      ctx.font = `${it.h}px ${fam}`;
      const full = ctx.measureText(it.s).width;
      if (full > 0) {
        x0 = (ctx.measureText(it.s.slice(0, s0)).width / full) * it.w;
        x1 = (ctx.measureText(it.s.slice(0, s1)).width / full) * it.w;
      }
    }
    const left = it.x + x0 - 1;
    const top = it.y - it.h * 0.08;
    const width = x1 - x0 + 2;
    const height = it.h * 1.2;
    rects.push({
      leftPct: +(left * kx).toFixed(3),
      topPct: +(top * ky).toFixed(3),
      widthPct: +(width * kx).toFixed(3),
      heightPct: +(height * ky).toFixed(3),
    });
  }
  return rects;
}

function findInPage(
  idx: PageTextIndex,
  page: number,
  lowNeedle: string,
  max: number,
  pageW: number,
  pageH: number,
): PdfFindMatch[] {
  const out: PdfFindMatch[] = [];
  let from = 0;
  while (out.length < max) {
    const a = idx.low.indexOf(lowNeedle, from);
    if (a < 0) break;
    const b = a + lowNeedle.length;
    from = b;
    const rects = spanRectsPct(idx, a, b, pageW, pageH);
    if (rects.length > 0) {
      out.push({ page, start: a, length: lowNeedle.length, rects });
    }
  }
  return out;
}

export function findFocus(state: PdfViewState): boolean {
  const handle = HANDLES.get(state);
  return handle ? handle.focus() : false;
}

export function wireFind(state: PdfViewState, life: Lifetime): PdfFindHandle {
  const { root, scroll, findIn, hitsEl } = state.els;
  const prevBtn = root.querySelector<HTMLButtonElement>('[data-pdv="prev"]');
  const nextBtn = root.querySelector<HTMLButtonElement>('[data-pdv="next"]');

  let query = "";
  let run = 0;
  let busy = false;
  let disposed = false;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  const byPage = new Map<number, PdfFindMatch[]>();
  let list: PdfFindMatch[] = [];
  let current: PdfFindMatch | null = null;
  /// Porta il risultato a circa un quinto dall'alto, non solo la sua pagina
  /// in cima (come il simulatore): a zoom alto la parola resterebbe fuori.
  const goToHit = (hit: PdfFindMatch): void => {
    const pageH = state.doc.pages[hit.page]?.[1] ?? 0;
    const topPct = hit.rects[0]?.topPct ?? 0;
    goToPage(state, hit.page + 1, Math.max(0, (topPct / 100) * pageH));
  };

  const paintPageMarks = (rec: PdfPageRec): void => {
    rec.marks.replaceChildren();
    const hits = byPage.get(rec.i);
    if (!hits || hits.length === 0) return;
    for (const hit of hits) {
      const isCur = hit === current;
      for (const rect of hit.rects) {
        const mark = document.createElement("i");
        if (isCur) mark.className = "on";
        mark.style.setProperty("left", `${rect.leftPct}%`);
        mark.style.setProperty("top", `${rect.topPct}%`);
        mark.style.setProperty("width", `${rect.widthPct}%`);
        mark.style.setProperty("height", `${rect.heightPct}%`);
        rec.marks.append(mark);
      }
    }
  };

  const paintAllMarks = (): void => {
    for (const rec of state.pages.values()) paintPageMarks(rec);
    for (const rec of state.parked.values()) paintPageMarks(rec);
  };

  const updateUi = (): void => {
    const n = list.length;
    const at = current ? list.indexOf(current) : -1;
    hitsEl.hidden = !query;
    if (!query) {
      hitsEl.textContent = "";
    } else if (n > 0) {
      const cap = n >= FIND_MAX_HITS ? `${FIND_MAX_HITS}+` : String(n);
      const suffix = busy ? "…" : "";
      hitsEl.textContent = `${t("pdf.find.count", { current: at + 1, total: cap })}${suffix}`;
    } else {
      hitsEl.textContent = busy ? "…" : t("pdf.find.none");
    }
    if (query && n === 0 && !busy) {
      hitsEl.dataset.none = "true";
    } else {
      delete hitsEl.dataset.none;
    }
    if (prevBtn) {
      prevBtn.hidden = !query;
      prevBtn.disabled = n < 2;
    }
    if (nextBtn) {
      nextBtn.hidden = !query;
      nextBtn.disabled = n < 2;
    }
  };

  const rebuildList = (): void => {
    list = [...byPage.keys()]
      .sort((a, b) => a - b)
      .flatMap((p) => byPage.get(p) ?? []);
  };

  const step = (dir: 1 | -1): void => {
    const n = list.length;
    if (n === 0) return;
    const prev = current;
    const at = current ? (list.indexOf(current) + dir + n) % n : 0;
    current = list[at] ?? null;
    for (const m of [prev, current]) {
      if (!m) continue;
      const rec = state.pages.get(m.page) ?? state.parked.get(m.page);
      if (rec) paintPageMarks(rec);
    }
    if (current) goToHit(current);
    updateUi();
  };

  const search = async (raw: string): Promise<void> => {
    const trimmed = raw.trim();
    if (trimmed === query && (busy || list.length > 0 || !trimmed)) return;
    query = trimmed;
    const myRun = ++run;
    byPage.clear();
    list = [];
    current = null;
    busy = Boolean(query) && state.doc.state === "ready";
    updateUi();
    paintAllMarks();
    if (!busy) return;

    const doc = state.doc;
    const totalPages = doc.pageCount;
    const low = query.toLowerCase();
    const start = state.cur;
    let total = 0;

    for (let k = 0; k < totalPages && total < FIND_MAX_HITS; k++) {
      const pageIndex = (start + k) % totalPages;
      const idx = await getPageIndex(doc, pageIndex);
      if (disposed || !state.on || run !== myRun) return;
      const [pw, ph] = doc.pages[pageIndex] ?? [595, 842];
      const hits = findInPage(idx, pageIndex, low, FIND_MAX_HITS - total, pw, ph);
      if (hits.length > 0) {
        byPage.set(pageIndex, hits);
        total += hits.length;
        rebuildList();
        if (!current) {
          current = hits[0]!;
          goToHit(current);
        }
        const rec = state.pages.get(pageIndex) ?? state.parked.get(pageIndex);
        if (rec) paintPageMarks(rec);
        updateUi();
      }
      if (k % FIND_YIELD_EVERY === FIND_YIELD_EVERY - 1) {
        await new Promise<void>((resolve) => {
          yieldTimer = setTimeout(() => {
            yieldTimer = null;
            resolve();
          }, 0);
        });
        if (disposed || !state.on || run !== myRun) return;
      }
    }

    busy = false;
    updateUi();
  };

  let yieldTimer: ReturnType<typeof setTimeout> | null = null;

  const clear = (): void => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    findIn.value = "";
    void search("");
  };

  const onInput = (): void => {
    // La scansione in corso va avanti: la ferma `search` se la parola cambia
    // davvero (uno spazio in fondo la lascia uguale).
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void search(findIn.value);
    }, 160);
  };

  const onFindKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
        void search(findIn.value);
      } else {
        step(e.shiftKey ? -1 : 1);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (findIn.value.length > 0 || query.length > 0) {
        clear();
      } else {
        scroll.focus({ preventScroll: true });
      }
    }
  };

  const onPrevClick = (): void => step(-1);
  const onNextClick = (): void => step(1);

  findIn.addEventListener("input", onInput);
  findIn.addEventListener("keydown", onFindKeyDown);
  prevBtn?.addEventListener("click", onPrevClick);
  nextBtn?.addEventListener("click", onNextClick);

  life.add(() => {
    disposed = true;
    run += 1;
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    if (yieldTimer !== null) clearTimeout(yieldTimer);
    findIn.removeEventListener("input", onInput);
    findIn.removeEventListener("keydown", onFindKeyDown);
    prevBtn?.removeEventListener("click", onPrevClick);
    nextBtn?.removeEventListener("click", onNextClick);
    HANDLES.delete(state);
  });

  // Se il documento diventa pronto mentre c'è già una query, avvia la ricerca
  life.add(
    state.onEvent("state", (st) => {
      if (st === "ready" && findIn.value.trim()) {
        query = "";
        void search(findIn.value);
      }
    }),
  );

  // Riapplica i segni quando una pagina entra in vista
  life.add(state.onEvent("page", paintAllMarks));
  life.add(state.onEvent("words", updateUi));

  const handle: PdfFindHandle = {
    focus() {
      if (state.doc.state !== "ready") return false;
      findIn.focus();
      findIn.select();
      return true;
    },
    clear,
    next: () => step(1),
    prev: () => step(-1),
  };

  HANDLES.set(state, handle);
  return handle;
}
