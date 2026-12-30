// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Lifetime, openLifetime } from "../../../../../ui/lifetime";
import { SceneEngine } from "../../../scene/engine";
import { createDrawEditor } from "../../editor";
import { parseBrush } from "../../../../../ink/brush";
import { pf1 } from "../../../../../ink/pf1";
import { decodeInk, inkToQuantized } from "../../../ink/codec";
import { documentSwatches } from "../../swatches";
import { salvaCampione } from "./colore-scheda";

const SOURCE = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 200 200"><g id="l1" fub:layer="Livello 1"><rect id="r1" x="10" y="10" width="40" height="30" fill="#1f6fd0" stroke="#d2332b"/></g></svg>`;

const INK = "1 s100 cxypt 12050,3020,128,0 2500,-300,2,8 3100,-500,0,8 2900,700,0,8 -1500,2000,0,8";
const BRUSH = "pf1 size=4 thinning=0.5 smoothing=0.5 streamline=0.5 taperStart=0 taperEnd=0 capStart=1 capEnd=1 sim=0";
const STROKE = `<path id="s1" fub:tool="pen" fub:brush="${BRUSH}" fill="#000000" fub:ink="${INK}" d="${pf1(inkToQuantized(decodeInk(INK)), parseBrush(BRUSH))}"/>`;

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
  it("il secondo clic sul «+» chiude la scheda, e un colore scelto la lascia aperta", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.setTool("rect");
    const piu = (): HTMLButtonElement => host.querySelector<HTMLButtonElement>(".draw-opzioni-more")!;
    const aperti = (): number => document.querySelectorAll(".draw-colore-foglio:not(.draw-foglio-esce)").length;
    const primo = piu();
    primo.click();
    expect(aperti()).toBe(1);
    editor.setColor("#0072b2");
    expect(piu()).toBe(primo);
    expect(aperti()).toBe(1);
    piu().click();
    expect(aperti()).toBe(0);
    piu().click();
    expect(aperti()).toBe(1);
  });

  it("aperta e chiusa più volte non lascia niente di aperto nella vita dell'editor", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "simple" });
    editor.setTool("rect");
    const figlie = vi.spyOn(Lifetime.prototype, "child");
    for (let i = 0; i < 6; i++) host.querySelector<HTMLButtonElement>(".draw-opzioni-more")!.click();
    const aperte = figlie.mock.results.filter((r) => !(r.value as Lifetime).closed);
    const nate = figlie.mock.results.length;
    figlie.mockRestore();
    expect(nate).toBeGreaterThan(2);
    expect(aperte).toHaveLength(0);
    expect(document.querySelectorAll(".draw-colore-foglio:not(.draw-foglio-esce)")).toHaveLength(0);
  });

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

  it("con la Penna in mano l'opacità è quella dell'inchiostro, come nella fila", () => {
    const editor = createDrawEditor(host, SceneEngine.open(SOURCE.replace("</g></svg>", `${STROKE}</g></svg>`)), owner, { workspace: "full" });
    editor.setTool("pen");
    const row = host.querySelector<HTMLInputElement>(".draw-pen-opacity input")!;
    expect(row.value).toBe("100");
    host.querySelector<HTMLButtonElement>(".draw-opzioni-more")!.click();
    const sheet = document.querySelector<HTMLElement>(".draw-colore-foglio")!;
    sheet.querySelector<HTMLButtonElement>(".kit-color-free-toggle")!.click();
    const field = sheet.querySelector<HTMLInputElement>(".kit-color-opacity-box input")!;
    field.value = "40";
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(row.value).toBe("40");

    // Lo zero non c'è: un tratto così non si vedrebbe. Scheda e fila dicono
    // lo stesso minimo.
    field.value = "0";
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect([field.value, row.value]).toEqual(["1", "1"]);

    // Coi tratti scelti li ridisegna, in un passo di annulla solo.
    const before = editor.engine.text;
    editor.select(["s1"]);
    field.value = "25";
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(editor.engine.text).toContain('fill-opacity="0.25"');
    editor.undo();
    expect(editor.engine.text).toBe(before);

    // «Predefiniti» vale anche per l'inchiostro.
    [...sheet.querySelectorAll<HTMLButtonElement>(".kit-color-foot button")].find((each) => each.textContent === "Predefiniti")!.click();
    expect(row.value).toBe("100");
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

  const apri = (source: string, workspace: "simple" | "full", tool: "pen" | "rect" = "rect") => {
    const recenti: string[][] = [];
    const editor = createDrawEditor(host, SceneEngine.open(source), owner, { workspace, onColorsChange: (c) => void recenti.push([...c]) });
    editor.setTool(tool);
    host.querySelector<HTMLButtonElement>(".draw-opzioni-more")!.click();
    const foglio = document.querySelector<HTMLElement>(".draw-colore-foglio")!;
    const cerca = <T extends HTMLElement = HTMLButtonElement>(sel: string): T => foglio.querySelector<T>(sel)!;
    const apriLibero = (): void => {
      if (cerca(".kit-color-free-toggle").getAttribute("aria-expanded") === "false") cerca(".kit-color-free-toggle").click();
    };
    return { editor, foglio, cerca, apriLibero, recenti };
  };
  const giro = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

  it("con dodici colori nel disegno i campioni salvati ci sono ancora, e anche quello appena salvato", () => {
    const pieni = Array.from({ length: 12 }, (_, i) => `<rect id="q${i}" x="${i * 5}" y="60" width="4" height="4" fill="#10${(16 + i).toString(16)}30"/>`).join("");
    const { cerca, foglio } = apri(SOURCE.replace("</g></svg>", `${pieni}</g></svg>`), "simple");
    cerca('.kit-color-swatch[data-color="#0072b2"]').click();
    const gruppo = (): string[] => [...foglio.querySelector(".kit-color-add")!.parentElement!.querySelectorAll<HTMLElement>("[data-color]")].map((b) => b.dataset.color!);
    expect(gruppo()).not.toContain("#0072b2");
    cerca(".kit-color-add").click();
    expect(gruppo()).toContain("#0072b2");
  });

  it("trascinando nel quadrato entra fra i recenti solo il colore del rilascio, con quello di prima", () => {
    const { editor, cerca, apriLibero, recenti } = apri(SOURCE, "simple");
    editor.setColor("#0072b2");
    apriLibero();
    const area = cerca<HTMLElement>(".kit-color-area");
    area.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0 }) as DOMRect;
    const prima = recenti.length;
    const tocco = (type: string, x: number, y: number) =>
      area.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, clientX: x, clientY: y, bubbles: true }));
    tocco("pointerdown", 20, 20);
    for (let i = 0; i < 6; i++) tocco("pointermove", 25 + i * 5, 30 + i * 5);
    expect(recenti).toHaveLength(prima);
    tocco("pointerup", 50, 55);
    expect(recenti).toHaveLength(prima + 1);
    expect(recenti[recenti.length - 1]![1]).toBe("#0072b2");
  });

  it("anche il riempimento scelto nel Completo entra fra i recenti", () => {
    const { cerca, recenti } = apri(SOURCE, "full");
    expect(cerca('.kit-color-tab[data-target="fill"]').getAttribute("aria-pressed")).toBe("true");
    cerca('.kit-color-swatch[data-color="#0072b2"]').click();
    expect(recenti[recenti.length - 1]![0]).toBe("#0072b2");
  });

  it("un OKLCH fuori dallo schermo si porta dentro e la scheda lo dice, finché non se ne sceglie un altro", async () => {
    const { cerca, apriLibero } = apri(SOURCE, "simple");
    apriLibero();
    const campo = cerca<HTMLInputElement>(".kit-color-input");
    campo.focus();
    campo.value = "oklch(0.7 0.4 150)";
    campo.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await giro();
    const avviso = (): HTMLElement => cerca<HTMLElement>('.kit-color-warn[data-kind="gamut"]');
    expect(avviso().hidden).toBe(false);
    expect(document.activeElement).toBe(cerca(".kit-color-input"));
    cerca('.kit-color-swatch[data-color="#0072b2"]').click();
    expect(avviso().hidden).toBe(true);
  });

  it("dopo una scelta il fuoco resta sullo stesso controllo della scheda", () => {
    const { cerca, apriLibero } = apri(SOURCE, "full");
    cerca('.kit-color-swatch[data-color="#0072b2"]').focus();
    cerca('.kit-color-swatch[data-color="#0072b2"]').click();
    expect(document.activeElement).toBe(cerca('.kit-color-swatch[data-color="#0072b2"]'));
    apriLibero();
    const tinta = cerca<HTMLElement>(".kit-color-hue");
    tinta.focus();
    tinta.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(tinta.isConnected).toBe(false);
    expect(document.activeElement).toBe(cerca(".kit-color-hue"));
    cerca(".kit-color-swap").focus();
    cerca(".kit-color-swap").click();
    expect(document.activeElement).toBe(cerca(".kit-color-swap"));
  });

  it("un codice scritto e poi il clic su un pulsante: valgono tutti e due", async () => {
    const { cerca, editor, apriLibero } = apri(SOURCE, "simple");
    apriLibero();
    const campo = cerca<HTMLInputElement>(".kit-color-input");
    campo.focus();
    campo.value = "#123456";
    const piu = cerca(".kit-color-add");
    piu.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    campo.dispatchEvent(new Event("change", { bubbles: true }));
    await giro();
    expect(piu.isConnected).toBe(true);
    piu.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    piu.click();
    await giro();
    expect(documentSwatches(editor.engine.model!).map((s) => s.color)).toEqual(["#123456"]);
  });

  it("la Tavolozza ha solo colori che il disegno sa scrivere, e «+» con Nessuno dice perché non salva", () => {
    const { cerca, foglio, editor } = apri(SOURCE, "full");
    expect(foglio.querySelector('[data-color="currentcolor"]')).toBeNull();
    cerca('.kit-color-swatch[data-color="none"]').click();
    cerca(".kit-color-add").click();
    expect(documentSwatches(editor.engine.model!)).toHaveLength(0);
    expect(host.textContent).toContain("Con «Nessuno» non c'è un colore da salvare");
  });

  it("il contrasto si misura con la carta del disegno", () => {
    const scura = SOURCE.replace('<g id="l1"', '<rect id="p1" fub:role="paper" x="0" y="0" width="200" height="200" fill="#000000"/><g id="l1"');
    const { cerca, apriLibero } = apri(scura, "simple");
    apriLibero();
    cerca('.kit-color-swatch[data-color="#000000"]').click();
    expect(cerca<HTMLElement>(".kit-color-warn:not([data-kind])").hidden).toBe(false);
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

