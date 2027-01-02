// Evidenziazioni salvate nel popup (unione senza perdita, limite 100 con
// messaggio dedicato, nota sugli saltati) e normalizzazione degli spazi
// durante il ripristino nel documento.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { runPopup } from "./popup-stub.mjs";

const require = createRequire(import.meta.url);
const Extract = require("../src/extract.js");
const I18n = require("../src/i18n.js");

const CLEAN = "https://example.com/a?b=c";
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 1)); };
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

describe("popup: saved highlights are preserved when adding a new one", () => {
  it("keeps unfound saved marks and saved text for matching ids, then appends new ones", async () => {
    const { byId, storage } = await runPopup({
      local: {
        "fub-highlights-v1": {
          [CLEAN]: {
            enabled: true,
            marks: [
              { id: "h-1", text: "kept" },
              { id: "h-2", text: "lost" },
            ],
          },
        },
      },
      page: {
        highlights: [
          { id: "h-1", text: "kep" },
          { id: "h-3", text: "added" },
        ],
      },
      highlight: { created: 1, id: "h-3", text: "added" },
    });
    byId("highlight").fire("click");
    await settle();
    assert.deepEqual(JSON.parse(JSON.stringify(storage["fub-highlights-v1"][CLEAN].marks)), [
      { id: "h-1", text: "kept" },
      { id: "h-2", text: "lost" },
      { id: "h-3", text: "added" },
    ]);
    assert.equal(byId("error").textContent, "");
  });

  it("at 100 saved marks refuses to overwrite and shows the dedicated limit error", async () => {
    const hundred = Array.from({ length: 100 }, (_, i) => ({ id: "h-" + (i + 1), text: "saved " + (i + 1) }));
    const { byId, storage, writes } = await runPopup({
      local: {
        "fub-highlights-v1": {
          [CLEAN]: { enabled: true, marks: hundred.map((m) => ({ ...m })) },
        },
      },
      page: { highlights: [{ id: "h-101", text: "new mark" }] },
      highlight: { created: 1, id: "h-101", text: "new mark" },
    });
    byId("highlight").fire("click");
    await settle();
    assert.equal(writes.length, 0);
    assert.deepEqual(storage["fub-highlights-v1"][CLEAN].marks, hundred);
    assert.equal(byId("error").textContent, I18n.STRINGS["popup.highlights.limit"].en);
    assert.notEqual(byId("error").textContent, I18n.STRINGS["popup.highlights.failed"].en);
    assert.ok(I18n.STRINGS["popup.highlights.limit"].it.length > 0);
  });

  it("reports skipped saved highlights in the preview capture notes across refreshes", async () => {
    const { byId } = await runPopup({
      local: {
        "fub-highlights-v1": {
          [CLEAN]: {
            enabled: true,
            marks: [
              { id: "h-1", text: "kept" },
              { id: "h-2", text: "lost" },
            ],
          },
        },
      },
      restore: { restored: 1, skipped: 1 },
    });
    const note = I18n.STRINGS["popup.highlights.skipped.one"].en;
    assert.ok(byId("preview").textContent.includes("--- capture notes ---"), byId("preview").textContent);
    assert.ok(byId("preview").textContent.includes(note), byId("preview").textContent);
    byId("title").value = "Changed";
    byId("title").fire("input");
    assert.ok(byId("preview").textContent.includes(note), byId("preview").textContent);
    assert.ok(I18n.STRINGS["popup.highlights.skipped.one"].it.length > 0);
    assert.ok(I18n.STRINGS["popup.highlights.skipped.many"].it.length > 0);
  });

  it("queues highlight behind a slow initial load so the new mark is still saved", async () => {
    const firstRead = deferred();
    const firstStarted = deferred();
    const secondRead = deferred();
    let reads = 0;
    const { byId, storage } = await runPopup({
      waitPreview: false,
      local: {
        "fub-highlights-v1": {
          [CLEAN]: { enabled: true, marks: [{ id: "h-1", text: "kept" }] },
        },
      },
      page: () => {
        reads++;
        if (reads === 1) {
          firstStarted.resolve();
          return firstRead.promise;
        }
        return secondRead.promise;
      },
      highlight: { created: 1, id: "h-2", text: "nuova" },
    });
    await firstStarted.promise;
    byId("highlight").fire("click");
    await settle();
    firstRead.resolve({ highlights: [] });
    await settle();
    secondRead.resolve({ highlights: [{ id: "h-2", text: "nuova" }] });
    await settle();
    assert.deepEqual(JSON.parse(JSON.stringify(storage["fub-highlights-v1"][CLEAN].marks)), [
      { id: "h-1", text: "kept" },
      { id: "h-2", text: "nuova" },
    ]);
    assert.equal(byId("status").textContent, I18n.STRINGS["popup.highlight.persisted"].en);
  });

  it("saves both marks when highlight is clicked twice in a row", async () => {
    const readAfterFirst = deferred();
    const readAfterSecond = deferred();
    let reads = 0;
    const { byId, storage } = await runPopup({
      local: {
        "fub-highlights-v1": {
          [CLEAN]: { enabled: true, marks: [{ id: "h-1", text: "kept" }] },
        },
      },
      page: () => {
        reads++;
        if (reads === 1) return { highlights: [] };
        if (reads === 2) return readAfterFirst.promise;
        return readAfterSecond.promise;
      },
      highlight: { created: 1, id: "h-2", text: "seconda" },
    });
    byId("highlight").fire("click");
    byId("highlight").fire("click");
    await settle();
    readAfterFirst.resolve({ highlights: [{ id: "h-2", text: "seconda" }] });
    await settle();
    readAfterSecond.resolve({
      highlights: [
        { id: "h-2", text: "seconda" },
        { id: "h-3", text: "terza" },
      ],
    });
    await settle();
    assert.deepEqual(JSON.parse(JSON.stringify(storage["fub-highlights-v1"][CLEAN].marks)), [
      { id: "h-1", text: "kept" },
      { id: "h-2", text: "seconda" },
      { id: "h-3", text: "terza" },
    ]);
  });

  it("never shows persisted status when storage write fails after a highlight", async () => {
    const { byId } = await runPopup({
      local: {
        "fub-highlights-v1": {
          [CLEAN]: { enabled: true, marks: [{ id: "h-1", text: "kept" }] },
        },
      },
      page: { highlights: [{ id: "h-2", text: "nuova" }] },
      highlight: { created: 1, id: "h-2", text: "nuova" },
      onWrite: async () => { throw new Error("quota"); },
    });
    const statusEl = byId("status");
    let currentStatus = statusEl.textContent;
    const seenStatuses = [];
    Object.defineProperty(statusEl, "textContent", {
      get() { return currentStatus; },
      set(v) { currentStatus = v; seenStatuses.push(v); },
    });
    byId("highlight").fire("click");
    await settle();
    assert.equal(byId("status").textContent, "");
    assert.ok(byId("error").textContent.includes(I18n.STRINGS["popup.highlights.failed"].en));
    assert.ok(!seenStatuses.includes(I18n.STRINGS["popup.highlight.persisted"].en));
  });

  it("does not save or show saved when opt-in is ticked and unticked before the reading answers", async () => {
    const optInRead = deferred();
    const optInReadStarted = deferred();
    let reads = 0;
    const { byId, storage } = await runPopup({
      local: { "fub-highlights-v1": {} },
      page: () => {
        reads++;
        if (reads === 1) return { highlights: [{ id: "h-1", text: "uno" }] };
        optInReadStarted.resolve();
        return optInRead.promise;
      },
    });
    assert.equal(byId("persistHighlights").checked, false);
    byId("persistHighlights").checked = true;
    byId("persistHighlights").fire("change");
    await optInReadStarted.promise;
    byId("persistHighlights").checked = false;
    byId("persistHighlights").fire("change");
    optInRead.resolve({ highlights: [{ id: "h-1", text: "uno" }] });
    await settle();
    const pages = storage["fub-highlights-v1"] || {};
    assert.equal(Object.values(pages).some((p) => p && p.enabled === true), false);
    assert.equal(byId("persistHighlights").checked, false);
    assert.notEqual(byId("status").textContent, I18n.STRINGS["popup.highlights.saved"].en);
  });

  it("clears the skipped-highlights note from preview when opt-in is turned off", async () => {
    const { byId } = await runPopup({
      local: {
        "fub-highlights-v1": {
          [CLEAN]: { enabled: true, marks: [{ id: "h-1", text: "lost" }] },
        },
      },
      restore: { restored: 0, skipped: 1 },
    });
    const note = I18n.STRINGS["popup.highlights.skipped.one"].en;
    assert.ok(byId("preview").textContent.includes(note), byId("preview").textContent);
    byId("persistHighlights").checked = false;
    byId("persistHighlights").fire("change");
    await settle();
    assert.ok(!byId("preview").textContent.includes(note), byId("preview").textContent);
    assert.equal(byId("status").textContent, I18n.STRINGS["popup.highlights.removed"].en);
  });
});

