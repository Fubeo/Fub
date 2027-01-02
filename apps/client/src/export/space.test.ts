// @vitest-environment happy-dom
// Lo spazio «Esporta in PDF» (T70): si apre sopra l'area di lavoro, cambia
// vista, apre e chiude le sezioni, segue la nota cambiata, manda le stesse
// pagine alla stampa, e con Esc torna alla nota col fuoco dov'era.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RenderedDocument } from "../host/contract";
import { t } from "../i18n/strings";
import { focusableElements } from "../ui/a11y";
import type { ExportNote } from "./block-actions";
import { blockId, printBlocks } from "./paginate/measure";
import type { BlockSource, Scheduler } from "./paginate/slices";
import { defaultProfile, type ExportProfile, type ProfileShelf, type ProfileStore } from "./profile";
import type { measureSheets } from "./probe";
import { FOLLOW_QUIET_MS, openExportSpace, type ExportSpaceOptions } from "./space";
import type { PdfToWrite } from "./save";
import { WEBKIT_COMPOSING } from "../kit/testing";

/// Ogni fetta subito: lo spazio non aspetta i tempi morti.
const NOW: Scheduler = {
  now: () => 0,
  soon(task) {
    queueMicrotask(task);
    return () => {};
  },
  idle(task) {
    queueMicrotask(task);
    return () => {};
  },
};

/// Ogni blocco della resa è un paragrafo di dieci righe da 22 px: tre
/// paragrafi per pagina A4, più o meno.
function fakeMeasure(page: HTMLElement): BlockSource {
  const blocks = printBlocks(page);
  return {
    count: blocks.length,
    measure(index) {
      const top = index * 230;
      return { box: { kind: "paragraph", id: `blocco:${index}`, lines: Array.from({ length: 10 }, () => 22) }, top, bottom: top + 220, exact: true };
    },
  };
}

function note(paragraphs: number): RenderedDocument {
  return { html: Array.from({ length: paragraphs }, (_, i) => `<p data-md-from="${i * 10}">Paragrafo ${i + 1}</p>`).join(""), parts: [] } as unknown as RenderedDocument;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await tick();
}

let app: HTMLElement;
let workspace: HTMLElement;
let opener: HTMLButtonElement;

beforeEach(() => {
  app = document.createElement("div");
  app.id = "app";
  workspace = document.createElement("main");
  workspace.id = "workspace";
  opener = document.createElement("button");
  opener.textContent = "…";
  workspace.append(opener);
  app.append(workspace);
  document.body.append(app);
  opener.focus();
});

afterEach(() => {
  app.remove();
  document.querySelectorAll(".print-host, .export-measure").forEach((node) => node.remove());
  vi.restoreAllMocks();
});

function open(extra: Partial<ExportSpaceOptions> = {}) {
  const render = vi.fn(async () => note(8));
  const space = openExportSpace({
    doc: "relazione.md",
    title: "Relazione",
    render,
    container: app,
    behind: [workspace],
    scheduler: NOW,
    measure: fakeMeasure,
    waitMs: 10,
    ...extra,
  });
  return { space, render };
}

