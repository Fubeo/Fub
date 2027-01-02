// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../lifetime";
import { KEPT_HISTORY, pressFieldHistory } from "../field-history-test-support";
import { icon } from "../icons";
import { marginIconName } from "./icons";
import { notify } from "../notify";
import { asksBeforeLeaving, commitFields, fieldsHold } from "../../state/open-fields";
import { currentTab, defaultLayout, movedBox, picked, renamedTab, TAB_ICONS, withIcon, withoutBox, withTab, type MarginLayout } from "./model";
import { mountMarginTabs } from "./tabs";

vi.mock("../notify", async (original) => ({ ...(await original<typeof import("../notify")>()), notify: vi.fn() }));

describe("ui/margin/tabs (T10)", () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = document.createElement("div");
    container.id = "mtabs";
    container.className = "segm mtabs";
    container.setAttribute("role", "tablist");
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
  });

  it("sync misura le schede una volta sola, al fotogramma dopo, anche dopo tre sync di fila", () => {
    const frames: FrameRequestCallback[] = [];
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb));
    let reads = 0;
    Object.defineProperty(container, "clientWidth", {
      configurable: true,
      get: () => {
        reads += 1;
        return 400;
      },
    });
    const life = openLifetime();
    const layout: MarginLayout = defaultLayout();
    const tabs = mountMarginTabs({
      container,
      lifetime: life,
      getLayout: () => layout,
      change: () => {},
      getFileGroup: () => "nota",
    });
    try {
      tabs.sync(null, null, false);
      tabs.sync("nota", null, false);
      tabs.sync("nota", currentTab(layout, "nota"), false);
      expect(reads).toBe(0);
      expect(frames).toHaveLength(1);
      frames.shift()!(0);
      expect(reads).toBe(1);
      expect(container.querySelectorAll('.mgroup[data-g="ctx"] .mtab[data-mtab]')).toHaveLength(3);
    } finally {
      life.close();
      raf.mockRestore();
    }
  });

  it("chiusa prima del fotogramma, non misura più", () => {
    const frames: FrameRequestCallback[] = [];
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb));
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    const life = openLifetime();
    const layout: MarginLayout = defaultLayout();
    const tabs = mountMarginTabs({
      container,
      lifetime: life,
      getLayout: () => layout,
      change: () => {},
      getFileGroup: () => "nota",
    });
    try {
      tabs.sync("nota", currentTab(layout, "nota"), false);
      life.close();
      expect(cancel).toHaveBeenCalledWith(1);
    } finally {
      raf.mockRestore();
      cancel.mockRestore();
    }
  });

  it("renders ctx and vault tab groups, thumb glider, switches tabs on click, and edits inline on second click", () => {
    const life = openLifetime();
    let layout: MarginLayout = defaultLayout();
    const tabs = mountMarginTabs({
      container,
      lifetime: life,
      getLayout: () => layout,
      change: (edit) => {
        layout = edit(layout);
        tabs.sync("nota", currentTab(layout, "nota"), true);
      },
      getFileGroup: () => "nota",
    });

    tabs.sync("nota", currentTab(layout, "nota"), false);
    expect(container.querySelector(".thumb")).not.toBeNull();
    expect(container.querySelectorAll('.mgroup[data-g="ctx"] .mtab[data-mtab]')).toHaveLength(3);
    expect(container.querySelectorAll('.mgroup[data-g="vault"] .mtab[data-mtab]')).toHaveLength(2);

    // Clic su n2 la seleziona.
    container.querySelector<HTMLButtonElement>('.mtab[data-mtab="n2"]')!.click();
    expect(layout.last.nota).toBe("n2");

    // Secondo clic sulla scheda attiva (non Vault) apre la modifica sul posto.
    container.querySelector<HTMLButtonElement>('.mtab[data-mtab="n2"]')!.click();
    const input = container.querySelector<HTMLInputElement>(".mtab.editing .mtab-in")!;
    expect(input).not.toBeNull();
    expect(pressFieldHistory(input)).toEqual(KEPT_HISTORY);
    input.value = "Riferimenti";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(layout.tabs.find((x) => x.id === "n2")?.name).toBe("Riferimenti");

    // Navigazione da tastiera con ArrowRight passa a n3.
    const n2Btn = container.querySelector<HTMLButtonElement>('.mtab[data-mtab="n2"]')!;
    n2Btn.focus();
    n2Btn.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(layout.last.nota).toBe("n3");

    // Riordino con Ctrl+Shift+ArrowLeft sposta n3 prima di n2.
    const n3Btn = container.querySelector<HTMLButtonElement>('.mtab[data-mtab="n3"]')!;
    n3Btn.focus();
    n3Btn.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", ctrlKey: true, shiftKey: true, bubbles: true }),
    );
    expect(layout.tabs.filter((x) => x.group === "nota").map((x) => x.id)).toEqual(["n1", "n3", "n2"]);

    life.close();
  });

  it("ogni figura che una scheda può prendere si disegna, e smontando le schede le figure prese in prestito se ne vanno", () => {
    const drawn = () => TAB_ICONS.filter((name) => icon(marginIconName(name)) !== "");
    const before = drawn();
    expect(before.length).toBeLessThan(TAB_ICONS.length);
    const life = openLifetime();
    const layout = defaultLayout();
    mountMarginTabs({ container, lifetime: life, getLayout: () => layout, change: () => undefined, getFileGroup: () => "nota" });
    expect(drawn()).toEqual([...TAB_ICONS]);
    life.close();
    expect(drawn()).toEqual(before);
  });

  it("la figura di una scheda non contende il nome a un'icona che un editor registra dopo (l'evidenziatore dell'astuccio)", () => {
    const life = openLifetime();
    const layout = defaultLayout();
    mountMarginTabs({ container, lifetime: life, getLayout: () => layout, change: () => undefined, getFileGroup: () => "nota" });
    expect(marginIconName("highlighter")).toBe("margine-highlighter");
    expect(icon("highlighter")).toBe("");
    life.close();
  });

  it("il campo del nome resta aperto finché si sceglie la figura, e nome e figura si salvano insieme", async () => {
    const life = openLifetime();
    let layout: MarginLayout = defaultLayout();
    const tabs = mountMarginTabs({
      container,
      lifetime: life,
      getLayout: () => layout,
      change: (edit) => {
        layout = edit(layout);
        tabs.sync("nota", currentTab(layout, "nota"), true);
      },
      getFileGroup: () => "nota",
    });
    tabs.sync("nota", currentTab(layout, "nota"), false);
    const n1 = container.querySelector<HTMLButtonElement>('.mtab[data-mtab="n1"]')!;
    n1.click();
    const box = container.querySelector<HTMLElement>(".mtab.editing")!;
    // Un campo dentro un <button> non si scrive in ogni motore.
    expect(box.tagName).toBe("SPAN");
    const input = box.querySelector<HTMLInputElement>(".mtab-in")!;
    expect(document.activeElement).toBe(input);
    input.value = "Appunti";

    // Il gesto sulla figura toglie il fuoco al campo: la modifica resta aperta.
    const ico = box.querySelector<HTMLButtonElement>(".mtab-ico")!;
    ico.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    ico.focus();
    ico.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(box.isConnected).toBe(true);
    const menu = document.querySelector<HTMLElement>(".context-menu.icon-pick")!;
    expect(menu.querySelectorAll("[data-icon]").length).toBeGreaterThan(20);
    const option = menu.querySelector<HTMLButtonElement>('[data-icon="tag"]')!;
    option.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    option.click();
    expect(document.querySelector(".icon-pick")).toBeNull();
    expect(document.activeElement).toBe(input);
    await new Promise((r) => setTimeout(r, 0));
    expect(box.isConnected).toBe(true);
    expect(layout.tabs.find((x) => x.id === "n1")?.icon).not.toBe("tag");

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    const saved = layout.tabs.find((x) => x.id === "n1")!;
    expect(saved.name).toBe("Appunti");
    expect(saved.icon).toBe("tag");
    expect(container.querySelector(".mtab.editing")).toBeNull();
    life.close();
  });

  it("Esc lascia nome e figura com'erano; un gesto fuori conferma", async () => {
    const life = openLifetime();
    let layout: MarginLayout = defaultLayout();
    const tabs = mountMarginTabs({
      container,
      lifetime: life,
      getLayout: () => layout,
      change: (edit) => {
        layout = edit(layout);
        tabs.sync("nota", currentTab(layout, "nota"), true);
      },
      getFileGroup: () => "nota",
    });
    tabs.sync("nota", currentTab(layout, "nota"), false);
    container.querySelector<HTMLButtonElement>('.mtab[data-mtab="n1"]')!.click();
    let input = container.querySelector<HTMLInputElement>(".mtab.editing .mtab-in")!;
    input.value = "Altro";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(layout.tabs.find((x) => x.id === "n1")?.name).toBeNull();

    container.querySelector<HTMLButtonElement>('.mtab[data-mtab="n1"]')!.click();
    input = container.querySelector<HTMLInputElement>(".mtab.editing .mtab-in")!;
    input.value = "Fuori";
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(layout.tabs.find((x) => x.id === "n1")?.name).toBe("Fuori");
    life.close();
  });

  it("come nel simulatore: frecce ferme ai capi, F2 e Canc, menu della scheda in ordine, rotella a scatti", () => {
    const life = openLifetime();
    let layout: MarginLayout = defaultLayout();
    const tabs = mountMarginTabs({
      container,
      lifetime: life,
      getLayout: () => layout,
      change: (edit) => {
        layout = edit(layout);
        tabs.sync("nota", currentTab(layout, "nota"), true);
      },
      getFileGroup: () => "nota",
    });
    tabs.sync("nota", currentTab(layout, "nota"), false);
    const btn = (id: string) => container.querySelector<HTMLButtonElement>(`.mtab[data-mtab="${id}"]`)!;
    const key = (id: string, init: KeyboardEventInit) =>
      btn(id).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));

    // Il nome della scheda scelta promette la modifica; quelle del Vault dicono di esserlo.
    expect(layout.last.nota).toBe("n1");
    expect(btn("n1").getAttribute("aria-label")).not.toMatch(/Vault/);
    const vaultId = layout.tabs.find((x) => x.group === "vault")!.id;
    expect(btn(vaultId).getAttribute("aria-label")).toMatch(/, scheda del Vault$/);

    // ← sulla prima scheda non salta all'ultima.
    key("n1", { key: "ArrowLeft" });
    expect(layout.last.nota).toBe("n1");

    // F2 apre nome e figura; Esc chiude.
    key("n1", { key: "F2" });
    const input = container.querySelector<HTMLInputElement>(".mtab.editing .mtab-in")!;
    expect(input).not.toBeNull();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

    // Shift+F10 apre il menu della scheda con le voci del simulatore, in ordine.
    key("n2", { key: "F10", shiftKey: true });
    const labels = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((el) => el.textContent?.trim());
    expect(labels.join(" | ")).toMatch(
      /Nome e figura….*Nuova scheda per le note….*Sposta a sinistra.*Sposta a destra.*Rimetti le schede di serie.*Elimina la scheda/,
    );
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

    // Canc toglie la scheda (resta almeno una per gruppo).
    key("n3", { key: "Delete" });
    expect(layout.tabs.some((x) => x.id === "n3")).toBe(false);

    // La rotella somma i giri: un giro piccolo non basta, uno pieno passa alla vicina.
    expect(layout.last.nota).toBe("n1");
    const wheel = (deltaY: number, timeStamp: number) => {
      const ev = new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true });
      Object.defineProperty(ev, "timeStamp", { value: timeStamp });
      btn("n1").dispatchEvent(ev);
      return ev;
    };
    expect(wheel(20, 1000).defaultPrevented).toBe(true);
    expect(layout.last.nota).toBe("n1");
    wheel(40, 1100);
    expect(layout.last.nota).toBe("n2");

    life.close();
  });

  /** Le schede di una nota, montate su una disposizione vera. */
  function mountNote(start: MarginLayout = defaultLayout()) {
    const life = openLifetime();
    let layout = start;
    const tabs = mountMarginTabs({
      container,
      lifetime: life,
      getLayout: () => layout,
      change: (edit) => {
        layout = edit(layout);
        tabs.sync("nota", currentTab(layout, "nota"), true);
      },
      getFileGroup: () => "nota",
    });
    tabs.sync("nota", currentTab(layout, "nota"), false);
    const btn = (id: string) => container.querySelector<HTMLButtonElement>(`.mtab[data-mtab="${id}"]`)!;
    return {
      life,
      btn,
      key: (id: string, init: KeyboardEventInit) =>
        btn(id).dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })),
      layout: () => layout,
      change: (fn: (from: MarginLayout) => MarginLayout) => {
        layout = fn(layout);
      },
      ids: (group: string) => layout.tabs.filter((x) => x.group === group).map((x) => x.id),
    };
  }
  const undo = () => (vi.mocked(notify).mock.lastCall![2] as { run: () => void }).run();

  it("«Annulla» dopo aver eliminato una scheda rimette quella al suo posto, e tiene ciò che è cambiato dopo", () => {
    const m = mountNote();
    m.key("n2", { key: "Delete" });
    expect(m.ids("nota")).toEqual(["n1", "n3"]);
    m.change((from) => movedBox(renamedTab(from, "n1", "Mia"), "n1", "history", 0));
    m.change((from) => picked(from, "n3"));
    undo();
    expect(m.ids("nota")).toEqual(["n1", "n2", "n3"]);
    const n1 = m.layout().tabs.find((x) => x.id === "n1")!;
    expect(n1.name).toBe("Mia");
    expect(n1.boxes.map((b) => b.view)).toEqual(["history", "outline"]);
    expect(m.layout().last.nota).toBe("n3");
    undo();
    expect(m.ids("nota")).toEqual(["n1", "n2", "n3"]);
    m.life.close();
  });

  it("«Annulla» dopo le schede di serie rimette quelle di prima, e tiene ciò che è cambiato dopo", () => {
    const mine = withTab(renamedTab(defaultLayout(), "n1", "Mia"), "nota", "Bozze", "note");
    const m = mountNote(mine.layout);
    m.btn("n1").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find((x) => x.textContent?.includes("Rimetti le schede di serie"))!
      .click();
    expect(m.ids("nota")).toEqual(["n1", "n2", "n3"]);
    m.change((from) => withoutBox(from, "n2", "properties"));
    const fresh = withTab(m.layout(), "nota", "Dopo", "flag");
    expect(fresh.id).not.toBe(mine.id);
    m.change(() => fresh.layout);
    undo();
    expect(m.ids("nota")).toEqual(["n1", "n2", "n3", mine.id, fresh.id]);
    expect(m.layout().tabs.find((x) => x.id === "n1")?.name).toBe("Mia");
    expect(m.layout().tabs.find((x) => x.id === "n2")?.boxes.map((b) => b.view)).toEqual(["backlinks"]);
    m.life.close();
  });

  /// Le misure che happy-dom non fa: la scheda scelta è larga 90, le altre 28,
  /// il «⋯N» 20, con 2 di stacco dopo ognuna.
  function narrow(width: number): () => void {
    const wide = (el: Element): number =>
      el.classList.contains("mmore") ? 20 : el.getAttribute("aria-selected") === "true" && el.closest('[data-g="ctx"]') ? 90 : 28;
    const row = (): number =>
      [...container.querySelectorAll<HTMLElement>(".mtab:not(.over)")]
        .filter((el) => !el.hidden)
        .reduce((sum, el) => sum + wide(el) + 2, 0);
    const frames: FrameRequestCallback[] = [];
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb));
    const size = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("mtab") ? wide(this) : 0;
    });
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, this === container ? width : this.dataset.g === "vault" ? row() : 0, 24);
    });
    Object.defineProperty(container, "clientWidth", { configurable: true, value: width });
    Object.defineProperty(container, "scrollWidth", { configurable: true, get: row });
    restore = () => [raf, size, rect].forEach((spy) => spy.mockRestore());
    return () => {
      for (const frame of frames.splice(0)) frame(0);
    };
  }
  let restore = () => {};
  afterEach(() => {
    restore();
    restore = () => {};
  });
  const over = () => [...container.querySelectorAll<HTMLElement>(".mtab.over")].map((el) => el.dataset.mtab);

  it("quando non ci stanno cede il gruppo che ne mostra di più, a parità il Vault, e il «⋯N» dice quante sono", async () => {
    const { closeContextMenu } = await import("../menu");
    const flush = narrow(178);
    const m = mountNote(withIcon(defaultLayout(), "n3", "branch"));
    flush();
    expect(over()).toEqual(["n3", "v2"]);
    const more = container.querySelector<HTMLElement>('.mmore[data-more="ctx"]')!;
    expect(more.getAttribute("aria-label")).toBe("Un'altra scheda per le note");
    expect(more.querySelector("b")?.textContent).toBe("1");
    more.click();
    expect(more.getAttribute("aria-expanded")).toBe("true");
    // La figura della scheda c'è anche nell'elenco, non solo sulla linguetta.
    expect(document.querySelectorAll(".context-menu [role^=menuitem] svg")).toHaveLength(1);
    closeContextMenu();
    expect(more.getAttribute("aria-expanded")).toBe("false");
    m.life.close();
  });

  it("la scheda ricordata di un gruppo resta in fila anche quando si guarda l'altro", () => {
    const flush = narrow(130);
    const start = defaultLayout();
    const m = mountNote({ ...start, side: "vault", last: { ...start.last, nota: "n3" } });
    flush();
    expect(over().length).toBeGreaterThan(0);
    expect(over()).not.toContain("n3");
    m.life.close();
  });

  it("con le frecce si arriva anche a una scheda finita nel «⋯N»", () => {
    const flush = narrow(178);
    const m = mountNote();
    flush();
    m.key("n1", { key: "ArrowRight" });
    flush();
    expect(m.layout().last.nota).toBe("n2");
    expect(over()).toContain("n3");
    m.key("n2", { key: "ArrowRight" });
    flush();
    expect(m.layout().last.nota).toBe("n3");
    expect(over()).not.toContain("n3");
    expect(document.activeElement).toBe(m.btn("n3"));
    m.life.close();
  });

  it("ricaricando col nome di una scheda aperto si chiede, e chiudendo si scrive; immutato no", async () => {
    const life = openLifetime();
    let layout: MarginLayout = defaultLayout();
    const tabs = mountMarginTabs({
      container,
      lifetime: life,
      getLayout: () => layout,
      change: (edit) => {
        layout = edit(layout);
        tabs.sync("nota", currentTab(layout, "nota"), true);
      },
      getFileGroup: () => "nota",
    });
    try {
      tabs.sync("nota", currentTab(layout, "nota"), false);
      const tab = (): HTMLButtonElement => container.querySelector<HTMLButtonElement>('.mtab[data-mtab="n2"]')!;
      tab().click();
      tab().click();
      const input = container.querySelector<HTMLInputElement>(".mtab-in")!;
      expect(asksBeforeLeaving(() => false)).toBe(false);
      input.focus();
      input.value = "Riferimenti";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      // Il nome tiene il posto sotto il campo: la scheda è larga quanto lui.
      const place = container.querySelector<HTMLElement>(".mtab.editing > .mtab-name")!;
      expect(place.contains(input)).toBe(true);
      expect(place.textContent).toBe("Riferimenti");
      expect(asksBeforeLeaving(() => false)).toBe(true);
      expect(input.isConnected).toBe(true);
      expect(await commitFields()).toEqual([]);
      expect(layout.tabs.find((x) => x.id === "n2")?.name).toBe("Riferimenti");
      expect(fieldsHold()).toBe(false);
    } finally {
      life.close();
    }
  });

  it("la barra che si rifà mentre si scrive un nome lo tiene, e un nome immutato non tocca niente", () => {
    for (const [typed, expected, writes] of [["Riferimenti", "Riferimenti", 1], [null, null, 0]] as const) {
      const life = openLifetime();
      let layout: MarginLayout = { ...defaultLayout(), last: { nota: "n2" } };
      const change = vi.fn((edit: (now: MarginLayout) => MarginLayout) => void (layout = edit(layout)));
      const tabs = mountMarginTabs({ container, lifetime: life, getLayout: () => layout, change, getFileGroup: () => "nota" });
      tabs.sync("nota", currentTab(layout, "nota"), false);
      container.querySelector<HTMLButtonElement>('.mtab[data-mtab="n2"]')!.click();
      const input = container.querySelector<HTMLInputElement>(".mtab-in")!;
      if (typed !== null) input.value = typed;
      change.mockClear();
      life.close();
      expect(layout.tabs.find((x) => x.id === "n2")?.name).toBe(expected);
      expect(change).toHaveBeenCalledTimes(writes);
      container.replaceChildren();
    }
  });
});
