// Ciclo di vita delle pagine vive e parcheggiate, richiesta tessere e scorrimento (T5).
// Portato da `PLAN-ui/src/pdf-view.js` (righe 140-275).
import { PDF_TILE_MAX_PX } from "./doc";
import {
  anchorAt,
  layoutAround,
  layoutPages,
  pageAt,
  pageX,
  PDV,
  resolveZoom,
  visibleRange,
  type PdfAnchor,
  type PdfPageSize,
} from "./layout";
import { renderPageMarks, revokePageBackdrop } from "./marks";
import type { PdfPageRec, PdfTileRec, PdfViewState } from "./state";

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function pageSizesOf(state: PdfViewState): PdfPageSize[] {
  return state.doc.pages.map(([w, h]) => ({ w, h }));
}

function transferBitmap(canvas: HTMLCanvasElement, bmp: ImageBitmap): void {
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext("bitmaprenderer");
  if (ctx) {
    ctx.transferFromImageBitmap(bmp);
    return;
  }
  const ctx2d = canvas.getContext("2d");
  if (ctx2d) {
    ctx2d.drawImage(bmp, 0, 0);
  }
  bmp.close();
}

export function clearPageTiles(rec: PdfPageRec): void {
  for (const tile of rec.tiles.values()) {
    if (tile.handle) {
      tile.handle.cancel();
      tile.handle = null;
    }
    if (tile.el) {
      tile.el.width = 0;
      tile.el.remove();
      tile.el = null;
    }
  }
  rec.tiles.clear();
  rec.want = new Set();
}

export function freePage(rec: PdfPageRec): void {
  rec.dead = true;
  if (rec.breq) {
    rec.breq.cancel();
    rec.breq = null;
  }
  clearPageTiles(rec);
  revokePageBackdrop(rec);
  rec.base.width = 0;
  rec.base.height = 0;
  rec.el.remove();
}

export function parkPage(state: PdfViewState, rec: PdfPageRec): void {
  state.pages.delete(rec.i);
  clearPageTiles(rec);
  if (rec.breq) {
    rec.breq.cancel();
    rec.breq = null;
    rec.bwant = "";
  }
  rec.el.remove();
  if (rec.bkey) {
    state.parked.delete(rec.i);
    state.parked.set(rec.i, rec);
  } else {
    freePage(rec);
  }
}

export function trimPages(state: PdfViewState): void {
  let px = 0;
  for (const r of state.pages.values()) px += r.px;
  for (const r of state.parked.values()) px += r.px;
  for (const [i, r] of state.parked) {
    if (px <= PDV.BUDGET && state.parked.size <= 24) break;
    px -= r.px;
    state.parked.delete(i);
    freePage(r);
  }
}

export function createPageRec(state: PdfViewState, index: number): PdfPageRec {
  const el = document.createElement("div");
  el.className = "pdv-page";
  el.dataset.n = String(index + 1);

  const base = document.createElement("canvas");
  base.className = "pdv-base";
  const tbox = document.createElement("div");
  tbox.className = "pdv-tiles";
  const marks = document.createElement("div");
  marks.className = "pdv-marks";
  const pt = document.createElement("div");
  pt.className = "pdv-pt";
  el.append(base, tbox, marks, pt);

  const [pw, ph] = state.doc.pages[index] ?? [595, 842];
  pt.style.width = `${pw}px`;
  pt.style.height = `${ph}px`;

  const rec: PdfPageRec = {
    i: index,
    el,
    base,
    tbox,
    marks,
    pt,
    backdrop: null,
    txt: null,
    hi: null,
    ann: null,
    bkey: "",
    bwant: "",
    breq: null,
    tiles: new Map(),
    want: new Set(),
    gen: "",
    tr: null,
    px: 0,
    pose: "",
    dead: false,
    stale: false,
  };
  renderPageMarks(state, rec);
  return rec;
}

