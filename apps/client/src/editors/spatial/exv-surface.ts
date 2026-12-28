// La superficie dei disegni di Excalidraw (`.excalidraw.md`), come `.exv` del
// simulatore (`obs-exv.js`): la barra col file accanto e lo zoom, la tela col
// disegno della scena, l'avviso quando il file non si legge e il modo
// Sorgente col file com'è.
//
// Il file è del documento: la superficie lo legge (`exvParse`) e lo disegna
// (`exvParts`), e scrive soltanto ciò che la persona batte nella Sorgente,
// così com'è. Aprire un disegno non cambia nemmeno un byte.
//
// Con un `ExvSurfaceHost` (gli strumenti di Modifica) monta anche la barra
// fluttuante, l'astuccio e i tasti degli strumenti; senza, è la vista che si
// guarda e il file che si scrive.

import { computePopoverPlacement, type RectBox } from "../../kit/floating-bar/collision";
import { ensureFloatingBarIcons, floatingBarIcon } from "../../kit/floating-bar/icons";
import { floatingBarHub } from "../../kit/floating-bar/store";
import type { FloatingBarController } from "../../kit/floating-bar/types";
import { plural, t } from "../../i18n/strings";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { showContextMenu, type MenuItem, type MenuPoint } from "../../ui/menu";
import { notify } from "../../ui/notify";
import { isAllowedLink } from "../../ui/sanitize";
import { openWebLink } from "../../ui/web-viewer";
import { pdfPaperNight, onPaperChange, PDV_NIGHT } from "../pdf/paper";
import { EXV_FAMILY, EXV_PROFILE } from "../core/component-surfaces";
import { openHintSource } from "../core/hints";
import type { EditorSurface, SurfaceMountContext, SurfaceStatusItem } from "../core/registry";
import { lineFeeds, operationFromText, type EditorChange } from "../core/text-operation";
import { createExvEditor, type ExvEditor } from "./exv-edit";
import { createExvSide, type ExvSide } from "./exv-side";
import { computeExvRoomBounds, resolveExvShortcut, type ExvSurfaceHost } from "./exv-host";
import { col, exvAway, exvBounds, exvParts, type ExvLabels } from "./exv-render";
import { exvParse, type ExvCodec, type ExvElement, type ExvFile } from "./exv-scene";
import type { Pt } from "./exv-render";
import { moveTyped, textOffset, type MovedText } from "./exv-source-move";
import { mountExvFloatingBar } from "./floating-bar-exv";
import { exvHints } from "./hints";
import { saveExcalidrawStroke, watchExcalidrawStroke, currentExcalidrawStroke, type ExcalidrawStroke } from "./excalidraw-stroke";
import { EXV_MODES } from "./modes";

export { EXV_FAMILY, EXV_PROFILE };

/** I passi dello zoom, come `EXV_STEPS` del simulatore. */
const STEPS = [10, 25, 33, 50, 67, 75, 100, 125, 150, 200, 300, 400, 600, 800, 1200, 1600, 2400, 3000];
const ZMIN = 0.1;
const ZMAX = 30;
/** Il margine della tela attorno al disegno adattato (`EXV.PAD`). */
const PAD = 28;
/** Quanto aspetta la Sorgente prima di scrivere (`obs-exv.js:74`). */
const SOURCE_PAUSE = 500;

export interface ExvSurfaceOptions {
  /** Ciò che la persona ha scritto nella Sorgente: il file intero, con l'operazione. */
  readonly onChange?: (change: EditorChange) => void;
  /** Chiede un'altra modalità per il riquadro («Apri il sorgente»). */
  readonly requestMode?: (mode: string) => void;
  /** La compressione LZ della scena; senza, un file compresso non si disegna. */
  readonly codec?: ExvCodec;
  /**
   * Il clic su un collegamento `[[nota]]` di un elemento: apre la nota (a lato
   * con Ctrl), o la crea se non c'è, come un wikilink di una nota.
   */
  readonly openWikilink?: (page: string, beside: boolean) => void | Promise<void>;
  /** Se la nota di un collegamento c'è: senza, ogni collegamento si apre. */
  readonly wikilinkExists?: (page: string) => Promise<boolean>;
  /**
   * La Modifica: senza un `host` dato da fuori, la superficie monta i suoi
   * strumenti (`exv-edit.ts`) e offre la modalità Modifica.
   */
  readonly edit?: boolean;
}

