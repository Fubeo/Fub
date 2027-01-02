// Livelli, Design e Cronologia di un disegno di Excalidraw, nell'ispettore
// accanto al foglio: portati da `obs-exv-side.js` del simulatore (`exlBody`,
// `exdBody`, `exhBody` e i loro gesti), con le stesse righe, gli stessi campi
// − + e le stesse note dei disegni SVG. Le operazioni stanno in
// `exv-side-ops.ts`; qui c'è solo ciò che si vede e i gesti.
//
// Differenze imposte dall'app:
// - `set-step`, `st-b`, `st-v` -> `setting-step`, `setting-step-btn`,
//   `setting-step-input`: il passo numerico dell'app, che già li porta;
// - l'occhio nasconde solo alla vista: l'insieme sta nella superficie, che lo
//   passa al disegno, all'inquadratura e ai tondi dei collegamenti;
// - l'ora dei passi è `relativeTime`, che sopra l'ora aggiunge il giorno.

import { plural, t } from "../../i18n/strings";
import { t as drawT } from "./strings";
import { icon as shellIcon } from "../../ui/icons";
import { relativeTime } from "../../ui/when";
import type { SurfacePanel, SurfacePanels } from "../core/registry";
import type { ExvEditor } from "./exv-edit";
import { byId, ink } from "./exv-geom";
import { exvKindName, exvName } from "./exv-names";
import { openLifetime } from "../../ui/lifetime";
import { exvBounds } from "./exv-render";
import { ensureDrawIcons } from "./icons";
import type { ExvElement, ExvFile } from "./exv-scene";
import { EXV_BG, EXV_FIELDS, EXV_STROKE, ExvSideOps, exvNum, exvParse, type ExvFieldKey } from "./exv-side-ops";

/** Al più tante righe nei Livelli (`SVL_MAX`): il resto si sceglie sul disegno. */
export const EXV_LAYERS_MAX = 60;

type Box = [number, number, number, number];

export interface ExvSideDeps {
  readonly editor: ExvEditor;
  file(): ExvFile | null;
  /** Ciò che l'occhio nasconde alla vista; il file non cambia. */
  readonly hidden: Set<string>;
  /** Ridisegna dopo che l'occhio ha cambiato qualcosa. */
  repaint(): void;
  /** Una frase nella barra del disegno, per poco. */
  say(message: string): void;
  /** Guardando: la vista inquadra il riquadro, al più a `max`. */
  frame(box: Box, max: number): void;
  /** Disegnando: la vista raggiunge il riquadro se è fuori, senza cambiare ingrandimento. */
  reveal(box: Box): void;
  /** La carta scura: i campioni si vedono come sul disegno. */
  night(): boolean;
}

export interface ExvSide {
  /** Le schede dell'ispettore: sempre le stesse tre, finché il disegno è aperto. */
  readonly panels: SurfacePanels;
  /** Ridisegna i riquadri aperti, al prossimo fotogramma. */
  refresh(): void;
  destroy(): void;
}

/** L'icona e il nome del tipo nei Livelli e nel Design (`EXV_KIND`). */
const KIND_ICON: Readonly<Record<string, string>> = {
  rectangle: "rect",
  diamond: "diamond",
  ellipse: "ellipse",
  arrow: "arrow-up-right",
  line: "line",
  freedraw: "nib",
  text: "text",
  image: "layers",
  frame: "grid",
  magicframe: "grid",
};

const FIELD_NAME: Readonly<Record<ExvFieldKey, Parameters<typeof t>[0]>> = {
  x: "exv.side.f.x",
  y: "exv.side.f.y",
  w: "exv.side.f.w",
  h: "exv.side.f.h",
  a: "exv.side.f.a",
  sw: "exv.side.f.sw",
  op: "exv.side.f.op",
  fs: "exv.side.f.fs",
};
const FIELD_LONG: Partial<Record<ExvFieldKey, Parameters<typeof t>[0]>> = {
  w: "exv.side.f.w.long",
  h: "exv.side.f.h.long",
  fs: "exv.side.f.fs.long",
};

type PanelId = "design" | "layers" | "history";
const VIEW_NOTE: Readonly<Record<PanelId, Parameters<typeof t>[0]>> = {
  layers: "exv.side.view.layers",
  design: "exv.side.view.design",
  history: "exv.side.view.history",
};

