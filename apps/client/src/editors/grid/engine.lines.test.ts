// @vitest-environment happy-dom
// UX-6402: inserire o eliminare righe e colonne intere lascia la griglia dove
// era. Il motore risponde con la selezione delle righe (A13:XFD13) o delle
// colonne (F1:F1048576) toccate; la vista non corre all'altro capo della
// riga o della colonna, né dopo il comando né dopo Ctrl+Z.
import { afterEach, describe, expect, it } from "vitest";
import type { GridCommandOutcome } from "../../host/contract";
import type { GridHost } from "./engine";
import { settle, workbookHost, workbookMounted } from "./test-support";

afterEach(() => {
  document.body.replaceChildren();
});

/// La selezione che GridCraft lascia dopo ogni comando di righe e colonne,
/// e dopo il loro annulla.
const LEFT: Readonly<Record<string, { selection: string; active: string }>> = {
  "home.deleteRows": { selection: "A13:XFD13", active: "A13" },
  "home.insertRows": { selection: "A13:XFD13", active: "A13" },
  "home.deleteColumns": { selection: "F1:F1048576", active: "F1" },
  "home.insertColumns": { selection: "F1:F1048576", active: "F1" },
  "edit.undo": { selection: "A13:XFD13", active: "A13" },
};

function linesHost() {
  const plain = workbookHost();
  return {
    ...plain,
    host: {
      ...plain.host,
      gridBytesCommand: async (...args: Parameters<GridHost["gridBytesCommand"]>): Promise<GridCommandOutcome> => {
        const [, , request] = args;
        const outcome = await plain.host.gridBytesCommand(...args);
        const left = LEFT[request.command.id];
        return left ? { ...outcome, selection: { sheet: request.command.sheet, ...left } } : outcome;
      },
    },
  };
}

describe("righe e colonne intere", () => {
  for (const id of ["home.deleteRows", "home.insertRows", "home.deleteColumns", "home.insertColumns"]) {
    it(`${id} lascia la griglia dov'era, anche dopo Ctrl+Z`, async () => {
      const { engine, viewport, go } = await workbookMounted(linesHost());
      go(12, 5);
      viewport.scrollTop = 120;
      viewport.dispatchEvent(new Event("scroll"));
      await settle();
      const before = { left: viewport.scrollLeft, top: viewport.scrollTop };

      expect((await engine.run(id)).ok).toBe(true);
      await settle();
      expect({ left: viewport.scrollLeft, top: viewport.scrollTop }).toEqual(before);
      // La selezione è quella del motore, a tutta riga o a tutta colonna.
      expect(engine.selectionRefs().active).toBe(LEFT[id]!.active);

      expect(engine.undo()).toBe(true);
      await settle();
      expect({ left: viewport.scrollLeft, top: viewport.scrollTop }).toEqual(before);
      engine.destroy();
    });
  }

  it("una riga intera fuori vista si porta in vista, senza scorrere di lato", async () => {
    const { engine, viewport, go } = await workbookMounted(linesHost());
    go(12, 5);
    viewport.scrollTop = 0;
    viewport.dispatchEvent(new Event("scroll"));
    await settle();
    viewport.scrollTop = 4_000;
    viewport.dispatchEvent(new Event("scroll"));
    await settle();
    expect((await engine.run("home.deleteRows")).ok).toBe(true);
    await settle();
    expect(viewport.scrollLeft).toBe(0);
    expect(viewport.scrollTop).toBeLessThan(4_000);
    engine.destroy();
  });
});
