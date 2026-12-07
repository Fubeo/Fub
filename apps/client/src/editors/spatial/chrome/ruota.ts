// La finestrella «Ruota…» del Disegno (`PLAN.md` Piano 8 T15).
// Porting tipato di `svzRotateDlg` (`PLAN-ui/src/svg-v27.js` 519–533).

import { openLifetime, type Lifetime } from "../../../ui/lifetime";

export interface RotateDialogOptions {
  readonly host: HTMLElement;
  readonly returnFocus?: HTMLElement | null;
  readonly initialDeg?: number;
  readonly stepDeg?: number;
  readonly workspace?: "simple" | "full";
  readonly onRotateSimple: (deg: number) => void;
  readonly onRotateFull?: () => void;
  readonly lifetime?: Lifetime;
}

export interface RotateDialogHandle {
  readonly el: HTMLElement;
  close(restoreFocus?: boolean): void;
}

export function parseRotateAngle(raw: string, fallback: number): number {
  const cleaned = raw.trim().replace("°", "").replace(",", ".");
  if (!cleaned) return fallback;
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

export function formatRotateAngle(deg: number): string {
  const rounded = Math.round(deg * 100) / 100;
  return `${String(rounded).replace(".", ",")}°`;
}

export function stepRotateAngle(current: number, delta: number): number {
  return Math.round((current + delta) * 100) / 100;
}

export function openRotateDialog(opts: RotateDialogOptions): RotateDialogHandle | null {
  if (opts.workspace === "full" && opts.onRotateFull) {
    opts.onRotateFull();
    return null;
  }

  const life = openLifetime();
  opts.lifetime?.add(() => life.close());

  const doc = opts.host.ownerDocument;
  const step = opts.stepDeg ?? 15;
  let deg = opts.initialDeg ?? 90;

  const el = doc.createElement("div");
  el.className = "draw-ruota svz-dlg";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Ruota");

  const title = doc.createElement("div");
  title.className = "svz-dt";
  const b = doc.createElement("b");
  b.textContent = "Ruota";
  const sub = doc.createElement("span");
  sub.textContent = "Attorno al centro di ciò che hai scelto. Anche senza finestra: [ ] di 15°, { } di 90°.";
  title.append(b, sub);

  const row = doc.createElement("div");
  row.className = "svx-mrow";
  const lbl = doc.createElement("span");
  lbl.textContent = "Angolo";

  const stepper = doc.createElement("span");
  stepper.className = "setting-step svx-step";

  const minusBtn = doc.createElement("button");
  minusBtn.type = "button";
  minusBtn.className = "st-b";
  minusBtn.dataset.d = String(-step);
  minusBtn.setAttribute("aria-label", `−${step}°`);
  minusBtn.textContent = "−";

  const input = doc.createElement("input");
  input.type = "text";
  input.className = "st-v";
  input.inputMode = "decimal";
  input.value = formatRotateAngle(deg);
  input.setAttribute("aria-label", "Angolo in gradi");

  const plusBtn = doc.createElement("button");
  plusBtn.type = "button";
  plusBtn.className = "st-b";
  plusBtn.dataset.d = String(step);
  plusBtn.setAttribute("aria-label", `+${step}°`);
  plusBtn.textContent = "+";

  stepper.append(minusBtn, input, plusBtn);
  row.append(lbl, stepper);

  const btns = doc.createElement("div");
  btns.className = "svz-dbtn";
  const cancelBtn = doc.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "set-btn";
  cancelBtn.dataset.svzk = "no";
  cancelBtn.textContent = "Annulla";

  const okBtn = doc.createElement("button");
  okBtn.type = "button";
  okBtn.className = "set-btn";
  okBtn.dataset.svzk = "ok";
  okBtn.textContent = "Ruota";

  btns.append(cancelBtn, okBtn);
  el.append(title, row, btns);
  opts.host.append(el);

  const close = (restoreFocus = true) => {
    if (life.closed) return;
    life.close();
    if (restoreFocus) opts.returnFocus?.focus?.();
  };

  const commit = () => {
    const parsed = parseRotateAngle(input.value, deg);
    deg = parsed;
    close(true);
    if (deg !== 0) opts.onRotateSimple(deg);
  };

  life.listen(minusBtn, "click", () => {
    deg = stepRotateAngle(parseRotateAngle(input.value, deg), -step);
    input.value = formatRotateAngle(deg);
  });

  life.listen(plusBtn, "click", () => {
    deg = stepRotateAngle(parseRotateAngle(input.value, deg), step);
    input.value = formatRotateAngle(deg);
  });

  life.listen(cancelBtn, "click", () => close(true));
  life.listen(okBtn, "click", () => commit());

  life.listen(el, "keydown", (ev) => {
    const ke = ev as KeyboardEvent;
    if (ke.key === "Escape") {
      ke.preventDefault();
      ke.stopPropagation();
      close(true);
    } else if (ke.key === "Enter") {
      ke.preventDefault();
      ke.stopPropagation();
      commit();
    }
  });

  life.add(() => el.remove());
  input.focus();
  input.select();

  return { el, close };
}
