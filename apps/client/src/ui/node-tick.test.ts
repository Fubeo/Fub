// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

// Il centro notifiche e le icone delle pagine si fingono come in node.test.ts:
// qui conta soltanto la spunta accanto a una voce (`node-tick.ts`).
vi.mock("./notify", () => ({ notify: vi.fn() }));
vi.mock("../state/page-icons", () => ({ pageIcon: () => null, pageIconsRevision: () => 0 }));
import type { UiNode } from "../host/contract";
import { mountTree } from "./node";

afterEach(() => {
  document.body.replaceChildren();
});

const mount = (node: UiNode): HTMLElement => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  mountTree(host, node, async () => {});
  return host;
};

// UX-011: la casella accanto a una voce (la spunta di un tag) ha il suo nome
// per chi legge lo schermo; alla vista lo dice il suggerimento della shell,
// non una scritta ripetuta su ogni riga. Una casella da sola resta com'è.
describe("la spunta di una voce", () => {
  const tick = (tag: string, value: boolean): UiNode =>
    ({ node: "checkbox", field: `select:${tag}`, label: `Seleziona #${tag}`, value, action: { action: "select", payload: { tag } } }) as UiNode;
  const leaf = (tag: string): UiNode =>
    ({ node: "list_item", title: `#${tag}`, subtitle: "3", action: { action: "search", payload: { tag } }, selected: false }) as UiNode;

  it("in una riga d'elenco: nome accessibile, etichetta nascosta, suggerimento", () => {
    const host = mount({
      node: "list",
      items: [{ node: "stack", dir: "row", gap: 1, children: [leaf("rust"), tick("rust", true)] }],
    } as UiNode);
    const box = host.querySelector<HTMLElement>(".ui-checkbox")!;
    const input = box.querySelector<HTMLInputElement>("input")!;
    expect(box.hasAttribute("data-tick")).toBe(true);
    expect(input.checked).toBe(true);
    expect(input.labels?.[0]?.textContent).toBe("Seleziona #rust");
    input.focus();
    expect(document.getElementById("fub-tooltip")?.textContent).toBe("Seleziona #rust");
    expect(box.hasAttribute("title")).toBe(false);
  });

  it("figlia di una voce d'albero, anche dopo un ridisegno", () => {
    const tree = (value: boolean): UiNode =>
      ({ node: "tree", roots: [{ node: "tree_item", label: "#a/b (1)", action: null, selected: value, expanded: true, children: [tick("a/b", value)] }] }) as UiNode;
    const host = document.createElement("div");
    document.body.appendChild(host);
    mountTree(host, tree(false), async () => {});
    mountTree(host, tree(true), async () => {});
    const box = host.querySelector<HTMLElement>(".ui-checkbox")!;
    expect(box.hasAttribute("data-tick")).toBe(true);
    expect(box.querySelector<HTMLInputElement>("input")!.checked).toBe(true);
  });

  it("una casella da sola non è la spunta di niente", () => {
    const host = mount(tick("solo", false));
    expect(host.querySelector(".ui-checkbox")!.hasAttribute("data-tick")).toBe(false);
  });
});
