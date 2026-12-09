// @vitest-environment happy-dom
// La finestra «Esporta» della superficie del disegno: le scelte, la selezione
// e gli id che riceve. Separata da `surface.test.ts` per la soglia dei file.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeHost, type FakeHost } from "../../host/fake";
import type { EditorSurface } from "../core/registry";
import type { EditorChange } from "../core/text-operation";
import { doc } from "./scene/test-support";
import { clearHistory, recentNotices } from "../../ui/notify";
import { PLAIN_PRINT } from "./tools/export-plan";
import { mountVectorSurface, type VectorSurfaceOptions } from "./surface";
import { LAYER } from "./tools/test-support";
import { SOURCE, FOREIGN, NO_FONTS, drawRect, key, undo, shown, drawSetting } from "./surface-test-support";

// Il livello e la griglia la superficie li chiede all'host: qui risponde il
// finto, che non dichiara il livello finché un caso non glielo dà.
const box = vi.hoisted(() => ({ host: null as FakeHost | null }));

vi.mock("../../host/ipc", () => {
  const now = () => {
    if (!box.host) throw new Error("l'host finto non è stato montato");
    return box.host.module;
  };
  return {
    api: new Proxy(
      {},
      {
        get: (_t, name: string) => (...args: unknown[]) =>
          (now().api as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args),
      },
    ),
    onKernelEvent: (handler: (n: unknown) => void) => now().onKernelEvent(handler as never),
  };
});

let parent: HTMLElement;
let mounted: { surface: EditorSurface; changes: EditorChange[]; selections: { count: number }; parent: HTMLElement }[];

function mount(
  text: string | null = SOURCE,
  at: HTMLElement = parent,
  shell: Pick<VectorSurfaceOptions, "onOpenPath" | "onPickLink" | "images" | "fonts" | "vaultFonts" | "onShowSource"> = {},
): { surface: EditorSurface; changes: EditorChange[]; selections: { count: number } } {
  const changes: EditorChange[] = [];
  const selections = { count: 0 };
  const surface = mountVectorSurface(
    { paneId: `p${mounted.length + 1}`, documentId: "disegni/casa.svg", parent: at },
    { onChange: (change) => changes.push(change), onSelectionChange: () => selections.count++, fonts: NO_FONTS, ...shell },
  );
  if (text !== null) surface.buffer!.setDoc(text);
  const entry = { surface, changes, selections, parent: at };
  mounted.push(entry);
  return entry;
}

/// Moduli nuovi, perché il livello e la griglia letti restano in memoria,
/// e il router del kernel acceso: è lui che porta `setting_changed`.
async function fresh(host: FakeHost) {
  box.host = host;
  vi.resetModules();
  const { mountVectorSurface: mountFresh } = await import("./surface");
  await (await import("../../state/kernel")).startKernelRouter();
  return (at: HTMLElement, shell: Pick<VectorSurfaceOptions, "images" | "onExport"> = {}, text = SOURCE): EditorSurface => {
    const surface = mountFresh(
      { paneId: `p${mounted.length + 1}`, documentId: "disegni/casa.svg", parent: at },
      { onChange: () => {}, onSelectionChange: () => {}, fonts: NO_FONTS, ...shell },
    );
    surface.buffer!.setDoc(text);
    mounted.push({ surface, changes: [], selections: { count: 0 }, parent: at });
    return surface;
  };
}


beforeEach(() => {
  box.host = createFakeHost();
  parent = document.createElement("div");
  document.body.append(parent);
  mounted = [];
});

afterEach(() => {
  for (const { surface } of mounted) surface.destroy();
  parent.remove();
  vi.restoreAllMocks();
});


