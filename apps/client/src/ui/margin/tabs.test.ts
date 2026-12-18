// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../lifetime";
import { icon } from "../icons";
import { marginIconName } from "./icons";
import { currentTab, defaultLayout, TAB_ICONS, type MarginLayout } from "./model";
import { mountMarginTabs } from "./tabs";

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
      setLayout: () => {},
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
      setLayout: () => {},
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
      setLayout: (next) => {
        layout = next;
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
    mountMarginTabs({ container, lifetime: life, getLayout: () => layout, setLayout: () => undefined, getFileGroup: () => "nota" });
    expect(drawn()).toEqual([...TAB_ICONS]);
    life.close();
    expect(drawn()).toEqual(before);
  });

  it("la figura di una scheda non contende il nome a un'icona che un editor registra dopo (l'evidenziatore dell'astuccio)", () => {
    const life = openLifetime();
    const layout = defaultLayout();
    mountMarginTabs({ container, lifetime: life, getLayout: () => layout, setLayout: () => undefined, getFileGroup: () => "nota" });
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
      setLayout: (next) => {
        layout = next;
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
      setLayout: (next) => {
        layout = next;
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
      setLayout: (next) => {
        layout = next;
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
});
