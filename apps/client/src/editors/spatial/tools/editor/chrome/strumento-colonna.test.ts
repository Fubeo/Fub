// @vitest-environment happy-dom
// Lo strumento scelto segue la parte che la colonna del Completo mostra
// (`strumento-colonna.ts`): al passaggio, non a ogni avviso, e dopo il gesto.

import { afterEach, describe, expect, it, vi } from "vitest";
import { gemelloInColonna, layoutCompleto, MOTORE_PRONTO } from "../../../completo/colonna";
import { TOOLS, type ToolId, type ToolSpec } from "../../registry";
import { seguiLaColonna, type ColonnaDelCompleto } from "./strumento-colonna";

const VECTOR: readonly ToolSpec[] = TOOLS.filter((spec) => spec.spaces.vector !== undefined);
const radici: HTMLElement[] = [];

afterEach(() => {
  for (const radice of radici.splice(0)) radice.remove();
});

/// Un editor finto col Completo: `conMotore` dice la parte della colonna,
/// `aperto` se lo spazio mostra il Completo.
function editor(inizio: { tool?: ToolId; motoreTool?: string | null; conMotore?: boolean } = {}) {
  const root = document.createElement("div");
  document.body.append(root);
  radici.push(root);
  const ctx = {
    root,
    tools: VECTOR,
    tool: inizio.tool ?? ("select" as ToolId),
    motoreTool: inizio.motoreTool ?? null,
    current: null as unknown,
    pressed: null as unknown,
    disposed: false,
    sceltaMotore: vi.fn((id: string | null) => {
      ctx.motoreTool = id;
    }),
    pickTool: vi.fn((id: ToolId) => {
      ctx.tool = id;
    }),
  };
  const stato = { conMotore: inizio.conMotore ?? false, aperto: true };
  const completo: ColonnaDelCompleto = {
    conMotore: () => stato.conMotore,
    gemello: (scelto, offerti) => gemelloInColonna(scelto, stato.conMotore ? layoutCompleto(offerti, MOTORE_PRONTO, true) : layoutCompleto(offerti)),
  };
  const segui = seguiLaColonna(ctx as never, () => (stato.aperto ? completo : null));
  segui.riallinea();
  return { ctx, stato, segui };
}

const turno = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("lo strumento scelto quando la colonna del Completo cambia parte", () => {
  it("il motore che arriva porta la Selezione di Fub alla sua", () => {
    const { ctx, stato, segui } = editor();
    stato.conMotore = true;
    segui.riallinea();
    expect(ctx.sceltaMotore).toHaveBeenCalledExactlyOnceWith("selection");
    expect(ctx.motoreTool).toBe("selection");
  });

  it("uno strumento di Fub passa a quello del motore della sua casella", () => {
    const { ctx, stato, segui } = editor({ tool: "ellipse" });
    stato.conMotore = true;
    segui.riallinea();
    expect(ctx.motoreTool).toBe("rectangle");
  });

  it("il motore che si spegne riporta lo strumento a Fub, nella stessa casella", () => {
    const { ctx, stato, segui } = editor({ motoreTool: "ellipse", conMotore: true });
    stato.conMotore = false;
    segui.riallinea();
    expect(ctx.motoreTool).toBeNull();
    expect(ctx.pickTool).toHaveBeenCalledExactlyOnceWith("rect");
  });

  it("uno strumento del motore senza un gemello di Fub torna alla Selezione", () => {
    const { ctx, stato, segui } = editor({ motoreTool: "lasso", conMotore: true });
    stato.conMotore = false;
    segui.riallinea();
    expect(ctx.motoreTool).toBeNull();
    expect(ctx.tool).toBe("select");
  });

  it("un avviso senza cambio di parte non tocca uno strumento di Fub scelto apposta", () => {
    const { ctx, segui } = editor({ motoreTool: "selection", conMotore: true });
    // La Mano di Fub scelta dal menu del motore: resta.
    ctx.motoreTool = null;
    ctx.tool = "hand";
    segui.riallinea();
    segui.riallinea();
    expect(ctx.sceltaMotore).not.toHaveBeenCalled();
    expect(ctx.pickTool).not.toHaveBeenCalled();
  });

  it("un gesto in corso finisce prima: lo strumento cambia dopo il rilascio", async () => {
    const { ctx, stato, segui } = editor();
    ctx.current = { kind: "marquee" };
    stato.conMotore = true;
    segui.riallinea();
    expect(ctx.sceltaMotore).not.toHaveBeenCalled();
    // Il rilascio di un altro puntatore, a gesto ancora aperto: si aspetta ancora.
    window.dispatchEvent(new Event("pointerup"));
    await turno();
    expect(ctx.sceltaMotore).not.toHaveBeenCalled();
    ctx.current = null;
    window.dispatchEvent(new Event("pointerup"));
    await turno();
    expect(ctx.sceltaMotore).toHaveBeenCalledExactlyOnceWith("selection");
  });

  it("un passaggio annullato durante il gesto non cambia niente", async () => {
    const { ctx, stato, segui } = editor();
    ctx.pressed = { at: { x: 0, y: 0 } };
    stato.conMotore = true;
    segui.riallinea();
    stato.conMotore = false;
    segui.riallinea();
    ctx.pressed = null;
    window.dispatchEvent(new Event("pointerup"));
    await turno();
    expect(ctx.sceltaMotore).not.toHaveBeenCalled();
    expect(ctx.pickTool).not.toHaveBeenCalled();
  });

  it("fuori dal Completo non fa niente; al ritorno segue la parte che trova", () => {
    const { ctx, stato, segui } = editor({ tool: "pen" });
    stato.aperto = false;
    segui.riallinea();
    stato.conMotore = true;
    segui.riallinea();
    expect(ctx.sceltaMotore).not.toHaveBeenCalled();
    stato.aperto = true;
    segui.riallinea();
    expect(ctx.motoreTool).toBe("pencil");
  });

  it("smesso, l'attesa del gesto se ne va", async () => {
    const { ctx, stato, segui } = editor();
    ctx.current = { kind: "marquee" };
    stato.conMotore = true;
    segui.riallinea();
    segui.smetti();
    ctx.current = null;
    window.dispatchEvent(new Event("pointerup"));
    await turno();
    expect(ctx.sceltaMotore).not.toHaveBeenCalled();
  });
});