describe("lo spazio «Esporta in PDF»", () => {
  it("si apre sopra l'area di lavoro, cambia vista e con Esc torna alla nota", async () => {
    const { space } = open();
    const root = space.element;
    expect(root.getAttribute("role")).toBe("dialog");
    expect(root.getAttribute("aria-modal")).toBe("true");
    expect(root.getAttribute("aria-label")).toBe("Esporta in PDF");
    // Nessun secondo «banner» accanto alla barra del titolo.
    expect(root.querySelector("header")).toBeNull();
    expect(workspace.inert).toBe(true);
    expect(document.activeElement).toBe(root);
    await settle();

    const slots = root.querySelectorAll(".export-slot");
    expect(slots.length).toBeGreaterThan(1);
    // Fuori dalla vista «tutte» un foglio è un gruppo col suo nome.
    expect(slots[0]!.getAttribute("role")).toBe("group");
    expect(slots[0]!.getAttribute("aria-label")).toBe("Pagina 1");
    expect(root.querySelector(".export-band-pages")?.textContent).toBe(`${slots.length} pagine`);
    expect(root.querySelector(".export-page")?.textContent).toContain("Paragrafo 1");

    root.querySelector<HTMLButtonElement>('.export-segment[data-view="tutte"]')!.click();
    expect(space.view).toBe("tutte");
    expect(root.querySelector(".export-doc")?.getAttribute("data-view")).toBe("tutte");
    expect(root.querySelector('.export-segment[data-view="tutte"]')?.getAttribute("aria-pressed")).toBe("true");
    // Nella vista «tutte» una miniatura porta alla sua pagina, a una pagina.
    const second = root.querySelector<HTMLElement>('.export-slot[data-page="1"]')!;
    expect(second.getAttribute("role")).toBe("button");
    second.click();
    expect(space.view).toBe("adatta");

    // Esc a metà di una composizione (in un campo dello spazio) non lo chiude.
    root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, ...WEBKIT_COMPOSING }));
    expect(root.isConnected).toBe(true);
    root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(root.isConnected).toBe(false);
    expect(workspace.inert).toBe(false);
    expect(document.activeElement).toBe(opener);
    expect(document.querySelector(".export-measure")).toBeNull();
  });

  it("di serie copre anche il collegamento «Vai all'editor», e lo ridà chiudendo", async () => {
    const skip = document.createElement("a");
    skip.className = "skip-link";
    skip.href = "#panes";
    document.body.prepend(skip);
    try {
      const space = openExportSpace({ doc: "relazione.md", title: "Relazione", render: vi.fn(async () => note(2)), container: app, scheduler: NOW, measure: fakeMeasure, waitMs: 10 });
      expect(skip.inert).toBe(true);
      expect(workspace.inert).toBe(true);
      await settle();
      space.close();
      expect(skip.inert).toBe(false);
      expect(workspace.inert).toBe(false);
    } finally {
      skip.remove();
    }
  });

  it("il Tab non esce sulla barra del titolo: entra da fuori e dall'ultimo torna al primo", async () => {
    const titlebar = document.createElement("button");
    titlebar.textContent = "barra";
    document.body.prepend(titlebar);
    try {
      const { space } = open();
      await settle();
      const root = space.element;
      const inside = focusableElements(root);
      expect(inside.length).toBeGreaterThan(1);
      const tab = (shiftKey = false) => {
        const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
        (document.activeElement ?? document.body).dispatchEvent(event);
        return event.defaultPrevented;
      };
      titlebar.focus();
      expect(tab()).toBe(true);
      expect(document.activeElement).toBe(inside[0]);
      inside[inside.length - 1]!.focus();
      expect(tab()).toBe(true);
      expect(document.activeElement).toBe(inside[0]);
      expect(tab(true)).toBe(true);
      expect(document.activeElement).toBe(inside[inside.length - 1]);
      // In mezzo comanda il browser.
      inside[1]!.focus();
      expect(tab()).toBe(false);
      // Ciò che una superficie sopra ha già deciso resta suo.
      titlebar.focus();
      const taken = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
      taken.preventDefault();
      titlebar.dispatchEvent(taken);
      expect(document.activeElement).toBe(titlebar);
      space.close();
      titlebar.focus();
      expect(tab()).toBe(false);
    } finally {
      titlebar.remove();
    }
  });

  it("lo zoom coi pulsanti esce dalle viste e va a passi di un decimo", async () => {
    const { space } = open();
    await settle();
    const root = space.element;
    const [out] = root.querySelectorAll<HTMLButtonElement>(".export-zoom-button");
    out!.click();
    expect(space.view).toBe("libera");
    expect([...root.querySelectorAll(".export-segment")].every((node) => node.getAttribute("aria-pressed") === "false")).toBe(true);
    expect(root.querySelector(".export-zoom-value")?.textContent).toMatch(/^\d+%$/);
    space.close();
  });

  it("le sezioni si aprono e si chiudono; mentre si trascina il pannello non si ridisegna", async () => {
    const { space } = open();
    await settle();
    const root = space.element;
    const heads = [...root.querySelectorAll<HTMLButtonElement>(".export-section-head")];
    expect(heads).toHaveLength(10);
    const page = root.querySelector<HTMLButtonElement>('[data-section="pagina"] .export-section-head')!;
    expect(page.getAttribute("aria-expanded")).toBe("false");
    expect(page.querySelector(".export-section-summary")?.textContent).toBe("A4 verticale");
    page.click();
    const opened = root.querySelector<HTMLButtonElement>('[data-section="pagina"] .export-section-head')!;
    expect(opened.getAttribute("aria-expanded")).toBe("true");
    expect(root.querySelector('[data-section="pagina"] #export-page-format-A4')?.getAttribute("aria-checked")).toBe("true");

    const base = defaultProfile();
    const landscape = { ...base, pagina: { ...base.pagina, orizzontale: true } };
    space.setProfile(landscape, { live: true });
    // Lo stesso pannello, la stessa testa: le pagine cambiano, il pannello no.
    expect(root.querySelector('[data-section="pagina"] .export-section-head')).toBe(opened);
    expect(opened.querySelector(".export-section-summary")?.textContent).toBe("A4 verticale");
    opened.focus();
    space.setProfile(landscape);
    // A gesto finito il pannello si ridisegna, col fuoco sulla stessa testa.
    const again = root.querySelector<HTMLButtonElement>('[data-section="pagina"] .export-section-head')!;
    expect(again.querySelector(".export-section-summary")?.textContent).toBe("A4 orizzontale");
    expect(document.activeElement).toBe(again);
    expect(root.querySelector(".export-profile-name")?.textContent).toBe("Di serie · modificato");
    space.close();
  });

  it("la sezione chiamata da una pagina lampeggia anche se il pannello si ridisegna a metà", async () => {
    const { space } = open();
    await settle();
    vi.useFakeTimers();
    try {
      const root = space.element;
      space.openSection("pagina");
      expect(root.querySelector('[data-section="pagina"]')?.classList.contains("is-flash")).toBe(true);
      // Un altro ridisegno (i caratteri del vault arrivati): il nodo è nuovo, il lampo resta.
      space.setProfile({ ...defaultProfile() });
      expect(root.querySelector('[data-section="pagina"]')?.classList.contains("is-flash")).toBe(true);
      vi.advanceTimersByTime(900);
      expect(root.querySelector('[data-section="pagina"]')?.classList.contains("is-flash")).toBe(false);
      space.setProfile({ ...defaultProfile() });
      expect(root.querySelector(".is-flash")).toBeNull();
    } finally {
      vi.useRealTimers();
      space.close();
    }
  });

  it("currentTime del lampo e la durata in banda usano Date.now() invece di performance.now()", async () => {
    const previousCssAnimation = (globalThis as { CSSAnimation?: unknown }).CSSAnimation;
    class FakeCssAnimation {
      animationName = "export-flash";
      currentTime: number | null = 0;
      finished = new Promise<void>(() => {});
    }
    Object.defineProperty(globalThis, "CSSAnimation", { configurable: true, writable: true, value: FakeCssAnimation });
    let dateNowValue = 50_000;
    let perfNowValue = 1_000;
    const dateNow = vi.spyOn(Date, "now").mockImplementation(() => dateNowValue);
    const perfNow = vi.spyOn(performance, "now").mockImplementation(() => {
      perfNowValue += 7;
      return perfNowValue;
    });
    // Lo scheduler di serie (`browserScheduler`) con l'ora fissa su Date.now():
    // `performance.now()` avanza ad ogni chiamata ma la banda resta `0 ms`.
    const { space } = open({ scheduler: undefined });
    for (let i = 0; i < 40 && !space.paginator.result?.final; i++) await tick();
    try {
      expect(space.element.querySelector(".export-band-ms")?.textContent).toBe("impaginata in 0 ms");

      const originalGetAnimations = HTMLElement.prototype.getAnimations;
      const animations = new WeakMap<HTMLElement, FakeCssAnimation>();
      const runs: FakeCssAnimation[] = [];
      Object.defineProperty(HTMLElement.prototype, "getAnimations", {
        configurable: true,
        value(this: HTMLElement) {
          if (this.dataset["section"] === "pagina" && this.classList.contains("is-flash")) {
            let anim = animations.get(this);
            if (!anim) {
              anim = new FakeCssAnimation();
              animations.set(this, anim);
              runs.push(anim);
            }
            return [anim];
          }
          return [];
        },
      });
      try {
        space.openSection("pagina");
        expect(runs).toHaveLength(1);
        expect(runs[0]!.currentTime).toBe(0);

        dateNowValue += 250;
        perfNowValue += 999;
        space.setProfile({ ...defaultProfile() });
        expect(runs).toHaveLength(2);
        expect(runs[1]!.currentTime).toBe(250);
      } finally {
        if (originalGetAnimations) Object.defineProperty(HTMLElement.prototype, "getAnimations", { configurable: true, value: originalGetAnimations });
        else Reflect.deleteProperty(HTMLElement.prototype, "getAnimations");
      }
    } finally {
      dateNow.mockRestore();
      perfNow.mockRestore();
      if (previousCssAnimation === undefined) Reflect.deleteProperty(globalThis, "CSSAnimation");
      else Object.defineProperty(globalThis, "CSSAnimation", { configurable: true, writable: true, value: previousCssAnimation });
      space.close();
    }
  });

  it("segue la nota cambiata in un altro riquadro: salva, poi rifà la resa", async () => {
    let tell: ((event: "changed" | "saved") => void) | null = null;
    const save = vi.fn(async () => {});
    const { space, render } = open({
      follow: (changed) => {
        tell = changed;
        return () => {
          tell = null;
        };
      },
      save,
    });
    await settle();
    expect(render).toHaveBeenCalledTimes(1);
    tell!("changed");
    tell!("changed");
    await new Promise((resolve) => setTimeout(resolve, FOLLOW_QUIET_MS + 50));
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledTimes(2);
    space.close();
    expect(tell).toBeNull();
  });

  it("la nota salvata da un altro riquadro mentre il salvataggio dello spazio fallisce si rilegge una volta", async () => {
    let tell!: (event: "changed" | "saved") => void;
    const save = vi.fn(async () => {
      tell("saved");
      throw new Error("conflitto");
    });
    const { space, render } = open({
      follow: (changed) => {
        tell = changed;
        return () => {};
      },
      save,
    });
    await settle();
    tell("changed");
    await new Promise((resolve) => setTimeout(resolve, 2 * FOLLOW_QUIET_MS + 100));
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledTimes(2);
    space.close();
  });

  it("lo stile dei diagrammi rimonta la resa che c'è, senza chiederla al core", async () => {
    const looks: (string | undefined)[][] = [];
    const mount = vi.fn((container: HTMLElement, rendered: RenderedDocument, look: { diagramLook(index: number | null): { style?: string } | null }) => {
      container.innerHTML = `${rendered.html}<figure class="mermaid-diagram"></figure>`;
      looks.push([look.diagramLook(0)?.style, look.diagramLook(1)?.style, look.diagramLook(null)?.style]);
      return { ready: Promise.resolve(), dispose: () => undefined };
    });
    const { space, render } = open({ mount });
    await settle();
    expect(render).toHaveBeenCalledTimes(1);
    expect(looks).toEqual([[undefined, undefined, undefined]]);
    space.setProfile({ ...space.profile, diagrammi: { stile: "aurora", fondo: true } });
    await settle();
    expect(render).toHaveBeenCalledTimes(1);
    expect(looks[looks.length - 1]).toEqual(["aurora", "aurora", "aurora"]);
    // Uno stile a un diagramma solo, poi via di nuovo; un cambio che non
    // tocca i diagrammi non rimonta niente.
    space.setDiagramStyle(1, "blueprint");
    await settle();
    expect(looks[looks.length - 1]).toEqual(["aurora", "blueprint", "aurora"]);
    expect(space.diagramStyles.get(1)).toBe("blueprint");
    const mounts = mount.mock.calls.length;
    space.setProfile({ ...space.profile, frontespizio: { ...space.profile.frontespizio, segnalibri: !space.profile.frontespizio.segnalibri } });
    await settle();
    expect(mount.mock.calls.length).toBe(mounts);
    space.openSection("diagrammi");
    const clear = app.querySelector<HTMLButtonElement>("#export-dg-clear-own");
    expect(clear?.textContent).toBe("Togli lo stile dato a 1");
    clear!.click();
    await settle();
    expect(space.diagramStyles.size).toBe(0);
    expect(looks[looks.length - 1]).toEqual(["aurora", "aurora", "aurora"]);
    expect(render).toHaveBeenCalledTimes(1);
    space.close();
  });

  it("senza diagrammi un colore nuovo non rifà le pagine: cambiano sul posto", async () => {
    const mount = vi.fn((container: HTMLElement, rendered: RenderedDocument) => {
      container.innerHTML = rendered.html;
      return { ready: Promise.resolve(), dispose: () => undefined };
    });
    const { space } = open({ mount });
    await settle();
    const before = space.element.querySelector(".export-page");
    expect(before).not.toBeNull();
    space.setProfile({ ...space.profile, colori: { ...space.profile.colori, testo: "#1f4f8f" } });
    await settle();
    expect(mount).toHaveBeenCalledTimes(1);
    expect(space.element.querySelector(".export-page")).toBe(before);
    space.close();
  });

  it("«Stampa…» manda alla stampa del sistema le stesse pagine, senza zoom", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    const { space } = open();
    await settle();
    const count = space.element.querySelectorAll(".export-slot").length;
    await space.print();
    expect(print).toHaveBeenCalledOnce();
    const host = document.querySelector(".print-host")!;
    expect(host.querySelectorAll(".print-sheet")).toHaveLength(count);
    expect(host.querySelector<HTMLElement>(".print-sheet")!.style.transform).toBe("scale(1)");
    window.dispatchEvent(new Event("afterprint"));
    expect(document.querySelector(".print-host")).toBeNull();
    space.close();
    vi.unstubAllGlobals();
  });

  it("«Esporta» con lo scrittore del PDF consegna le pagine misurate e non apre la stampa (UX-720)", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    let built: PdfToWrite | null = null;
    const savePdf = vi.fn(async (build: (faces: readonly string[]) => Promise<PdfToWrite | null>) => {
      built = await build(["@font-face{font-family:Tema}"]);
      return true;
    });
    const { space } = open({ savePdf });
    await settle();
    const count = space.element.querySelectorAll(".export-slot").length;
    const before = space.element.querySelector(".export-doc")?.children.length;
    space.element.querySelector<HTMLButtonElement>(".export-go")!.click();
    await settle();
    expect(savePdf).toHaveBeenCalledOnce();
    expect(print).not.toHaveBeenCalled();
    expect(built).not.toBeNull();
    const written = built as unknown as PdfToWrite;
    expect(written.pages.pagine).toHaveLength(count);
    expect(written.pages.titolo).toBe("Relazione");
    expect(written).toMatchObject({ images: "full", accessible: true, pdfa: false });
    // I fogli misurati non restano nello spazio.
    expect(space.element.querySelector(".export-doc")?.children.length).toBe(before);
    // Niente avviso dopo il fatto sulla stampa del sistema, né il dialogo prima.
    expect(document.body.textContent).not.toContain("Salva come PDF");
    expect(document.querySelector(".shell-dialog")).toBeNull();
    space.close();
    vi.unstubAllGlobals();
  });

  it("«Esporta» posiziona i blocchi sui fogli montati prima di misurarli per il PDF", async () => {
    const originalOffsetTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetTop");
    Object.defineProperty(HTMLElement.prototype, "offsetTop", {
      configurable: true,
      get(this: HTMLElement) {
        return this.isConnected ? 31 : 0;
      },
    });
    const recorded: { readonly page: number; readonly band: number; readonly transform: string }[] = [];
    const customMeasureSheets: typeof measureSheets = (sheets) => {
      sheets.forEach((sheet, page) => {
        sheet.querySelectorAll<HTMLElement>(".export-fascia-content").forEach((inner, band) => {
          recorded.push({ page, band, transform: inner.style.transform });
        });
      });
      return { facce: [], pagine: sheets.map(() => ({ pezzi: [] })) };
    };
    const savePdf = vi.fn(async (build: (faces: readonly string[]) => Promise<PdfToWrite | null>) => {
      await build([]);
      return true;
    });
    let space: ReturnType<typeof open>["space"] | undefined;
    try {
      ({ space } = open({ savePdf, measureSheets: customMeasureSheets }));
      await settle();
      space.element.querySelector<HTMLButtonElement>(".export-go")!.click();
      await settle();
      expect(savePdf).toHaveBeenCalledOnce();
      expect(recorded.length).toBeGreaterThan(0);
      const resultPages = space.paginator.result?.pagination.pages ?? [];
      const topUnscaled = recorded.filter(({ page, band }) => {
        const placements = (resultPages[page]?.placements ?? []).filter(
          (p) => p.box >= 0 && (p.part === "corpo" || p.part === "intestazione"),
        );
        const placement = placements[band];
        return placement !== undefined && placement.from === 0 && placement.scale === 1;
      });
      expect(topUnscaled.length).toBeGreaterThan(0);
      for (const entry of topUnscaled) {
        expect(entry.transform).toBe("translateY(-31px) scale(1)");
      }
    } finally {
      space?.close();
      if (originalOffsetTop) Object.defineProperty(HTMLElement.prototype, "offsetTop", originalOffsetTop);
      else Reflect.deleteProperty(HTMLElement.prototype, "offsetTop");
    }
  });

  it("«Esporta» senza lo scrittore del PDF dice prima che si apre la stampa, e si può rinunciare (UX-720)", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    const { space } = open({ savePdf: async () => false });
    await settle();
    const go = space.element.querySelector<HTMLButtonElement>(".export-go")!;
    go.click();
    await settle();
    const dialog = document.querySelector<HTMLElement>(".shell-dialog")!;
    expect(dialog.textContent).toContain("Salva come PDF");
    expect(print, "la stampa aspetta la risposta").not.toHaveBeenCalled();
    [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Annulla")!.click();
    await settle();
    expect(print).not.toHaveBeenCalled();
    go.click();
    await settle();
    document.querySelector<HTMLButtonElement>(".shell-dialog button.primary")!.click();
    await settle();
    expect(print).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event("afterprint"));
    space.close();
    vi.unstubAllGlobals();
  });

  it("«Stampa…» senza nessuna stampante: lo dice, non lascia pagine dietro e lo spazio resta", async () => {
    // Il sistema senza stampanti: la stampa del sistema rifiuta.
    vi.stubGlobal("print", vi.fn(() => {
      throw new Error("nessuna stampante");
    }));
    const { space } = open();
    await settle();
    await space.print();
    expect(document.querySelector(".print-host")).toBeNull();
    expect(document.body.textContent).toContain("nessuna stampante");
    expect(space.element.isConnected).toBe(true);
    space.close();
    vi.unstubAllGlobals();
  });

  it("una nota vuota fa una pagina, col solo titolo", async () => {
    const { space } = open({ render: vi.fn(async () => note(0)) });
    await settle();
    expect(space.element.querySelectorAll(".export-slot")).toHaveLength(1);
    expect(space.element.querySelector(".export-band-pages")?.textContent).toBe("1 pagina");
    space.close();
  });

  it("una resa che non arriva lo dice nella banda e in un avviso", async () => {
    const { space } = open({ render: vi.fn(async () => Promise.reject(new Error("niente"))) });
    await settle();
    expect(space.element.querySelector(".export-band-info")?.textContent).toBe("Le pagine non sono pronte");
    space.close();
  });

  /// Promessa che risponde quando lo decide il test.
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  /// Tiene in coda le fette dell'impaginatore finché il test non le fa girare.
  function queuedScheduler() {
    const tasks: (() => void)[] = [];
    const push = (task: () => void) => {
      let alive = true;
      tasks.push(() => {
        if (alive) task();
      });
      return () => {
        alive = false;
      };
    };
    const scheduler: Scheduler = { now: () => 0, soon: push, idle: push };
    const flush = () => {
      while (tasks.length > 0) tasks.shift()!();
    };
    return { scheduler, flush };
  }

  function controllableProfiles(shelf: ProfileShelf) {
    const saves: { readonly id: string | null; readonly profile: ExportProfile; readonly gate: ReturnType<typeof deferred<string>> }[] = [];
    const renames: { readonly id: string; readonly name: string; readonly gate: ReturnType<typeof deferred<void>> }[] = [];
    const store: ProfileStore = {
      list: vi.fn(async () => shelf),
      save: vi.fn((id, profile) => {
        const gate = deferred<string>();
        saves.push({ id, profile, gate });
        return gate.promise;
      }),
      copy: vi.fn(async () => "copia"),
      rename: vi.fn((id, name) => {
        const gate = deferred<void>();
        renames.push({ id, name, gate });
        return gate.promise;
      }),
      setDefault: vi.fn(async () => {}),
    };
    return { store, saves, renames };
  }

  async function pickProfileMenu(space: ReturnType<typeof open>["space"], label: string): Promise<void> {
    space.element.querySelector<HTMLButtonElement>(".export-profile")!.click();
    await settle();
    const menu = document.getElementById("context-menu");
    const item = [...(menu?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? [])].find(
      (entry) => entry.querySelector(".menu-label")?.textContent === label,
    );
    expect(item, `voce del menu «${label}»`).toBeDefined();
    item!.click();
  }

  it("un salvataggio di A che finisce dopo aver scelto B non cambia B né lo sovrascrive", async () => {
    const profileA: ExportProfile = { ...defaultProfile(), nome: "Profilo A", tema: "relazione" };
    const profileB: ExportProfile = { ...defaultProfile(), nome: "Profilo B", tema: "classico" };
    const shelf: ProfileShelf = {
      profiles: [
        { id: "a", name: "Profilo A", profile: profileA, future: false },
        { id: "b", name: "Profilo B", profile: profileB, future: false },
      ],
      vaultDefault: null,
      typeDefault: null,
      noteType: null,
      effective: "a",
    };
    const { store, saves } = controllableProfiles(shelf);
    const { space } = open({ profile: profileA, profileId: "a", profiles: store });
    await settle();

    // Modifica A e avvia «Salva in «Profilo A»», tenendo il salvataggio in sospeso.
    space.setProfile({ ...space.profile, pagina: { ...space.profile.pagina, orizzontale: true } });
    await pickProfileMenu(space, "Salva in «Profilo A»");
    expect(saves).toHaveLength(1);
    expect(saves[0]!.id).toBe("a");

    // Intanto sceglie B dal menu, poi il salvataggio di A finisce.
    await pickProfileMenu(space, "Profilo B");
    saves[0]!.gate.resolve("a");
    await settle();

    expect(space.profile).toEqual(profileB);
    expect(space.element.querySelector(".export-profile-name")?.textContent).toBe("Profilo B");

    // Un successivo salvataggio di B scrive con l'id e le scelte di B.
    const modifiedB: ExportProfile = { ...space.profile, tema: "essenziale" };
    space.setProfile(modifiedB);
    await pickProfileMenu(space, "Salva in «Profilo B»");
    expect(saves).toHaveLength(2);
    expect(saves[1]!.id).toBe("b");
    expect(saves[1]!.profile).toEqual(modifiedB);
    saves[1]!.gate.resolve("b");
    await settle();
    space.close();
  });

  it("cambiare profilo con regolazioni non salvate lo dice, e «Annulla» le ridà col profilo di prima", async () => {
    const profileA: ExportProfile = { ...defaultProfile(), nome: "Profilo A", tema: "relazione" };
    const profileB: ExportProfile = { ...defaultProfile(), nome: "Profilo B", tema: "classico" };
    const shelf: ProfileShelf = {
      profiles: [
        { id: "a", name: "Profilo A", profile: profileA, future: false },
        { id: "b", name: "Profilo B", profile: profileB, future: false },
      ],
      vaultDefault: null,
      typeDefault: null,
      noteType: null,
      effective: "a",
    };
    const { store, saves } = controllableProfiles(shelf);
    const { space } = open({ profile: profileA, profileId: "a", profiles: store });
    await settle();
    const name = () => space.element.querySelector(".export-profile-name")?.textContent;
    const undo = (of: string) =>
      [...document.querySelectorAll<HTMLElement>("#toasts .toast")].find((toast) => toast.textContent?.includes(t("pdf_export.profiles.dropped", { name: of })))?.querySelector<HTMLButtonElement>(".toast-action");

    // Senza regolazioni non c'è niente da dire.
    await pickProfileMenu(space, "Profilo B");
    await pickProfileMenu(space, "Profilo A");
    expect(undo("Profilo A") ?? undo("Profilo B")).toBeUndefined();

    const changed: ExportProfile = { ...space.profile, pagina: { ...space.profile.pagina, orizzontale: true } };
    space.setProfile(changed);
    await pickProfileMenu(space, "Profilo B");
    expect(space.profile).toEqual(profileB);
    // Anche le regolazioni fatte sul profilo nuovo, annullando, si possono riavere.
    space.setProfile({ ...space.profile, tema: "essenziale" });
    undo("Profilo A")!.click();
    expect(space.profile).toEqual(changed);
    expect(name()).toBe("Profilo A · modificato");
    expect(undo("Profilo B")).toBeDefined();

    // Il profilo di prima è di nuovo quello che si salva.
    await pickProfileMenu(space, "Salva in «Profilo A»");
    expect(saves[0]!.id).toBe("a");
    space.close();
    expect(undo("Profilo B")).toBeUndefined();
  });

  it("una regolazione fatta mentre un salvataggio è in corso non va persa alla sua fine", async () => {
    const profileA: ExportProfile = { ...defaultProfile(), nome: "Profilo A", tema: "relazione" };
    const shelf: ProfileShelf = {
      profiles: [{ id: "a", name: "Profilo A", profile: profileA, future: false }],
      vaultDefault: null,
      typeDefault: null,
      noteType: null,
      effective: "a",
    };
    const { store, saves } = controllableProfiles(shelf);
    const { space } = open({ profile: profileA, profileId: "a", profiles: store });
    await settle();

    space.setProfile({ ...space.profile, pagina: { ...space.profile.pagina, orizzontale: true } });
    await pickProfileMenu(space, "Salva in «Profilo A»");
    expect(saves).toHaveLength(1);

    // Regolazione fatta mentre il salvataggio è ancora aperto.
    space.setProfile({ ...space.profile, tema: "essenziale" });
    saves[0]!.gate.resolve("a");
    await settle();

    expect(space.profile.tema).toBe("essenziale");
    expect(space.profile.pagina.orizzontale).toBe(true);
    expect(space.element.querySelector(".export-profile-name")?.textContent).toBe("Profilo A · modificato");
    space.close();
  });

  it("un salvataggio finito mentre si scrive il nome nuovo resta: «Torna al profilo com'era» non lo toglie", async () => {
    const profileA: ExportProfile = { ...defaultProfile(), nome: "Profilo A", tema: "relazione" };
    const shelf: ProfileShelf = {
      profiles: [{ id: "a", name: "Profilo A", profile: profileA, future: false }],
      vaultDefault: null,
      typeDefault: null,
      noteType: null,
      effective: "a",
    };
    const name = () => space.element.querySelector(".export-profile-name")?.textContent;
    const { store, saves, renames } = controllableProfiles(shelf);
    const { space } = open({ profile: profileA, profileId: "a", profiles: store });
    await settle();
    const rename = async (to: string) => {
      await pickProfileMenu(space, t("pdf_export.profiles.rename"));
      await settle();
      const field = document.querySelector<HTMLInputElement>("[role=dialog] input, dialog input, .prompt-dialog input")!;
      field.value = to;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      return () => field.form!.requestSubmit();
    };

    // Il salvataggio finisce mentre la domanda del nome è aperta.
    space.setProfile({ ...space.profile, tema: "essenziale" });
    await pickProfileMenu(space, "Salva in «Profilo A»");
    const confirm = await rename("Tesi");
    saves[0]!.gate.resolve("a");
    await settle();
    confirm();
    await settle();
    renames[0]!.gate.resolve();
    await settle();
    expect(name()).toBe("Tesi");
    space.setProfile({ ...space.profile, tema: "classico" });
    await pickProfileMenu(space, t("pdf_export.profiles.revert"));
    expect([space.profile.tema, space.profile.nome]).toEqual(["essenziale", "Tesi"]);

    // E uno che finisce dopo il nome nuovo non rimette quello di prima.
    vi.mocked(store.list).mockResolvedValue({ ...shelf, profiles: [{ id: "a", name: "Tesi", profile: space.profile, future: false }] });
    space.setProfile({ ...space.profile, tema: "classico" });
    await pickProfileMenu(space, "Salva in «Tesi»");
    (await rename("Tesi finale"))();
    await settle();
    renames[1]!.gate.resolve();
    await settle();
    saves[1]!.gate.resolve("a");
    await settle();
    expect(name()).toBe("Tesi finale");
    expect(space.profile.tema).toBe("classico");
    space.close();
  });

  it("dopo una resa fallita, «Stampa…» durante la resa nuova la aspetta", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    const next = deferred<RenderedDocument>();
    let asked = 0;
    let follow!: (event: "changed" | "saved") => void;
    const render = vi.fn(() => (asked++ === 0 ? Promise.reject(new Error("niente")) : next.promise));
    const { space } = open({ render, follow: (changed) => ((follow = changed), () => {}) });
    try {
      await settle();
      follow("changed");
      await new Promise((resolve) => setTimeout(resolve, FOLLOW_QUIET_MS + 50));
      await settle();
      expect(asked).toBe(2);
      const printing = space.print();
      await settle();
      expect(print).not.toHaveBeenCalled();
      next.resolve(note(8));
      await settle();
      await printing;
      expect(print).toHaveBeenCalledTimes(1);
    } finally {
      space.close();
      vi.unstubAllGlobals();
    }
  });

  it("«Stampa…» subito dopo un cambio di margini aspetta i fogli del nuovo layout", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    const { scheduler, flush } = queuedScheduler();
    const { space } = open({ scheduler });
    try {
      await settle();
      flush();
      expect(space.paginator.result?.final).toBe(true);
      const before = space.paginator.result!.pagination.pages.length;

      space.setProfile({
        ...space.profile,
        pagina: { ...space.profile.pagina, margini: { sopra: 70, destra: 22, sotto: 70, sinistra: 22 } },
      });
      const printing = space.print();
      await settle();
      expect(print).not.toHaveBeenCalled();

      flush();
      await printing;
      expect(print).toHaveBeenCalledOnce();
      const after = space.paginator.result!.pagination.pages.length;
      expect(after).toBeGreaterThan(before);
      expect(document.querySelectorAll(".print-host .print-sheet")).toHaveLength(after);
      window.dispatchEvent(new Event("afterprint"));
    } finally {
      space.close();
      vi.unstubAllGlobals();
    }
  });

  it("«Stampa…» aspetta ciò che il Contenuto ha chiesto e non è ancora arrivato", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    let arrive: (entries: { key: string; value: unknown }[]) => void = () => {};
    const entries = new Promise<{ key: string; value: unknown }[]>((resolve) => {
      arrive = resolve;
    });
    const { space } = open({ properties: () => entries });
    try {
      space.setProfile({ ...space.profile, contenuto: { ...space.profile.contenuto, proprieta: "tutte" } });
      await settle();
      expect(space.paginator.result?.final).toBe(true);
      const printing = space.print();
      await settle();
      expect(print).not.toHaveBeenCalled();
      expect(space.element.querySelector(".export-band-info")?.textContent).toBe(t("pdf_export.band.waiting"));
      arrive([{ key: "stato", value: "bozza" }]);
      await printing;
      expect(print).toHaveBeenCalledOnce();
      expect(document.querySelector(".print-host")?.textContent).toContain("bozza");
      window.dispatchEvent(new Event("afterprint"));
    } finally {
      space.close();
      vi.unstubAllGlobals();
    }
  });

  it("chiudere lo spazio mentre si aspetta il Contenuto conclude «Stampa…» senza stampare", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    const { space } = open({ properties: () => new Promise(() => {}) });
    try {
      await settle();
      const printing = space.print();
      await settle();
      space.close();
      await printing;
      expect(print).not.toHaveBeenCalled();
    } finally {
      space.close();
      vi.unstubAllGlobals();
    }
  });

  it("chiudere lo spazio mentre «Stampa…» aspetta conclude la promessa senza stampare", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    const { scheduler } = queuedScheduler();
    const { space } = open({ scheduler });
    try {
      await settle();
      const printing = space.print();
      await tick();
      expect(print).not.toHaveBeenCalled();
      space.close();
      await printing;
      expect(print).not.toHaveBeenCalled();
    } finally {
      space.close();
      vi.unstubAllGlobals();
    }
  });

  it("se la resa fallisce, «Stampa…» finisce subito senza stampare", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    const { space } = open({ render: vi.fn(async () => Promise.reject(new Error("niente"))) });
    try {
      await settle();
      await space.print();
      expect(print).not.toHaveBeenCalled();
    } finally {
      space.close();
      vi.unstubAllGlobals();
    }
  });
});