function cleanPageTiles(rec: PdfPageRec): void {
  let all = true;
  for (const k of rec.want) {
    const t = rec.tiles.get(k);
    if (!t || !t.el) {
      all = false;
      break;
    }
  }
  for (const [k, t] of rec.tiles) {
    if (rec.want.has(k)) continue;
    const far = !rec.tr || t.c < rec.tr[0] || t.c > rec.tr[1] || t.r < rec.tr[2] || t.r > rec.tr[3];
    if (t.gen !== rec.gen ? all || !t.el : !t.el || far) {
      if (t.handle) {
        t.handle.cancel();
        t.handle = null;
      }
      if (t.el) {
        t.el.width = 0;
        t.el.remove();
        t.el = null;
      }
      rec.tiles.delete(k);
    }
  }
}

export function requestPageTiles(state: PdfViewState, rec: PdfPageRec, visible: boolean): void {
  const box = state.layout.pages[rec.i];
  const size = state.doc.pages[rec.i];
  if (!box || !size || box.width <= 0 || box.height <= 0) return;

  const [w, h] = size;
  const tone = state.tone;
  const PW = Math.max(1, Math.round(box.width * state.q));
  const PH = Math.max(1, Math.round(box.height * state.q));
  // Il fondo sta nell'area e nel lato che il lettore accetta: una pagina molto
  // lunga (uno scontrino, un sito salvato) passa il lato prima dell'area.
  const big = PW * PH > PDV.BASE || PW > PDF_TILE_MAX_PX || PH > PDF_TILE_MAX_PX;
  const side = Math.min(PDF_TILE_MAX_PX, (PDF_TILE_MAX_PX * w) / h);
  const bw = big ? Math.max(1, Math.round(Math.min(Math.sqrt((PDV.BASE * w) / h), side))) : PW;
  const bh = big ? clamp(Math.round((bw * h) / w), 1, PDF_TILE_MAX_PX) : PH;
  const key = `${bw}x${bh}:${tone.key}`;
  const prio = visible ? 0 : 2;

  if (rec.bkey !== key && !(state.zooming && rec.bkey && rec.bkey.endsWith(`:${tone.key}`))) {
    if (rec.bwant !== key) {
      if (rec.breq) rec.breq.cancel();
      rec.bwant = key;
      const handle = state.doc.tile(
        { index: rec.i, scale: bw / w, x: 0, y: 0, w: bw, h: bh, night: tone.night ?? undefined },
        prio,
      );
      rec.breq = handle;
      void handle.promise.then(
        (bmp) => {
          if (rec.breq === handle) {
            rec.breq = null;
            rec.bwant = "";
          }
          if (!bmp) return;
          if (rec.dead || !state.on) {
            bmp.close();
            return;
          }
          transferBitmap(rec.base, bmp);
          rec.bkey = key;
          rec.px = bw * bh;
          rec.el.dataset.ok = "";
          cleanPageTiles(rec);
        },
        () => {
          if (rec.breq === handle) {
            rec.breq = null;
            rec.bwant = "";
          }
        },
      );
    }
  }

  if (state.zooming) return;
  if (!big || !visible) {
    if (!big ? rec.bkey === key : true) {
      clearPageTiles(rec);
    } else {
      rec.want = new Set();
      rec.gen = "";
    }
    return;
  }

  const T = PDV.TILE;
  const k = PW / box.width;
  const st = state.els.scroll.scrollTop;
  const sl = state.els.scroll.scrollLeft;
  const x = pageX(state.layout, rec.i, state.cw);
  const gen = `${PW}:${tone.key}`;
  const x0 = clamp((sl - x) * k - T / 2, 0, PW - 1);
  const x1 = clamp((sl + state.cw - x) * k + T / 2, 1, PW);
  const y0 = clamp((st - box.top) * k - T / 2, 0, PH - 1);
  const y1 = clamp((st + state.ch - box.top) * k + T / 2, 1, PH);
  const c0 = Math.floor(x0 / T);
  const c1 = Math.floor((x1 - 1) / T);
  const r0 = Math.floor(y0 / T);
  const r1 = Math.floor((y1 - 1) / T);
  const want = new Set<string>();

  for (let rr = r0; rr <= r1; rr++) {
    for (let cc = c0; cc <= c1; cc++) {
      const tk = `${gen}|${cc}|${rr}`;
      want.add(tk);
      if (rec.tiles.has(tk)) continue;
      const tw = Math.min(T, PW - cc * T);
      const th = Math.min(T, PH - rr * T);
      const tileRec: PdfTileRec = { gen, c: cc, r: rr, el: null, handle: null };
      const handle = state.doc.tile(
        {
          index: rec.i,
          scale: PW / w,
          x: cc * T,
          y: rr * T,
          w: tw,
          h: th,
          night: tone.night ?? undefined,
        },
        1,
      );
      tileRec.handle = handle;
      rec.tiles.set(tk, tileRec);
      void handle.promise.then(
        (bmp) => {
          tileRec.handle = null;
          if (!bmp || rec.dead || !state.on || rec.tiles.get(tk) !== tileRec) {
            if (bmp) bmp.close();
            if (rec.tiles.get(tk) === tileRec) rec.tiles.delete(tk);
            return;
          }
          const canvas = document.createElement("canvas");
          canvas.style.left = `${((cc * T) / PW) * 100}%`;
          canvas.style.top = `${((rr * T) / PH) * 100}%`;
          canvas.style.width = `${(tw / PW) * 100}%`;
          canvas.style.height = `${(th / PH) * 100}%`;
          transferBitmap(canvas, bmp);
          tileRec.el = canvas;
          rec.tbox.append(canvas);
          cleanPageTiles(rec);
        },
        () => {
          tileRec.handle = null;
          if (rec.tiles.get(tk) === tileRec) rec.tiles.delete(tk);
        },
      );
    }
  }

  rec.want = want;
  rec.gen = gen;
  rec.tr = [c0 - 1, c1 + 1, r0 - 1, r1 + 1];
  cleanPageTiles(rec);
}

