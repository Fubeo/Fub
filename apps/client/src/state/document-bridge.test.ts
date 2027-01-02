// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as SessionModule from "./document-session";
import { operationFromText, type TextOperation } from "../editors/core/text-operation";
import { state } from "./store";
import { documentSessions } from "./document-session";
import { lend, unlend } from "./lend";
import { t } from "../i18n/strings";
import { attachChildBridge, attachRemoteSurface, awaitRemoteSurface, DocumentWindowRefused, DocumentWindowSilent, DocumentWindowUnsupported, FREEZE_WAIT_MS, isRemoteMessage, setDocumentWindowKeeper, setDocumentWindowNavigation, type ChildBridge, type MirroredTheme, type RemoteSurfaceHandle } from "./document-bridge";
import { mount } from "../theme/loader";
import { emit } from "./store";

/// Le porte che una prova pu\u00f2 guastare, e le bozze arrivate al disco.
const disk = vi.hoisted(() => ({
  writeFails: false,
  draftFails: false,
  /// Il testo che si legge dal disco, se non è quello di serie.
  text: null as string | null,
  drafts: [] as Array<{ id: string; text: string }>,
}));

vi.mock("./document-session", async (importOriginal) => {
  const real = await importOriginal<typeof SessionModule>();
  return {
    ...real,
    documentSessions: new real.DocumentSessionCollection({
      readDocument: async (id) => ({
        text: disk.text ?? (id.includes("crlf") ? "\ufeffa\r\nb" : "abc"),
        revision: "disk-1", format_id: "plain", source_kind: "text", text_kind: "source",
      }),
      openDocument: async (id) => ({
        text: disk.text ?? (id.includes("crlf") ? "\ufeffa\r\nb" : "abc"),
        revision: "disk-1", format_id: "plain", source_kind: "text", text_kind: "source",
      }),
      documentClosed: async () => {},
      writeDocument: async () => {
        if (disk.writeFails) throw new Error("disco pieno");
        return "disk-2";
      },
      resourceWrite: async () => ({ revision: "disk-2" }),
      saveDraft: async (id, text) => {
        if (disk.draftFails) throw new Error("disco pieno");
        disk.drafts.push({ id, text });
      },
      discardDraft: async () => {},
    }),
  };
});

class MemoryChannel {
  static peers = new Map<string, Set<MemoryChannel>>();
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  private closed = false;
  constructor(readonly name: string) {
    const peers = MemoryChannel.peers.get(name) ?? new Set<MemoryChannel>();
    peers.add(this);
    MemoryChannel.peers.set(name, peers);
  }
  postMessage(data: unknown): void {
    for (const peer of MemoryChannel.peers.get(this.name) ?? []) if (peer !== this) {
      const copy = structuredClone(data);
      queueMicrotask(() => { if (!peer.closed) peer.onmessage?.({ data: copy } as MessageEvent<unknown>); });
    }
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    const peers = MemoryChannel.peers.get(this.name);
    peers?.delete(this);
    if (peers?.size === 0) MemoryChannel.peers.delete(this.name);
  }
}

const PLAIN = (): string => "plain-text";

async function settle(): Promise<void> {
  for (let n = 0; n < 12; n++) await Promise.resolve();
}

