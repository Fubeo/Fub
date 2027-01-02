// Shared VM harness for running the real popup.js against a stub DOM and a
// stub browser namespace. Holds no tests of its own.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SCRIPTS = ["i18n.js", "capture.js", "emphasis.js", "convert.js", "matcher.js", "templates.js", "selectors.js", "images.js", "interpreter.js", "keystore.js", "channel.js", "popup.js"];
const DIRTY = "https://user:token@example.com/a?b=c";
const CLEAN = "https://example.com/a?b=c";

export function element() {
  const listeners = {};
  return {
    // Vuotare l'elemento toglie i figli, come nel DOM.
    get innerHTML() { return ""; }, set innerHTML(_html) { this.children = []; },
    value: "", textContent: "", checked: false, disabled: false, hidden: false,
    style: {}, dataset: {}, options: [], children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    fire(type) { for (const fn of listeners[type] || []) fn({ target: this }); },
    removeEventListener() {}, appendChild(child) { this.children.push(child); return child; }, append() {}, replaceChildren() {},
    setAttribute() {}, removeAttribute() {}, getAttribute: () => null, focus() {}, click() {},
    querySelector: () => null, querySelectorAll: () => [],
  };
}

export async function runPopup({ scripts = SCRIPTS, local = {}, session = null, fetch = undefined, page = {}, restore = null, highlight = null, openTab = null, sendNativeMessage = null, clipboard = null, onWrite = null, download = null, waitPreview = true, lang = "en", kind = "article" } = {}) {
  const elements = new Map();
  const byId = (id) => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  byId("kind").value = kind;
  byId("template").value = "default";
  byId("mode").value = "create";
  const docListeners = {};
  const winListeners = {};
  const messages = [];
  const asked = [];
  const writes = [];
  const copied = [];
  const storage = {
    "fub-highlights-v1": { [CLEAN]: { enabled: true, marks: [{ id: "h-1", text: "kept" }] } },
    ...local,
  };
  const areaOf = (data, log, onSet) => ({
    get: async (keys) => Object.fromEntries([].concat(keys).filter((k) => k in data).map((k) => [k, data[k]])),
    set: async (value) => { if (onSet) await onSet(value); if (log) log.push(value); Object.assign(data, value); },
    remove: async (keys) => { for (const k of [].concat(keys)) delete data[k]; },
  });
  const tab = { id: 7, url: DIRTY, title: "Page" };
  const browser = {
    runtime: {
      id: "abcdefghijklmnopabcdefghijklmnop",
      lastError: null,
      ...(sendNativeMessage ? { sendNativeMessage } : {}),
    },
    ...(download ? { downloads: { download } } : {}),
    storage: session ? { local: areaOf(storage, writes, onWrite), session: areaOf(session) } : { local: areaOf(storage, writes, onWrite) },
    tabs: {
      query: async () => [tab],
      get: async (id) => ({ ...tab, id }),
      ...(openTab ? { create: openTab } : {}),
      sendMessage: async (id, msg) => {
        messages.push(msg);
        asked.push(id);
        if (msg.type === "fub:extract") {
          const patch = typeof page === "function" ? await page(msg) : page;
          if (patch === null) return { ok: false };
          return {
            ok: true,
            data: {
              metadata: { url: DIRTY, title: "Page" },
              articleHtml: "<p>body</p>",
              highlights: [],
              ...patch,
            },
          };
        }
        if (msg.type === "fub:restore-highlights" && restore !== null) {
          return typeof restore === "function" ? await restore(msg) : { ok: true, data: restore };
        }
        if (msg.type === "fub:highlight-selection" && highlight !== null) {
          return typeof highlight === "function" ? await highlight(msg) : { ok: true, data: highlight };
        }
        return { ok: true };
      },
    },
    scripting: { executeScript: async () => [] },
  };
  const memory = new Map();
  const context = {
    browser,
    console,
    URL, TextEncoder, TextDecoder, AbortController, Promise, setTimeout, clearTimeout,
    crypto: globalThis.crypto,
    fetch,
    navigator: {
      language: lang,
      clipboard: {
        writeText: async (text) => {
          copied.push(text);
          if (clipboard) return clipboard(text);
        },
      },
    },
    location: { search: "" },
    localStorage: {
      getItem: (k) => (memory.has(k) ? memory.get(k) : null),
      setItem: (k, v) => memory.set(k, String(v)),
      removeItem: (k) => memory.delete(k),
    },
    document: {
      getElementById: byId,
      createElement: () => element(),
      createTextNode: (text) => ({ textContent: text }),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: (type, fn) => { (docListeners[type] ||= []).push(fn); },
      documentElement: element(),
      body: element(),
    },
  };
  context.addEventListener = (type, fn) => { (winListeners[type] ||= []).push(fn); };
  context.removeEventListener = () => {};
  context.window = context;
  context.globalThis = context;
  vm.createContext(context);
  for (const name of scripts) {
    vm.runInContext(readFileSync(new URL("../src/" + name, import.meta.url), "utf8"), context, { filename: name });
  }
  for (const fn of docListeners.DOMContentLoaded || []) fn();
  if (waitPreview) {
    for (let i = 0; i < 50 && !byId("preview").textContent; i++) await new Promise((r) => setTimeout(r, 5));
  }
  return { byId, messages, asked, storage, writes, copied, fireWindow: (type) => { for (const fn of winListeners[type] || []) fn(); } };
}
