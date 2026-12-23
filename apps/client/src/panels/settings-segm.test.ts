// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createManualDriver, setMotionDriver, type ManualDriver } from "../moto/driver";
import { openLifetime } from "../ui/lifetime";
import { choiceGlyph, createSegments, moveThumb, segmentGroup } from "./settings-segm";

const OPTIONS = [{ value: "a", label: "A" }, { value: "b", label: "B" }, { value: "c", label: "C" }];

/// Un'opzione è larga 40, una dopo l'altra: happy-dom non impagina.
function layOut(): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const index = this.matches('[role="radio"]') ? [...this.parentElement!.querySelectorAll('[role="radio"]')].indexOf(this) : -1;
    return index < 0 ? new DOMRect(0, 0, 124, 28) : new DOMRect(2 + index * 42, 2, 40, 24);
  });
}

function check(group: HTMLElement, value: string): void {
  for (const radio of group.querySelectorAll<HTMLElement>('[role="radio"]')) radio.setAttribute("aria-checked", String(radio.dataset.choice === value));
}

describe("il foglietto della scelta breve", () => {
  let driver: ManualDriver;
  beforeEach(() => {
    driver = createManualDriver();
    setMotionDriver(driver);
    layOut();
  });
  afterEach(() => {
    setMotionDriver(null);
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  function mount(selected: string | null = "a") {
    const life = openLifetime();
    const segments = createSegments(life);
    const body = document.createElement("div");
    document.body.append(body);
    const group = segmentGroup("setting-x", OPTIONS, selected);
    body.append(group);
    segments.sync(body);
    return { life, segments, body, group, thumb: group.querySelector<HTMLElement>(".thumb")! };
  }

  it("nasce sull'opzione scelta, e senza una scelta è spento", () => {
    const { life, thumb } = mount("b");
    expect(thumb.style.opacity).toBe("1");
    expect(thumb.style.transform).toBe("translate(44px, 2px)");
    expect(thumb.style.width).toBe("40px");
    life.close();
    document.body.replaceChildren();
    const none = mount(null);
    expect(none.thumb.style.opacity).not.toBe("1");
    none.life.close();
  });

  it("il ridisegno dopo la scrittura non tronca la corsa: il gruppo resta quello, con lo stato nuovo", () => {
    const { life, segments, body, group, thumb } = mount();
    check(group, "c");
    moveThumb(group);
    driver.advance(32);
    const flying = thumb.style.transform;
    expect(flying).not.toBe("translate(2px, 2px)");
    expect(flying).not.toBe("translate(86px, 2px)");

    const next = document.createElement("div");
    const fresh = segmentGroup("setting-x", OPTIONS, "c");
    fresh.setAttribute("aria-describedby", "nota");
    fresh.querySelectorAll("button")[1]!.disabled = true;
    next.append(fresh);
    segments.keep(body, [next]);
    body.replaceChildren(next);
    segments.sync(body);

    expect(next.firstElementChild).toBe(group);
    expect(group.getAttribute("aria-describedby")).toBe("nota");
    expect(group.querySelectorAll("button")[1]!.disabled).toBe(true);
    expect(thumb.style.transform).toBe(flying);
    driver.advance(2000);
    expect(thumb.style.transform).toBe("translate(86px, 2px)");
    life.close();
  });

  it("una scrittura rifiutata riporta il foglietto al valore autorevole", () => {
    const { life, segments, body, group, thumb } = mount();
    check(group, "c");
    moveThumb(group);
    driver.advance(2000);
    const next = document.createElement("div");
    next.append(segmentGroup("setting-x", OPTIONS, "a"));
    segments.keep(body, [next]);
    body.replaceChildren(next);
    segments.sync(body);
    driver.advance(2000);
    expect(thumb.style.transform).toBe("translate(2px, 2px)");
    life.close();
  });

  it("con altre scelte il gruppo è nuovo, e quello uscito non ascolta più", () => {
    const { life, segments, body, group, thumb } = mount();
    const next = document.createElement("div");
    const fresh = segmentGroup("setting-x", OPTIONS.slice(0, 2), "b");
    next.append(fresh);
    segments.keep(body, [next]);
    body.replaceChildren(next);
    segments.sync(body);
    expect(next.firstElementChild).toBe(fresh);
    expect(fresh.querySelector<HTMLElement>(".thumb")!.style.transform).toBe("translate(44px, 2px)");
    const left = thumb.style.transform;
    check(group, "c");
    moveThumb(group);
    driver.advance(2000);
    expect(thumb.style.transform).toBe(left);
    life.close();
  });
});

describe("il piccolo segno di un'opzione", () => {
  it("sta davanti al nome e non cambia ciò che si legge", () => {
    const options = ["compact", "comfortable", "relaxed"].map((value) => ({ value, label: value, glyph: choiceGlyph("dens", value) }));
    const buttons = [...segmentGroup("setting-d", options, "compact").querySelectorAll("button")];
    expect(buttons.map((button) => button.textContent)).toEqual(["compact", "comfortable", "relaxed"]);
    expect(buttons.map((button) => button.firstElementChild?.getAttribute("aria-hidden"))).toEqual(["true", "true", "true"]);
    expect(new Set(buttons.map((button) => button.querySelector("path")?.getAttribute("d"))).size).toBe(3);
  });

  it("una scelta senza segno porta solo il nome", () => {
    expect(choiceGlyph(undefined, "compact")).toBeUndefined();
    expect(choiceGlyph("dens", "altro")).toBeUndefined();
  });
});
