// Le operazioni dei riquadri Livelli e Design di un disegno di Excalidraw,
// portate da `obs-exv-side.js` del simulatore (`exlLock`, `EXD_F`, `exdSame`,
// `exdApply`, `exdStep`, `exdFirst`) e da `svg-side.js` (`svdNum`,
// `svdParse`): i campi del Design spostano e stirano la scelta come le
// maniglie, il resto è lo stile. Niente DOM: il riquadro sta in `exv-side.ts`.

import { t } from "../../i18n/strings";
import type { ExvEditSide } from "./exv-edit";
import { fitsStyle } from "./exv-style-fields";
import { absPts, byId, fitFree, fitText, freeArrows, innerOf, r2, rebind, setPts, type ById } from "./exv-geom";
import { exvName } from "./exv-names";
import { exvBounds, num, type Pt } from "./exv-render";
import type { ExvElement, ExvFile } from "./exv-scene";

/** I colori del Design, come `EXV_STROKE` e `EXV_BG` del simulatore. */
export const EXV_STROKE: readonly string[] = ["#1e1e1e", "#e03131", "#2f9e44", "#1971c2", "#f08c00"];
export const EXV_BG: readonly string[] = ["transparent", "#ffc9c9", "#b2f2bb", "#a5d8ff", "#ffec99"];

export type ExvFieldKey = "x" | "y" | "w" | "h" | "a" | "sw" | "op" | "fs";

export interface ExvField {
  readonly unit?: string;
  readonly min?: number;
  readonly max?: number;
  readonly step: number;
  readonly wrap?: number;
}

/** I campi delle misure (`EXD_F`). */
export const EXV_FIELDS: Readonly<Record<ExvFieldKey, ExvField>> = {
  x: { step: 1 },
  y: { step: 1 },
  w: { min: 1, step: 1 },
  h: { min: 1, step: 1 },
  a: { unit: "°", step: 15, wrap: 360 },
  sw: { min: 0.5, max: 40, step: 1 },
  op: { unit: " %", min: 0, max: 100, step: 10 },
  fs: { min: 4, max: 400, step: 4 },
};

const PROP: Readonly<Record<"stroke" | "bg" | "sw" | "op" | "fs", string>> = {
  stroke: "strokeColor",
  bg: "backgroundColor",
  sw: "strokeWidth",
  op: "opacity",
  fs: "fontSize",
};

/** Un numero com'è scritto nei campi: due decimali al più, con la virgola (`svdNum`). */
export function exvNum(x: number): string {
  const r = Math.round(x * 100) / 100;
  return String(Object.is(r, -0) ? 0 : r).replace(".", ",");
}

/** Ciò che c'è scritto in un campo, o `null` se non è un numero (`svdParse`). */
export function exvParse(s: string): number | null {
  const v = String(s).trim().replace(/\s*[%°]$/, "").replace(",", ".");
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(v)) return null;
  return Number(v);
}

/** Il valore comune, o `null` se la scelta è mista (`exdSame`). */
function same<T>(list: readonly ExvElement[], f: (e: ExvElement) => T): T | null {
  const vals = list.map(f);
  return vals.length && vals.every((x) => x === vals[0]) ? vals[0] : null;
}

/** Il colore di un elemento come il Design lo confronta coi campioni. */
function hex(c: unknown, def: string): string {
  return typeof c === "string" && c ? c.toLowerCase() : def;
}

const deg = (q: ExvElement): number => Math.round(((num(q["angle"]) * 180) / Math.PI) % 360);

/** Una sola forma girata: senza maniglie, e senza larghezza e altezza da scrivere. */
const turned = (S: readonly ExvElement[]): boolean => S.length === 1 && num(S[0]["angle"]) !== 0;

/** Ciò che il Design mostra della scelta. */
export interface ExvDesign {
  readonly els: readonly ExvElement[];
  readonly name: string;
  /** Il tipo, se il nome non lo dice già. */
  readonly kind: string | null;
  readonly locked: boolean;
  readonly stroke: string | null;
  readonly bg: string | null;
  readonly hasBg: boolean;
  readonly values: Readonly<Record<ExvFieldKey, number | null>>;
  /** I campi che non si mostrano (spessore e testo, se nessuno li ha). */
  readonly shown: readonly ExvFieldKey[];
  readonly off: ReadonlySet<ExvFieldKey>;
}

export class ExvSideOps {
  constructor(
    private readonly side: ExvEditSide,
    private readonly file: () => ExvFile | null,
    private readonly kindName: (e: ExvElement) => string,
  ) {}

  private by(): ById {
    const f = this.file();
    return byId(f?.ok ? f.scene.elements : []);
  }

