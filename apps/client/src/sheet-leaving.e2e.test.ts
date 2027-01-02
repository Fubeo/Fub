// @vitest-environment happy-dom
//
// **La shell intera**: un foglio che se ne va mentre Fub resta aperto.
//
// La scheda si chiude, il riquadro si chiude, un'altra scheda passa davanti: ciò
// che il foglio ha appena confermato, o la formula che l'host sta ancora
// provando, non se ne va con lui. Tutto è vero (riquadri, sessione, griglia)
// tranne l'host, che si tiene fermo o si fa rifiutare.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { workbookHost } from "./editors/grid/test-support";
import { findTextEditorOrThrow } from "./editors/text/test-support";
import type { FakeHost } from "./host/fake";
import type { KnownVault } from "./host/contract";
import { t } from "./i18n/strings";
import { DOC, NOTE, BOARD, wait, turns, type Workbook, shell, notices, told, REFUSED } from "./sheet-leaving-support";
import { useShellHarness } from "./shell-e2e-support";

vi.setConfig({ testTimeout: 30_000 });

const box = vi.hoisted(() => ({
  host: null as FakeHost | null,
  confirm: true,
  asked: 0,
  known: [] as KnownVault[],
  close: null as null | (() => Promise<boolean>),
}));

vi.mock("./host/ipc", () => {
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
    onClose: (first: () => Promise<boolean>, onFailure: (reason: unknown) => void) => {
      box.close = first;
      return now().onClose(first, onFailure);
    },
    window: {
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => {},
      isMaximized: async () => false,
      setTitle: async () => {},
      onResize: async () => async () => {},
    },
  };
});

vi.mock("./host/dialog", () => ({
  confirm: () => {
    box.asked++;
    return Promise.resolve(box.confirm);
  },
  pickFolder: () => Promise.resolve("/vault"),
  pickFile: () => Promise.resolve(null),
}));

useShellHarness(box);

beforeEach(() => { box.asked = 0; });

describe("un percorso che nomina una cella", () => {
  it("«Apri» e «Apri a lato» portano il foglio lì, senza avviso; una cella senza foglio lo dice", async () => {
    const { book, controller, layout } = await shell();
    const went = (): string[] => book.given.filter((asked) => asked.command.id === "selection.set").map((asked) => asked.command.params);
    await controller.openPath(`/${DOC}#'Note'!B3`, NOTE);
    await wait("il foglio va a B3", () => went().some((call) => call.includes("B3")));
    layout.openIn(layout.layout.focus, NOTE);
    await controller.synchronize();
    await controller.openPathBeside(`/${DOC}#'Conti'!C4`, NOTE);
    await wait("il foglio accanto va a C4", () => went().some((call) => call.includes("C4")));
    const refused = t("document.reveal_unavailable", { doc: "conti" });
    expect(notices()).not.toContain(refused);
    await controller.openPathBeside(`/${DOC}#C5`, NOTE);
    await turns();
    expect(notices()).toContain(refused);
  });
});

describe("chiudere la scheda di un foglio che sta ancora scrivendo", () => {
  it.each(["=1+2", "8"])("«%s» appena confermato: il file lo ha, e la scheda è già sparita", async (text) => {
    const { book, enter, closeTab, answer, written, sheet, viewports, sessions } = await shell();
    book.hold(true);
    enter(text);
    const closed = closeTab();
    await turns();
    expect(sheet()).toBeNull();
    await answer();
    await closed;
    await turns();
    expect(written.join()).toContain(text);
    expect(box.asked).toBe(0);
    // Finito di scrivere, il foglio e la sessione se ne vanno.
    expect(viewports()).toHaveLength(0);
    expect(sessions.get(DOC)).toBeUndefined();
  });

  it("anche se a chiudersi è il riquadro", async () => {
    const { book, enter, answer, written, viewports, controller, layout } = await shell();
    const right = layout.split(layout.layout.focus, "row")!;
    layout.openIn(right, NOTE);
    await controller.synchronize();
    layout.focusPane(layout.panes()[0]!);
    book.hold(true);
    enter("=1+2");
    const registry = await import("./ui/commands");
    void registry.allCommands().find((entry) => entry.id === "shell.pane.close")!.run!();
    await turns();
    expect(layout.panes()).toHaveLength(1);
    await answer();
    await turns();
    expect(written.join()).toContain("=1+2");
    expect(viewports()).toHaveLength(0);
  });

  it("una formula che l'host rifiuta: la scheda torna con la cella aperta, e si chiede", async () => {
    const { leaveOpen, closeTab, sheet, sessions, viewports, openCell } = await shell();
    leaveOpen("=1+");
    box.confirm = false;
    await closeTab();
    await turns();
    expect(box.asked).toBe(1);
    expect(sheet()).not.toBeNull();
    // Lo stesso foglio, non uno nuovo.
    expect(viewports()).toHaveLength(1);
    expect(openCell()).toContain("=1+");
    expect(sessions.holdsText()).toBe(true);
  });

  it("«Scarta» la butta, e non resta niente appeso", async () => {
    const { leaveOpen, closeTab, sessions, viewports, written } = await shell();
    leaveOpen("=1+");
    box.confirm = true;
    await closeTab();
    await turns();
    expect(box.asked).toBe(1);
    expect(viewports()).toHaveLength(0);
    expect(sessions.get(DOC)).toBeUndefined();
    expect(written).toEqual([]);
  });
});

