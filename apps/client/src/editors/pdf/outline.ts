// I tre riquadri del PDF nel margine destro: Indice, Annotazioni, Proprietà del documento (T15).
// Portati da `PLAN-ui/src/margin.js` (righe 21–23, 139–151) e `PLAN-ui/src/pdf-view.js` (righe 563–568).
import { onLanguage, t, type Key } from "../../i18n/strings";
import { usePenCaseIcons } from "../../kit/pen-case/icons";
import { iconEl } from "../../ui/icons";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import type { SurfacePanel, SurfacePanels } from "../core/registry";
import { outlineRows, PDF_OUTLINE_LIMIT, type PdfOutlineRow } from "../media/pdf-engine";
import { box, type PdfMark, type PdfMarkKind } from "./annotations";
import { goToPage } from "./pages";
import type { PdfViewState } from "./state";

export const PDF_OUTLINE_PANEL_ID = "pdf.outline";
export const PDF_NOTES_PANEL_ID = "pdf.notes";
export const PDF_INFO_PANEL_ID = "pdf.info";

const PDF_ANN: Readonly<Record<PdfMarkKind, readonly [icon: string, key: Key]>> = {
  pen: ["nib", "pdf.ann.pen"],
  hi: ["highlighter", "pdf.ann.hi"],
  rect: ["rect", "pdf.ann.rect"],
  ellipse: ["ellipse", "pdf.ann.ellipse"],
  line: ["line", "pdf.ann.line"],
  arrow: ["arrow-up-right", "pdf.ann.arrow"],
  cover: ["cover", "pdf.ann.cover"],
  note: ["sticky", "pdf.ann.note"],
};

function mm(pt: number): number {
  return Math.round((pt * 25.4) / 72);
}

function folderOf(documentId: string): string {
  const slash = documentId.lastIndexOf("/");
  if (slash <= 0) return t("pdf.box.info.vault");
  return documentId.slice(0, slash).split("/").filter(Boolean).join(" / ") || t("pdf.box.info.vault");
}

function setBoxCount(host: HTMLElement, count: number | null): void {
  const badge = host.closest(".box")?.querySelector<HTMLElement>(":scope > .box-h > .box-n");
  if (badge) badge.textContent = count && count > 0 ? String(count) : "";
}

function renderEmpty(host: HTMLElement, title: string, help: string): void {
  const wrap = document.createElement("div");
  wrap.className = "pdv-box-empty";
  const b = document.createElement("b");
  b.textContent = title;
  const p = document.createElement("span");
  p.textContent = help;
  wrap.append(b, p);
  host.replaceChildren(wrap);
}

export function activeOutlineIndex(rows: readonly PdfOutlineRow[], currentPage1Based: number): number {
  // Un indice può non seguire l'ordine delle pagine: vale la voce più vicina
  // sopra la pagina corrente, non l'ultima prima di un salto in avanti.
  let active = -1;
  for (let i = 0; i < rows.length; i++) {
    const page = rows[i]!.page;
    if (page <= currentPage1Based && (active < 0 || page >= rows[active]!.page)) active = i;
  }
  return active;
}

export function formatPdfDimensions(wPt: number, hPt: number): string {
  const wMm = mm(wPt);
  const hMm = mm(hPt);
  const isA4 = Math.abs(wMm - 210) < 2 && Math.abs(hMm - 297) < 2;
  return `${wMm} × ${hMm} mm${isA4 ? " · A4" : ""}`;
}

export interface PdfPanelsSource {
  readonly getState: () => PdfViewState | null;
  readonly onReady: (listener: () => void) => () => void;
}

