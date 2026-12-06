// Memoria e disposizione delle etichette del grafo (portato da `PLAN-ui/graph.js`, T5).
// Nessuna dipendenza dal DOM né da `apps/client/src/graph/`.

export const LAB_GRACE = 2400;
export const LAB_MOVE = 900;
export const LAB_WAIT = 1100;
export const LAB_WAIT_NEAR = 250;

export type LabelSide = 0 | 1 | 2 | 3;

export interface LabelState {
  a: number;
  on: boolean;
  was: boolean;
  side: LabelSide;
  ps: LabelSide;
  sb: number;
  tier: 0 | 1 | 2;
  px: number;
  tw: number;
  bad: number;
}

export interface LabelPlacement {
  i: number;
  side: LabelSide;
  tier: 0 | 1 | 2;
  px: number;
  tw: number;
  bad: number;
}

export interface LabelNodeMeta {
  title: string;
  deg: number;
  kind: string;
  id: string;
  open?: boolean;
}

export interface LabelInput {
  n: number;
  sx: ArrayLike<number>;
  sy: ArrayLike<number>;
  rr: ArrayLike<number>;
  a: ArrayLike<number>;
  meta: readonly LabelNodeMeta[];
  neighborsOf?: (i: number) => Iterable<number>;
  match: ReadonlySet<number> | null;
  cen: number;
  seed: string | null;
  pathSet?: ReadonlySet<number> | null;
  pathEnds?: ReadonlySet<number> | null;
  k: number;
  camX?: number;
  camY?: number;
  hot?: boolean;
  paused?: boolean;
  rest: boolean;
  dt: number;
  busy: boolean;
  labelDensity: number;
  labelSize: number;
  sfumato: boolean;
  W: number;
  H: number;
  fontFamily: string;
}

export interface LabelMemory {
  lab: Map<number, LabelState>;
  wait: Map<number, number>;
  labT: number;
  labK: number;
  labCam: number;
  labCamT: number;
  labDirty: boolean;
  ready2: boolean;
  labMov: boolean;
}

export type MeasureTextFn = (text: string, font: string) => number;

export function createLabelMemory(): LabelMemory {
  return {
    lab: new Map(),
    wait: new Map(),
    labT: 0,
    labK: Number.NaN,
    labCam: Number.NaN,
    labCamT: -1e9,
    labDirty: true,
    ready2: false,
    labMov: false,
  };
}

const SIDES: readonly LabelSide[] = [0, 1, 2, 3];

