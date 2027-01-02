// Esito di ogni invio del popup, riutilizzo del nonce fra tentativi uguali e
// copia JSON, e azzeramento della cattura dopo conversione o lettura fallita.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { runPopup } from "./popup-stub.mjs";

const require = createRequire(import.meta.url);
const Capture = require("../src/capture.js");
const I18n = require("../src/i18n.js");

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 1)); };
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

describe("popup: send outcomes, nonce reuse and failed conversion", () => {
  it("explains a wrong folder in the reader's language, on Send and on Copy", async () => {
    const { byId, copied } = await runPopup({ lang: "it", openTab: async () => {} });
    const said = "Richiesta non valida: " + I18n.STRINGS["popup.invalid.folder"].it;
    byId("folder").value = "../fuori";
    byId("send").fire("click");
    await settle();
    assert.equal(byId("error").textContent, said);
    byId("copy").fire("click");
    await settle();
    assert.equal(byId("error").textContent, said);
    assert.equal(copied.length, 0);
  });

  it("points to Copy file JSON when the browser refuses to write a long capture", async () => {
    const asked = [];
    const { byId, copied } = await runPopup({
      lang: "it",
      openTab: async () => {},
      page: { articleHtml: "<p>" + "parola ".repeat(6000) + "</p>" },
      download: async (opts) => { asked.push(opts.url); throw new Error("Access denied for URL data:"); },
    });
    byId("send").fire("click");
    await settle();
    assert.equal(asked.length, 1);
    assert.equal(byId("error").textContent, I18n.STRINGS["popup.transport.manual"].it);
    assert.equal(byId("status").textContent, "");
    byId("copy").fire("click");
    await settle();
    assert.equal(copied.length, 1);
  });

  it("explains a refused assistant request and the capture notes in the reader's language", async () => {
    const { byId } = await runPopup({
      lang: "it",
      local: { "fub-ai": { enabled: true, provider: "local", localBaseUrl: "http://192.168.1.9:11434", context: "article" } },
      page: { articleHtml: "<p>testo</p><script>x()</script>" },
    });
    assert.ok(byId("preview").textContent.includes("Tolto il contenuto di <script>."), byId("preview").textContent);
    assert.ok(byId("aiState").textContent.includes("contesto inviato: Articolo"), byId("aiState").textContent);
    byId("aiPreview").fire("click");
    await settle();
    assert.equal(byId("error").textContent, "Richiesta non valida: " + I18n.STRINGS["popup.ai.error.local_url"].it);
  });

  it("has both languages for every key the popup and the options name", () => {
    const dir = new URL("../src/", import.meta.url);
    const missing = [];
    for (const name of ["popup.html", "options.html", "popup.js", "options.js", "background.js"]) {
      const text = readFileSync(new URL(name, dir), "utf8");
      for (const [, key] of text.matchAll(/(?:data-i18n="|\bt\(")([a-z_.]+[a-z_])"/g)) {
        const entry = I18n.STRINGS[key];
        if (!entry || !entry.it || !entry.en) missing.push(name + ": " + key);
      }
    }
    assert.deepEqual(missing, []);
  });

  it("reports a clear error without raw reason when tabs.create refuses", async () => {
    const { byId } = await runPopup({
      openTab: async () => { throw new Error("protocol refused"); },
    });
    byId("send").fire("click");
    await settle();
    assert.equal(byId("error").textContent, I18n.STRINGS["popup.transport.not_delivered"].en);
    assert.ok(!byId("error").textContent.includes("app-open-refused"));
    assert.equal(byId("status").textContent, "");
    assert.ok(!byId("status").textContent.includes(I18n.STRINGS["popup.transport.uri"].en));
    assert.ok(I18n.STRINGS["popup.transport.not_delivered"].it.includes(I18n.STRINGS["popup.copy"].it));
    assert.ok(I18n.STRINGS["popup.transport.not_delivered"].en.includes(I18n.STRINGS["popup.copy"].en));
  });

  it("appends later image errors after the not-delivered message without overwriting it", async () => {
    const { byId } = await runPopup({
      openTab: async () => { throw new Error("protocol refused"); },
    });
    byId("attachImages").checked = true;
    byId("send").fire("click");
    await settle();
    assert.equal(
      byId("error").textContent,
      I18n.STRINGS["popup.transport.not_delivered"].en + "\n" + I18n.STRINGS["popup.images.attach.needs_native"].en,
    );

    const ok = await runPopup({ openTab: async () => {} });
    ok.byId("attachImages").checked = true;
    ok.byId("send").fire("click");
    await settle();
    assert.equal(ok.byId("error").textContent, I18n.STRINGS["popup.images.attach.needs_native"].en);
  });

  it("shows the URI status and no error when tabs.create succeeds", async () => {
    const opened = [];
    const { byId } = await runPopup({
      openTab: async (opts) => { opened.push(opts.url); },
    });
    byId("send").fire("click");
    await settle();
    assert.equal(opened.length, 1);
    assert.ok(byId("status").textContent.includes(I18n.STRINGS["popup.transport.uri"].en));
    assert.equal(byId("error").textContent, "");
  });

  it("reuses the same nonce when Send is pressed twice without changes", async () => {
    const opened = [];
    const { byId } = await runPopup({
      openTab: async (opts) => { opened.push(opts.url); },
    });
    byId("send").fire("click");
    await settle();
    byId("send").fire("click");
    await settle();
    assert.equal(opened.length, 2);
    const first = Capture.decodeCaptureUri(opened[0]);
    const second = Capture.decodeCaptureUri(opened[1]);
    assert.ok(first.envelope.nonce.length > 0);
    assert.equal(second.envelope.nonce, first.envelope.nonce);
  });

  it("mints a new nonce with the updated title after changing title and firing input", async () => {
    const opened = [];
    const { byId } = await runPopup({
      openTab: async (opts) => { opened.push(opts.url); },
    });
    byId("send").fire("click");
    await settle();
    byId("title").value = "Nuovo titolo";
    byId("title").fire("input");
    byId("send").fire("click");
    await settle();
    assert.equal(opened.length, 2);
    const first = Capture.decodeCaptureUri(opened[0]);
    const second = Capture.decodeCaptureUri(opened[1]);
    assert.notEqual(second.envelope.nonce, first.envelope.nonce);
    assert.equal(second.payload.title, "Nuovo titolo");
  });

  it("copies JSON with the updated title after Send, title change and input", async () => {
    const opened = [];
    const { byId, copied } = await runPopup({
      openTab: async (opts) => { opened.push(opts.url); },
    });
    byId("send").fire("click");
    await settle();
    byId("title").value = "Titolo copiato";
    byId("title").fire("input");
    byId("copy").fire("click");
    await settle();
    assert.equal(copied.length, 1);
    const sent = Capture.decodeCaptureUri(opened[0]);
    const parsed = JSON.parse(copied[0]);
    assert.equal(parsed.payload.title, "Titolo copiato");
    assert.notEqual(parsed.envelope.nonce, sent.envelope.nonce);
  });

  it("keeps the same nonce across Send and Copy when nothing changed", async () => {
    const opened = [];
    const { byId, copied } = await runPopup({
      openTab: async (opts) => { opened.push(opts.url); },
    });
    byId("send").fire("click");
    await settle();
    byId("copy").fire("click");
    await settle();
    assert.equal(opened.length, 1);
    assert.equal(copied.length, 1);
    const sent = Capture.decodeCaptureUri(opened[0]);
    const parsed = JSON.parse(copied[0]);
    assert.equal(parsed.envelope.nonce, sent.envelope.nonce);
  });

  it("leaves the cached artifact intact when an invalid payload throws", async () => {
    const opened = [];
    const { byId } = await runPopup({
      openTab: async (opts) => { opened.push(opts.url); },
    });
    byId("send").fire("click");
    await settle();
    const first = Capture.decodeCaptureUri(opened[0]);
    byId("folder").value = "../escape";
    byId("send").fire("click");
    await settle();
    assert.equal(opened.length, 1);
    assert.ok(byId("error").textContent.includes(I18n.STRINGS["popup.invalid.folder"].en));
    byId("folder").value = "";
    byId("send").fire("click");
    await settle();
    assert.equal(opened.length, 2);
    const retry = Capture.decodeCaptureUri(opened[1]);
    assert.equal(retry.envelope.nonce, first.envelope.nonce);
  });

  it("clears the previous capture when HTML over 2 MiB fails conversion", async () => {
    const opened = [];
    const huge = "<p>" + "x".repeat(2 * 1024 * 1024) + "</p>";
    const { byId, copied } = await runPopup({
      openTab: async (opts) => { opened.push(opts.url); },
      page: {
        articleHtml: "<p>good article</p>",
        selection: { html: huge, text: "huge" },
      },
    });
    assert.ok(byId("preview").textContent.includes("good article"));
    byId("kind").value = "selection";
    byId("kind").fire("change");
    assert.equal(byId("preview").textContent, "");
    assert.equal(byId("assetList").innerHTML, "");
    assert.equal(byId("assetList").textContent, "");
    byId("send").fire("click");
    await settle();
    assert.equal(opened.length, 0);
    assert.ok(byId("error").textContent.includes(I18n.STRINGS["popup.capture.empty"].en));
    byId("copy").fire("click");
    await settle();
    assert.equal(copied.length, 0);
    assert.ok(byId("error").textContent.includes(I18n.STRINGS["popup.capture.empty"].en));
  });

  it("clears the previous capture when a later load() cannot read the page", async () => {
    let calls = 0;
    const opened = [];
    const { byId } = await runPopup({
      openTab: async (opts) => { opened.push(opts.url); },
      page: () => (calls++ === 0 ? { articleHtml: "<p>first page</p>" } : null),
    });
    assert.ok(byId("preview").textContent.includes("first page"));
    byId("clearHighlights").fire("click");
    await settle();
    assert.equal(byId("preview").textContent, "");
    assert.ok(byId("error").textContent.includes(I18n.STRINGS["popup.read.blocked"].en));
    byId("send").fire("click");
    await settle();
    assert.equal(opened.length, 0);
    assert.ok(byId("error").textContent.includes(I18n.STRINGS["popup.capture.empty"].en));
  });

  it("ignores a second Send click while a send is running and re-enables the button after", async () => {
    const gate = deferred();
    const started = deferred();
    const opened = [];
    const { byId } = await runPopup({
      openTab: async (opts) => {
        opened.push(opts.url);
        started.resolve();
        return gate.promise;
      },
    });
    byId("send").fire("click");
    assert.equal(byId("send").disabled, true);
    byId("send").fire("click");
    await started.promise;
    assert.equal(opened.length, 1);
    assert.equal(byId("send").disabled, true);
    gate.resolve();
    await settle();
    assert.equal(opened.length, 1);
    assert.equal(byId("send").disabled, false);
    assert.ok(byId("status").textContent.includes(I18n.STRINGS["popup.transport.uri"].en));
  });

  it("still shows the URI outcome when title changes while the send is in flight", async () => {
    const gate = deferred();
    const started = deferred();
    const { byId } = await runPopup({
      openTab: async () => {
        started.resolve();
        return gate.promise;
      },
    });
    byId("send").fire("click");
    await started.promise;
    byId("title").value = "Titolo modificato";
    byId("title").fire("input");
    gate.resolve();
    await settle();
    assert.ok(byId("status").textContent.includes(I18n.STRINGS["popup.transport.uri"].en));
  });

  it("still shows not-delivered when openTab rejects after title changed during send", async () => {
    const gate = deferred();
    const started = deferred();
    const { byId } = await runPopup({
      openTab: async () => {
        started.resolve();
        return gate.promise;
      },
    });
    byId("send").fire("click");
    await started.promise;
    byId("title").value = "Titolo modificato";
    byId("title").fire("input");
    gate.reject(new Error("protocol refused"));
    await settle();
    assert.equal(byId("error").textContent, I18n.STRINGS["popup.transport.not_delivered"].en);
  });

  it("reports popup.images.changed instead of needs_native when attachImages is ticked and title changes during send", async () => {
    const gate = deferred();
    const started = deferred();
    const { byId } = await runPopup({
      openTab: async () => {
        started.resolve();
        return gate.promise;
      },
    });
    byId("attachImages").checked = true;
    byId("send").fire("click");
    await started.promise;
    byId("title").value = "Titolo modificato";
    byId("title").fire("input");
    gate.resolve();
    await settle();
    assert.ok(byId("error").textContent.includes(I18n.STRINGS["popup.images.changed"].en));
    assert.ok(!byId("error").textContent.includes(I18n.STRINGS["popup.images.attach.needs_native"].en));
    assert.ok(I18n.STRINGS["popup.images.changed"].it.length > 0);
  });

  it("does not fall back to openTab when pagehide fires while native messaging is in flight without images", async () => {
    const nativeGate = deferred();
    const nativeStarted = deferred();
    const opened = [];
    const { byId, fireWindow } = await runPopup({
      openTab: async (opts) => { opened.push(opts.url); },
      sendNativeMessage: async () => {
        nativeStarted.resolve();
        return nativeGate.promise;
      },
    });
    byId("send").fire("click");
    await nativeStarted.promise;
    fireWindow("pagehide");
    nativeGate.reject(new Error("native host unavailable"));
    await settle();
    assert.equal(opened.length, 0);
  });
});
