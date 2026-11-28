// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { GridEngine } from "./engine";
import { DEFAULT_MEASURES, readMeasures } from "./engine-parts";
import { bytesHost, settle } from "./test-support";

afterEach(() => {
  document.body.replaceChildren();
});

function host(style: string): HTMLElement {
  const element = document.createElement("div");
  element.style.cssText = style;
  document.body.append(element);
  return element;
}

describe("le misure di serie della griglia", () => {
  it("senza proprietà sono quelle del foglio aperto", () => {
    expect(readMeasures(host(""))).toEqual(DEFAULT_MEASURES);
  });

  it("il contenitore le cambia; un valore che non si legge o fuori misura resta di serie", () => {
    expect(readMeasures(host("--grid-row-height: 34; --grid-row-header: 30; --grid-column-header: 22"))).toEqual({
      rowHeight: 34,
      rowHeader: 30,
      columnHeader: 22,
    });
    expect(readMeasures(host("--grid-row-height: 0; --grid-row-header: tanto; --grid-column-header: 9999"))).toEqual(DEFAULT_MEASURES);
    // Senza intestazioni si può: lo spazio è zero, ma una riga alta zero no.
    expect(readMeasures(host("--grid-row-header: 0; --grid-column-header: 0"))).toEqual({ ...DEFAULT_MEASURES, rowHeader: 0, columnHeader: 0 });
  });

  it("la griglia aperta nella scheda della nota usa le misure del contenitore", async () => {
    const parent = host("--grid-row-height: 34; --grid-row-header: 30; --grid-column-header: 22");
    const grid = bytesHost();
    const engine = new GridEngine(parent, {
      surfaceId: "nota",
      formatId: "xlsx",
      revision: "sha256:file",
      documentId: "conti.xlsx",
      onChange: () => {},
      onSelectionChange: () => {},
      grid: grid.host,
    });
    const viewport = parent.querySelector<HTMLElement>(".grid-viewport")!;
    Object.defineProperties(viewport, {
      clientWidth: { configurable: true, value: 600 },
      clientHeight: { configurable: true, value: 300 },
    });
    engine.setDoc("");
    await settle();
    const rowHeader = parent.querySelector<HTMLElement>(".grid-row-header")!;
    const columnHeader = parent.querySelector<HTMLElement>(".grid-column-header")!;
    expect(rowHeader.style.width).toBe("30px");
    expect(rowHeader.style.height).toBe("34px");
    expect(columnHeader.style.height).toBe("22px");
    engine.destroy();
  });
});
