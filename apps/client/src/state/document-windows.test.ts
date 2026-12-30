import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enterVaultVisit, state, vaultOpened, vaultOpens } from "./store";
import { forwardNotice } from "./kernel";
import { adoptDocumentWindows, closeDocumentWindowByLabel, drainDocumentWindows, openCurrentInNewWindow, pendingDocumentWindows, watchDocumentWindows } from "./document-windows";
import { DocumentWindowSilent, DocumentWindowUnsupported } from "./document-bridge";
import { mountCloseGuard } from "./close-guard";
import { declareShell, DESKTOP_CAPABILITIES, MOBILE_CAPABILITIES, type ClientShell } from "../platform/capabilities";

const MOBILE_SHELL: ClientShell = { id: "mobile", capabilities: MOBILE_CAPABILITIES };
const DESKTOP_SHELL: ClientShell = { id: "desktop", capabilities: DESKTOP_CAPABILITIES };

const fixture = vi.hoisted(() => ({
  api: {
    onDocumentWindowClosed: vi.fn(),
    onDocumentWindowCloseRequested: vi.fn(),
    openDocumentWindow: vi.fn(),
    closeDocumentWindow: vi.fn(),
    listDocumentWindows: vi.fn(),
  },
  sessions: {
    get: vi.fn(),
    flush: vi.fn(),
    flushDraft: vi.fn(),
    isDirty: vi.fn(),
    saveState: vi.fn(),
    // Nessuna superficie qui tiene testo per sé: lo prova `close-guard.test.ts`.
    recordHeld: vi.fn(async () => []),
    holdsText: vi.fn(() => false),
    writesInFlight: vi.fn(() => false),
    protectNow: vi.fn((): string[] => []),
  },
  attach: vi.fn(),
  arrive: vi.fn(),
  confirm: vi.fn(),
  notify: vi.fn(),
  said: vi.fn(),
  showsBytes: vi.fn(() => false),
  onClose: vi.fn(),
  flushBeforeClose: vi.fn(async (): Promise<string[]> => []),
}));
vi.mock("../host/ipc", () => ({ api: fixture.api, onClose: fixture.onClose }));
vi.mock("../platform/confirm", () => ({ confirm: fixture.confirm }));
vi.mock("./document-session", () => ({ documentSessions: fixture.sessions, flushBeforeClose: fixture.flushBeforeClose }));
vi.mock("./document-bridge", () => ({
  attachRemoteSurface: fixture.attach,
  awaitRemoteSurface: fixture.arrive,
  DocumentWindowUnsupported: class extends Error {},
  DocumentWindowSilent: class extends Error {},
  DocumentWindowRefused: class extends Error { constructor(readonly reason: string) { super(reason); } },
  FREEZE_WAIT_MS: 5000,
}));
vi.mock("./document-controller", () => ({
  showHeldDocuments: () => Promise.resolve(),
  showsFileBytes: fixture.showsBytes, textProfileFor: () => "markdown", freezeDocumentSurfaces: () => {},
}));
vi.mock("./layout", () => ({ activeDoc: () => null }));
vi.mock("../ui/notify", () => ({ notify: fixture.notify }));
vi.mock("../i18n/strings", () => ({
  t: (key: string, params?: Record<string, unknown>) => {
    fixture.said(key, params);
    return key;
  },
}));

const owner = { id: "nota.md", snapshot: () => ({ lifecycle: "open" }) };
let serial = 0;
type WindowEvent = { label: string; surface: string };
const events: { destroyed?: (event: WindowEvent) => void } = {};
let dispose = vi.fn(async () => {});
let freeze = vi.fn(async () => {});
let thaw = vi.fn();
let ownerClosed = (): boolean => false;
let lateAnswer = (): { kind: "drained" } | { kind: "refused"; reason: string } | null => null;

async function nextTurn(): Promise<void> {
  for (let n = 0; n < 8; n++) await Promise.resolve();
}

