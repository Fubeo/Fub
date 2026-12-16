// @vitest-environment happy-dom
// La testa del Design (`svzQuick` e `svzDesignNone` del simulatore): con una
// scelta le azioni rapide, senza il foglio coi suoi colori; un colore si
// cambia ovunque in un passo di Annulla, saltando gli oggetti bloccati.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { closeContextMenu } from "../../../../../ui/menu";
import { SceneEngine } from "../../../scene/engine";
import { doc } from "../../../scene/test-support";
import { createDrawEditor, type DrawChange, type DrawEditor } from "../../editor";
import { LAYER } from "../../test-support";
import { actionRoute, allForFromEngine, rotateRoute } from "./design-testa";

const RECT = (id: string, fill: string, extra = ""): string => `<rect id="${id}" x="${id.length * 7}" y="10" width="20" height="20" fill="${fill}"${extra}/>`;
const BODY =
  `${RECT("oa", "#d55e00")}${RECT("ob", "#d55e00")}${RECT("oc", "#0072b2", ' stroke="#d55e00"')}` +
  `<g id="og">${RECT("od", "#0072b2")}</g>${RECT("oe", "#d55e00", ' fub:locked="true"')}`;

let host: HTMLElement;
let owner: Lifetime;
let editor: DrawEditor;
let changes: DrawChange[];

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
  changes = [];
});

afterEach(() => {
  closeContextMenu();
  for (const open of document.querySelectorAll(".context-menu")) open.remove();
  owner.close();
  host.remove();
});

function mount(workspace?: "simple" | "full"): void {
  editor = createDrawEditor(host, SceneEngine.open(doc(`${LAYER}${BODY}</g>`)), owner, { onChange: (change) => changes.push(change), ...(workspace === undefined ? {} : { workspace }) });
  host.querySelector<HTMLButtonElement>('[role="toolbar"] button[aria-label="Proprietà"]')!.click();
}

const testa = (): HTMLElement => host.querySelector<HTMLElement>(".draw-properties .draw-design-testa")!;
const control = (key: string): HTMLButtonElement | null => testa().querySelector<HTMLButtonElement>(`[data-design-testa="${key}"]`);
const keys = (): string[] => [...testa().querySelectorAll<HTMLElement>("[data-design-testa]")].map((each) => each.dataset.designTesta!);

describe("la testa del Design senza niente di scelto", () => {
  it("dice il foglio, quanti oggetti ha e i colori usati, in cima al pannello", () => {
    mount();
    const block = testa();
    expect(block.hidden).toBe(false);
    expect(block.parentElement!.classList.contains("draw-properties-scroll")).toBe(true);
    expect(block.parentElement!.firstElementChild).toBe(block);
    expect(block.textContent).toContain("Il foglio");
    const objects = [...block.querySelectorAll(".draw-design-testa-kv")].find((row) => row.textContent!.startsWith("Oggetti"))!;
    // Quelli che si scelgono, come nel simulatore: il bloccato no.
    expect(objects.querySelector("b")!.textContent).toBe("4");
    // Il più usato per primo: il vermiglio riempie tre rettangoli e ne contorna uno.
    const rows = [...block.querySelectorAll<HTMLElement>(".draw-design-testa-crow")];
    expect(rows.map((row) => row.querySelector("code")!.textContent)).toEqual(["#d55e00", "#0072b2"]);
    expect(rows[0]!.querySelector("span")!.textContent).toBe("3 riempimenti · 1 contorno");
    expect(rows[0]!.getAttribute("aria-label")).toBe("Cambia #d55e00 ovunque: 3 riempimenti · 1 contorno");
  });

  it("un colore cambia ovunque in un passo, tranne sugli oggetti bloccati, e Annulla lo rimette", () => {
    mount();
    control("color #d55e00")!.click();
    const sheet = document.querySelector<HTMLElement>(".draw-design-ricolora")!;
    expect(sheet).not.toBeNull();
    expect(sheet.textContent).toContain("Cambia #d55e00 in…");
    // Fra i campioni non c'è il colore da cambiare; c'è l'altro del disegno.
    expect(sheet.querySelector('[data-color="#d55e00"]')).toBeNull();
    sheet.querySelector<HTMLButtonElement>('[data-color="#0072b2"]')!.click();
    expect(document.querySelector(".draw-design-ricolora")).toBeNull();
    expect(changes).toHaveLength(1);
    const text = editor.engine.text;
    expect(text).toContain('id="oa" x="14" y="10" width="20" height="20" fill="#0072b2"');
    expect(text).toContain('stroke="#0072b2"');
    // Il bloccato resta com'era.
    expect(text).toMatch(/id="oe"[^>]*fill="#d55e00"/);
    // I colori usati seguono il disegno: il vermiglio resta solo sul bloccato.
    const used = (): string[] => [...testa().querySelectorAll<HTMLElement>(".draw-design-testa-crow")].map((row) => `${row.querySelector("code")!.textContent} ${row.querySelector("span")!.textContent}`);
    expect(used()).toEqual(["#0072b2 4 riempimenti · 1 contorno", "#d55e00 1 riempimento"]);
    editor.undo();
    expect(editor.engine.text).toMatch(/id="oa"[^>]*fill="#d55e00"/);
    // Annulla sceglie ciò che rimette: senza scelta il foglio torna.
    editor.select([]);
    expect(used()).toEqual(["#d55e00 3 riempimenti · 1 contorno", "#0072b2 2 riempimenti"]);
  });

  it("le comodità si aprono e si chiudono, e il fuoco resta sul pulsante", () => {
    mount();
    const tips = control("tips")!;
    tips.focus();
    tips.click();
    expect(control("tips")!.getAttribute("aria-expanded")).toBe("true");
    expect(testa().querySelector(".draw-design-testa-shb")).not.toBeNull();
    expect(document.activeElement).toBe(control("tips"));
    control("tips")!.click();
    expect(testa().querySelector(".draw-design-testa-shb")).toBeNull();
  });
});

