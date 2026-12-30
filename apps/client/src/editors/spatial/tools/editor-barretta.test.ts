// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { SceneEngine } from "../scene/engine";
import { createDrawEditor } from "./editor";

// La barretta del Semplice nell'editor vero (Piano 8 T13): sostituisce la
// barra della selezione, i suoi pulsanti si trovano nel catalogo dei comandi,
// entra senza `transform` di posizione e non copre gli strumenti.

const SOURCE = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 200 200"><g id="l1" fub:layer="Livello 1"><rect id="r1" x="20" y="20" width="40" height="30" fill="#1f6fd0"/><rect id="r2" x="100" y="100" width="40" height="30" fill="#d01f1f"/></g></svg>`;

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

const ids = (): string[] => [...host.querySelectorAll<HTMLElement>(".draw-barretta [data-barretta]")].map((b) => b.dataset.barretta!);

describe("la barretta del Semplice nell'editor (Piano 8 T13)", () => {
  it("nel Semplice c'è lei e non la barra della selezione; nel Completo il contrario", () => {
    const simple = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    simple.setTool("select");
    simple.select(["r1"]);
    expect(host.querySelector<HTMLElement>(".draw-barretta")!.hidden).toBe(false);
    expect(host.querySelector<HTMLElement>(".draw-arrange")!.hidden).toBe(true);
    expect(ids()).toEqual(["nodes", "dup", "rot", "lock", "del", "more"]);
    simple.dispose();
    host.replaceChildren();
    const full = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "full" });
    full.setTool("select");
    full.select(["r1"]);
    expect(host.querySelector<HTMLElement>(".draw-barretta")?.hidden ?? true).toBe(true);
    expect(host.querySelector<HTMLElement>(".draw-arrange")!.hidden).toBe(false);
  });

  it("i suoi pulsanti stanno nel catalogo dei comandi finché si vedono, «Altro» escluso", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.setTool("select");
    expect(editor.commands().some((c) => c.id.startsWith("draw.barretta."))).toBe(false);
    editor.select(["r1"]);
    const found = editor.commands().filter((c) => c.id.startsWith("draw.barretta."));
    expect(found.map((c) => c.id)).toEqual(["draw.barretta.nodes", "draw.barretta.dup", "draw.barretta.rot", "draw.barretta.lock", "draw.barretta.del"]);
    expect(found.every((c) => c.context === "selection")).toBe(true);
    // Il comando fa ciò che fa il pulsante: Ruota di 90° gira il rettangolo.
    found.find((c) => c.id === "draw.barretta.rot")!.run();
    expect(editor.engine.text).toContain(`transform="matrix(0 1 -1 0 75 -5)"`);
    editor.select([]);
    expect(editor.commands().some((c) => c.id.startsWith("draw.barretta."))).toBe(false);
  });

  it("si mette con left e top, e lascia il transform all'entrata", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.setTool("select");
    editor.select(["r2"]);
    const bar = host.querySelector<HTMLElement>(".draw-barretta")!;
    expect(bar.style.left).toMatch(/px$/);
    expect(bar.style.top).toMatch(/px$/);
    expect(bar.style.transform).not.toMatch(/translate\(\d/);
  });

  it("«Scrivi» apre le parole del testo scelto, senza cambiare strumento", () => {
    const words = SOURCE.replace("</g></svg>", `<text id="t1" x="20" y="180" font-size="16"><tspan x="20" dy="0">ciao</tspan></text></g></svg>`);
    const editor = createDrawEditor(host, SceneEngine.open(words), owner, { workspace: "simple" });
    editor.setTool("select");
    editor.select(["t1"]);
    host.querySelector<HTMLElement>('[data-barretta="text"]')!.click();
    expect((document.activeElement as HTMLTextAreaElement).value).toBe("ciao");
    expect(editor.selection).toEqual(["t1"]);
    expect(editor.tool).toBe("select");
  });

  it("un oggetto bloccato non si sceglie: «Blocca» toglie la scelta, e con lei la barretta", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.setTool("select");
    editor.select(["r1"]);
    host.querySelector<HTMLElement>('[data-barretta="lock"]')!.click();
    expect(editor.engine.text).toContain('fub:locked="true"');
    editor.select(["r1"]);
    expect(editor.selection).toEqual([]);
    expect(host.querySelector<HTMLElement>(".draw-barretta")!.hidden).toBe(true);
  });

  it("ciò che si blocca o si nasconde nel Semplice si riprende lì: dal foglio della griglia e col tasto", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.setTool("select");
    editor.select(["r1"]);
    host.querySelector<HTMLElement>('[data-barretta="lock"]')!.click();
    const sheet = host.querySelector<HTMLElement>(".draw-surface")!;
    const press = (key: string): void => {
      sheet.focus();
      sheet.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    };
    press("L");
    expect(editor.engine.text).not.toContain("fub:locked");
    expect(editor.selection).toEqual(["r1"]);
    press("H");
    expect(editor.selection).toEqual([]);
    expect(editor.engine.text).not.toBe(SOURCE);
    press("H");
    expect(editor.selection).toEqual(["r1"]);
  });

  it("«Altro» nel Semplice non offre d'isolare, che lì non si fa", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.setTool("select");
    editor.select(["r1"]);
    host.querySelector<HTMLElement>('[data-barretta="more"]')!.click();
    const words = [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent ?? "");
    expect(words.some((word) => word.includes("Blocca"))).toBe(true);
    expect(words.some((word) => word.includes("Isola"))).toBe(false);
  });
});
