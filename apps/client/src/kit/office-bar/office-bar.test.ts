// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import {
  OF_INK,
  createOfficeBar,
  createOfficeFindRow,
  createOfficeZoomBox,
  ofNight,
  officeList,
  officePopNow,
} from "./index";
import { closeContextMenu } from "../../ui/menu";
import { officePop, officePopOff } from "./popover";

const heard = vi.hoisted(() => new Set<() => void>());
vi.mock("../../i18n/strings", async (real) => ({
  ...(await real<typeof import("../../i18n/strings")>()),
  onLanguage: (listener: () => void) => {
    heard.add(listener);
    return () => heard.delete(listener);
  },
}));

describe("kit/office-bar (Piano 7 T9)", () => {
  afterEach(() => {
    closeContextMenu();
    officePopOff();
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
    // Da tastiera uno spento non si attiva: Invio non arriva al clic.
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    lockedBtn.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    // Ogni linguetta ha un nome, anche quelle senza l'etichetta in vista.
    for (const t of bar.el.querySelectorAll<HTMLElement>(".of-tab")) expect(t.getAttribute("aria-label")).toBeTruthy();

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

  it("la freccina di un colore spento lo dice come il suo comando, e da tastiera non si apre", () => {
    const life = openLifetime();
    let locked = true;
    const arrow = vi.fn();
    const bar = createOfficeBar({
      label: "Barra documento",
      state: () => ({}),
      lifetime: life,
      sections: [
        {
          id: "home",
          name: "Testo",
          icon: "file-text",
          items: [{ id: "ink", name: "Colore", glyph: "A", off: () => (locked ? "Sola lettura" : ""), run: vi.fn(), arrow }],
        },
      ],
    });
    document.body.append(bar.el);
    const arr = bar.el.querySelector<HTMLElement>("[data-arrow]")!;
    expect(arr.getAttribute("aria-disabled")).toBe("true");
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    arr.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    arr.click();
    expect(arrow).not.toHaveBeenCalled();

    locked = false;
    bar.sync();
    expect(arr.getAttribute("aria-disabled")).toBe("false");
    arr.click();
    expect(arrow).toHaveBeenCalledTimes(1);

    bar.destroy();
    life.close();
  });

  it("smontare la barra chiude un riquadro aperto da un suo comando", () => {
    const life = openLifetime();
    const bar = createOfficeBar({
      label: "Barra documento",
      state: () => ({}),
      lifetime: life,
      sections: [{ id: "home", name: "Testo", icon: "file-text", items: [{ id: "style", name: "Stile", glyph: "S", run: vi.fn() }] }],
    });
    document.body.append(bar.el);
    const pop = officeList(bar.btn("style")!, [{ t: "Normale" }])!;
    expect(officePopNow()).toBe(pop);
    bar.destroy();
    expect(officePopNow()).toBeNull();
    expect(pop.isConnected).toBe(false);
    life.close();
  });

  it("cambiare sezione o andare a riposo chiude il riquadro aperto da un comando che sparisce", () => {
    const life = openLifetime();
    const bar = createOfficeBar({
      label: "Barra documento",
      state: () => ({}),
      lifetime: life,
      sections: [
        { id: "home", name: "Testo", icon: "file-text", items: [{ id: "style", name: "Stile", glyph: "S", run: vi.fn() }] },
        { id: "insert", name: "Inserisci", icon: "plus", items: [{ id: "table", name: "Tabella", glyph: "T", run: vi.fn() }] },
      ],
    });
    document.body.append(bar.el);
    const pop = officeList(bar.btn("style")!, [{ t: "Normale" }])!;
    bar.setSection("insert", false);
    expect(officePopNow()).toBeNull();
    expect(pop.isConnected).toBe(false);
    officeList(bar.btn("table")!, [{ t: "2 × 2" }]);
    expect(officePopNow()).not.toBeNull();
    bar.say("Lettura");
    expect(officePopNow()).toBeNull();
    bar.destroy();
    life.close();
  });

  it("anche il riquadro aperto da «Altri comandi» si chiude cambiando sezione o andando a riposo", () => {
    const life = openLifetime();
    const bar = createOfficeBar({
      label: "Barra documento",
      state: () => ({}),
      lifetime: life,
      sections: [
        { id: "home", name: "Testo", icon: "file-text", items: [{ id: "style", name: "Stile", glyph: "S", run: vi.fn() }] },
        { id: "insert", name: "Inserisci", icon: "plus", items: [{ id: "table", name: "Tabella", glyph: "T", run: vi.fn() }] },
      ],
    });
    document.body.append(bar.el);
    const more = bar.el.querySelector<HTMLButtonElement>("[data-more]")!;
    officeList(more, [{ t: "Normale" }]);
    bar.setSection("insert", false);
    expect(officePopNow()).toBeNull();
    officeList(more, [{ t: "2 × 2" }]);
    bar.say("Lettura");
    expect(officePopNow()).toBeNull();
    bar.destroy();
    life.close();
  });

  it("un componente già chiuso non apre un riquadro e non chiude quello aperto", () => {
    const life = openLifetime();
    const bar = createOfficeBar({
      label: "Barra documento",
      state: () => ({}),
      lifetime: life,
      sections: [{ id: "home", name: "Testo", icon: "file-text", items: [{ id: "style", name: "Stile", glyph: "S", run: vi.fn() }] }],
    });
    document.body.append(bar.el);
    const pop = officeList(bar.btn("style")!, [{ t: "Normale" }])!;
    const gone = openLifetime();
    gone.close();
    expect(officePop(bar.btn("style")!, () => {}, { lifetime: gone })).toBeNull();
    expect(officePopNow()).toBe(pop);
    bar.destroy();
    life.close();
  });

  it("il menu «Altri comandi» porta figura o lettera, scorciatoia e motivo come il simulatore", () => {
    const life = openLifetime();
    const bar = createOfficeBar({
      label: "Barra",
      state: () => ({}),
      lifetime: life,
      sections: [
        {
          id: "home",
          name: "Testo",
          icon: "file-text",
          items: [
            { id: "i", name: "Corsivo", key: "Ctrl I", glyph: "C", gcls: "i", pri: 1, run: vi.fn() },
            { id: "pic", name: "Immagine", icon: "image", pri: 1, off: () => "Sola lettura", run: vi.fn() },
          ],
        },
      ],
    });
    document.body.append(bar.el);
    for (const n of bar.el.querySelectorAll<HTMLElement>("[data-pri]")) n.hidden = true;
    const more = bar.el.querySelector<HTMLButtonElement>("[data-more]")!;
    more.hidden = false;
    more.click();
    const menu = document.querySelector<HTMLElement>(".context-menu")!;
    expect(menu.getAttribute("aria-label")).toBe("Altri comandi");
    const letter = menu.querySelector<HTMLElement>(".menu-sample")!;
    expect(letter.textContent).toBe("C");
    expect(letter.style.getPropertyValue("font-style")).toBe("italic");
    expect(menu.textContent).toContain("Ctrl I");
    expect(menu.textContent).toContain("Sola lettura");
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

  it("i comandi rimasti stanno interi accanto a «Altri comandi», che toglie posto alla zona", () => {
    const life = openLifetime();
    const bar = createOfficeBar<Record<string, never>>({
      label: "Barra",
      state: () => ({}),
      lifetime: life,
      sections: [
        {
          id: "a",
          name: "A",
          icon: "file-text",
          items: ["uno", "due", "tre", "quattro"].map((id, i) => ({ id, name: id, icon: "file-text", pri: 9 - i, run: () => {} })),
        },
        { id: "b", name: "B", icon: "file-text", items: [] },
      ],
    });
    document.body.append(bar.el);
    bar.setSection("b", false);
    const more = bar.el.querySelector<HTMLElement>(".of-more")!;
    const shown = (): HTMLElement[] => [...bar.el.querySelectorAll<HTMLElement>(".of-sec > [data-pri]")].filter((n) => !n.hidden);
    // Quattro pulsanti da 30 px in una zona da 100, che ne perde 30 con «Altri comandi».
    const zone = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => (more.hidden ? 100 : 70));
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(() => shown().length * 30);
    try {
      bar.setSection("a", false);
      expect(more.hidden).toBe(false);
      expect(shown().map((n) => n.dataset.c)).toEqual(["uno", "due"]);
    } finally {
      zone.mockRestore();
      width.mockRestore();
      life.close();
    }
  });

  it("arrivati i caratteri le etichette cambiano misura: «Altri comandi» si rifà i conti", async () => {
    let fontsReady!: () => void;
    const ready = new Promise<void>((done) => (fontsReady = done));
    const fonts = Object.getOwnPropertyDescriptor(document, "fonts");
    Object.defineProperty(document, "fonts", { configurable: true, value: { ready } });
    let each = 20;
    const more = (): HTMLElement => document.querySelector<HTMLElement>(".of-more")!;
    const shown = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(".of-sec > [data-pri]")].filter((n) => !n.hidden);
    const zone = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => (more()?.hidden === false ? 70 : 100));
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(() => shown().length * each);
    const life = openLifetime();
    try {
      const bar = createOfficeBar<Record<string, never>>({
        label: "Barra",
        state: () => ({}),
        lifetime: life,
        sections: [
          {
            id: "a",
            name: "A",
            icon: "file-text",
            items: ["uno", "due", "tre", "quattro"].map((id, i) => ({ id, name: id, icon: "file-text", pri: 9 - i, run: () => {} })),
          },
        ],
      });
      document.body.append(bar.el);
      bar.fit();
      // Col carattere di ripiego quattro pulsanti da 20 px stanno nella zona da 100.
      expect(more().hidden).toBe(true);
      expect(shown()).toHaveLength(4);
      // Il carattere vero è più largo: 30 px l'uno non ci stanno più.
      each = 30;
      fontsReady();
      await ready;
      await Promise.resolve();
      expect(more().hidden).toBe(false);
      expect(shown().map((n) => n.dataset.c)).toEqual(["uno", "due"]);
    } finally {
      zone.mockRestore();
      width.mockRestore();
      life.close();
      if (fonts) Object.defineProperty(document, "fonts", fonts);
      else delete (document as { fonts?: unknown }).fonts;
    }
  });

  it("createOfficeFindRow: Invio ed Esc di una composizione non sostituiscono, non cercano e non chiudono", () => {
    const life = openLifetime();
    const stato = { current: 1, total: 2 };
    const chiamate = { onNext: vi.fn(() => stato), onReplaceOne: vi.fn(() => stato), onClose: vi.fn() };
    const find = createOfficeFindRow({
      placeholder: () => "Trova nel foglio",
      canReplace: true,
      onSearch: () => stato,
      onPrev: () => stato,
      ...chiamate,
      lifetime: life,
    });
    document.body.append(find.element);
    find.open("fub", true);
    for (const campo of find.element.querySelectorAll("input")) {
      for (const key of ["Enter", "Escape"]) {
        campo.dispatchEvent(new KeyboardEvent("keydown", { key, isComposing: true, bubbles: true, cancelable: true }));
      }
    }
    for (const [nome, chiamata] of Object.entries(chiamate)) expect(chiamata, nome).not.toHaveBeenCalled();
    expect(find.isOpen()).toBe(true);
    life.close();
  });

  it("createOfficeFindRow gestisce ricerca, conteggio aria-live, sostituzione e Escape", () => {
    const life = openLifetime();
    const onClose = vi.fn();
    const onReplaceOne = vi.fn(() => ({ current: 1, total: 1 }));
    const find = createOfficeFindRow({
      placeholder: () => "Trova nel foglio",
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

    // I pulsanti portano le figure del vassoio, non segni di testo, e il campo
    // non ha la croce del browser accanto a quella della riga.
    for (const name of ["prev", "next", "rep", "close"]) {
      const button = find.element.querySelector(`[data-f="${name}"]`);
      expect(button?.querySelector("svg"), name).not.toBeNull();
      expect(button?.textContent, name).toBe("");
    }
    expect(find.input.type).toBe("text");
    find.setStatus({ current: 0, total: 0 });
    expect(find.element.querySelector(".of-fn")?.hasAttribute("data-none")).toBe(true);
    find.setStatus({ current: 1, total: 2 });

    find.replaceInput.value = "FUB";
    find.element.querySelector<HTMLButtonElement>('[data-f="one"]')?.click();
    expect(onReplaceOne).toHaveBeenCalledWith("FUB");

    find.input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(find.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    life.close();
  });

  it("la riga di ricerca aperta cambia parole con la lingua, e tiene ciò che si cerca", () => {
    const life = openLifetime();
    const onSearch = vi.fn(() => ({ current: 1, total: 2 }));
    let placeholder = "Trova nel foglio";
    const find = createOfficeFindRow({
      placeholder: () => placeholder,
      canReplace: true,
      onSearch,
      onNext: onSearch,
      onPrev: onSearch,
      onClose: () => {},
      lifetime: life,
    });
    document.body.append(find.element);
    find.open("fub", true);
    find.replaceInput.value = "FUB";
    find.replaceInput.focus();
    onSearch.mockClear();

    vi.stubGlobal("navigator", { language: "en-US" });
    placeholder = "Find in sheet";
    for (const listener of [...heard]) listener();
    vi.unstubAllGlobals();

    const button = (name: string): HTMLButtonElement => find.element.querySelector(`[data-f="${name}"]`)!;
    expect(find.element.getAttribute("aria-label")).toBe("Find in sheet");
    expect(find.input.placeholder).toBe("Find in sheet");
    expect(find.element.querySelector(".of-fn")?.textContent).toBe("1 of 2");
    expect(button("next").getAttribute("aria-label")).toBe("Next");
    expect(button("one").textContent).toBe("Replace");
    expect([find.input.value, find.replaceInput.value]).toEqual(["fub", "FUB"]);
    expect(document.activeElement).toBe(find.replaceInput);
    expect(button("one").disabled).toBe(false);
    expect(onSearch).not.toHaveBeenCalled();
    life.close();
    expect(heard.size).toBe(0);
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
  it("a riposo si chiude anche il riquadro aperto da un comando a sinistra", async () => {
    const { officePop, officePopNow } = await import("./popover");
    const life = openLifetime();
    const bar = createOfficeBar({
      label: "Barra",
      state: () => ({}),
      lifetime: life,
      left: [{ id: "z", name: "Zoom", icon: "zoom-in", open: (btn) => officePop(btn, (el) => el.append("zoom")) }],
      sections: [{ id: "home", name: "Testo", icon: "file-text", items: [{ id: "b", name: "Grassetto", glyph: "G", run: vi.fn() }] }],
    });
    document.body.append(bar.el);
    bar.el.querySelector<HTMLButtonElement>('.of-left [data-c="z"]')!.click();
    expect(officePopNow()).not.toBeNull();
    bar.say("Modalità lettura");
    expect(officePopNow()).toBeNull();
    bar.destroy();
    life.close();
  });

  it("Tab oltre l'ultimo controllo chiude il riquadro e torna al suo comando", () => {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    const el = officePop(anchor, (e) => e.append(document.createElement("button"), document.createElement("button")))!;
    const last = el.querySelectorAll("button")[1]!;
    last.focus();
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    last.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(officePopNow()).toBeNull();
    expect(document.activeElement).toBe(anchor);
  });

  it("Maiusc+Tab senza nome, prima del primo controllo, chiude il riquadro e torna al suo comando", () => {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    const el = officePop(anchor, (e) => e.append(document.createElement("button"), document.createElement("button")))!;
    const first = el.querySelectorAll("button")[0]!;
    first.focus();
    const tab = new KeyboardEvent("keydown", { key: "Unidentified", code: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    first.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(officePopNow()).toBeNull();
    expect(document.activeElement).toBe(anchor);
  });

  it("il fuoco uscito senza destinazione chiude il riquadro quando arriva altrove", () => {
    const anchor = document.createElement("button");
    const elsewhere = document.createElement("button");
    document.body.append(anchor, elsewhere);
    const el = officePop(anchor, (e) => e.append(document.createElement("button")))!;
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    expect(officePopNow()).toBe(el);
    elsewhere.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(officePopNow()).toBeNull();
  });

  it("la finestra che cambia misura chiude il riquadro", () => {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    officePop(anchor, (e) => e.append("x"));
    window.dispatchEvent(new Event("resize"));
    expect(officePopNow()).toBeNull();
  });

  it("smontata la barra, il menu di «Altri comandi» si chiude con lei", () => {
    const life = openLifetime();
    const bar = createOfficeBar({
      label: "Barra",
      state: () => ({}),
      lifetime: life,
      sections: [{ id: "home", name: "Testo", icon: "file-text", items: [{ id: "b", name: "Grassetto", icon: "bold", pri: 1, run: vi.fn() }] }],
    });
    document.body.append(bar.el);
    for (const n of bar.el.querySelectorAll<HTMLElement>("[data-pri]")) n.hidden = true;
    const more = bar.el.querySelector<HTMLButtonElement>("[data-more]")!;
    more.hidden = false;
    more.focus();
    more.click();
    const menu = document.getElementById("context-menu")!;
    expect(menu.isConnected).toBe(true);
    bar.destroy();
    expect(menu.isConnected).toBe(false);
    life.close();
  });

  it("col fuoco rimasto nel documento, il menu di «Altri comandi» si richiude col secondo clic e se ne va con la barra", () => {
    const life = openLifetime();
    const bar = createOfficeBar({
      label: "Barra",
      state: () => ({}),
      lifetime: life,
      sections: [{ id: "home", name: "Testo", icon: "file-text", items: [{ id: "b", name: "Grassetto", icon: "bold", pri: 1, run: vi.fn() }] }],
    });
    const testo = document.createElement("textarea");
    document.body.append(testo, bar.el);
    for (const n of bar.el.querySelectorAll<HTMLElement>("[data-pri]")) n.hidden = true;
    const more = bar.el.querySelector<HTMLButtonElement>("[data-more]")!;
    more.hidden = false;
    // Il clic col mouse non porta il fuoco nella barra: resta nel documento.
    testo.focus();
    more.click();
    expect(document.getElementById("context-menu")).not.toBeNull();
    expect(more.getAttribute("aria-expanded")).toBe("true");
    more.click();
    expect(document.getElementById("context-menu")).toBeNull();
    expect(more.getAttribute("aria-expanded")).toBe("false");
    testo.focus();
    more.click();
    const menu = document.getElementById("context-menu")!;
    bar.destroy();
    expect(menu.isConnected).toBe(false);
    life.close();
  });

  it("«Altri comandi» dice che una modalità in mano è piegata lì dentro, e non parla degli stati ordinari", () => {
    const life = openLifetime();
    const st = { brush: false, bold: true };
    const bar = createOfficeBar({
      label: "Barra",
      state: () => ({ ...st }),
      lifetime: life,
      sections: [
        {
          id: "home",
          name: "Testo",
          icon: "file-text",
          items: [
            { id: "bold", name: "Grassetto", icon: "bold", pri: 1, on: (s) => s.bold, run: vi.fn() },
            { id: "paint", name: "Copia formato", icon: "painter", pri: 2, inHand: true, on: (s) => s.brush, run: () => { st.brush = !st.brush; } },
          ],
        },
        { id: "insert", name: "Inserisci", icon: "plus", items: [{ id: "table", name: "Tabella", icon: "table", run: vi.fn() }] },
      ],
    });
    document.body.append(bar.el);
    const more = bar.el.querySelector<HTMLButtonElement>("[data-more]")!;
    const shown = (): HTMLElement[] => [...bar.el.querySelectorAll<HTMLElement>(".of-sec:not(.is-out) > [data-pri]")].filter((n) => !n.hidden);
    // Quanto spazio c'è: a 0 si piegano tutti e due i comandi.
    let room = 0;
    const zone = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => 100);
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(() => (shown().length > room ? 200 : 50));
    const quiet = (): void => {
      expect(more.dataset.hasActive).toBeUndefined();
      expect(more.getAttribute("aria-label")).toBe("Altro");
      expect(more.dataset.tip).toBe("Altri comandi della sezione");
    };
    try {
      bar.fit();
      expect(more.hidden).toBe(false);
      // Il grassetto acceso è piegato anche lui: è uno stato del testo.
      quiet();

      // Acceso dal menu, il segno arriva subito.
      more.click();
      const row = (): HTMLElement => [...document.querySelectorAll<HTMLElement>('.context-menu [role="menuitemcheckbox"]')].find((n) => n.textContent?.includes("Copia formato"))!;
      expect(row().getAttribute("aria-checked")).toBe("false");
      row().click();
      expect(more.dataset.hasActive).toBe("true");
      expect(more.getAttribute("aria-label")).toBe("Altro, acceso: Copia formato");
      expect(more.dataset.tip).toBe("Altri comandi della sezione, acceso: Copia formato");
      more.click();
      expect(row().getAttribute("aria-checked")).toBe("true");
      closeContextMenu();

      // Con lo spazio il pulsante torna nella barra e parla da sé.
      room = 2;
      bar.fit();
      expect(more.hidden).toBe(true);
      quiet();
      // Di nuovo stretto, il segno torna con la misura, senza un `sync`.
      room = 0;
      bar.fit();
      expect(more.dataset.hasActive).toBe("true");

      // In un'altra sezione il pennello non è fra i comandi piegati.
      bar.setSection("insert", false);
      expect(more.hidden).toBe(false);
      quiet();
      bar.setSection("home", false);
      expect(more.dataset.hasActive).toBe("true");
      // Posato, il segno se ne va.
      st.brush = false;
      bar.sync();
      quiet();
    } finally {
      zone.mockRestore();
      width.mockRestore();
      life.close();
    }
  });

  it("quando compare o sparisce una linguetta contestuale non scelta, sync() ricalcola «Altri comandi»", () => {
    const life = openLifetime();
    let inTable = false;
    const bar = createOfficeBar({
      label: "Barra",
      state: () => ({ inTable }),
      lifetime: life,
      sections: [
        {
          id: "home",
          name: "Testo",
          icon: "file-text",
          items: ["uno", "due", "tre", "quattro"].map((id, i) => ({ id, name: id, icon: "file-text", pri: 9 - i, run: () => {} })),
        },
        {
          id: "table",
          name: "Tabella",
          icon: "table",
          ctx: true,
          when: (s) => s.inTable,
          items: [{ id: "row", name: "Riga", icon: "table", run: () => {} }],
        },
      ],
    });
    document.body.append(bar.el);
    const tableTab = bar.el.querySelector<HTMLButtonElement>('.of-tab[data-sec="table"]')!;
    const more = bar.el.querySelector<HTMLElement>(".of-more")!;
    const shown = (): HTMLElement[] => [...bar.el.querySelectorAll<HTMLElement>(".of-sec > [data-pri]")].filter((n) => !n.hidden);
    // Senza la linguetta «Tabella» la zona misura 130 px (tutti e 4 da 30 px entrano);
    // quando appare si stringe a 100 px (70 px con «Altri comandi»).
    const zone = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => {
      const base = tableTab.hidden ? 130 : 100;
      return more.hidden ? base : base - 30;
    });
    const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(() => shown().length * 30);
    try {
      bar.fit();
      expect(tableTab.hidden).toBe(true);
      expect(more.hidden).toBe(true);
      expect(shown()).toHaveLength(4);

      inTable = true;
      bar.sync();
      expect(bar.section).toBe("home");
      expect(tableTab.hidden).toBe(false);
      expect(more.hidden).toBe(false);
      expect(shown().map((n) => n.dataset.c)).toEqual(["uno", "due"]);

      inTable = false;
      bar.sync();
      expect(tableTab.hidden).toBe(true);
      expect(more.hidden).toBe(true);
      expect(shown()).toHaveLength(4);
    } finally {
      zone.mockRestore();
      width.mockRestore();
      life.close();
    }
  });
});