describe("un foglio messo da parte che ha ancora da scrivere", () => {
  it("con una scrittura in viaggio, la chiusura di Fub la aspetta", async () => {
    const { book, enter, controller, answer, written, sheet, sessions } = await shell();
    book.hold(true);
    enter("=1+2");
    await controller.openDocument(NOTE);
    await turns();
    expect(sheet()).toBeNull();
    expect(sessions.protectNow()).toEqual([DOC]);
    const end: { now: boolean | null } = { now: null };
    void box.close!().then((closed) => { end.now = closed; });
    await turns();
    expect(end.now).toBeNull();
    await answer();
    expect(end.now).toBe(true);
    expect(written.join()).toContain("=1+2");
  });

  it("con una formula rifiutata, F5 chiede e chiudere Fub la riporta davanti", async () => {
    const { leaveOpen, controller, sheet, sessions, viewports, openCell, layout } = await shell();
    leaveOpen("=1+");
    await controller.openDocument(NOTE);
    await turns();
    expect(sheet()).toBeNull();
    expect(sessions.protectNow()).toEqual([DOC]);
    expect(await box.close!()).toBe(false);
    await turns();
    expect(layout.activeDoc()).toBe(DOC);
    expect(viewports()).toHaveLength(1);
    expect(openCell()).toContain("=1+");
    expect(notices()).toContain(DOC);
  });

  it("oltre il posto che c'è non si smonta: quando si svuota, sì", async () => {
    const { book, enter, controller, answer, viewports, layout, written, sessions } = await shell();
    const { MAX_PARKED } = await import("./state/document-controller-state");
    book.hold(true);
    enter("=1+2");
    const others = Array.from({ length: MAX_PARKED + 2 }, (_, i) => `n${i}.md`);
    for (const id of others) await box.host!.module.api.writeDocument(id, "testo\n", { kind: "dictated" });
    for (const id of others) await controller.openDocument(id, { gesture: true });
    await turns();
    expect(layout.pane(layout.layout.focus)!.tabs.length).toBeGreaterThan(MAX_PARKED);
    expect(viewports()).toHaveLength(1);
    await answer();
    expect(sessions.text(DOC) + written.join()).toContain("=1+2");
    // Adesso pesa come le altre: la prossima nota la fa uscire.
    for (const id of ["m0.md", "m1.md", "m2.md"]) {
      await box.host!.module.api.writeDocument(id, "testo\n", { kind: "dictated" });
      await controller.openDocument(id, { gesture: true });
    }
    await turns();
    expect(viewports()).toHaveLength(0);
  });
});

describe("il file cambia mentre il foglio sta scrivendo", () => {
  it.each(["in vista", "da parte"])("rinominato, foglio %s: la formula va nel file col nome nuovo", async (where) => {
    const { book, host, enter, controller, answer, sessions, viewports } = await shell();
    book.hold(true);
    enter("=1+2");
    if (where === "da parte") await controller.openDocument(NOTE);
    await turns();
    host.renameFromOutside(DOC, "bilancio.xlsx");
    await turns();
    // Lo stesso foglio, col nome nuovo.
    expect(viewports()).toHaveLength(1);
    await answer();
    expect(sessions.get(DOC)).toBeUndefined();
    await sessions.flush("bilancio.xlsx");
    expect(book.applied.length).toBeGreaterThan(0);
    expect(sessions.holdsText() || sessions.writesInFlight()).toBe(false);
  });

  it("sparito da fuori: ciò che arriva entro due secondi è nell'avviso, il resto si dice", async () => {
    const { book, host, enter, answer, sheet } = await shell();
    book.hold(true);
    enter("=1+2");
    host.removeFromOutside(DOC);
    await turns();
    expect(sheet()).not.toBeNull();
    await answer();
    await turns();
    expect(sheet()).toBeNull();
    expect(box.host!.calls.filter((call) => call.gate === "saveDraft").map((call) => JSON.stringify(call.args)).join()).toContain("=1+2");
    expect(notices()).not.toContain(t("document.deleted_lost", { doc: "conti" }));
  });

  it("sparito da fuori con l'host che tace: l'avviso dice che l'ultima modifica non c'è", async () => {
    const { book, host, enter, sheet } = await shell();
    book.hold(true);
    enter("=1+2");
    host.removeFromOutside(DOC);
    await new Promise((resolve) => setTimeout(resolve, 2_300));
    await turns();
    expect(sheet()).toBeNull();
    expect(notices()).toContain(t("document.deleted_lost", { doc: "conti" }).slice(0, 40));
  });

  it.each(["8", "=1+2"])("un'eliminazione che fallisce: «%s» che era in viaggio resta", async (text) => {
    const { book, enter, answer, sessions, written } = await shell();
    book.hold(true);
    enter(text);
    sessions.beginDeletion(DOC);
    const failed = sessions.delete(DOC, async () => {
      await answer();
      throw new Error("disco");
    }).catch(() => "fallita");
    expect(await failed).toBe("fallita");
    await turns();
    expect(sessions.text(DOC) + written.join()).toContain(text);
  });
});