describe("la finestra «Esporta»", () => {
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
  const dialog = (): HTMLElement | null => {
    const all = document.querySelectorAll<HTMLElement>(".modale");
    return all[all.length - 1] ?? null;
  };
  const option = (label: string): HTMLInputElement =>
    [...dialog()!.querySelectorAll<HTMLLabelElement>("label.draw-export-option")].find((each) => each.textContent === label)!.querySelector("input")!;
  const choose = (label: string): void => {
    option(label).checked = true;
    option(label).dispatchEvent(new Event("change", { bubbles: true }));
  };
  const submit = (): void => dialog()!.querySelector("form")!.requestSubmit();
  const cancel = (): void => [...dialog()!.querySelectorAll("button")].find((each) => each.textContent === "Annulla")!.click();
  /// Una casa con il tetto senza id.
  const UNNAMED = doc(
    `<title>Casa</title>${LAYER}<rect id="o1a2b3c4d" x="60" y="60" width="20" height="20" fill="none" stroke="#000000" stroke-width="2"/><path d="M10 10 L30 10" stroke="#000000" stroke-width="2"/></g>`,
  );

  afterEach(() => {
    for (const modal of document.querySelectorAll(".modale")) modal.remove();
  });

  it("c'è nei due spazi, su un disegno che si legge", async () => {
    const host = createFakeHost({ settings: [drawSetting("draw.workspace", "simple")] });
    host.module.api.setSetting("draw.workspace", "simple");
    const mountFresh = await fresh(host);
    const surface = mountFresh(parent);
    await settle();
    expect(surface.exportWindow!.available()).toBe(true);
    await host.module.api.setSetting("draw.workspace", "full");
    await settle();
    expect(surface.exportWindow!.available()).toBe(true);
    surface.buffer!.setDoc("<svg");
    expect(surface.exportWindow!.available(), "un file che non si legge").toBe(false);
  });

  it("apre la finestra sul disegno, torna la richiesta, e le scelte si ricordano", async () => {
    const host = createFakeHost({ settings: [drawSetting("draw.workspace")] });
    const mountFresh = await fresh(host);
    const surface = mountFresh(parent);
    await settle();
    const first = surface.exportWindow!.open();
    await settle();
    expect(dialog()!.querySelector("h2")!.textContent).toBe("Esporta «Casa»");
    choose("SVG");
    submit();
    const chosen = (await first)!;
    expect(chosen.target).toBe("draw.svg");
    expect(chosen.label()).toBe("SVG");
    expect(chosen.options!()).toEqual({ background: "paper", scope: "drawing", suffix: "esportato" });
    await settle();

    const second = surface.exportWindow!.open();
    await settle();
    expect(option("SVG").checked, "ricordato per questo disegno").toBe(true);
    cancel();
    expect(await second).toBeNull();
    expect(await host.module.api.viewState("draw.export")).toEqual({
      drawings: [{ doc: "disegni/casa.svg", memory: { what: "drawing", off: [], format: "svg", size: { scale: 2 }, background: "paper", print: PLAIN_PRINT } }],
    });
  });

  it("gli oggetti scelti senza id lo ricevono quando si esporta la selezione, in un passo che si annulla", async () => {
    const mountFresh = await fresh(createFakeHost({ settings: [drawSetting("draw.workspace")] }));
    const surface = mountFresh(parent);
    surface.buffer!.setDoc(UNNAMED);
    await settle();
    key(parent, { key: "a", ctrlKey: true });
    const answer = surface.exportWindow!.open();
    await settle();
    const selection = option("La selezione (2 oggetti)");
    expect(selection.disabled).toBe(false);
    expect(document.getElementById(selection.getAttribute("aria-describedby")!)!.textContent).toBe(
      "1 oggetto scelto non ha un id: lo riceve quando esporti, in un passo che si annulla.",
    );
    expect(surface.buffer!.getDoc(), "la finestra non scrive").toBe(UNNAMED);
    choose("La selezione (2 oggetti)");
    submit();
    const chosen = (await answer)!;
    const written = surface.buffer!.getDoc();
    const id = /<path id="(o[0-9a-z]{8})"/.exec(written)?.[1];
    expect(id).toBeDefined();
    expect(chosen.options!()).toEqual({
      background: "paper",
      scope: "selection",
      selection: { ids: ["o1a2b3c4d", id], box: [9, 9, 72, 72] },
      suffix: "selezione",
      scale: 2,
    });
    expect(chosen.label()).toBe("PNG della selezione");
    undo(parent);
    expect(surface.buffer!.getDoc()).toBe(UNNAMED);
  });

  it("se il disegno cambia mentre si sceglie, la selezione non si esporta e lo dice", async () => {
    const mountFresh = await fresh(createFakeHost({ settings: [drawSetting("draw.workspace")] }));
    const notices = await import("../../ui/notify");
    notices.clearHistory();
    const surface = mountFresh(parent);
    surface.buffer!.setDoc(UNNAMED);
    await settle();
    key(parent, { key: "a", ctrlKey: true });
    const answer = surface.exportWindow!.open();
    await settle();
    choose("La selezione (2 oggetti)");
    const changed = UNNAMED.replace('x="60"', 'x="61"');
    surface.buffer!.setDoc(changed);
    submit();
    expect(await answer).toBeNull();
    expect(surface.buffer!.getDoc()).toBe(changed);
    expect(notices.recentNotices().map(({ text, tone }) => ({ text, tone }))).toContainEqual({
      text: "Il disegno è cambiato mentre sceglievi che cosa esportare: riapri «Esporta…» per vederlo com’è adesso.",
      tone: "guasto",
    });
  });

  it("«Esporta la selezione» dell'ispettore apre la finestra già sulla selezione, per quella volta", async () => {
    let asked = 0;
    const mountFresh = await fresh(createFakeHost({ settings: [drawSetting("draw.workspace")] }));
    const surface = mountFresh(parent, { onExport: () => (asked += 1) });
    await settle();
    key(parent, { key: "a", ctrlKey: true });
    const selection = (): HTMLInputElement =>
      [...dialog()!.querySelectorAll<HTMLLabelElement>("label.draw-export-option")].find((each) => each.textContent!.startsWith("La selezione"))!.querySelector("input")!;
    const sheet = document.createElement("div");
    document.body.append(sheet);
    try {
      const unmount = surface.panels!.list().find((each) => each.id === "draw.design")!.mount(sheet);
      sheet.querySelector<HTMLButtonElement>(".draw-properties-export")!.click();
      expect(asked, "la shell apre la sua finestra").toBe(1);
      const answer = surface.exportWindow!.open();
      await settle();
      expect(selection().checked).toBe(true);
      cancel();
      expect(await answer).toBeNull();
      const again = surface.exportWindow!.open();
      await settle();
      expect(selection().checked, "la volta dopo vale la scelta di sempre").toBe(false);
      cancel();
      await again;
      unmount();
    } finally {
      sheet.remove();
    }
  });

  it("in Lettura la selezione non si vede, e non si offre", async () => {
    const mountFresh = await fresh(createFakeHost({ settings: [drawSetting("draw.workspace")] }));
    const surface = mountFresh(parent);
    await settle();
    key(parent, { key: "a", ctrlKey: true });
    surface.setMode!("read");
    const answer = surface.exportWindow!.open();
    await settle();
    const labels = [...dialog()!.querySelectorAll("label.draw-export-option")].map((each) => each.textContent);
    expect(labels).toContain("Il disegno intero");
    expect(labels.some((label) => label!.startsWith("La selezione"))).toBe(false);
    cancel();
    expect(await answer).toBeNull();
  });
});

