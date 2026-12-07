// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createManualDriver, setMotionDriver, setMotionPreference } from "../../moto";
import { openLifetime } from "../../ui/lifetime";
import {
  FLOATING_BAR_EXIT_MS,
  FLOATING_BAR_SPRINGS,
  LOCATE_HALO_MS,
  animateFlowGhost,
  exitInterruptible,
  flipHorizontal,
  flyChipToSlot,
  sampleFloatingSpring,
  triggerLocateHalo,
} from "./springs";

describe("kit/floating-bar/springs (T2)", () => {
  let driver: ReturnType<typeof createManualDriver>;

  beforeEach(() => {
    setMotionPreference("system");
    driver = createManualDriver();
    setMotionDriver(driver);
  });

  afterEach(() => {
    setMotionPreference("system");
    setMotionDriver(null);
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("campiona le molle bloom e tile con le costanti v71", () => {
    expect(FLOATING_BAR_SPRINGS.bloom).toEqual({ stiffness: 460, damping: 27 });
    expect(FLOATING_BAR_SPRINGS.tile).toEqual({ stiffness: 560, damping: 31 });
    const bloom = sampleFloatingSpring("bloom");
    expect(bloom.values[0]).toBe(0);
    expect(bloom.values[bloom.values.length - 1]).toBe(1);
    expect(bloom.duration).toBeGreaterThan(100);
  });

  it("exitInterruptible annulla onDone se interrotta a 40 ms da una riapertura", async () => {
    const life = openLifetime();
    const el = document.createElement("div");
    document.body.append(el);
    let stillClosing = true;
    const onDone = vi.fn();

    const cancel = exitInterruptible(
      el,
      {
        kind: "closeRib",
        keyframes: [{ opacity: 1 }, { opacity: 0 }],
        isStillClosing: () => stillClosing,
      },
      onDone,
      life,
    );

    driver.advance(40);
    stillClosing = false;
    cancel();
    driver.advance(FLOATING_BAR_EXIT_MS.closeRib + 50);
    await Promise.resolve();

    expect(onDone).not.toHaveBeenCalled();
    expect(el.style.opacity).toBe("");
    life.close();
  });

  it("exitInterruptible conclude e pulisce gli stili inline se non interrotta", async () => {
    const life = openLifetime();
    const el = document.createElement("div");
    document.body.append(el);
    const onDone = vi.fn();

    exitInterruptible(
      el,
      {
        kind: "closeLibrary",
        keyframes: [{ opacity: 1 }, { opacity: 0 }],
        isStillClosing: () => true,
      },
      onDone,
      life,
    );

    driver.advance(FLOATING_BAR_EXIT_MS.closeLibrary + 10);
    await Promise.resolve();

    expect(onDone).toHaveBeenCalledTimes(1);
    expect(el.style.opacity).toBe("");
    expect(el.style.transform).toBe("");
    life.close();
  });

  it("rispetta motionLevel() === reduced senza lasciare ghost o animazioni appese", () => {
    setMotionPreference("reduced");
    const life = openLifetime();
    const host = document.createElement("div");
    const el = document.createElement("div");
    document.body.append(host, el);

    const onDone = vi.fn();
    exitInterruptible(
      el,
      { kind: "closeMore", keyframes: [{ opacity: 1 }, { opacity: 0 }], isStillClosing: () => true },
      onDone,
      life,
    );
    expect(onDone).toHaveBeenCalledTimes(1);

    const rect = new DOMRect(10, 10, 40, 24);
    flyChipToSlot(rect, new DOMRect(120, 10, 40, 24), "<svg></svg>", "Penna", host, life);
    animateFlowGhost(el, rect, "out", host, life);
    expect(host.querySelectorAll(".fb7-fly-chip, .svb-flow-ghost")).toHaveLength(0);

    let mutated = false;
    flipHorizontal([el], () => {
      mutated = true;
    }, life);
    expect(mutated).toBe(true);
    life.close();
  });

  it("flyChipToSlot e animateFlowGhost rimuovono sempre il nodo al termine e su lifetime.close()", async () => {
    const life = openLifetime();
    const host = document.createElement("div");
    const el = document.createElement("div");
    document.body.append(host, el);

    flyChipToSlot(new DOMRect(0, 0, 30, 20), new DOMRect(100, 0, 30, 20), "<svg></svg>", "Penna", host, life);
    expect(host.querySelectorAll(".fb7-fly-chip")).toHaveLength(1);
    driver.advance(1000);
    await Promise.resolve();
    expect(host.querySelectorAll(".fb7-fly-chip")).toHaveLength(0);

    animateFlowGhost(el, new DOMRect(100, 0, 30, 20), "out", host, life);
    expect(host.querySelectorAll(".svb-flow-ghost")).toHaveLength(1);
    life.close();
    expect(host.querySelectorAll(".svb-flow-ghost")).toHaveLength(0);
  });

  it("triggerLocateHalo accende .fb7-locate-pulse e lo rimuove a LOCATE_HALO_MS o su chiusura", () => {
    vi.useFakeTimers();
    const life = openLifetime();
    const el = document.createElement("button");
    document.body.append(el);

    triggerLocateHalo(el, life);
    expect(el.classList.contains("fb7-locate-pulse")).toBe(true);
    vi.advanceTimersByTime(LOCATE_HALO_MS);
    expect(el.classList.contains("fb7-locate-pulse")).toBe(false);

    triggerLocateHalo(el, life);
    life.close();
    expect(el.classList.contains("fb7-locate-pulse")).toBe(false);
  });
});
