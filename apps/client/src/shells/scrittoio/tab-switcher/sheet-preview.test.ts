// @vitest-environment happy-dom
// L'anteprima di un foglio nel commutatore (T45): la miniatura con le sue
// righe, un file che non si legge, e la registrazione che finisce con la vita.
import { afterEach, expect, it, vi } from "vitest";

const gridThumb = vi.hoisted(() => vi.fn());
vi.mock("../../../editors/grid/thumb", () => ({ gridThumb }));

import type { ReadOnlyGridPort } from "../../../editors/grid/sola-lettura";
import { Lifetime } from "../../../ui/lifetime";
import { renderSwitcherPreview, resetSwitcherPreviews } from "./preview";
import { mountSheetPreview } from "./sheet-preview";

const port = {} as ReadOnlyGridPort;

async function preview(doc: string): Promise<HTMLElement> {
  const host = document.createElement("aside");
  await renderSwitcherPreview({
    tab: { k: "doc", doc }, label: "Conti", folder: "Dati", where: "aperto", host, signal: new AbortController().signal,
  });
  return host;
}

const rows = (host: HTMLElement) => Array.from(host.querySelectorAll(".sw-meta span"), (row) => row.textContent);

afterEach(() => {
  resetSwitcherPreviews();
  gridThumb.mockReset();
});

it("mostra la miniatura con cartella, fogli e dove si vede", async () => {
  mountSheetPreview(new Lifetime(), port);
  gridThumb.mockImplementation(async () => {
    const element = document.createElement("div");
    element.className = "xl-th";
    return { element, info: "3 fogli" };
  });
  for (const doc of ["Dati/Conti.xlsx", "Dati/Macro.XLSM"]) {
    const host = await preview(doc);
    expect(gridThumb).toHaveBeenLastCalledWith(doc, port, expect.any(AbortSignal));
    expect(host.querySelector(".xl-th")).not.toBeNull();
    expect(rows(host)).toEqual(["Dati", "3 fogli", "aperto"]);
  }
});

it("di un file che non si legge restano le righe, senza miniatura né pagina di nota", async () => {
  mountSheetPreview(new Lifetime(), port);
  for (const broken of [async () => null, async () => { throw new Error("rotto"); }]) {
    gridThumb.mockImplementation(broken);
    const host = await preview("Dati/Rotto.xlsx");
    expect(host.querySelector(".xl-th, .sw-page")).toBeNull();
    expect(rows(host)).toEqual(["Dati", "aperto"]);
  }
});

it("smontata, non legge più i fogli", async () => {
  const life = new Lifetime();
  mountSheetPreview(life, port);
  life.close();
  await preview("Dati/Conti.xlsx");
  expect(gridThumb).not.toHaveBeenCalled();
});
