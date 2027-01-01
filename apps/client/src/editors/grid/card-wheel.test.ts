// @vitest-environment happy-dom
// La rotella sulla scheda di foglio attiva: il touchpad, le tacche del mouse, e
// lo zoom, che resta della lavagna.
import { afterEach, describe, expect, it } from "vitest";
import { bench, settle, takeBenches, wheel } from "./card-test-support";

afterEach(() => {
  for (const each of takeBenches()) {
    each.lifetime.close();
    each.host.remove();
  }
});

describe("la rotella nella scheda di foglio attiva", () => {
  it("i pezzetti del touchpad si sommano fino a una riga, e il tremolio di lato non sposta le colonne", async () => {
    const b = bench();
    const card = b.mount("live");
    await settle();
    card.enter!();
    const first = () => b.root().querySelector(".grid-row-header")!.textContent;
    for (let turn = 0; turn < 6; turn += 1) wheel(b.root(), 4, { deltaX: turn % 2 === 0 ? 1 : -1 });
    await settle();
    expect(first()).toBe("1");
    wheel(b.root(), 4);
    await settle();
    expect(first()).toBe("2");
    expect(b.root().querySelector(".grid-column-header")!.textContent).toBe("A");
    // Una tacca del mouse muove sempre, anche di lato e con meno di una colonna.
    wheel(b.root(), 0, { deltaX: 53 });
    await settle();
    expect(b.root().querySelector(".grid-column-header")!.textContent).toBe("B");
  });

  it("da attiva, Ctrl+rotella e il pizzico restano della lavagna", async () => {
    const b = bench();
    const card = b.mount("live");
    await settle();
    card.enter!();
    const heard: Event[] = [];
    b.root().parentElement!.addEventListener("wheel", (event) => heard.push(event));
    for (const extra of [{ ctrlKey: true }, { metaKey: true }]) expect(wheel(b.root(), 120, extra).defaultPrevented).toBe(false);
    await settle();
    expect(heard).toHaveLength(2);
    expect(b.root().querySelector(".grid-row-header")!.textContent).toBe("1");
  });
});