describe("una formula rifiutata che non può tornare davanti", () => {
  /// La nota nel primo riquadro, `right` in uno nuovo a destra, col fuoco.
  async function beside(made: Awaited<ReturnType<typeof shell>>, left: string, right: string) {
    const { layout, controller } = made;
    const main = layout.panes()[0]!;
    layout.openIn(main, left);
    if (left !== DOC) layout.closeTab(main, layout.pane(main)!.tabs.findIndex((tab) => tab.k === "doc" && tab.doc === DOC));
    const id = layout.split(main, "row")!;
    layout.openIn(id, right);
    await controller.synchronize();
    await turns();
    return id;
  }

  it("il suo riquadro si chiude: l'avviso la ridice, e un riquadro nuovo scrive nel suo documento", async () => {
    const made = await shell();
    const { layout, controller, leaveOpen, sessions, viewports } = made;
    const right = await beside(made, NOTE, DOC);
    await made.opened();
    leaveOpen("=1+");
    const registry = await import("./ui/commands");
    await registry.allCommands().find((entry) => entry.id === "shell.pane.close")!.run!();
    await turns(30);
    expect(notices()).toContain(told("=1+"));
    expect(box.asked).toBe(0);
    expect(viewports()).toHaveLength(0);
    expect(sessions.get(DOC)).toBeUndefined();
    // Il nome del riquadro si ridà: chi ci nasce non è scambiato col foglio.
    const again = layout.split(layout.panes()[0]!, "row")!;
    expect(again).toBe(right);
    layout.openIn(again, "Altra.md");
    await controller.synchronize();
    await turns();
    const pane = [...document.querySelectorAll<HTMLElement>(".pane")][1]!;
    findTextEditorOrThrow(pane.querySelector<HTMLElement>(".pane-editor")!)
      .dispatch({ changes: { from: 0, insert: "Ciao " }, userEvent: "input.type" });
    expect(sessions.text("Altra.md")).toContain("Ciao ");
  });

  it("il foglio è aperto anche altrove: la scheda chiusa la ridice, e non resta niente appeso", async () => {
    const made = await shell();
    const { layout, leaveOpen, closeTab, sessions, viewports } = made;
    await beside(made, DOC, DOC);
    await wait("i due fogli", () => viewports().length === 2);
    layout.focusPane(layout.panes()[0]!);
    await turns();
    leaveOpen("=1+");
    await closeTab();
    await turns(30);
    expect(notices()).toContain(told("=1+"));
    expect(viewports()).toHaveLength(1);
    expect(sessions.holdsText()).toBe(false);
  });

  it("il nome nuovo ha un'altra estensione: si ridice, e il foglio vecchio si smonta", async () => {
    const { host, leaveOpen, viewports, sessions } = await shell();
    leaveOpen("=1+");
    host.renameFromOutside(DOC, "conti.xlsm");
    await wait("l'avviso", () => notices().includes(told("=1+")));
    await turns();
    expect(viewports()).toHaveLength(1);
    expect(sessions.holdsText()).toBe(false);
  });

  it("il suo componente si spegne mentre è da parte: si ridice, e il foglio non torna", async () => {
    const { leaveOpen, controller, viewports, sessions } = await shell();
    const { componentsChanged } = await import("./state/document-controller-surfaces");
    const { openVaultRoot } = await import("./state/vault");
    const { components } = await import("./state/components");
    leaveOpen("=1+");
    await controller.openDocument(NOTE);
    await turns();
    expect(viewports()).toHaveLength(1);
    const now = components();
    const next = Object.assign(Object.create(now) as object, { root: openVaultRoot(), uiOn: (ui: string) => ui !== "editors/grid" });
    await componentsChanged(next as never);
    expect(notices()).toContain(told("=1+"));
    expect(viewports()).toHaveLength(0);
    expect(sessions.holdsText()).toBe(false);
  });
});