describe("le azioni rapide sulla scelta", () => {
  it("con due oggetti: Raggruppa e Allinea al centro, e quanti sono", () => {
    mount();
    editor.select(["oa", "ob"]);
    expect(testa().textContent).toContain("2 oggetti");
    expect(keys()).toEqual(["duplicate", "group", "align", "front", "rotate", "lock", "hide", "same", "invert", "all"]);
    control("group")!.click();
    expect(editor.engine.text).toMatch(/<g id="[^"]+">\s*<rect id="oa"/);
    // Il gruppo appena fatto, scelto da solo: adesso si separa.
    expect(editor.selection).toHaveLength(1);
    expect(keys()).toContain("ungroup");
    expect(keys()).not.toContain("group");
  });

  it("un oggetto solo: niente Raggruppa né Allinea; un gruppo si separa", () => {
    mount();
    editor.select(["oa"]);
    expect(keys()).toEqual(["duplicate", "front", "rotate", "lock", "hide", "same", "invert", "all"]);
    editor.select(["og"]);
    expect(keys()).toContain("ungroup");
  });

  it("«Scegli quelli uguali» vuole lo stesso tipo, riempimento e contorno", () => {
    mount();
    editor.select(["oa"]);
    control("same")!.click();
    // «oc» ha un altro riempimento; «oe» è bloccato e non si sceglie.
    expect([...editor.selection].sort()).toEqual(["oa", "ob"]);
  });

  it("«Inverti la scelta» sceglie tutto il resto", () => {
    mount();
    editor.select(["oa", "ob"]);
    control("invert")!.click();
    expect(editor.selection).not.toContain("oa");
    expect(editor.selection).toContain("oc");
    expect(editor.selection).toContain("og");
  });

  it("«Tutto per questa scelta» apre il foglio a tre colonne col numero delle sue righe, e una riga esegue", () => {
    mount();
    editor.select(["oa"]);
    const all = control("all")!;
    const count = Number(all.querySelector("b")!.textContent);
    expect(count).toBeGreaterThan(3);
    expect(all.getAttribute("aria-label")).toBe(`Tutto per questa scelta: ${count} comandi`);
    all.click();
    const sheet = document.querySelector<HTMLElement>(".draw-tutto-per")!;
    expect(sheet).not.toBeNull();
    expect(sheet.querySelectorAll(".draw-tutto-per-col")).toHaveLength(3);
    expect(sheet.querySelector(".draw-tutto-per-h span")!.textContent).toBe(String(count));
    expect(sheet.querySelectorAll('[role="menuitem"]')).toHaveLength(count);
    const titles = [...sheet.querySelectorAll(".draw-tutto-per-sec")].map((s) => s.firstChild!.textContent);
    expect(titles).toContain("Disponi");
    expect(titles).toContain("Appunti");
    const duplicate = [...sheet.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent!.startsWith("Duplica"))!;
    duplicate.click();
    expect(document.querySelector(".draw-tutto-per")).toBeNull();
    expect(changes).toHaveLength(1);
    expect(editor.engine.text.match(/<rect /g)!.length).toBe(6);
  });

  it("«Ruota…» nel Semplice apre la finestrella dell'angolo e gira la scelta in un passo", () => {
    mount("simple");
    editor.select(["oa"]);
    control("rotate")!.click();
    const dialog = host.querySelector<HTMLElement>(".draw-ruota")!;
    expect(dialog).not.toBeNull();
    const input = dialog.querySelector<HTMLInputElement>("input")!;
    input.value = "45";
    dialog.querySelector<HTMLButtonElement>('[data-ruota="ok"]')!.click();
    expect(host.querySelector(".draw-ruota")).toBeNull();
    expect(changes).toHaveLength(1);
    expect(editor.engine.text).toMatch(/id="oa"[^>]*transform="[^"]*"/);
  });

  it("Blocca blocca la scelta, in un passo", () => {
    mount();
    editor.select(["oa"]);
    control("lock")!.click();
    expect(editor.engine.text).toMatch(/id="oa"[^>]*fub:locked="true"/);
    expect(changes).toHaveLength(1);
  });
});

