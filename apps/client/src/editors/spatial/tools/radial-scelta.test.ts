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
});
