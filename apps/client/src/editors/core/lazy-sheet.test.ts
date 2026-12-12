import { describe, expect, it, vi } from "vitest";
import { lazySheetRenderer } from "./bootstrap";
import type { CardContext, CardRenderer, CardView } from "./cards/contract";
import { openLifetime } from "../../ui/lifetime";

// La scheda di foglio arriva con un `import()`: chi entra prima riceve
// `false`, e quando la scheda vera c'è l'entrata deve completarsi.
describe("la scheda di foglio che arriva dopo", () => {
  function setup() {
    let resolve!: (renderer: CardRenderer) => void;
    const real = { enter: vi.fn(() => true), leave: vi.fn(), setMode: vi.fn(), destroy: vi.fn() } as unknown as CardView;
    const renderer = lazySheetRenderer(() => new Promise((done) => (resolve = done)));
    const enterable = vi.fn();
    const context = { lifetime: openLifetime(), enterable } as unknown as CardContext;
    const view = renderer.mount({ id: "n" } as never, {} as HTMLElement, "snapshot", context);
    const arrive = async () => {
      resolve({ kinds: ["sheet"], mount: () => real });
      await new Promise((done) => setTimeout(done, 0));
    };
    return { view, real, enterable, arrive };
  }

  it("un'entrata chiesta prima suona `enterable` appena la scheda vera c'è", async () => {
    const { view, real, enterable, arrive } = setup();
    expect(view.enter?.()).toBe(false);
    await arrive();
    expect(real.enter).toHaveBeenCalled();
    expect(enterable).toHaveBeenCalledTimes(1);
  });

  it("chi è uscito prima non rientra", async () => {
    const { view, real, enterable, arrive } = setup();
    view.enter?.();
    view.leave?.();
    await arrive();
    expect(real.enter).not.toHaveBeenCalled();
    expect(enterable).not.toHaveBeenCalled();
  });
});