describe("i caratteri del vault che mancano", () => {
  /// Le letture del vault finiscono, e le facce si registrano.
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  };
  /// Un vault senza file di caratteri.
  const port = { files: async () => [], read: async () => null, ask: async () => null };
  const lettered = (family: string): string =>
    doc(`<title>Casa</title>${LAYER}<text id="t1t1t1t1t" font-family="${family}" x="10" y="20">Casa</text></g>`);
  const said = (): string[] => recentNotices().map((notice) => notice.text).filter((text) => text.includes("caratteri che non può caricare"));

  it("li dice una volta per famiglia, nel Disegno e in Lettura, e il file non cambia", async () => {
    clearHistory();
    const text = lettered("Roboto, serif");
    const { surface } = mount(text, parent, { vaultFonts: port });
    await settle();
    expect(said()).toEqual(["Il disegno «Casa» usa caratteri che non può caricare: Roboto. I testi si vedono con altri caratteri, anche nell’export."]);
    surface.setMode!("read");
    await settle();
    expect(said()).toHaveLength(1);
    surface.buffer!.syncDoc(lettered("Lobster, ROBOTO, cursive"));
    await settle();
    expect(said()).toHaveLength(2);
    expect(said()[0]).toContain(": Lobster.");
    expect(surface.buffer!.getDoc()).toBe(lettered("Lobster, ROBOTO, cursive"));
  });

  it("senza i caratteri del vault non dice niente", async () => {
    clearHistory();
    const { surface } = mount(lettered("Roboto, serif"));
    surface.setMode!("read");
    await settle();
    expect(said()).toEqual([]);
  });
});

