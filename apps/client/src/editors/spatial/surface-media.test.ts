// @vitest-environment happy-dom
// La superficie del disegno nella shell, le immagini e l'esportazione: le
// immagini del vault che il disegno mostra e la finestra «Esporta». Il resto
// della superficie è in `surface.test.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry } from "../../host/contract";
import { createFakeHost, type FakeHost } from "../../host/fake";
import type { EditorSurface } from "../core/registry";
import type { EditorChange } from "../core/text-operation";
import { doc } from "./scene/test-support";
import { imageInfo, svgSize } from "../media/image-view";
import { IMAGE_PLACEHOLDER } from "./painter/paint";
import { READ_IMAGE_BYTES } from "./read-images";
import { PLAIN_PRINT } from "./tools/export-plan";
import { mountVectorSurface, type VectorImages, type VectorSurfaceOptions } from "./surface";
import { LAYER } from "./tools/test-support";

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

const SOURCE = doc(
  `<title>Casa</title>${LAYER}<rect id="o1a2b3c4d" x="60" y="60" width="20" height="20" fill="none" stroke="#000000" stroke-width="2"/></g>`,
);

/// I caratteri dell'app, già letti e vuoti: happy-dom non ha il server
/// dell'app da cui leggerli.
const NO_FONTS = { now: () => "", load: async () => "" };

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

function key(at: HTMLElement, init: KeyboardEventInit): void {
  at.querySelector<HTMLElement>(".draw-surface")!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
}

const undo = (at: HTMLElement = parent): void => key(at, { key: "z", ctrlKey: true });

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

const drawSetting = (key: "draw.workspace" | "draw.toolbar", value: string | string[] = key === "draw.workspace" ? "full" : []): SettingEntry =>
  ({
    spec: {
      key,
      label: key,
      description: "",
      group: "Disegni",
      scope: "vault",
      kind: key === "draw.workspace" ? { kind: "choice", default: "full", options: [{ value: "full", label: "Completo" }, { value: "simple", label: "Semplice" }] } : { kind: "list", default: [] },
      program_writable: false,
    },
    value,
    source: "default",
  }) as SettingEntry;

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