describe("document-window protocol", () => {
  let children: ChildBridge[];
  let handles: RemoteSurfaceHandle[];
  let number = 0;
  let uuid = 0;
  const observeState = vi.fn();
  beforeEach(() => {
    observeState.mockClear();
    vi.stubGlobal("BroadcastChannel", MemoryChannel);
    uuid = 0;
    vi.stubGlobal("crypto", { randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, "0")}` });
    state.vaultRoot = "protocol-vault";
    children = [];
    handles = [];
    number++;
  });
  afterEach(async () => {
    for (const child of children) expect(child.dispose()).toBe(true);
    for (const handle of handles) await handle.dispose();
    expect(MemoryChannel.peers.size).toBe(0);
    state.vaultRoot = "";
    disk.writeFails = false;
    disk.draftFails = false;
    disk.drafts = [];
    disk.text = null;
    vi.unstubAllGlobals();
  });

  it("conserva l'ultima battuta, aspetta ack e mantiene history remota tipizzata", async () => {
    const doc = `${number}-pending.md`;
    const first = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    const second = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(first.handle, second.handle);
    expect(first.request.session).toBe(second.request.session);
    expect(first.request.channel).not.toBe(second.request.channel);
    let firstText = "";
    let secondText = "";
    const incoming: (TextOperation | null)[] = [];
    children.push(attachChildBridge(first.request, (text) => { firstText = text; }, () => firstText, observeState));
    children.push(attachChildBridge(second.request, (text, operation) => {
      secondText = text;
      incoming.push(operation);
    }, () => secondText, observeState));
    await settle();
    expect([firstText, secondText]).toEqual(["abc", "abc"]);
    const operation = operationFromText(firstText, "a😀bc");
    firstText = "a😀bc";
    children[0].sendEdit(firstText, operation);
    await first.handle.freeze();
    expect(observeState).toHaveBeenCalledWith({ kind: "frozen" });
    await settle();
    expect(documentSessions.text(doc)).toBe("a😀bc");
    expect(secondText).toBe("a😀bc");
    expect(incoming[incoming.length - 1]).toEqual(operation);
    expect(await documentSessions.flush(doc)).toBe(false);
    expect(documentSessions.isDirty(doc)).toBe(false);
  });

  it("preserva BOM, CRLF e offset UTF-16 durante un edit remoto", async () => {
    const doc = `${number}-crlf.md`;
    const { request, handle } = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(handle);
    let text = "";
    children.push(attachChildBridge(request, (next) => { text = next; }, () => text, observeState));
    await settle();
    expect(text).toBe("\ufeffa\r\nb");
    const after = "\ufeffa\r\nb😀";
    const operation = operationFromText(text.replace(/\r\n/g, "\n"), after.replace(/\r\n/g, "\n"));
    text = after;
    children[0].sendEdit(after, operation);
    await handle.freeze();
    expect(documentSessions.text(doc)).toBe(after);
  });

  it("rifiuta messaggi malformati e replay, senza applicare l'operazione due volte", async () => {
    const doc = `${number}-replay.md`;
    const { request, handle } = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(handle);
    let text = "";
    children.push(attachChildBridge(request, (value) => { text = value; }, () => text, observeState));
    await settle();
    const attacker = new MemoryChannel(request.channel);
    const id = { v: 1, doc, vault: request.vault, session: request.session, surfaceId: request.surfaceId };
    const malformed = { ...id, kind: "operation", epoch: "old", seq: 1, base: 0, revision: 1,
      operation: { beforeLength: 3, afterLength: 7, edits: [{ from: -1, to: 0, deleted: "", inserted: "BAD!" }] } };
    expect(isRemoteMessage(malformed)).toBe(false);
    attacker.postMessage(malformed);
    const edit = operationFromText(text, "abcd");
    text = "abcd";
    children[0].sendEdit(text, edit);
    await settle();
    expect(documentSessions.text(doc)).toBe("abcd");
    // Replaying the already accepted seq under a stale epoch cannot mutate the owner.
    attacker.postMessage({ ...id, kind: "operation", epoch: "old", seq: 1, base: 0, revision: 1, operation: edit });
    await settle();
    expect(documentSessions.text(doc)).toBe("abcd");
    attacker.close();
  });

  it("mantiene entrambi gli intenti se due superfici cambiano lo stesso intervallo", async () => {
    const doc = `${number}-overlap.md`;
    const first = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    const second = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(first.handle, second.handle);
    let left = "", right = "";
    let conflict = "";
    children.push(attachChildBridge(first.request, (value) => { left = value; }, () => left, observeState));
    children.push(attachChildBridge(second.request, (value) => { right = value; }, () => right,
      (change) => { if (change.kind === "error") conflict = change.reason ?? ""; }));
    await settle();
    const leftEdit = operationFromText(left, "aXc");
    const rightEdit = operationFromText(right, "aYc");
    left = "aXc";
    right = "aYc";
    children[0].sendEdit(left, leftEdit);
    children[1].sendEdit(right, rightEdit);
    await settle();
    expect(documentSessions.text(doc)).toBe("aXc");
    expect(right).toBe("aYc");
    expect(conflict).toBe(t("errors.bridge.diverged"));
    expect(children.map((child) => child.undelivered())).toEqual([false, true]);
    expect(children[1].dispose()).toBe(false);
    children[1].resolveConflict("mine");
    await settle();
    expect(documentSessions.text(doc)).toBe("aYc");
    expect(right).toBe("aYc");
  });

  // Le frasi che la finestra mostra vengono dai cataloghi: dicono che cosa fare,
  // non il nome interno del conflitto.
  describe.each([["it-IT"], ["en-US"]])("le ragioni di un fermo, in %s", (language) => {
    let said: string[];
    let text: string;
    const open = async (doc: string): Promise<ChildBridge> => {
      const only = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
      handles.push(only.handle);
      const child = attachChildBridge(only.request, (value) => { text = value; }, () => text,
        (change) => { if (change.kind === "error") said.push(change.reason ?? ""); });
      children.push(child);
      await settle();
      return child;
    };
    const write = (child: ChildBridge, next: string): void => {
      const operation = operationFromText(text, next);
      text = next;
      child.sendEdit(next, operation);
    };
    beforeEach(() => {
      said = [];
      text = "";
      vi.spyOn(navigator, "language", "get").mockReturnValue(language);
      vi.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => { vi.restoreAllMocks(); });

    it("una nota prestata a un'altra app dice di riprenderla, e poi il testo passa", async () => {
      const doc = `${number}-prestata-${language}.md`;
      const child = await open(doc);
      lend(doc, "Fogli");
      try {
        write(child, "abcd");
        await settle();
        const sentence = t("errors.bridge.locked", { resume: t("lend.resume"), keep: t("windows.keep_local") });
        expect(said).toEqual([sentence]);
        expect(sentence).toContain(language === "en-US" ? "open in another app" : "aperta in un'altra app");
        expect(console.warn).toHaveBeenCalledWith(expect.any(String), "Conflitto realigned");
        // «Conserva» troppo presto ridice la stessa cosa, e il testo resta qui.
        child.resolveConflict("mine");
        await settle();
        expect(said).toEqual([sentence, sentence]);
        expect(text).toBe("abcd");
        expect(documentSessions.text(doc)).toBe("abc");
      } finally {
        unlend(doc);
      }
      child.resolveConflict("mine");
      await settle();
      expect(documentSessions.text(doc)).toBe("abcd");
    });

    it("una nota che la principale non ha più dice di copiare il testo", async () => {
      const doc = `${number}-sparita-${language}.md`;
      const child = await open(doc);
      documentSessions.handleExternalRemoval(doc);
      write(child, "abcd");
      await settle();
      expect(said).toEqual([t("errors.bridge.note_gone")]);
      expect(text).toBe("abcd");
      // Anche la fotografia nuova rifiutata dice la stessa frase, non quella
      // scritta dalla finestra principale.
      child.resolveConflict("theirs");
      await settle();
      expect(said).toEqual([t("errors.bridge.note_gone"), t("errors.bridge.note_gone")]);
    });

    it("una modifica che non torna col testo della finestra dice la stessa frase due volte", async () => {
      const child = await open(`${number}-storta-${language}.md`);
      expect(() => child.sendEdit("altro", operationFromText("abc", "abcd"))).toThrow(t("errors.bridge.out_of_step"));
      expect(said).toEqual([t("errors.bridge.out_of_step")]);
    });
  });

  // «Scarta» nella finestra a parte: il testo della finestra va prima nella
  // Cronologia (lo conserva la finestra principale, col custode del ponte), e
  // si scarta soltanto dopo la risposta. Una conservazione mancata non scarta.
  describe("scartare il testo della finestra", () => {
    /// Una finestra il cui testo non è entrato nella sessione: «aYc» resta lì,
    /// la sessione ha «aXc».
    async function heldWindow(name: string): Promise<{ doc: string; child: ChildBridge; text: () => string }> {
      const doc = `${number}-${name}.md`;
      const first = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
      const second = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
      handles.push(first.handle, second.handle);
      let left = "", right = "";
      children.push(attachChildBridge(first.request, (value) => { left = value; }, () => left, observeState));
      const child = attachChildBridge(second.request, (value) => { right = value; }, () => right, observeState);
      children.push(child);
      await settle();
      const leftEdit = operationFromText(left, "aXc");
      const rightEdit = operationFromText(right, "aYc");
      left = "aXc";
      right = "aYc";
      children[0].sendEdit(left, leftEdit);
      child.sendEdit(right, rightEdit);
      await settle();
      expect(documentSessions.text(doc)).toBe("aXc");
      expect(right).toBe("aYc");
      return { doc, child, text: () => right };
    }
    afterEach(() => setDocumentWindowKeeper(null));

    it("con la Cronologia il testo va conservato prima, e solo dopo si scarta", async () => {
      const { doc, child, text } = await heldWindow("keep");
      let release: () => void = () => {};
      const kept: Array<{ doc: string; text: string; shown: string }> = [];
      setDocumentWindowKeeper({
        keeps: () => true,
        keep: (owner, value) => {
          kept.push({ doc: owner, text: value, shown: text() });
          return new Promise<void>((resolve) => { release = resolve; });
        },
      });
      expect(await child.discardKeeps()).toBe(true);
      const discarding = child.discardKeeping();
      await settle();
      expect(kept).toEqual([{ doc, text: "aYc", shown: "aYc" }]);
      // Finché la conservazione non risponde, il testo resta nella finestra.
      expect(text()).toBe("aYc");
      release();
      await discarding;
      await settle();
      expect(text()).toBe("aXc");
      expect(documentSessions.text(doc)).toBe("aXc");
    });

    it("una conservazione fallita non scarta niente e dice perché", async () => {
      const { doc, child, text } = await heldWindow("keep-failed");
      setDocumentWindowKeeper({ keeps: () => true, keep: () => Promise.reject(new Error("spazio dati pieno")) });
      await expect(child.discardKeeping()).rejects.toThrow("spazio dati pieno");
      await settle();
      expect(text()).toBe("aYc");
      expect(documentSessions.text(doc)).toBe("aXc");
      // Il conflitto resta da decidere: «Conserva» porta il testo nella sessione.
      child.resolveConflict("mine");
      await settle();
      expect(documentSessions.text(doc)).toBe("aYc");
    });

    it("senza la Cronologia la finestra lo sa, e la conservazione chiesta lo stesso non scarta", async () => {
      const { doc, child, text } = await heldWindow("no-history");
      expect(await child.discardKeeps()).toBe(false);
      await expect(child.discardKeeping()).rejects.toThrow();
      await settle();
      expect(text()).toBe("aYc");
      setDocumentWindowKeeper({ keeps: () => false, keep: () => Promise.resolve() });
      expect(await child.discardKeeps()).toBe(false);
      await expect(child.discardKeeping()).rejects.toThrow();
      expect(text()).toBe("aYc");
      // Lo scarto senza conservare resta quello di sempre, dopo la conferma.
      child.resolveConflict("theirs");
      await settle();
      expect(text()).toBe("aXc");
      expect(documentSessions.text(doc)).toBe("aXc");
    });

    it("i messaggi della conservazione hanno la loro forma", () => {
      const id = { v: 1, doc: "a.md", vault: "v", session: "s", surfaceId: "w" };
      expect(isRemoteMessage({ ...id, kind: "keep-probe", token: "t" })).toBe(true);
      expect(isRemoteMessage({ ...id, kind: "keep-probe", token: "" })).toBe(false);
      expect(isRemoteMessage({ ...id, kind: "keep-mode", token: "t", keeps: true })).toBe(true);
      expect(isRemoteMessage({ ...id, kind: "keep-mode", token: "t", keeps: "sì" })).toBe(false);
      expect(isRemoteMessage({ ...id, kind: "keep", token: "t", text: "" })).toBe(true);
      expect(isRemoteMessage({ ...id, kind: "keep", token: "t" })).toBe(false);
      expect(isRemoteMessage({ ...id, kind: "kept", token: "t" })).toBe(true);
      expect(isRemoteMessage({ ...id, kind: "keep-failed", token: "t", reason: "x" })).toBe(true);
      expect(isRemoteMessage({ ...id, kind: "keep-failed", token: "t" })).toBe(false);
    });
  });

  // La finestra a parte non ha IPC: il profilo lo decide il registro della
  // finestra principale prima di aprirla, e un documento senza superficie di
  // testo non apre niente e non lascia un prestito appeso.
  // La rinomina sposta la sessione sotto un altro id mentre la finestra è
  // aperta: le battute della finestra continuano ad arrivare a quella
  // sessione, il drain risponde e il rilascio chiude la sessione giusta.
  it("segue la sessione rinominata invece di rifiutarla", async () => {
    const doc = `${number}-prima.md`;
    const renamed = `${number}-dopo.md`;
    const { request, handle } = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(handle);
    let text = "";
    let conflict = "";
    children.push(attachChildBridge(request, (next) => { text = next; }, () => text,
      (change) => { if (change.kind === "error") conflict = change.reason ?? ""; }));
    await settle();

    expect(documentSessions.rename(doc, renamed)).toMatchObject({ kind: "renamed" });
    const edit = operationFromText(text, "abcd");
    text = "abcd";
    children[0].sendEdit(text, edit);
    await handle.freeze();
    expect(conflict).toBe("");
    expect(documentSessions.text(renamed)).toBe("abcd");

    const navigate = vi.fn();
    setDocumentWindowNavigation({ navigate });
    children[0].navigate({ kind: "path", path: "altra.md" });
    await settle();
    expect(navigate).toHaveBeenCalledWith({ kind: "path", path: "altra.md" }, renamed);
    setDocumentWindowNavigation(null);

    expect(await documentSessions.flush(renamed)).toBe(false);
    await handle.dispose();
    handles.pop();
    expect(documentSessions.get(renamed)).toBeUndefined();
  });

  // Audit #513, scenario C: dopo A→B il nome A è libero. Una nota nuova che si
  // chiama A apre la sua finestra, con una sessione sua, e le battute di
  // ciascuna finestra vanno alla sua nota.
  it("dopo una rinomina il nome di prima apre la finestra di una nota nuova", async () => {
    const doc = `${number}-vecchia.md`;
    const renamed = `${number}-spostata.md`;
    const first = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(first.handle);
    let moved = "";
    children.push(attachChildBridge(first.request, (next) => { moved = next; }, () => moved, observeState));
    await settle();
    expect(documentSessions.rename(doc, renamed)).toMatchObject({ kind: "renamed" });

    const second = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(second.handle);
    expect(second.request.session).not.toBe(first.request.session);
    let fresh = "";
    children.push(attachChildBridge(second.request, (next) => { fresh = next; }, () => fresh, observeState));
    await settle();

    const edit = operationFromText(fresh, "abc nuova");
    fresh = "abc nuova";
    children[1].sendEdit(fresh, edit);
    await second.handle.freeze();
    second.handle.thaw();
    expect(documentSessions.text(doc)).toBe("abc nuova");
    expect(documentSessions.text(renamed)).toBe("abc");
    expect(first.handle.ownerClosed()).toBe(false);
  });

  // Il prestito della finestra è della sessione, non del nome con cui la si è
  // aperta: dopo A→B chiudere la scheda di B non chiude la sessione che la
  // finestra mostra ancora, e il nome A lasciato libero non resta prestato a
  // nessuno. Chiusa la finestra, una nota nuova A aperta in finestra si
  // lascia del tutto: nessun prestito orfano, nessuna sessione tenuta viva.
  it("dopo una rinomina il prestito della finestra segue la sessione, non il nome di prima", async () => {
    const doc = `${number}-prestito.md`;
    const renamed = `${number}-prestito-dopo.md`;
    const first = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(first.handle);
    expect(documentSessions.rename(doc, renamed)).toMatchObject({ kind: "renamed" });

    // La scheda di B si chiude: la finestra tiene ancora la sessione.
    expect((await documentSessions.release(renamed)).kind).toBe("active");
    expect(first.handle.ownerClosed()).toBe(false);
    // Una nota nuova A, letta e lasciata da un riquadro, si chiude.
    await documentSessions.readForSurface(doc);
    expect((await documentSessions.release(doc)).kind).toBe("closed");

    await first.handle.dispose();
    handles.pop();
    expect(documentSessions.get(renamed)).toBeUndefined();

    const second = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    await second.handle.dispose();
    expect(documentSessions.get(doc)).toBeUndefined();
    expect(documentSessions.get(renamed)).toBeUndefined();
  });

  // #513, residuo 1: il silenzio ha il suo errore, distinto da un rifiuto, e
  // non lascia il congelamento appeso: dopo, la finestra si può rilasciare.
  it("una finestra che non risponde al congelamento finisce in DocumentWindowSilent", async () => {
    const doc = `${number}-muta.md`;
    const { handle } = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(handle);
    vi.useFakeTimers();
    try {
      const frozen = handle.freeze();
      const outcome = frozen.catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(FREEZE_WAIT_MS);
      expect(await outcome).toBeInstanceOf(DocumentWindowSilent);
    } finally {
      vi.useRealTimers();
    }
  });

  // Revisione di #513: una finestra in conflitto ha testo che la sessione non
  // ha. Al congelamento risponde di no, con la ragione: non tace, e quindi non
  // passa per muta né finisce distrutta col suo testo.
  it("una finestra in conflitto rifiuta il congelamento con la ragione e tiene il suo testo", async () => {
    const doc = `${number}-conflitto-chiusura.md`;
    const first = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    const second = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(first.handle, second.handle);
    let left = "", right = "";
    children.push(attachChildBridge(first.request, (value) => { left = value; }, () => left, observeState));
    const child = attachChildBridge(second.request, (value) => { right = value; }, () => right, observeState);
    children.push(child);
    await settle();
    left = "aXc";
    right = "aYc";
    children[0].sendEdit(left, operationFromText("abc", left));
    child.sendEdit(right, operationFromText("abc", right));
    await settle();
    vi.useFakeTimers();
    try {
      const outcome = second.handle.freeze().catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(FREEZE_WAIT_MS);
      const error = await outcome;
      expect(error).toBeInstanceOf(DocumentWindowRefused);
      expect(error).not.toBeInstanceOf(DocumentWindowSilent);
      expect((error as DocumentWindowRefused).reason).toMatch(/sovrapposte|Conflitto/);
      // Chi guarda la finestra principale legge una frase sua, non la causa.
      expect((error as Error).message).toBe(t("windows.error.refused"));
    } finally {
      vi.useRealTimers();
    }
    expect(right).toBe("aYc");
    expect(documentSessions.text(doc)).toBe("aXc");
    // Il conflitto resta da decidere, come prima: «Conserva» porta il testo.
    child.resolveConflict("mine");
    await settle();
    expect(documentSessions.text(doc)).toBe("aYc");
  });

  // La modifica era ancora in viaggio quando la finestra si è fermata per
  // chiudersi, e torna rifiutata: la finestra resta aperta e ci si può scegliere.
  it("una modifica rifiutata durante la chiusura lascia scegliere che cosa tenere", async () => {
    const doc = `${number}-conflitto-in-chiusura.md`;
    const first = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    const second = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(first.handle, second.handle);
    let left = "", right = "";
    children.push(attachChildBridge(first.request, (value) => { left = value; }, () => left, observeState));
    const child = attachChildBridge(second.request, (value) => { right = value; }, () => right, observeState);
    children.push(child);
    await settle();
    left = "aXc";
    right = "aYc";
    children[0].sendEdit(left, operationFromText("abc", left));
    child.sendEdit(right, operationFromText("abc", right));
    await expect(second.handle.freeze()).rejects.toBeInstanceOf(DocumentWindowRefused);
    expect(right).toBe("aYc");
    child.resolveConflict("mine");
    await settle();
    expect(documentSessions.text(doc)).toBe("aYc");
    // E adesso si chiude.
    await second.handle.freeze();
  });

  // Una finestra che ha scelto «tengo il mio» ha il testo in `recovery` e non
  // ha ancora la fotografia nuova. Se quella fotografia le viene rifiutata, il
  // testo resta suo: al congelamento risponde di no anche senza fotografia.
  it("una finestra con il testo da recuperare e senza fotografia rifiuta il congelamento", async () => {
    const doc = `${number}-recupero.md`;
    const first = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    const second = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(first.handle, second.handle);
    let left = "", right = "";
    const states: string[] = [];
    children.push(attachChildBridge(first.request, (value) => { left = value; }, () => left, observeState));
    const child = attachChildBridge(second.request, (value) => { right = value; }, () => right,
      (change) => { states.push(change.kind); });
    children.push(child);
    await settle();
    left = "aXc";
    right = "aYc";
    children[0].sendEdit(left, operationFromText("abc", left));
    child.sendEdit(right, operationFromText("abc", right));
    await settle();
    // La fotografia nuova arriva mentre il vault non è quello della finestra.
    state.vaultRoot = "altro-vault";
    child.resolveConflict("mine");
    await settle();
    state.vaultRoot = "protocol-vault";
    expect(states[states.length - 1]).toBe("error");
    await expect(second.handle.freeze()).rejects.toBeInstanceOf(DocumentWindowRefused);
    expect(right).toBe("aYc");
    expect(documentSessions.text(doc)).toBe("aXc");
    child.resolveConflict("mine");
    await settle();
    expect(documentSessions.text(doc)).toBe("aYc");
  });

  // Una conferma arrivata dopo il tempo limite vale ancora: chi svuota le
  // finestre la legge prima di distruggere. Un `thaw` o un `freeze` nuovo la
  // dimenticano.
  it("una conferma del congelamento arrivata in ritardo resta leggibile", async () => {
    const doc = `${number}-in-ritardo.md`;
    const { request, handle } = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(handle);
    const id = { v: 1, doc: request.document, vault: request.vault, session: request.session, surfaceId: request.surfaceId };
    // Una finestra lenta scritta a mano: saluta, poi risponde quando vuole.
    const slow = new MemoryChannel(request.channel);
    const heard: Array<Record<string, unknown>> = [];
    slow.onmessage = (event) => { heard.push(event.data as Record<string, unknown>); };
    slow.postMessage({ ...id, kind: "hello" });
    await settle();
    const snapshot = heard.find((message) => message.kind === "snapshot")!;
    vi.useFakeTimers();
    try {
      const outcome = handle.freeze().catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(FREEZE_WAIT_MS);
      expect(await outcome).toBeInstanceOf(DocumentWindowSilent);
      expect(handle.lateAnswer()).toBeNull();
      const freeze = heard.find((message) => message.kind === "freeze")!;
      slow.postMessage({ ...id, kind: "drain-ready", epoch: snapshot.epoch, token: freeze.token, seq: 0, revision: snapshot.revision });
      await vi.advanceTimersByTimeAsync(0);
      expect(handle.lateAnswer()).toEqual({ kind: "drained" });
      handle.thaw();
      expect(handle.lateAnswer()).toBeNull();
    } finally {
      vi.useRealTimers();
      slow.close();
    }
  });

  it("una modifica fatta altrove mentre la finestra si ferma non la fa passare per muta", async () => {
    vi.useFakeTimers();
    try {
      const doc = `${number}-incrocio.md`;
      const { request, handle } = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
      handles.push(handle);
      let text = "";
      children.push(attachChildBridge(request, (next) => { text = next; }, () => text, observeState));
      await settle();
      const freezing = handle.freeze();
      const outcome = freezing.then(() => "ferma", (error: unknown) => (error instanceof DocumentWindowSilent ? "muta" : error));
      // La conferma è partita, e prima che arrivi qui il testo cambia.
      await Promise.resolve();
      documentSessions.acceptSurfaceChange(doc, "altra", { text: "abcd", operation: operationFromText("abc", "abcd") });
      await settle();
      await vi.advanceTimersByTimeAsync(FREEZE_WAIT_MS);
      expect(await outcome).toBe("ferma");
      expect(text).toBe("abcd");
    } finally {
      vi.useRealTimers();
    }
  });

  it("tante battute in attesa di conferma arrivano tutte, nell'ordine", async () => {
    const doc = `${number}-raffica.md`;
    const { request, handle } = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(handle);
    let text = "";
    children.push(attachChildBridge(request, (next) => { text = next; }, () => text, observeState));
    await settle();
    const type = (next: string): void => {
      const operation = operationFromText(text, next);
      text = next;
      children[0].sendEdit(next, operation);
    };
    for (const letter of "defg") type(text + letter);
    // Una modifica di un'altra superficie, in testa, sposta quelle in attesa.
    documentSessions.acceptSurfaceChange(doc, "altra", { text: "Zabc", operation: operationFromText("abc", "Zabc") });
    await settle();
    type(`${text}h`);
    await handle.freeze();
    expect(text).toBe("Zabcdefgh");
    expect(documentSessions.text(doc)).toBe("Zabcdefgh");
  });

  // Una finestra ancora in caricamento quando si chiude Fub: il congelamento
  // la aspetta e le arriva subito dopo la sua fotografia, invece di essere
  // rifiutato.
  it("una finestra che saluta dopo la richiesta di congelamento la riceve e risponde", async () => {
    const doc = `${number}-in-arrivo.md`;
    const { request, handle } = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(handle);
    const frozen = handle.freeze();
    let text = "";
    const states: string[] = [];
    children.push(attachChildBridge(request, (next) => { text = next; }, () => text, (change) => { states.push(change.kind); }));
    await expect(frozen).resolves.toBeUndefined();
    expect(text).toBe("abc");
    expect(states).toContain("frozen");
    handle.thaw();
    await settle();
  });

  // Audit #513, scenario A: la nota della finestra sparisce. La finestra sa
  // che la sua sessione è chiusa per sempre; chiusa, non tocca la sessione
  // nuova che nel frattempo ha preso lo stesso nome.
  it("una finestra rimasta senza nota lo sa, e chiudendo non rilascia la nota nuova con lo stesso nome", async () => {
    const doc = `${number}-cancellata.md`;
    const orphan = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(orphan.handle);
    const closedBefore = orphan.handle.ownerClosed?.();
    expect(documentSessions.handleExternalRemoval(doc)).toMatchObject({ kind: "removed" });
    const closedAfter = orphan.handle.ownerClosed?.();

    await documentSessions.readForSurface(doc);
    const reborn = documentSessions.get(doc);
    expect(reborn?.snapshot().lifecycle).toBe("open");
    await orphan.handle.dispose();
    handles.pop();
    expect(documentSessions.get(doc)).toBe(reborn);
    expect([closedBefore, closedAfter]).toEqual([false, true]);
    expect((await documentSessions.release(doc)).kind).toBe("closed");
  });

  // La pagina principale si ricarica: il suo capo del canale muore senza dire
  // niente (o dicendo che se ne va), la sessione rinasce dal disco, e la
  // finestra è l'unica a sapere ciò che non era arrivato.
  describe("una pagina principale nuova", () => {
    const last = (states: string[]): string | undefined => states[states.length - 1];
    interface Left { doc: string; request: Awaited<ReturnType<typeof attachRemoteSurface>>["request"]; child: ChildBridge;
      text: () => string; type: (next: string) => void; states: string[]; die: () => Promise<void> }
    async function open(name: string): Promise<Left> {
      const doc = `${number}-${name}.md`;
      const { request, handle } = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
      const [main] = [...MemoryChannel.peers.get(request.channel)!];
      let text = "";
      const states: string[] = [];
      const child = attachChildBridge(request, (next) => { text = next; }, () => text, (next) => { states.push(next.kind); });
      children.push(child);
      await settle();
      return { doc, request, child, states, text: () => text,
        type: (next) => { const operation = operationFromText(text, next); text = next; child.sendEdit(next, operation); },
        // Il capo muore subito; la sessione si lascia, come alla fine della pagina.
        die: async () => { main.close(); await handle.dispose(); } };
    }
    async function reload(left: Left): Promise<RemoteSurfaceHandle> {
      const arrival = awaitRemoteSurface(left.request);
      await arrival.answered;
      const { handle } = await arrival.attach(PLAIN);
      handles.push(handle);
      await settle();
      return handle;
    }

    it("riceve le battute mai arrivate a quella di prima", async () => {
      const left = await open("mai-arrivate");
      await left.die();
      left.type("abcd");
      left.type("abcde");
      const handle = await reload(left);
      expect(documentSessions.text(left.doc)).toBe("abcde");
      expect(left.text()).toBe("abcde");
      expect(last(left.states)).toBe("ready");
      await handle.freeze(); // Si svuota e si chiude come ogni altra.
    });

    it("non riscrive ciò che era già sul disco e non era stato confermato", async () => {
      const left = await open("gia-salvate");
      await left.die();
      left.type("abcd");
      left.type("abcde");
      disk.text = "abcd";
      await reload(left);
      expect(documentSessions.text(left.doc)).toBe("abcde");
      expect(left.text()).toBe("abcde");
    });

    it("ricaricata due volte, il testo passa una volta sola", async () => {
      const left = await open("due-volte");
      await left.die();
      left.type("abcd");
      const interrupted = awaitRemoteSurface(left.request);
      await interrupted.answered;
      interrupted.stop(); // La seconda pagina muore prima di riprenderla.
      await reload(left);
      expect(documentSessions.text(left.doc)).toBe("abcd");
    });

    it("dopo un ripristino la finestra che non ha scritto mostra il file", async () => {
      const left = await open("ripristinata");
      await left.die();
      disk.text = "prima";
      await reload(left);
      expect(left.text()).toBe("prima");
      expect(last(left.states)).toBe("ready");
    });

    it("se il file dice altro la finestra chiede, tiene il suo testo, e «tengo il mio» lo passa", async () => {
      const left = await open("diversa");
      left.type("abcd");
      await settle();
      expect(documentSessions.text(left.doc)).toBe("abcd");
      await left.die();
      disk.text = "prima";
      await reload(left);
      expect(last(left.states)).toBe("error");
      expect(left.text()).toBe("abcd");
      expect(documentSessions.text(left.doc)).toBe("prima");
      left.child.resolveConflict("mine");
      await settle();
      expect(documentSessions.text(left.doc)).toBe("abcd");
      expect(last(left.states)).toBe("ready");
    });

    it("«tengo il mio» senza risposta torna una domanda davanti al file nuovo", async () => {
      const left = await open("scelta-a-meta");
      left.type("abcd");
      await settle();
      await left.die();
      disk.text = "prima";
      const handle = await reload(left);
      handles.pop();
      const [, main] = [...MemoryChannel.peers.get(left.request.channel)!];
      main.close();
      left.child.resolveConflict("mine");
      await handle.dispose();
      disk.text = "seconda";
      await reload(left);
      expect(last(left.states)).toBe("error");
      expect(left.text()).toBe("abcd");
      expect(documentSessions.text(left.doc)).toBe("seconda");
      left.child.resolveConflict("theirs");
      await settle();
      expect(left.text()).toBe("seconda");
    });

    it("una domanda già aperta resta una domanda, anche se il testo passerebbe da solo", async () => {
      const left = await open("domanda-aperta");
      await left.die();
      left.type("abcd");
      const { document: doc, vault, session, surfaceId, channel } = left.request;
      const port = new BroadcastChannel(channel);
      port.postMessage({ v: 1, doc, vault, session, surfaceId, kind: "snapshot-error", reason: "guasto" });
      await settle();
      port.close();
      expect(last(left.states)).toBe("error");
      await reload(left);
      expect(last(left.states)).toBe("error");
      expect(left.text()).toBe("abcd");
      expect(documentSessions.text(left.doc)).toBe("abc");
      left.child.resolveConflict("mine");
      await settle();
      expect(documentSessions.text(left.doc)).toBe("abcd");
    });

    it("la nota rinominata si riprende col nome di adesso", async () => {
      const left = await open("vecchio");
      const renamed = `${number}-nuovo.md`;
      await documentSessions.rename(left.doc, renamed);
      left.type("abcd");
      await settle();
      expect(documentSessions.text(renamed)).toBe("abcd");
      await left.die();
      disk.text = "abcd";
      const handle = await reload(left);
      expect(handle.doc()).toBe(renamed);
      expect(documentSessions.get(left.doc)).toBeFalsy();
      left.type("abcde");
      await settle();
      expect(documentSessions.text(renamed)).toBe("abcde");
    });

    it("senza risposta la finestra dice che è rimasta sola, e torna a scrivere quando qualcuno risponde", async () => {
      const left = await open("sola");
      await left.die();
      vi.useFakeTimers();
      try {
        left.type("abcd");
        await vi.advanceTimersByTimeAsync(4999);
        expect(last(left.states)).toBe("ready");
        await vi.advanceTimersByTimeAsync(1);
        expect(last(left.states)).toBe("lost");
        expect(left.child.undelivered()).toBe(true);
        expect(() => left.child.sendEdit("x", operationFromText("abcd", "x"))).toThrow();
      } finally {
        vi.useRealTimers();
      }
      await reload(left);
      expect(last(left.states)).toBe("ready");
      expect(documentSessions.text(left.doc)).toBe("abcd");
    });

    it("una pagina che se ne va lo dice subito", async () => {
      const left = await open("saluta");
      window.dispatchEvent(new Event("pagehide"));
      await settle();
      expect(last(left.states)).toBe("lost");
      await left.die();
      await reload(left);
      expect(last(left.states)).toBe("ready");
    });

    it("chi torna sulla finestra ferma scopre se di là c'è ancora qualcuno", async () => {
      const left = await open("ferma");
      vi.useFakeTimers();
      try {
        left.child.check();
        await vi.advanceTimersByTimeAsync(5000);
        expect(last(left.states)).toBe("ready");
        await left.die();
        left.child.check();
        await vi.advanceTimersByTimeAsync(5000);
        expect(last(left.states)).toBe("lost");
      } finally {
        vi.useRealTimers();
      }
      await reload(left);
    });

    it("un testo che la principale non aveva salvato non sparisce dalla finestra che lo mostra soltanto", async () => {
      disk.writeFails = true;
      disk.draftFails = true;
      const doc = `${number}-solo-mostrato.md`;
      await documentSessions.readForSurface(doc);
      const off = documentSessions.attachSurface(doc, { id: "riquadro", sync: () => {} });
      const operation = operationFromText("abc", "abc SOLO QUI");
      expect(documentSessions.acceptSurfaceChange(doc, "riquadro", { text: "abc SOLO QUI", operation }).kind).toBe("accepted");
      // La finestra nasce davanti alla nota già sporca, e lì non si scrive.
      const left = await open("solo-mostrato");
      expect(left.text()).toBe("abc SOLO QUI");
      off();
      await left.die();
      documentSessions.closeAll();
      await reload(left);
      expect(last(left.states)).toBe("error");
      expect(left.text()).toBe("abc SOLO QUI");
      left.child.resolveConflict("mine");
      await settle();
      expect(documentSessions.text(doc)).toBe("abc SOLO QUI");
    });

    it("un testo sostituito e non salvato (una bozza rientrata) non sparisce nemmeno lui", async () => {
      disk.writeFails = true;
      disk.draftFails = true;
      const left = await open("bozza-rientrata");
      documentSessions.get(left.doc)!.restoreDraft("dalla bozza", null);
      await settle();
      expect(left.text()).toBe("dalla bozza");
      await left.die();
      documentSessions.closeAll();
      await reload(left);
      expect(last(left.states)).toBe("error");
      expect(left.text()).toBe("dalla bozza");
      left.child.resolveConflict("theirs");
      await settle();
    });

    it("ripresa due volte, il testo che la principale non salva resta l'ultima copia", async () => {
      disk.writeFails = true;
      disk.draftFails = true;
      const left = await open("due-riprese");
      await left.die();
      documentSessions.closeAll();
      const session = await documentSessions.readForSurface(left.doc).then(() => documentSessions.get(left.doc)!);
      session.restoreDraft("abc", null); // Lo stesso testo, non salvato.
      const handle = await reload(left);
      handles.pop();
      const ends = [...MemoryChannel.peers.get(left.request.channel)!];
      ends[1].close();
      await handle.dispose();
      documentSessions.closeAll();
      disk.text = "altro";
      await reload(left);
      expect(last(left.states)).toBe("error");
      expect(left.text()).toBe("abc");
      left.child.resolveConflict("theirs");
      await settle();
    });

    it("un controllo fatto mentre la si riprende non la dice persa", async () => {
      const left = await open("ripresa-e-fuoco");
      await left.die();
      vi.useFakeTimers();
      try {
        const arrival = awaitRemoteSurface(left.request);
        await arrival.answered;
        left.child.check(); // Chi aspetta il saluto non risponde ad altro.
        await settle();
        handles.push((await arrival.attach(PLAIN)).handle);
        await settle();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(left.states).not.toContain("lost");
        left.type("abcd");
        await settle();
        expect(documentSessions.text(left.doc)).toBe("abcd");
      } finally {
        vi.useRealTimers();
      }
    });

    it("una rinomina fatta nella pagina nuova prima che la finestra risponda la porta col nome nuovo", async () => {
      const left = await open("rinominata-intanto");
      await left.die();
      const renamed = `${number}-nome-di-adesso.md`;
      const arrival = awaitRemoteSurface(left.request);
      await arrival.answered;
      const { handle } = await arrival.attach(PLAIN, (doc) => (doc === left.doc ? renamed : doc));
      handles.push(handle);
      await settle();
      expect(handle.doc()).toBe(renamed);
      expect(last(left.states)).toBe("ready");
    });

    it("la rinomina arriva alla finestra anche se la principale muore senza dire altro", async () => {
      const left = await open("prima-del-nome");
      const renamed = `${number}-dopo-il-nome.md`;
      expect(documentSessions.rename(left.doc, renamed).kind).toBe("renamed");
      await settle();
      await left.die();
      const handle = await reload(left);
      expect(handle.doc()).toBe(renamed);
      const { document: doc, vault, session, surfaceId } = left.request;
      const id = { v: 1, doc, vault, session, surfaceId, kind: "renamed" };
      expect(isRemoteMessage({ ...id, now: renamed })).toBe(true);
      expect(isRemoteMessage(id)).toBe(false);
    });
  });

  it("porta il profilo risolto e rifiuta un documento che non è testo", async () => {
    const board = `${number}-lavagna.canvas`;
    await expect(attachRemoteSurface(board, state.vaultRoot, () => null)).rejects.toBeInstanceOf(DocumentWindowUnsupported);
    // Nessun prestito appeso, nessun canale aperto, e la sessione letta per
    // decidere non resta aperta; quella che già serviva sì.
    expect(documentSessions.get(board)).toBeUndefined();
    const shown = `${number}-aperta.canvas`;
    await documentSessions.read(shown);
    await expect(attachRemoteSurface(shown, state.vaultRoot, () => null)).rejects.toBeInstanceOf(DocumentWindowUnsupported);
    expect(documentSessions.get(shown)).toBeDefined();
    expect((await documentSessions.release(shown)).kind).toBe("closed");
    expect(MemoryChannel.peers.size).toBe(0);

    const doc = `${number}-profilo.md`;
    const opened = await attachRemoteSurface(doc, state.vaultRoot, (source) => `${source.formatId}-${source.sourceKind}`);
    handles.push(opened.handle);
    expect(opened.request.profile).toBe("plain-text");
  });

  it("una finestra chiesta su un punto lo riceve una volta, dopo il testo", async () => {
    const doc = `${number}-punto.md`;
    const opened = await attachRemoteSurface(doc, state.vaultRoot, PLAIN, 7);
    handles.push(opened.handle);
    const seen: string[] = [];
    let text = "";
    const child = () => attachChildBridge(opened.request, (next) => { text = next; seen.push("testo"); }, () => text,
      observeState, undefined, (at) => seen.push(`punto ${at}`));
    const first = child();
    await settle();
    expect(seen).toEqual(["testo", "punto 7"]);
    // Ricaricata, la finestra non torna da sola al punto di partenza.
    first.dispose();
    children.push(child());
    await settle();
    expect(seen).toEqual(["testo", "punto 7", "testo"]);
  });

  it("manda il tema montato al saluto e a ogni cambio, e riporta i link cliccati", async () => {
    document.documentElement.dataset.theme = "dark";
    document.documentElement.dataset.contrast = "normal";
    mount(":root { --x: 1; }", "foglio");
    const doc = `${number}-tema.md`;
    const opened = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(opened.handle);
    const themes: MirroredTheme[] = [];
    let text = "";
    children.push(attachChildBridge(opened.request, (next) => { text = next; }, () => text, observeState, (theme) => themes.push(theme)));
    await settle();
    // Nessuna impostazione del tema scelta: le opzioni viaggiano vuote, non
    // assenti, così la finestra toglie quelle che aveva.
    const options = { attributes: {}, properties: {} };
    expect(themes).toEqual([{ light: "dark", contrast: "normal", layers: [{ layer: "foglio", text: ":root { --x: 1; }" }], options }]);

    document.documentElement.dataset.theme = "light";
    mount(":root { --y: 2; }", "pelle");
    emit("theme");
    await settle();
    expect(themes[1]).toEqual({ light: "light", contrast: "normal", layers: [
      { layer: "foglio", text: ":root { --x: 1; }" }, { layer: "pelle", text: ":root { --y: 2; }" },
    ], options });

    const navigate = vi.fn();
    setDocumentWindowNavigation({ navigate });
    children[0].navigate({ kind: "wikilink", page: "Altra", heading: null, block: "abc" });
    await settle();
    expect(navigate).toHaveBeenCalledWith({ kind: "wikilink", page: "Altra", heading: null, block: "abc" }, doc);
    // Il clic su una figura arriva come figura, non come wikilink: la finestra
    // principale la apre senza mai creare una nota. Una figura senza documento
    // non passa.
    children[0].navigate({ kind: "figure", doc: "Foto/scatto.photocraft" });
    children[0].navigate({ kind: "figure", doc: "" } as never);
    await settle();
    expect(navigate).toHaveBeenCalledWith({ kind: "figure", doc: "Foto/scatto.photocraft" }, doc);
    expect(navigate).toHaveBeenCalledTimes(2);
    setDocumentWindowNavigation(null);

    await opened.handle.dispose();
    handles.pop();
    emit("theme");
    await settle();
    expect(themes).toHaveLength(2);
    document.adoptedStyleSheets = [];
  });

  // #237 R01: la finestra di un documento che si chiude rilascia la sessione
  // senza guardarne l'esito. Con salvataggio e bozza guasti la sessione deve
  // restare viva e sporca nella finestra principale: è l'unica copia.
  it("chiudere la finestra con salvataggio e bozza guasti tiene viva la sessione sporca", async () => {
    const doc = `${number}-non-salvata.md`;
    const { request, handle } = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(handle);
    let text = "";
    children.push(attachChildBridge(request, (next) => { text = next; }, () => text, observeState));
    await settle();
    disk.writeFails = true;
    disk.draftFails = true;
    const edit = operationFromText(text, "abc testo non salvato");
    text = "abc testo non salvato";
    children[0].sendEdit(text, edit);
    await handle.freeze();

    expect(children.pop()!.dispose()).toBe(true);
    await handle.dispose();
    handles.pop();

    expect(disk.drafts).toEqual([]);
    expect(documentSessions.inspect(doc)).toMatchObject({ text: "abc testo non salvato", dirty: true });
    // Riaperta, la finestra mostra il testo della persona, non il disco.
    const again = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(again.handle);
    let reopened = "";
    children.push(attachChildBridge(again.request, (next) => { reopened = next; }, () => reopened, observeState));
    await settle();
    expect(reopened).toBe("abc testo non salvato");
    // Appena il disco lascia scrivere la bozza, la bozza c'è.
    disk.draftFails = false;
    await documentSessions.flushDraft(doc);
    expect(disk.drafts).toContainEqual({ id: doc, text: "abc testo non salvato" });
    disk.writeFails = false;
    expect(await documentSessions.flush(doc)).toBe(false);
  });

  it("con la bozza scritta e il salvataggio guasto due chiusure di fila lasciano il testo in bozza e nella sessione", async () => {
    const doc = `${number}-in-bozza.md`;
    const { request, handle } = await attachRemoteSurface(doc, state.vaultRoot, PLAIN);
    handles.push(handle);
    let text = "";
    children.push(attachChildBridge(request, (next) => { text = next; }, () => text, observeState));
    await settle();
    disk.writeFails = true;
    const edit = operationFromText(text, "abc in bozza");
    text = "abc in bozza";
    children[0].sendEdit(text, edit);
    await handle.freeze();

    expect(children.pop()!.dispose()).toBe(true);
    // La seconda chiusura aspetta la prima invece di farne un'altra.
    await Promise.all([handle.dispose(), handle.dispose()]);
    handles.pop();

    expect(disk.drafts).toContainEqual({ id: doc, text: "abc in bozza" });
    expect(documentSessions.inspect(doc)).toMatchObject({ text: "abc in bozza", dirty: true });
    disk.writeFails = false;
    expect(await documentSessions.flush(doc)).toBe(false);
    expect((await documentSessions.release(doc)).kind).toBe("closed");
  });
});