function makeHighlightDoc(texts, opts = {}) {
  const ranges = [];
  const marks = new Map();
  const nodes = texts.map((value) => ({
    nodeValue: value,
    parentElement: { closest: () => null },
  }));
  const forbidden = opts.forbidden || [];
  const ancestor = {
    nodeType: 1,
    closest: opts.ancestorClosest || (() => null),
    querySelector: () => forbidden[0] || null,
    querySelectorAll: (sel) => (typeof opts.querySelectorAll === "function" ? opts.querySelectorAll(sel) : forbidden),
  };
  const doc = {
    body: {},
    createTreeWalker() {
      let i = 0;
      return {
        nextNode() { return i < nodes.length ? nodes[i++] : null; },
      };
    },
    querySelector(sel) {
      const m = /^mark\[data-fub-highlight="([^"]+)"\]$/.exec(sel);
      return m && marks.has(m[1]) ? marks.get(m[1]) : null;
    },
    createRange() {
      return {
        startNode: null, startOffset: -1,
        endNode: null, endOffset: -1,
        commonAncestorContainer: ancestor,
        setStart(node, offset) { this.startNode = node; this.startOffset = offset; },
        setEnd(node, offset) { this.endNode = node; this.endOffset = offset; },
        intersectsNode(el) {
          return typeof opts.intersectsNode === "function" ? opts.intersectsNode(el, this) : false;
        },
        extractContents() {
          const from = nodes.indexOf(this.startNode);
          const to = nodes.indexOf(this.endNode);
          if (from === to) return this.startNode.nodeValue.slice(this.startOffset, this.endOffset);
          let out = this.startNode.nodeValue.slice(this.startOffset);
          for (let i = from + 1; i < to; i++) out += nodes[i].nodeValue;
          out += this.endNode.nodeValue.slice(0, this.endOffset);
          return out;
        },
        insertNode(el) {
          ranges.push({
            id: el.id,
            startNode: this.startNode,
            startOffset: this.startOffset,
            endNode: this.endNode,
            endOffset: this.endOffset,
            content: el.content,
          });
          marks.set(el.id, el);
        },
      };
    },
    createElement() {
      return {
        id: "", content: "",
        setAttribute(k, v) { if (k === "data-fub-highlight") this.id = v; },
        appendChild(c) { this.content = c; },
      };
    },
  };
  return { doc, nodes, ranges };
}

