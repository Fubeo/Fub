// @vitest-environment happy-dom
//
// **La shell intera**: dove finisce ciò che si è scritto in un foglio, in ogni
// posto in cui può trovarsi e con ogni risposta dell'host.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { workbookHost } from "./editors/grid/test-support";
import type { FakeHost } from "./host/fake";
import type { KnownVault } from "./host/contract";
import { DOC, NOTE, wait, turns, shell, toldTimes, REFUSED, closeSheetTab, closePane } from "./sheet-leaving-support";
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

/// Dove finisce ciò che si è scritto, per ogni posto in cui il foglio può
/// trovarsi e per ogni risposta dell'host.
describe("il testo è nel file, davanti o nell'avviso", () => {
  const places = ["in vista", "nascosta", "chiusa", "riquadro chiuso", "aperta altrove", "estensione cambiata"];
  /// Le risposte tardive passano prima dal silenzio, che si prova anche lui.
  const answers = ["tace, poi accetta", "rifiuta subito", "tace, poi rifiuta"];
  const cases = places.flatMap((place) => answers.map((said) => [place, said] as const));

  it.each(cases)("scheda %s, l'host %s", async (place, said) => {
    const TEXT = "=1+2";
    const made = await shell(said === "rifiuta subito" ? workbookHost({ serves: false }) : undefined);
    const { host, book, layout, controller, sessions, written, viewports, enter, leaveOpen, answer } = made;
    const { strays, panes } = await import("./state/document-controller-state");
    if (place === "riquadro chiuso" || place === "aperta altrove") {
      const main = layout.layout.focus;
      const other = layout.split(main, "row")!;
      layout.openIn(other, place === "aperta altrove" ? DOC : NOTE);
      await controller.synchronize();
      if (place === "aperta altrove") await wait("i due fogli", () => viewports().length === 2);
      layout.focusPane(main);
      await turns();
    }
    if (said === "rifiuta subito") leaveOpen(TEXT);
    else {
      book.hold(true);
      enter(TEXT);
      if (said.includes("rifiuta")) book.failApply(REFUSED);
    }
    let gone: Promise<void> = Promise.resolve();
    if (place === "in vista" && said === "rifiuta subito") made.commit();
    if (place === "nascosta") await controller.openDocument(NOTE, { gesture: true });
    if (place === "chiusa" || place === "aperta altrove") gone = closeSheetTab(made);
    if (place === "riquadro chiuso") gone = closePane();
    if (place === "estensione cambiata") host.renameFromOutside(DOC, "conti.xlsm");
    await turns();
    if (said !== "rifiuta subito") {
      // Senza risposta il testo è contato: chi chiude o ricarica lo aspetta.
      expect(sessions.writesInFlight()).toBe(true);
      expect(toldTimes(TEXT)).toBe(0);
    }
    if (said !== "rifiuta subito") await answer();
    await gone;
    await turns(30);
    const doc = place === "estensione cambiata" ? "conti.xlsm" : DOC;
    if (sessions.get(doc)) await sessions.flush(doc);
    await turns();
    const strip = document.querySelector<HTMLElement>(".pane-editor .grid-notice:not([hidden])")?.textContent ?? "";
    const where = {
      file: written.join().includes(TEXT),
      front: strip.includes(TEXT),
      told: toldTimes(TEXT),
    };
    const entered = said.includes("accetta");
    expect(where).toEqual({ file: entered, front: !entered && place === "in vista", told: entered || place === "in vista" ? 0 : 1 });
    expect(box.asked).toBe(0);
    // Niente resta appeso: né nella sessione, né da parte, né nell'host.
    expect(sessions.holdsText() || sessions.writesInFlight()).toBe(false);
    expect(strays).toHaveLength(0);
    const sheets = ["chiusa", "riquadro chiuso"].includes(place) ? 0 : 1;
    expect(viewports()).toHaveLength(sheets);
    expect([...panes.values()].flatMap((each) => each.parked).filter((each) => each.tab.doc === doc)).toHaveLength(place === "nascosta" ? 1 : 0);
    expect(book.opened.length - book.closed.length).toBe(sheets);
  });
});
