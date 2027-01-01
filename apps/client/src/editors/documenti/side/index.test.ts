// @vitest-environment happy-dom
// La parte «side» col motore finto (Piano 7 T29): le schede offerte alla
// shell, le letture, le azioni e chi firma.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const host = vi.hoisted(() => ({
  settings: vi.fn(),
  setSetting: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("../../../host/query", () => ({ settings: host.settings }));
vi.mock("../../../host/ipc", () => ({ api: { setSetting: host.setSetting } }));
const events = vi.hoisted(() => new Set<(event: { key: string }) => void>());
vi.mock("../../../state/kernel", () => ({
  onEvent: (_kind: string, run: (event: { key: string }) => void) => {
    events.add(run);
    return () => events.delete(run);
  },
}));
vi.mock("../../../ui/notify", () => ({ notify: host.notify, showBesideField: () => {} }));

import { DEFAULT_TABS } from "../../../ui/margin/model";
import { officePopNow, officePopOff } from "../../../kit/office-bar/popover";
import { createPartContext, type DxCommandExtra, type DxSought, type DxStateValue, type PartContextDeps } from "../context";
import { DocCommandSkipped } from "../engine/client";
import type { DocPos, DocSelection } from "../engine/protocol";
import { forgetDocSigner } from "./author";
import { DX_SIDE_PANELS, mount } from "./index";
import { docSideText } from "./strings";
import { commitFields, fieldsHold } from "../../../state/open-fields";

const emitSetting = (key: string): void => {
  for (const run of [...events]) run({ key });
};

const INITIAL: DxStateValue = {
  mode: "pagina",
  look: null,
  readonly: false,
  broken: false,
  tab: null,
  hf: false,
  tool: null,
  dock: null,
  zoom: 1,
  zoomShown: 1,
  ink: "light",
  selectedObject: null,
  chosen: null,
};

const at = (off: number): DocPos => ({ story: "body", path: [0], off });

interface Fake {
  changes: unknown[];
  comments: unknown[];
  info: Record<string, unknown>;
  queries: string[];
  cmds: { command: string; params: unknown; selection: DocSelection | null }[];
  listeners: Set<(opened: boolean) => void>;
  failQuery: boolean;
  /** I comandi prima di quelli del pannello non sono finiti; `turn` quando lo sono. */
  busy: boolean;
  turn: Promise<void>;
}

function setup(state: Partial<DxStateValue> = {}) {
  const fake: Fake = {
    changes: [
      { kind: "delete", start: at(4), end: at(9), text: "rosso", author: "Anna", date: null },
      { kind: "insert", start: at(9), end: at(12), text: "blu", author: "Anna", date: null },
    ],
    comments: [
      { id: 7, author: "Bruno", date: null, resolved: false, parent: null, text: "Rivedere", anchor: at(2) },
      { id: 8, author: "Anna", date: null, resolved: false, parent: 7, text: "Fatto", anchor: null },
    ],
    info: { pages: 2, words: 300, paragraphs: 9, trackChanges: false, properties: { title: "Comunicato", creator: "Anna" } },
    queries: [],
    cmds: [],
    listeners: new Set(),
    failQuery: false,
    busy: false,
    turn: Promise.resolve(),
  };
  let selection: DocSelection | null = null;
  // La fila della superficie: un comando alla volta, e le scelte al loro posto.
  let line: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  const inLine = <T>(run: () => Promise<T>): Promise<T> => {
    waiting += 1;
    const next = line.then(run);
    line = next.catch(() => {}).then(() => void (waiting -= 1));
    return next;
  };
  const timers: (() => void)[] = [];
  const el = (cls: string): HTMLElement => {
    const made = document.createElement("div");
    made.className = cls;
    document.body.append(made);
    return made;
  };
  const layers = { content: el("dx-over"), marks: el("dx-marks"), stage: el("dx-stage"), ime: document.body.appendChild(document.createElement("textarea")) };
  const scroller = el("dx-scroll");
  let view = { u: 2, tops: [0, 800], widths: [600, 600], heights: [780, 780] };
  const watchers = new Set<() => void>();
  const moved = () => {
    for (const watcher of [...watchers]) watcher();
  };
  const shell = { requestMode: vi.fn(), requestLook: vi.fn(), showPanel: vi.fn() };
  const deps: PartContextDeps = {
    doc: {
      busy: () => fake.busy,
      cmd: vi.fn((command: string, params?: unknown, extra?: DxCommandExtra) => inLine(async () => {
        await fake.turn;
        if (extra?.onlyIf && !(await extra.onlyIf)) throw new DocCommandSkipped("prima");
        const chosen = typeof extra?.selection === "function" ? await extra.selection() : extra?.selection;
        if (chosen === null) throw new DocCommandSkipped("spostata");
        if (chosen) selection = chosen;
        fake.cmds.push({ command, params, selection });
        return { changed: true, selection, result: command === "review.newComment" ? { id: 9 } : null } as never;
      })),
      state: vi.fn(async () => void (await Promise.all([fake.turn, line]))),
      caret: vi.fn(async (of?: DocSelection) => ({ caret: null, rects: of ? [{ page: 0, x: 1, y: 2, w: 3, h: 4 }] : [], selection: of ?? selection })),
      query: vi.fn(async (command: string, params?: unknown) => {
        fake.queries.push(command);
        if (command === "file.setAuthor") {
          fake.cmds.push({ command, params, selection: null });
          return null;
        }
        if (fake.failQuery) throw new Error("non aperto");
        if (command === "review.changes") return fake.changes;
        if (command === "review.comments") return fake.comments;
        return fake.info;
      }),
      subscribe(listener: (opened: boolean) => void) {
        fake.listeners.add(listener);
        return () => fake.listeners.delete(listener);
      },
    } as unknown as PartContextDeps["doc"],
    file: {} as PartContextDeps["file"],
    pane: {
      selection: () => selection,
      setSelection: (next: DocSelection | null | ((now: DocSelection | null) => DocSelection | null)) => {
        const set = () => {
          selection = typeof next === "function" ? next(selection) : next;
          moved();
        };
        if (waiting === 0) set();
        else void inLine(async () => set());
      },
      seek: async (find: () => Promise<DxSought | null>) => {
        await fake.turn;
        const found = await find();
        if (found) selection = found.selection;
        return found !== null;
      },
      view: () => view,
      scroller,
      subscribe(watcher: () => void) {
        watchers.add(watcher);
        return () => watchers.delete(watcher);
      },
    } as unknown as PartContextDeps["pane"],
    painter: {} as PartContextDeps["painter"],
    layers: layers as unknown as PartContextDeps["layers"],
    shell,
    initial: { ...INITIAL, ...state },
    dev: true,
  };
  const handle = createPartContext(deps);
  const failures = handle.mountParts([{ name: "side", mount: (ctx) => mount(ctx, { later: (run) => (timers.push(run), () => {}) }) }]);
  expect(failures).toEqual([]);
  const panel = (id: string) => handle.offers.panels().find((item) => item.id === id)!;
  const open = (id: string) => {
    const el = document.createElement("div");
    document.body.append(el);
    const off = panel(id).mount(el);
    return { el, off };
  };
  /** Le letture in volo finiscono. */
  const settle = async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const fire = (opened: boolean) => {
    for (const listener of [...fake.listeners]) listener(opened);
  };
  const tick = async () => {
    while (timers.length) timers.shift()!();
    await settle();
  };
  /** La carta si impagina di nuovo, o cambia scala. */
  const lay = (next: Partial<typeof view>) => {
    view = { ...view, ...next };
    moved();
  };
  return { layers, lay, fake, handle, shell, open, settle, fire, tick, timers, context: handle.context };
}

