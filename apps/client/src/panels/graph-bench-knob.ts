// Manopole a corsa della plancia del grafo (portate da `PLAN-ui/src/core.js` 305–320, Piano 5 T11).
// Corsa lineare, logaritmica (`log`), a potenza (`pow`) o rovesciata (`flip`); doppio clic torna al default.

import type { Lifetime } from "../ui/lifetime";
import { attachTooltip } from "../ui/tooltip";

export interface KnobSpec {
  readonly k: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly v: number;
  readonly def: number;
  readonly log?: boolean;
  readonly pow?: number;
  readonly flip?: boolean;
  readonly fmt?: (v: number) => string;
  readonly tip?: string;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const o01 = (v: number): number => clamp(v, 0, 1);

export function knobPos(o: Pick<KnobSpec, "min" | "max" | "log" | "pow" | "flip">, v: number): number {
  const vv = o.log ? Math.max(o.min, v) : v;
  const p = o.log
    ? Math.log(vv / o.min) / Math.log(o.max / o.min)
    : o.pow
      ? Math.pow(Math.max(0, (vv - o.min) / (o.max - o.min)), 1 / o.pow)
      : (vv - o.min) / (o.max - o.min);
  return o.flip ? 1 - p : p;
}

export function knobVal(
  o: Pick<KnobSpec, "min" | "max" | "step" | "log" | "pow" | "flip">,
  pos: number,
): number {
  const p = o.flip ? 1 - pos : pos;
  const raw = o.log
    ? o.min * Math.pow(o.max / o.min, p)
    : o.min + (o.max - o.min) * (o.pow ? Math.pow(p, o.pow) : p);
  const st = o.log ? Math.pow(10, Math.floor(Math.log10(Math.max(raw, Number.MIN_VALUE))) - 1) * 5 : o.step;
  return clamp(Number((Math.round(raw / st) * st).toPrecision(6)), o.min, o.max);
}

export function knobFmt(o: Pick<KnobSpec, "fmt">, v: number): string {
  if (o.fmt) return o.fmt(v);
  return Math.abs(v) >= 100 ? String(Math.round(v)) : String(Number(v.toFixed(3))).replace(".", ",");
}

export function createKnobElement(doc: Document, o: KnobSpec, lifetime?: Lifetime): HTMLLabelElement {
  const p = o01(knobPos(o, o.v));
  const d = o01(knobPos(o, o.def));

  const label = doc.createElement("label");
  label.className = "knob";
  label.dataset.knob = o.k;
  if (Math.abs(o.v - o.def) > 1e-9) label.toggleAttribute("data-moved", true);

  const name = doc.createElement("span");
  name.className = "knob-n";
  name.textContent = o.label;

  const out = doc.createElement("output");
  out.textContent = knobFmt(o, o.v);

  const track = doc.createElement("span");
  track.className = "knob-t";
  track.style.setProperty("--p", p.toFixed(4));
  track.style.setProperty("--d", d.toFixed(4));

  const input = doc.createElement("input");
  input.type = "range";
  input.min = "0";
  input.max = "1000";
  input.step = String(o.log ? 5 : Math.max(1, Math.round((1000 * o.step) / (o.max - o.min))));
  input.value = String(Math.round(p * 1000));

  const defMark = doc.createElement("i");
  defMark.className = "knob-def";

  track.append(input, defMark);
  label.append(name, out, track);

  if (o.tip) {
    const off = attachTooltip(label, o.tip);
    lifetime?.add(off);
  }
  return label;
}

export function wireKnobs(
  box: HTMLElement,
  spec: (key: string) => KnobSpec | undefined,
  onInput: (key: string, value: number) => void,
  lifetime: Lifetime,
  onCommit?: (key: string, value: number) => void,
): (key: string, value: number) => void {
  const put = (el: HTMLElement, o: KnobSpec, v: number): void => {
    const p = o01(knobPos(o, v));
    const d = o01(knobPos(o, o.def));
    const track = el.querySelector<HTMLElement>(".knob-t");
    const out = el.querySelector<HTMLOutputElement>("output");
    const input = el.querySelector<HTMLInputElement>("input");
    track?.style.setProperty("--p", p.toFixed(4));
    track?.style.setProperty("--d", d.toFixed(4));
    if (out) out.textContent = knobFmt(o, v);
    if (input) input.value = String(Math.round(p * 1000));
    el.toggleAttribute("data-moved", Math.abs(v - o.def) > 1e-9);
  };

  lifetime.listen(box, "input", (ev) => {
    const target = ev.target;
    if (!(target instanceof HTMLInputElement) || target.type !== "range") return;
    const el = target.closest<HTMLElement>(".knob");
    const k = el?.dataset.knob;
    if (!el || !k) return;
    const o = spec(k);
    if (!o) return;
    const v = knobVal(o, Number(target.value) / 1000);
    const p = o01(knobPos(o, v));
    el.querySelector<HTMLElement>(".knob-t")?.style.setProperty("--p", p.toFixed(4));
    const out = el.querySelector<HTMLOutputElement>("output");
    if (out) out.textContent = knobFmt(o, v);
    el.toggleAttribute("data-moved", Math.abs(v - o.def) > 1e-9);
    onInput(k, v);
  });

  lifetime.listen(box, "change", (ev) => {
    const target = ev.target;
    if (!(target instanceof HTMLInputElement) || target.type !== "range") return;
    const el = target.closest<HTMLElement>(".knob");
    const k = el?.dataset.knob;
    if (!el || !k) return;
    const o = spec(k);
    if (!o) return;
    const v = knobVal(o, Number(target.value) / 1000);
    if (onCommit) onCommit(k, v);
  });

  lifetime.listen(box, "dblclick", (ev) => {
    const el = ev.target instanceof Element ? ev.target.closest<HTMLElement>(".knob") : null;
    const k = el?.dataset.knob;
    if (!el || !k) return;
    const o = spec(k);
    if (!o) return;
    ev.preventDefault();
    put(el, o, o.def);
    if (onCommit) onCommit(k, o.def);
    else onInput(k, o.def);
  });

  lifetime.listen(box, "pointerdown", (ev) => {
    const target = ev.target;
    if (!(target instanceof HTMLInputElement) || target.type !== "range") return;
    const el = target.closest<HTMLElement>(".knob");
    if (!el) return;
    el.dataset.drag = "";
    const clearDrag = () => {
      delete el.dataset.drag;
    };
    const win = box.ownerDocument.defaultView;
    win?.addEventListener("pointerup", clearDrag, { once: true });
    lifetime.add(() => win?.removeEventListener("pointerup", clearDrag));
  });

  return (key: string, value: number) => {
    const el = box.querySelector<HTMLElement>(`.knob[data-knob="${CSS.escape(key)}"]`);
    const o = spec(key);
    if (el && o) put(el, o, value);
  };
}
