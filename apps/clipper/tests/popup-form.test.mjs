// I campi del popup: la destinazione del modello scelto e le immagini spuntate.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runPopup } from "./popup-stub.mjs";

const TEMPLATE = {
  name: "Ricette", version: 1,
  target: { mode: "append", folder: "Cucina", note: "Cucina/Ricette.md" },
  body: "{{title}}",
};
const IMAGES = '<p>testo</p><img src="https://example.com/a.png"><img src="https://example.com/b.png">';
const boxes = (byId) => byId("assetList").children.flatMap((label) => label.children).filter((el) => el.type === "checkbox");
const pick = (byId, name) => { byId("template").value = name; byId("template").fire("change"); };
const target = (byId) => ["mode", "folder", "note"].map((id) => byId(id).value);

describe("popup: la destinazione del modello", () => {
  it("scegliere un modello ne porta modo, cartella e nota nei campi", async () => {
    const { byId } = await runPopup({ local: { "fub-templates": [TEMPLATE] } });
    pick(byId, "Ricette");
    assert.deepEqual(target(byId), ["append", "Cucina", "Cucina/Ricette.md"]);
    pick(byId, "default");
    assert.deepEqual(target(byId), ["create", "", ""]);
  });

  it("un modello di un'altra pagina non porta la sua destinazione", async () => {
    const other = { ...TEMPLATE, name: "Altrove", trigger: { url: ["https://altrove.example/*"] } };
    const { byId } = await runPopup({ local: { "fub-templates": [TEMPLATE, other] } });
    pick(byId, "Altrove");
    assert.deepEqual(target(byId), ["create", "", ""]);
    pick(byId, "Ricette");
    pick(byId, "Altrove");
    assert.deepEqual(target(byId), ["create", "", ""]);
  });

  it("un campo scritto a mano resta", async () => {
    const { byId } = await runPopup({ local: { "fub-templates": [TEMPLATE] } });
    byId("folder").value = "Mia";
    pick(byId, "Ricette");
    assert.deepEqual(target(byId), ["append", "Mia", "Cucina/Ricette.md"]);
    byId("note").value = "Altra.md";
    pick(byId, "default");
    assert.deepEqual(target(byId), ["create", "Mia", "Altra.md"]);
  });
});

describe("popup: le immagini spuntate", () => {
  it("restano spuntate mentre si scrive il titolo", async () => {
    const { byId } = await runPopup({ page: { articleHtml: IMAGES } });
    assert.equal(boxes(byId).length, 2);
    boxes(byId)[1].checked = true;
    byId("title").value = "Titolo nuovo";
    byId("title").fire("input");
    assert.deepEqual(boxes(byId).map((c) => c.checked), [false, true]);
  });

  it("due immagini con lo stesso indirizzo hanno ciascuna la sua spunta", async () => {
    const twice = '<img src="https://example.com/a.png"><img src="https://example.com/a.png">';
    const { byId } = await runPopup({ page: { articleHtml: twice } });
    boxes(byId)[0].checked = true;
    byId("title").fire("input");
    assert.deepEqual(boxes(byId).map((c) => c.checked), [true, false]);
  });

  it("cambiare cartella non rifà l'elenco", async () => {
    const { byId } = await runPopup({ page: { articleHtml: IMAGES } });
    const [first] = boxes(byId);
    first.checked = true;
    byId("folder").value = "Clips";
    byId("folder").fire("input");
    assert.equal(boxes(byId)[0], first);
    assert.equal(first.checked, true);
  });
});
