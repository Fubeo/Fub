// I passi della Modifica di un Excalidraw: Annulla, Rifai e la Cronologia.
//
// Un passo tiene il file intero prima e dopo. Se nel frattempo il file è
// cambiato altrove (la Sorgente, un altro riquadro, un'altra app) rimettere
// quel testo cancellerebbe il cambiamento altrui: allora il passo si applica
// elemento per elemento, e vale solo se ciò che tocca è ancora come lui l'ha
// lasciato. Altrimenti si ferma, come il foglio e la lavagna: un annullamento
// non toglie mai un cambiamento che non ha fatto lui.
import { jsonEqual } from "../../kit/json-equal";
import { exvParse, exvWrite, type ExvCodec, type ExvElement, type ExvFile, type ExvScene } from "./exv-scene";

export interface ExvStep {
  label: string;
  at: number;
  /** Il file prima e dopo il passo. */
  b: string;
  a: string;
  join: string | null;
}

const JOIN_WAIT = 1200;
const MAX_STEPS = 200;

type Read = ExvFile & { ok: true };

/** Porta in `text` il cambiamento da `from` a `to`; `null` se ciò che tocca è cambiato altrove. */
export function replay(text: string, from: string, to: string, codec?: ExvCodec): string | null {
  return replayAll(text, [[from, to]], codec).text;
}

/**
 * Porta in `text` un passo dopo l'altro: `done` sono quelli riusciti, `text` è
 * il risultato (`null` se nessuno). I passi si applicano alla scena letta e il
 * file si scrive una volta sola, alla fine.
 */
function replayAll(text: string, steps: ReadonlyArray<readonly [from: string, to: string]>, codec?: ExvCodec): { done: number; text: string | null } {
  let done = 0;
  // Finché il file è com'era alla fine del passo, basta rimettere il testo di prima.
  while (done < steps.length && text === steps[done][0]) text = steps[done++][1];
  const start = done;
  const file = done < steps.length ? exvParse(text, codec) : null;
  const scenes: ExvScene[] = [];
  if (file?.ok) {
    let last: { text: string; read: ExvFile } = { text, read: file };
    const read = (md: string): ExvFile => (md === last.text ? last : (last = { text: md, read: exvParse(md, codec) })).read;
    let scene = file.scene;
    for (; done < steps.length; done++) {
      const a = read(steps[done][0]);
      const b = read(steps[done][1]);
      const next = a.ok && b.ok ? replayScene(scene, a, b) : null;
      if (!next) break;
      scenes.push((scene = next));
    }
  }
  const write = (k: number): string | null => {
    try {
      return exvWrite(file!, scenes[k], codec);
    } catch {
      return null;
    }
  };
  if (scenes.length) {
    const whole = write(scenes.length - 1);
    if (whole !== null) return { done, text: whole };
    // Un passo dà un file che non si può scrivere: ci si ferma a quello prima.
    done = start;
    for (let k = 0; k < scenes.length - 1; k++, done++) {
      const next = write(k);
      if (next === null) break;
      text = next;
    }
  }
  return { done, text: done ? text : null };
}

/** La scena `now` col cambiamento da `a` a `b`; `null` se ciò che tocca non è più com'era in `a`. */
function replayScene(now: ExvScene, a: Read, b: Read): ExvScene | null {
  const elements = replayElements(now.elements, a.scene.elements, b.scene.elements);
  if (!elements) return null;
  const scene: ExvScene = { ...now, elements };
  for (const key of new Set([...Object.keys(a.scene), ...Object.keys(b.scene)])) {
    if (key === "elements" || jsonEqual(a.scene[key], b.scene[key])) continue;
    if (!jsonEqual(scene[key], a.scene[key])) return null;
    scene[key] = b.scene[key];
  }
  return scene;
}

const indexed = (els: readonly ExvElement[]): Map<string, ExvElement> => new Map(els.map((e) => [e.id, e]));

