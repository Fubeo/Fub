// @vitest-environment happy-dom
// Lo zoom del foglio (`engine-zoom.ts`): l'anteprima che si vede subito, e il
// comando solo che lo scrive.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createManualDriver, setMotionDriver } from "../../moto";
import { ZOOM_QUIET_MS } from "./engine-zoom";
import { settle, workbookHost, workbookMounted } from "./test-support";

/// Una cartella il cui zoom lo tiene il provider, come quella vera.
async function mounted(options: { zoom?: number; drop?: readonly string[] } = {}) {
  let stored = options.zoom ?? 100;
  const grid = workbookHost({
    drop: options.drop,
    window: (window) => { (window.view as { zoom: number }).zoom = stored; },
  });
  let calls = 0;
  const bench = await workbookMounted(grid, "", undefined, { onCommands: () => { calls += 1; } });
  const zooms = () => grid.given
    .filter((request) => request.command.id.startsWith("view.zoom"))
    .map((request) => [request.command.id, JSON.parse(request.command.params)]);
  const wheel = (deltaY: number, extra: WheelEventInit = { ctrlKey: true }) => {
    const event = new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true });
    // happy-dom non porta i tasti nell'evento della rotella.
    for (const [name, value] of Object.entries(extra)) Object.defineProperty(event, name, { value });
    bench.viewport.dispatchEvent(event);
    return event;
  };
  const left = () => parseFloat(bench.cell(0, 1)!.style.left);
  return { ...bench, grid, zooms, wheel, left, calls: () => calls, store: (percent: number) => { stored = percent; } };
}