const esc = (s: string): string =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function ic(name: string, size?: number): string {
  const svg = shellIcon(name);
  if (!svg) return `<span class="ico" data-ico="${esc(name)}" aria-hidden="true"></span>`;
  // La figura resta quella del modulo delle icone: la classe sta su chi la porta.
  const sized = size === undefined ? svg : svg.replace(/ width="\d+" height="\d+"/, ` width="${size}" height="${size}"`);
  return `<span class="ico">${sized}</span>`;
}

const vuoto = (k: string, b: string, text: string): string => `<div class="vuoto" data-k="${k}"><b>${esc(b)}</b>${esc(text)}</div>`;
const sub = (k: string, text: string): string => `<div class="sub" data-k="${k}">${esc(text)}</div>`;

export function createExvSide(deps: ExvSideDeps): ExvSide {
  // Le icone delle schede sono del disegno: un Excalidraw può essere il primo a chiederle.
  ensureDrawIcons();
  const side = deps.editor.side;
  const ops = new ExvSideOps(side, deps.file, exvKindName);
  const mounted = new Map<HTMLElement, PanelId>();
  /** Ciò che si sta scrivendo in un campo, che un ridisegno non deve perdere. */
  let draft: { sel: string; k: ExvFieldKey; val: string } | null = null;
  let frame: number | null = null;
  let destroyed = false;
  /// Il passo dopo l'uscita da un campo: a superficie chiusa non scatta più.
  let blurTimer: ReturnType<typeof setTimeout> | null = null;

  const fileOk = (): boolean => deps.file()?.ok === true;
  const elements = (): readonly ExvElement[] => {
    const f = deps.file();
    return f?.ok ? f.scene.elements : [];
  };
  const note = (id: PanelId): string =>
    `<div class="svd-note" data-k="${id}-note">${ic("pencil", 14)}<span>${esc(t(VIEW_NOTE[id]))} ${esc(t("exv.side.view.go"))} <kbd>Ctrl E</kbd></span></div>`;
  const bad = (id: PanelId): string => {
    const f = deps.file();
    const why = f && !f.ok ? t(`exv.why.${f.why}`) : "";
    return `<div class="svd-note svd-bad" data-k="${id}-note">${ic("code", 14)}<span>${esc(t("exv.side.bad", { why }))}</span></div>`;
  };

  // ——— Livelli ———
  const layersHtml = (): string => {
    if (!fileOk()) return bad("layers");
    const edit = side.editable();
    const els = elements();
    const m = byId(els);
    const out: string[] = [];
    if (!edit) out.push(note("layers"));
    const live = (q: ExvElement | undefined): boolean => q !== undefined && !q.isDeleted;
    const L = els
      .filter((q) => !q.isDeleted && !(q.type === "text" && typeof q["containerId"] === "string" && live(m.get(q["containerId"]))))
      .reverse();
    if (!L.length) {
      out.push(vuoto("layers-0", t("exv.side.layers.empty"), t(edit ? "exv.side.layers.empty.edit" : "exv.side.layers.empty.read")));
      return out.join("");
    }
    const sel = new Set(side.selection());
    for (const q of L.slice(0, EXV_LAYERS_MAX)) {
      const id = q.id;
      const name = exvName(q, m);
      const hid = deps.hidden.has(id);
      const lock = q["locked"] === true;
      const picked = edit && sel.has(id);
      const btn = (what: "eye" | "lock", on: boolean, icOn: string, icOff: string, tOn: string, tOff: string, liveBtn: boolean): string => {
        if (!liveBtn) return on ? `<span class="svl-b" data-on aria-hidden="true">${ic(icOn, 15)}</span>` : "";
        const tip = on ? tOn : tOff;
        return `<button type="button" class="svl-b" id="exl-${what}-${esc(id)}" data-exl-${what}${on ? " data-on" : ""} aria-pressed="${on}" aria-label="${esc(`${tip} ${name}`)}" data-tip="${esc(tip)}">${ic(on ? icOn : icOff, 15)}</button>`;
      };
      const label = `${exvKindName(q)} ${name}${hid ? t("exv.side.row.hidden") : ""}${lock ? t("exv.side.row.locked") : ""}${picked ? t("exv.side.row.picked") : ""}`;
      out.push(
        `<div class="tree-row svl svo" data-k="layers-${esc(id)}" data-exl="${esc(id)}" tabindex="0" role="button" aria-label="${esc(label)}"${picked ? " data-sel" : ""}${hid ? " data-hid" : ""}${lock ? " data-lock" : ""}>` +
          ic(KIND_ICON[q.type] ?? "rect") +
          `<span class="row-name">${esc(name)}</span>` +
          `<span class="svl-acts">${btn("eye", hid, "eyeoff", "eye", t("exv.side.eye.show"), t("exv.side.eye.hide"), true)}${btn("lock", lock, "lock", "unlock", t("exv.side.lock.open"), t("exv.side.lock.close"), edit)}</span></div>`,
      );
    }
    if (L.length > EXV_LAYERS_MAX) out.push(`<div class="svl-say" data-k="layers-more">${esc(plural(L.length - EXV_LAYERS_MAX, "exv.side.layers.more.one", "exv.side.layers.more"))}</div>`);
    return out.join("");
  };

  // ——— Design ———
  const designHtml = (): string => {
    if (!fileOk()) return bad("design");
    if (!side.editable()) return note("design");
    const d = ops.design();
    if (!d) return vuoto("design-0", t("exv.side.design.empty"), t("exv.side.design.empty.text"));
    const sk = ops.selKey();
    const one = d.els.length === 1 ? d.els[0] : null;
    const head =
      `<div class="svd-head" data-k="design-head">${ic(one ? (KIND_ICON[one.type] ?? "rect") : "layers")}<b>${esc(d.name)}</b>` +
      (d.kind ? `<small>${esc(d.kind)}</small>` : "") +
      (d.locked ? `<small>${ic("lock", 12)} ${esc(t("exv.side.design.locked"))}</small>` : "") +
      `</div>`;
    const swatches = (k: "stroke" | "bg", base: readonly string[], cur: string | null): string => {
      const list = [...base];
      if (cur && !list.includes(cur)) list.push(cur);
      const title = t(k === "bg" ? "exv.side.bg" : "exv.side.stroke");
      const night = deps.night();
      const items = list.map((c) => {
        const none = c === "transparent";
        const say = none ? t("exv.side.none.lower") : c;
        return `<button type="button" class="pdk-c svd-c" id="exd-${k}-${esc(c.replace("#", ""))}" data-exd-c="${k}" data-c="${esc(c)}" aria-pressed="${c === cur}" aria-label="${esc(`${title}: ${say}`)}" data-tip="${esc(none ? t("exv.side.none") : c)}"${none ? " data-none" : ""} data-ink="${esc(none ? "transparent" : ink(c, night))}"></button>`;
      });
      return `<div class="svd-sw" role="group" aria-label="${esc(title)}" data-k="design-sw-${k}">${items.join("")}</div>`;
    };
    const field = (k: ExvFieldKey): string => {
      const f = EXV_FIELDS[k];
      const off = d.off.has(k);
      const val = d.values[k];
      const txt = val === null ? "" : `${exvNum(val)}${f.unit ?? ""}`;
      const shown = draft && draft.sel === sk && draft.k === k ? draft.val : txt;
      const lo = f.min !== undefined && val !== null && val <= f.min;
      const hi = f.max !== undefined && val !== null && val >= f.max;
      const short = t(FIELD_NAME[k]);
      const long = FIELD_LONG[k] ? t(FIELD_LONG[k]) : short;
      return (
        `<div class="svd-f" data-k="design-f-${k}"><label for="exdf-${k}"${FIELD_LONG[k] ? ` title="${esc(long)}"` : ""}>${esc(short)}</label>` +
        `<div class="setting-step svd-step" data-exd="${k}"${off ? " data-off" : ""}>` +
        `<button type="button" class="setting-step-btn" data-exd-b="-1" tabindex="-1" aria-label="${esc(t("exv.side.less", { what: long }))}"${off || lo ? " disabled" : ""}>${ic("minus", 14)}</button>` +
        `<input type="text" class="setting-step-input" id="exdf-${k}" inputmode="decimal" role="spinbutton" autocomplete="off" spellcheck="false" aria-label="${esc(long)}" value="${esc(shown)}" data-was="${esc(txt)}" data-sel="${esc(sk)}" placeholder="${esc(t("exv.side.mixed"))}"${val !== null ? ` aria-valuenow="${val}"` : ""}${off ? " disabled" : ""}>` +
        `<button type="button" class="setting-step-btn" data-exd-b="1" tabindex="-1" aria-label="${esc(t("exv.side.more", { what: long }))}"${off || hi ? " disabled" : ""}>${ic("plus", 14)}</button></div></div>`
      );
    };
    return (
      head +
      sub("design-h-stroke", t("exv.side.stroke")) +
      swatches("stroke", EXV_STROKE, d.stroke) +
      (d.hasBg ? sub("design-h-bg", t("exv.side.bg")) + swatches("bg", EXV_BG, d.bg) : "") +
      sub("design-h-geo", t("exv.side.geo")) +
      `<div class="svd-grid" data-k="design-grid">${d.shown.map(field).join("")}</div>`
    );
  };

  // ——— Cronologia ———
  const historyHtml = (): string => {
    const H = side.history();
    const edit = side.editable();
    const un = H.undo;
    const re = H.redo;
    if (!un.length && !re.length) return vuoto("history-0", t("exv.side.hist.empty"), t("exv.side.hist.empty.text"));
    const row = (h: { label: string; at: number } | null, k: string, cur: boolean, fut: boolean): string => {
      const name = h ? h.label : t(H.cut ? "exv.side.hist.before" : "exv.side.hist.origin");
      const label = `${name}${cur ? t("exv.side.hist.now") : fut ? t("exv.side.hist.undone") : ""}`;
      return (
        `<div class="tree-row svh${fut ? " svh-fut" : ""}" data-k="history-${k}" data-exh="${k}"${edit ? ' role="button" tabindex="0"' : ""}${cur ? ' aria-current="step"' : ""} aria-label="${esc(label)}">` +
        `<i class="svh-dot" aria-hidden="true"></i><span class="row-name">${esc(name)}</span>` +
        (h ? `<time class="row-count">${esc(relativeTime(h.at))}</time>` : "") +
        `</div>`
      );
    };
    const out: string[] = [];
    if (!edit) out.push(fileOk() ? note("history") : bad("history"));
    for (let j = 0; j < re.length; j++) out.push(row(re[j], `r${j}`, false, true));
    for (let i = un.length - 1; i >= 0; i--) out.push(row(un[i], `u${i}`, i === un.length - 1, false));
    out.push(row(null, "o", !un.length, false));
    return out.join("");
  };

  const html: Readonly<Record<PanelId, () => string>> = { layers: layersHtml, design: designHtml, history: historyHtml };

  /** Ridisegna un riquadro tenendo il fuoco dov'era (stesso id o stessa riga). */
  // Il colore di ogni campione va in `--c` col CSSOM: la CSP rifiuta lo
  // `style` scritto nel modello. Per questo il confronto è col modello di
  // prima e non con `innerHTML`, che dopo porta anche lo stile.
  const drawn = new WeakMap<HTMLElement, string>();
  const render = (root: HTMLElement, id: PanelId): void => {
    const next = html[id]();
    if (drawn.get(root) === next) return;
    drawn.set(root, next);
    const active = document.activeElement instanceof HTMLElement && root.contains(document.activeElement) ? document.activeElement : null;
    const keep = active?.id ? `#${CSS.escape(active.id)}` : active?.dataset.k ? `[data-k="${CSS.escape(active.dataset.k)}"]` : null;
    const caret = active instanceof HTMLInputElement ? [active.selectionStart, active.selectionEnd] : null;
    root.innerHTML = next;
    for (const swatch of root.querySelectorAll<HTMLElement>("[data-ink]")) swatch.style.setProperty("--c", swatch.dataset.ink ?? "");
    if (!keep) return;
    const back = root.querySelector<HTMLElement>(keep);
    if (!back) return;
    back.focus({ preventScroll: true });
    if (caret && back instanceof HTMLInputElement && caret[0] !== null && caret[1] !== null) back.setSelectionRange(caret[0], caret[1]);
  };
  const renderAll = (): void => {
    frame = null;
    if (destroyed) return;
    for (const [root, id] of mounted) render(root, id);
  };
  const refresh = (): void => {
    if (destroyed || frame !== null || !mounted.size) return;
    if (typeof requestAnimationFrame === "undefined") renderAll();
    else frame = requestAnimationFrame(renderAll);
  };

  // ——— i gesti ———
  const stepOf = (box: HTMLElement): { k: ExvFieldKey; input: HTMLInputElement } | null => {
    const k = box.dataset.exd as ExvFieldKey | undefined;
    const input = box.querySelector<HTMLInputElement>(".setting-step-input");
    return k && k in EXV_FIELDS && input ? { k, input } : null;
  };
  const step = (box: HTMLElement, dir: number, big: boolean): void => {
    const s = stepOf(box);
    if (!s || s.input.dataset.sel !== ops.selKey()) return;
    draft = null;
    ops.step(s.k, s.input.value, s.input.dataset.was ?? "", dir, big);
    renderAll();
  };
  const clearBad = (input: HTMLInputElement): void => {
    input.closest(".svd-step")?.removeAttribute("data-bad");
    input.removeAttribute("aria-invalid");
  };
  const commitField = (input: HTMLInputElement): void => {
    const box = input.closest<HTMLElement>(".svd-step");
    const s = box ? stepOf(box) : null;
    if (!box || !s) return;
    const text = input.value.trim();
    const was = input.dataset.was ?? "";
    if (input.dataset.sel !== ops.selKey()) {
      draft = null;
      return;
    }
    if (text === was || (!text && !was)) {
      draft = null;
      clearBad(input);
      return;
    }
    const x = exvParse(text);
    if (x === null) {
      box.setAttribute("data-bad", "");
      input.setAttribute("aria-invalid", "true");
      return;
    }
    draft = null;
    clearBad(input);
    if (!ops.apply(s.k, x)) input.value = was;
    renderAll();
  };
  const pick = (id: string, add: boolean): void => {
    const q = byId(elements()).get(id);
    if (!q || q.isDeleted) return;
    const B = exvBounds([q]);
    if (!side.editable()) {
      if (!B) return;
      const pad = Math.max(B[2] - B[0], B[3] - B[1]) * 0.25 + 24;
      deps.frame([B[0] - pad, B[1] - pad, B[2] + pad, B[3] + pad], 2);
      return;
    }
    if (deps.hidden.delete(id)) deps.repaint();
    const sel = side.selection();
    side.select(add ? (sel.includes(id) ? sel.filter((k) => k !== id) : [...sel, id]) : [id]);
    if (B) deps.reveal(B);
    renderAll();
  };
  const eye = (id: string): void => {
    const m = byId(elements());
    const q = m.get(id);
    if (!q) return;
    const on = !deps.hidden.has(id);
    if (on) {
      deps.hidden.add(id);
      if (side.selection().includes(id)) side.select(side.selection().filter((k) => k !== id));
    } else deps.hidden.delete(id);
    deps.repaint();
    const name = exvName(q, m);
    deps.say(t(on ? "exv.side.hidden" : "exv.side.shown", { name }));
    renderAll();
  };

  // Premere sul disegno cambia la scelta prima che il campo perda il fuoco: ciò
  // che ci si è scritto vale per la scelta di adesso, e si scrive ora.
  const onPress = (event: Event): void => {
    const target = event.target instanceof Node ? event.target : null;
    if (!draft || [...mounted.keys()].some((root) => root.contains(target))) return;
    for (const root of mounted.keys()) {
      const input = root.querySelector<HTMLInputElement>(`#exdf-${draft.k}`);
      if (input) return commitField(input);
    }
  };
  const life = openLifetime();
  life.listen(document, "pointerdown", onPress, { capture: true });

  const wire = (root: HTMLElement): (() => void) => {
    const onClick = (event: MouseEvent): void => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      let x: Element | null;
      if ((x = target.closest(".svd-step .setting-step-btn"))) {
        const box = x.closest<HTMLElement>(".svd-step");
        if (box) step(box, Number((x as HTMLElement).dataset.exdB), event.shiftKey);
        return;
      }
      if ((x = target.closest<HTMLElement>("[data-exd-c]"))) {
        const el = x as HTMLElement;
        if (!side.editable()) return;
        deps.editor.host.updateStyle(el.dataset.exdC === "bg" ? { bg: el.dataset.c ?? "" } : { stroke: el.dataset.c ?? "" });
        renderAll();
        return;
      }
      if ((x = target.closest<HTMLElement>("[data-exh]"))) {
        if (side.editable()) side.goTo((x as HTMLElement).dataset.exh ?? "");
        renderAll();
        return;
      }
      const row = target.closest<HTMLElement>("[data-exl]");
      const id = row?.dataset.exl;
      if (!id) return;
      if (target.closest("[data-exl-eye]")) eye(id);
      else if (target.closest("[data-exl-lock]")) {
        ops.lock(id);
        renderAll();
      } else pick(id, event.shiftKey || event.ctrlKey || event.metaKey);
    };
    const onInput = (event: Event): void => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || !input.matches(".svd-step .setting-step-input")) return;
      const k = input.closest<HTMLElement>(".svd-step")?.dataset.exd as ExvFieldKey | undefined;
      if (k) draft = { sel: input.dataset.sel ?? "", k, val: input.value };
      clearBad(input);
    };
    // Uscire da un campo lo scrive; se il fuoco torna subito a un campo con lo
    // stesso id, era solo il riquadro che si ridisegnava.
    const onFocusOut = (event: FocusEvent): void => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || !input.matches(".svd-step .setting-step-input")) return;
      const id = input.id;
      blurTimer = setTimeout(() => {
        blurTimer = null;
        if (destroyed) return;
        const a = document.activeElement;
        if (a && a.id === id && a !== input) return;
        if (input.isConnected) commitField(input);
        else if (draft && draft.sel === ops.selKey()) {
          const { k, val } = draft;
          draft = null;
          const x = exvParse(val);
          if (x !== null) ops.apply(k, x);
          renderAll();
        }
      }, 0);
    };
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (!target) return;
      const stop = (): void => {
        event.preventDefault();
        event.stopPropagation();
      };
      if (target instanceof HTMLInputElement && target.matches(".svd-step .setting-step-input")) {
        const n = ({ ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 } as Record<string, number>)[event.key];
        const box = target.closest<HTMLElement>(".svd-step");
        if (n && box) {
          stop();
          step(box, Math.sign(n), event.shiftKey || Math.abs(n) === 10);
        } else if (event.key === "Enter") {
          stop();
          commitField(target);
        } else if (event.key === "Escape" && target.value !== target.dataset.was) {
          stop();
          draft = null;
          target.value = target.dataset.was ?? "";
          clearBad(target);
          target.select();
        }
        return;
      }
      if (target.closest("input, textarea")) return;
      // Fuori dai campi, Ctrl Z e Ctrl Y valgono per il disegno, come sulla superficie.
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y") && side.editable()) {
        stop();
        if (key === "y" || event.shiftKey) deps.editor.host.redo();
        else deps.editor.host.undo();
        renderAll();
        return;
      }
      const row = target.closest<HTMLElement>("[data-exl], [data-exh]");
      if (!row) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const all = [...root.querySelectorAll<HTMLElement>("[data-exl], [data-exh][tabindex]")];
        const to = all[all.indexOf(row) + (event.key === "ArrowDown" ? 1 : -1)];
        stop();
        to?.focus();
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        if (target !== row) return;
        stop();
        row.click();
        return;
      }
      const id = row.dataset.exl;
      if (id && target === row && (event.key === "Delete" || event.key === "Backspace") && side.editable()) {
        const q = byId(elements()).get(id);
        if (!q || q["locked"] === true) return;
        stop();
        const all = [...root.querySelectorAll<HTMLElement>("[data-exl]")];
        const at = all.indexOf(row);
        const next = (all[at + 1] ?? all[at - 1])?.dataset.k;
        side.remove([id]);
        renderAll();
        if (next) root.querySelector<HTMLElement>(`[data-k="${CSS.escape(next)}"]`)?.focus({ preventScroll: true });
      }
    };
    root.addEventListener("click", onClick);
    root.addEventListener("input", onInput);
    root.addEventListener("focusout", onFocusOut);
    root.addEventListener("keydown", onKey);
    return () => {
      root.removeEventListener("click", onClick);
      root.removeEventListener("input", onInput);
      root.removeEventListener("focusout", onFocusOut);
      root.removeEventListener("keydown", onKey);
    };
  };

  // L'id `ex.…` mette la scheda nel gruppo «ex» del margine (`inferSurfaceGroup`), come
  // `ex-livelli`/`ex-design`/`ex-storia` del simulatore (`margin.js:29-31`).
  const panel = (id: PanelId, title: Parameters<typeof drawT>[0], icon: string): SurfacePanel => ({
    id: `ex.${id}`,
    title: () => drawT(title),
    icon,
    mount(host) {
      const root = document.createElement("div");
      root.className = "exv-side";
      root.dataset.exvSide = id;
      host.append(root);
      mounted.set(root, id);
      const unwire = wire(root);
      render(root, id);
      return () => {
        unwire();
        mounted.delete(root);
        root.remove();
      };
    },
  });
  const panels = [
    panel("design", "draw.chrome.tab.design", "draw-design"),
    panel("layers", "draw.chrome.tab.layers", "draw-layers"),
    panel("history", "draw.chrome.tab.history", "draw-history"),
  ];

  return {
    // I titoli, le note e le proprietà di una nota non dicono niente di un disegno.
    panels: {
      list: () => panels,
      subscribe: () => () => undefined,
      onShow: () => () => undefined,
      covers: ["outline", "footnotes", "properties"],
    },
    refresh,
    destroy() {
      destroyed = true;
      life.close();
      if (blurTimer !== null) clearTimeout(blurTimer);
      if (frame !== null && typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(frame);
      frame = null;
    },
  };
}
