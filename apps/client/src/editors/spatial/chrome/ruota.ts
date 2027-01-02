// La finestrella «Ruota…» del disegno (Piano 8 T15, `svzRotateDlg` di
// `svg-v27.js` 522–536 nel simulatore): l'angolo in un campo a passi di 15°,
// di serie 90°, che si scrive anche a mano con la virgola; Ruota (o Invio)
// gira la scelta in un passo, Annulla o Esc chiudono. Sta in mezzo alla
// tavola, a poco più di un quarto dell'altezza, come `svzPlace` senza ancora.

import { resolvedLanguage } from "../../../i18n/strings";
import { keepFieldHistory } from "../../../ui/field-history";
import { iconEl } from "../../../ui/icons";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { t } from "../strings";

export interface RotateDialogOptions {
  /// La tavola: la finestrella le sta dentro.
  readonly host: HTMLElement;
  /// Chi l'ha aperta: alla chiusura riprende il fuoco.
  readonly returnFocus?: HTMLElement | null;
  readonly initialDeg?: number;
  readonly stepDeg?: number;
  /// Gira la scelta di `deg` gradi, in un passo di Annulla.
  readonly onRotate: (deg: number) => void;
  readonly lifetime?: Lifetime;
}

export interface RotateDialogHandle {
  readonly el: HTMLElement;
  close(restoreFocus?: boolean): void;
}

/// L'angolo scritto: «45,5°», «45.5» o «-30». Un testo che non è un numero
/// lascia l'angolo di prima.
export function parseRotateAngle(raw: string, fallback: number): number {
  const cleaned = raw.trim().replace("°", "").replace(",", ".");
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

/// L'angolo come si scrive nella lingua di adesso: «22,5°» o «22.5°».
export function formatRotateAngle(deg: number): string {
  return `${new Intl.NumberFormat(resolvedLanguage(), { maximumFractionDigits: 2, useGrouping: false }).format(deg)}°`;
}

export function stepRotateAngle(current: number, delta: number): number {
  return Math.round((current + delta) * 100) / 100;
}

/// Dove sta la finestrella nella tavola larga `w` e alta `h` (`svzPlace`).
export function rotateDialogSpot(host: { width: number; height: number }, box: { width: number; height: number }): { x: number; y: number } {
  const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));
  return {
    x: Math.round(clamp((host.width - box.width) / 2, 8, host.width - box.width - 8)),
    y: Math.round(clamp((host.height - box.height) * 0.28, 8, host.height - box.height - 8)),
  };
}

export function openRotateDialog(opts: RotateDialogOptions): RotateDialogHandle {
  const life = opts.lifetime?.child() ?? openLifetime();
  const doc = opts.host.ownerDocument;
  const step = opts.stepDeg ?? 15;
  let deg = opts.initialDeg ?? 90;

  const el = doc.createElement("div");
  el.className = "context-menu draw-foglio draw-ruota";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", t("draw.design.rotate.title"));

  const title = doc.createElement("div");
  title.className = "draw-ruota-t";
  const b = doc.createElement("b");
  b.id = `draw-ruota-${Math.random().toString(36).slice(2, 8)}`;
  b.textContent = t("draw.design.rotate.title");
  const sub = doc.createElement("span");
  // La riga coi tasti: `[ ]` e `{ }` scritti come tasti.
  const keys = (...names: string[]): DocumentFragment => {
    const frag = doc.createDocumentFragment();
    names.forEach((name, i) => {
      if (i > 0) frag.append(" ");
      const k = doc.createElement("kbd");
      k.textContent = name;
      frag.append(k);
    });
    return frag;
  };
  const note = t("draw.design.rotate.note", { small: "\u0000", big: "\u0001" });
  for (const part of note.split(/(\u0000|\u0001)/)) {
    if (part === "\u0000") sub.append(keys("[", "]"));
    else if (part === "\u0001") sub.append(keys("{", "}"));
    else if (part !== "") sub.append(part);
  }
  title.append(b, sub);

  const row = doc.createElement("div");
  row.className = "draw-ruota-row";
  const lbl = doc.createElement("label");
  lbl.textContent = t("draw.design.rotate.angle");
  const stepper = doc.createElement("span");
  stepper.className = "setting-step draw-ruota-step";
  const stepButton = (delta: number, icon: string, label: string): HTMLButtonElement => {
    const control = doc.createElement("button");
    control.type = "button";
    control.className = "setting-step-btn";
    control.setAttribute("aria-label", label);
    const glyph = iconEl(icon);
    if (glyph !== null) control.append(glyph);
    life.listen(control, "click", () => {
      deg = stepRotateAngle(parseRotateAngle(input.value, deg), delta);
      input.value = formatRotateAngle(deg);
    });
    return control;
  };
  const input = doc.createElement("input");
  input.type = "text";
  input.className = "setting-step-input";
  input.inputMode = "decimal";
  input.id = `${b.id}-angolo`;
  input.value = formatRotateAngle(deg);
  input.setAttribute("aria-label", t("draw.design.rotate.angle.label"));
  lbl.htmlFor = input.id;
  stepper.append(
    stepButton(-step, "draw-step-minus", t("draw.design.rotate.less", { step })),
    input,
    stepButton(step, "draw-step-plus", t("draw.design.rotate.more", { step })),
  );
  row.append(lbl, stepper);

  const btns = doc.createElement("div");
  btns.className = "draw-ruota-b";
  const cancelBtn = doc.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "settings-btn";
  cancelBtn.dataset.ruota = "no";
  cancelBtn.textContent = t("draw.design.rotate.cancel");
  const okBtn = doc.createElement("button");
  okBtn.type = "button";
  okBtn.className = "settings-btn";
  okBtn.dataset.ruota = "ok";
  okBtn.textContent = t("draw.design.rotate.ok");
  btns.append(cancelBtn, okBtn);
  el.append(title, row, btns);
  el.setAttribute("aria-labelledby", b.id);
  el.removeAttribute("aria-label");
  opts.host.append(el);
  const spot = rotateDialogSpot(opts.host.getBoundingClientRect(), el.getBoundingClientRect());
  el.style.left = `${spot.x}px`;
  el.style.top = `${spot.y}px`;

  const close = (restoreFocus = true): void => {
    if (life.closed) return;
    life.close();
    if (restoreFocus && opts.returnFocus?.isConnected) opts.returnFocus.focus({ preventScroll: true });
  };
  const commit = (): void => {
    deg = parseRotateAngle(input.value, deg);
    close(true);
    if (deg !== 0) opts.onRotate(deg);
  };

  life.listen(cancelBtn, "click", () => close(true));
  life.listen(okBtn, "click", () => commit());
  life.listen(el, "keydown", (ev) => {
    const ke = ev as KeyboardEvent;
    // I tasti restano qui: il disegno sotto non deve sentirli.
    ke.stopPropagation();
    if (keepFieldHistory(ke)) return;
    if (ke.key === "Escape") {
      ke.preventDefault();
      close(true);
    } else if (ke.key === "Enter" && ke.target !== cancelBtn) {
      ke.preventDefault();
      commit();
    }
  });
  // Un clic fuori la chiude, come gli altri fogli che galleggiano.
  life.listen(doc, "pointerdown", (ev) => {
    if (!(ev.target instanceof Node) || !el.contains(ev.target)) close(false);
  }, { capture: true });
  life.add(() => el.remove());
  input.focus({ preventScroll: true });
  input.select();
  return { el, close };
}
