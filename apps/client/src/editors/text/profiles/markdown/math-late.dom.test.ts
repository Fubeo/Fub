// @vitest-environment happy-dom
// Le parole di un errore si caricano a parte: se intanto arrivano le macro del
// vault e la formula si legge, l'errore vecchio non deve coprirla.
import { expect, it, vi } from "vitest";

const words = vi.hoisted(() => {
  let open = () => {};
  const gate = new Promise<void>((resolve) => { open = resolve; });
  return { gate, open: () => open(), asked: vi.fn() };
});
vi.mock("./math-errors", async (original) => {
  words.asked();
  await words.gate;
  return original();
});

import { mountMathBlocks, setPreamble } from "./math";

it("l'errore di una resa vecchia non copre la formula sistemata dalle macro", async () => {
  Object.defineProperty(document, "compatMode", { configurable: true, value: "CSS1Compat" });
  const root = document.createElement("div");
  root.innerHTML = '<span class="math-inline" data-tex="\\macroTardi">\\macroTardi</span>';
  document.body.append(root);
  const release = mountMathBlocks(root);
  const formula = root.querySelector<HTMLElement>(".math-inline")!;
  await vi.waitFor(() => expect(words.asked).toHaveBeenCalled(), 5_000);
  setPreamble({ "\\macroTardi": "7" });
  await vi.waitFor(() => expect(formula.dataset.state).toBe("ready"));
  words.open();
  await (await import("./math-errors")).diagnose;
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(formula.dataset.state).toBe("ready");
  release();
  setPreamble({});
});