it("un componente acceso o spento: la nota aperta rilegge le forme sintattiche, con la stessa superficie", async () => {
  const { controller } = await shell();
  const { componentsChanged } = await import("./state/document-controller-surfaces");
  const { panes } = await import("./state/document-controller-state");
  const { openVaultRoot } = await import("./state/vault");
  const { components } = await import("./state/components");
  await controller.openDocument(NOTE);
  await turns();
  const pane = [...panes.values()].find((each) => each.shown?.k === "doc" && each.shown.doc === NOTE)!;
  const { surface } = pane;
  const read = vi.spyOn(surface!, "setSyntaxForms" as never);
  await componentsChanged(Object.assign(Object.create(components()) as object, { root: openVaultRoot() }) as never);
  expect(pane.surface).toBe(surface);
  expect(read).toHaveBeenCalledTimes(1);
});

it("una formula che entra fra la rinomina della sessione e quella dei riquadri va nel file col nome nuovo", async () => {
  const { book, enter, answer, sessions, written, writtenTo } = await shell();
  book.hold(true);
  enter("=1+2");
  // La sessione cambia nome alla risposta del comando, i riquadri all'evento.
  sessions.rename(DOC, "bilancio.xlsx");
  await answer();
  // Sotto carico il salvataggio automatico è già passato, e svuota il giornale.
  expect(sessions.text("bilancio.xlsx") + written.join()).toContain("=1+2");
  expect(writtenTo).not.toContain(DOC);
});

describe("la scheda di un foglio su una lavagna", () => {
  /// La lavagna col foglio, e B2 della sua scheda aperta con `text` dentro.
  async function writingInCard(text: string, book?: Workbook) {
    const made = await shell(book);
    await made.closeTab();
    await turns();
    await made.controller.openDocument(BOARD);
    const card = () => document.querySelector<HTMLElement>('.canvas-node[data-node="foglio"]');
    const cell = () => card()?.querySelector<HTMLElement>('.grid-cell[data-row="1"][data-column="1"]') ?? null;
    await wait("la scheda del foglio", () => card()?.dataset.cardKind === "sheet", 15_000);
    document.querySelector<HTMLButtonElement>('[data-canvas-action="fit"]')!.click();
    await wait("le celle della scheda", () => cell() !== null, 15_000);
    cell()!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    const field = () => card()?.querySelector<HTMLElement>('[data-card-editor="compact"] .grid-cell-editor') ?? null;
    await wait("la cella si apre", () => field()?.hidden === false, 15_000);
    const editor = findTextEditorOrThrow(field()!);
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: text }, userEvent: "input" });
    return { ...made, editor };
  }

  it("la lavagna chiusa mentre l'host prova la formula: il file la riceve", async () => {
    const { book, editor, closeTab, answer, written, viewports, sessions } = await writingInCard("=1+2");
    book.hold(true);
    editor.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    const closed = closeTab();
    await turns();
    expect(sessions.get(DOC)).toBeDefined();
    await answer();
    await closed;
    await wait("il file la riceve", () => written.join().includes("=1+2"));
    await wait("la griglia della scheda si smonta", () => viewports().length === 0);
    expect(sessions.get(DOC)).toBeUndefined();
  });

  it("chiusa con una formula che non si legge: l'avviso la ridice", async () => {
    const { closeTab, written, viewports, sessions } = await writingInCard("=1+");
    await closeTab();
    await wait("l'avviso", () => notices().includes(t("canvas.card.refused_text", { text: "=1+", name: "conti" })));
    expect(viewports()).toHaveLength(0);
    expect(written.join()).not.toContain("=1+");
    expect(sessions.holdsText()).toBe(false);
  });

  it.each(["subito", "tardi"])("chiusa con una formula che l'host rifiuta %s: l'avviso la ridice, una volta", async (when) => {
    const { book, editor, closeTab, answer, viewports, sessions } =
      await writingInCard("=1+2", when === "subito" ? workbookHost({ serves: false }) : undefined);
    if (when === "tardi") {
      book.hold(true);
      editor.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
      book.failApply(REFUSED);
    }
    const closed = closeTab();
    await turns();
    if (when === "tardi") await answer();
    await closed;
    const said = t("canvas.card.refused_text", { text: "=1+2", name: "conti" });
    await wait("l'avviso", () => notices().includes(said));
    await turns(30);
    expect([...document.querySelectorAll(".toast")].filter((each) => each.textContent!.includes(said))).toHaveLength(1);
    expect(viewports()).toHaveLength(0);
    expect(sessions.get(DOC)).toBeUndefined();
  });
});