describe("il clic sulla pagina (T76)", () => {
  /// La resa per la stampa del core: ogni paragrafo con la sua posizione.
  const source = (paragraphs: number) =>
    ({ html: Array.from({ length: paragraphs }, (_, i) => `<p data-fub-source-start="${i * 20}" data-fub-source-end="${i * 20 + 12}">Paragrafo ${i + 1}</p>`).join(""), parts: [] }) as unknown as RenderedDocument;
  const measure = (page: HTMLElement): BlockSource => {
    const blocks = printBlocks(page);
    return {
      count: blocks.length,
      measure(index) {
        const top = index * 230;
        return { box: { kind: "paragraph", id: blockId(blocks[index]!, index), lines: Array.from({ length: 10 }, () => 22) }, top, bottom: top + 220, exact: true };
      },
    };
  };
  const menuItem = (label: string) => [...document.querySelectorAll<HTMLElement>("[role^=menuitem]")].find((entry) => entry.textContent?.includes(label));

  it("lascia fuori un blocco dalle pagine e la sezione Contenuto lo rimette", async () => {
    const note: ExportNote = { shown: () => "", current: () => "", readOnly: () => null, write: () => true, reveal: () => {} };
    const { space } = open({ render: vi.fn(async () => source(4)), measure, note });
    await settle();
    const band = [...space.element.querySelectorAll<HTMLElement>(".export-fascia")].find((entry) => entry.textContent?.includes("Paragrafo 2"))!;
    expect(band.dataset["block"]).toBe("src:20");
    band.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 10, clientY: 10, detail: 1 }));
    expect(band.classList.contains("is-selected")).toBe(true);
    menuItem("Lascia fuori dal PDF")!.click();
    await settle();
    expect(space.element.querySelector(".export-page")?.textContent).not.toContain("Paragrafo 2");
    expect(space.element.querySelector('[data-section="contenuto"] .export-section-summary')?.textContent).toBe("1 blocco lasciato fuori");
    space.openSection("contenuto");
    space.element.querySelector<HTMLButtonElement>("#export-block-restore-all")!.click();
    await settle();
    expect(space.element.querySelector(".export-page")?.textContent).toContain("Paragrafo 2");
    space.close();
  });

  const at = (from: number) => `data-fub-source-start="${from}" data-fub-source-end="${from + 12}"`;

  // Il numero della voce, quello del commento e quelli delle righe li mette lo
  // spazio: il blocco lasciato fuori si ritrova anche nella resa senza di loro.
  it.each([
    ["una voce numerata", `<ol><li><p ${at(0)}>Prima voce</p></li><li><p ${at(20)}>Seconda voce</p></li></ol>`, "Seconda voce", {}],
    ["un paragrafo commentato", `<p ${at(0)}>Intro</p><p ${at(20)}>Testo<template class="comment-note" data-author="Anna">Vero?</template> commentato</p>`, "commentato", { commenti: "margine" }],
    ["un codice numerato", `<p ${at(0)}>Intro</p><pre ${at(20)}><code>let a\nlet b</code></pre>`, "let b", { codice_numerato: true }],
  ] as const)("lascia fuori %s", async (_name, html, text, contenuto) => {
    const note: ExportNote = { shown: () => "", current: () => "", readOnly: () => null, write: () => true, reveal: () => {} };
    const base = defaultProfile();
    const { space } = open({ render: vi.fn(async () => ({ html, parts: [] }) as unknown as RenderedDocument), measure, note, profile: { ...base, contenuto: { ...base.contenuto, ...contenuto } } });
    await settle();
    const shown = () => [...space.element.querySelectorAll<HTMLElement>(".export-fascia")].find((entry) => entry.textContent?.includes(text));
    expect(shown()).toBeDefined();
    shown()!.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 10, clientY: 10, detail: 1 }));
    menuItem("Lascia fuori dal PDF")!.click();
    await settle();
    expect(shown()).toBeUndefined();
    expect(space.element.querySelector('[data-section="contenuto"] .export-section-summary')?.textContent).toBe("1 blocco lasciato fuori");
    space.close();
  });

  it("il menu si apre anche dopo un blocco aggiunto dal Contenuto", async () => {
    const note: ExportNote = { shown: () => "", current: () => "", readOnly: () => null, write: () => true, reveal: () => {} };
    const base = defaultProfile();
    const { space } = open({
      render: vi.fn(async () => ({ html: "<p>Uno</p><p>Due</p>", parts: [] }) as unknown as RenderedDocument),
      measure,
      note,
      properties: async () => [{ key: "stato", value: "bozza" }],
      profile: { ...base, contenuto: { ...base.contenuto, proprieta: "tutte" } },
    });
    await settle();
    const band = [...space.element.querySelectorAll<HTMLElement>(".export-fascia")].find((entry) => entry.textContent?.includes("Due"))!;
    expect(space.element.querySelector(".export-page")?.textContent).toContain("bozza");
    band.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 10, clientY: 10, detail: 1 }));
    expect(menuItem("Regola: ")).toBeDefined();
    space.close();
  });
});

it("la banda non conta i segnalibri che un intervallo di pagine lascia fuori dal PDF", async () => {
  const heading = (page: HTMLElement): BlockSource => {
    const blocks = printBlocks(page);
    return {
      count: blocks.length,
      measure: (index) => ({ box: { kind: "heading", id: blockId(blocks[index]!, index), level: 1, height: 600 }, top: index * 600, bottom: index * 600 + 600, exact: true }),
    };
  };
  const base = defaultProfile();
  const profile = { ...base, frontespizio: { ...base.frontespizio, segnalibri: true } };
  const { space } = open({ render: vi.fn(async () => ({ html: "<h1>Uno</h1><h1>Due</h1>", parts: [] }) as unknown as RenderedDocument), measure: heading, profile });
  await settle();
  const facts = () => space.element.querySelector(".export-band")!.textContent!;
  expect(facts()).toContain("3 segnalibri");
  space.setProfile({ ...profile, uscita: { ...profile.uscita, pagine: "1" } });
  await settle();
  expect(facts()).toContain("0 segnalibri");
  space.setProfile({ ...profile, uscita: { ...profile.uscita, pagine: "1-99" } });
  await settle();
  expect(facts()).toContain("3 segnalibri");
  space.close();
});
