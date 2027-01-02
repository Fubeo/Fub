// La richiesta lasciata dal menu della pagina, il tipo di ritaglio senza
// materia, i selettori personali e l'ascoltatore iniettato a ogni apertura.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { runPopup } from "./popup-stub.mjs";

const SELECTORS = [{ name: "prezzo", selector: ".price" }];
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 1)); };

describe("popup: a request left by the page menu", () => {
  it("is honoured on its own tab, once", async () => {
    const { byId, asked, storage } = await runPopup({ local: { "fub-pending-kind": "selection", "fub-pending-tab": 7 } });
    assert.equal(byId("kind").value, "selection");
    assert.deepEqual([...new Set(asked)], [7]);
    assert.equal("fub-pending-kind" in storage, false);
  });

  it("left on another tab does not take that page nor its kind", async () => {
    const { byId, asked, storage } = await runPopup({ local: { "fub-pending-kind": "selection", "fub-pending-tab": 3 } });
    assert.equal(byId("kind").value, "article");
    assert.deepEqual([...new Set(asked)], [7]);
    assert.equal("fub-pending-tab" in storage, false);
  });
});

describe("popup: a kind with nothing to take", () => {
  it("says that the whole article is captured", async () => {
    const none = (await runPopup({ kind: "selection" })).byId("preview").textContent;
    assert.match(none, /body/);
    assert.match(none, /Nothing is selected on the page: the whole article is captured\./);
    assert.doesNotMatch(none, /Only the selection was clipped/);
    const marks = (await runPopup({ kind: "highlights" })).byId("preview").textContent;
    assert.match(marks, /This page has no highlights: the whole article is captured\./);
  });

  it("stays silent with a selection", async () => {
    const page = { selection: { text: "scelto", html: "<p>scelto</p>" } };
    const text = (await runPopup({ kind: "selection", page })).byId("preview").textContent;
    assert.match(text, /scelto/);
    assert.match(text, /Only the selection was clipped/);
    assert.doesNotMatch(text, /whole article/);
  });
});

describe("popup: saving highlights", () => {
  it("reads the page with the personal selectors too", async () => {
    const { byId, messages } = await runPopup({ local: { "fub-selectors": SELECTORS } });
    const first = messages.filter((m) => m.type === "fub:extract").at(-1).opts.selectors.length;
    byId("persistHighlights").checked = true;
    byId("persistHighlights").fire("change");
    await settle();
    const all = messages.filter((m) => m.type === "fub:extract");
    assert.equal(all.length, 2);
    assert.equal(all[1].opts.selectors.length, first);
    assert.equal(first, 1);
  });
});

describe("page script: injected at every opening", () => {
  it("keeps one listener", () => {
    const listeners = new Set();
    const context = vm.createContext({
      console, URL,
      document: {},
      browser: { runtime: { id: "x", onMessage: { addListener: (f) => listeners.add(f), removeListener: (f) => listeners.delete(f) } } },
    });
    context.window = context;
    const code = readFileSync(new URL("../src/extract.js", import.meta.url), "utf8");
    vm.runInContext(code, context);
    const [first] = listeners;
    vm.runInContext(code, context);
    assert.equal(listeners.size, 1);
    assert.equal(listeners.has(first), false);
  });
});