describe("lo zoom del foglio", () => {
  let driver: ReturnType<typeof createManualDriver>;
  beforeEach(() => {
    driver = createManualDriver();
    setMotionDriver(driver);
  });
  afterEach(() => {
    vi.useRealTimers();
    setMotionDriver(null);
    document.body.replaceChildren();
  });

  it("l'anteprima ridisegna senza comandi, e il rilascio ne manda uno", async () => {
    const b = await mounted();
    const before = b.left();
    for (const percent of [110, 140, 173.4, 150.2]) b.engine.previewZoom(percent);
    expect(b.engine.zoomPercent()).toBe(150.2);
    expect(b.left()).toBeGreaterThan(before);
    await settle();
    expect(b.zooms()).toEqual([]);
    b.store(150);
    b.engine.commitZoom();
    // Finché il foglio non risponde resta ciò che si vede.
    expect(b.engine.zoomPercent()).toBe(150.2);
    await settle();
    expect(b.zooms()).toEqual([["view.zoom", { percent: 150 }]]);
    expect(b.engine.zoomPercent()).toBe(150);
    b.engine.destroy();
  });

  it("due rilasci per la stessa anteprima mandano un comando solo", async () => {
    const b = await mounted();
    b.engine.previewZoom(150);
    b.store(150);
    b.engine.commitZoom();
    b.engine.commitZoom();
    await settle();
    expect(b.zooms()).toEqual([["view.zoom", { percent: 150 }]]);
    b.engine.destroy();
  });

  it("tornare da dove si era partiti non scrive niente", async () => {
    const b = await mounted();
    b.engine.previewZoom(130);
    b.engine.previewZoom(100.3);
    b.engine.commitZoom();
    await settle();
    expect(b.zooms()).toEqual([]);
    expect(b.engine.zoomPercent()).toBe(100);
    b.engine.destroy();
  });

  it("un comando rifiutato rimette lo zoom del file", async () => {
    const b = await mounted();
    b.grid.failCommand({ kind: "bad_args", message: "no" } as never);
    b.engine.previewZoom(130);
    b.engine.commitZoom();
    await settle();
    expect(b.engine.zoomPercent()).toBe(100);
    b.engine.destroy();
  });

  it("una tacca ci arriva con la molla, e scrive una volta alla fine", async () => {
    const b = await mounted();
    b.engine.zoomTo(200);
    driver.advance(48);
    const middle = b.engine.zoomPercent();
    expect(middle).toBeGreaterThan(100);
    expect(middle).toBeLessThan(200);
    expect(b.zooms()).toEqual([]);
    b.store(200);
    driver.advance(3000);
    await settle();
    expect(b.zooms()).toEqual([["view.zoom", { percent: 200 }]]);
    expect(b.engine.zoomPercent()).toBe(200);
    b.engine.destroy();
  });

  it("cambiare foglio mentre la molla corre non zooma quello nuovo", async () => {
    const b = await mounted();
    b.engine.zoomTo(200);
    driver.advance(48);
    const other = b.engine.sheetNames()[1]!;
    const tab = [...b.host.querySelectorAll<HTMLElement>("[role=tab]")].find((each) => each.textContent?.includes(other))!;
    tab.click();
    await settle();
    expect(b.engine.activeSheetId()).not.toBe("s1");
    driver.advance(3000);
    await settle();
    expect(b.engine.zoomPercent()).toBe(100);
    expect(b.zooms()).toEqual([]);
    b.engine.destroy();
  });

  it("Ctrl e la rotella vanno a passi del 10% e scrivono una volta, dopo la quiete", async () => {
    const b = await mounted();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    for (let turn = 0; turn < 3; turn += 1) {
      expect(b.wheel(-120).defaultPrevented).toBe(true);
      vi.advanceTimersByTime(ZOOM_QUIET_MS - 1);
    }
    expect(b.engine.zoomPercent()).toBe(130);
    expect(b.zooms()).toEqual([]);
    b.store(130);
    vi.advanceTimersByTime(1);
    vi.useRealTimers();
    await settle();
    expect(b.zooms()).toEqual([["view.zoom", { percent: 130 }]]);
    b.engine.destroy();
  });

  it("gli spostamenti piccoli di un trackpad si sommano in un passo", async () => {
    const b = await mounted();
    for (let turn = 0; turn < 9; turn += 1) b.wheel(5);
    expect(b.engine.zoomPercent()).toBe(90);
    b.engine.destroy();
  });

  it("la rotella senza Ctrl scorre e basta", async () => {
    const b = await mounted();
    expect(b.wheel(-120, {}).defaultPrevented).toBe(false);
    expect(b.engine.zoomPercent()).toBe(100);
    b.engine.destroy();
  });

  it("in sola lettura la rotella ingrandisce ciò che si vede, senza scriverlo, fino al ritorno in Modifica", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true, advanceTimeDelta: 1 });
    const b = await mounted();
    b.engine.previewZoom(140);
    b.engine.setReadOnly(true);
    expect(b.engine.zoomPercent()).toBe(100);
    const before = b.left();
    expect(b.wheel(-120).defaultPrevented).toBe(true);
    expect(b.engine.zoomPercent()).toBeGreaterThan(100);
    expect(b.left()).toBeGreaterThan(before);
    await vi.advanceTimersByTimeAsync(ZOOM_QUIET_MS * 3);
    expect(b.zooms()).toEqual([]);
    expect(b.engine.zoomPercent()).toBeGreaterThan(100);
    b.engine.setReadOnly(false);
    expect(b.engine.zoomPercent()).toBe(100);
    await vi.advanceTimersByTimeAsync(ZOOM_QUIET_MS * 3);
    expect(b.zooms()).toEqual([]);
    b.engine.destroy();
  });

  it("dove lo zoom non c'è la rotella non zooma", async () => {
    const card = await mounted({ drop: ["view.zoom"] });
    expect(card.wheel(-120).defaultPrevented).toBe(false);
    expect(card.engine.zoomPercent()).toBe(100);
    card.engine.destroy();
  });

  it("la rotella si ferma ai limiti del file", async () => {
    const b = await mounted({ zoom: 395 });
    b.wheel(-120);
    b.wheel(-120);
    expect(b.engine.zoomPercent()).toBe(400);
    b.engine.destroy();
  });

  it("100% e Zoom selezione sono i loro comandi, con la misura che resta tolte le intestazioni", async () => {
    const b = await mounted({ zoom: 50 });
    b.engine.zoomSelection();
    driver.advance(48);
    expect(b.engine.zoomPercent()).toBeGreaterThan(50);
    expect(b.zooms()).toEqual([]);
    driver.advance(3000);
    const shown = b.engine.zoomPercent();
    b.store(shown);
    await settle();
    expect(b.engine.zoomPercent()).toBe(shown);
    b.store(100);
    b.engine.zoom100();
    driver.advance(3000);
    await settle();
    expect(b.engine.zoomPercent()).toBe(100);
    // Già al 100%: niente da scrivere.
    b.engine.zoom100();
    await settle();
    expect(b.zooms()).toHaveLength(2);
    const [selection, whole] = b.zooms();
    expect(selection![0]).toBe("view.zoomToSelection");
    const { viewWidth, viewHeight } = selection![1] as { viewWidth: number; viewHeight: number };
    expect(viewWidth).toBeGreaterThan(0);
    expect(viewWidth).toBeLessThan(900 - 24);
    expect(viewHeight).toBeLessThan(400 - 24);
    expect(whole).toEqual(["view.zoom100", {}]);
    b.engine.destroy();
  });

  it("chiudere il foglio ferma la rotella: niente arriva dopo", async () => {
    const b = await mounted();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    b.wheel(-120);
    b.engine.destroy();
    vi.advanceTimersByTime(ZOOM_QUIET_MS * 2);
    expect(b.zooms()).toEqual([]);
  });
});
