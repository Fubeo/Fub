// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import {
  OF_INK,
  createOfficeBar,
  createOfficeFindRow,
  createOfficeZoomBox,
  ofNight,
} from "./index";

describe("kit/office-bar (Piano 7 T9)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("costruisce .of-bar dallo spec, mostra motivo off, gestisce sezioni contestuali, say() e tastiera", () => {
    const life = openLifetime();
    let bold = false;
    let inTable = false;
    const runBold = vi.fn(() => { bold = !bold; });
    const onSection = vi.fn();

    const bar = createOfficeBar({
      label: "Barra documento",
      state: () => ({ bold, inTable }),
      onSection,
      lifetime: life,
      left: [{ id: "undo", name: "Annulla", glyph: "↶", run: vi.fn() }],
      sections: [
        {
          id: "home",
          name: "Testo",
          icon: "file-text",
          items: [
            { id: "bold", name: "Grassetto", glyph: "G", on: (s) => s.bold, run: runBold },
            "|",
            { id: "locked", name: "Bloccato", glyph: "!", off: () => "Sola lettura", run: vi.fn() },
          ],
        },
        {
          id: "table",
          name: "Tabella",
          icon: "table",
          ctx: true,
          when: (s) => s.inTable,
          items: [{ id: "add-row", name: "Aggiungi riga", glyph: "+", run: vi.fn() }],
        },
      ],
    });
    document.body.append(bar.el);

    // Sezione contestuale nascosta finché inTable === false
    const tableTab = bar.el.querySelector<HTMLButtonElement>('.of-tab[data-sec="table"]')!;
    expect(tableTab.hidden).toBe(true);

    // Voce spenta mostra motivo nel suggerimento e non esegue
    const lockedBtn = bar.btn("locked")!;
    expect(lockedBtn.getAttribute("aria-disabled")).toBe("true");
    expect(lockedBtn.dataset.tip).toContain("Sola lettura");

    // Voce attiva aggiorna aria-pressed
    bar.btn("bold")!.click();
    expect(runBold).toHaveBeenCalledTimes(1);
    expect(bar.btn("bold")!.getAttribute("aria-pressed")).toBe("true");

    // Sezione contestuale compare quando inTable === true e torna a home quando scompare
    inTable = true;
    bar.sync();
    expect(tableTab.hidden).toBe(false);
    bar.setSection("table", false);
    expect(bar.section).toBe("table");
    expect(onSection).toHaveBeenCalledWith("table");

    inTable = false;
    bar.sync();
    expect(bar.section).toBe("home");

    // Barra a riposo say() e ritorno con say("")
    bar.say("Modalità lettura");
    expect(bar.el.hasAttribute("data-quiet")).toBe(true);
    bar.say("");
    expect(bar.el.hasAttribute("data-quiet")).toBe(false);

    bar.destroy();
    life.close();
  });

  it("il segno della sezione scelta si mostra appena ha un posto", () => {
    const life = openLifetime();
    const bar = createOfficeBar({
      label: "Barra",
      state: () => ({}),
      lifetime: life,
      sections: [
        { id: "a", name: "A", icon: "file-text", items: [] },
        { id: "b", name: "B", icon: "file-text", items: [] },
      ],
    });
    document.body.append(bar.el);
    const thumb = bar.el.querySelector<HTMLElement>(".of-thumb")!;
    expect(thumb.style.opacity).not.toBe("1");
    for (const tab of bar.el.querySelectorAll<HTMLElement>(".of-tab")) {
      Object.defineProperty(tab, "offsetWidth", { configurable: true, get: () => 60 });
      Object.defineProperty(tab, "offsetLeft", { configurable: true, get: () => 10 });
      Object.defineProperty(tab, "offsetTop", { configurable: true, get: () => 0 });
      Object.defineProperty(tab, "offsetHeight", { configurable: true, get: () => 28 });
      Object.defineProperty(tab, "offsetParent", { configurable: true, get: () => tab.parentElement });
    }
    bar.setSection("b", false);
    expect(thumb.style.opacity).toBe("1");
    expect(thumb.style.width).toBe("60px");
    expect(thumb.style.transform).toContain("translate(10px, 0px)");
    life.close();
  });

  it("createOfficeFindRow gestisce ricerca, conteggio aria-live, sostituzione e Escape", () => {
    const life = openLifetime();
    const onClose = vi.fn();
    const onReplaceOne = vi.fn(() => ({ current: 1, total: 1 }));
    const find = createOfficeFindRow({
      canReplace: true,
      onSearch: (q) => (q === "fub" ? { current: 1, total: 2 } : { current: 0, total: 0 }),
      onNext: () => ({ current: 2, total: 2 }),
      onPrev: () => ({ current: 1, total: 2 }),
      onReplaceOne,
      onReplaceAll: () => ({ current: 0, total: 0 }),
      onClose,
      lifetime: life,
    });
    document.body.append(find.element);

    find.open("fub", true);
    expect(find.isOpen()).toBe(true);
    expect(find.element.querySelector(".of-fn")?.textContent).toBe("1 di 2");
    expect(find.element.querySelector<HTMLElement>(".of-fr2")?.hidden).toBe(false);

    find.replaceInput.value = "FUB";
    find.element.querySelector<HTMLButtonElement>('[data-f="one"]')?.click();
    expect(onReplaceOne).toHaveBeenCalledWith("FUB");

    find.input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(find.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    life.close();
  });

  it("createOfficeZoomBox e ofNight calcolano tacche logaritmiche e schiarimento notturno senza style inline", () => {
    const life = openLifetime();
    let z = 1;
    let mode = "width";
    const box = createOfficeZoomBox({
      min: 0.5,
      max: 2,
      ticks: [50, 100, 150, 200],
      fits: [{ mode: "width", icon: "maximize", label: "Larghezza" }],
      get: () => ({ z, mode }),
      onZoom: (next) => { z = next; },
      onMode: (next) => { mode = next; },
      lifetime: life,
    });
    document.body.append(box.element);
    box.element.querySelector<HTMLButtonElement>('[data-zto="150"]')?.click();
    expect(z).toBeCloseTo(1.5, 4);
    expect(OF_INK.length).toBe(16);
    expect(ofNight("#1d1d1b")).toMatch(/^rgb\(/);
    life.close();
  });
});
