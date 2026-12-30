// @vitest-environment happy-dom
// Le icone nascoste della rail sono un'impostazione della macchina
// (`chrome.rail.hidden`), come l'ordine: niente `localStorage`, e la chiave di
// prima si adotta una volta.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry, SettingSource, SettingValue } from "../host/contract";

const fake = vi.hoisted(() => {
  document.body.innerHTML = `
  <nav id="views-ribbon"><div id="rail-shell"></div></nav>
  <div id="views-left"></div>
  <section id="files-panel"></section>
  <section id="search-panel"></section>`;
  return {
    entries: [] as SettingEntry[],
    writes: [] as Array<[string, unknown]>,
    writeImpl: null as ((key: string, value: unknown) => Promise<void>) | null,
    menu: [] as Array<{ label?: string; run?: () => void }>,
    onClose: undefined as (() => void) | undefined,
  };
});
vi.mock("../host/query", () => ({ settings: async () => fake.entries }));
vi.mock("../host/ipc", () => ({
  api: {
    setSetting: async (key: string, value: unknown) => {
      fake.writes.push([key, value]);
      if (fake.writeImpl) return fake.writeImpl(key, value);
    },
  },
}));
vi.mock("../state/kernel", () => ({ onEvent: () => () => {} }));
vi.mock("../ui/menu", () => ({
  showContextMenu: (_at: unknown, items: Array<{ label?: string; run?: () => void }>, options?: { onClose?: () => void }) => {
    fake.menu = items;
    fake.onClose = options?.onClose;
  },
}));

function entry(key: string, value: SettingValue, source: SettingSource = "machine"): SettingEntry {
  return { spec: { key, scope: "machine" }, value, source } as unknown as SettingEntry;
}

function button(panel: string): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>(`#views-ribbon .rail-btn[data-panel="${panel}"]`)!;
}

describe("le icone nascoste della rail", () => {
  let unmount: (() => void) | undefined;
  const PAGE = document.body.innerHTML;

  beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = PAGE;
    localStorage.clear();
    fake.writes.length = 0;
    fake.writeImpl = null;
    fake.menu = [];
  });

  afterEach(() => unmount?.());

  it("le dice l'impostazione della macchina", async () => {
    fake.entries = [entry("chrome.schema", 1), entry("chrome.rail.hidden", ["search"])];
    unmount = (await import("./rail")).mountRail();
    await vi.waitFor(() => expect(button("search").hidden).toBe(true));
    expect(button("files").hidden).toBe(false);
  });

  it("nasconderne una dalla rail la ricorda sulla macchina, non nella webview", async () => {
    fake.entries = [entry("chrome.schema", 1), entry("chrome.rail.hidden", [], "default")];
    unmount = (await import("./rail")).mountRail();
    await Promise.resolve();
    document.querySelector<HTMLButtonElement>(".rail-btn-manage")!.click();
    // La prima voce del menu nasconde la prima icona, «files».
    fake.menu[0]!.run!();
    expect(button("files").hidden).toBe(true);
    await vi.waitFor(() => expect(fake.writes).toEqual([["chrome.rail.hidden", ["files"]]]));
    expect(localStorage.length).toBe(0);
  });

  it("il bottone «Altro» dice se il suo menu è aperto", async () => {
    fake.entries = [entry("chrome.schema", 1)];
    unmount = (await import("./rail")).mountRail();
    await Promise.resolve();
    const manage = document.querySelector<HTMLButtonElement>(".rail-btn-manage")!;
    expect(manage.getAttribute("aria-expanded")).toBe("false");
    manage.click();
    expect(manage.getAttribute("aria-expanded")).toBe("true");
    fake.onClose!();
    expect(manage.getAttribute("aria-expanded")).toBe("false");
  });

  it("«ripristina» riporta ordine e icone a quelli di partenza e la macchina li dimentica", async () => {
    fake.entries = [
      entry("chrome.schema", 1),
      entry("chrome.rail.order", ["search", "files"]),
      entry("chrome.rail.hidden", ["files"]),
    ];
    unmount = (await import("./rail")).mountRail();
    await vi.waitFor(() => expect(button("files").hidden).toBe(true));
    document.querySelector<HTMLButtonElement>(".rail-btn-manage")!.click();
    const reset = fake.menu.find((item) => item.label === "Ripristina ordine e icone predefiniti");
    expect(reset).toBeDefined();
    reset!.run!();
    expect(button("files").hidden).toBe(false);
    const order = [...document.querySelectorAll<HTMLButtonElement>("#views-ribbon .rail-btn[data-panel]")].map(
      (each) => each.dataset.panel,
    );
    expect(order).toEqual(["files", "search"]);
    await vi.waitFor(() =>
      expect(fake.writes).toEqual([
        ["chrome.rail.order", []],
        ["chrome.rail.hidden", []],
      ]),
    );
  });

  it("senza nulla da riportare indietro la voce non c'è", async () => {
    fake.entries = [entry("chrome.schema", 1)];
    unmount = (await import("./rail")).mountRail();
    await Promise.resolve();
    document.querySelector<HTMLButtonElement>(".rail-btn-manage")!.click();
    expect(fake.menu.some((item) => item.label === "Ripristina ordine e icone predefiniti")).toBe(false);
  });

  it("la chiave di prima si adotta una volta, se l'impostazione è ancora al default", async () => {
    localStorage.setItem("fub.shell.rail.v1", JSON.stringify({ order: ["search", "files"], hidden: ["search"] }));
    fake.entries = [entry("chrome.schema", 1), entry("chrome.rail.hidden", [], "default")];
    unmount = (await import("./rail")).mountRail();
    await vi.waitFor(() => expect(button("search").hidden).toBe(true));
    expect(fake.writes).toEqual([["chrome.rail.hidden", ["search"]]]);
    expect(localStorage.getItem("fub.shell.rail.v1")).toBeNull();
  });
});