export function placeLabels(
  input: LabelInput,
  memory: LabelMemory,
  measure: MeasureTextFn,
): LabelPlacement[] {
  const { n, sx, sy, rr, a, meta, match, cen, seed, k, rest, dt, busy, labelDensity, labelSize, sfumato, W, H, fontFamily } = input;
  const out: LabelPlacement[] = [];
  const far = n > 400 ? 0.3 : 0.12;
  const wanted = new Set<number>();
  const wait = new Map<number, number>();
  if (cen >= 0 && cen < n) {
    wanted.add(cen);
    if (input.neighborsOf) {
      for (const nb of input.neighborsOf(cen)) wanted.add(nb);
    }
  }
  if (input.pathSet) {
    for (const i of input.pathSet) wanted.add(i);
  }
  if (labelDensity <= 0.01 && !wanted.size) {
    memory.wait = wait;
    return out;
  }

  const need = Math.max(
    0,
    Math.round(
      (0.5 - labelDensity) * 8 +
        (k > 1.05 ? 0 : k > 0.8 ? 1 : k > 0.5 ? 2 : 3) +
        (n > 40 ? 1 : -2) +
        (n > 400 ? 2 : 0),
    ),
  );
  const hub = Math.max(4, need + 2);

  const cells = new Map<number, number[]>();
  const boxes: [number, number, number, number, number][] = [];
  const each = (b: [number, number, number, number, number], fn: (key: number) => boolean): boolean => {
    for (let cy = b[1] >> 6, y1 = b[3] >> 6; cy <= y1; cy++) {
      for (let cx = b[0] >> 6, x1 = b[2] >> 6; cx <= x1; cx++) {
        if (fn(cy * 4096 + cx)) return true;
      }
    }
    return false;
  };
  const put = (b: [number, number, number, number, number]) => {
    const id = boxes.push(b) - 1;
    each(b, (key) => {
      const l = cells.get(key);
      if (l) l.push(id);
      else cells.set(key, [id]);
      return false;
    });
  };
  const hits = (b: [number, number, number, number, number], self: number): boolean =>
    each(b, (key) => {
      const l = cells.get(key);
      if (l) {
        for (let q = 0; q < l.length; q++) {
          const t = boxes[l[q]!]!;
          if (t[4] !== self && b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]) return true;
        }
      }
      return false;
    });

  interface Candidate {
    i: number;
    strong: boolean;
    near: boolean;
    prev: LabelState | undefined;
    held: boolean;
    pri: number;
  }
  const cand: Candidate[] = [];
  for (let i = 0; i < n; i++) {
    const m = meta[i];
    if (!m || a[i]! < 0.5) continue;
    const x = sx[i]!;
    const y = sy[i]!;
    if (x < -60 || x > W + 60 || y < -30 || y > H + 30) continue;
    if (n <= 3000) {
      const r = rr[i]! + 1.5;
      put([x - r, y - r, x + r, y + r, i]);
    }
    if (!m.title || (match && !match.has(i))) continue;
    const strong = i === cen || (seed !== null && m.id === seed) || Boolean(input.pathEnds?.has(i));
    const near = wanted.has(i);
    const prev = memory.lab.get(i);
    const held = Boolean(prev && prev.was);
    if (!strong && !near && (busy || k < far || m.deg < need || labelDensity <= 0.01)) continue;
    cand.push({
      i,
      strong,
      near,
      prev,
      held,
      pri:
        (strong ? 1e6 : 0) +
        (near ? 5e3 : 0) +
        m.deg * 10 +
        (m.kind === "note" && m.open ? 40 : 0) +
        (held ? (rest ? 150 : 1e5) : 0),
    });
  }
  cand.sort((a, b) => b.pri - a.pri);
  if (cand.length > 320) cand.length = 320;

  for (const l of cand) {
    const i = l.i;
    const m = meta[i]!;
    const x = sx[i]!;
    const y = sy[i]!;
    const tier: 0 | 1 | 2 = l.strong ? 2 : l.near || m.deg >= hub ? 1 : 0;
    const px = (tier === 2 ? 12.5 : tier === 1 ? 12 : 11.5) * labelSize;
    const prev = l.prev;
    const font = `${tier === 2 ? 600 : tier === 1 ? 500 : 400} ${px}px ${fontFamily}`;
    const tw = measure(m.title, font);
    const hw = tw / 2 + 3;
    const th = px + 3;
    const gap = (sfumato ? rr[i]! * 0.9 : rr[i]!) + 3;
    const at = (s: LabelSide, ix: number, iy: number): [number, number, number, number, number] =>
      s === 0
        ? [x - hw + ix, y + gap + iy, x + hw - ix, y + gap + th - iy, -1]
        : s === 1
          ? [x - hw + ix, y - gap - th + iy, x + hw - ix, y - gap - iy, -1]
          : s === 2
            ? [x + gap + 1 + ix, y - th / 2 + iy, x + gap + tw + 7 - ix, y + th / 2 - iy, -1]
            : [x - gap - tw - 7 + ix, y - th / 2 + iy, x - gap - 1 - ix, y + th / 2 - iy, -1];

    let side: LabelSide | -1 = -1;
    let bad = 0;
    if (l.held && !rest && prev) {
      side = prev.side;
      if (hits(at(side, Math.min(hw * 0.4, 16), 3), i)) {
        bad = (prev.bad || 0) + dt;
        if (bad > LAB_MOVE) {
          for (const s of SIDES) {
            if (s !== side && !hits(at(s, -3, -1), i)) {
              side = s;
              bad = 0;
              break;
            }
          }
        }
        if (bad > LAB_GRACE && !l.strong) continue;
      } else {
        bad = Math.max(0, (prev.bad || 0) - dt * 0.5);
      }
    } else if (!rest && !l.strong) {
      for (const s of SIDES) {
        if (!hits(at(s, -3, -1), i)) {
          side = s;
          break;
        }
      }
      if (side < 0) continue;
      const t = (memory.wait.get(i) || 0) + dt;
      if (t < (l.near ? LAB_WAIT_NEAR : LAB_WAIT)) {
        wait.set(i, t);
        continue;
      }
    } else {
      if (l.held && prev && !hits(at(prev.side, 2, 1), i)) side = prev.side;
      else {
        for (const s of SIDES) {
          if (!hits(at(s, 0, 0), i)) {
            side = s;
            break;
          }
        }
      }
      if (side < 0) {
        if (!l.strong) continue;
        side = l.held && prev ? prev.side : 0;
      }
    }
    if (side === -1) continue;
    put(at(side, 0, 0));
    out.push({ i, side, tier, px, tw, bad });
  }
  memory.wait = wait;
  return out;
}

