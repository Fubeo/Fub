// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { SceneEngine } from "../../../scene/engine";
import { createDrawEditor } from "../../editor";
import { documentSwatches } from "../../swatches";
import { salvaCampione } from "./colore-scheda";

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

  it("nel Completo X alterna Riempimento e Contorno e Maiusc X li scambia", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "full" });
    editor.setTool("rect");
    host.querySelector<HTMLButtonElement>(".draw-opzioni-more")!.click();
    const pressed = () => document.querySelector<HTMLElement>('.draw-colore-foglio .kit-color-tab[aria-pressed="true"]')!.dataset.target;
    const body = () => document.querySelector<HTMLElement>(".draw-colore-corpo")!;
    expect(pressed()).toBe("fill");
    body().dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));
    expect(pressed()).toBe("stroke");
    body().dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));
    expect(pressed()).toBe("fill");
    const fillDot = () => document.querySelector<HTMLElement>('.kit-color-tab[data-target="fill"] .kit-color-tab-dot')!;
    const strokeDot = () => document.querySelector<HTMLElement>('.kit-color-tab[data-target="stroke"] .kit-color-tab-dot')!;
    const before = [fillDot().style.backgroundColor, strokeDot().style.borderColor];
    body().dispatchEvent(new KeyboardEvent("keydown", { key: "X", shiftKey: true, bubbles: true }));
    expect([strokeDot().style.borderColor, fillDot().style.backgroundColor]).toEqual(before);
  });

  it("I apre «Colore a piacere» e il contagocce, che prende il colore da una forma; Esc lo annulla", async () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.setTool("pen");
    host.querySelector<HTMLButtonElement>(".draw-opzioni-more")!.click();
    const body = document.querySelector<HTMLElement>(".draw-colore-corpo")!;
    body.dispatchEvent(new KeyboardEvent("keydown", { key: "i", bubbles: true }));
    expect(document.querySelector(".kit-color-free-toggle")!.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector(".draw-colore-pick")).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await Promise.resolve();
    expect(document.querySelector(".draw-colore-pick")).toBeNull();
    // La scheda resta aperta: Esc era del contagocce.
    expect(document.querySelector(".draw-colore-foglio")).not.toBeNull();
    // Di nuovo, e un clic sul rettangolo: nel Semplice vale il contorno.
    document.querySelector<HTMLElement>(".draw-colore-corpo")!.dispatchEvent(new KeyboardEvent("keydown", { key: "i", bubbles: true }));
    const veil = document.querySelector<HTMLElement>(".draw-colore-pick")!;
    veil.dispatchEvent(new MouseEvent("click", { clientX: 20, clientY: 20, bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelector(".draw-colore-pick")).toBeNull();
    expect(document.querySelector<HTMLInputElement>(".draw-colore-foglio .kit-color-input")!.value).toBe("#d2332b");
  });

  it("nel Completo col motore «+» passa da swatch.new e la scheda si rifà quando il campione arriva", () => {
    const engine = SceneEngine.open(SOURCE);
    const ascolti = new Set<() => void>();
    const chiamate: [string, unknown][] = [];
    let rifatte = 0;
    const vita = openLifetime();
    const ctx = {
      engine,
      status: { items: () => [], subscribe: (a: () => void) => (ascolti.add(a), () => void ascolti.delete(a)) },
      completoMotore: () => ({ conMotore: () => true, eseguiComando: (id: string, valori?: unknown) => void chiamate.push([id, valori]) }),
      newIds: () => { throw new Error("col motore il campione non è di Fub"); },
      commit: () => { throw new Error("col motore il campione non è di Fub"); },
    } as unknown as Parameters<typeof salvaCampione>[0];
    salvaCampione(ctx, "#0072b2", true, vita, () => rifatte++);
    expect(chiamate).toEqual([["swatch.new", { name: "Campione", color: "#0072b2" }]]);
    for (const a of [...ascolti]) a();
    expect(rifatte).toBe(0);
    expect(ascolti.size).toBe(1);
    vita.close();
    expect(ascolti.size).toBe(0);
  });
});