describe("native document-window close barrier", () => {
  let label: string;
  beforeEach(() => {
    serial++;
    label = `window-${serial}`;
    state.vaultRoot = "vault";
    state.currentDoc = `note-${serial}.md`;
    events.destroyed = undefined;
    fixture.notify.mockReset();
    fixture.sessions.get.mockReturnValue(owner);
    fixture.sessions.flush.mockReset().mockResolvedValue(false);
    fixture.sessions.flushDraft.mockReset().mockResolvedValue(undefined);
    fixture.sessions.isDirty.mockReturnValue(false);
    fixture.sessions.saveState.mockReturnValue(null);
    freeze = vi.fn(async () => {});
    thaw = vi.fn();
    dispose = vi.fn(async () => {});
    ownerClosed = () => false;
    lateAnswer = () => null;
    fixture.attach.mockReset().mockImplementation(async (doc: string, vault: string) => ({
      request: { surface: "document", channel: `channel-${serial}`, document: doc, vault, session: `session-${serial}`, surfaceId: `surface-${serial}`, profile: "markdown" },
      handle: { surfaceId: `surface-${serial}`, channel: `channel-${serial}`, freeze, thaw, dispose, ownerClosed: () => ownerClosed(), lateAnswer: () => lateAnswer() },
    }));
    fixture.api.onDocumentWindowClosed.mockReset().mockImplementation(async (handler: (event: WindowEvent) => void) => {
      events.destroyed = handler;
      return () => { events.destroyed = undefined; };
    });
    fixture.api.onDocumentWindowCloseRequested.mockReset().mockImplementation(async () => () => {});
    fixture.api.openDocumentWindow.mockReset().mockImplementation(async () => ({ label }));
    fixture.api.closeDocumentWindow.mockReset().mockResolvedValue(undefined);
    fixture.api.listDocumentWindows.mockReset().mockResolvedValue([]);
  });
  afterEach(() => {
    state.vaultRoot = "";
    state.currentDoc = null;
    expect(pendingDocumentWindows()).not.toContain(label);
  });

  it("attende save in corso, poi destruction nativa prima di rilasciare", async () => {
    await openCurrentInNewWindow();
    let completeSave: (dirty: boolean) => void = () => {};
    fixture.sessions.flush.mockImplementationOnce(() => new Promise<boolean>((resolve) => { completeSave = resolve; }));
    const first = closeDocumentWindowByLabel(label);
    const repeated = closeDocumentWindowByLabel(label);
    await nextTurn();
    expect(fixture.api.closeDocumentWindow).not.toHaveBeenCalled();
    expect(dispose).not.toHaveBeenCalled();
    completeSave(false);
    await nextTurn();
    expect(fixture.api.closeDocumentWindow).toHaveBeenCalledTimes(1);
    expect(pendingDocumentWindows()).toContain(label);
    expect(dispose).not.toHaveBeenCalled();
    events.destroyed?.({ label, surface: "document" });
    await expect(Promise.all([first, repeated])).resolves.toEqual([true, true]);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("un flush dirty vieta la chiusura e permette un nuovo tentativo", async () => {
    await openCurrentInNewWindow();
    fixture.sessions.flush.mockResolvedValueOnce(true);
    await expect(closeDocumentWindowByLabel(label)).resolves.toBe(false);
    expect(fixture.api.closeDocumentWindow).not.toHaveBeenCalled();
    expect(pendingDocumentWindows()).toContain(label);
    expect(thaw).toHaveBeenCalledOnce();
    const retried = closeDocumentWindowByLabel(label);
    await nextTurn();
    expect(fixture.api.closeDocumentWindow).toHaveBeenCalledTimes(1);
    events.destroyed?.({ label, surface: "document" });
    await expect(retried).resolves.toBe(true);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("il punto chiesto parte con la finestra", async () => {
    // Basta la richiesta: rifiutata, non lascia una finestra aperta ai casi dopo.
    fixture.attach.mockRejectedValueOnce(new DocumentWindowUnsupported("nota.md"));
    await openCurrentInNewWindow("nota.md", 42);
    expect(fixture.attach).toHaveBeenCalledWith("nota.md", expect.any(String), expect.any(Function), 42);
  });

  // I byte di un media non hanno un buffer da condividere; una tela o un foglio
  // hanno una superficie che la finestra non sa montare. In tutti e due i casi
  // la shell lo dice, invece di aprire una finestra sbagliata.
  it("un documento senza superficie di testo resta nella finestra principale", async () => {
    fixture.showsBytes.mockReturnValueOnce(true);
    await openCurrentInNewWindow("foto.png");
    expect(fixture.attach).not.toHaveBeenCalled();
    expect(fixture.notify).toHaveBeenCalledWith("windows.not_text", "info");

    fixture.attach.mockRejectedValueOnce(new DocumentWindowUnsupported("lavagna.canvas"));
    await openCurrentInNewWindow("lavagna.canvas");
    expect(fixture.api.openDocumentWindow).not.toHaveBeenCalled();
    expect(fixture.notify).toHaveBeenLastCalledWith("windows.not_text", "info");
  });

  // Una piattaforma con una finestra sola non ne apre altre, da qualunque voce
  // ci si arrivi: niente superficie remota, niente richiesta al backend.
  it("senza multipleWindows nessuna finestra viene chiesta", async () => {
    declareShell(MOBILE_SHELL);
    try {
      await openCurrentInNewWindow("nota.md");
      expect(fixture.attach).not.toHaveBeenCalled();
      expect(fixture.api.openDocumentWindow).not.toHaveBeenCalled();
      expect(fixture.notify).toHaveBeenCalledWith("windows.unavailable", "info");
    } finally {
      declareShell(DESKTOP_SHELL);
    }
  });

  // La rinomina sposta la stessa sessione sotto un altro id: la finestra
  // resta sua, si salva col nome nuovo e si chiude.
  it("una rinomina non scollega la finestra dalla sua sessione", async () => {
    const doc = state.currentDoc!;
    const renamed = { id: doc, snapshot: () => ({ lifecycle: "open" }) };
    fixture.sessions.get.mockImplementation((id: string) => (id === renamed.id ? renamed : undefined));
    await openCurrentInNewWindow();
    renamed.id = `rinominata-${serial}.md`;

    const closing = closeDocumentWindowByLabel(label);
    await nextTurn();
    expect(freeze).toHaveBeenCalledOnce();
    expect(fixture.sessions.flush).toHaveBeenCalledWith(renamed.id);
    expect(fixture.api.closeDocumentWindow).toHaveBeenCalledTimes(1);
    events.destroyed?.({ label, surface: "document" });
    await expect(closing).resolves.toBe(true);
    expect(dispose).toHaveBeenCalledOnce();
    expect(fixture.notify).not.toHaveBeenCalled();
  });

  // Audit #513, scenario B: la finestra muore da sola (crash, chiusa dal
  // sistema). La sessione della finestra principale ha il testo: si salva da
  // lì, la finestra si lascia, e chi usa Fub sa che le ultime battute non
  // confermate dalla finestra possono mancare. Niente blocco per sempre.
  it("una finestra morta da sola si lascia dopo il salvataggio, e il cambio di vault riparte", async () => {
    await openCurrentInNewWindow();
    events.destroyed?.({ label, surface: "document" });
    await nextTurn();
    await nextTurn();
    expect(fixture.sessions.flush).toHaveBeenCalledOnce();
    expect(dispose).toHaveBeenCalledOnce();
    expect(pendingDocumentWindows()).not.toContain(label);
    expect(fixture.notify).toHaveBeenCalledWith("windows.closed_alone", "guasto");
    await expect(drainDocumentWindows()).resolves.toBe(true);
    expect(fixture.api.closeDocumentWindow).not.toHaveBeenCalled();
  });

  it("una finestra morta da sola con il salvataggio non confermato si lascia lo stesso e lo dice", async () => {
    await openCurrentInNewWindow();
    fixture.sessions.flush.mockResolvedValueOnce(true);
    events.destroyed?.({ label, surface: "document" });
    await nextTurn();
    await nextTurn();
    expect(fixture.sessions.flushDraft).toHaveBeenCalledOnce();
    expect(dispose).toHaveBeenCalledOnce();
    expect(pendingDocumentWindows()).not.toContain(label);
    expect(fixture.notify).toHaveBeenCalledWith("windows.closed_alone_unsaved", "guasto");
    await expect(drainDocumentWindows()).resolves.toBe(true);
  });

  it("una finestra morta mentre si apriva si lascia anche lei", async () => {
    fixture.api.openDocumentWindow.mockImplementationOnce(async () => {
      events.destroyed?.({ label, surface: "document" });
      return { label };
    });
    await openCurrentInNewWindow();
    await nextTurn();
    await nextTurn();
    expect(dispose).toHaveBeenCalledOnce();
    expect(pendingDocumentWindows()).not.toContain(label);
    await expect(drainDocumentWindows()).resolves.toBe(true);
  });

  // Il cambio di vault chiesto mentre la finestra morta si sta ancora
  // lasciando aspetta il suo salvataggio invece di dire di no.
  it("lo svuotamento aspetta la finestra morta che si sta lasciando", async () => {
    await openCurrentInNewWindow();
    let completeSave: (dirty: boolean) => void = () => {};
    fixture.sessions.flush.mockImplementationOnce(() => new Promise<boolean>((resolve) => { completeSave = resolve; }));
    events.destroyed?.({ label, surface: "document" });
    await nextTurn();
    const draining = drainDocumentWindows();
    await nextTurn();
    expect(dispose).not.toHaveBeenCalled();
    completeSave(false);
    await expect(draining).resolves.toBe(true);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("lo svuotamento aspetta la finestra che la sua X sta chiudendo", async () => {
    await openCurrentInNewWindow();
    let completeSave: (dirty: boolean) => void = () => {};
    fixture.sessions.flush.mockImplementationOnce(() => new Promise<boolean>((resolve) => { completeSave = resolve; }));
    const closing = closeDocumentWindowByLabel(label);
    await nextTurn();
    const drained = drainDocumentWindows();
    await nextTurn();
    completeSave(false);
    await nextTurn();
    events.destroyed?.({ label, surface: "document" });
    await expect(closing).resolves.toBe(true);
    await expect(drained).resolves.toBe(true);
    expect(fixture.notify).not.toHaveBeenCalled();
  });

  it("con una finestra che si sta ancora aprendo lo svuotamento dice di aspettare", async () => {
    let opened: (answer: { label: string }) => void = () => {};
    fixture.api.openDocumentWindow.mockImplementationOnce(() => new Promise((resolve) => { opened = resolve; }));
    const opening = openCurrentInNewWindow();
    await nextTurn();
    await expect(drainDocumentWindows()).resolves.toBe(false);
    expect(fixture.notify.mock.calls).toEqual([["windows.drain_opening", "info"]]);
    opened({ label });
    await opening;
    const drained = drainDocumentWindows();
    await vi.waitFor(() => expect(fixture.api.closeDocumentWindow).toHaveBeenCalledOnce());
    events.destroyed?.({ label, surface: "document" });
    await expect(drained).resolves.toBe(true);
  });

  it("se la seconda finestra non si chiude, l'avviso nomina la sua nota", async () => {
    const owners = new Map(["prima.md", "seconda.md"].map((id) => [id, { id, snapshot: () => ({ lifecycle: "open" }) }]));
    fixture.sessions.get.mockImplementation((id: string) => owners.get(id));
    const second = `${label}-b`;
    await openCurrentInNewWindow("prima.md");
    fixture.api.openDocumentWindow.mockImplementationOnce(async () => ({ label: second }));
    await openCurrentInNewWindow("seconda.md");
    fixture.api.closeDocumentWindow.mockImplementation(async ({ label: which }: { label: string }) => {
      if (which === second) throw new Error("occupata");
      events.destroyed?.({ label: which, surface: "document" });
    });
    fixture.said.mockClear();
    await expect(drainDocumentWindows()).resolves.toBe(false);
    expect(fixture.said).toHaveBeenCalledWith("windows.drain_failed", expect.objectContaining({ doc: "seconda.md" }));
    expect(pendingDocumentWindows()).toEqual([second]);
    fixture.api.closeDocumentWindow.mockImplementation(async ({ label: which }: { label: string }) => {
      events.destroyed?.({ label: which, surface: "document" });
    });
    await expect(drainDocumentWindows()).resolves.toBe(true);
  });

  it("chiusa da Fub con un errore del sistema, non dice che si è chiusa da sola", async () => {
    await openCurrentInNewWindow();
    fixture.api.closeDocumentWindow.mockImplementationOnce(async () => {
      events.destroyed?.({ label, surface: "document" });
      throw new Error("canale chiuso");
    });
    await expect(closeDocumentWindowByLabel(label)).resolves.toBe(false);
    await vi.waitFor(() => expect(pendingDocumentWindows()).not.toContain(label));
    await vi.waitFor(() => expect(fixture.notify).toHaveBeenCalledWith("windows.closed_asked", "info"));
    expect(fixture.notify.mock.calls.flat()).not.toContain("windows.closed_alone");
  });

  // Audit #513, scenario A: la nota della finestra è stata cancellata. Non
  // c'è niente da salvare: la finestra si chiude, con un avviso, sia dalla
  // sua X sia quando si cambia vault o si chiude Fub.
  it("la finestra di una nota cancellata si chiude senza salvare, con un avviso", async () => {
    let gone = false;
    const doc = state.currentDoc!;
    const deleted = { id: doc, snapshot: () => ({ lifecycle: gone ? "closed" : "open" }) };
    fixture.sessions.get.mockImplementation((id: string) => (id === doc && !gone ? deleted : undefined));
    ownerClosed = () => gone;
    await openCurrentInNewWindow();
    gone = true;

    const closing = closeDocumentWindowByLabel(label);
    await nextTurn();
    expect(freeze).not.toHaveBeenCalled();
    expect(fixture.sessions.flush).not.toHaveBeenCalled();
    expect(fixture.api.closeDocumentWindow).toHaveBeenCalledTimes(1);
    events.destroyed?.({ label, surface: "document" });
    await expect(closing).resolves.toBe(true);
    expect(dispose).toHaveBeenCalledOnce();
    expect(fixture.notify).toHaveBeenCalledWith("windows.closed_gone", "info");
  });

  // Rilasciata, anche la sessione salvata di una finestra si chiude: non per
  // questo la nota «non esiste più».
  it("lo svuotamento di una finestra viva salva e non dice che la nota è sparita", async () => {
    let released = false;
    ownerClosed = () => released;
    dispose = vi.fn(async () => { released = true; });
    await openCurrentInNewWindow();
    fixture.api.closeDocumentWindow.mockImplementationOnce(async () => {
      queueMicrotask(() => events.destroyed?.({ label, surface: "document" }));
    });

    await expect(drainDocumentWindows()).resolves.toBe(true);
    expect(freeze).toHaveBeenCalledOnce();
    expect(fixture.sessions.flush).toHaveBeenCalled();
    expect(dispose).toHaveBeenCalledOnce();
    expect(fixture.notify).not.toHaveBeenCalled();
  });

  it("lo svuotamento chiude la finestra di una nota cancellata", async () => {
    let gone = false;
    const doc = state.currentDoc!;
    const deleted = { id: doc, snapshot: () => ({ lifecycle: gone ? "closed" : "open" }) };
    fixture.sessions.get.mockImplementation((id: string) => (id === doc && !gone ? deleted : undefined));
    ownerClosed = () => gone;
    await openCurrentInNewWindow();
    gone = true;
    fixture.api.closeDocumentWindow.mockImplementationOnce(async () => {
      queueMicrotask(() => events.destroyed?.({ label, surface: "document" }));
    });

    await expect(drainDocumentWindows()).resolves.toBe(true);
    expect(freeze).not.toHaveBeenCalled();
    expect(fixture.sessions.flush).not.toHaveBeenCalled();
    expect(dispose).toHaveBeenCalledOnce();
  });

  describe("una finestra che non risponde più", () => {
    // La finestra è viva ma muta: nessun evento di chiusura, nessuna risposta
    // al congelamento. Il ponte lo dice dopo 5 s per ogni richiesta.
    const silentFreeze = (): Promise<void> => new Promise<void>((_resolve, reject) => {
      globalThis.setTimeout(() => reject(new DocumentWindowSilent("muta")), 5000);
    });
    const destroyOnClose = (): void => {
      fixture.api.closeDocumentWindow.mockImplementationOnce(async () => {
        queueMicrotask(() => events.destroyed?.({ label, surface: "document" }));
      });
    };
    beforeEach(() => {
      vi.useFakeTimers();
      // La guardia di chiusura ascolta `beforeunload` sulla finestra.
      vi.stubGlobal("window", new EventTarget());
      // Nessun campo ha il fuoco.
      vi.stubGlobal("document", { activeElement: null });
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    });

    // #513, residuo 1: chiudere Fub finisce entro il tempo limite. Il testo si
    // salva dalla sessione della finestra principale, la finestra si chiude, e
    // l'avviso dice che le ultime battute non confermate possono mancare.
    it("chiudere Fub finisce entro il tempo limite, salvando dalla finestra principale", async () => {
      await openCurrentInNewWindow();
      freeze.mockImplementation(silentFreeze);
      destroyOnClose();
      let first: (() => Promise<boolean>) | null = null;
      fixture.onClose.mockImplementationOnce(async (handler: () => Promise<boolean>) => {
        first = handler;
        return () => {};
      });
      const ports = { notify: vi.fn() };
      const unmount = mountCloseGuard(ports);
      await nextTurn();
      expect(first).not.toBeNull();

      let closed: boolean | null = null;
      void first!().then((value) => { closed = value; });
      await vi.advanceTimersByTimeAsync(14_999);
      expect(closed).toBeNull();
      expect(fixture.api.closeDocumentWindow).not.toHaveBeenCalled();
      expect(fixture.notify).toHaveBeenCalledWith("windows.hung_waiting", "info");
      await vi.advanceTimersByTimeAsync(1);
      expect(closed).toBe(true);
      expect(freeze).toHaveBeenCalledTimes(3);
      expect(fixture.sessions.flush).toHaveBeenCalled();
      expect(fixture.api.closeDocumentWindow).toHaveBeenCalledTimes(1);
      expect(dispose).toHaveBeenCalledOnce();
      expect(fixture.flushBeforeClose).toHaveBeenCalledOnce();
      expect(fixture.notify).toHaveBeenCalledWith("windows.hung_closed", "guasto");
      expect(fixture.notify).not.toHaveBeenCalledWith("windows.drain_failed", "guasto");
      expect(ports.notify).not.toHaveBeenCalled();
      expect(pendingDocumentWindows()).not.toContain(label);
      unmount();
    });

    // Il salvataggio dalla principale non confermato: il testo va in bozza e
    // resta nella sessione; la finestra muta si chiude lo stesso, dicendolo, e
    // la guardia di chiusura decide poi sul buffer come per ogni altro.
    it("con il salvataggio non confermato mette in bozza, chiude e lo dice", async () => {
      await openCurrentInNewWindow();
      freeze.mockImplementation(silentFreeze);
      fixture.sessions.flush.mockResolvedValue(true);
      destroyOnClose();
      const drained = drainDocumentWindows();
      await vi.advanceTimersByTimeAsync(15_000);
      await expect(drained).resolves.toBe(true);
      expect(fixture.sessions.flushDraft).toHaveBeenCalled();
      expect(dispose).toHaveBeenCalledOnce();
      expect(fixture.notify).toHaveBeenCalledWith("windows.hung_closed_unsaved", "guasto");
    });

    // Una finestra lenta che risponde prima del tempo limite si chiude come
    // sempre: niente salvataggio di ripiego, niente avviso di battute perse.
    it("una finestra lenta che risponde in tempo si chiude normalmente", async () => {
      await openCurrentInNewWindow();
      freeze.mockImplementationOnce(silentFreeze);
      destroyOnClose();
      const drained = drainDocumentWindows();
      await vi.advanceTimersByTimeAsync(5_000);
      await expect(drained).resolves.toBe(true);
      expect(freeze).toHaveBeenCalledTimes(2);
      expect(fixture.notify).toHaveBeenCalledWith("windows.hung_waiting", "info");
      expect(fixture.notify).not.toHaveBeenCalledWith("windows.hung_closed", "guasto");
      expect(dispose).toHaveBeenCalledOnce();
    });

    it("la X di una finestra muta la chiude dopo il tempo limite", async () => {
      await openCurrentInNewWindow();
      freeze.mockImplementation(silentFreeze);
      destroyOnClose();
      const closing = closeDocumentWindowByLabel(label);
      await vi.advanceTimersByTimeAsync(15_000);
      await expect(closing).resolves.toBe(true);
      expect(fixture.sessions.flush).toHaveBeenCalled();
      expect(fixture.notify).toHaveBeenCalledWith("windows.hung_closed", "guasto");
    });

    // Il tempo limite vale solo per il silenzio: una finestra che risponde con
    // un rifiuto resta aperta, come prima.
    it("un rifiuto che non è silenzio tiene la finestra aperta", async () => {
      await openCurrentInNewWindow();
      freeze.mockRejectedValueOnce(new Error("rifiutato"));
      await expect(drainDocumentWindows()).resolves.toBe(false);
      expect(fixture.api.closeDocumentWindow).not.toHaveBeenCalled();
      expect(pendingDocumentWindows()).toContain(label);
      expect(thaw).toHaveBeenCalledOnce();
      // Pulizia: la finestra si chiude davvero.
      destroyOnClose();
      await expect(drainDocumentWindows()).resolves.toBe(true);
    });

    // La conferma arrivata subito dopo il terzo tempo scaduto, prima della
    // distruzione: la coda è vuota davvero, la chiusura è quella di sempre.
    it("una conferma arrivata dopo il tempo limite chiude normalmente, senza avviso", async () => {
      await openCurrentInNewWindow();
      freeze.mockImplementation(silentFreeze);
      lateAnswer = () => ({ kind: "drained" });
      destroyOnClose();
      const drained = drainDocumentWindows();
      await vi.advanceTimersByTimeAsync(15_000);
      await expect(drained).resolves.toBe(true);
      expect(fixture.sessions.flush).toHaveBeenCalled();
      expect(fixture.sessions.flushDraft).not.toHaveBeenCalled();
      expect(fixture.api.closeDocumentWindow).toHaveBeenCalledTimes(1);
      expect(dispose).toHaveBeenCalledOnce();
      expect(fixture.notify).not.toHaveBeenCalledWith("windows.hung_closed", "guasto");
      expect(fixture.notify).not.toHaveBeenCalledWith("windows.hung_closed_unsaved", "guasto");
    });

    // Un rifiuto arrivato dopo il tempo limite resta un rifiuto: la finestra
    // ha testo suo, non si distrugge.
    it("un rifiuto arrivato dopo il tempo limite tiene la finestra aperta", async () => {
      await openCurrentInNewWindow();
      freeze.mockImplementation(silentFreeze);
      lateAnswer = () => ({ kind: "refused", reason: "Conflitto overlap: modifiche locali ancora nella finestra" });
      const closing = closeDocumentWindowByLabel(label);
      await vi.advanceTimersByTimeAsync(15_000);
      await expect(closing).resolves.toBe(false);
      expect(fixture.api.closeDocumentWindow).not.toHaveBeenCalled();
      expect(dispose).not.toHaveBeenCalled();
      expect(pendingDocumentWindows()).toContain(label);
      // Pulizia: la finestra si chiude davvero.
      freeze.mockImplementation(async () => {});
      lateAnswer = () => null;
      destroyOnClose();
      await expect(drainDocumentWindows()).resolves.toBe(true);
    });
  });
});

// Una ricarica della pagina principale, o un ripristino: le finestre di
// documento restano, e la pagina nuova non le ha aperte lei.
describe("le finestre rimaste da una pagina di prima", () => {
  let label: string;
  let answer: () => void;
  let attachLeft: ReturnType<typeof vi.fn<() => Promise<unknown>>>;
  let stop: ReturnType<typeof vi.fn>;
  let requested: ((event: WindowEvent) => void) | undefined;
  let closed: ((event: WindowEvent) => void) | undefined;
  const left = (vault = "vault") => ({ surface: "document", channel: `left-${label}`, document: "nota.md",
    vault, session: "s", surfaceId: `left-${label}`, profile: "markdown" });
  /// L'host distrugge la finestra e lo dice, come quello vero.
  const destroys = (): void => {
    fixture.api.closeDocumentWindow.mockImplementation(async () => { closed?.({ label, surface: "document" }); });
  };
  beforeEach(() => {
    label = `left-${++serial}`;
    enterVaultVisit("vault");
    fixture.notify.mockReset();
    fixture.confirm.mockReset().mockResolvedValue(false);
    fixture.sessions.get.mockReturnValue(owner);
    fixture.sessions.flush.mockReset().mockResolvedValue(false);
    fixture.sessions.isDirty.mockReturnValue(false);
    fixture.sessions.saveState.mockReturnValue(null);
    freeze = vi.fn(async () => {});
    dispose = vi.fn(async () => {});
    stop = vi.fn();
    attachLeft = vi.fn<() => Promise<unknown>>(async () => ({ request: left(), handle: { surfaceId: `left-${label}`, channel: `left-${label}`,
      freeze, thaw: vi.fn(), dispose, doc: () => "nota.md", ownerClosed: () => false, lateAnswer: () => null } }));
    fixture.arrive.mockReset().mockImplementation(() => ({
      answered: new Promise<void>((resolve) => { answer = resolve; }), attach: attachLeft, stop,
    }));
    fixture.api.listDocumentWindows.mockReset().mockResolvedValue([{ label, request: left() }]);
    fixture.api.onDocumentWindowClosed.mockReset().mockImplementation(async (handler: typeof closed) => {
      closed = handler;
      return () => { closed = undefined; };
    });
    fixture.api.onDocumentWindowCloseRequested.mockReset().mockImplementation(async (handler: typeof requested) => {
      requested = handler;
      return () => { requested = undefined; };
    });
    fixture.api.closeDocumentWindow.mockReset();
    destroys();
  });
  afterEach(() => {
    vi.useRealTimers();
    expect(pendingDocumentWindows()).toEqual([]);
    // Rilasciati gli ascoltatori: nessuna finestra resta dietro.
    expect([closed, requested]).toEqual([undefined, undefined]);
    state.vaultRoot = "";
  });

  it("chi risponde si riprende, e la sua X salva e chiude", async () => {
    await adoptDocumentWindows();
    expect(pendingDocumentWindows()).toEqual([label]);
    answer();
    await nextTurn();
    expect(attachLeft).toHaveBeenCalledOnce();
    requested?.({ label, surface: "document" });
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledOnce());
    expect(freeze).toHaveBeenCalledOnce();
    expect(fixture.sessions.flush).toHaveBeenCalledWith("nota.md");
    expect(fixture.confirm).not.toHaveBeenCalled();
  });

  it("chiedere due volte non la riprende due volte", async () => {
    await Promise.all([adoptDocumentWindows(), adoptDocumentWindows()]);
    answer();
    await nextTurn();
    await adoptDocumentWindows();
    expect(fixture.arrive).toHaveBeenCalledOnce();
    expect(await drainDocumentWindows()).toBe(true);
  });

  it("chi svuota le finestre la trova anche se nessuno l'aveva ancora ripresa", async () => {
    const draining = drainDocumentWindows();
    await vi.waitFor(() => expect(fixture.arrive).toHaveBeenCalled());
    answer();
    expect(await draining).toBe(true);
    expect(freeze).toHaveBeenCalledOnce();
    expect(fixture.sessions.flush).toHaveBeenCalled();
    expect(fixture.api.closeDocumentWindow).toHaveBeenCalledWith({ label });
  });

  it("muta, si chiude solo se la persona dice di sì", async () => {
    vi.useFakeTimers();
    await adoptDocumentWindows();
    const kept = closeDocumentWindowByLabel(label);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await kept).toBe(false);
    expect(fixture.confirm).toHaveBeenCalledWith("windows.stray.silent", expect.objectContaining({ danger: true }));
    expect(fixture.api.closeDocumentWindow).not.toHaveBeenCalled();

    fixture.confirm.mockResolvedValue(true);
    const gone = drainDocumentWindows();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await gone).toBe(true);
    expect(fixture.api.closeDocumentWindow).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalled();
  });

  it("se risponde mentre si decide, si salva invece di buttarla", async () => {
    vi.useFakeTimers();
    await adoptDocumentWindows();
    let decide: (yes: boolean) => void = () => {};
    fixture.confirm.mockImplementation(() => new Promise<boolean>((resolve) => { decide = resolve; }));
    const closing = closeDocumentWindowByLabel(label);
    await vi.advanceTimersByTimeAsync(5000);
    answer();
    await vi.advanceTimersByTimeAsync(0);
    decide(true);
    expect(await closing).toBe(true);
    expect(freeze).toHaveBeenCalledOnce();
    expect(fixture.sessions.flush).toHaveBeenCalled();
  });

  it("di un altro vault: il cambio di vault la lascia, l'uscita chiede, e aprire il suo la riprende", async () => {
    fixture.api.listDocumentWindows.mockResolvedValue([{ label, request: left("altro") }]);
    expect(await drainDocumentWindows()).toBe(true);
    expect(fixture.arrive).not.toHaveBeenCalled();
    expect(await drainDocumentWindows("app")).toBe(false);
    expect(fixture.confirm).toHaveBeenCalledWith("windows.stray.elsewhere", expect.anything());
    expect(fixture.api.closeDocumentWindow).not.toHaveBeenCalled();

    state.vaultRoot = "altro";
    await adoptDocumentWindows();
    expect(fixture.arrive).toHaveBeenCalledOnce();
    answer();
    await nextTurn();
    expect(await drainDocumentWindows("app")).toBe(true);
  });

  it("la nota che non si riprende lo dice, tiene la finestra, e la X chiede", async () => {
    attachLeft.mockRejectedValue(new Error("non c'è"));
    await adoptDocumentWindows();
    answer();
    await nextTurn();
    expect(fixture.notify).toHaveBeenCalledWith("windows.adopt_failed", "guasto");
    expect(stop).toHaveBeenCalled();
    expect(pendingDocumentWindows()).toEqual([label]);
    fixture.confirm.mockResolvedValue(true);
    expect(await closeDocumentWindowByLabel(label)).toBe(true);
    // Ha risposto: «non risponde» sarebbe falso.
    expect(fixture.confirm).toHaveBeenCalledWith("windows.stray.unlinked", expect.anything());
  });

  it("chiusa da sola prima di rispondere, lo dice e non resta in elenco", async () => {
    await adoptDocumentWindows();
    closed?.({ label, surface: "document" });
    expect(fixture.notify).toHaveBeenCalledWith("windows.closed_alone", "guasto");
    expect(pendingDocumentWindows()).toEqual([]);
  });

  it("chiusa da sola mentre la si riprende, salva ciò che era arrivato", async () => {
    let finish: () => void = () => {};
    const made: unknown = await attachLeft();
    attachLeft.mockImplementation(async () => { await new Promise<void>((resolve) => { finish = resolve; }); return made; });
    await adoptDocumentWindows();
    answer();
    await nextTurn();
    closed?.({ label, surface: "document" });
    expect(stop).not.toHaveBeenCalled();
    finish();
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledOnce());
    expect(fixture.sessions.flush).toHaveBeenCalled();
    await vi.waitFor(() => expect(fixture.notify).toHaveBeenCalledWith("windows.closed_alone", "guasto"));
  });

  it("un salvataggio che non riesce la tiene aperta", async () => {
    await adoptDocumentWindows();
    answer();
    await nextTurn();
    fixture.sessions.flush.mockResolvedValueOnce(true);
    expect(await drainDocumentWindows()).toBe(false);
    expect(fixture.api.closeDocumentWindow).not.toHaveBeenCalled();
    expect(pendingDocumentWindows()).toEqual([label]);
    expect(await drainDocumentWindows()).toBe(true);
  });

  it("più X sulla stessa finestra muta sono un'attesa e una domanda sole", async () => {
    vi.useFakeTimers();
    await adoptDocumentWindows();
    let decide: (yes: boolean) => void = () => {};
    fixture.confirm.mockImplementation(() => new Promise<boolean>((resolve) => { decide = resolve; }));
    const first = closeDocumentWindowByLabel(label);
    await vi.advanceTimersByTimeAsync(2000);
    const second = closeDocumentWindowByLabel(label);
    await vi.advanceTimersByTimeAsync(3000);
    decide(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await Promise.all([first, second])).toEqual([false, false]);
    expect(fixture.confirm).toHaveBeenCalledOnce();
    fixture.confirm.mockResolvedValue(true);
    const gone = drainDocumentWindows();
    await vi.advanceTimersByTimeAsync(5000); // Nemmeno lo svuotamento aspetta due volte.
    expect(await gone).toBe(true);
  });

  describe("mentre un vault si apre", () => {
    const turn = {};
    /// Ciò che si chiede alla persona, nell'ordine.
    const asked = (): unknown[] => fixture.confirm.mock.calls.map(([sentence]) => sentence);
    beforeEach(() => {
      vi.useFakeTimers();
      vaultOpens(turn);
    });
    afterEach(() => {
      vaultOpened(turn);
      if (pendingDocumentWindows().includes(label)) closed?.({ label, surface: "document" });
    });

    it("si chiama subito, ma il confronto aspetta la fine, anche se l'elenco arriva nel mezzo", async () => {
      let listed: () => void = () => {};
      const request = left();
      fixture.api.listDocumentWindows.mockImplementationOnce(async () => {
        await new Promise<void>((resolve) => { listed = resolve; });
        return [{ label, request }];
      });
      state.vaultRoot = "";
      const early = adoptDocumentWindows(); // La domanda dell'avvio, ancora senza vault.
      enterVaultVisit("vault");
      listed();
      await early;
      expect(fixture.arrive).toHaveBeenCalledOnce();
      answer();
      await nextTurn();
      expect(attachLeft).not.toHaveBeenCalled();
      vaultOpened(turn);
      await nextTurn();
      expect(attachLeft).toHaveBeenCalledOnce();
      expect(await drainDocumentWindows()).toBe(true);
    });

    it.each(["X", "uscita"])("%s con un'apertura lenta: chi ha risposto non è muta, e si salva senza chiedere", async (way) => {
      const closing = way === "X" ? closeDocumentWindowByLabel(label) : drainDocumentWindows("app");
      await vi.advanceTimersByTimeAsync(0);
      expect(fixture.arrive).toHaveBeenCalledOnce();
      answer();
      await vi.advanceTimersByTimeAsync(9000);
      expect(fixture.confirm).not.toHaveBeenCalled();
      vaultOpened(turn);
      expect(await closing).toBe(true);
      expect(fixture.confirm).not.toHaveBeenCalled();
      expect(fixture.sessions.flush).toHaveBeenCalled();
    });

    it("se non risponde alla chiamata è muta, e lo si dice", async () => {
      const closing = closeDocumentWindowByLabel(label);
      await vi.advanceTimersByTimeAsync(4900);
      expect(fixture.arrive).toHaveBeenCalledOnce();
      expect(fixture.confirm).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(100);
      expect(await closing).toBe(false);
      expect(asked()).toEqual(["windows.stray.silent"]);
    });

    it("un'apertura che non finisce lascia chiudere, dicendo com'è", async () => {
      const closing = closeDocumentWindowByLabel(label);
      await vi.advanceTimersByTimeAsync(0);
      answer();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await closing).toBe(false);
      expect(asked()).toEqual(["windows.stray.opening"]);
      fixture.confirm.mockResolvedValue(true);
      const gone = closeDocumentWindowByLabel(label);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await gone).toBe(true);
      expect(fixture.api.closeDocumentWindow).toHaveBeenCalledOnce();
    });

    it("se l'apertura finisce mentre si decide, si salva invece di buttarla", async () => {
      let decide: (yes: boolean) => void = () => {};
      fixture.confirm.mockImplementation(() => new Promise<boolean>((resolve) => { decide = resolve; }));
      const closing = closeDocumentWindowByLabel(label);
      await vi.advanceTimersByTimeAsync(0);
      answer();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(asked()).toEqual(["windows.stray.opening"]);
      let attached: () => void = () => {};
      const made = await attachLeft();
      attachLeft.mockImplementation(async () => { await new Promise<void>((resolve) => { attached = resolve; }); return made; });
      vaultOpened(turn);
      await nextTurn();
      decide(true);
      await nextTurn();
      attached();
      expect(await closing).toBe(true);
      expect(freeze).toHaveBeenCalledOnce();
      expect(fixture.sessions.flush).toHaveBeenCalled();
    });

    it("la X all'avvio non dice «di un altro vault» finché non si sa quale si apre", async () => {
      state.vaultRoot = "";
      const closing = closeDocumentWindowByLabel(label);
      await vi.advanceTimersByTimeAsync(6000);
      expect(fixture.confirm).not.toHaveBeenCalled();
      enterVaultVisit("vault");
      vaultOpened(turn);
      await vi.advanceTimersByTimeAsync(0);
      expect(fixture.arrive).toHaveBeenCalledOnce();
      answer();
      expect(await closing).toBe(true);
      expect(fixture.confirm).not.toHaveBeenCalled();
      expect(fixture.sessions.flush).toHaveBeenCalled();
    });

    it("la X all'avvio di una finestra davvero di un altro vault lo dice ad apertura finita", async () => {
      state.vaultRoot = "";
      const closing = closeDocumentWindowByLabel(label);
      await vi.advanceTimersByTimeAsync(0);
      enterVaultVisit("altro");
      vaultOpened(turn);
      await vi.advanceTimersByTimeAsync(0);
      expect(await closing).toBe(false);
      expect(asked()).toEqual(["windows.stray.elsewhere"]);
      expect(fixture.arrive).not.toHaveBeenCalled();
    });

    it("chiamata per un vault che poi non è quello, torna ad aspettare il suo", async () => {
      await adoptDocumentWindows();
      answer();
      enterVaultVisit("altro");
      vaultOpened(turn);
      await nextTurn();
      expect(attachLeft).not.toHaveBeenCalled();
      expect(stop).toHaveBeenCalledOnce();
      expect(fixture.notify).not.toHaveBeenCalled();
      enterVaultVisit("vault");
      await adoptDocumentWindows();
      answer();
      expect(await drainDocumentWindows()).toBe(true);
    });
  });

  it("un sì detto per un altro vault non vale se intanto il suo si è aperto e lei tace", async () => {
    vi.useFakeTimers();
    state.vaultRoot = "";
    let decide: (yes: boolean) => void = () => {};
    fixture.confirm.mockImplementation(() => new Promise<boolean>((resolve) => { decide = resolve; }));
    const closing = closeDocumentWindowByLabel(label);
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.confirm).toHaveBeenLastCalledWith("windows.stray.elsewhere", expect.anything());
    enterVaultVisit("vault");
    decide(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fixture.api.closeDocumentWindow).not.toHaveBeenCalled();
    expect(fixture.confirm).toHaveBeenLastCalledWith("windows.stray.silent", expect.anything());
    decide(true);
    expect(await closing).toBe(true);
  });

  it.each(["document_renamed", "entry_renamed"] as const)("%s: una nota rinominata mentre la finestra taceva si riprende col nome nuovo", async (type) => {
    const unwatch = watchDocumentWindows();
    await vi.waitFor(() => expect(fixture.arrive).toHaveBeenCalled());
    const moved = (from: string, to: string): void =>
      forwardNotice({ event: { type, from, to }, origin: { actor: "user" } } as unknown as Parameters<typeof forwardNotice>[0]);
    moved("cartella/nota.md", "altra/nota.md");
    moved("diversa.md", "ancora.md");
    moved("altra/nota.md", "altra/nuova.md");
    answer();
    await vi.waitFor(() => expect(attachLeft).toHaveBeenCalledOnce());
    const named = (attachLeft.mock.calls[0] as unknown[])[1] as (doc: string) => string;
    expect(named("cartella/nota.md")).toBe("altra/nuova.md");
    expect(named("terza.md")).toBe("terza.md");
    expect(await drainDocumentWindows()).toBe(true);
    unwatch();
  });

  it("la X di un'altra finestra data mentre se ne apre una si serve appena l'apertura finisce", async () => {
    fixture.api.listDocumentWindows.mockResolvedValue([]);
    let born: (error: Error) => void = () => {};
    fixture.attach.mockResolvedValue({ request: left(), handle: { surfaceId: "nuova", channel: "nuova", freeze, thaw: vi.fn(), dispose,
      doc: () => "nota.md", ownerClosed: () => false, lateAnswer: () => null } });
    fixture.api.openDocumentWindow.mockImplementationOnce(() => new Promise((_, reject) => { born = reject; }));
    const opening = openCurrentInNewWindow("nota.md");
    await vi.waitFor(() => expect(fixture.api.openDocumentWindow).toHaveBeenCalled());
    requested?.({ label, surface: "document" });
    await nextTurn();
    expect(fixture.arrive).not.toHaveBeenCalled();
    fixture.api.listDocumentWindows.mockResolvedValue([{ label, request: left() }]);
    born(new Error("no"));
    await opening;
    await vi.waitFor(() => expect(fixture.arrive).toHaveBeenCalled());
    dispose.mockClear();
    answer();
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledOnce());
    expect(fixture.api.closeDocumentWindow).toHaveBeenCalledWith({ label });
  });

  it("se risponde mentre la si distrugge, ciò che aveva si salva e la chiusura riesce", async () => {
    vi.useFakeTimers();
    await adoptDocumentWindows();
    fixture.confirm.mockResolvedValue(true);
    fixture.api.closeDocumentWindow.mockImplementation(async () => {
      answer();
      await nextTurn();
      closed?.({ label, surface: "document" });
    });
    const gone = drainDocumentWindows();
    await vi.advanceTimersByTimeAsync(5000);
    await vi.advanceTimersByTimeAsync(0);
    expect(pendingDocumentWindows()).toEqual([]);
    expect(await gone).toBe(true);
    expect(fixture.notify).toHaveBeenCalledWith("windows.hung_closed", "guasto");
    expect(fixture.notify).not.toHaveBeenCalledWith("windows.closed_alone", "guasto");
    expect(fixture.sessions.flush).toHaveBeenCalled();
    expect(dispose).toHaveBeenCalledOnce();
    expect(fixture.api.closeDocumentWindow).toHaveBeenCalledOnce();
  });

  it("se la si riprende mentre la si distrugge, la chiusura non finisce prima del salvataggio", async () => {
    vi.useFakeTimers();
    const attached = await attachLeft();
    let read!: () => void;
    attachLeft.mockImplementation(() => new Promise((resolve) => { read = () => resolve(attached); }));
    await adoptDocumentWindows();
    fixture.confirm.mockResolvedValue(true);
    fixture.api.closeDocumentWindow.mockImplementation(async () => {
      answer();
      await nextTurn();
      closed?.({ label, surface: "document" });
    });
    let done = false;
    const closing = closeDocumentWindowByLabel(label).finally(() => { done = true; });
    await vi.advanceTimersByTimeAsync(5000);
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.api.closeDocumentWindow).toHaveBeenCalledOnce();
    expect(done).toBe(false); // La nota si sta ancora leggendo.
    read();
    expect(await closing).toBe(true);
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledOnce());
    expect(fixture.sessions.flush).toHaveBeenCalled();
  });

  it("se risponde e la distruzione fallisce, si chiude come tutte le altre", async () => {
    vi.useFakeTimers();
    await adoptDocumentWindows();
    fixture.confirm.mockResolvedValue(true);
    fixture.api.closeDocumentWindow.mockImplementationOnce(async () => {
      answer();
      await nextTurn();
      throw new Error("no");
    });
    const closing = closeDocumentWindowByLabel(label);
    await vi.advanceTimersByTimeAsync(5000);
    await vi.advanceTimersByTimeAsync(0);
    expect(await closing).toBe(true);
    expect(freeze).toHaveBeenCalledOnce();
    expect(fixture.sessions.flush).toHaveBeenCalled();
  });

  it("la X di una finestra nata mentre la pagina si ricaricava trova chi la ascolta", async () => {
    fixture.api.listDocumentWindows.mockResolvedValue([]);
    const stop = watchDocumentWindows();
    await vi.waitFor(() => expect(requested).toBeDefined());
    await nextTurn();
    fixture.api.listDocumentWindows.mockResolvedValue([{ label, request: left() }]);
    requested?.({ label, surface: "document" });
    await vi.waitFor(() => expect(fixture.arrive).toHaveBeenCalled());
    answer();
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledOnce());
    await nextTurn();
    expect(requested).toBeDefined(); // Resta in ascolto finché c'è la pagina.
    stop();
    expect([closed, requested]).toEqual([undefined, undefined]);
  });

  it("un elenco che l'host non dà si dice, e non ferma chi chiude", async () => {
    fixture.api.listDocumentWindows.mockRejectedValue(new Error("no"));
    expect(await drainDocumentWindows()).toBe(true);
    expect(fixture.notify).toHaveBeenCalledWith("windows.list_failed", "guasto");
  });
});