beforeEach(() => {
  host.settings.mockResolvedValue([
    { spec: { key: "profile.name" }, value: "Carla Rossi" },
    { spec: { key: "comments.author" }, value: "nome" },
  ]);
  host.setSetting.mockResolvedValue(undefined);
});

afterEach(() => {
  officePopOff();
  forgetDocSigner();
  document.body.textContent = "";
  vi.clearAllMocks();
});

describe("editors/documenti/side (Piano 7 T29)", () => {
  it("offre le tre schede che la colonna dei documenti aspetta", () => {
    const { handle } = setup();
    const offered = handle.offers.panels().map((panel) => [panel.id, panel.icon]);
    expect(offered).toEqual([
      [DX_SIDE_PANELS.revisions, "compare"],
      [DX_SIDE_PANELS.comments, "comment"],
      [DX_SIDE_PANELS.properties, "properties"],
    ]);
    const docx = DEFAULT_TABS.filter((tab) => tab.group === "docx").flatMap((tab) => tab.boxes.map((box) => box.view));
    expect([...docx].sort()).toEqual(Object.values(DX_SIDE_PANELS).sort());
    handle.close();
    expect(handle.offers.panels()).toEqual([]);
  });

  it("legge dal motore quando una scheda si apre; senza schede un cambio rilegge solo i commenti, in Lettura niente", async () => {
    const { fake, open, settle, fire, tick, timers, context } = setup();
    // Nessuno guarda: un cambio legge i commenti, per le bolle.
    fire(false);
    await tick();
    expect(fake.queries).toEqual(["review.comments"]);
    context.state.set({ mode: "lettura" });
    fire(false);
    expect(timers).toHaveLength(0);
    context.state.set({ mode: "pagina" });
    await tick();
    const { el, off } = open(DX_SIDE_PANELS.revisions);
    expect(el.querySelector(".dx-side")?.getAttribute("aria-busy")).toBe("true");
    await settle();
    expect(el.querySelector(".dx-side")?.hasAttribute("aria-busy")).toBe(false);
    expect(el.querySelectorAll("[data-dx-rev]")).toHaveLength(1);
    expect(el.textContent).toContain("rosso");
    expect(el.textContent).toContain("blu");
    const reads = fake.queries.filter((q) => q === "review.changes").length;
    // Una raffica di cambi è una lettura sola.
    fire(false);
    fire(false);
    expect(timers).toHaveLength(1);
    fake.changes = [];
    await tick();
    expect(fake.queries.filter((q) => q === "review.changes").length).toBe(reads + 1);
    expect(el.textContent).not.toContain("rosso");
    off();
    fire(false);
    await tick();
    expect(fake.queries.filter((q) => q === "review.changes").length).toBe(reads + 1);
  });

  it("accettare una revisione la seleziona e la accetta; tutte insieme con un comando", async () => {
    const { fake, open, settle } = setup();
    const { el } = open(DX_SIDE_PANELS.revisions);
    await settle();
    const accept = el.querySelector<HTMLButtonElement>("[data-dx-acc]");
    expect(accept).not.toBeNull();
    accept!.click();
    await settle();
    expect(fake.cmds[fake.cmds.length - 1]).toMatchObject({ command: "review.accept", selection: { anchor: at(4), focus: at(12) } });
  });

  it("accettare copre col velo ciò che va via; un secondo clic non conta, un documento cambiato nel mezzo ferma tutto", async () => {
    const { fake, open, settle, fire, layers } = setup();
    const { el } = open(DX_SIDE_PANELS.revisions);
    await settle();
    const accepted = () => fake.cmds.filter((c) => c.command === "review.accept").length;
    const accept = el.querySelector<HTMLButtonElement>("[data-dx-acc]")!;
    accept.click();
    accept.click();
    await settle();
    expect(accepted()).toBe(1);
    // Il velo se ne va col testo.
    expect(layers.content.querySelector(".dx-veil")).toBeNull();

    el.querySelector<HTMLButtonElement>("[data-dx-acc]")!.click();
    fire(false);
    await settle();
    expect(accepted()).toBe(1);
    expect(layers.content.querySelector(".dx-veil")).toBeNull();
  });

  it("con delle lettere in fila la revisione si ritrova al turno; se non è certa non si accetta niente", async () => {
    const { fake, open, settle, layers, context } = setup();
    const { el } = open(DX_SIDE_PANELS.revisions);
    await settle();
    const accept = () => el.querySelector<HTMLButtonElement>("[data-dx-acc]")!.click();
    const queued = (then: () => void): (() => void) => {
      let run = (): void => {};
      fake.busy = true;
      fake.turn = new Promise((resolve) => {
        run = () => {
          then();
          fake.busy = false;
          resolve();
        };
      });
      return run;
    };
    // Tre lettere scritte prima della parola cambiata.
    const moved = [
      { kind: "delete", start: at(7), end: at(12), text: "rosso", author: "Anna", date: null },
      { kind: "insert", start: at(12), end: at(15), text: "blu", author: "Anna", date: null },
    ];
    let go = queued(() => (fake.changes = moved));
    accept();
    expect(layers.content.querySelector(".dx-veil")).toBeNull();
    go();
    await settle();
    await settle();
    expect(fake.cmds.slice(-1)[0]).toMatchObject({ command: "review.accept", selection: { anchor: at(7), focus: at(15) } });

    // Anche andarci con un clic.
    go = queued(() => {});
    el.querySelector<HTMLElement>("[data-dx-rev]")!.click();
    go();
    await settle();
    expect(context.pane.selection()).toEqual({ anchor: at(7), focus: at(15) });

    const before = fake.cmds.length;
    go = queued(() => (fake.changes = [...moved, { ...moved[0], start: at(20), end: at(25) }, { ...moved[1], start: at(25), end: at(28) }]));
    accept();
    go();
    await settle();
    await settle();
    expect(fake.cmds).toHaveLength(before);
    expect(host.notify).toHaveBeenCalledWith(docSideText("moved"));
  });

  it("in sola lettura le schede non hanno azioni", async () => {
    const { open, settle, context } = setup({ readonly: true });
    const { el } = open(DX_SIDE_PANELS.revisions);
    await settle();
    expect(el.querySelector("[data-dx-rev]")).not.toBeNull();
    expect(el.querySelector("[data-dx-acc]")).toBeNull();
    context.state.set({ readonly: false });
    expect(el.querySelector("[data-dx-acc]")).not.toBeNull();
  });

  it("all'apertura il motore riceve il nome del profilo; una risposta lo ridice prima", async () => {
    const { fake, open, settle, fire } = setup();
    fire(true);
    await settle();
    expect(fake.cmds.find((c) => c.command === "file.setAuthor")?.params).toEqual({ name: "Carla Rossi" });
    const { el } = open(DX_SIDE_PANELS.comments);
    await settle();
    expect(el.querySelectorAll("[data-dx-cm]")).toHaveLength(1);
    el.querySelector<HTMLElement>('[data-dx-cm="7"]')!.click();
    await settle();
    const pop = officePopNow()!;
    expect(pop).not.toBeNull();
    expect(pop.textContent).toContain("Fatto");
    // Il nome c'è: il filo non lo chiede.
    expect(pop.querySelector('input[data-x="name"]')).toBeNull();
    expect(el.querySelector('[data-dx-cm="7"]')!.getAttribute("aria-current")).toBe("true");
    host.settings.mockResolvedValue([{ spec: { key: "profile.name" }, value: "Carla Rossi" }, { spec: { key: "comments.author" }, value: "iniziali" }]);
    pop.querySelector("textarea")!.value = "D'accordo";
    pop.querySelector<HTMLButtonElement>('[data-x="re"]')!.click();
    await settle();
    const tail = fake.cmds.slice(-2).map((c) => [c.command, c.params]);
    expect(tail).toEqual([
      ["file.setAuthor", { name: "CR" }],
      ["review.reply", { id: 7, text: "D'accordo" }],
    ]);
  });

  it("con «Commenti a margine» spenta le bolle non ci sono, il pannello sì; riaccesa tornano", async () => {
    const off = [{ spec: { key: "editor.rich-comment-margin" }, value: false }];
    host.settings.mockResolvedValue(off);
    const { fake, open, settle } = setup();
    fake.comments = [{ ...(fake.comments[0] as object), at: { page: 0, x: 1, top: 10, height: 12, margin: 40 } }];
    await settle();
    expect(document.querySelectorAll(".dx-bub")).toHaveLength(0);
    const { el } = open(DX_SIDE_PANELS.comments);
    await settle();
    expect(el.textContent).toContain("Rivedere");
    host.settings.mockResolvedValue([]);
    emitSetting("editor.rich-comment-margin");
    await settle();
    expect(document.querySelectorAll(".dx-bub")).toHaveLength(1);
  });

  it("senza nome nel profilo il filo lo chiede e lo ricorda nelle Impostazioni", async () => {
    host.settings.mockResolvedValue([]);
    const { fake, open, settle } = setup();
    const { el } = open(DX_SIDE_PANELS.comments);
    await settle();
    el.querySelector<HTMLElement>('[data-dx-cm="7"]')!.click();
    await settle();
    const pop = officePopNow()!;
    pop.querySelector<HTMLInputElement>('input[data-x="name"]')!.value = " Dario ";
    pop.querySelector("textarea")!.value = "Ok";
    pop.querySelector<HTMLButtonElement>('[data-x="re"]')!.click();
    await settle();
    expect(host.setSetting).toHaveBeenCalledWith("profile.name", "Dario");
    expect(fake.cmds.slice(-2).map((c) => [c.command, c.params])).toEqual([
      ["file.setAuthor", { name: "Dario" }],
      ["review.reply", { id: 7, text: "Ok" }],
    ]);
  });

  it("risolvere ed eliminare un commento passano dal motore; un'azione che fallisce avvisa", async () => {
    const { fake, open, settle, context } = setup();
    const { el } = open(DX_SIDE_PANELS.comments);
    await settle();
    el.querySelector<HTMLButtonElement>('[data-dx-done="7"]')!.click();
    await settle();
    expect(fake.cmds[fake.cmds.length - 1]).toMatchObject({ command: "review.resolveComment", params: { id: 7, value: true } });
    (context.doc.cmd as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("rifiutato"));
    el.querySelector<HTMLButtonElement>('[data-dx-drop="7"]')!.click();
    await settle();
    expect(host.notify).toHaveBeenCalledWith(expect.any(String), "guasto");
  });

  it("Proprietà mostra i dati del file; un documento non ancora aperto lascia la scheda in attesa", async () => {
    const { fake, open, settle, fire, tick } = setup();
    fake.failQuery = true;
    const { el } = open(DX_SIDE_PANELS.properties);
    await settle();
    expect(el.querySelector(".dx-side")?.getAttribute("aria-busy")).toBe("true");
    fake.failQuery = false;
    fire(true);
    await tick();
    expect(el.textContent).toContain("Comunicato");
    expect(el.querySelectorAll(".tree-row")).toHaveLength(10);
  });

  it("«Commento» chiede il testo sulla selezione e lo manda firmato; senza selezione lo dice", async () => {
    const { context, fake, settle, tick, layers } = setup();
    context.bus.emit("comment:new");
    await settle();
    expect(host.notify).toHaveBeenCalledTimes(1);
    expect(officePopNow()).toBeNull();

    context.pane.setSelection({ anchor: at(9), focus: at(4) });
    context.bus.emit("comment:new");
    await settle();
    const pop = officePopNow()!;
    const go = pop.querySelector<HTMLButtonElement>('[data-x="ok"]')!;
    // Vuoto non parte.
    go.click();
    expect(officePopNow()).toBe(pop);
    pop.querySelector("textarea")!.value = "  Da rivedere ";
    fake.comments = [{ id: 9, author: "Carla Rossi", date: null, resolved: false, parent: null, text: "Da rivedere", anchor: at(4), end: at(9), quote: "rosso", at: { page: 0, x: 10, top: 20, height: 12, margin: 70 } }];
    go.click();
    await settle();
    expect(officePopNow()).toBeNull();
    expect(fake.cmds.slice(-2)).toMatchObject([
      { command: "file.setAuthor", params: { name: "Carla Rossi" } },
      { command: "review.newComment", params: { text: "Da rivedere" }, selection: { anchor: at(9), focus: at(4) } },
    ]);
    // Il cursore va dopo il testo e i due segni del commento, e il fuoco torna al documento.
    await tick();
    expect(context.pane.selection()).toEqual({ anchor: at(15), focus: at(15) });
    expect(document.activeElement).toBe(layers.ime);
    await tick();
    expect(layers.marks.querySelector('[data-cm-open="9"]')).not.toBeNull();
  });

  describe("«Registra modifiche» chiede chi firma", () => {
    const tracked = (fake: { cmds: { command: string; params?: unknown }[] }) =>
      fake.cmds.filter((c) => c.command === "file.setAuthor" || c.command === "review.trackChanges").map((c) => [c.command, c.params]);

    it("col nome nelle Impostazioni accende subito, firmato, e lo dice", async () => {
      const { context, fake, settle } = setup();
      context.bus.emit("track:set", { on: true });
      await settle();
      expect(officePopNow()).toBeNull();
      expect(tracked(fake)).toEqual([
        ["file.setAuthor", { name: "Carla Rossi" }],
        ["review.trackChanges", { value: true }],
      ]);
      expect(host.notify).toHaveBeenCalledWith(docSideText("trackOn"));
      context.bus.emit("track:set", { on: false });
      await settle();
      expect(tracked(fake).slice(-1)[0]).toEqual(["review.trackChanges", { value: false }]);
      expect(host.notify).toHaveBeenLastCalledWith(docSideText("trackOff"));
    });

    it("senza nome lo chiede, lo salva e firma con quello; vuoto non parte", async () => {
      host.settings.mockResolvedValue([]);
      const { context, fake, settle, layers } = setup();
      context.bus.emit("track:set", { on: true });
      await settle();
      const pop = officePopNow()!;
      expect(pop.getAttribute("aria-label")).toBe(docSideText("trackName"));
      expect(tracked(fake)).toEqual([]);
      const name = pop.querySelector<HTMLInputElement>('input[data-x="name"]')!;
      expect(document.activeElement).toBe(name);
      pop.querySelector<HTMLButtonElement>('[data-x="ok"]')!.click();
      expect(officePopNow()).toBe(pop);
      name.value = "  Dario   Neri ";
      name.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await settle();
      expect(officePopNow()).toBeNull();
      expect(host.setSetting).toHaveBeenCalledWith("profile.name", "Dario Neri");
      expect(tracked(fake)).toEqual([
        ["file.setAuthor", { name: "Dario Neri" }],
        ["review.trackChanges", { value: true }],
      ]);
      expect(document.activeElement).toBe(layers.ime);
    });

    it("«Senza nome» registra firmando Anonimo; chiuso con Esc non registra", async () => {
      host.settings.mockResolvedValue([]);
      const { context, fake, settle } = setup();
      context.bus.emit("track:set", { on: true });
      await settle();
      officePopNow()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await settle();
      expect(officePopNow()).toBeNull();
      expect(tracked(fake)).toEqual([]);

      context.bus.emit("track:set", { on: true });
      await settle();
      officePopNow()!.querySelector<HTMLButtonElement>('[data-x="skip"]')!.click();
      await settle();
      expect(host.setSetting).not.toHaveBeenCalled();
      expect(tracked(fake)).toEqual([
        ["file.setAuthor", { name: docSideText("anonymous") }],
        ["review.trackChanges", { value: true }],
      ]);
    });

    it("col vault che non firma non chiede niente; spegnere non chiede mai", async () => {
      host.settings.mockResolvedValue([{ spec: { key: "comments.author" }, value: "niente" }]);
      const { context, fake, settle } = setup();
      context.bus.emit("track:set", { on: true });
      await settle();
      expect(officePopNow()).toBeNull();
      expect(tracked(fake).slice(-1)[0]).toEqual(["review.trackChanges", { value: true }]);
    });

    it("l'interruttore del pannello passa dallo stesso giro", async () => {
      host.settings.mockResolvedValue([]);
      const { open, settle, tick } = setup();
      const { el } = open(DX_SIDE_PANELS.revisions);
      await tick();
      el.querySelector<HTMLButtonElement>("[data-dx-track]")!.click();
      await settle();
      expect(officePopNow()?.querySelector('input[data-x="name"]')).not.toBeNull();
    });

    it("in sola lettura e in Lettura non si accende", async () => {
      for (const state of [{ readonly: true }, { mode: "lettura" as const }]) {
        const { context, fake, settle } = setup(state);
        context.bus.emit("track:set", { on: true });
        await settle();
        expect(officePopNow()).toBeNull();
        expect(tracked(fake)).toEqual([]);
      }
    });
  });

  it("in sola lettura «Commento» non apre niente", async () => {
    const { context, settle } = setup({ readonly: true });
    context.pane.setSelection({ anchor: at(4), focus: at(9) });
    context.bus.emit("comment:new");
    await settle();
    expect(officePopNow()).toBeNull();
  });

  describe("le bolle nel margine", () => {
    const note = (id: number, top: number, more: Record<string, unknown> = {}) => ({
      id, author: "Bruno", date: null, resolved: false, parent: null, text: "Rivedere", anchor: at(id * 10), end: at(id * 10 + 5), quote: "parola", at: { page: 0, x: 10, top, height: 12, margin: 70 }, ...more,
    });
    const tops = (marks: HTMLElement) => [...marks.querySelectorAll<HTMLElement>(".dx-bub")].map((b) => [b.dataset.cmOpen, Number.parseFloat(b.style.top)]);

    it("stanno all'altezza del testo, non si coprono e seguono la scala della carta", async () => {
      const { fake, fire, tick, layers, lay, context } = setup();
      fake.comments = [
        note(3, 100, { at: { page: 1, x: 0, top: 10, height: 12, margin: 70 }, resolved: true }),
        note(1, 50),
        note(2, 52),
        note(4, 0, { at: null }),
        note(5, 0, { parent: 1, text: "Sì", anchor: null, at: null }),
      ];
      fire(true);
      await tick();
      // (top + metà riga) * 2 - 11; la seconda scende di 24; la pagina 1 comincia a 800.
      expect(tops(layers.marks)).toEqual([["1", 101], ["2", 129], ["3", 1621]]);
      const [first, , done] = layers.marks.querySelectorAll<HTMLElement>(".dx-bub");
      expect(first!.textContent).toBe("B2");
      expect(first!.getAttribute("aria-label")).toBe("Commento di Bruno");
      expect(done!.hasAttribute("data-done")).toBe(true);
      expect(done!.getAttribute("aria-label")).toBe("Commento di Bruno, risolto");
      expect(layers.marks.dataset.paged).toBe("true");
      first!.focus();
      lay({ u: 1 });
      expect(tops(layers.marks)[0]).toEqual(["1", 45]);
      // Un commento che si inserisce prima non toglie il fuoco a quella che c'era.
      fake.comments = [note(6, 10), ...fake.comments];
      fire(false);
      await tick();
      expect(tops(layers.marks).map(([id]) => id)).toEqual(["6", "1", "2", "3"]);
      expect(document.activeElement).toBe(first);
      context.state.set({ mode: "lettura" });
      expect(tops(layers.marks)).toEqual([]);
      context.state.set({ mode: "scrittura" });
      expect(layers.marks.dataset.paged).toBe("false");
    });

    it("un clic apre il filo sulla bolla, che resta accesa; il cursore nel testo la accende", async () => {
      const { fake, fire, tick, settle, layers, context } = setup();
      fake.comments = [note(1, 50), note(2, 200)];
      fire(true);
      await tick();
      const [one, two] = layers.marks.querySelectorAll<HTMLElement>(".dx-bub");
      context.pane.setSelection({ anchor: at(22), focus: at(22) });
      expect(two!.hasAttribute("data-on")).toBe(true);
      one!.click();
      await settle();
      expect(officePopNow()!.querySelector("q")!.textContent).toBe("parola");
      expect(one!.getAttribute("aria-expanded")).toBe("true");
      expect([one!.hasAttribute("data-on"), two!.hasAttribute("data-on")]).toEqual([true, false]);
      officePopOff();
      expect([one!.hasAttribute("data-on"), two!.hasAttribute("data-on")]).toEqual([false, true]);
    });

    it("dall'elenco il filo si apre sulla bolla", async () => {
      const { fake, open, settle, layers } = setup();
      fake.comments = [note(1, 50)];
      const { el } = open(DX_SIDE_PANELS.comments);
      await settle();
      el.querySelector<HTMLElement>('[data-dx-cm="1"]')!.click();
      await settle();
      expect(layers.marks.querySelector(".dx-bub")!.getAttribute("aria-expanded")).toBe("true");
    });
  });

  it("smontata, la parte non ascolta più e toglie le bolle", async () => {
    const { handle, fake, fire, tick, layers } = setup();
    fire(true);
    await tick();
    handle.close();
    expect(fake.listeners.size).toBe(0);
    expect(layers.marks.childElementCount).toBe(0);
  });

  it("il filo che resta per la sua risposta è ancora il filo aperto", async () => {
    const { open, settle, fake } = setup();
    fake.comments = [...fake.comments, { id: 9, author: "Carla", date: null, resolved: false, parent: null, text: "Da rivedere", anchor: at(5) }];
    const { el } = open(DX_SIDE_PANELS.comments);
    await settle();
    el.querySelector<HTMLElement>('[data-dx-cm="7"]')!.click();
    await settle();
    const pop = officePopNow()!;
    const reply = pop.querySelector("textarea")!;
    reply.value = "Quasi pronto";
    el.querySelector<HTMLElement>('[data-dx-cm="9"]')!.click();
    await settle();
    expect(officePopNow()).toBe(pop);
    expect(reply.value).toBe("Quasi pronto");
    expect(el.querySelector('[data-dx-cm="7"]')!.getAttribute("aria-current")).toBe("true");
  });

  it("chi chiude Fub si ferma su una risposta e su un commento non inviati, e li lascia nel campo", async () => {
    const { open, settle, context } = setup();
    const { el } = open(DX_SIDE_PANELS.comments);
    await settle();
    el.querySelector<HTMLElement>('[data-dx-cm="7"]')!.click();
    await settle();
    expect(fieldsHold()).toBe(false);
    const reply = officePopNow()!.querySelector("textarea")!;
    reply.value = "Quasi pronto";
    reply.blur();
    expect(await commitFields()).toEqual([{ doc: "Commento di Bruno", reason: expect.stringContaining("non è ancora inviato") }]);
    expect(reply.value).toBe("Quasi pronto");
    expect(document.activeElement).toBe(reply);
    reply.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(officePopNow()).toBeNull();
    expect(fieldsHold()).toBe(false);

    context.pane.setSelection({ anchor: at(9), focus: at(4) });
    context.bus.emit("comment:new");
    await settle();
    const first = officePopNow()!.querySelector("textarea")!;
    expect(fieldsHold()).toBe(false);
    first.value = "Da rivedere";
    expect(await commitFields()).toEqual([{ doc: "Nuovo commento", reason: expect.stringContaining("non è ancora inviato") }]);
    first.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(fieldsHold()).toBe(false);
  });

  describe("un commento che il motore rifiuta non perde le parole", () => {
    /** Il prossimo comando di quel nome è rifiutato, dopo aver preso il suo posto nella fila. */
    const refuse = (context: ReturnType<typeof setup>["context"], command: string, error: Error = new Error("rifiutato")): void => {
      const cmd = vi.mocked(context.doc.cmd);
      const real = cmd.getMockImplementation()!;
      let armed = true;
      cmd.mockImplementation((name, params, extra) => {
        if (!armed || name !== command) return real(name, params, extra);
        armed = false;
        return Promise.reject(error);
      });
    };
    const write = (text: string): HTMLTextAreaElement => {
      const field = officePopNow()!.querySelector("textarea")!;
      field.value = text;
      return field;
    };
    const press = (which: string): void => officePopNow()!.querySelector<HTMLButtonElement>(`[data-x="${which}"]`)!.click();

    it("nuovo: lo dice, ferma chi chiude, e «Commento» lo ripresenta", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const { context, settle, fake } = setup();
      context.pane.setSelection({ anchor: at(4), focus: at(9) });
      context.bus.emit("comment:new");
      await settle();
      write("Da rivedere");
      refuse(context, "review.newComment");
      press("ok");
      await settle();
      expect(host.notify).toHaveBeenCalledWith(docSideText("commentKept"), "guasto");
      expect(fieldsHold()).toBe(true);

      context.pane.setSelection({ anchor: at(4), focus: at(9) });
      context.bus.emit("comment:new");
      await settle();
      const field = officePopNow()!.querySelector("textarea")!;
      expect(field.value).toBe("Da rivedere");
      expect(field.selectionStart).toBe("Da rivedere".length);
      press("ok");
      await settle();
      expect(fake.cmds.slice(-1)[0]).toMatchObject({ command: "review.newComment", params: { text: "Da rivedere" } });
      expect(fieldsHold()).toBe(false);
    });

    it("nuovo: un comando saltato non parla di revisioni, e chi chiude rivede le parole senza scegliere niente", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const { context, settle } = setup();
      context.pane.setSelection({ anchor: at(4), focus: at(9) });
      context.bus.emit("comment:new");
      await settle();
      write("Da rivedere");
      refuse(context, "review.newComment", new DocCommandSkipped("prima"));
      press("ok");
      await settle();
      expect(host.notify.mock.calls.map(([text]) => text)).toEqual([docSideText("commentKept")]);
      expect(await commitFields()).toEqual([{ doc: "Nuovo commento", reason: expect.stringContaining("non è ancora inviato") }]);
      await settle();
      const field = officePopNow()!.querySelector("textarea")!;
      expect(field.value).toBe("Da rivedere");
      expect(document.activeElement).toBe(field);
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      expect(fieldsHold()).toBe(false);
    });

    it("risposta: torna nel filo aperto; col filo chiuso, quando si riapre", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const { context, settle, open } = setup();
      const { el } = open(DX_SIDE_PANELS.comments);
      await settle();
      const card = el.querySelector<HTMLElement>('[data-dx-cm="7"]')!;
      card.click();
      await settle();
      const field = write("Quasi pronto");
      refuse(context, "review.reply");
      press("re");
      expect(field.value).toBe("");
      await settle();
      expect(field.value).toBe("Quasi pronto");
      expect(host.notify).toHaveBeenCalledWith(docSideText("replyKept"), "guasto");

      refuse(context, "review.reply");
      press("re");
      officePopOff();
      await settle();
      expect(fieldsHold()).toBe(true);
      expect(await commitFields()).toEqual([{ doc: "Commento di Bruno", reason: expect.stringContaining("non è ancora inviato") }]);
      await settle();
      expect(officePopNow()!.querySelector("textarea")!.value).toBe("Quasi pronto");
    });

    it("risposta: non si mescola a quella che si scrive intanto, e torna quando il campo è libero", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const { context, settle, open, fake, fire, tick } = setup();
      const { el } = open(DX_SIDE_PANELS.comments);
      await settle();
      el.querySelector<HTMLElement>('[data-dx-cm="7"]')!.click();
      await settle();
      write("Prima");
      refuse(context, "review.reply");
      press("re");
      write("Seconda");
      await settle();
      expect(officePopNow()!.querySelector("textarea")!.value).toBe("Seconda");
      press("re");
      fake.comments = [...fake.comments, { id: 10, author: "Carla Rossi", date: null, resolved: false, parent: 7, text: "Seconda", anchor: null }];
      fire(false);
      await settle();
      await tick();
      expect(officePopNow()!.querySelector("textarea")!.value).toBe("Prima");
    });

    it("risposta: se il commento non c'è più, le parole si ritrovano in un commento nuovo", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const { context, settle, open, fake, fire, tick } = setup();
      const { el } = open(DX_SIDE_PANELS.comments);
      await settle();
      el.querySelector<HTMLElement>('[data-dx-cm="7"]')!.click();
      await settle();
      write("Quasi pronto");
      refuse(context, "review.reply");
      press("re");
      officePopOff();
      fake.comments = [];
      fire(false);
      await settle();
      await tick();
      expect(await commitFields()).toHaveLength(1);
      await settle();
      const pop = officePopNow()!;
      expect(pop.getAttribute("aria-label")).toBe(docSideText("newComment"));
      expect(pop.querySelector("textarea")!.value).toBe("Quasi pronto");
    });

    it("una risposta a metà, col commento tolto intanto, si ritrova con «Commento»", async () => {
      const { context, settle, open, fake, fire, tick } = setup();
      const { el } = open(DX_SIDE_PANELS.comments);
      await settle();
      el.querySelector<HTMLElement>('[data-dx-cm="7"]')!.click();
      await settle();
      write("Quasi pronto");
      fake.comments = [];
      fire(false);
      await settle();
      await tick();
      expect(host.notify).toHaveBeenCalledWith(docSideText("replyOrphan"), "guasto");
      expect(fieldsHold()).toBe(true);
      context.pane.setSelection({ anchor: at(4), focus: at(9) });
      context.bus.emit("comment:new");
      await settle();
      expect(officePopNow()!.querySelector("textarea")!.value).toBe("Quasi pronto");
    });

    it("«Risolvi» con una risposta a metà non chiude il filo: le parole restano nel campo", async () => {
      const { settle, open, fake, fire, tick } = setup();
      const { el } = open(DX_SIDE_PANELS.comments);
      await settle();
      el.querySelector<HTMLElement>('[data-dx-cm="7"]')!.click();
      await settle();
      write("Quasi pronto");
      press("done");
      await settle();
      expect(fake.cmds[fake.cmds.length - 1]).toMatchObject({ command: "review.resolveComment", params: { id: 7, value: true } });
      fake.comments = fake.comments.map((one) => ({ ...(one as object), resolved: true }));
      fire(false);
      await tick();
      const field = officePopNow()!.querySelector("textarea")!;
      expect(field.value).toBe("Quasi pronto");
      expect(document.activeElement).toBe(field);
      expect(officePopNow()!.querySelector('[data-x="done"]')!.textContent).toBe(docSideText("reopen"));
      // Senza parole il filo si chiude, come prima.
      field.value = "";
      press("done");
      expect(officePopNow()).toBeNull();
    });

    it("«Elimina» con una risposta a metà: le parole si ritrovano con «Commento», rifiutato restano nel campo", async () => {
      const { context, settle, open, fake, fire, tick } = setup();
      const { el } = open(DX_SIDE_PANELS.comments);
      await settle();
      el.querySelector<HTMLElement>('[data-dx-cm="7"]')!.click();
      await settle();
      const field = write("Quasi pronto");
      refuse(context, "review.deleteComment");
      press("rm");
      await settle();
      expect(officePopNow()!.contains(field)).toBe(true);
      expect(field.value).toBe("Quasi pronto");
      press("rm");
      fake.comments = [];
      fire(false);
      await settle();
      await tick();
      expect(officePopNow()).toBeNull();
      expect(host.notify).toHaveBeenCalledWith(docSideText("replyOrphan"), "guasto");
      context.pane.setSelection({ anchor: at(4), focus: at(9) });
      context.bus.emit("comment:new");
      await settle();
      expect(officePopNow()!.querySelector("textarea")!.value).toBe("Quasi pronto");
    });

    it("in sola lettura il modulo che mostra le parole non le invia, e le tiene per la risposta", async () => {
      const { context, settle, open, fake } = setup();
      const { el } = open(DX_SIDE_PANELS.comments);
      await settle();
      el.querySelector<HTMLElement>('[data-dx-cm="7"]')!.click();
      await settle();
      write("Quasi pronto");
      context.state.set({ readonly: true });
      officePopOff();
      await commitFields();
      const before = fake.cmds.length;
      press("ok");
      await settle();
      expect(fake.cmds.length).toBe(before);
      expect(host.notify).toHaveBeenCalledWith(docSideText("sentReadOnly"));
      expect(fieldsHold()).toBe(true);
      context.state.set({ readonly: false });
      el.querySelector<HTMLElement>('[data-dx-cm="7"]')!.click();
      await settle();
      expect(officePopNow()!.querySelector("textarea")!.value).toBe("Quasi pronto");
    });

    /** Un commento partito, col motore che non risponde finché non lo si fa rifiutare. */
    const sending = async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const made = setup();
      const { context, settle } = made;
      context.pane.setSelection({ anchor: at(4), focus: at(9) });
      context.bus.emit("comment:new");
      await settle();
      write("Da rivedere");
      let reject!: (error: Error) => void;
      vi.mocked(context.doc.cmd).mockImplementationOnce(() => new Promise((_, no) => (reject = no)));
      press("ok");
      await settle();
      return { ...made, reject: () => reject(new Error("rifiutato")) };
    };

    it("chi chiude aspetta un commento partito, e se è rifiutato si ferma sulle sue parole", async () => {
      const { settle, reject } = await sending();
      expect(fieldsHold()).toBe(true);
      const closing = commitFields();
      reject();
      expect(await closing).toEqual([]);
      await settle();
      expect(fieldsHold()).toBe(true);
      expect(await commitFields()).toHaveLength(1);
      expect(officePopNow()!.querySelector("textarea")!.value).toBe("Da rivedere");
    });

    it("rifiutato a riquadro già chiuso, l'avviso porta le parole", async () => {
      const { handle, settle, reject } = await sending();
      handle.close();
      expect(fieldsHold()).toBe(false);
      reject();
      await settle();
      expect(host.notify).toHaveBeenCalledWith(docSideText("commentLost", { text: "Da rivedere" }), "guasto", [], { sole: true });
    });

    it("una risposta a metà sopravvive al documento che passa in sola lettura", async () => {
      const { context, settle, open } = setup();
      const { el } = open(DX_SIDE_PANELS.comments);
      await settle();
      el.querySelector<HTMLElement>('[data-dx-cm="7"]')!.click();
      await settle();
      write("Quasi pronto");
      context.state.set({ readonly: true });
      expect(officePopNow()!.querySelector("textarea")).toBeNull();
      expect(fieldsHold()).toBe(true);
      context.state.set({ readonly: false });
      expect(officePopNow()!.querySelector("textarea")!.value).toBe("Quasi pronto");
    });
  });
});