describe("riordinare la rail trascinando (UX-047)", () => {
  let unmount: (() => void) | undefined;
  const PAGE = document.body.innerHTML;

  beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = PAGE;
    localStorage.clear();
    fake.writes.length = 0;
    fake.writeImpl = null;
    fake.entries = [entry("chrome.schema", 1)];
  });

  afterEach(() => unmount?.());

  /// Un evento di trascinamento con il punto e i dati, come lo dà la webview.
  function drag(type: string, clientY: number, data: Map<string, string>): Event {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clientY", { value: clientY });
    Object.defineProperty(event, "dataTransfer", {
      value: {
        effectAllowed: "",
        dropEffect: "",
        setData: (kind: string, value: string) => data.set(kind, value),
        getData: (kind: string) => data.get(kind) ?? "",
      },
    });
    return event;
  }

  /// Ogni icona alta 40 px: la metà alta finisce a 20.
  function sized(each: HTMLElement): HTMLElement {
    each.getBoundingClientRect = () => ({ top: 0, bottom: 40, left: 0, right: 40, width: 40, height: 40, x: 0, y: 0, toJSON: () => ({}) });
    return each;
  }

  const panels = (): string[] =>
    [...document.querySelectorAll<HTMLButtonElement>("#views-ribbon .rail-btn[data-panel]")].map((each) => each.dataset.panel!);
  const marks = (): string[] =>
    [...document.querySelectorAll<HTMLElement>(".rail-btn.drop-before, .rail-btn.drop-after")].map(
      (each) => `${each.dataset.panel}:${each.classList.contains("drop-before") ? "prima" : "dopo"}`,
    );

  it("la metà alta di un'icona mette prima, il tratto lo segna, e l'ordine si ricorda come con Alt+Su", async () => {
    unmount = (await import("./rail")).mountRail();
    await Promise.resolve();
    expect(panels()).toEqual(["files", "search"]);
    const data = new Map<string, string>();
    const files = sized(button("files"));
    expect(button("search").draggable).toBe(true);
    button("search").dispatchEvent(drag("dragstart", 0, data));
    // La metà bassa delle note: la ricerca sta già lì, nessun tratto.
    files.dispatchEvent(drag("dragover", 30, data));
    expect(marks()).toEqual([]);
    const over = drag("dragover", 5, data);
    files.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(marks()).toEqual(["files:prima"]);
    files.dispatchEvent(drag("drop", 5, data));
    expect(marks()).toEqual([]);
    expect(panels()).toEqual(["search", "files"]);
    await vi.waitFor(() => expect(fake.writes).toEqual([["chrome.rail.order", ["search", "files"]]]));
  });

  it("un trascinamento che non parte dalla rail non la segna né la riordina", async () => {
    unmount = (await import("./rail")).mountRail();
    await Promise.resolve();
    const data = new Map([["text/plain", "Benvenuto.md"]]);
    const files = sized(button("files"));
    const over = drag("dragover", 5, data);
    files.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(false);
    expect(marks()).toEqual([]);
    files.dispatchEvent(drag("drop", 5, data));
    expect(panels()).toEqual(["files", "search"]);
    await Promise.resolve();
    expect(fake.writes).toEqual([]);
  });
});

