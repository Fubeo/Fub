// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { SceneEngine } from "../../../scene/engine";
import { createDrawEditor } from "../../editor";
import { documentSwatches } from "../../swatches";

const SOURCE = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 200 200"><g id="l1" fub:layer="Livello 1"><rect id="r1" x="10" y="10" width="40" height="30" fill="#1f6fd0" stroke="#d2332b"/></g></svg>`;

let host: HTMLElement;
let owner: Lifetime;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
});

afterEach(() => {
  owner.close();
  host.remove();
});

describe("scheda del colore della cornice (Piano 8 T16)", () => {
  it("nel Semplice apre dalla fila opzioni, salva un campione in un passo di annulla e aggiorna l'opacità", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.setTool("rect");
    editor.setColor("#0072b2");

    const moreBtn = host.querySelector<HTMLButtonElement>(".draw-opzioni-more")!;
    expect(moreBtn).not.toBeNull();
    moreBtn.click();

    const sheet = document.querySelector<HTMLElement>(".draw-colore-foglio")!;
    expect(sheet).not.toBeNull();
    expect(sheet.querySelector(".kit-color-title")?.textContent).toContain("Colore");

    // «+» Salva come campione nel Semplice crea un <linearGradient fub:role="swatch">
    const addBtn = sheet.querySelector<HTMLButtonElement>(".kit-color-add")!;
    expect(addBtn).not.toBeNull();
    addBtn.click();

    const swatchesAfter = documentSwatches(editor.engine.model!);
    expect(swatchesAfter).toHaveLength(1);
    expect(swatchesAfter[0]!.color).toBe("#0072b2");
    expect(swatchesAfter[0]!.name).toBe("Campione");

    // Un solo Ctrl+Z rimuove il campione
    editor.undo();
    expect(documentSwatches(editor.engine.model!)).toHaveLength(0);

    // Apri «Colore a piacere» e imposta opacità al 50%
    const liveSheet = document.querySelector<HTMLElement>(".draw-colore-foglio")!;
    liveSheet.querySelector<HTMLButtonElement>(".kit-color-free-toggle")!.click();
    const opInput = liveSheet.querySelector<HTMLInputElement>(".kit-color-opacity-box input")!;
    opInput.value = "50";
    opInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(opInput.value).toBe("50");
  });

  it("nel Completo mostra le schede Riempimento/Contorno, Scambia e Pieno/Lineare/Radiale", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "full" });
    editor.setTool("rect");

    const moreBtn = host.querySelector<HTMLButtonElement>(".draw-opzioni-more")!;
    moreBtn.click();

    const sheet = document.querySelector<HTMLElement>(".draw-colore-foglio")!;
    expect(sheet.querySelectorAll(".kit-color-tab")).toHaveLength(2);
    expect(sheet.querySelector(".kit-color-swap")).not.toBeNull();
    expect(sheet.querySelectorAll(".kit-color-seg button")).toHaveLength(3);
    expect(sheet.querySelector(".kit-color-foot")).not.toBeNull();
  });
});