describe("F6 fra le zone del disegno (H3)", () => {
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  it("va dalla tela alla barra fluttuante in alto e ai preferiti, poi lascia il giro alla shell; Maiusc+F6 torna indietro", async () => {
    const host = createFakeHost({ settings: [drawSetting("draw.workspace")] });
    const surface = (await fresh(host))(parent);
    await settle();
    const canvas = parent.querySelector<HTMLElement>(".draw-surface")!;
    const header = parent.querySelector<HTMLElement>(".draw-header")!;
    const dock = parent.querySelector<HTMLElement>(".pdk")!;
    // La colonna c'è, ma dietro la barra fluttuante: il giro la salta.
    expect(parent.querySelector<HTMLElement>(".draw-rail")!.closest("[hidden]")).not.toBeNull();
    expect(surface.zone!(1)).toBe(true);
    expect(document.activeElement).toBe(canvas);
    expect(surface.zone!(1)).toBe(true);
    expect(header.contains(document.activeElement)).toBe(true);
    expect(document.activeElement!.textContent).toBe("Disegna");
    expect(surface.zone!(1)).toBe(true);
    expect(dock.contains(document.activeElement)).toBe(true);
    expect(surface.zone!(1), "dopo i preferiti il giro è della shell").toBe(false);
    expect(surface.zone!(-1)).toBe(true);
    expect(header.contains(document.activeElement)).toBe(true);
    (document.activeElement as HTMLElement).blur();
    expect(surface.zone!(-1), "da fuori, all'indietro, si entra dall'ultima").toBe(true);
    expect(dock.contains(document.activeElement)).toBe(true);
  });
});

