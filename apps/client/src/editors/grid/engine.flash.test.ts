// @vitest-environment happy-dom
// Il lampo dopo un comando (Piano 7 T41): le celle su cui ha agito si
// accendono un attimo. Una scrittura a mano, un comando d'aspetto e un altro
// foglio no, e un ridisegno della griglia non lo spegne.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GridCommandOutcome } from "../../host/contract";
import { createManualDriver, setMotionDriver, setMotionPreference, type ManualDriver } from "../../moto";
import type { GridHost } from "./engine";
import { settle, typeInActiveCell, workbookHost, workbookMounted } from "./test-support";

let driver: ManualDriver;

beforeEach(() => {
  driver = createManualDriver();
  setMotionDriver(driver);
});

afterEach(() => {
  driver.advance(5000);
  setMotionDriver(null);
  setMotionPreference("system");
  document.body.replaceChildren();
});

const flashes = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>(".grid-flash")];

/// Il banco con comandi che cambiano la cartella e lasciano `selection`.
function changing(selection: string, active: string) {
  const plain = workbookHost();
  return {
    ...plain,
    host: {
      ...plain.host,
      gridBytesCommand: async (...args: Parameters<GridHost["gridBytesCommand"]>): Promise<GridCommandOutcome> => {
        const outcome = await plain.host.gridBytesCommand(...args);
        return { ...outcome, selection: { sheet: args[2].command.sheet, selection, active } };
      },
    },
  };
}

describe("il lampo dopo un comando", () => {
  it("accende la selezione lasciata dal comando, resta durante un ridisegno e si spegne", async () => {
    const { engine, host, viewport, cell, go } = await workbookMounted(changing("B2:C3", "B2"));
    go(1, 1);
    expect((await engine.run("edit.clearContents")).ok).toBe(true);
    await settle();
    expect(flashes(host)).toHaveLength(1);
    const [flash] = flashes(host);
    const first = cell(1, 1)!;
    expect(parseFloat(flash.style.left)).toBe(parseFloat(first.style.left) - 1);
    expect(parseFloat(flash.style.width)).toBeGreaterThan(parseFloat(first.style.width));

    viewport.scrollTop = 40;
    viewport.dispatchEvent(new Event("scroll"));
    await settle();
    expect(flashes(host)).toEqual([flash]);

    driver.advance(800);
    expect(flashes(host)).toHaveLength(0);
    engine.destroy();
  });

  it("non accende nulla per un comando d'aspetto, una scrittura a mano e il moto ridotto", async () => {
    const { engine, host, viewport, go } = await workbookMounted(changing("B2", "B2"));
    go(1, 1);
    expect((await engine.run("home.bold")).ok).toBe(true);
    await settle();
    expect(flashes(host)).toHaveLength(0);

    typeInActiveCell(host, viewport, "12");
    await settle();
    expect(flashes(host)).toHaveLength(0);

    setMotionPreference("reduced");
    expect((await engine.run("edit.clearContents")).ok).toBe(true);
    await settle();
    expect(flashes(host)).toHaveLength(0);
    engine.destroy();
  });

  it("se ne va col foglio e con lo smontaggio", async () => {
    const { engine, host, go } = await workbookMounted(changing("B2", "B2"));
    go(1, 1);
    await engine.run("edit.clearContents");
    await settle();
    expect(flashes(host)).toHaveLength(1);
    host.querySelectorAll<HTMLButtonElement>(".grid-sheets [role=tab]")[1].click();
    await settle();
    driver.advance(16);
    expect(flashes(host)).toHaveLength(0);

    host.querySelectorAll<HTMLButtonElement>(".grid-sheets [role=tab]")[0].click();
    await settle();
    await engine.run("edit.clearContents");
    await settle();
    expect(flashes(host)).toHaveLength(1);
    const [left] = flashes(host);
    engine.destroy();
    expect(left.isConnected).toBe(false);
  });
});