  private sel(m: ById): ExvElement[] {
    return this.side.selection().map((k) => m.get(k)).filter((e): e is ExvElement => e !== undefined && !e.isDeleted);
  }

  private what(els: readonly ExvElement[], m: ById): string {
    return els.length === 1 ? `«${exvName(els[0], m)}»` : t("exv.what.many", { n: els.length });
  }

  /** La chiave della scelta: un campo scritto per un'altra scelta non vale (`exdSelKey`). */
  selKey(): string {
    return this.side.selection().join("|");
  }

  /** Il Design della scelta, o `null` se non c'è niente di scelto (`exdBody`). */
  design(): ExvDesign | null {
    const m = this.by();
    const S = this.sel(m);
    if (!S.length) return null;
    const E = S.flatMap((q) => [q, ...innerOf(m, q)]);
    const fits = (f: string): ExvElement[] => E.filter((e) => fitsStyle(e.type, f));
    const B = exvBounds(S) ?? [0, 0, 0, 0];
    const one = S.length === 1 ? S[0] : null;
    const name = one ? exvName(one, m) : t("exv.what.many", { n: S.length });
    const kind = one ? this.kindName(one) : null;
    const locked = S.some((q) => q["locked"] === true);
    const sw = fits("strokeWidth");
    const fs = fits("fontSize");
    const values: Record<ExvFieldKey, number | null> = {
      x: B[0],
      y: B[1],
      w: B[2] - B[0],
      h: B[3] - B[1],
      a: same(S, deg),
      sw: same(sw, (e) => num(e["strokeWidth"], 1)),
      op: same(E, (e) => num(e["opacity"], 100)),
      fs: same(fs, (e) => num(e["fontSize"], 20)),
    };
    const shown: ExvFieldKey[] = ["x", "y", "w", "h", "a", ...(sw.length ? (["sw"] as const) : []), "op", ...(fs.length ? (["fs"] as const) : [])];
    const off = new Set<ExvFieldKey>();
    if (locked) for (const k of shown) off.add(k);
    // Una forma girata non si stira, come con le maniglie, che non ci sono: il
    // riquadro che la contiene non ha le sue misure.
    if (turned(S)) {
      off.add("w");
      off.add("h");
    }
    if ((values.w ?? 0) < 1e-6) off.add("w");
    if ((values.h ?? 0) < 1e-6) off.add("h");
    return {
      els: S,
      name,
      kind: kind !== null && kind !== name ? kind : null,
      locked,
      stroke: same(fits("strokeColor"), (e) => hex(e["strokeColor"], "#1e1e1e")),
      bg: same(fits("backgroundColor"), (e) => hex(e["backgroundColor"], "transparent")),
      hasBg: fits("backgroundColor").length > 0,
      values,
      shown,
      off,
    };
  }

  /** Lo stile di un campo, per la scelta e i testi che porta (`exvStyle`). */
  private style(k: "sw" | "op" | "fs", value: number): boolean {
    const m = this.by();
    const S = this.sel(m);
    const f = PROP[k];
    const ch: ExvElement[] = [];
    for (const q of S) for (const e of [q, ...innerOf(m, q)]) {
      if (!fitsStyle(e.type, f) || e["locked"] === true) continue;
      e[f] = value;
      if (e.type === "text" && k === "fs") {
        const c = typeof e["containerId"] === "string" ? m.get(e["containerId"]) : undefined;
        if (c) {
          fitText(c, e);
          ch.push(c);
        } else fitFree(e);
      }
      ch.push(e);
    }
    return ch.length > 0 && this.side.commit(t("exv.act.style", { what: this.what(S, m) }), ch, `exd-${k}:${this.selKey()}`);
  }