/// Costruisce i tre riquadri del PDF per il margine (`EditorSurface.panels`).
/// Se il margine è chiuso (`mount` non chiamato), non costruisce alcun DOM.
export function createPdfPanels(source: PdfPanelsSource, life: Lifetime): SurfacePanels {
  life.add(usePenCaseIcons());
  const listListeners = new Set<() => void>();
  const showListeners = new Set<(id: string) => void>();

  const attachViewEvents = (
    boxLife: Lifetime,
    events: readonly ("state" | "page" | "ann")[],
    redraw: () => void,
  ): void => {
    let viewStops: (() => void)[] = [];
    const bind = (): void => {
      for (const stop of viewStops) stop();
      viewStops = [];
      const st = source.getState();
      if (st) {
        for (const ev of events) {
          viewStops.push(st.onEvent(ev, redraw));
        }
      }
      redraw();
    };
    boxLife.add(source.onReady(bind));
    boxLife.add(onLanguage(redraw));
    boxLife.add(() => {
      for (const stop of viewStops) stop();
      viewStops = [];
    });
    bind();
  };

  const outlinePanel: SurfacePanel = {
    id: PDF_OUTLINE_PANEL_ID,
    title: () => t("pdf.box.outline"),
    icon: "outline",
    mount(host) {
      const boxLife = openLifetime();
      let rows: PdfOutlineRow[] = [];
      let loadedKey = "";
      let reading = false;
      let reqGen = 0;

      const syncActive = (): void => {
        const st = source.getState();
        if (!st || rows.length === 0) return;
        const active = activeOutlineIndex(rows, st.cur + 1);
        const btns = host.querySelectorAll<HTMLElement>(".pdv-box-row");
        btns.forEach((btn, idx) => {
          if (idx === active) btn.setAttribute("aria-current", "true");
          else btn.removeAttribute("aria-current");
        });
      };

      const paint = (): void => {
        const st = source.getState();
        if (!st || st.doc.state === "loading") {
          setBoxCount(host, null);
          renderEmpty(host, t("pdf.box.loading"), t("pdf.box.loading.outline_help"));
          return;
        }
        if (st.doc.state !== "ready") {
          setBoxCount(host, null);
          renderEmpty(host, t("pdf.box.failed"), t("pdf.box.failed.outline_help"));
          return;
        }
        const key = `${st.doc.key}|${st.doc.pageCount}`;
        if (key !== loadedKey) {
          loadedKey = key;
          reading = true;
          const gen = ++reqGen;
          void st.doc.outline().then((items) => {
            if (boxLife.closed || gen !== reqGen) return;
            reading = false;
            const total = st.doc.pageCount;
            rows = outlineRows(items)
              .filter((r) => r.page >= 1 && r.page <= total)
              .slice(0, PDF_OUTLINE_LIMIT);
            paintRows(st);
          });
        }
        paintRows(st);
      };

      const paintRows = (st: PdfViewState): void => {
        if (rows.length === 0) {
          setBoxCount(host, null);
          // Finché l'indice si legge non si può dire che non c'è.
          if (reading) {
            renderEmpty(host, t("pdf.box.loading"), t("pdf.box.loading.outline_help"));
            return;
          }
          renderEmpty(host, t("pdf.box.outline.empty"), t("pdf.box.loading.outline_help"));
          return;
        }
        setBoxCount(host, rows.length);
        const list = document.createElement("div");
        list.className = "pdv-box-list";
        const active = activeOutlineIndex(rows, st.cur + 1);
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i]!;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "pdv-box-row";
          btn.dataset.depth = String(Math.min(3, row.depth));
          if (i === active) btn.setAttribute("aria-current", "true");
          const name = document.createElement("span");
          name.className = "pdv-box-name";
          name.textContent = row.title;
          const num = document.createElement("span");
          num.className = "pdv-box-val";
          num.textContent = String(row.page);
          btn.append(name, num);
          btn.addEventListener("click", () => goToPage(st, row.page));
          list.append(btn);
        }
        host.replaceChildren(list);
      };

      let viewStops: (() => void)[] = [];
      const bind = (): void => {
        for (const stop of viewStops) stop();
        viewStops = [];
        const st = source.getState();
        if (st) {
          viewStops.push(st.onEvent("state", () => {
            loadedKey = "";
            paint();
          }));
          viewStops.push(st.onEvent("page", syncActive));
        }
        paint();
      };
      boxLife.add(source.onReady(bind));
      boxLife.add(onLanguage(paint));
      boxLife.add(() => {
        for (const stop of viewStops) stop();
        viewStops = [];
      });
      bind();

      return () => {
        boxLife.close();
        host.replaceChildren();
      };
    },
  };

  const notesPanel: SurfacePanel = {
    id: PDF_NOTES_PANEL_ID,
    title: () => t("pdf.box.notes"),
    icon: "highlighter",
    mount(host) {
      const boxLife = openLifetime();

      const paint = (): void => {
        const st = source.getState();
        if (!st || st.doc.state === "loading") {
          setBoxCount(host, null);
          renderEmpty(host, t("pdf.box.loading"), t("pdf.box.loading.help"));
          return;
        }
        if (st.doc.state !== "ready") {
          setBoxCount(host, null);
          renderEmpty(host, t("pdf.box.failed"), t("pdf.box.loading.help"));
          return;
        }
        const store = st.annotations?.store ?? null;
        const grouped: { page: number; items: readonly PdfMark[] }[] = [];
        let total = 0;
        if (store) {
          for (let p = 1; p <= st.doc.pageCount; p++) {
            const items = store.items(p);
            if (items.length > 0) {
              grouped.push({ page: p, items });
              total += items.length;
            }
          }
        }
        setBoxCount(host, total > 0 ? total : null);
        if (total === 0) {
          renderEmpty(host, t("pdf.box.notes.empty"), t("pdf.box.notes.empty_help"));
          return;
        }
        const list = document.createElement("div");
        list.className = "pdv-box-list";
        for (const group of grouped) {
          const sub = document.createElement("div");
          sub.className = "pdv-box-sub";
          const label = document.createElement("span");
          label.textContent = t("media.pdf.page_number", { page: group.page });
          const count = document.createElement("span");
          count.textContent = String(group.items.length);
          sub.append(label, count);
          list.append(sub);

          for (const it of group.items) {
            const [iconName, labelKey] = PDF_ANN[it.k] ?? (["pencil", "pdf.ann.pen"] as const);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "pdv-box-row";
            const svg = iconEl(iconName);
            if (svg) btn.append(svg);
            const name = document.createElement("span");
            name.className = "pdv-box-name";
            name.textContent = it.k === "note" && it.text ? it.text : t(labelKey);
            btn.append(name);
            const yPt = Math.round(box(it)[1]);
            btn.addEventListener("click", () => goToPage(st, group.page, yPt));
            list.append(btn);
          }
        }
        host.replaceChildren(list);
      };

      attachViewEvents(boxLife, ["state", "ann"], paint);
      return () => {
        boxLife.close();
        host.replaceChildren();
      };
    },
  };

  const infoPanel: SurfacePanel = {
    id: PDF_INFO_PANEL_ID,
    title: () => t("pdf.box.info"),
    icon: "properties",
    mount(host) {
      const boxLife = openLifetime();

      const paint = (): void => {
        const st = source.getState();
        setBoxCount(host, null);
        if (!st || st.doc.state === "loading") {
          renderEmpty(host, t("pdf.box.loading"), t("pdf.box.loading.help"));
          return;
        }
        if (st.doc.state !== "ready") {
          renderEmpty(host, t("pdf.box.failed"), t("pdf.box.loading.help"));
          return;
        }
        const [wPt, hPt] = st.doc.pages[0] ?? [595, 842];
        const annCount = st.annotations?.store.count() ?? 0;
        const rows: readonly [string, string][] = [
          [t("pdf.box.info.pages"), String(st.doc.pageCount)],
          [t("pdf.box.info.format"), formatPdfDimensions(wPt, hPt)],
          [t("pdf.box.info.annotations"), String(annCount)],
          [t("pdf.box.info.file"), st.title],
          [t("pdf.box.info.folder"), folderOf(st.documentId)],
        ];
        const list = document.createElement("div");
        list.className = "pdv-box-list";
        for (const [k, val] of rows) {
          const row = document.createElement("div");
          row.className = "pdv-box-kv";
          const name = document.createElement("span");
          name.className = "pdv-box-name";
          name.textContent = k;
          const value = document.createElement("span");
          value.className = "pdv-box-val";
          value.textContent = val;
          row.append(name, value);
          list.append(row);
        }
        host.replaceChildren(list);
      };

      attachViewEvents(boxLife, ["state", "ann"], paint);
      return () => {
        boxLife.close();
        host.replaceChildren();
      };
    },
  };

  const all: readonly SurfacePanel[] = [outlinePanel, notesPanel, infoPanel];

  life.add(() => {
    listListeners.clear();
    showListeners.clear();
  });

  return {
    list: () => all,
    subscribe(listener) {
      listListeners.add(listener);
      return () => listListeners.delete(listener);
    },
    onShow(listener) {
      showListeners.add(listener);
      return () => showListeners.delete(listener);
    },
    covers: ["outline", "footnotes", "properties"],
  };
}

/// Hook chiamato dal montaggio della vista (`view.ts`): i riquadri sono esposti da
/// `createPdfPanels` sulla superficie (`surface.ts`), così la vista resta leggera.
export function wireOutline(_state: PdfViewState, _life: Lifetime): void {}
