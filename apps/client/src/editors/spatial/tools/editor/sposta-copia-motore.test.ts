// Spostare comodo nel Semplice con il motore del disegno (Piano 8 T5): la
// Selezione Semplice passa dal motore (`motore/gesti.ts`), che al rilascio
// chiede a `rilascioDelMotore` se il gesto diventa una copia con Alt, e
// all'esito scritto a `mossaDelMotoreScritta` di ricordare la mossa.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../arrange", () => ({ duplicateOps: vi.fn(() => ({ ops: ["copia"] })) }));

import type { DrawingOutcome } from "../../../../host/contract";
import { duplicateOps } from "../arrange";
import type { Unit } from "../hit";
import { createSimpleMoveTracker, mossaDelMotoreScritta, rilascioDelMotore } from "./sposta-copia";
import type { MotoreGesture } from "./types";

const UNITS = [{ key: "r1" }] as unknown as readonly Unit[];

function gesto(over: Partial<MotoreGesture> = {}): MotoreGesture {
  return { tool: "select", intent: "move", matrix: [1, 0, 0, 1, 40, 20], units: UNITS, ended: false, last: null, ...over } as unknown as MotoreGesture;
}

function contesto(over: Record<string, unknown> = {}) {
  const ctx = {
    workspace: "simple",
    folio: undefined,
    alt: false,
    engine: { model: {} },
    withLabels: (units: readonly Unit[]) => units,
    newIds: () => () => "n1",
    arrange: vi.fn(() => []),
    boundsOf: () => ({ min: [20, 20], max: [60, 50] }),
    announce: vi.fn(),
    objects: () => "",
    lastSimpleMove: createSimpleMoveTracker(),
    keepLastSimpleMove: false,
    moveSelection: vi.fn(),
    motoreCancel: vi.fn(),
    selectedUnits: () => UNITS,
    moveFeedback: { hide: vi.fn(), update: vi.fn() },
    ...over,
  };
  return ctx;
}

const scritto = (over: Partial<DrawingOutcome> = {}): DrawingOutcome => ({ revision: "2", preview: null, ops: "[]", selection: ["r1"], losses: [], refused: null, frame: null, ...over }) as DrawingOutcome;

describe("tools/editor/sposta-copia sul motore (Piano 8 T5)", () => {
  beforeEach(() => vi.mocked(duplicateOps).mockClear());

  it("senza Alt il rilascio va al motore, e la mossa diventa l'ultima solo quando l'esito è scritto", () => {
    const ctx = contesto();
    const g = gesto();
    expect(rilascioDelMotore(ctx as never, g)).toBe(false);
    expect(ctx.moveFeedback.hide).toHaveBeenCalled();
    expect(ctx.motoreCancel).not.toHaveBeenCalled();
    expect(ctx.lastSimpleMove.get()).toBeNull();
    mossaDelMotoreScritta(ctx as never, g, scritto());
    expect(ctx.lastSimpleMove.get()).toEqual({ dx: 40, dy: 20, copia: false });
  });

  it("un esito rifiutato o senza operazioni non diventa l'ultima mossa", () => {
    for (const esito of [scritto({ refused: "locked" }), scritto({ ops: null })]) {
      const ctx = contesto();
      const g = gesto();
      rilascioDelMotore(ctx as never, g);
      mossaDelMotoreScritta(ctx as never, g, esito);
      expect(ctx.lastSimpleMove.get()).toBeNull();
    }
  });

  it("con Alt il gesto si annulla nel motore e nascono le copie allo stesso passo, ricordate come copia", () => {
    const ctx = contesto({ alt: true });
    const g = gesto();
    expect(rilascioDelMotore(ctx as never, g)).toBe(true);
    expect(ctx.motoreCancel).toHaveBeenCalledWith(g);
    expect(vi.mocked(duplicateOps).mock.calls[0]![2]).toBe(40);
    expect(vi.mocked(duplicateOps).mock.calls[0]![3]).toBe(20);
    expect(ctx.arrange).toHaveBeenCalledWith("draw.cornice.move.copied.one", { ops: ["copia"] }, { min: [60, 40], max: [100, 70] });
    expect(ctx.keepLastSimpleMove).toBe(false);
    expect(ctx.lastSimpleMove.get()).toEqual({ dx: 40, dy: 20, copia: true });
  });

  it("fuori dallo spostamento Semplice, o senza traslazione, il rilascio resta del motore", () => {
    const casi: [Record<string, unknown>, Partial<MotoreGesture>][] = [
      [{ alt: true, workspace: "full" }, {}],
      [{ alt: true, folio: {} }, {}],
      [{ alt: true }, { intent: "resize" }],
      [{ alt: true }, { tool: "rect" as never }],
      [{ alt: true }, { matrix: null }],
      [{ alt: true }, { matrix: [1, 0, 0, 1, 0, 0] }],
      [{ alt: true }, { matrix: [2, 0, 0, 2, 10, 10] }],
    ];
    for (const [over, g] of casi) {
      const ctx = contesto(over);
      expect(rilascioDelMotore(ctx as never, gesto(g))).toBe(false);
      expect(ctx.motoreCancel).not.toHaveBeenCalled();
      expect(duplicateOps).not.toHaveBeenCalled();
    }
  });
});
