// @vitest-environment happy-dom
// «Effetto…» (`effect.dialog` di VectorCraft): scegliere dal menu un effetto che la pila del
// primo oggetto scelto ha già chiede prima se modificarlo o aggiungerne un altro. «Modifica» apre
// la sua finestra coi valori che ha e OK manda `effect.setParams` al suo posto; «Aggiungi nuovo»
// apre la finestra coi valori di serie e OK manda `effect.apply`. Un effetto che non c'è ancora
// apre la finestra subito. È la prova della riga `interfaccia` effect.dialog di effetti.json.

import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../strings";
import { openLifetime } from "../../../../../ui/lifetime";
import type { MotoreDelDisegno } from "../../../motore/gesti";
import type { SessioneMotore } from "../../../motore/sessione";
import { apri } from "../../index";
import { indiceDi } from "../../indice";
import indiceGenerato from "../../indice.generated.json";

/// La domanda a schermo, e il pulsante con cui si risponde.
const domanda = (): HTMLElement | null => document.querySelector<HTMLElement>(".draw-effect-exists-dialog");
const rispondi = async (azione: string): Promise<void> => {
  await vi.waitFor(() => expect(domanda()).not.toBeNull());
  expect(domanda()!.textContent).toContain(t("draw.effectExists.title"));
  domanda()!.querySelector<HTMLButtonElement>(`[data-action="${azione}"]`)!.click();
};

const IRRUVIDISCI = { id: "distort.roughen", params: { size: 9, detail: 10 }, visible: true };

function completoVero(applicati: readonly unknown[]) {
  const esito = { revision: "1", preview: null, ops: "[]", selection: ["k1"], losses: [], refused: null, frame: null };
  const pila = { applied: [{ effects: applicati, items: [] }] };
  const comando = vi.fn((passo: { readonly id: string; readonly value?: unknown }) =>
    Promise.resolve(passo.id === "disegno.effect.list" ? { ...esito, ops: null, reading: pila } : esito),
  );
  const sessione = { comandi: vi.fn(() => Promise.resolve([])), comando } as unknown as SessioneMotore;
  const motore = { adesso: () => sessione, pronta: () => Promise.resolve(sessione), assente: () => null } as unknown as MotoreDelDisegno;
  const completo = apri(
    { motore, life: openLifetime() } as never,
    {
      indice: () => Promise.resolve(indiceDi(indiceGenerato as never)),
      prepara: () => Promise.resolve("pronta"),
      moduli: { "./famiglie/effetti/index.ts": () => Promise.resolve({ default: { registra: () => undefined } }) },
      tasti: { selezione: () => ["k1"], annuncia: vi.fn(), leggi: () => [], commit: () => true, seleziona: () => undefined } as never,
    } as never,
  );
  const voce = async (id: string) =>
    (await completo.ricerca(() => ["k1"], { strumento: vi.fn(), client: vi.fn(), riprova: vi.fn() } as never))!.find((v) => v.key === id)!;
  const ok = async (): Promise<void> => {
    const pulsante = await vi.waitFor(() => {
      const trovato = document.querySelector<HTMLButtonElement>('.draw-effect-dialog [data-action="ok"]');
      expect(trovato?.disabled).toBe(false);
      return trovato!;
    });
    pulsante.click();
  };
  const mandati = () => comando.mock.calls.map(([passo]) => passo).filter((passo) => passo.id !== "disegno.effect.list");
  return { completo, voce, ok, mandati };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("Effetto… con un effetto già applicato (effect.dialog)", () => {
  it("«Modifica» apre la finestra coi suoi valori e OK cambia quello che c'è", async () => {
    const { completo, voce, ok, mandati } = completoVero([IRRUVIDISCI]);
    (await voce("distort.roughen")).run();
    await rispondi("edit");
    await ok();
    await vi.waitFor(() => expect(mandati().some((passo) => passo.id === "disegno.effect.setParams")).toBe(true));
    const cambio = mandati().find((passo) => passo.id === "disegno.effect.setParams" && !(passo as { preview?: boolean }).preview)!;
    expect(cambio.value).toMatchObject({ index: 0, item: null });
    expect(mandati().some((passo) => passo.id === "disegno.effect.apply")).toBe(false);
    completo.chiudi();
  });

  it("«Aggiungi nuovo» apre la finestra coi valori di serie e OK ne aggiunge un altro", async () => {
    const { completo, voce, ok, mandati } = completoVero([IRRUVIDISCI]);
    (await voce("distort.roughen")).run();
    await rispondi("add");
    await ok();
    await vi.waitFor(() => expect(mandati().some((passo) => passo.id === "disegno.effect.apply")).toBe(true));
    expect(mandati().some((passo) => passo.id === "disegno.effect.setParams")).toBe(false);
    completo.chiudi();
  });

  it("Esc non è una risposta: non si apre nessuna finestra e non parte niente", async () => {
    const { completo, voce, mandati } = completoVero([IRRUVIDISCI]);
    (await voce("distort.roughen")).run();
    await vi.waitFor(() => expect(domanda()).not.toBeNull());
    domanda()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(domanda()).toBeNull());
    await new Promise((r) => setTimeout(r, 20));
    expect(document.querySelector(".draw-effect-dialog")).toBeNull();
    expect(mandati()).toEqual([]);
    completo.chiudi();
  });

  it("un effetto che la pila non ha apre la finestra senza domanda", async () => {
    const { completo, voce, ok, mandati } = completoVero([]);
    (await voce("distort.roughen")).run();
    await ok();
    await vi.waitFor(() => expect(mandati().some((passo) => passo.id === "disegno.effect.apply")).toBe(true));
    expect(domanda()).toBeNull();
    completo.chiudi();
  });
});
