// The popup's wiring, not only the helper: the real popup.js runs in a vm
// with a stub DOM and a stub browser namespace, reads a tab whose address
// carries user name and password, and must keep them out of the preview,
// the page header and the key of the saved highlights.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runPopup } from "./popup-stub.mjs";

const CLEAN = "https://example.com/a?b=c";

describe("popup: credentials in the page address", () => {
  it("never reach the preview, the page header or the highlights key", async () => {
    const { byId, messages } = await runPopup();
    const preview = byId("preview").textContent;
    assert.ok(preview.includes("Clipped from " + CLEAN), preview);
    assert.ok(!preview.includes("token"), preview);
    assert.ok(byId("pageMeta").textContent.includes(CLEAN));
    assert.ok(!byId("pageMeta").textContent.includes("token"));
    // The highlights saved under the clean address are found again, so the
    // key the popup computed is the clean one.
    assert.ok(messages.some((m) => m.type === "fub:restore-highlights"), JSON.stringify(messages));
  });

  it("stay stripped after ticking persistHighlights and sending", async () => {
    const dirty = "https://utente:segreto@esempio.it/articolo";
    const clean = "https://esempio.it/articolo";
    const opened = [];
    const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 1)); };
    // Return a fresh metadata object on every extract, as the content script
    // does, so the first onData pass cannot mask a missing clean on the second.
    const { byId, messages } = await runPopup({
      local: { "fub-highlights-v1": {} },
      page: () => ({ metadata: { url: dirty, title: "Articolo" } }),
      openTab: async ({ url }) => { opened.push(url); },
    });
    byId("persistHighlights").checked = true;
    byId("persistHighlights").fire("change");
    await settle();
    assert.equal(messages.filter((m) => m.type === "fub:extract").length, 2);

    byId("send").fire("click");
    await settle();

    const preview = byId("preview").textContent;
    const pageMeta = byId("pageMeta").textContent;
    assert.ok(preview.includes("Clipped from " + clean), preview);
    assert.ok(!preview.includes("segreto"), preview);
    assert.ok(pageMeta.includes(clean), pageMeta);
    assert.ok(!pageMeta.includes("segreto"), pageMeta);
    assert.equal(opened.length, 1, byId("error").textContent);
    const sent = opened[0];
    const decoded = decodeURIComponent(sent);
    assert.ok(!sent.includes("segreto"), sent);
    assert.ok(!decoded.includes("segreto"), decoded);
    assert.ok(decoded.includes("source_url=" + clean), decoded);
  });
});

describe("popup: the assistant key", () => {
  const remote = {
    "fub-ai": { enabled: true, provider: "remote", remoteBaseUrl: "https://api.example.com", remoteModel: "m", context: "article" },
    "fub-origins": { provider: ["https://api.example.com"], images: [] },
  };
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 1)); };

  it("is read from storage.session at every Ask, so a second Ask still works", async () => {
    const auth = [];
    const fetch = async (_url, init) => {
      auth.push(init.headers.authorization);
      return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "ok" } }] }) };
    };
    const session = { "fub-ai-key": "sk-session" };
    const { byId } = await runPopup({ local: remote, session, fetch });
    byId("aiAsk").fire("click");
    await settle();
    byId("aiAsk").fire("click");
    await settle();
    assert.deepEqual(auth, ["Bearer sk-session", "Bearer sk-session"]);
    assert.equal(byId("aiResult").value, "ok");
    assert.equal(byId("error").textContent, "");
  });

  it("without a key says where to enter it and sends nothing", async () => {
    let called = false;
    const fetch = async () => { called = true; return { ok: true }; };
    const { byId } = await runPopup({ local: remote, session: {}, fetch });
    byId("aiAsk").fire("click");
    await settle();
    assert.equal(called, false);
    assert.match(byId("error").textContent, /key is missing/);
  });
});
