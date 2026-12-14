// @vitest-environment happy-dom
// Il menu ≡ col Disegno completo: le voci arrivano dal motore, e una risposta
// vecchia non apre un menu che nessuno aspetta più.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../../../../../ui/menu";
import { openLifetime } from "../../../../../ui/lifetime";
import type { EditorContext } from "../context";
import { apriMenuDisegno } from "./commands";
import type { VociCompleto } from "./command-search";

function banco() {
  const risposte: Array<(voci: readonly MenuItem[]) => void> = [];
  const completo: VociCompleto = {
    menu: vi.fn(() => new Promise<readonly MenuItem[]>((done) => risposte.push(done))),
    ricerca: vi.fn(async () => null),
  };
  let aperto: VociCompleto | null = completo;
  const ctx = {
    life: openLifetime(),
    disposed: false,
    selection: [],
    completoVoci: () => aperto,
    completoMotore: () => null,
    drawMenuItems: () => [],
    surfaceSize: () => ({ w: 800, h: 600 }),
  } as unknown as EditorContext;
  const ancora = document.createElement("button");
  document.body.append(ancora);
  return { ctx, ancora, risposte, spegni: () => (aperto = null) };
}

const VOCI: MenuItem[] = [{ label: "Oggetto", items: [{ label: "Duplica", run: vi.fn() }] }];
const fogli = (): number => document.querySelectorAll(".draw-menu-foglio").length;
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

describe("il menu ≡ del Completo", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("un secondo clic mentre il motore prepara le voci annulla l'apertura", async () => {
    const { ctx, ancora, risposte } = banco();
    apriMenuDisegno(ctx, ancora);
    apriMenuDisegno(ctx, ancora);
    risposte[0]!(VOCI);
    await settle();
    expect(fogli()).toBe(0);
  });

  it("tre clic aprono un solo menu, quello dell'ultima richiesta", async () => {
    const { ctx, ancora, risposte } = banco();
    apriMenuDisegno(ctx, ancora);
    apriMenuDisegno(ctx, ancora);
    apriMenuDisegno(ctx, ancora);
    for (const risposta of risposte) risposta(VOCI);
    await settle();
    expect(fogli()).toBe(1);
  });

  it("passato al Semplice prima della risposta, il menu del Completo non si apre", async () => {
    const { ctx, ancora, risposte, spegni } = banco();
    apriMenuDisegno(ctx, ancora);
    spegni();
    risposte[0]!(VOCI);
    await settle();
    expect(fogli()).toBe(0);
  });
});
