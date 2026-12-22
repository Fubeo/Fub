// Le superfici di una sessione: quella che se ne va e quella montata al suo
// posto hanno la stessa identità, e si contano tutte e due.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentSessionCollection } from "./document-session";
import type { DocumentSurface, DocumentSurfaceUpdate, RefusedText } from "./document-session-contract";
import { commitBuffer, Leaving } from "./document-session-held";
import { SessionSurfaces } from "./document-session-surfaces";
import { fakeApi } from "./document-session-test-support";
import { operationFromText } from "../editors/core/text-operation";

/// Una superficie che dice quando tiene testo.
function surface(id: string) {
  let listener: ((pending: boolean) => void) | null = null;
  const synced: DocumentSurfaceUpdate[] = [];
  const port: DocumentSurface = {
    id,
    sync: (update) => void synced.push(update),
    commitPending: () => new Promise<undefined>(() => {}),
    watchPending: (next) => {
      listener = next;
      return () => { listener = null; };
    },
  };
  return { port, synced, hold: (pending: boolean) => listener?.(pending) };
}

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const UPDATE: DocumentSurfaceUpdate = { kind: "text", text: "nuovo" };

describe("le superfici che se ne vanno", () => {
  it("la staccata e la nuova si contano una per una, con la stessa identità", async () => {
    const surfaces = new SessionSurfaces(vi.fn());
    const old = surface("riquadro");
    const fresh = surface("riquadro");
    const left = surfaces.attach(old.port);
    old.hold(true);
    // Senza risposta della registrazione il motivo non arriva: qui conta il numero.
    void left(true);
    surfaces.attach(fresh.port);
    fresh.hold(true);
    expect(surfaces.held.holders()).toEqual([fresh.port, old.port]);
    old.hold(false);
    expect(surfaces.held.holders()).toEqual([fresh.port]);
    expect(surfaces.awaits("riquadro")).toBe(true);
    fresh.hold(false);
    expect(surfaces.awaits("riquadro")).toBe(false);
  });

  it("chi se ne va riceve ancora il testo degli altri", () => {
    const surfaces = new SessionSurfaces(vi.fn());
    const old = surface("a");
    const left = surfaces.attach(old.port);
    surfaces.attach(surface("b").port);
    old.hold(true);
    void left(true);
    surfaces.fanOut(UPDATE, "b");
    expect(old.synced).toEqual([UPDATE]);
  });

  it("chi rinuncia ad aspettare non la conta più", () => {
    const surfaces = new SessionSurfaces(vi.fn());
    const old = surface("a");
    const left = surfaces.attach(old.port);
    old.hold(true);
    void left(true);
    expect(surfaces.held.any).toBe(true);
    void left();
    expect(surfaces.held.any).toBe(false);
    expect([...surfaces]).toEqual([]);
  });

  it("senza niente da scrivere si stacca subito", () => {
    const surfaces = new SessionSurfaces(vi.fn());
    const left = surfaces.attach(surface("a").port);
    expect(left(true)).toBeUndefined();
    expect([...surfaces]).toEqual([]);
  });
});

describe("una modifica che porta ancora il nome di prima", () => {
  const A = "A.md", B = "B.md", C = "C.md";
  /// Ogni file ha lo stesso testo: a fermare una modifica finita nel documento
  /// sbagliato non può essere il confronto del testo.
  async function renamed(port: DocumentSurface | null = surface("main").port) {
    const sessions = new DocumentSessionCollection(fakeApi());
    await sessions.read(A);
    const detach = port && sessions.attachSurface(A, port);
    const before = sessions.text(A)!;
    const late = (id: string) => sessions.acceptSurfaceChange(id, "main", { text: `${before}!`, operation: operationFromText(before, `${before}!`) }).kind;
    expect(sessions.rename(A, B).kind).toBe("renamed");
    return { sessions, before, late, detach };
  }

  it("va al documento rinominato, finché è aperto", async () => {
    const { sessions, before, late } = await renamed();
    expect(late(A)).toBe("accepted");
    expect(sessions.text(B)).toBe(`${before}!`);
  });

  it("anche da una superficie che se ne va e sta ancora scrivendo", async () => {
    const { port, hold } = surface("main");
    const { sessions, before, late, detach } = await renamed(port);
    hold(true);
    void detach!(true);
    expect(late(A)).toBe("accepted");
    expect(sessions.text(B)).toBe(`${before}!`);
    hold(false);
  });

  it.each([
    ["una superficie che scrive a un percorso e non a quel file", { ...surface("main").port, fixedName: true }],
    ["chi non è una superficie di quel documento", null],
    ["una superficie diversa", surface("altra").port],
  ])("%s: il file rinominato non è più il suo", async (_name, port) => {
    const { sessions, before, late } = await renamed(port);
    expect(late(A)).toBe("untracked");
    expect(sessions.text(B)).toBe(before);
    // Col nome di adesso scrive come sempre.
    expect(late(B)).toBe("accepted");
  });

  it("un file nuovo riprende il nome: chiuso anche lui, la sua modifica tardiva non va all'altro", async () => {
    const { sessions, before, late } = await renamed();
    await sessions.read(A);
    expect(sessions.close(A).kind).toBe("closed");
    expect(late(A)).toBe("untracked");
    expect(sessions.text(B)).toBe(before);
  });

  it("un altro file prende quel nome con una rinomina: lo stesso", async () => {
    const { sessions, before, late } = await renamed();
    await sessions.read(C);
    expect(sessions.rename(C, A).kind).toBe("renamed");
    expect(sessions.close(A).kind).toBe("closed");
    expect(late(A)).toBe("untracked");
    expect(sessions.text(B)).toBe(before);
  });

  it.each([
    ["il documento rinominato è chiuso", (sessions: DocumentSessionCollection) => void sessions.close(B)],
    ["il vault è cambiato", (sessions: DocumentSessionCollection) => void sessions.closeAll()],
  ])("%s: non va da nessuna parte", async (_name, end) => {
    const { sessions, late } = await renamed();
    end(sessions);
    expect(late(A)).toBe("untracked");
    // Neppure se nel vault nuovo c'è un documento con l'altro nome.
    const fresh = await sessions.read(B);
    expect(late(A)).toBe("untracked");
    expect(sessions.text(B)).toBe(fresh);
  });
});

