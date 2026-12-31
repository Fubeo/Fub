// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import type { UiNode } from "../../host/contract";
import type { HistoryTreePayload } from "../../host/contract-history";
import { renderHistoryTree } from "../history-tree";
import { openLifetime } from "../lifetime";
import { LIST_PAGE, mountTree } from "../node";
import { countBox } from "./count";

// I nodi sono quelli che mandano le viste in Rust, disegnati dal codice vero:
// una classe che cambia in `node.ts` deve far cadere queste prove.
const node = (n: object): UiNode => n as UiNode;
const column = (...children: UiNode[]): UiNode => node({ node: "stack", dir: "column", gap: 1, children });
const row = (key: string, ...children: UiNode[]): UiNode => node({ node: "stack", dir: "row", gap: 1, key, children });
const item = (title: string): UiNode => node({ node: "list_item", title, subtitle: null, action: null });
const list = (n: number): UiNode => node({ node: "list", items: Array.from({ length: n }, (_, i) => item(`v${i}`)) });
const section = (key: string, ...children: UiNode[]): UiNode =>
  node({ node: "section", title: key, collapsed: false, key, children });
const tick = (field: string): UiNode =>
  node({ node: "checkbox", field, label: field, value: false, action: null, key: field });
const text = (content: string): UiNode => node({ node: "text", content });

const life = openLifetime();
afterEach(() => document.body.replaceChildren());

function mount(viewId: string): { body: HTMLElement; note: () => string; show: (n: UiNode | string) => Promise<void> } {
  const panel = document.createElement("section");
  panel.innerHTML = '<header class="box-h"><span class="box-n"></span></header><div class="declared-view"></div>';
  document.body.append(panel);
  const body = panel.querySelector<HTMLElement>(".declared-view")!;
  countBox(viewId, panel, body, life);
  return {
    body,
    note: () => panel.querySelector(".box-n")!.textContent ?? "",
    show: async (n) => {
      if (typeof n === "string") body.innerHTML = n;
      else mountTree(body, n, () => {});
      await new Promise((r) => setTimeout(r, 0));
    },
  };
}

describe("la nota accanto al nome del riquadro", () => {
  it("Calendario: il mese disegnato in tre lettere, non quello dei giorni di bordo", async () => {
    const box = mount("calendar");
    await box.show('<button class="cal-day" data-out data-day="2026-10-31"></button><button class="cal-day" data-day="2026-11-01"></button>');
    expect(box.note()).toBe("nov");
    await box.show('<button class="cal-day" data-day="2026-12-01"></button>');
    expect(box.note()).toBe("dic");
  });

  it("Cronologia: le versioni della nota, e niente quando la nota aperta non ne ha", async () => {
    const box = mount("history");
    const versions = [3, 2, 1].map((ts) => ({ ts, note: "", add: 1, del: 0 }));
    renderHistoryTree(box.body, { doc: "a.md", head: 3, versions } as unknown as HistoryTreePayload, () => {});
    await new Promise((r) => setTimeout(r, 0));
    expect(box.note()).toBe("3");
    await box.show(node({ node: "empty_state", title: "Nessuna versione.", detail: null, action: null }));
    expect(box.note()).toBe("");
  });

  it("Compiti: quelli aperti; tace quando la lista è tagliata", async () => {
    const box = mount("tasks");
    const due = section("overdue", column(tick("done"), row("m")), column(tick("done"), row("m")));
    await box.show(column(due, section("today", column(tick("done")))));
    expect(box.note()).toBe("3");
    await box.show(column(due, text("I primi 300 di 412")));
    expect(box.note()).toBe("");
  });

  it("Collegamenti: chi cita più chi è citato, senza le altre parti", async () => {
    const box = mount("backlinks");
    await box.show(column(section("incoming", list(2)), section("property_links", list(4)), section("outgoing", list(3)), section("unlinked", list(5))));
    expect(box.note()).toBe("5");
  });

  it("Tag: uno per spunta, nell'elenco e nell'albero", async () => {
    const box = mount("tags");
    await box.show(column(node({ node: "list", items: [row("a", item("#a"), tick("select:a")), row("b", item("#b"), tick("select:b"))] })));
    expect(box.note()).toBe("2");
    const leaf = (k: string): UiNode =>
      node({ node: "tree_item", label: k, expanded: true, action: null, selected: false, key: k, children: [tick(`select:${k}`)] });
    const branch = node({ node: "tree_item", label: "a", expanded: true, action: null, selected: false, key: "tree:a", children: [leaf("a/b"), leaf("a/c")] });
    await box.show(column(node({ node: "tree", roots: [branch] })));
    expect(box.note()).toBe("2");
  });

  it("Ricerche salvate: le ricerche, non i risultati di quella eseguita", async () => {
    const box = mount("queries");
    await box.show(column(list(3), column(list(7)), section("new", column())));
    expect(box.note()).toBe("3");
  });

  it("Proprietà: una per riga, senza i bottoni in testa né il modulo", async () => {
    const box = mount("properties");
    const buttons = node({ node: "stack", dir: "row", gap: 1, children: [] });
    await box.show(column(buttons, row("stato", text("bozza")), row("tag", text("x")), section("add", column())));
    expect(box.note()).toBe("2");
  });

  it("un elenco che ne mostra solo una parte tace, e uno vuoto non scrive zero", async () => {
    const box = mount("backup");
    await box.show(column(list(LIST_PAGE + 1)));
    expect(box.note()).toBe("");
    await box.show(column(node({ node: "empty_state", message: "Niente" })));
    expect(box.note()).toBe("");
  });

  it("una vista che non conta niente resta senza nota", async () => {
    const box = mount("dashboard");
    await box.show(column(list(2)));
    expect(box.note()).toBe("");
  });
});
