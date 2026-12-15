// @vitest-environment happy-dom
// «Tutto per questa scelta» nel Completo col motore: finché le righe del
// motore non arrivano il pulsante dice `aria-busy`, e il conto è quello del
// client; arrivate (o col motore che non risponde) l'attesa finisce.

import { afterEach, describe, expect, it } from "vitest";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import type { EditorContext } from "../context";
import type { RigaTuttoPer } from "./command-search";
import { createDesignTesta } from "./design-testa";

let owner: Lifetime | null = null;

afterEach(() => {
  owner?.close();
  owner = null;
  document.body.replaceChildren();
});

function fingi(tuttoPer: () => Promise<readonly RigaTuttoPer[] | null>) {
  const root = document.createElement("div");
  const panel = document.createElement("div");
  root.append(panel);
  document.body.append(root);
  owner = openLifetime();
  const ctx = {
    root,
    stage: root,
    panel: { element: panel },
    workspace: "full",
    selection: ["a"],
    selectedUnits: () => [{ role: "shape" }],
    selectionGroups: () => [],
    has: () => true,
    editable: () => true,
    engine: { model: { root: {} }, revision: () => 1 },
    completoVoci: () => ({ tuttoPer }),
    completoMotore: () => ({ conMotore: () => true }),
  } as unknown as EditorContext;
  const testa = createDesignTesta(ctx, owner);
  const all = (): HTMLButtonElement => testa.element.querySelector<HTMLButtonElement>('[data-design-testa="all"]')!;
  const conto = (): number => Number(all().querySelector("b")!.textContent);
  return { testa, all, conto };
}

const riga = (key: string): RigaTuttoPer => ({ key, label: key, path: "Oggetto", disabled: false, finestra: false, run: () => undefined });

describe("«Tutto per questa scelta» mentre il motore risponde", () => {
  it("dice aria-busy finché le righe non arrivano, poi mostra il loro conto", async () => {
    let rispondi: (righe: readonly RigaTuttoPer[] | null) => void = () => undefined;
    const { testa, all, conto } = fingi(() => new Promise((ok) => (rispondi = ok)));
    testa.sync();
    expect(all().getAttribute("aria-busy")).toBe("true");
    rispondi([riga("uno"), riga("due")]);
    await Promise.resolve();
    await Promise.resolve();
    expect(all().hasAttribute("aria-busy")).toBe(false);
    expect(conto()).toBe(2);
  });

  it("col motore che non risponde l'attesa finisce e resta il conto del client", async () => {
    let rispondi: (righe: readonly RigaTuttoPer[] | null) => void = () => undefined;
    const { testa, all, conto } = fingi(() => new Promise((ok) => (rispondi = ok)));
    testa.sync();
    const delClient = conto();
    rispondi(null);
    await Promise.resolve();
    await Promise.resolve();
    expect(all().hasAttribute("aria-busy")).toBe(false);
    expect(conto()).toBe(delClient);
  });
});