describe("dopo un gesto la rail torna a seguire le impostazioni della macchina", () => {
  let unmount: (() => void) | undefined;
  const PAGE = document.body.innerHTML;

  beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = PAGE;
    localStorage.clear();
    fake.writes.length = 0;
    fake.writeImpl = null;
    fake.menu = [];
    fake.entries = [entry("chrome.schema", 1)];
  });

  afterEach(() => unmount?.());

  const panels = (): string[] =>
    [...document.querySelectorAll<HTMLButtonElement>("#views-ribbon .rail-btn[data-panel]")].map((each) => each.dataset.panel!);
  const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  it("nascosta un'icona e finita la scrittura, chrome.rail.hidden vuoto la rimostra", async () => {
    const rail = await import("./rail");
    unmount = rail.mountRail();
    await flush();
    document.querySelector<HTMLButtonElement>(".rail-btn-manage")!.click();
    fake.menu[0]!.run!();
    expect(button("files").hidden).toBe(true);
    await vi.waitFor(() => expect(fake.writes).toEqual([["chrome.rail.hidden", ["files"]]]));
    await flush();
    rail.applyRailMachineSettings([entry("chrome.schema", 1), entry("chrome.rail.hidden", [])]);
    expect(button("files").hidden).toBe(false);
  });

  it("cambiato l'ordine e finita la scrittura, chrome.rail.order torna a comandare", async () => {
    const rail = await import("./rail");
    unmount = rail.mountRail();
    await flush();
    button("files").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
    expect(panels()).toEqual(["search", "files"]);
    await vi.waitFor(() => expect(fake.writes).toEqual([["chrome.rail.order", ["search", "files"]]]));
    await flush();
    rail.applyRailMachineSettings([entry("chrome.schema", 1), entry("chrome.rail.order", ["files", "search"])]);
    expect(panels()).toEqual(["files", "search"]);
  });

  it("finché la scrittura è in corso la rail tiene la scelta della persona", async () => {
    let finishHidden: (() => void) | null = null;
    let finishOrder: (() => void) | null = null;
    fake.writeImpl = (key) => new Promise<void>((resolve) => {
      if (key === "chrome.rail.hidden") finishHidden = resolve;
      if (key === "chrome.rail.order") finishOrder = resolve;
    });
    const rail = await import("./rail");
    unmount = rail.mountRail();
    await flush();
    document.querySelector<HTMLButtonElement>(".rail-btn-manage")!.click();
    fake.menu[0]!.run!();
    button("files").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
    expect(button("files").hidden).toBe(true);
    expect(panels()).toEqual(["search", "files"]);
    rail.applyRailMachineSettings([
      entry("chrome.schema", 1),
      entry("chrome.rail.hidden", []),
      entry("chrome.rail.order", ["files", "search"]),
    ]);
    expect(button("files").hidden).toBe(true);
    expect(panels()).toEqual(["search", "files"]);
    finishHidden!();
    finishOrder!();
    await flush();
    rail.applyRailMachineSettings([
      entry("chrome.schema", 1),
      entry("chrome.rail.hidden", []),
      entry("chrome.rail.order", ["files", "search"]),
    ]);
    expect(button("files").hidden).toBe(false);
    expect(panels()).toEqual(["files", "search"]);
  });

  /// Le scritture restano aperte finché il test non le chiude, in ordine.
  function held(): Array<{ key: string; done(): void; fail(): void }> {
    const writes: Array<{ key: string; done(): void; fail(): void }> = [];
    fake.writeImpl = (key) => new Promise<void>((resolve, reject) => {
      writes.push({ key, done: resolve, fail: () => reject(new Error("scrittura negata")) });
    });
    return writes;
  }
  const manage = (label: string): void => {
    document.querySelector<HTMLButtonElement>(".rail-btn-manage")!.click();
    fake.menu.find((item) => item.label === label)!.run!();
  };
  const hide = (panel: string): void => manage(`Nascondi ${button(panel).getAttribute("aria-label")}`);

  it("due icone nascoste di seguito: il rifiuto della prima non riporta indietro la seconda", async () => {
    const writes = held();
    const rail = await import("./rail");
    unmount = rail.mountRail();
    await flush();
    hide("files");
    hide("search");
    writes[0]!.fail();
    await flush();
    expect([button("files").hidden, button("search").hidden]).toEqual([true, true]);
    writes[1]!.done();
    await flush();
    // Finite le scritture, le impostazioni della macchina tornano a comandare.
    rail.applyRailMachineSettings([entry("chrome.schema", 1), entry("chrome.rail.hidden", ["search"])]);
    expect([button("files").hidden, button("search").hidden]).toEqual([false, true]);
  });

  it("se è la seconda a fallire resta la prima, e la macchina torna a comandare", async () => {
    const writes = held();
    const rail = await import("./rail");
    unmount = rail.mountRail();
    await flush();
    hide("files");
    hide("search");
    writes[0]!.done();
    writes[1]!.fail();
    await flush();
    expect([button("files").hidden, button("search").hidden]).toEqual([true, false]);
    rail.applyRailMachineSettings([entry("chrome.schema", 1), entry("chrome.rail.hidden", [])]);
    expect(button("files").hidden).toBe(false);
  });

  it("un ordine rifiutato dopo uno più nuovo non lo tocca, e la macchina torna a comandare", async () => {
    const writes = held();
    const rail = await import("./rail");
    unmount = rail.mountRail();
    await flush();
    const down = (id: string) => button(id).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
    down("files");
    down("search");
    down("files");
    writes[0]!.fail();
    writes[1]!.fail();
    await flush();
    expect(panels()).toEqual(["search", "files"]);
    writes[2]!.done();
    await flush();
    rail.applyRailMachineSettings([entry("chrome.schema", 1), entry("chrome.rail.order", ["files", "search"])]);
    expect(panels()).toEqual(["files", "search"]);
  });

  it("un workspace applicato durante una scrittura rifiutata resta com'è", async () => {
    const writes = held();
    const rail = await import("./rail");
    unmount = rail.mountRail();
    await flush();
    hide("files");
    rail.configureRail({ hiddenPanels: ["search"] });
    writes[0]!.fail();
    await flush();
    expect([button("files").hidden, button("search").hidden]).toEqual([false, true]);
  });

  it("un'icona nascosta mentre «ripristina» scrive non la cancella", async () => {
    fake.entries = [entry("chrome.schema", 1), entry("chrome.rail.order", ["search", "files"])];
    const writes = held();
    unmount = (await import("./rail")).mountRail();
    await vi.waitFor(() => expect(panels()).toEqual(["search", "files"]));
    manage("Ripristina ordine e icone predefiniti");
    hide("search");
    for (const write of writes) write.done();
    await flush();
    expect(writes.map((write) => write.key)).toEqual(["chrome.rail.order", "chrome.rail.hidden"]);
    expect(fake.writes[fake.writes.length - 1]).toEqual(["chrome.rail.hidden", ["search"]]);
    expect(button("search").hidden).toBe(true);
  });

  it("dopo «ripristina» riuscito la rail torna a seguire ordine e icone della macchina", async () => {
    fake.entries = [
      entry("chrome.schema", 1),
      entry("chrome.rail.order", ["search", "files"]),
      entry("chrome.rail.hidden", ["files"]),
    ];
    const rail = await import("./rail");
    unmount = rail.mountRail();
    await vi.waitFor(() => expect(button("files").hidden).toBe(true));
    document.querySelector<HTMLButtonElement>(".rail-btn-manage")!.click();
    fake.menu.find((item) => item.label === "Ripristina ordine e icone predefiniti")!.run!();
    await vi.waitFor(() => expect(fake.writes).toEqual([["chrome.rail.order", []], ["chrome.rail.hidden", []]]));
    await flush();
    rail.applyRailMachineSettings([
      entry("chrome.schema", 1),
      entry("chrome.rail.order", ["search", "files"]),
      entry("chrome.rail.hidden", ["search"]),
    ]);
    expect(panels()).toEqual(["search", "files"]);
    expect(button("search").hidden).toBe(true);
  });

  it("«ripristina» fallito a metà lascia a schermo ciò che c'è sulla macchina", async () => {
    fake.entries = [
      entry("chrome.schema", 1),
      entry("chrome.rail.order", ["search", "files"]),
      entry("chrome.rail.hidden", ["files"]),
    ];
    fake.writeImpl = async (key) => {
      if (key === "chrome.rail.hidden") throw new Error("scrittura negata");
    };
    unmount = (await import("./rail")).mountRail();
    await vi.waitFor(() => expect(button("files").hidden).toBe(true));
    document.querySelector<HTMLButtonElement>(".rail-btn-manage")!.click();
    fake.menu.find((item) => item.label === "Ripristina ordine e icone predefiniti")!.run!();
    await vi.waitFor(() => expect(button("files").hidden).toBe(true));
    // L'ordine l'ha già dimenticato: quello di prima non torna.
    expect(panels()).toEqual(["files", "search"]);
  });

  it("una scrittura fallita rimette ciò che c'era, compreso il precedente stato di geometria", async () => {
    fake.writeImpl = async () => {
      throw new Error("scrittura negata");
    };
    const rail = await import("./rail");
    unmount = rail.mountRail();
    await flush();
    // Senza workspace: dopo il fallimento le impostazioni della macchina continuano a valere.
    document.querySelector<HTMLButtonElement>(".rail-btn-manage")!.click();
    fake.menu[0]!.run!();
    expect(button("files").hidden).toBe(true);
    await vi.waitFor(() => expect(button("files").hidden).toBe(false));
    rail.applyRailMachineSettings([entry("chrome.schema", 1), entry("chrome.rail.hidden", ["search"])]);
    expect(button("search").hidden).toBe(true);

    // Con workspace applicato: dopo il fallimento la sua geometria resta protetta.
    rail.configureRail({ railOrder: ["search", "files"] });
    expect(panels()).toEqual(["search", "files"]);
    button("search").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true }));
    expect(panels()).toEqual(["files", "search"]);
    await vi.waitFor(() => expect(panels()).toEqual(["search", "files"]));
    rail.applyRailMachineSettings([entry("chrome.schema", 1), entry("chrome.rail.order", ["files", "search"])]);
    expect(panels()).toEqual(["search", "files"]);
  });
});
