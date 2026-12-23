// @vitest-environment happy-dom
// Il trascinamento di una linguetta su un'altra (UX-044): conta il lato, e un
// tratto segna dove finirà.
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
// La disposizione che la funzione riceve non conta qui.
vi.mock("../state/layout", () => ({
  layout: { panes: {} },
  moveTab: (...args: unknown[]) => (calls.push(`moveTab ${args.join(" ")}`), true),
  moveTabToPane: (from: string, index: number, to: string, _: unknown, at?: number) => (calls.push(`moveTabToPane ${from} ${index} ${to} ${at}`), true),
}));

import type { Tab } from "../state/layout";
import { TAB_DRAG_TYPE } from "../ui/drag-types";
import { reorderTarget, wireTabDrag } from "./tab-drag";

/// Un evento di trascinamento col punto e i dati, come lo dà la webview.
function drag(type: string, clientX: number, data: Map<string, string>): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clientX", { value: clientX });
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

/// Una striscia di linguette larghe 100 px: la `i`-esima va da `i*100` a `i*100+100`.
function strip(pane: string, tabs: Tab[]): HTMLElement[] {
  return tabs.map((tab, index) => {
    const item = document.createElement("div");
    item.className = "tab-entry";
    item.dataset.pane = pane;
    item.getBoundingClientRect = () =>
      ({ left: index * 100, right: index * 100 + 100, width: 100, top: 0, bottom: 30, height: 30, x: index * 100, y: 0, toJSON: () => ({}) }) as DOMRect;
    document.body.append(item);
    wireTabDrag(pane, item, index, tab, () => calls.push("moved"));
    return item;
  });
}

const doc = (name: string, pinned = false): Tab => ({ k: "doc", doc: name, ...(pinned ? { pinned } : {}) }) as Tab;
const marks = (): string[] =>
  [...document.querySelectorAll<HTMLElement>(".tab-entry.drop-before, .tab-entry.drop-after")].map(
    (item) => `${item.dataset.pane}:${[...item.parentElement!.children].indexOf(item)}:${item.classList.contains("drop-before") ? "prima" : "dopo"}`,
  );

describe("trascinare una linguetta su un'altra", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    calls.length = 0;
  });

  it("dove finisce dipende dal lato, e resta dov'è se non cambierebbe niente", () => {
    expect(reorderTarget(0, 2, "before")).toBe(1);
    expect(reorderTarget(0, 2, "after")).toBe(2);
    expect(reorderTarget(2, 0, "before")).toBe(0);
    expect(reorderTarget(2, 0, "after")).toBe(1);
    expect(reorderTarget(1, 1, "before")).toBeNull();
    expect(reorderTarget(0, 1, "before")).toBeNull();
    expect(reorderTarget(1, 0, "after")).toBeNull();
  });

  it("la metà sinistra mette prima, la destra dopo, e il tratto lo segna mentre si trascina", () => {
    const [first, , third] = strip("main", [doc("a.md"), doc("b.md"), doc("c.md")]);
    const data = new Map<string, string>();
    first!.dispatchEvent(drag("dragstart", 50, data));
    third!.dispatchEvent(drag("dragover", 210, data));
    expect(marks()).toEqual(["main:2:prima"]);
    third!.dispatchEvent(drag("dragover", 290, data));
    expect(marks()).toEqual(["main:2:dopo"]);
    // Sopra sé stessa nessun tratto.
    first!.dispatchEvent(drag("dragover", 50, data));
    expect(marks()).toEqual([]);
    third!.dispatchEvent(drag("dragover", 210, data));
    third!.dispatchEvent(drag("drop", 210, data));
    expect(marks()).toEqual([]);
    // Prima della terza: fra la seconda e la terza, non al posto della terza.
    expect(calls).toEqual(["moveTab main 0 1", "moved"]);
    calls.length = 0;
    third!.dispatchEvent(drag("dragstart", 250, data));
    first!.dispatchEvent(drag("drop", 90, data));
    expect(calls).toEqual(["moveTab main 2 1", "moved"]);
  });

  it("su una linguetta di un altro riquadro cade dal lato scelto", () => {
    const main = strip("main", [doc("a.md"), doc("b.md")]);
    const other = strip("other", [doc("x.md"), doc("y.md")]);
    const data = new Map<string, string>();
    other[1]!.dispatchEvent(drag("dragstart", 150, data));
    main[1]!.dispatchEvent(drag("dragover", 190, data));
    expect(marks()).toEqual(["main:1:dopo"]);
    main[1]!.dispatchEvent(drag("drop", 190, data));
    expect(calls).toEqual(["moveTabToPane other 1 main 2", "moved"]);
  });

  it("porta la linguetta in un tipo suo: il testo semplice finirebbe scritto nella nota", () => {
    const [first] = strip("main", [doc("a.md"), doc("b.md")]);
    const data = new Map<string, string>();
    first!.dispatchEvent(drag("dragstart", 50, data));
    expect([...data.keys()]).toEqual([TAB_DRAG_TYPE]);
    first!.dispatchEvent(drag("dragend", 50, data));
  });

  it("una linguetta appuntata non si trascina, e un trascinamento che non è una linguetta non segna niente", () => {
    const [pinned, free] = strip("main", [doc("a.md", true), doc("b.md")]);
    expect(pinned!.draggable).not.toBe(true);
    expect(free!.draggable).toBe(true);
    const data = new Map([["text/plain", JSON.stringify({ pane: "main", index: 1 })]]);
    free!.dispatchEvent(drag("dragover", 150, data));
    expect(marks()).toEqual([]);
    free!.dispatchEvent(drag("drop", 150, data));
    expect(calls).toEqual([]);
  });
});
