// La fila dei comandi dietro i gesti (`fila.ts`): aspetta, ma non per sempre.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dopoLaFila, TARDA_MS } from "./fila";
import { TEMPO_LIMITE_MS } from "./sessione";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("dopoLaFila", () => {
  it("parte quando la fila è finita, anche se è finita male, e non dice niente se l'attesa è breve", async () => {
    const tarda = vi.fn();
    expect(await dopoLaFila(Promise.resolve(), async () => 1, tarda)).toBe(1);
    expect(await dopoLaFila(Promise.reject(new Error("prima")), async () => 2, tarda)).toBe(2);
    await vi.advanceTimersByTimeAsync(TEMPO_LIMITE_MS * 2);
    expect(tarda).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("una fila che non si libera: lo dice, poi rinuncia, e il lavoro non parte nemmeno dopo", async () => {
    let libera!: () => void;
    const lavoro = vi.fn(async () => 1);
    const tarda = vi.fn();
    const esito = vi.fn();
    void dopoLaFila(new Promise<void>((r) => (libera = r)), lavoro, tarda).then(esito);
    await vi.advanceTimersByTimeAsync(TARDA_MS);
    expect(tarda).toHaveBeenCalledTimes(1);
    expect(esito).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(TEMPO_LIMITE_MS);
    expect(esito).toHaveBeenCalledWith(null);
    libera();
    await vi.advanceTimersByTimeAsync(0);
    expect(lavoro).not.toHaveBeenCalled();
  });

  it("l'errore del lavoro arriva a chi lo ha chiesto", async () => {
    await expect(dopoLaFila(Promise.resolve(), () => Promise.reject(new Error("no")))).rejects.toThrow("no");
  });
});