  /** Scrive un campo: le misure spostano o stirano tutta la scelta come le maniglie (`exdApply`). */
  apply(k: ExvFieldKey, input: number): boolean {
    const f = EXV_FIELDS[k];
    const m = this.by();
    const S = this.sel(m);
    if (!S.length || !this.side.editable()) return false;
    let x = input;
    if (f.wrap) x = ((x % f.wrap) + f.wrap) % f.wrap;
    if (f.min !== undefined) x = Math.max(f.min, x);
    if (f.max !== undefined) x = Math.min(f.max, x);
    if (k === "sw" || k === "fs") return this.style(k, r2(x));
    if (k === "op") return this.style("op", Math.round(x));
    if (S.some((q) => q["locked"] === true)) return false;
    const all = this.side.moveSet(S.map((q) => q.id));
    const join = `exd-${k}:${this.selKey()}`;
    const done = (key: "exv.act.rotate" | "exv.act.move" | "exv.act.resize", ch: ExvElement[]): boolean => {
      const f2 = this.file();
      const els = f2?.ok ? f2.scene.elements : [];
      const re = rebind(els, m, all).map((id) => m.get(id));
      return this.side.commit(t(key, { what: this.what(S, m) }), [...ch, ...re], join);
    };
    const members = (): ExvElement[] => [...all].map((id) => m.get(id)).filter((e): e is ExvElement => e !== undefined);
    if (k === "a") {
      const rad = r2((x * Math.PI) / 180);
      const ch: ExvElement[] = [];
      for (const q of S) for (const e of [q, ...innerOf(m, q)]) {
        if (r2(num(e["angle"])) === rad) continue;
        e["angle"] = rad;
        ch.push(e);
      }
      return ch.length ? done("exv.act.rotate", ch) : false;
    }
    const B = exvBounds(S);
    if (!B) return false;
    if (k === "x" || k === "y") {
      const dx = k === "x" ? x - B[0] : 0;
      const dy = k === "y" ? x - B[1] : 0;
      if (Math.abs(dx) + Math.abs(dy) < 1e-9) return false;
      for (const q of members()) {
        q.x = r2(num(q.x) + dx);
        q.y = r2(num(q.y) + dy);
      }
      return done("exv.act.move", [...members(), ...freeArrows(m, all)]);
    }
    if (turned(S)) return false;
    // Larghezza e altezza: si stira dall'angolo in alto a sinistra; i testi
    // restano in proporzione, come con le maniglie.
    const W = B[2] - B[0];
    const H = B[3] - B[1];
    const texty = S.some((q) => q.type === "text");
    let sx = 1;
    let sy = 1;
    if (k === "w") {
      if (W < 1e-9) return false;
      sx = x / W;
      if (texty) sy = sx;
    } else {
      if (H < 1e-9) return false;
      sy = x / H;
      if (texty) sx = sy;
    }
    if (Math.abs(sx - 1) < 1e-9 && Math.abs(sy - 1) < 1e-9) return false;
    const mx = (px: number): number => B[0] + (px - B[0]) * sx;
    const my = (py: number): number => B[1] + (py - B[1]) * sy;
    for (const q of members()) {
      if (q.type === "text" && typeof q["containerId"] === "string" && all.has(q["containerId"])) continue;
      if (Array.isArray(q["points"]) && (q["points"] as unknown[]).length) {
        setPts(q, absPts(q).map(([px, py]): Pt => [mx(px), my(py)]));
        continue;
      }
      const nx = mx(num(q.x));
      const ny = my(num(q.y));
      q.width = r2(num(q.width) * sx);
      q.height = r2(num(q.height) * sy);
      q.x = r2(nx);
      q.y = r2(ny);
      if (q.type === "text") q["fontSize"] = r2(Math.max(4, num(q["fontSize"], 20) * sy));
    }
    for (const q of members()) for (const tx of innerOf(m, q)) fitText(q, tx);
    return done("exv.act.resize", members());
  }

  /** Per un campo «Misto»: si parte dal primo elemento (`exdFirst`). */
  first(k: ExvFieldKey): number | null {
    const m = this.by();
    const q = this.sel(m)[0];
    if (!q) return null;
    if (k === "a") return deg(q);
    if (k === "sw") {
      // Il primo che ha un tratto: un testo in cima alla scelta non ne ha uno.
      const line = this.sel(m).find((e) => fitsStyle(e.type, "strokeWidth"));
      return line ? num(line["strokeWidth"], 1) : null;
    }
    if (k === "op") return num(q["opacity"], 100);
    if (k === "fs") {
      const text = this.sel(m).flatMap((e) => [e, ...innerOf(m, e)]).find((e) => e.type === "text");
      return text ? num(text["fontSize"], 20) : null;
    }
    return null;
  }

  /** Un passo col meno e col più (Maiusc: dieci), da ciò che c'è scritto nel campo (`exdStep`). */
  step(k: ExvFieldKey, written: string, was: string, dir: number, big: boolean): boolean {
    const base = exvParse(written) ?? exvParse(was) ?? this.first(k);
    if (base === null) return false;
    return this.apply(k, base + dir * EXV_FIELDS[k].step * (big ? 10 : 1));
  }

  /** Il lucchetto di una riga dei Livelli: scrive nel file, con ciò che porta (`exlLock`). */
  lock(id: string): boolean {
    const m = this.by();
    const q = m.get(id);
    if (!q || q.isDeleted || !this.side.editable()) return false;
    const on = q["locked"] !== true;
    const all = [...this.side.moveSet([id])].map((k) => m.get(k)).filter((e): e is ExvElement => e !== undefined);
    for (const e of all) e["locked"] = on;
    if (on) this.side.select(this.side.selection().filter((k) => k !== id));
    return this.side.commit(t(on ? "exv.act.lock" : "exv.act.unlock", { what: this.what([q], m) }), all);
  }
}