export function tickLabels(
  memory: LabelMemory,
  now: number,
  input: Omit<LabelInput, "rest" | "dt">,
  measure: MeasureTextFn,
  reduced: boolean,
): { more: boolean } {
  let more = false;
  const ck = input.k + input.W + (input.camX ?? 0) * 0.001 + (input.camY ?? 0) * 0.0013;
  const lk2 =
    ck +
    (input.cen + 2) * 7 +
    (input.match ? input.match.size : -1) * 0.5 +
    input.labelDensity * 13;
  if (memory.labCam !== ck) {
    memory.labCam = ck;
    memory.labCamT = now;
  }
  const moving = Boolean(input.hot && !input.paused) || now - memory.labCamT < 180;
  if (memory.labDirty || (moving ? now - memory.labT > 125 : memory.labK !== lk2 || memory.labMov)) {
    const dt = Math.min(250, Math.max(0, now - memory.labT));
    for (const v of memory.lab.values()) {
      v.was = v.on;
      v.on = false;
    }
    const placements = placeLabels({ ...input, rest: !moving, dt }, memory, measure);
    for (const l of placements) {
      const v = memory.lab.get(l.i);
      if (v) {
        if (v.side !== l.side) {
          v.ps = v.side;
          v.sb = v.a > 0.05 ? 0 : 1;
        }
        v.on = true;
        v.side = l.side;
        v.tier = l.tier;
        v.px = l.px;
        v.tw = l.tw;
        v.bad = l.bad;
      } else {
        memory.lab.set(l.i, {
          a: memory.lab.size || !memory.ready2 ? 0 : 1,
          on: true,
          was: false,
          side: l.side,
          ps: l.side,
          sb: 1,
          tier: l.tier,
          px: l.px,
          tw: l.tw,
          bad: 0,
        });
      }
    }
    memory.labT = now;
    memory.labK = lk2;
    memory.labDirty = false;
    memory.ready2 = true;
    memory.labMov = moving;
  }
  if (memory.labMov) more = true;

  for (const [i, v] of memory.lab) {
    if (i >= input.n) {
      memory.lab.delete(i);
      continue;
    }
    const to = v.on ? 1 : 0;
    if (v.a !== to) {
      v.a += (to - v.a) * (reduced ? 1 : to ? 0.12 : 0.16);
      if (Math.abs(to - v.a) < 0.03) v.a = to;
      else more = true;
      if (!v.on && v.a === 0) {
        memory.lab.delete(i);
        continue;
      }
    }
    if (v.sb < 1) {
      v.sb = reduced ? 1 : Math.min(1, v.sb + 0.085);
      if (v.sb < 1) more = true;
    }
  }
  return { more };
}