describe("extract: collapseWhitespace and restoring over line breaks", () => {
  it("collapses runs of whitespace and maps each character to its first raw index", () => {
    const r = Extract.collapseWhitespace("uno\n   due  tre");
    assert.equal(r.text, "uno due tre");
    assert.equal(r.map.length, r.text.length);
    assert.equal(r.map[r.text.indexOf("due")], 7);
    assert.equal(r.map[r.text.length - 1], 14);
  });

  it("maps text with no whitespace runs to itself", () => {
    const plain = Extract.collapseWhitespace("parola");
    assert.equal(plain.text, "parola");
    assert.deepEqual(plain.map, [0, 1, 2, 3, 4, 5]);
    const single = Extract.collapseWhitespace("uno due tre");
    assert.equal(single.text, "uno due tre");
    assert.deepEqual(single.map, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("turns leading and trailing whitespace runs into one space each with the right index", () => {
    const r = Extract.collapseWhitespace("  \tuno\n  ");
    assert.equal(r.text, " uno ");
    assert.deepEqual(r.map, [0, 3, 4, 5, 6]);
  });

  it("drops whitespace runs and keeps raw indices when separator is empty", () => {
    assert.deepEqual(Extract.collapseWhitespace(" a  b ", ""), { text: "ab", map: [1, 4] });
  });

  it("restoreHighlights matches across newlines and skips whitespace-only records", () => {
    const raw = "uno\n   due  tre";
    const { doc, nodes, ranges } = makeHighlightDoc([raw]);
    const res = Extract.restoreHighlights(doc, [
      { id: "h-1", text: "uno due tre" },
      { id: "h-2", text: "  \n " },
    ]);
    assert.deepEqual(res, { restored: 1, skipped: 1 });
    assert.deepEqual(ranges, [{
      id: "h-1", startNode: nodes[0], startOffset: 0, endNode: nodes[0], endOffset: 15, content: raw,
    }]);
  });

  it("restores highlights across two blocks and skips ambiguous matches", () => {
    const across = makeHighlightDoc(["Primo paragrafo", "Secondo paragrafo"]);
    assert.deepEqual(
      Extract.restoreHighlights(across.doc, [{ id: "h-1", text: "Primo paragrafo Secondo paragrafo" }]),
      { restored: 1, skipped: 0 }
    );
    assert.equal(across.ranges.length, 1);
    assert.equal(across.ranges[0].startNode, across.nodes[0]);
    assert.equal(across.ranges[0].startOffset, 0);
    assert.equal(across.ranges[0].endNode, across.nodes[1]);
    assert.equal(across.ranges[0].endOffset, 17);

    const joined = makeHighlightDoc(["uno", "due"]);
    assert.deepEqual(
      Extract.restoreHighlights(joined.doc, [{ id: "h-2", text: "unodue" }]),
      { restored: 1, skipped: 0 }
    );

    const withBreak = makeHighlightDoc(["uno\n", "due"]);
    assert.deepEqual(
      Extract.restoreHighlights(withBreak.doc, [{ id: "h-3", text: "unodue" }]),
      { restored: 1, skipped: 0 }
    );

    const dupFirst = makeHighlightDoc(["a b", "a b"]);
    assert.deepEqual(
      Extract.restoreHighlights(dupFirst.doc, [{ id: "h-4", text: "a b" }]),
      { restored: 0, skipped: 1 }
    );

    const dupCompact = makeHighlightDoc(["ab", "a", "b"]);
    assert.deepEqual(
      Extract.restoreHighlights(dupCompact.doc, [{ id: "h-5", text: "a b" }]),
      { restored: 0, skipped: 1 }
    );
  });

  it("blocks restore only when a forbidden element intersects the range or contains the ancestor", () => {
    const scriptEl = { tagName: "SCRIPT" };
    const outside = makeHighlightDoc(["Primo ", "secondo"], {
      forbidden: [scriptEl],
      intersectsNode: () => false,
    });
    assert.deepEqual(
      Extract.restoreHighlights(outside.doc, [{ id: "h-1", text: "Primo secondo" }]),
      { restored: 1, skipped: 0 }
    );

    const inside = makeHighlightDoc(["Primo ", "secondo"], {
      forbidden: [scriptEl],
      intersectsNode: (el) => el === scriptEl,
    });
    assert.deepEqual(
      Extract.restoreHighlights(inside.doc, [{ id: "h-1", text: "Primo secondo" }]),
      { restored: 0, skipped: 1 }
    );

    const inEditable = makeHighlightDoc(["Primo ", "secondo"], {
      ancestorClosest: (sel) => (sel.includes("[contenteditable]") ? {} : null),
    });
    assert.deepEqual(
      Extract.restoreHighlights(inEditable.doc, [{ id: "h-1", text: "Primo secondo" }]),
      { restored: 0, skipped: 1 }
    );

    const textareaEl = { tagName: "TEXTAREA" };
    const overTextarea = makeHighlightDoc(["Primo ", "secondo"], {
      querySelectorAll: (sel) => (sel.includes("textarea") ? [textareaEl] : []),
      intersectsNode: (el) => el === textareaEl,
    });
    assert.deepEqual(
      Extract.restoreHighlights(overTextarea.doc, [{ id: "h-1", text: "Primo secondo" }]),
      { restored: 0, skipped: 1 }
    );
  });

  it("does not let a skipped later candidate block an earlier overlapping one", () => {
    const blockedEl = { tagName: "SCRIPT" };
    const docState = makeHighlightDoc(["foo bar", "baz"], {
      forbidden: [blockedEl],
      intersectsNode: (el, range) =>
        el === blockedEl && range.startNode === docState.nodes[0] && range.endNode === docState.nodes[1],
    });
    assert.deepEqual(
      Extract.restoreHighlights(docState.doc, [
        { id: "h-1", text: "foo bar" },
        { id: "h-2", text: "bar baz" },
      ]),
      { restored: 1, skipped: 1 }
    );
    assert.deepEqual(docState.ranges.map((r) => r.id), ["h-1"]);
  });
});
