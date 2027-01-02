// Clip body lines and 1 MiB template render limit: proves the popup keeps
// Markdown line structure in {{body}}, flattens {{excerpt}} onto one quote
// line, renders long clips without silent truncation, and surfaces an explicit
// message with raw-capture fallback past 1 MiB.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { runPopup } from "./popup-stub.mjs";

const require = createRequire(import.meta.url);
const Templates = require("../src/templates.js");
const I18n = require("../src/i18n.js");

const SAMPLE_HTML = "<h2>Titolo</h2><p>Primo paragrafo.</p><ul><li>uno</li><li>due</li></ul><pre><code>a\n  b</code></pre>";

describe("popup: body keeps lines and excerpt stays single-line", () => {
  it("keeps headings, paragraphs, list items and code newlines on their own lines in the preview", async () => {
    const { byId } = await runPopup({ page: { articleHtml: SAMPLE_HTML } });
    const preview = byId("preview").textContent;
    const lines = preview.split("\n");
    assert.ok(lines.includes("## Titolo"), preview);
    assert.ok(lines.includes("Primo paragrafo."), preview);
    assert.ok(lines.includes("- uno"), preview);
    assert.ok(lines.includes("- due"), preview);
    assert.ok(preview.includes("a\n  b"), preview);
  });

  it("keeps the excerpt on a single blockquote line containing Titolo and due", async () => {
    const { byId } = await runPopup({ page: { articleHtml: SAMPLE_HTML } });
    const quoteLines = byId("preview").textContent.split("\n").filter((l) => l.startsWith("> "));
    assert.equal(quoteLines.length, 1, JSON.stringify(quoteLines));
    assert.ok(quoteLines[0].includes("Titolo"), quoteLines[0]);
    assert.ok(quoteLines[0].includes("due"), quoteLines[0]);
  });
});

describe("templates & popup: no silent truncation past 200k, explicit error past 1 MiB", () => {
  it("renderAll keeps the end of a 420,000-character body", () => {
    const body = "a".repeat(420000 - 4) + "FINE";
    assert.equal(body.length, 420000);
    const rendered = Templates.renderAll(Templates.DEFAULT_TEMPLATE, {
      title: "Long",
      excerpt: "short",
      body,
      source_url: "https://example.com/",
      clipped_at: "2026-01-01T00:00:00.000Z",
    });
    assert.ok(rendered.body.includes("FINE"));
  });

  it("renderAll throws rendered-too-large when the rendered body exceeds 1 MiB", () => {
    assert.equal(Templates.MAX_RENDERED, 1048576);
    const body = "a".repeat(1100000);
    assert.throws(
      () => Templates.renderAll(Templates.DEFAULT_TEMPLATE, {
        title: "Huge",
        excerpt: "short",
        body,
        source_url: "https://example.com/",
        clipped_at: "2026-01-01T00:00:00.000Z",
      }),
      (e) => e && e.code === "rendered-too-large" && /1 MiB/.test(e.message)
    );
  });

  it("popup shows the too-long message (not invalid template) and keeps a non-empty raw preview", async () => {
    const { byId } = await runPopup({ page: { articleHtml: "<p>" + "a".repeat(1100000) + "</p>" } });
    const err = byId("error").textContent;
    assert.equal(err, I18n.STRINGS["popup.template.too_long"].en);
    assert.ok(I18n.STRINGS["popup.template.too_long"].it.length > 0);
    assert.ok(!err.toLowerCase().includes("invalid template"), err);
    assert.ok(byId("preview").textContent.length > 0);
  });
});