export function updateCurrentPage(state: PdfViewState, force = false): void {
  if (!state.laid || state.layout.pages.length === 0) return;
  const i = pageAt(state.layout, state.els.scroll.scrollTop + 0.4 * state.ch);
  if (i !== state.cur || force) {
    state.cur = i;
    if (document.activeElement !== state.els.pgIn) {
      state.els.pgIn.value = String(i + 1);
    }
    state.emit("page", i);
  }
}

export function syncPages(state: PdfViewState): void {
  if (!state.on || state.doc.state !== "ready" || !state.laid) return;
  const st = state.els.scroll.scrollTop;
  const ch = state.ch;
  const { first, last } = visibleRange(state.layout, st, ch);

  for (const rec of [...state.pages.values()]) {
    if (rec.i < first || rec.i > last) parkPage(state, rec);
  }

  updateCurrentPage(state);

  for (let i = first; i <= last; i++) {
    let rec = state.pages.get(i);
    if (!rec) {
      rec = state.parked.get(i);
      if (rec) state.parked.delete(i);
      else rec = createPageRec(state, i);
      state.pages.set(i, rec);
      state.els.space.append(rec.el);
      if (rec.stale) {
        rec.stale = false;
        renderPageMarks(state, rec);
      }
    }
    const box = state.layout.pages[i];
    const size = state.doc.pages[i];
    if (!box || !size) continue;
    const x = pageX(state.layout, i, state.cw);
    const pose = `${x},${box.top},${box.width},${box.height}`;
    if (pose !== rec.pose) {
      rec.pose = pose;
      rec.el.style.left = `${x}px`;
      rec.el.style.top = `${box.top}px`;
      rec.el.style.width = `${box.width}px`;
      rec.el.style.height = `${box.height}px`;
      rec.pt.style.transform = `scale(${box.width / (size[0] || 1)})`;
    }
    const vis = box.top < st + ch && box.top + box.height > st;
    requestPageTiles(state, rec, vis);
  }

  trimPages(state);
}