describe("chi porta via una superficie ridice ciò che non entra", () => {
  /// Una superficie che lascia una scrittura all'host e la sua risposta.
  function leaving(options: { open?: string; warns?: boolean; held?: boolean } = {}) {
    const said: RefusedText[] = [];
    const changed = vi.fn();
    let warn: ((refused: RefusedText) => void) | null = null;
    let open = options.open ?? null;
    const commit = deferred();
    const left = deferred();
    const it = new Leaving({
      openText: () => open,
      commitPending: () => commit.promise,
      ...(options.warns === false ? {} : { watchRefused: (listener: typeof warn) => { warn = listener; return () => { warn = null; }; } }),
    }, () => options.held === false ? undefined : left.promise, (refused) => said.push(refused), changed);
    const settle = async (): Promise<void> => { for (let turn = 0; turn < 8; turn++) await Promise.resolve(); };
    return { it, said, changed, commit, left, settle, warn: (refused: RefusedText) => warn?.(refused), watched: () => warn !== null, empty: () => { open = null; } };
  }
  const WHY = { reason: "RIFIUTO", text: "=1+2" };

  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

  it("una volta, anche se il rifiuto torna pure da chi registrava", async () => {
    const { said, warn, commit, left, settle } = leaving();
    warn(WHY);
    commit.reject(new Error("RIFIUTO"));
    left.resolve();
    await settle();
    expect(said).toEqual([WHY]);
  });

  it("una superficie che non sa avvisare: la ragione, quando si è svuotata", async () => {
    const { said, commit, left, settle } = leaving({ warns: false });
    commit.reject(new Error("RIFIUTO"));
    await settle();
    expect(said).toEqual([]);
    left.resolve();
    await settle();
    expect(said).toEqual([{ reason: "RIFIUTO", text: null }]);
  });

  it("e se non aveva più niente da scrivere, subito", async () => {
    const { said, commit, settle } = leaving({ warns: false, held: false });
    commit.reject(new Error("RIFIUTO"));
    await settle();
    expect(said).toEqual([{ reason: "RIFIUTO", text: null }]);
  });

  it("un testo che la superficie tiene ancora non si dice: lo decide chi l'ha portata via", async () => {
    const { it: leave, said, changed, commit, settle } = leaving({ open: "=1+" });
    commit.reject(new Error("RIFIUTO"));
    await settle();
    expect(said).toEqual([]);
    expect(leave.refused).toEqual({ reason: "RIFIUTO", text: "=1+" });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("chi salvava l'ha saputo quando la superficie se n'era già andata: una volta sola", async () => {
    const commit = deferred();
    const left = deferred();
    const buffer = { commitPending: () => commit.promise };
    const said: RefusedText[] = [];
    void Promise.resolve(commitBuffer(buffer)).catch(() => {});
    new Leaving(buffer, () => left.promise, (refused) => said.push(refused), () => {});
    commit.reject(new Error("RIFIUTO"));
    left.resolve();
    for (let turn = 0; turn < 8; turn++) await Promise.resolve();
    expect(said).toEqual([{ reason: "RIFIUTO", text: null }]);
  });

  it("tornata davanti, non ascolta più", async () => {
    const { it: leave, said, changed, commit, left, settle, watched } = leaving();
    leave.end();
    expect(watched()).toBe(false);
    commit.reject(new Error("RIFIUTO"));
    left.resolve();
    await settle();
    expect(said).toEqual([]);
    expect(changed).not.toHaveBeenCalled();
  });
});
