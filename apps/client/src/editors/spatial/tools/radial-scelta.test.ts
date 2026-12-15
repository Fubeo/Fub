// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { setReducedMotionPreference } from "../../../theme/reduced-motion";
import {
  animateRadialCloseGhost,
  animateRadialPicked,
  animateRadialPulse,
  burstTone,
  gelatina,
  showRadialFlash,
  SVR_PICK,
} from "./radial-scelta";

describe("animazione della scelta nel radiale (Piano 8 T21)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    setReducedMotionPreference(false);
    vi.useRealTimers();
  });

  it("gelatina campiona la molla a 240 Hz con superamento attorno a 85 ms", () => {
    const samples = gelatina(SVR_PICK);
    expect(samples.length).toBeGreaterThan(60);
    expect(samples[0]!.x).toBe(0);
    const peak = Math.max(...samples.map((s) => s.x));
    expect(peak).toBeGreaterThan(1.2);
    expect(peak).toBeLessThan(1.45);
  });

  it("burstTone mappa none, currentColor/nero e colori del file", () => {
    expect(burstTone("none")).toBe("danger");
    expect(burstTone("currentColor")).toBe("text");
    expect(burstTone("#1c1f1e")).toBe("text");
    expect(burstTone("#1f6fd0")).toBe("custom");
    expect(burstTone(undefined)).toBe("accent");
  });

  it("con moto ridotto non crea bolle né copie ferme e ripulisce la pillola", () => {
    vi.useFakeTimers();
    setReducedMotionPreference(true);
    const host = document.createElement("div");
    document.body.append(host);

    animateRadialPicked({ host, cx: 200, cy: 200, angleDeg: 90, outer: false, radius: 55.5 });
    expect(host.querySelector(".draw-radial-keep")).toBeNull();

    const ring = document.createElement("div");
    ring.id = "r1";
    ring.setAttribute("role", "menu");
    animateRadialCloseGhost(ring, host, null);
    expect(host.querySelector(".draw-radial-ghost")).toBeNull();

    showRadialFlash(host, "Penna", "", 200, 200);
    expect(host.querySelector(".draw-radial-flash")).not.toBeNull();
    vi.advanceTimersByTime(650);
    expect(host.querySelector(".draw-radial-flash")).toBeNull();
  });

  it("col moto attivo crea copia ferma senza id/role e ripulisce bolla e copia al termine", () => {
    vi.useFakeTimers();
    setReducedMotionPreference(false);
    const host = document.createElement("div");
    document.body.append(host);

    const ring = document.createElement("div");
    ring.id = "ring-1";
    ring.setAttribute("role", "menu");
    const child = document.createElement("button");
    child.id = "item-1";
    child.setAttribute("role", "menuitem");
    ring.append(child);

    animateRadialCloseGhost(ring, host, "#item-1");
    const ghost = host.querySelector<HTMLElement>(".draw-radial-ghost")!;
    expect(ghost).not.toBeNull();
    expect(ghost.getAttribute("aria-hidden")).toBe("true");
    expect(ghost.getAttribute("id")).toBeNull();
    expect(ghost.getAttribute("role")).toBeNull();
    expect(ghost.querySelector("[id]")).toBeNull();
    expect(ghost.querySelector("[role]")).toBeNull();

    animateRadialPicked({ host, cx: 200, cy: 200, angleDeg: 45, outer: false, radius: 55.5, color: "#d2332b", isColorItem: true });
    expect(host.querySelector(".draw-radial-keep")).not.toBeNull();

    const btn = document.createElement("button");
    animateRadialPulse(btn);

    vi.advanceTimersByTime(SVR_PICK + 60);
    expect(host.querySelector(".draw-radial-ghost")).toBeNull();
    expect(host.querySelector(".draw-radial-keep")).toBeNull();
  });

  /// Le animazioni chieste agli elementi: chi, quali fotogrammi e con quali tempi.
  function spiaAnimate() {
    const calls: { el: Element; frames: Keyframe[]; opts: KeyframeAnimationOptions }[] = [];
    const proto = Element.prototype as unknown as { animate?: unknown };
    const had = proto.animate;
    proto.animate = function (this: Element, frames: Keyframe[], opts: KeyframeAnimationOptions) {
      calls.push({ el: this, frames, opts });
      return { cancel() {}, finished: new Promise(() => {}) } as unknown as Animation;
    };
    return { calls, restore: () => (proto.animate = had) };
  }

  it("lo sfondo dello spicchio scelto resta nella copia e sparisce in 90 ms con SVR_FAST", () => {
    vi.useFakeTimers();
    const spia = spiaAnimate();
    const host = document.createElement("div");
    document.body.append(host);
    const tile = document.createElementNS("http://www.w3.org/2000/svg", "path");
    tile.setAttribute("class", "draw-radial-hw draw-radial-hw-hot");
    animateRadialPicked({ host, cx: 200, cy: 200, angleDeg: 0, outer: false, radius: 55.5, tile });
    const kept = host.querySelector(".draw-radial-keep .draw-radial-hw-keep");
    expect(kept).not.toBeNull();
    const fade = spia.calls.find((c) => c.el === kept);
    expect(fade?.opts.duration).toBe(90);
    expect(fade?.opts.easing).toBe("cubic-bezier(0.2,0,0.4,1)");
    spia.restore();
  });

  it("chiudendo con una scelta l'immagine svanisce con SVR_FAST e si allarga con SVR_EXPO", () => {
    vi.useFakeTimers();
    const spia = spiaAnimate();
    const host = document.createElement("div");
    const at = document.createElement("div");
    const arc = document.createElement("button");
    arc.dataset.outer = "2";
    at.append(arc);
    animateRadialCloseGhost(at, host, '[data-outer="2"]');
    const ghost = host.querySelector<HTMLElement>(".draw-radial-ghost")!;
    const onGhost = spia.calls.filter((c) => c.el === ghost);
    const fade = onGhost.find((c) => c.frames[c.frames.length - 1]!.opacity === 0)!;
    expect(fade.frames.map((f) => f.transform)).toEqual([undefined, undefined]);
    expect(fade.opts).toMatchObject({ duration: 80, easing: "cubic-bezier(0.2,0,0.4,1)" });
    const grow = onGhost.find((c) => c.frames[c.frames.length - 1]!.transform === "scale(1.1)")!;
    expect(grow.opts).toMatchObject({ duration: 80, easing: "cubic-bezier(0.16,1,0.3,1)" });
    // Anche la voce scelta di un arco di fuori non resta nell'immagine che esce.
    expect(ghost.querySelector<HTMLElement>('[data-outer="2"]')!.style.visibility).toBe("hidden");
    spia.restore();
  });

  it("la voce che resta aperta batte con il bagliore piccolo, che poi se ne va", () => {
    vi.useFakeTimers();
    const btn = document.createElement("button");
    document.body.append(btn);
    animateRadialPulse(btn, true);
    const halo = btn.querySelector<HTMLElement>(".draw-radial-pulse");
    expect(halo?.getAttribute("aria-hidden")).toBe("true");
    expect(halo?.style.getPropertyValue("--r")).toBe("11px");
    vi.advanceTimersByTime(320);
    expect(btn.querySelector(".draw-radial-pulse")).toBeNull();
  });

  it("la vista chiusa a metà toglie la bolla, l'immagine ferma e la pillola", async () => {
    const { openLifetime } = await import("../../../ui/lifetime");
    vi.useFakeTimers();
    const life = openLifetime();
    const host = document.createElement("div");
    document.body.append(host);
    const at = document.createElement("div");
    animateRadialCloseGhost(at, host, "[data-direction=n]", life);
    animateRadialPicked({ host, cx: 0, cy: 0, angleDeg: 0, outer: false, radius: 55.5, lifetime: life });
    showRadialFlash(host, "Penna", "", 0, 0, life);
    expect(host.children.length).toBe(3);
    vi.advanceTimersByTime(40);
    life.close();
    expect(host.children.length).toBe(0);
  });
});
