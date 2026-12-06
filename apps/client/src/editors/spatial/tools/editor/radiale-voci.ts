// Le caselle stabili, le puntine e gli archi del menu radiale v30c (Piano 8 T18),
// fedele a `PLAN-ui/sorgenti/svg-v28.js` (`SVR`, `svrPlace`, `svrSync`, `svrPin`).

import type { Workspace } from "../registry";

export type RadialSlotKind = "t" | "c";

export interface RadialWorkspaceSlots {
  readonly tools: readonly [string, string, string];
  readonly colors: readonly [string, string, string];
}

export interface RadialSlotsState {
  readonly slots: Readonly<Record<Workspace, RadialWorkspaceSlots>>;
  readonly pins: Readonly<Record<Workspace, Readonly<Record<string, boolean>>>>;
  readonly used: Readonly<Record<string, number>>;
  readonly tick: number;
}

export const DEFAULT_RADIAL_SLOTS: Readonly<Record<Workspace, RadialWorkspaceSlots>> = {
  simple: {
    tools: ["rect", "pen", "highlighter"],
    colors: ["#1c1f1e", "#d2332b", "#1f6fd0"],
  },
  full: {
    tools: ["rectangle", "pen", "pencil"],
    colors: ["#1c1f1e", "#d2332b", "#1f6fd0"],
  },
};

export function createDefaultRadialState(): RadialSlotsState {
  return {
    slots: {
      simple: {
        tools: [...DEFAULT_RADIAL_SLOTS.simple.tools] as [string, string, string],
        colors: [...DEFAULT_RADIAL_SLOTS.simple.colors] as [string, string, string],
      },
      full: {
        tools: [...DEFAULT_RADIAL_SLOTS.full.tools] as [string, string, string],
        colors: [...DEFAULT_RADIAL_SLOTS.full.colors] as [string, string, string],
      },
    },
    pins: { simple: {}, full: {} },
    used: {},
    tick: 10,
  };
}

function normKey(value: string): string {
  return value.trim().toLowerCase();
}

function sanitizeTriple(raw: unknown, fallback: readonly [string, string, string]): [string, string, string] {
  if (!Array.isArray(raw) || raw.length < 3) return [...fallback] as [string, string, string];
  const out: [string, string, string] = [
    typeof raw[0] === "string" && raw[0].trim() ? raw[0].trim() : fallback[0],
    typeof raw[1] === "string" && raw[1].trim() ? raw[1].trim() : fallback[1],
    typeof raw[2] === "string" && raw[2].trim() ? raw[2].trim() : fallback[2],
  ];
  return out;
}

function sanitizePins(raw: unknown): Record<string, boolean> {
  if (typeof raw !== "object" || raw === null) return {};
  const out: Record<string, boolean> = {};
  for (const key of ["t0", "t1", "t2", "c0", "c1", "c2"]) {
    if ((raw as Record<string, unknown>)[key] === true) out[key] = true;
  }
  return out;
}

/// Legge e pulisce le preferenze salvate del radiale; un valore rotto torna
/// alle caselle di serie senza mescolare gli spazi Semplice e Completo.
export function radialStateOf(value: unknown): RadialSlotsState {
  const def = createDefaultRadialState();
  if (typeof value !== "object" || value === null) return def;
  const raw = value as Record<string, unknown>;
  const rawSlots = typeof raw.slots === "object" && raw.slots !== null ? (raw.slots as Record<string, unknown>) : {};
  const rawPins = typeof raw.pins === "object" && raw.pins !== null ? (raw.pins as Record<string, unknown>) : {};
  const rawUsed = typeof raw.used === "object" && raw.used !== null ? (raw.used as Record<string, unknown>) : {};

  const simpleRaw = typeof rawSlots.simple === "object" && rawSlots.simple !== null ? (rawSlots.simple as Record<string, unknown>) : {};
  const fullRaw = typeof rawSlots.full === "object" && rawSlots.full !== null ? (rawSlots.full as Record<string, unknown>) : {};

  const used: Record<string, number> = {};
  let maxTick = 10;
  for (const [k, v] of Object.entries(rawUsed)) {
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
      used[k] = v;
      if (v > maxTick) maxTick = v;
    }
  }

  return {
    slots: {
      simple: {
        tools: sanitizeTriple(simpleRaw.tools, DEFAULT_RADIAL_SLOTS.simple.tools),
        colors: sanitizeTriple(simpleRaw.colors, DEFAULT_RADIAL_SLOTS.simple.colors),
      },
      full: {
        tools: sanitizeTriple(fullRaw.tools, DEFAULT_RADIAL_SLOTS.full.tools),
        colors: sanitizeTriple(fullRaw.colors, DEFAULT_RADIAL_SLOTS.full.colors),
      },
    },
    pins: {
      simple: sanitizePins(rawPins.simple),
      full: sanitizePins(rawPins.full),
    },
    used,
    tick: maxTick,
  };
}

export interface PlaceResult {
  readonly state: RadialSlotsState;
  readonly placed: boolean;
  readonly allPinned: boolean;
}

/// Inserisce `val` nella casella meno usata non fissata dello spazio `workspace`
/// (`svrPlace`, `svg-v28.js:450`). Se `val` è già presente aggiorna il contatore
/// d'uso senza spostare i posti; se tutte e 3 le caselle sono fissate torna
/// `allPinned: true`.
export function placeInRadialSlot(
  state: RadialSlotsState,
  workspace: Workspace,
  kind: RadialSlotKind,
  val: string,
): PlaceResult {
  if (!val || (kind === "c" && normKey(val) === "none")) {
    return { state, placed: false, allPinned: false };
  }
  const wsSlots = state.slots[workspace];
  const arr = kind === "t" ? wsSlots.tools : wsSlots.colors;
  const keyVal = normKey(val);
  const nextTick = state.tick + 1;
  const usedKey = `${kind}${keyVal}`;
  const nextUsed = { ...state.used, [usedKey]: nextTick };

  if (arr.some((x) => normKey(x) === keyVal)) {
    return {
      state: { ...state, used: nextUsed, tick: nextTick },
      placed: true,
      allPinned: false,
    };
  }

  const wsPins = state.pins[workspace];
  let best = -1;
  let low = Infinity;
  arr.forEach((x, i) => {
    if (wsPins[`${kind}${i}`]) return;
    const u = state.used[`${kind}${normKey(x)}`] ?? 0;
    if (u < low) {
      low = u;
      best = i;
    }
  });

  if (best < 0) {
    return { state, placed: false, allPinned: true };
  }

  const nextArr = [...arr] as [string, string, string];
  nextArr[best] = val;
  const nextWsSlots: RadialWorkspaceSlots =
    kind === "t"
      ? { tools: nextArr, colors: wsSlots.colors }
      : { tools: wsSlots.tools, colors: nextArr };

  return {
    state: {
      ...state,
      slots: { ...state.slots, [workspace]: nextWsSlots },
      used: nextUsed,
      tick: nextTick,
    },
    placed: true,
    allPinned: false,
  };
}

/// Fissa o libera una casella (`t0..t2`, `c0..c2`) nello spazio `workspace`.
export function toggleRadialPin(
  state: RadialSlotsState,
  workspace: Workspace,
  slotId: string,
): RadialSlotsState {
  const prev = state.pins[workspace];
  const nextWsPins = { ...prev, [slotId]: !prev[slotId] };
  if (!nextWsPins[slotId]) delete nextWsPins[slotId];
  return {
    ...state,
    pins: { ...state.pins, [workspace]: nextWsPins },
  };
}