function replayElements(now: readonly ExvElement[], from: readonly ExvElement[], to: readonly ExvElement[]): ExvElement[] | null {
  const N = indexed(now);
  const A = indexed(from);
  const B = indexed(to);
  // Con un id doppio non si sa di chi si parla.
  if (N.size !== now.length || A.size !== from.length || B.size !== to.length) return null;
  const next = new Map(N);
  const gone = new Set<string>();
  for (const id of new Set([...A.keys(), ...B.keys()])) {
    const a = A.get(id);
    const b = B.get(id);
    if (jsonEqual(a, b)) continue;
    const n = N.get(id);
    // Il plugin toglie dal file gli elementi eliminati: mancare o esserlo è lo stesso.
    if (!jsonEqual(n, a) && !(n === undefined && a?.isDeleted)) return null;
    if (b) next.set(id, b);
    else next.delete(id);
    if ((!b || b.isDeleted) && a && !a.isDeleted) gone.add(id);
  }
  // Ciò che nel frattempo un altro ha legato a un elemento tolto resta, libero.
  if (gone.size) for (const [id, e] of next) if (jsonEqual(A.get(id), B.get(id))) next.set(id, loosened(e, gone));
  const common = (els: readonly ExvElement[], other: ReadonlyMap<string, unknown>, third?: ReadonlyMap<string, unknown>): string =>
    els.filter((e) => other.has(e.id) && (!third || third.has(e.id))).map((e) => e.id).join("\n");
  const reordered = common(from, B) !== common(to, A);
  if (reordered && common(now, A) !== common(from, N)) return null;
  const order = reordered ? weave(to, now) : weave(now, to);
  return order.map((id) => next.get(id)).filter((e): e is ExvElement => e !== undefined);
}

/** L'elemento senza i legami a ciò che non c'è più; lui stesso, se non ne ha. */
function loosened(e: ExvElement, gone: ReadonlySet<string>): ExvElement {
  const free: Record<string, unknown> = {};
  for (const key of ["frameId", "containerId"]) if (typeof e[key] === "string" && gone.has(e[key])) free[key] = null;
  for (const key of ["startBinding", "endBinding"]) {
    const to = (e[key] as { elementId?: unknown } | null | undefined)?.elementId;
    if (typeof to === "string" && gone.has(to)) free[key] = null;
  }
  const bound = e["boundElements"];
  if (Array.isArray(bound) && bound.some((b) => gone.has(b?.id))) free["boundElements"] = bound.filter((b) => !gone.has(b?.id));
  return Object.keys(free).length ? { ...e, ...free } : e;
}

/** L'ordine di `base`, con gli elementi che ha solo `other` messi dopo il vicino che avevano lì. */
function weave(base: readonly ExvElement[], other: readonly ExvElement[]): string[] {
  const has = new Set(base.map((e) => e.id));
  const after = new Map<string | null, string[]>();
  let near: string | null = null;
  for (const { id } of other) {
    if (has.has(id)) near = id;
    else after.set(near, [...(after.get(near) ?? []), id]);
  }
  return [...(after.get(null) ?? []), ...base.flatMap((e) => [e.id, ...(after.get(e.id) ?? [])])];
}

/** Com'è andato un giro nella Cronologia. */
export interface ExvTravel {
  /** Il file da scrivere, se almeno un passo è riuscito. */
  readonly text: string | null;
  /** L'ultimo passo riuscito, e quello che non si può più fare. */
  readonly done: ExvStep | null;
  readonly stale: ExvStep | null;
}

export class ExvHistory {
  readonly undo: ExvStep[] = [];
  readonly redo: ExvStep[] = [];
  /** Dei passi vecchi non ci sono più: la prima riga non è il file com'era all'apertura. */
  cut = false;

  /** Un passo appena scritto; `join` unisce i ritocchi dello stesso campo, se in mezzo non è cambiato altro. */
  record(label: string, at: number, b: string, a: string, join: string | null): void {
    const last = this.undo[this.undo.length - 1];
    if (join && last && last.join === join && at - last.at < JOIN_WAIT && last.a === b) {
      last.a = a;
      last.at = at;
      last.label = label;
    } else {
      this.undo.push({ label, at, b, a, join });
      if (this.undo.length > MAX_STEPS) {
        this.undo.shift();
        this.cut = true;
      }
    }
    this.redo.length = 0;
  }

  /** I passi fino alla riga `k` della Cronologia (`r<j>`, `u<i>`, `o`): meno per annullare, più per rifare. */
  stepsTo(k: string): number {
    const i = Number(k.slice(1));
    return k === "o" ? -this.undo.length : k[0] === "u" ? -(this.undo.length - 1 - i) : this.redo.length - i;
  }

  /** Fa `steps` passi su `text`; al primo che non si può più fare si ferma e lascia cadere lui e quelli dietro. */
  go(steps: number, text: string, codec?: ExvCodec): ExvTravel {
    const back = steps < 0;
    const [from, to] = back ? [this.undo, this.redo] : [this.redo, this.undo];
    const asked = steps ? from.slice(-Math.abs(steps)).reverse() : [];
    const went = replayAll(text, asked.map((step) => (back ? [step.a, step.b] : [step.b, step.a])), codec);
    from.length -= went.done;
    to.push(...asked.slice(0, went.done));
    const stale = asked[went.done] ?? null;
    if (stale) {
      from.length = 0;
      if (back) this.cut = true;
    }
    return { text: went.text, done: went.done ? asked[went.done - 1] : null, stale };
  }
}
