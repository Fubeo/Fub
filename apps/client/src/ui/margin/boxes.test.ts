// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../lifetime";
import { mountMarginBoxes } from "./boxes";
import { mountMarginIcons } from "./icons";
import { notify } from "../notify";
import { BOX_MIN, defaultLayout, withBox, withIcon, withoutTab, type MarginLayout, type MarginView } from "./model";

vi.mock("../notify", async (original) => ({ ...(await original<typeof import("../notify")>()), notify: vi.fn() }));

/** L'ultimo avviso dato: che cosa dice, che cosa promette il bottone, e il gesto. */
function lastNotice(): { text: string; label: string; run: () => void } {
  const [text, , action] = vi.mocked(notify).mock.lastCall!;
  const { label, run } = action as { label: string; run: () => void };
  return { text: String(text), label, run };
}

function makeBoxEl(viewId: string, height = 160): HTMLElement {
  const el = document.createElement("section");
  el.className = "box";
  el.dataset.box = viewId;
  Object.defineProperty(el, "offsetHeight", { value: height, configurable: true });
  const h = document.createElement("header");
  h.className = "box-h";
  const grip = document.createElement("button");
  grip.className = "box-grip";
  h.append(grip);
  const body = document.createElement("div");
  body.className = "box-b";
  const input = document.createElement("input");
  body.append(input);
  const size = document.createElement("i");
  size.className = "box-size";
  size.tabIndex = 0;
  el.append(h, body, size);
  return el;
}

