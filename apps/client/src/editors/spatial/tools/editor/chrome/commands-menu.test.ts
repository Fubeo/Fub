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
    // Il secondo clic annulla la prima richiesta, il terzo ne fa una nuova. Ogni
    // risposta ha il suo gruppo: si vede quale ha aperto il foglio.
    expect(risposte).toHaveLength(2);
    risposte.forEach((risposta, at) => risposta([{ label: `Gruppo ${at}`, items: [{ label: "Duplica", run: vi.fn() }] }]));
    await settle();
    expect(fogli()).toBe(1);
    expect(document.querySelector(".draw-menu-foglio button span")!.textContent).toBe("Gruppo 1");
  });

  it("chiuso con un clic altrove, il ≡ premuto subito dopo lo riapre; chiuso dal gesto sul ≡, quel clic no", async () => {
    let adesso = 1000;
    const orologio = vi.spyOn(performance, "now").mockImplementation(() => adesso);
    const { ctx, ancora, risposte } = banco();
    const fuori = document.createElement("div");
    document.body.append(fuori);
    const premi = (dove: Element): void => {
      dove.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
    };
    apriMenuDisegno(ctx, ancora);
    risposte[0]!(VOCI);
    await settle();
    expect(fogli()).toBe(1);
    // Un clic sul foglio chiude il menu; il ≡ premuto 120 ms dopo lo riapre.
    premi(fuori);
    await settle();
    expect(fogli()).toBe(0);
    adesso += 120;
    premi(ancora);
    apriMenuDisegno(ctx, ancora);
    expect(risposte).toHaveLength(2);
    risposte[1]!(VOCI);
    await settle();
    expect(fogli()).toBe(1);
    // Il gesto sul ≡ che chiude il menu (la chiusura nello stesso istante della
    // pressione) non lo riapre col clic che segue.
    adesso += 1000;
    premi(ancora);
    premi(fuori);
    await settle();
    expect(fogli()).toBe(0);
    adesso += 80;
    apriMenuDisegno(ctx, ancora);
    expect(risposte).toHaveLength(2);
    orologio.mockRestore();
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