describe("la sola lettura", () => {
  it("le azioni rapide restano in vista ma spente col perché, e non cambiano il disegno", () => {
    mount();
    editor.select(["oa"]);
    editor.setReadOnly(true);
    const before = editor.engine.text;
    const duplicate = control("duplicate")!;
    expect(duplicate.getAttribute("aria-disabled")).toBe("true");
    expect(duplicate.title).toContain("sola lettura");
    duplicate.click();
    expect(editor.engine.text).toBe(before);
    // Scegliere e guardare non cambiano il disegno: restano accese.
    expect(control("invert")!.hasAttribute("aria-disabled")).toBe(false);
    expect(control("all")!.hasAttribute("aria-disabled")).toBe(false);
  });

  it("senza scelta il foglio si legge, coi colori usati spenti", () => {
    mount();
    editor.setReadOnly(true);
    expect(testa().hidden).toBe(false);
    expect(testa().textContent).toContain("Il foglio");
    const rows = [...testa().querySelectorAll<HTMLElement>(".draw-design-testa-crow")];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.getAttribute("aria-disabled")).toBe("true");
    expect(control("tips")!.hasAttribute("aria-disabled")).toBe(false);
  });
});

describe("rotateRoute", () => {
  it("Semplice: la finestrella; Completo col motore: la sua finestra; senza motore: il campo", () => {
    const apriComando = (): void => {};
    expect(rotateRoute("simple", null)).toBe("dialog");
    expect(rotateRoute("simple", { conMotore: () => true, apriComando })).toBe("dialog");
    expect(rotateRoute("full", { conMotore: () => true, apriComando })).toBe("engine");
    expect(rotateRoute("full", { conMotore: () => false, apriComando })).toBe("field");
    expect(rotateRoute("full", { conMotore: () => true })).toBe("field");
    expect(rotateRoute("full", null)).toBe("field");
  });
});

describe("actionRoute", () => {
  it("il motore nel Completo che c'è, il client nel Semplice o col motore fermo", () => {
    const eseguiComando = (): void => {};
    expect(actionRoute("full", { conMotore: () => true, eseguiComando })).toBe("engine");
    expect(actionRoute("simple", { conMotore: () => true, eseguiComando })).toBe("client");
    expect(actionRoute("full", { conMotore: () => false, eseguiComando })).toBe("client");
    expect(actionRoute("full", null)).toBe("client");
  });
});

describe("allForFromEngine", () => {
  it("la sezione è dove abita il comando, «…» se apre una finestra, spenta col perché", () => {
    const run = (): void => {};
    const [ruota, unisci, senza] = allForFromEngine([
      { key: "ruota", label: "Ruota", path: "Oggetto › Trasforma", hint: "R", disabled: false, finestra: true, run },
      { key: "unisci", label: "Unisci", path: "Oggetto › Tracciato", disabled: true, description: "Servono due oggetti.", finestra: false, run },
      { key: "x", label: "X", path: "", disabled: false, finestra: false, run },
    ]);
    expect(ruota).toMatchObject({ id: "ruota", group: "Oggetto › Trasforma", opensDialog: true, shortcut: "R" });
    expect(ruota!.disabled).toBeUndefined();
    expect(unisci).toMatchObject({ disabled: true, disabledReason: "Servono due oggetti." });
    expect(senza!.group).toBe("Altro");
  });
});