describe("in una scheda della nota (T46, `compact`)", () => {
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
  const tools = (at: HTMLElement): string[] =>
    [...at.querySelectorAll<HTMLElement>(".draw-tool")].filter((control) => control.closest("[hidden]") === null).flatMap((control) => control.dataset.tools!.split(" "));

  /// Una superficie in una scheda, con lo spazio Completo scelto per i disegni:
  /// la scheda non lo segue.
  async function card(text = SOURCE, shell: Pick<VectorSurfaceOptions, "onExport"> = {}): Promise<{ surface: EditorSurface; host: FakeHost; changes: EditorChange[] }> {
    const host = createFakeHost({ settings: [drawSetting("draw.workspace", "full"), drawSetting("draw.toolbar")] });
    box.host = host;
    vi.resetModules();
    const { mountVectorSurface: mountFresh } = await import("./surface");
    await (await import("../../state/kernel")).startKernelRouter();
    const changes: EditorChange[] = [];
    const surface = mountFresh(
      { paneId: "scheda-1", documentId: "disegni/casa.svg", parent, compact: true, escapeLeaves: true },
      { onChange: (change) => changes.push(change), onSelectionChange: () => {}, fonts: NO_FONTS, ...shell },
    );
    surface.buffer!.setDoc(text);
    mounted.push({ surface, changes, selections: { count: 0 }, parent });
    await settle();
    return { surface, host, changes };
  }

  it("gli strumenti in una fila sopra il foglio: la penna, le forme, il testo, senza colonna né «Completo»", async () => {
    const { surface, host } = await card();
    const editor = parent.querySelector<HTMLElement>(".draw-editor")!;
    expect(editor.dataset.compact).toBe("");
    expect(editor.dataset.workspace).toBe("simple");
    // La colonna sta nella fila sopra il foglio, mai di lato.
    const bar = editor.querySelector<HTMLElement>(":scope > .draw-card-bar")!;
    expect(bar.querySelector(".draw-rail")).not.toBeNull();
    expect(bar.querySelector(".draw-header")).not.toBeNull();
    expect(editor.querySelector(".draw-body > .draw-rail")).toBeNull();
    expect(editor.querySelector(".draw-body .draw-surface")).not.toBeNull();
    expect(bar.querySelector<HTMLElement>("[aria-orientation]")!.getAttribute("aria-orientation")).toBe("horizontal");
    expect(editor.querySelector<HTMLElement>(".draw-rail-full")!.hidden).toBe(true);
    expect(tools(parent)).toEqual(expect.arrayContaining(["pen", "rect", "ellipse", "text"]));
    // L'ispettore è della nota: niente schede del disegno.
    expect(surface.panels!.list()).toEqual([]);
    // Lo spazio scelto per i disegni non si scrive da una scheda.
    expect(host.atGate("setSetting")).toEqual([]);
  });

  it("si disegna, e la barra della selezione c'è anche nel Semplice", async () => {
    const { changes } = await card();
    drawRect(parent);
    expect(changes.length).toBeGreaterThan(0);
    key(parent, { key: "a", ctrlKey: true });
    const arrange = parent.querySelector<HTMLElement>(".draw-arrange")!;
    expect(arrange.hidden).toBe(false);
    expect([...arrange.querySelectorAll("button:not([hidden])")].map((control) => control.getAttribute("aria-label"))).toContain("Duplica");
  });

  it("«A tutta pagina» offre il resto: lo spazio Completo, sempre in fila", async () => {
    const { surface } = await card();
    const editor = parent.querySelector<HTMLElement>(".draw-editor")!;
    surface.setFullPage!(true);
    expect(editor.dataset.workspace).toBe("full");
    // Il Completo: le caselle normali e tutte le parti, anche quelle del menu.
    expect(editor.querySelector<HTMLElement>("[data-size]")!.dataset.size).toBe("normal");
    expect(editor.querySelector<HTMLElement>(".draw-rail-full")!.hidden).toBe(true);
    expect(editor.querySelector(".draw-body > .draw-rail")).toBeNull();
    surface.setFullPage!(false);
    expect(editor.dataset.workspace).toBe("simple");
  });

  it("niente «Esporta» e niente «Modifica» per un SVG estraneo, che resta l'immagine che è", async () => {
    let asked = 0;
    await card(SOURCE, { onExport: () => (asked += 1) });
    expect(parent.querySelector(".draw-export")).toBeNull();
    // Senza «Esporta» il foglietto di destra della testa è vuoto: non si vede.
    const end = parent.querySelector<HTMLElement>(".draw-header > .draw-top:last-child")!;
    expect(end.childElementCount === 0 || [...end.children].every((child) => (child as HTMLElement).hidden)).toBe(true);
    expect(end.hidden).toBe(true);
    for (const { surface } of mounted) surface.destroy();
    mounted = [];
    parent.replaceChildren();
    const { changes } = await card(FOREIGN);
    expect(shown(parent)).toEqual({ notice: null, adopt: false, draw: false, read: true });
    expect(changes).toEqual([]);
    expect(asked).toBe(0);
  });

  it("una superficie senza `compact` non offre `setFullPage`", () => {
    const { surface } = mount();
    expect(surface.setFullPage).toBeUndefined();
  });
});
