// La pagina delle opzioni: un'origine che non si può salvare si dice.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runPopup } from "./popup-stub.mjs";

const scripts = ["i18n.js", "capture.js", "matcher.js", "templates.js", "interpreter.js", "keystore.js", "options.js"];
const settle = () => new Promise((done) => setTimeout(done, 20));

async function save(provider, images) {
  const page = await runPopup({ scripts, waitPreview: false });
  await settle();
  page.byId("providerOrigins").value = provider;
  page.byId("imageOrigins").value = images;
  page.byId("saveOrigins").fire("click");
  await settle();
  return page;
}

describe("options: allowed origins", () => {
  it("names the lines that were not saved", async () => {
    const { byId, storage } = await save("https://api.example.com/v1\nhttp://plain.example.com", "https://img.example.com/, ftp://old.example.com");
    assert.match(byId("error").textContent, /Not saved.*http:\/\/plain\.example\.com, ftp:\/\/old\.example\.com$/);
    assert.equal(byId("status").textContent, "");
    assert.deepEqual([...storage["fub-origins"].provider], ["https://api.example.com/"]);
    assert.deepEqual([...storage["fub-origins"].images], ["https://img.example.com/"]);
  });

  it("says saved when every line is kept, a repeated one included", async () => {
    const { byId } = await save("https://api.example.com\nhttps://api.example.com/", "");
    assert.match(byId("status").textContent, /^Origins saved/);
    assert.equal(byId("error").textContent, "");
  });
});