describe("ui/margin/boxes (T11)", () => {
  let pane: HTMLElement;
  let stackBox: HTMLElement;
  let stack: HTMLElement;
  let mtabs: HTMLElement;
  let guide: HTMLElement;
  let addBtn: HTMLButtonElement;

  beforeEach(() => {
    pane = document.createElement("aside");
    mtabs = document.createElement("div");
    stackBox = document.createElement("div");
    stack = document.createElement("div");
    guide = document.createElement("div");
    guide.hidden = true;
    guide.append(document.createElement("i"), document.createElement("span"));
    addBtn = document.createElement("button");
    stackBox.append(stack);
    pane.append(mtabs, addBtn, stackBox, guide);
    document.body.append(pane);
  });

  afterEach(() => {
    pane.remove();
  });

  it("handles setHeight(fill), stepBox, keyboard resize on .box-size, ignores Ctrl+Shift+Arrow in <input>, and moveBox", () => {
    const life = openLifetime();
    let layout: MarginLayout = defaultLayout();
    const outline = makeBoxEl("outline", 120);
    const history = makeBoxEl("history", 260);
    stack.append(outline, history);

    const views: MarginView[] = [
      { id: "outline", kind: "document" },
      { id: "history", kind: "document" },
      { id: "properties", kind: "document" },
      { id: "tasks", kind: "vault" },
    ];

    const boxes = mountMarginBoxes({
      pane,
      stack,
      stackBox,
      mtabs,
      guide,
      addBtn,
      lifetime: life,
      views,
      titleOf: (id) => id,
      iconOf: () => undefined,
      getLayout: () => layout,
      change: (edit) => {
        layout = edit(layout);
      },
      getFileGroup: () => "nota",
      onNewTab: vi.fn(),
    });

    // setHeight("fill") su outline converte il vecchio fill (history) alla sua altezza misurata (260).
    boxes.setHeight("outline", "fill");
    const n1 = layout.tabs.find((t) => t.id === "n1")!;
    expect(n1.boxes).toEqual([
      { view: "outline", h: "fill" },
      { view: "history", h: 260 },
    ]);

    // Ctrl+Shift+ArrowDown dentro <input> NON sposta il riquadro.
    const input = outline.querySelector("input")!;
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", ctrlKey: true, shiftKey: true, bubbles: true }),
    );
    expect(layout.tabs.find((t) => t.id === "n1")!.boxes.map((b) => b.view)).toEqual([
      "outline",
      "history",
    ]);

    // Ctrl+Shift+ArrowDown sulla maniglia sposta outline giù.
    outline.querySelector<HTMLElement>(".box-grip")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", ctrlKey: true, shiftKey: true, bubbles: true }),
    );
    expect(layout.tabs.find((t) => t.id === "n1")!.boxes.map((b) => b.view)).toEqual([
      "history",
      "outline",
    ]);

    // Home e End su .box-size portano a BOX_MIN e "fit".
    const size = outline.querySelector<HTMLElement>(".box-size")!;
    size.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    expect(layout.tabs.find((t) => t.id === "n1")!.boxes.find((b) => b.view === "outline")?.h).toBe(
      BOX_MIN,
    );
    size.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(layout.tabs.find((t) => t.id === "n1")!.boxes.find((b) => b.view === "outline")?.h).toBe(
      "fit",
    );

    // moveBox sposta outline in n2.
    boxes.moveBox("outline", "n2");
    expect(layout.tabs.find((t) => t.id === "n1")!.boxes.some((b) => b.view === "outline")).toBe(false);
    expect(layout.tabs.find((t) => t.id === "n2")!.boxes.some((b) => b.view === "outline")).toBe(true);

    life.close();
  });
  it("il menu «+» è quello del simulatore: titolo del gruppo, figura e descrizione, schede nuove, aria-expanded", async () => {
    const { closeContextMenu } = await import("../menu");
    const life = openLifetime();
    let layout: MarginLayout = defaultLayout();
    addBtn.setAttribute("aria-haspopup", "menu");
    addBtn.setAttribute("aria-expanded", "false");
    let group: "nota" | null = "nota";
    const boxes = mountMarginBoxes({
      pane,
      stack,
      stackBox,
      mtabs,
      guide,
      addBtn,
      lifetime: life,
      views: [
        { id: "outline", kind: "document" },
        { id: "tasks", kind: "vault" },
      ],
      titleOf: (id) => (id === "outline" ? "Struttura" : id),
      iconOf: (id) => (id === "outline" ? "outline" : undefined),
      getLayout: () => layout,
      change: () => {},
      getFileGroup: () => group,
      onNewTab: () => {},
    });

    boxes.openAddMenu(addBtn, false);
    expect(addBtn.getAttribute("aria-expanded")).toBe("true");
    const menu = document.querySelector<HTMLElement>(".context-menu")!;
    expect(menu.querySelector(".menu-group-label")?.textContent).toBe("Riquadri per le note");
    const row = [...menu.querySelectorAll<HTMLElement>("[role^=menuitem]")].find((b) => b.textContent?.includes("Struttura"))!;
    expect(row.querySelector(".menu-description")?.textContent).toBe("I titoli della nota: un clic porta al punto");
    expect(row.querySelector(".menu-icon")).not.toBeNull();
    expect(row.getAttribute("aria-checked")).toBe("true");
    const labels = [...menu.querySelectorAll(".menu-label")].map((x) => x.textContent);
    expect(labels).not.toContain("tasks");
    expect(labels.slice(-2)).toEqual(["Nuova scheda per le note…", "Nuova scheda del Vault…"]);
    closeContextMenu();
    expect(addBtn.getAttribute("aria-expanded")).toBe("false");

    group = null;
    layout = { ...layout, side: "file" };
    boxes.openAddMenu(addBtn, false);
    const labels2 = [...document.querySelectorAll(".context-menu .menu-label")].map((x) => x.textContent);
    expect(labels2).toEqual(["Nessun file a fuoco: le schede del file compaiono quando ne guardi uno.", "Nuova scheda del Vault…"]);
    closeContextMenu();
    life.close();
  });

  /** I riquadri della prima scheda di una nota, montati su una disposizione vera. */
  function mountNote(reveal = vi.fn()) {
    const life = openLifetime();
    let layout: MarginLayout = defaultLayout();
    const boxes = mountMarginBoxes({
      pane,
      stack,
      stackBox,
      mtabs,
      guide,
      addBtn,
      lifetime: life,
      views: ["outline", "history", "backlinks", "properties"].map((id): MarginView => ({ id, kind: "document" })),
      titleOf: (id) => (id === "outline" ? "Struttura" : id === "history" ? "Cronologia" : id),
      iconOf: () => undefined,
      getLayout: () => layout,
      change: (edit) => {
        layout = edit(layout);
      },
      getFileGroup: () => "nota",
      onNewTab: vi.fn(),
      reveal,
    });
    return {
      life,
      boxes,
      reveal,
      layout: () => layout,
      change: (fn: (from: MarginLayout) => MarginLayout) => {
        layout = fn(layout);
      },
      ids: (tabId: string) => layout.tabs.find((x) => x.id === tabId)?.boxes.map((b) => b.view),
    };
  }

  it("togliere un riquadro lo dice, e «Annulla» rimette quello, tenendo ciò che è cambiato dopo", () => {
    const m = mountNote();
    m.boxes.removeBox("outline");
    const said = lastNotice();
    expect(said.text).toBe("«Struttura» non è più in questa scheda.");
    expect(said.label).toBe("Annulla");
    m.change((from) => withIcon(from, "n2", "flag"));
    said.run();
    expect(m.ids("n1")).toEqual(["outline", "history"]);
    expect(m.layout().tabs.find((x) => x.id === "n2")?.icon).toBe("flag");
    m.life.close();
  });

  it("«Annulla» di un riquadro la cui scheda non c'è più lo rimette nella scheda ricordata del gruppo", () => {
    const m = mountNote();
    m.boxes.removeBox("outline");
    const said = lastNotice();
    m.change((from) => withoutTab(from, "n1"));
    said.run();
    expect(m.ids("n2")).toContain("outline");
    m.life.close();
  });

  it("spostare un riquadro dice in quale scheda è finito, e «Mostra» la apre", () => {
    const m = mountNote();
    m.boxes.moveBox("outline", "n2");
    const said = lastNotice();
    expect(said.text).toBe("«Struttura» è nella scheda «Legami».");
    expect(said.label).toBe("Mostra");
    expect(m.layout().last.nota).not.toBe("n2");
    said.run();
    expect(m.layout().last.nota).toBe("n2");
    expect(m.reveal).toHaveBeenCalledWith("outline");
    m.life.close();
  });

  it("nel menu del riquadro ogni scheda in cui spostarlo ha la sua figura", async () => {
    const { closeContextMenu } = await import("../menu");
    const m = mountNote();
    mountMarginIcons(m.life);
    m.change((from) => withIcon(withIcon(from, "n2", "branch"), "n3", "bookmark"));
    const box = makeBoxEl("outline");
    const more = document.createElement("button");
    more.className = "box-more";
    box.append(more);
    stack.append(box);
    more.click();
    const rows = [...document.querySelectorAll<HTMLElement>(".context-menu [role^=menuitem]")];
    for (const name of ["Legami", "Grafo"]) {
      const row = rows.find((el) => el.textContent?.includes(name));
      expect(row?.querySelector("svg"), name).not.toBeNull();
      expect(row, name).toBeDefined();
    }
    closeContextMenu();
    m.life.close();
  });

  it("spostarlo in una scheda che lo ha già la apre e lo mostra, senza toglierlo da qui", () => {
    const m = mountNote();
    m.change((from) => withBox(from, "n2", { id: "outline", kind: "document" }, "fit"));
    m.boxes.moveBox("outline", "n2");
    expect(m.layout().last.nota).toBe("n2");
    expect(m.reveal).toHaveBeenCalledWith("outline");
    expect(m.ids("n1")).toEqual(["outline", "history"]);
    expect(m.ids("n2")?.filter((id) => id === "outline")).toHaveLength(1);
    m.life.close();
  });

  /** «Struttura» e «Cronologia» con in mezzo un riquadro la cui view manca (un componente spento). */
  function mountWithMissing() {
    const m = mountNote();
    m.change((from) => ({
      ...from,
      tabs: from.tabs.map((tab) =>
        tab.id === "n1" ? { ...tab, boxes: [tab.boxes[0]!, { view: "spento", h: "fill" as const }, { ...tab.boxes[1]!, h: 200 }] } : tab,
      ),
    }));
    const more = (id: string) => {
      const box = makeBoxEl(id);
      const button = document.createElement("button");
      button.className = "box-more";
      box.append(button);
      stack.append(box);
      return button;
    };
    return { ...m, outline: more("outline"), history: more("history") };
  }

  it("riordinare salta i riquadri che non si vedono, e un passo basta", () => {
    const m = mountWithMissing();
    m.boxes.stepBox("outline", 1);
    expect(m.ids("n1")?.filter((id) => id !== "spento")).toEqual(["history", "outline"]);
    expect(m.ids("n1"), "il riquadro che manca resta nella disposizione").toContain("spento");
    m.boxes.stepBox("outline", -1);
    expect(m.ids("n1")?.filter((id) => id !== "spento")).toEqual(["outline", "history"]);
    m.life.close();
  });

  it("il menu spegne «su» e «giù» ai capi di ciò che si vede", async () => {
    const { closeContextMenu } = await import("../menu");
    const m = mountWithMissing();
    m.change((from) => ({
      ...from,
      tabs: from.tabs.map((tab) => (tab.id === "n1" ? { ...tab, boxes: [tab.boxes[1]!, tab.boxes[0]!, tab.boxes[2]!] } : tab)),
    }));
    const disabled = (button: HTMLElement) => {
      button.click();
      const rows = [...document.querySelectorAll<HTMLElement>(".context-menu [role^=menuitem]")];
      const out = ["Sposta su", "Sposta giù"].map((label) => {
        const row = rows.find((el) => el.textContent?.includes(label))!;
        return row.getAttribute("aria-disabled") === "true" || (row as HTMLButtonElement).disabled === true;
      });
      closeContextMenu();
      return out;
    };
    expect(disabled(m.outline)).toEqual([true, false]);
    expect(disabled(m.history)).toEqual([false, true]);
    m.life.close();
  });

  it("«a filo del fondo» si aggancia anche se a filo c'è solo un riquadro che non si vede", () => {
    const m = mountWithMissing();
    Object.defineProperty(stackBox, "clientHeight", { configurable: true, value: 700 });
    const [outline] = [...stack.querySelectorAll<HTMLElement>(".box")];
    outline!.getBoundingClientRect = () => new DOMRect(0, 0, 300, 160);
    outline!
      .querySelector(".box-size")!
      .dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientY: 160 }));
    // 700 meno «Cronologia» (160 + 8) e gli 8 di spazio.
    window.dispatchEvent(new PointerEvent("pointermove", { clientY: 524 }));
    expect(guide.querySelector("span")!.textContent).toBe("a filo del fondo");
    window.dispatchEvent(new PointerEvent("pointerup"));
    expect(m.layout().tabs.find((tab) => tab.id === "n1")?.boxes.find((box) => box.view === "outline")?.h).toBe("fill");
    m.life.close();
  });

  /** Comincia a trascinare il bordo di «Struttura»: `at` dice la guida a quell'altezza. */
  function dragEdge() {
    const m = mountNote();
    m.boxes.setHeight("history", 200);
    const outline = makeBoxEl("outline", 120);
    const history = makeBoxEl("history", 200);
    stack.append(outline, history);
    // Alto quanto il contenuto è 250 (margini interni compresi); adesso è 120.
    Object.defineProperty(outline, "offsetHeight", { configurable: true, get: () => (outline.dataset.h === "fit" ? 250 : 120) });
    const body = outline.querySelector<HTMLElement>(".box-b")!;
    body.style.padding = "10px 0";
    Object.defineProperty(body, "clientHeight", { configurable: true, value: 90 });
    Object.defineProperty(body, "scrollHeight", { configurable: true, value: 220 });
    stackBox.getBoundingClientRect = () => new DOMRect(0, 0, 300, 900);
    outline.getBoundingClientRect = () => new DOMRect(0, 0, 300, 120);

    const say = guide.querySelector("span")!;
    outline
      .querySelector(".box-size")!
      .dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientY: 120 }));
    const at = (height: number) => {
      window.dispatchEvent(new PointerEvent("pointermove", { clientY: height }));
      return guide.hidden ? null : say.textContent;
    };
    return {
      at,
      end: () => {
        window.dispatchEvent(new PointerEvent("pointerup"));
        m.life.close();
      },
    };
  }

  it("trascinando il bordo, ogni guida dice la sua misura", () => {
    const { at, end } = dragEdge();
    expect([200, 300, 450, 600].map(at)).toEqual([
      "come «Cronologia»",
      "un terzo della barra",
      "metà della barra",
      "due terzi della barra",
    ]);
    end();
    expect(guide.hidden).toBe(true);
  });

  it("la guida del contenuto sta alla sua altezza vera, coi margini interni contati una volta", () => {
    const { at, end } = dragEdge();
    expect(at(270)).toBeNull();
    expect(at(250)).toBe("tutto il contenuto");
    end();
  });
});
