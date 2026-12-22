// @vitest-environment happy-dom
//
// **La shell intera**: un testo del foglio che non entra quando nessuno lo ha più
// davanti si ridice, e il nome del file che cambia intanto non lo manda altrove.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { workbookHost } from "./editors/grid/test-support";
import type { FakeHost } from "./host/fake";
import type { KnownVault } from "./host/contract";
import { t } from "./i18n/strings";
import { DOC, NOTE, wait, turns, shell, notices, toldTimes, REFUSED, closeSheetTab, closePane } from "./sheet-leaving-support";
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

describe("un rifiuto che nessuno ha davanti si ridice, col testo, una volta", () => {
  it.each(["prima", "dopo"])("scheda nascosta, rifiutata %s della chiusura", async (when) => {
    const made = await shell();
    const { book, enter, controller, answer, viewports, sessions } = made;
    book.hold(true);
    enter("=1+2");
    await controller.openDocument(NOTE, { gesture: true });
    await turns();
    book.failApply(REFUSED);
    if (when === "prima") await answer();
    const closed = closeSheetTab(made);
    if (when === "dopo") await answer();
    await closed;
    await turns(30);
    expect(toldTimes("=1+2")).toBe(1);
    expect(viewports()).toHaveLength(0);
    expect(sessions.get(DOC)).toBeUndefined();
  });

  it("scheda nascosta che resta aperta: si dice al rifiuto, senza chiuderla", async () => {
    const { book, enter, controller, answer } = await shell();
    book.hold(true);
    enter("=1+2");
    await controller.openDocument(NOTE, { gesture: true });
    await turns();
    book.failApply(REFUSED);
    await answer();
    expect(toldTimes("=1+2")).toBe(1);
  });

  it("un valore già salvato quando l'host lo rifiuta a foglio nascosto: è nel file, e nessun avviso", async () => {
    const { book, enter, controller, answer, written } = await shell();
    book.hold(true);
    enter("8");
    await controller.openDocument(NOTE, { gesture: true });
    await turns();
    book.failApply(REFUSED);
    await answer();
    expect(written[written.length - 1]).toContain('"after":"8"');
    expect(toldTimes("8")).toBe(0);
  });

  it("un valore che il disco non ha preso e che l'host rifiuta a foglio nascosto: l'avviso lo ridice", async () => {
    const { host, book, enter, controller, answer, written } = await shell();
    const api = host.module.api as unknown as Record<string, unknown>;
    api.writeDocument = () => Promise.reject({ kind: "io", message: "disco pieno" });
    book.hold(true);
    enter("8");
    await controller.openDocument(NOTE, { gesture: true });
    await turns();
    book.failApply(REFUSED);
    await answer();
    expect(written).toEqual([]);
    expect(toldTimes("8")).toBe(1);
  });

  it("una cartella che non riceve formule: chiudendo la scheda la ridice", async () => {
    const { leaveOpen, closeTab, viewports, sessions } = await shell(workbookHost({ serves: false }));
    leaveOpen("=1+2");
    await closeTab();
    await turns();
    expect(toldTimes("=1+2")).toBe(1);
    expect(viewports()).toHaveLength(0);
    expect(sessions.get(DOC)).toBeUndefined();
  });

  it("una superficie che non sa avvisare, come un disegno: chiudendo la scheda l'avviso dice la ragione", async () => {
    const { leaveOpen, closeTab } = await shell(workbookHost({ serves: false }));
    leaveOpen("=1+2");
    const { panes } = await import("./state/document-controller-state");
    const buffer = [...panes.values()].find((each) => each.surface)!.surface!.buffer! as { watchRefused?: unknown };
    buffer.watchRefused = undefined;
    await closeTab();
    await turns();
    const lines = [...document.querySelectorAll(".toast")].map((each) => each.textContent ?? "").filter((each) => each.includes("conti"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("non riceve formule");
  });

  it("il foglio non riesce a tornare davanti: ciò che teneva si ridice, e la sessione non lo conta più", async () => {
    const { leaveOpen, controller, sessions, viewports, opened } = await shell();
    leaveOpen("=1+");
    await controller.openDocument(NOTE, { gesture: true });
    await turns();
    const { panes } = await import("./state/document-controller-state");
    const parked = [...panes.values()].flatMap((each) => each.parked).find((each) => each.tab.doc === DOC)!;
    parked.surface.setMode = () => { throw new Error("guasto"); };
    await controller.openDocument(DOC);
    await opened();
    expect(toldTimes("=1+")).toBe(1);
    expect(viewports()).toHaveLength(1);
    expect(sessions.holdsText()).toBe(false);
  });

  it("il riquadro si chiude mentre un disegno è in coda: l'avviso, e nessuna domanda", async () => {
    const { layout, controller, leaveOpen, sessions } = await shell();
    const right = layout.split(layout.layout.focus, "row")!;
    layout.openIn(right, NOTE);
    await controller.synchronize();
    layout.focusPane(layout.panes()[0]!);
    await turns();
    leaveOpen("=1+");
    const { enqueueDraw } = await import("./state/document-controller-draw");
    void enqueueDraw(() => new Promise<void>((resolve) => { setTimeout(resolve, 300); }));
    await closePane();
    await turns(30);
    expect(toldTimes("=1+")).toBe(1);
    expect(box.asked).toBe(0);
    expect(sessions.get(DOC)).toBeUndefined();
  });

  it("l'host tace, «Tienila», e rifiuta dopo: l'avviso ha il testo", async () => {
    const { layout, controller, book, enter, answer } = await shell();
    const right = layout.split(layout.layout.focus, "row")!;
    layout.openIn(right, NOTE);
    await controller.synchronize();
    layout.focusPane(layout.panes()[0]!);
    await turns();
    book.hold(true);
    enter("=1+2");
    box.confirm = false;
    await closePane();
    await wait("la domanda", () => box.asked === 1, 25_000);
    await turns();
    expect(toldTimes("=1+2")).toBe(0);
    book.failApply(REFUSED);
    await answer();
    expect(toldTimes("=1+2")).toBe(1);
  }, 60_000);
});

describe("il nome del file cambia estensione", () => {
  it("due volte prima del ridisegno: la modifica va nel nome di adesso, non in quello di mezzo", async () => {
    const { host, enter, sessions, writtenTo, opened } = await shell();
    host.renameFromOutside(DOC, "conti.xlsm");
    host.renameFromOutside("conti.xlsm", DOC);
    await opened();
    host.writeFromOutside("conti.xlsm", "");
    await sessions.read("conti.xlsm");
    enter("8");
    await turns();
    expect(sessions.text("conti.xlsm") ?? "").not.toContain("8");
    await sessions.flush("conti.xlsm");
    await sessions.flush(DOC);
    await opened();
    expect(writtenTo).not.toContain("conti.xlsm");
  });

  it("due volte con una formula che non si legge: si ridice una volta, col nome di adesso", async () => {
    const { host, leaveOpen, sessions } = await shell();
    leaveOpen("=1+");
    host.renameFromOutside(DOC, "conti.xlsm");
    host.renameFromOutside("conti.xlsm", "bilancio.xlsx");
    const said = t("document.refused_text", { name: "bilancio", text: "=1+" });
    await wait("l'avviso", () => notices().includes(said));
    await turns();
    expect(sessions.holdsText()).toBe(false);
  });

  it("mentre il foglio è da parte e scrive: finito, si smonta, e l'host ha un'istanza sola", async () => {
    const { host, book, enter, controller, answer, viewports, opened } = await shell();
    book.hold(true);
    enter("=1+2");
    await controller.openDocument(NOTE, { gesture: true });
    await turns();
    host.renameFromOutside(DOC, "conti.xlsm");
    await turns();
    await answer();
    expect(viewports()).toHaveLength(0);
    await controller.openDocument("conti.xlsm");
    await opened();
    expect(book.opened.length - book.closed.length).toBe(1);
  });
});