/** Le forme chiuse, come `EXV_BOX` del simulatore. */
const BOXES = new Set(["rectangle", "diamond", "ellipse"]);
/** Il nome di pagina di un collegamento `[[nota|alias#sezione]]`, o `null`. */
const WIKI = /^\[\[([^\]|#]+)/;

/** Le parole della riga per la scena, come `exWords` del simulatore. */
export function exvWords(elements: readonly ExvElement[]): string {
  const live = elements.filter((e) => !e.isDeleted);
  const count = (test: (e: ExvElement) => boolean): number => live.filter(test).length;
  const parts: Array<[number, "shape" | "line" | "stroke" | "text"]> = [
    [count((e) => BOXES.has(e.type)), "shape"],
    [count((e) => e.type === "arrow" || e.type === "line"), "line"],
    [count((e) => e.type === "freedraw"), "stroke"],
    [count((e) => e.type === "text"), "text"],
  ];
  const said = parts
    .filter(([n]) => n > 0)
    .map(([n, kind]) => plural(n, `exv.words.${kind}.one`, `exv.words.${kind}.other`));
  return said.length > 0 ? said.join(" · ") : t("exv.words.empty");
}

const escapeText = (value: string): string => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (value: string): string => escapeText(value).replace(/"/g, "&quot;");

function toRectBox(rect: DOMRect): RectBox {
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
}

const clampZoom = (z: number): number => Math.min(ZMAX, Math.max(ZMIN, z));
const round2 = (x: number): number => Math.round(x * 100) / 100;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

export function mountExvSurface(
  context: SurfaceMountContext,
  host: ExvSurfaceHost | null = null,
  options: ExvSurfaceOptions = {},
): EditorSurface {
  ensureFloatingBarIcons();
  const life = openLifetime();
  const compact = context.compact === true || host?.isCard === true;
  const key = `exv-${context.paneId.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  const name = context.documentId.split("/").pop() ?? context.documentId;

  const root = el("div", compact ? "exv exv-card" : "exv");
  root.tabIndex = -1;
  root.dataset.mode = "read";

  const bar = el("div", "gbar exv-bar");
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", t("exv.bar"));

  const button = (what: string, label: string, figure: string | null, extra = ""): HTMLButtonElement => {
    const b = el("button", `gb${extra}`);
    b.type = "button";
    b.dataset.exvB = what;
    b.setAttribute("aria-label", label);
    b.dataset.tip = label;
    if (figure) b.innerHTML = floatingBarIcon(figure);
    return b;
  };
  const splitBtn = button("split", t("exv.split"), "code", " svv-split");
  splitBtn.setAttribute("aria-pressed", "false");
  splitBtn.setAttribute("aria-keyshortcuts", "Control+U");
  const splitSep = el("i", "gsep svv-split");
  const what = el("span", "svv-what");
  what.setAttribute("aria-live", "polite");
  const grow = el("span", "grow");
  const cam = el("span", "svv-cam");
  const zoomOut = button("out", t("barra.svg.cam.out"), "min");
  const zoomLabel = button("zoom", t("barra.svg.cam.zoom"), null, " pdv-zoom");
  zoomLabel.textContent = "100%";
  zoomLabel.setAttribute("aria-haspopup", "dialog");
  zoomLabel.setAttribute("aria-expanded", "false");
  const zoomIn = button("in", t("barra.svg.cam.in"), "plus");
  const fitBtn = button("fit", t("barra.svg.cam.fit"), "fit");
  fitBtn.setAttribute("aria-keyshortcuts", "Shift+1");
  cam.append(zoomOut, zoomLabel, zoomIn, el("i", "gsep"), fitBtn);
  bar.append(...(compact ? [] : [splitBtn, splitSep]), what, grow, cam);

  const body = el("div", "exv-body");
  const stage = el("div", "exv-stage");
  stage.tabIndex = 0;
  stage.setAttribute("role", "group");
  stage.setAttribute("aria-roledescription", t("exv.stage"));
  stage.setAttribute("aria-label", name);
  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("class", "exv-svg");
  svg.setAttribute("aria-hidden", "true");
  // I collegamenti degli elementi, sopra il disegno e alla misura dello
  // schermo (`.svv-ov.exv-ov` del simulatore): un tondo che non scala.
  const ov = document.createElementNS(svgNs, "svg");
  ov.setAttribute("class", "svv-ov exv-ov");
  // La scelta, la banda e i punti sotto; i tondi dei collegamenti sopra.
  const selG = document.createElementNS(svgNs, "g");
  const lkG = document.createElementNS(svgNs, "g");
  ov.append(selG, lkG);
  const note = el("div", "svv-msg");
  note.setAttribute("role", "status");
  note.hidden = true;
  stage.append(svg, ov, note);

  const split = el("div", "svs exv-src");
  const scroll = el("div", "exv-scroll");
  const pre = el("pre", "exv-pre");
  pre.spellcheck = false;
  pre.setAttribute("role", "textbox");
  pre.setAttribute("aria-multiline", "true");
  pre.setAttribute("aria-label", t("exv.source"));
  scroll.append(pre);
  split.append(scroll);

  const dock = el("div", "pdk exv-dock");
  const stylePop = el("div", "pdk-pop exv-style-pop");
  stylePop.hidden = true;

  body.append(stage, ...(compact ? [] : [split]), dock, stylePop);
  root.append(bar, body);
  context.parent.replaceChildren(root);

  const labels: ExvLabels = { frame: t("exv.frame"), image: t("exv.image"), embed: t("exv.embed") };

  let mode = "read";
  let readOnly = false;
  let ownSplit = false;
  let sourceText = "";
  let file: ExvFile | null = null;
  let parsedText: string | null = null;
  let z = 1;
  let ox = 0;
  let oy = 0;
  let fitting = true;
  let cw = 0;
  let ch = 0;
  let pending: ReturnType<typeof setTimeout> | null = null;
  // Il testo da cui è partita la Sorgente: ciò che ha di diverso lo si è battuto.
  let sourceBase = "";
  let composing = false;
  // Perché ciò che si è battuto nella Sorgente è rimasto lì: insieme al testo
  // arrivato da fuori non darebbe più un disegno che si legge.
  let stuck: string | null = null;
  let stuckSaid = false;
  const sourceOpen = (): boolean => pending !== null || stuck !== null;
  let fb: FloatingBarController | null = null;
  let destroyed = false;
  let sayTimer: ReturnType<typeof setTimeout> | null = null;
  // Ciò che l'occhio dei Livelli nasconde alla vista: il file non cambia.
  const hidden = new Set<string>();
  // Design, Livelli e Cronologia nell'ispettore (`exv-side.ts`), se si disegna.
  let side: ExvSide | null = null;
  const flash = (message: string): void => {
    what.textContent = message;
    if (sayTimer !== null) clearTimeout(sayTimer);
    sayTimer = setTimeout(sayWhat, 2400);
  };

  // Il tratto (`draw.excalidraw-stroke`, nel simulatore `ob.exstyle`): a mano o
  // pulito, solo per guardare. Lo cambiano le Impostazioni e il riquadro dello zoom.
  let stroke: ExcalidrawStroke = currentExcalidrawStroke();
  // La Modifica (`exv-edit.ts`): i gesti cambiano gli elementi sul posto e,
  // al rilascio, il file si riscrive e va al documento come un'operazione.
  // Ciò che il documento non ha ancora — la Sorgente prima della sua pausa, il
  // testo che si batte sulla tela — si dice a chi tiene le bozze e le chiusure.
  const pendingListeners = new Set<(on: boolean) => void>();
  const tellPending = (now: boolean): void => {
    const on = now || stuck !== null || (editor?.stuck() ?? null) !== null;
    for (const listener of [...pendingListeners]) listener(on);
  };
  const editor: ExvEditor | null = host || !options.edit ? null : createExvEditor({
    held: tellPending,
    file: () => file,
    text: () => sourceText,
    write: (next, origin) => {
      const before = sourceText;
      sourceText = next;
      load(next);
      sourceSync();
      options.onChange?.({ text: next, operation: operationFromText(lineFeeds(before), lineFeeds(next)), origin });
    },
    reload: () => {
      parsedText = null;
      load(sourceText);
    },
    repaint: () => paint(),
    overlay: () => overlay(),
    world: (clientX, clientY): Pt => {
      const r = stage.getBoundingClientRect();
      return [(clientX - r.left - ox) / z, (clientY - r.top - oy) / z];
    },
    screen: (p): Pt => [ox + p[0] * z, oy + p[1] * z],
    scale: () => z,
    setZoom: (value) => (value === "fit" ? fit() : zoomTo(value)),
    mode: () => mode as "draw" | "read" | "source",
    writable: () => !readOnly,
    splitOpen: () => !compact && mode !== "source" && ownSplit,
    toggleSplit: () => {
      if (compact || mode === "source") return;
      ownSplit = !ownSplit;
      syncSplit();
    },
    say: flash,
    warn: (message) => {
      flash(message);
      // In Modifica gli attrezzi prendono il posto delle parole della barra.
      if (fb && mode === "draw") notify(message, "guasto");
    },
    hidden: () => hidden,
    hand: () => stroke === "hand",
    stage,
    ...(options.codec ? { codec: options.codec } : {}),
  }, { isCard: compact });
  if (editor) host = editor.host;
  const sayWhat = (): void => {
    if (sayTimer !== null) clearTimeout(sayTimer);
    sayTimer = null;
    const next = editor?.what() ?? "";
    if (what.textContent !== next) what.textContent = next;
  };
  life.add(() => {
    if (sayTimer !== null) clearTimeout(sayTimer);
  });
  let drawnSel = "";
  const overlay = (): void => {
    const html = editor ? editor.overlayHtml() : "";
    if (html === drawnSel) return;
    drawnSel = html;
    selG.innerHTML = html;
  };

  const splitOpen = (): boolean => !compact && mode !== "source" && (host ? host.splitOpen() : ownSplit);

  // ——— la carta: il fondo della scena, o la carta scura dei PDF ———
  const paper = (): void => {
    const night = pdfPaperNight();
    root.dataset.paper = night ? "notte" : "giorno";
    const scene = file?.ok ? file.scene : null;
    const app = scene && typeof scene["appState"] === "object" && scene["appState"] !== null ? (scene["appState"] as Record<string, unknown>) : null;
    const day = col(app?.["viewBackgroundColor"], "#ffffff");
    root.style.setProperty("--exv-paper", night ? `rgb(${PDV_NIGHT.paper.join(" ")})` : day);
  };

  // ——— la camera: mondo → schermo è ox + x·z ———
  const apply = (): void => {
    const g = svg.querySelector(".exv-cam");
    g?.setAttribute("transform", `translate(${round2(ox)} ${round2(oy)}) scale(${z})`);
    const label = `${Math.round(z * 100)}%`;
    if (zoomLabel.textContent !== label) zoomLabel.textContent = label;
    links();
    overlay();
    editor?.reposition();
  };
  const fitCamera = (): void => {
    const bounds = file?.ok ? exvBounds(file.scene.elements.filter((e) => !e.isDeleted && !exvAway(e, hidden))) : null;
    const w = Math.max(40, cw - 2 * PAD);
    const h = Math.max(40, ch - 2 * PAD);
    if (!bounds || !cw || !ch) {
      z = 1;
      ox = PAD;
      oy = PAD;
      return;
    }
    const pad = 12;
    const bx = bounds[0] - pad;
    const by = bounds[1] - pad;
    const bw = Math.max(bounds[2] - bounds[0] + 2 * pad, 1);
    const bh = Math.max(bounds[3] - bounds[1] + 2 * pad, 1);
    z = clampZoom(Math.min(w / bw, h / bh, 1));
    ox = PAD + (w - bw * z) / 2 - bx * z;
    oy = PAD + (h - bh * z) / 2 - by * z;
  };
  const fit = (): void => {
    fitting = true;
    fitCamera();
    apply();
  };
  // Maiusc 2: la scelta riempie la tela, al più al 400% (`exvFrameSel`).
  const frameSel = (): void => {
    const B = editor?.selectionBounds();
    if (!B || !cw || !ch) return;
    const pad = Math.max(B[2] - B[0], B[3] - B[1]) * 0.08 + 4 / z;
    const bw = Math.max(B[2] - B[0] + 2 * pad, 1);
    const bh = Math.max(B[3] - B[1] + 2 * pad, 1);
    const w = Math.max(40, cw - 2 * PAD);
    const h = Math.max(40, ch - 2 * PAD);
    fitting = false;
    z = clampZoom(Math.min(w / bw, h / bh, 4));
    ox = cw / 2 - ((B[0] + B[2]) / 2) * z;
    oy = ch / 2 - ((B[1] + B[3]) / 2) * z;
    apply();
  };
  const zoomTo = (next: number, sx = cw / 2, sy = ch / 2): void => {
    const target = clampZoom(next);
    const k = target / z;
    fitting = false;
    ox = sx - (sx - ox) * k;
    oy = sy - (sy - oy) * k;
    z = target;
    apply();
  };
  const zoomStep = (dir: 1 | -1): void => {
    const pct = z * 100;
    const next = dir > 0 ? STEPS.find((s) => s > pct + 0.5) : [...STEPS].reverse().find((s) => s < pct - 0.5);
    if (next !== undefined) zoomTo(next / 100);
  };
  let sizing = 0;
  const sized = (): void => {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h) return;
    const first = !cw;
    const cx = first ? 0 : (cw / 2 - ox) / z;
    const cy = first ? 0 : (ch / 2 - oy) / z;
    cw = w;
    ch = h;
    if (first || fitting) fitCamera();
    else {
      ox = w / 2 - cx * z;
      oy = h / 2 - cy * z;
    }
    apply();
  };

  // ——— i collegamenti: `[[nota]]` apre o crea, un indirizzo web si apre fuori ———
  const known = new Map<string, boolean>();
  const exists = (page: string): boolean => {
    const key = page.trim().toLowerCase();
    const seen = known.get(key);
    if (seen !== undefined) return seen;
    if (!options.wikilinkExists) return true;
    known.set(key, true);
    void options.wikilinkExists(page.trim()).then((found) => {
      if (destroyed || found) return;
      known.set(key, false);
      links();
    }, () => undefined);
    return true;
  };
  let drawnLinks = "";
  const links = (): void => {
    const f = (n: number): number => Math.round(n * 10) / 10;
    const out: string[] = [];
    if (file?.ok && cw && ch) {
      for (const e of file.scene.elements) {
        const link = typeof e.link === "string" ? e.link.trim() : "";
        if (e.isDeleted || !link || exvAway(e, hidden)) continue;
        const b = exvBounds([e]);
        if (!b) continue;
        const X = ox + b[2] * z;
        const Y = oy + b[1] * z;
        if (X < -12 || Y < -12 || X > cw + 12 || Y > ch + 12) continue;
        const ring = `<circle cx="${f(X)}" cy="${f(Y)}" r="10"/>`;
        const arrow = `<path d="M${f(X - 3.5)} ${f(Y + 3.5)}l7-7m-4.5 0h4.5v4.5" fill="none"/>`;
        const id = escapeAttr(e.id);
        const page = WIKI.exec(link)?.[1]?.trim();
        if (page) {
          const name = escapeText(page);
          out.push(exists(page)
            ? `<g class="exv-lk" data-exv-go="${escapeAttr(page)}" data-k="${id}" role="link" tabindex="0" aria-label="${escapeAttr(t("exv.link.open", { name: page }))}"><title>${name}</title>${ring}${arrow}</g>`
            : `<g class="exv-lk ob-miss" data-exv-go="${escapeAttr(page)}" data-k="${id}" role="button" tabindex="0" aria-label="${escapeAttr(t("exv.link.create", { name: page }))}"><title>${escapeText(t("exv.link.missing", { name: page }))}</title>${ring}<path d="M${f(X)} ${f(Y - 4.5)}v9m-4.5-4.5h9" fill="none"/></g>`);
        } else if (/^https?:\/\//i.test(link) && isAllowedLink(link)) {
          out.push(`<g class="exv-lk" data-exv-web="${escapeAttr(link)}" data-k="${id}" role="link" tabindex="0" aria-label="${escapeAttr(t("exv.link.web", { url: link }))}"><title>${escapeText(link)}</title>${ring}${arrow}</g>`);
        }
      }
    }
    const html = out.join("");
    if (html === drawnLinks) return;
    drawnLinks = html;
    const active = document.activeElement;
    const kept = active instanceof SVGElement && ov.contains(active) ? active.dataset.k : undefined;
    lkG.innerHTML = html;
    if (kept !== undefined) ov.querySelector<SVGElement>(`[data-k="${CSS.escape(kept)}"]`)?.focus({ preventScroll: true });
  };
  const follow = (badge: SVGElement, beside: boolean): void => {
    const page = badge.dataset.exvGo;
    if (page) {
      void options.openWikilink?.(page, beside);
      return;
    }
    const web = badge.dataset.exvWeb;
    if (web) openWebLink(web, false);
  };
  life.listen(ov, "click", (event: MouseEvent) => {
    const badge = (event.target as Element | null)?.closest<SVGElement>(".exv-lk");
    if (!badge) return;
    event.stopPropagation();
    follow(badge, event.ctrlKey || event.metaKey);
  });
  life.listen(ov, "keydown", (event: KeyboardEvent) => {
    const badge = (event.target as Element | null)?.closest<SVGElement>(".exv-lk");
    if (!badge || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    event.stopPropagation();
    follow(badge, event.ctrlKey || event.metaKey);
  });

  // ——— le parole della riga: che cosa c'è nel disegno ———
  const statusListeners = new Set<() => void>();
  let words = "";
  let dead = false;
  const sayWords = (): void => {
    const next = file?.ok ? exvWords(file.scene.elements) : "";
    const nextDead = file !== null && !file.ok;
    if (next === words && nextDead === dead) return;
    words = next;
    dead = nextDead;
    for (const listener of statusListeners) listener();
  };

  // ——— il disegno e l'avviso ———
  const say = (message: string): void => {
    if (!message) {
      note.hidden = true;
      note.replaceChildren();
      return;
    }
    const text = el("span", "");
    text.textContent = message;
    note.innerHTML = floatingBarIcon("warning", 14);
    note.append(text);
    if (!compact) {
      const open = el("button", "of-btn");
      open.type = "button";
      open.textContent = t("exv.dead.open");
      open.addEventListener("click", () => options.requestMode?.("source"));
      open.hidden = options.requestMode === undefined;
      note.append(open);
    }
    note.hidden = false;
  };
  const paint = (): void => {
    paper();
    if (!file || !file.ok) {
      root.toggleAttribute("data-dead", file !== null);
      svg.replaceChildren();
      if (file) say(t("exv.dead", { why: t(`exv.why.${file.why}`) }));
      links();
      sayWords();
      return;
    }
    root.removeAttribute("data-dead");
    say(file.legacy ? t("exv.legacy") : "");
    const { defs, parts } = exvParts(file.scene, { hand: stroke === "hand", key }, labels, editor?.typing() ?? null, hidden);
    const fading = editor?.fading();
    const drawn = parts.map(([id, part]) => (fading?.has(id) ? `<g class="exv-gone">${part}</g>` : part));
    svg.innerHTML = `<defs>${defs}</defs><g class="exv-cam">${drawn.join("")}</g>`;
    if (fitting) fitCamera();
    apply();
    sayWords();
    side?.refresh();
  };
  const load = (text: string): void => {
    if (text === parsedText) return;
    parsedText = text;
    file = exvParse(text, options.codec);
    paint();
    const stopped = editor?.synced() ?? null;
    sayWhat();
    if (stopped === null) return;
    flash(stopped);
    if (fb) notify(stopped, "info");
  };

  // ——— la Sorgente: il file com'è; si scrive dopo una pausa, o lasciandola ———
  // Il file cambiato altrove ci arriva subito, anche mentre si batte: ciò che non
  // si è ancora scritto passa sul testo nuovo (`exv-source-move.ts`).
  const sourceTyped = (): string => (readOnly && stuck === null ? sourceBase : (pre.textContent ?? ""));
  /** Il testo battuto sul testo nuovo; `null` se da soli si leggono e insieme no. */
  const sourceMoved = (): MovedText | null => {
    const typed = sourceTyped();
    const moved = moveTyped(sourceBase, typed, sourceText);
    if (typed === sourceBase || moved.text === sourceText || moved.text === typed || !file?.ok) return moved;
    const reads = (text: string): boolean => exvParse(text, options.codec).ok;
    return reads(moved.text) || !reads(typed) ? moved : null;
  };
  /** `false` se il testo battuto non può passare: resta nella Sorgente, sul testo da cui è partito. */
  const sourceMove = (): boolean => {
    const focused = document.activeElement === pre;
    const untouched = sourceTyped() === sourceBase;
    if (readOnly && !untouched) return false;
    const moved = untouched && !focused ? null : sourceMoved();
    if (!moved && !untouched) return false;
    sourceBase = sourceText;
    stuckSaid = false;
    if (stuck !== null) {
      stuck = null;
      if (moved && moved.text !== sourceText) sourceLater();
      else tellPending(pending !== null);
    }
    const text = moved ? moved.text : sourceText;
    if (pre.textContent === text) return true;
    const s = focused && moved ? document.getSelection() : null;
    const from = s && textOffset(pre, s.anchorNode, s.anchorOffset);
    const to = s && textOffset(pre, s.focusNode, s.focusOffset);
    const top = scroll.scrollTop;
    pre.textContent = text;
    scroll.scrollTop = top;
    const node = pre.firstChild;
    if (s && moved && node && from !== null && to !== null) s.setBaseAndExtent(node, moved.at(from), node, moved.at(to));
    return true;
  };
  const sourceSync = (): void => {
    if (!splitOpen() && mode !== "source" && !sourceOpen()) return;
    // Sotto una composizione il testo non si tocca: passa quando finisce.
    if (!composing) sourceMove();
    pre.contentEditable = readOnly || mode === "read" ? "false" : "plaintext-only";
  };
  const commitSource = (): void => {
    if (pending !== null) clearTimeout(pending);
    pending = null;
    if (!readOnly && sourceBase !== sourceText && !sourceMove()) {
      stuck = t("document.held_refused");
      tellPending(true);
      if (stuckSaid) return;
      stuckSaid = true;
      const message = t("document.held_exit", { reason: stuck });
      flash(message);
      if (fb) notify(message, "guasto");
      return;
    }
    // Ciò che era fermo ed è passato si scrive ora, non dopo un'altra pausa.
    if (pending !== null) clearTimeout(pending);
    pending = null;
    tellPending(false);
    if (readOnly) return;
    const next = pre.textContent ?? "";
    if (next === sourceText) return;
    const before = sourceText;
    sourceText = next;
    sourceBase = next;
    load(next);
    options.onChange?.({ text: next, operation: operationFromText(lineFeeds(before), lineFeeds(next)), origin: "input" });
  };
  const sourceLater = (): void => {
    if (pending !== null) clearTimeout(pending);
    pending = setTimeout(() => {
      if (!composing || sourceBase === sourceText) commitSource();
    }, SOURCE_PAUSE);
  };
  life.listen(pre, "input", () => {
    stuck = null;
    sourceLater();
    tellPending(true);
  });
  const composed = (): void => {
    composing = false;
    if (sourceBase === sourceText) return;
    sourceSync();
    if (pending !== null) sourceLater();
  };
  life.listen(pre, "compositionstart", () => {
    composing = true;
  });
  life.listen(pre, "compositionend", composed);
  life.listen(pre, "blur", () => {
    composed();
    if (pending !== null) commitSource();
  });
  life.listen(pre, "keydown", (event: KeyboardEvent) => {
    if (event.key === "Escape" && stuck !== null) {
      event.preventDefault();
      event.stopPropagation();
      pre.textContent = sourceBase;
      sourceMove();
      return;
    }
    if (event.key !== "Tab" || event.ctrlKey || event.metaKey || event.altKey || pre.contentEditable === "false") return;
    event.preventDefault();
    document.execCommand("insertText", false, "\t");
  });
  life.add(() => {
    if (pending !== null) clearTimeout(pending);
  });

  // ——— la barra, lo zoom e il file accanto ———
  const syncSplit = (): void => {
    const open = splitOpen();
    root.toggleAttribute("data-split", open);
    splitBtn.setAttribute("aria-pressed", String(open));
    if (open) sourceSync();
    if (fb) {
      const bounds = fb.getFreeBounds();
      const room = computeExvRoomBounds(
        toRectBox(body.getBoundingClientRect()),
        bounds,
        floatingBarHub.getDockSide(),
        open ? Math.round(split.getBoundingClientRect().width) : 0,
        compact,
        note.hidden ? 0 : note.getBoundingClientRect().height,
      );
      stage.style.setProperty("--exv-room-left", `${room.left}px`);
      stage.style.setProperty("--exv-room-top", `${room.top}px`);
      stage.style.setProperty("--exv-room-w", `${room.width}px`);
      stage.style.setProperty("--exv-room-h", `${room.height}px`);
    }
  };
  const toggleSplit = (): void => {
    if (compact || mode === "source") return;
    if (host) host.toggleSplit();
    else ownSplit = !ownSplit;
    syncSplit();
  };
  // ——— il riquadro dello zoom (`exvZoomPop`, `obs-exv.js:199-229`): adatta, inquadra la
  // scelta, misure fisse, e il tratto (a mano o pulito, solo per guardare).
  let zoomPop: HTMLElement | null = null;
  // Il clic fuori che chiude il riquadro vive quanto il riquadro.
  let zoomLife: Lifetime | null = null;
  const zoomPopOff = (): void => {
    if (!zoomPop) return;
    zoomPop.remove();
    zoomPop = null;
    zoomLife?.close();
    zoomLife = null;
    zoomLabel.setAttribute("aria-expanded", "false");
  };
  life.add(zoomPopOff);
  life.add(
    watchExcalidrawStroke((next) => {
      if (next === stroke) return;
      stroke = next;
      for (const r of zoomPop?.querySelectorAll<HTMLElement>("[data-exv-st]") ?? []) {
        r.setAttribute("aria-checked", String(r.dataset.exvSt === next));
        r.tabIndex = r.dataset.exvSt === next ? 0 : -1;
      }
      paint();
    }),
  );
  const zoomRow = (key: "fit" | "sel", figure: string, label: string, kbd: string): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pdv-zf svz-r";
    b.dataset.zm = key;
    const span = el("span", "");
    span.textContent = label;
    const k = document.createElement("kbd");
    k.textContent = kbd;
    b.innerHTML = floatingBarIcon(figure);
    b.append(span, k);
    return b;
  };
  const zoomPopOn = (fromKeyboard: boolean): void => {
    if (zoomPop) {
      zoomPopOff();
      return;
    }
    const pop = el("div", "pdv-zp svz exv-zp");
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", t("exv.zoom.label"));
    const fitRow = zoomRow("fit", "fit", t("barra.svg.cam.fit"), t("exv.zoom.fit_kbd"));
    fitRow.setAttribute("aria-pressed", String(fitting));
    const selRow = zoomRow("sel", "target", t("exv.zoom.sel"), t("exv.zoom.sel_kbd"));
    selRow.disabled = !editor?.selectionBounds();
    const presets = el("div", "pdv-zr");
    presets.setAttribute("role", "group");
    presets.setAttribute("aria-label", t("exv.zoom.presets"));
    for (const pct of [25, 50, 100, 200, 400]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pdv-zf svz-p";
      b.dataset.zto = String(pct);
      b.setAttribute("aria-pressed", String(!fitting && Math.round(z * 100) === pct));
      b.textContent = `${pct}%`;
      presets.append(b);
    }
    const strokeRow = el("div", "exv-zst");
    const strokeName = el("span", "");
    strokeName.textContent = t("exv.stroke");
    const seg = el("div", "exv-seg");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", t("exv.stroke"));
    for (const value of ["hand", "clean"] as const) {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(stroke === value));
      // Un gruppo di scelte è un solo arresto del Tab: ci si entra sulla
      // scelta fatta, e le frecce passano all'altra.
      b.tabIndex = stroke === value ? 0 : -1;
      b.dataset.exvSt = value;
      b.textContent = t(`exv.stroke.${value}`);
      seg.append(b);
    }
    strokeRow.append(strokeName, seg);
    const strokeSay = el("p", "exv-zsay");
    strokeSay.textContent = t("exv.stroke.say");
    pop.append(fitRow, selRow, el("i", "pdv-zh"), presets, el("i", "pdv-zh"), strokeRow, strokeSay);
    zoomPop = pop;
    root.append(pop);
    const a = zoomLabel.getBoundingClientRect();
    const r = root.getBoundingClientRect();
    const w = pop.offsetWidth;
    const left = Math.min(Math.max(a.left + a.width / 2 - r.left - w / 2, 8), Math.max(8, r.width - w - 8));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(a.bottom - r.top + 6)}px`;
    zoomLabel.setAttribute("aria-expanded", "true");
    pop.addEventListener("click", (event) => {
      const x = (event.target as Element | null)?.closest<HTMLButtonElement>("button");
      if (!x || x.disabled) return;
      if (x.dataset.exvSt === "hand" || x.dataset.exvSt === "clean") {
        chooseStroke(x);
        return;
      }
      if (x.dataset.zm === "fit") fit();
      else if (x.dataset.zm === "sel") frameSel();
      else if (x.dataset.zto) zoomTo(Number(x.dataset.zto) / 100);
      zoomPopOff();
      if (event.detail === 0) zoomLabel.focus({ preventScroll: true });
    });
    const chooseStroke = (x: HTMLElement): void => {
      saveExcalidrawStroke(x.dataset.exvSt === "clean" ? "clean" : "hand");
      for (const r of pop.querySelectorAll<HTMLElement>("[data-exv-st]")) {
        r.setAttribute("aria-checked", String(r === x));
        r.tabIndex = r === x ? 0 : -1;
      }
    };
    // I tasti dentro il riquadro sono suoi: non arrivano all'editor sotto,
    // che con una forma scelta la sposterebbe con le frecce o con Invio
    // entrerebbe nel suo testo.
    pop.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") {
        zoomPopOff();
        zoomLabel.focus({ preventScroll: true });
        return;
      }
      const radio = (event.target as Element | null)?.closest<HTMLElement>("[data-exv-st]");
      const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
      if (radio === null || radio === undefined || step === 0) return;
      event.preventDefault();
      const radios = [...pop.querySelectorAll<HTMLElement>("[data-exv-st]")];
      const next = radios[(radios.indexOf(radio) + step + radios.length) % radios.length]!;
      chooseStroke(next);
      next.focus({ preventScroll: true });
    });
    zoomLife = openLifetime();
    zoomLife.listen(window, "pointerdown", (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && !pop.contains(target) && !zoomLabel.contains(target)) zoomPopOff();
    }, { capture: true });
    if (fromKeyboard) (pop.querySelector<HTMLElement>('[aria-pressed="true"]') ?? pop.querySelector("button"))?.focus({ preventScroll: true });
  };
  life.listen(bar, "click", (event: MouseEvent) => {
    const target = (event.target as Element | null)?.closest<HTMLElement>("[data-exv-b]");
    switch (target?.dataset.exvB) {
      case "split": toggleSplit(); break;
      case "out": zoomStep(-1); break;
      case "in": zoomStep(1); break;
      case "zoom": zoomPopOn(event.detail === 0); break;
      case "fit": fit(); break;
    }
  });
  life.listen(stage, "wheel", (event: WheelEvent) => {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? ch : 1;
    const r = stage.getBoundingClientRect();
    if (event.ctrlKey || event.metaKey) {
      const dy = Math.min(240, Math.max(-240, event.deltaY * unit));
      zoomTo(z * Math.exp(-dy * 0.0022), event.clientX - r.left, event.clientY - r.top);
      return;
    }
    const sideways = event.shiftKey && !event.deltaX;
    fitting = false;
    ox -= (sideways ? event.deltaY : event.deltaX) * unit;
    oy -= sideways ? 0 : event.deltaY * unit;
    apply();
  }, { passive: false });
  // Il tasto destro: in Modifica le azioni sulla scelta (`exvMenu`), guardando adatta e il file accanto (`exvViewMenu`).
  const openMenu = (from: MouseEvent | null): void => {
    const own = editor?.menu(from) ?? null;
    let at: MouseEvent | MenuPoint;
    if (from) at = from;
    else {
      // Da tastiera: sul centro della scelta, dentro la tela; senza scelta, al centro della tela.
      const r = stage.getBoundingClientRect();
      const B = own?.bounds;
      const cx = B ? ox + ((B[0] + B[2]) / 2) * z : cw / 2;
      const cy = B ? oy + ((B[1] + B[3]) / 2) * z : ch / 2;
      at = { x: r.left + Math.min(Math.max(cx, 0), cw), y: r.top + Math.min(Math.max(cy, 0), ch) };
    }
    const back = (): void => stage.focus({ preventScroll: true });
    // Le voci della camera stanno in fondo, come in `exvMenu`/`exvViewMenu`.
    const view: MenuItem[] = [{ label: t("barra.svg.cam.fit"), hint: "Maiusc 1", run: fit }];
    if (!compact && mode !== "source") view.push({ label: t("exv.split"), hint: "Ctrl U", choice: "checkbox", checked: splitOpen(), run: toggleSplit });
    if (own?.bounds) {
      const items = [...own.items, { label: t("exv.menu.frameSel"), hint: "Maiusc 2", separator: true, run: frameSel }];
      showContextMenu(at, items, { label: own.title, header: { kind: t("exv.bar"), name: own.title }, onClose: back });
      return;
    }
    if (own) {
      showContextMenu(at, [...own.items, { ...view[0]!, separator: true }, ...view.slice(1)], { label: own.title, onClose: back });
      return;
    }
    showContextMenu(at, view, { label: t("exv.bar"), onClose: back });
  };
  life.listen(stage, "contextmenu", (event: MouseEvent) => {
    if ((event.target as Element | null)?.closest(".svv-msg, .exv-lk, .exv-type")) return;
    event.preventDefault();
    openMenu(event);
  });
  // Trascinare la tela la sposta, come la mano di Excalidraw.
  life.listen(stage, "dblclick", (event: MouseEvent) => {
    if ((event.target as Element | null)?.closest(".svv-msg, .exv-lk, .exv-type")) return;
    editor?.doubleClick(event);
  });
  life.listen(stage, "pointerdown", (event: PointerEvent) => {
    if (event.button !== 0 && event.button !== 1) return;
    if ((event.target as Element | null)?.closest(".svv-msg, .exv-lk, .exv-type")) return;
    if (editor) {
      stage.focus({ preventScroll: true });
      if (editor.pointerDown(event)) return;
    }
    const x0 = event.clientX - ox;
    const y0 = event.clientY - oy;
    stage.setPointerCapture?.(event.pointerId);
    const move = (e: PointerEvent): void => {
      fitting = false;
      ox = e.clientX - x0;
      oy = e.clientY - y0;
      apply();
    };
    const up = (): void => {
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerup", up);
      stage.removeEventListener("pointercancel", up);
    };
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerup", up);
    stage.addEventListener("pointercancel", up);
  });

  const onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    const typing = target !== null && (target === pre || target.matches("textarea.exv-type") || target.tagName === "INPUT" || target.tagName === "TEXTAREA");
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "u") {
      event.preventDefault();
      toggleSplit();
      return;
    }
    if (typing) return;
    if ((event.ctrlKey || event.metaKey) && (event.key === "+" || event.key === "=")) {
      event.preventDefault();
      zoomStep(1);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key === "-") {
      event.preventDefault();
      zoomStep(-1);
      return;
    }
    if (event.key === "ContextMenu" || (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && event.key === "F10")) {
      event.preventDefault();
      openMenu(null);
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.shiftKey && (event.key === "!" || event.code === "Digit1")) {
      event.preventDefault();
      fit();
      return;
    }
    if (event.shiftKey && event.code === "Digit2" && editor?.selectionBounds()) {
      event.preventDefault();
      frameSel();
      return;
    }
    if (host && host.mode() === "draw" && resolveExvShortcut(event.key, host)) event.preventDefault();
  };
  life.listen(root, "keydown", (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    const typing = target !== null && (target === pre || target.tagName === "INPUT" || target.tagName === "TEXTAREA");
    // Invio su un pulsante lo preme: non scrive nella forma scelta.
    const press = event.key === "Enter" && target !== null && target !== root && target.closest("button, a[href], [role=button]") !== null;
    if (editor && !typing && !press && editor.keyDown(event)) {
      event.preventDefault();
      return;
    }
    onKeyDown(event);
  });
  // La barra spaziatrice si può rilasciare fuori dal riquadro, o in un'altra finestra.
  if (editor) {
    life.listen(window, "keyup", (event: KeyboardEvent) => {
      if (event.key === " ") editor.releaseKeys();
    }, { capture: true });
    life.listen(window, "blur", () => editor.releaseKeys());
  }

  const openStylePop = (anchor: HTMLElement): void => {
    const wasOpen = !stylePop.hidden;
    stylePop.hidden = wasOpen;
    if (wasOpen || !fb) return;
    const pos = computePopoverPlacement({
      anchor: toRectBox(anchor.getBoundingClientRect()),
      popSize: { width: 248, height: 220 },
      bounds: fb.getFreeBounds(),
      editorRect: toRectBox(body.getBoundingClientRect()),
      dockVisible: fb.state.favOn,
      dockSide: floatingBarHub.getDockSide(),
    });
    stylePop.style.setProperty("--pop-x", `${pos.left}px`);
    stylePop.style.setProperty("--pop-y", `${pos.top}px`);
  };

  if (host && !compact) {
    fb = mountExvFloatingBar({ el: root, bar, dock, stage, splitEl: () => split, host, openStylePop, lifetime: life });
    life.add(host.subscribe(syncSplit));
    // Come `exvActivate` del simulatore (`v.dock.hidden = m0 !== 'modifica'`): l'astuccio c'è
    // solo in Modifica; guardando o nella Sorgente non si disegna.
    dock.hidden = mode !== "draw";
  } else {
    dock.hidden = true;
  }
  if (compact) bar.hidden = true;

  if (editor && !compact) {
    const made = createExvSide({
      editor,
      file: () => file,
      hidden,
      repaint: () => paint(),
      say: flash,
      // Guardando, la riga scelta nei Livelli si inquadra (`exlPick`).
      frame: (B, max) => {
        if (!cw || !ch) return;
        const bw = Math.max(B[2] - B[0], 1);
        const bh = Math.max(B[3] - B[1], 1);
        fitting = false;
        z = clampZoom(Math.min(Math.max(40, cw - 2 * PAD) / bw, Math.max(40, ch - 2 * PAD) / bh, max));
        ox = cw / 2 - ((B[0] + B[2]) / 2) * z;
        oy = ch / 2 - ((B[1] + B[3]) / 2) * z;
        apply();
      },
      // Disegnando, la vista la raggiunge solo se è fuori, allo stesso ingrandimento.
      reveal: (B) => {
        if (!cw || !ch) return;
        const inside = ox + B[0] * z >= 0 && oy + B[1] * z >= 0 && ox + B[2] * z <= cw && oy + B[3] * z <= ch;
        if (inside) return;
        fitting = false;
        ox = cw / 2 - ((B[0] + B[2]) / 2) * z;
        oy = ch / 2 - ((B[1] + B[3]) / 2) * z;
        apply();
      },
      night: pdfPaperNight,
    });
    side = made;
    life.add(editor.host.subscribe(() => made.refresh()));
    life.add(() => made.destroy());
  }

  life.add(onPaperChange(paint));
  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(sized);
    observer.observe(stage);
    life.add(() => observer.disconnect());
  }
  syncSplit();
  paint();

  // Senza gli strumenti (`host`) la Modifica non avrebbe niente da fare: la
  // vista offre Visualizzazione e Sorgente finché l'astuccio non c'è.
  const modes = host ? EXV_MODES : EXV_MODES.filter((candidate) => candidate.id !== "draw");
  const allowed = new Set(modes.map((candidate) => candidate.id));

  // La riga dei suggerimenti (E6), finché il fuoco è nel disegno; la scheda di
  // una nota non la apre, lì la riga è di chi la ospita.
  const hints = compact ? null : openHintSource(() =>
    root.isConnected && root.contains(document.activeElement) ? exvHints(mode as "read" | "draw" | "source", allowed.has("draw")) : null);
  if (hints !== null) {
    life.add(() => hints.close());
    life.listen(root, "focusin", () => hints.changed(true));
    life.listen(root, "focusout", () => hints.changed());
  }

  return {
    family: EXV_FAMILY,
    profile: EXV_PROFILE,
    surfaceId: context.paneId,
    modes,
    // Si apre in Visualizzazione, come nel simulatore (`obs-exv.js` 1115).
    defaultMode: "read",
    // Le forme, le linee, i tratti e i testi al posto delle parole, che un
    // disegno non conta (`exWords` del simulatore).
    status: {
      counts: true,
      items: (): readonly SurfaceStatusItem[] => (words ? [{ id: "exv-words", text: words }] : []),
      unreadable: () => dead && mode !== "source",
      subscribe(listener) {
        statusListeners.add(listener);
        return () => statusListeners.delete(listener);
      },
    },
    ...(side ? { panels: side.panels } : {}),
    setMode(next) {
      if (!allowed.has(next)) throw new RangeError(`surface mode ${next} is not supported`);
      if (mode === next) return;
      composed();
      if (sourceOpen()) commitSource();
      if (next !== "draw") editor?.cancel();
      mode = next;
      root.dataset.mode = next;
      if (fb) dock.hidden = next !== "draw";
      overlay();
      sayWhat();
      hints?.changed();
      syncSplit();
      sourceSync();
      fb?.sync();
      side?.refresh();
      cancelAnimationFrame(sizing);
      sizing = requestAnimationFrame(sized);
    },
    setReadOnly(next) {
      // Prima si scrive ciò che è a metà, poi si ferma: in sola lettura né la
      // Sorgente né il testo sulla tela arrivano più al documento.
      if (next && !readOnly) {
        if (sourceOpen()) commitSource();
        editor?.cancel();
      }
      readOnly = next;
      root.toggleAttribute("data-readonly", next);
      sourceSync();
      side?.refresh();
    },
    buffer: {
      setDoc(text) {
        sourceText = text;
        load(text);
        sourceSync();
      },
      syncDoc(update) {
        const text = typeof update === "string" ? update : update.text;
        if (text === sourceText) return;
        sourceText = text;
        load(text);
        sourceSync();
      },
      getDoc: () => sourceText,
      pendingText: () => (sourceOpen() ? (sourceMoved()?.text ?? null) : (editor?.typedText() ?? null)),
      commitPending() {
        if (sourceOpen()) commitSource();
        if (stuck !== null) throw new Error(stuck);
        editor?.settle();
        const left = editor?.stuck();
        if (left) throw new Error(left.reason);
      },
      openText: () => (stuck !== null ? pre.textContent : (editor?.stuck()?.text ?? null)),
      watchPending(listener) {
        pendingListeners.add(listener);
        if (stuck !== null || editor?.stuck()) listener(true);
        return () => pendingListeners.delete(listener);
      },
    },
    focus() {
      (mode === "source" ? pre : stage).focus({ preventScroll: true });
    },
    setTheme(theme) {
      root.dataset.theme = theme;
      paint();
      fb?.sync();
    },
    destroy() {
      cancelAnimationFrame(sizing);
      if (destroyed) return;
      destroyed = true;
      if (sourceOpen()) commitSource();
      editor?.cancel();
      fb?.destroy();
      fb = null;
      life.close();
      root.remove();
    },
  };
}