describe("le immagini del vault", () => {
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);
  const PNG_URI = "data:image/png;base64,iVBORw==";
  const image = (id: string, href: string): string => `<image id="${id}" x="0" y="0" width="10" height="10" href="${href}"/>`;
  const PICTURES = doc(
    `<title>Casa</title>${LAYER}${image("oi1i1i1i1", "foto.png")}${image("oi2i2i2i2", "manca.png")}${image("oi3i3i3i3", "https://example.org/a.png")}</g>`,
  );
  /// Le letture finiscono: la shell, poi i byte in data URI.
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  };

  /// La shell: apre e legge i file di `files`, e tiene il conto di che cosa
  /// legge e con quale tetto. Il tetto lo lascia a chi la chiama.
  function shell(files: Record<string, Blob>): VectorImages & { reads: string[]; limits: (number | undefined)[] } {
    const reads: string[] = [];
    const limits: (number | undefined)[] = [];
    return {
      reads,
      limits,
      url: async (path) => `blob:vault/${path}`,
      read: async (path, limit) => {
        reads.push(path);
        limits.push(limit);
        return files[path] ?? null;
      },
    };
  }

  /// Il browser misura ogni immagine 40 × 20: happy-dom non sa farlo.
  function measure(): void {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 40, height: 20, close: () => {} }));
  }
  afterEach(() => vi.unstubAllGlobals());

  /// Il testo dell'immagine che la Lettura mostra per ultima.
  const lastShown = ({ mock: { calls } }: { mock: { calls: unknown[][] } }): Promise<string> => (calls[calls.length - 1]![0] as Blob).text();
  const info = (): string => parent.querySelector(".vector-read .zoom-info")!.textContent ?? "";

  it("il foglio le mostra con l'URL che apre la shell", async () => {
    mount(PICTURES, parent, { images: shell({}) });
    await settle();
    const hrefs = [...parent.querySelectorAll(".draw-surface image[data-scene-id]")].map((element) => element.getAttribute("href"));
    expect(hrefs).toEqual(["blob:vault/foto.png", "blob:vault/manca.png", IMAGE_PLACEHOLDER]);
  });

  it("in Lettura entrano coi loro byte, le altre restano segnaposti, e il peso detto è quello del file", async () => {
    const created = vi.spyOn(URL, "createObjectURL");
    const images = shell({ "foto.png": new Blob([PNG], { type: "image/png" }) });
    const { surface } = mount(PICTURES, parent, { images });
    surface.setMode!("read");
    const placeholders = PICTURES.replace('href="foto.png"', `href="${IMAGE_PLACEHOLDER}"`)
      .replace('href="manca.png"', `href="${IMAGE_PLACEHOLDER}"`)
      .replace('href="https://example.org/a.png"', `href="${IMAGE_PLACEHOLDER}"`);
    // Subito i segnaposti, poi le immagini lette.
    expect(await lastShown(created)).toBe(placeholders);
    const size = svgSize(PICTURES);
    const before = info();
    expect(before).toBe(imageInfo({ format: "SVG", blob: new Blob([PICTURES]) }, size?.width ?? null, size?.height ?? null));
    await settle();
    expect(images.reads).toEqual(["foto.png", "manca.png"]);
    // Una alla volta, col tetto che resta.
    expect(images.limits).toEqual([READ_IMAGE_BYTES, READ_IMAGE_BYTES - PNG.length]);
    expect(await lastShown(created)).toBe(placeholders.replace(`href="${IMAGE_PLACEHOLDER}"`, `href="${PNG_URI}"`));
    expect(info()).toBe(before);
    // Il file resta com'è.
    expect(surface.buffer!.getDoc()).toBe(PICTURES);
  });

  it("un testo nuovo mostra subito quelle già lette, e riprova soltanto quelle che non si sono aperte", async () => {
    const created = vi.spyOn(URL, "createObjectURL");
    const images = shell({ "foto.png": new Blob([PNG], { type: "image/png" }) });
    const { surface } = mount(PICTURES, parent, { images });
    surface.setMode!("read");
    await settle();
    const shown = created.mock.calls.length;
    surface.buffer!.syncDoc(PICTURES.replace("Casa", "Albero"));
    expect(created.mock.calls.length).toBe(shown + 1);
    expect(await lastShown(created)).toContain(`href="${PNG_URI}"`);
    await settle();
    expect(images.reads).toEqual(["foto.png", "manca.png", "manca.png"]);
    // Niente di nuovo, niente da mostrare di nuovo.
    expect(created.mock.calls.length).toBe(shown + 1);
    // Tolta dal testo, un'immagine si scorda: tornando, si rilegge.
    surface.buffer!.syncDoc(PICTURES.replace('href="foto.png"', 'href="altra.png"'));
    surface.buffer!.syncDoc(PICTURES);
    await settle();
    expect(images.reads.filter((path) => path === "foto.png")).toHaveLength(2);
  });

  it("spostato in un'altra cartella, il disegno rilegge le immagini da lì", async () => {
    const created = vi.spyOn(URL, "createObjectURL");
    const files: Record<string, Blob> = { "foto.png": new Blob([PNG], { type: "image/png" }) };
    const images = shell(files);
    const { surface } = mount(PICTURES, parent, { images });
    surface.setMode!("read");
    await settle();
    expect(await lastShown(created)).toContain(`href="${PNG_URI}"`);
    const letture = images.reads.length;
    delete files["foto.png"];
    surface.followRename!("altrove/casa.svg");
    await settle();
    expect(images.reads.slice(letture)).toEqual(["foto.png", "manca.png"]);
    expect(await lastShown(created)).not.toContain(PNG_URI);
    // Un nome nuovo nella stessa cartella non rilegge niente.
    surface.followRename!("altrove/villa.svg");
    await settle();
    expect(images.reads).toHaveLength(letture + 2);
  });

  it("una lettura che finisce dopo un testo nuovo non mostra il testo di prima", async () => {
    const created = vi.spyOn(URL, "createObjectURL");
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const read = async (): Promise<Blob> => {
      await gate;
      return new Blob([PNG], { type: "image/png" });
    };
    const { surface } = mount(PICTURES, parent, { images: { url: async () => null, read } });
    surface.setMode!("read");
    // Il testo nuovo non ha immagini da leggere.
    surface.buffer!.syncDoc(SOURCE);
    release();
    await settle();
    expect(await lastShown(created)).toBe(SOURCE);
  });

  it("oltre il tetto della Lettura un'immagine resta un segnaposto", async () => {
    const created = vi.spyOn(URL, "createObjectURL");
    // Un file enorme che una shell dà lo stesso: conta solo quanto dice di
    // pesare.
    const huge = { size: READ_IMAGE_BYTES + 1, type: "image/png" } as Blob;
    const { surface } = mount(PICTURES, parent, { images: shell({ "foto.png": huge, "manca.png": new Blob([PNG], { type: "image/png" }) }) });
    surface.setMode!("read");
    await settle();
    const text = await lastShown(created);
    expect(text).toContain(`<image id="oi1i1i1i1" x="0" y="0" width="10" height="10" href="${IMAGE_PLACEHOLDER}"/>`);
    expect(text).toContain(`<image id="oi2i2i2i2" x="0" y="0" width="10" height="10" href="${PNG_URI}"/>`);
  });

  it("i caratteri dell'app entrano nella Lettura appena letti, prima delle immagini, e il file non cambia", async () => {
    const created = vi.spyOn(URL, "createObjectURL");
    const SHEET = '@font-face{font-family:"Inter";src:url(data:font/woff2;base64,SQ==)}';
    let ready = false;
    let arrive = (): void => {};
    const fonts = {
      now: (svg: string) => (!svg.includes("Inter") ? "" : ready ? SHEET : null),
      load: () => new Promise<string>((resolve) => {
        arrive = () => {
          ready = true;
          resolve(SHEET);
        };
      }),
    };
    const lettered = PICTURES.replace("</g>", '<text id="t" font-family="Inter" x="1" y="20">Casa</text></g>');
    const { surface } = mount(lettered, parent, { images: shell({ "foto.png": new Blob([PNG], { type: "image/png" }) }), fonts });
    surface.setMode!("read");
    // Subito, coi caratteri del sistema.
    expect(await lastShown(created)).not.toContain("@font-face");
    await settle();
    arrive();
    await settle();
    const text = await lastShown(created);
    expect(text).toMatch(new RegExp(`^<svg [^>]*><style>${SHEET.replace(/[(){}]/g, "\\$&")}</style><title>`));
    expect(text).toContain(`<image id="oi1i1i1i1" x="0" y="0" width="10" height="10" href="${PNG_URI}"/>`);
    expect(text).toContain(`<image id="oi2i2i2i2" x="0" y="0" width="10" height="10" href="${IMAGE_PLACEHOLDER}"/>`);
    expect(surface.buffer!.getDoc()).toBe(lettered);
    // Un testo nuovo li ha già dal primo disegno.
    const calls = created.mock.calls.length;
    surface.buffer!.syncDoc(lettered.replace("Casa</text>", "Casetta</text>"));
    expect(created.mock.calls.length).toBe(calls + 1);
    expect(await lastShown(created)).toContain(`<style>${SHEET}</style>`);
  });

  it("Ctrl+I sceglie con la shell, e l'immagine si scrive relativa al disegno", async () => {
    measure();
    const mountFresh = await fresh(createFakeHost({ settings: [drawSetting("draw.workspace")] }));
    const images = shell({ "foto/a%20b.png": new Blob([PNG], { type: "image/png" }) });
    const surface = mountFresh(parent, { images: { ...images, pick: async () => "disegni/foto/a b.png" } });
    await settle();
    key(parent, { key: "i", ctrlKey: true });
    await settle();
    // Il percorso si scrive come un collegamento, e si legge com'è scritto.
    expect(images.reads).toEqual(["foto/a%20b.png"]);
    expect(surface.buffer!.getDoc()).toMatch(/<image id="[^"]+" x="[^"]+" y="[^"]+" width="40" height="20" href="foto\/a%20b\.png"\/>/);
  });

  it("una scelta che fallisce lo dice, e non aggiunge niente", async () => {
    measure();
    const mountFresh = await fresh(createFakeHost({ settings: [drawSetting("draw.workspace")] }));
    // Gli avvisi di questa superficie sono quelli dei moduli nuovi.
    const notices = await import("../../ui/notify");
    notices.clearHistory();
    const surface = mountFresh(parent, { images: { ...shell({}), pick: () => Promise.reject(new Error("il vault non risponde")) } });
    await settle();
    key(parent, { key: "i", ctrlKey: true });
    await settle();
    expect(notices.recentNotices().map((notice) => notice.text)).toContain("il vault non risponde");
    expect(surface.buffer!.getDoc()).toBe(SOURCE);
  });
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
    undo();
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

  it("la selezione non si esporta dal posto di prima neanche quando ogni oggetto ha già un id", async () => {
    const mountFresh = await fresh(createFakeHost({ settings: [drawSetting("draw.workspace")] }));
    const notices = await import("../../ui/notify");
    notices.clearHistory();
    const surface = mountFresh(parent);
    const NAMED = UNNAMED.replace("<path ", '<path id="ob2c3d4e5" ');
    expect(NAMED).not.toBe(UNNAMED);
    surface.buffer!.setDoc(NAMED);
    await settle();
    key(parent, { key: "a", ctrlKey: true });
    const answer = surface.exportWindow!.open();
    await settle();
    choose("La selezione (2 oggetti)");
    surface.buffer!.setDoc(NAMED.replace('x="60"', 'x="61"'));
    submit();
    expect(await answer).toBeNull();
    expect(notices.recentNotices().map(({ text }) => text)).toContain(
      "Il disegno è cambiato mentre sceglievi che cosa esportare: riapri «Esporta…» per vederlo com’è adesso.",
    );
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