/// `at` è il punto della finestra sotto cui resta `anchor`; di serie il bordo alto, al centro.
export function layoutView(
  state: PdfViewState,
  anchor?: PdfAnchor | null,
  at?: { readonly x: number; readonly y: number },
): void {
  if (!state.on || state.doc.state !== "ready") return;
  const sizes = pageSizesOf(state);
  if (sizes.length === 0) return;

  const cw = state.els.scroll.clientWidth || state.cw || 800;
  const ch = state.els.scroll.clientHeight || state.ch || 600;
  state.cw = cw;
  state.ch = ch;
  const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  state.dpr = dpr;
  state.q = dpr * (dpr < 1.5 ? PDV.OVER : 1);

  const keep =
    anchor ??
    state.keep ??
    (state.laid
      ? anchorAt(state.layout, state.els.scroll.scrollLeft, state.els.scroll.scrollTop, cw / 2, 0, cw)
      : null);

  const z = resolveZoom(sizes, state.requestedZoom, state.fit, cw, ch, state.cur);
  state.zoom = z;
  const next = layoutPages(sizes, z, cw);
  state.layout = next;
  state.els.space.style.width = `${next.columnWidth}px`;
  state.els.space.style.height = `${next.totalHeight}px`;
  state.laid = true;
  state.keep = null;

  if (keep) {
    const pos = layoutAround(next, keep, at?.x ?? cw / 2, at?.y ?? 0, cw);
    state.els.scroll.scrollLeft = Math.max(0, pos.scrollLeft);
    state.els.scroll.scrollTop = Math.max(0, pos.scrollTop);
  }

  // Prima le pagine al loro posto, poi gli eventi: chi ascolta «layout»
  // trova le pagine della disposizione nuova. Il testo selezionabile si
  // ricostruisce su quelle (come `pdvIdle` dopo `pdvLay` nel prototipo);
  // prima, se la prima disposizione arrivava dal ResizeObserver, la prima
  // pagina restava senza testo fino al primo scorrimento.
  syncPages(state);
  state.emit("layout", next);
  state.emit("zoom", z);
}

export function goToPage(state: PdfViewState, page1Based: number, yPt = 0): void {
  if (!state.laid || state.layout.pages.length === 0) {
    state.keep = { page: Math.max(0, page1Based - 1), rx: 0, ry: 0 };
    return;
  }
  const index = clamp(Math.floor(page1Based) - 1, 0, state.layout.pages.length - 1);
  const box = state.layout.pages[index];
  if (!box) return;
  const pageSize = state.doc.pages[index];
  const scale = pageSize && pageSize[0] > 0 ? box.width / pageSize[0] : state.zoom;
  const ch = state.ch || state.els.scroll.clientHeight || 600;
  const offset = yPt > 0 ? ch * 0.22 : index > 0 ? PDV.GAP : PDV.TOP;
  const maxTop = Math.max(0, state.layout.totalHeight - ch);
  state.els.scroll.scrollTop = clamp(box.top + yPt * scale - offset, 0, maxTop);
  syncPages(state);
}

export function retonePages(state: PdfViewState): void {
  for (const rec of state.parked.values()) freePage(rec);
  state.parked.clear();
  for (const rec of state.pages.values()) {
    renderPageMarks(state, rec);
    const box = state.layout.pages[rec.i];
    const st = state.els.scroll.scrollTop;
    const vis = box ? box.top < st + state.ch && box.top + box.height > st : false;
    requestPageTiles(state, rec, vis);
  }
}

export function clearAllPages(state: PdfViewState): void {
  for (const rec of state.pages.values()) freePage(rec);
  state.pages.clear();
  for (const rec of state.parked.values()) freePage(rec);
  state.parked.clear();
}
