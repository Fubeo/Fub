// La bozza scritta prima del file quando più superfici tengono testo: si
// registrano, e la bozza è il buffer che le contiene, mai il testo del
// salvataggio, più vecchio. Con una bozza vecchia uguale al file, una chiusura
// dopo la scrittura perderebbe il testo tenuto (al recupero si toglie).
import { afterEach, describe, expect, it, vi } from "vitest";

import { DRAFT_MS, DocumentSessionCollection } from "./document-session";
import type { DocumentSurface } from "./document-session-contract";
import { acceptText, fakeApi } from "./document-session-test-support";
import { textRevision } from "./text-revision";

const DOC = "nota.md";

/**
 * Una superficie che tiene per sé una modifica (`edit` sul testo della
 * sessione) finché la sessione non le chiede di registrarla.
 */
function holdingSurface(sessions: DocumentSessionCollection, surfaceId: string, edit: (text: string) => string) {
  let listener: ((pending: boolean) => void) | null = null;
  let holding = false;
  const current = (): string => sessions.text(DOC) ?? "";
  const surface: DocumentSurface = {
    id: surfaceId,
    sync: () => {},
    pendingText: () => (holding ? edit(current()) : null),
    commitPending: () => {
      if (!holding) return;
      holding = false;
      acceptText(sessions, DOC, edit(current()), surfaceId);
      listener?.(false);
    },
    watchPending: (next) => {
      listener = next;
      return () => {
        listener = null;
      };
    },
  };
  sessions.attachSurface(DOC, surface);
  return {
    hold(): void {
      holding = true;
      listener?.(true);
    },
  };
}

describe("la bozza prima del file con più superfici che tengono testo", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("porta il testo tenuto da tutte, non torna al testo del salvataggio", async () => {
    vi.useFakeTimers();
    const api = fakeApi();
    const order: string[] = [];
    api.saveDraft = vi.fn(async (_id: string, text: string) => {
      order.push(`bozza:${text}`);
    });
    api.writeDocument = vi.fn(async (_id: string, text: string) => {
      order.push(`file:${text}`);
      return "rev-2";
    });
    const sessions = new DocumentSessionCollection(api);
    await sessions.read(DOC);
    const left = holdingSurface(sessions, "sinistra", (text) => `${text} A`);
    const right = holdingSurface(sessions, "destra", (text) => `B ${text}`);

    // Il file ha «v1»; poi il riquadro di sinistra tiene « A», e la cadenza
    // ne scrive la bozza.
    acceptText(sessions, DOC, "v1");
    await vi.advanceTimersByTimeAsync(400);
    left.hold();
    await vi.advanceTimersByTimeAsync(DRAFT_MS);
    expect(order).toEqual(["file:v1", "bozza:v1 A"]);

    // Un'altra battuta entra nel buffer e anche il riquadro di destra tiene
    // testo: il salvataggio automatico parte col buffer, «v2».
    acceptText(sessions, DOC, "v2");
    right.hold();
    await vi.advanceTimersByTimeAsync(400);

    // Prima del file, la bozza porta tutto ciò che è stato scritto, con la
    // revisione che la scrittura produrrà.
    const file = order.indexOf("file:v2");
    expect(file).toBeGreaterThan(0);
    expect(order.slice(2, file)).toEqual(["bozza:B v2 A"]);
    expect(api.saveDraft).toHaveBeenLastCalledWith(DOC, "B v2 A", "rev-2", null, textRevision("v2"));
    expect(sessions.inspect(DOC)).toMatchObject({ text: "B v2 A", dirty: true });
  });

  it("chi chiude mette in bozza anche il testo di un documento pulito che la superficie non riesce a dare", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const api = fakeApi();
    const sessions = new DocumentSessionCollection(api);
    await sessions.read(DOC);
    let tell: (pending: boolean) => void = () => {};
    sessions.attachSurface(DOC, {
      id: "foglio",
      sync: () => {},
      pendingText: () => "testo tenuto",
      commitPending: () => Promise.reject(new Error("rifiutato")),
      watchPending: (listener) => { tell = listener; return () => {}; },
    });
    tell(true);

    expect(await sessions.flushBeforeClose()).toEqual([]);
    expect(api.saveDraft).toHaveBeenCalledWith(DOC, "testo tenuto", "rev-1");
    quiet.mockRestore();
  });

  it("se nemmeno la bozza si scrive, chi chiude lo sa", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const api = fakeApi();
    api.saveDraft = vi.fn(async () => { throw new Error("disco pieno"); });
    const sessions = new DocumentSessionCollection(api);
    await sessions.read(DOC);
    sessions.attachSurface(DOC, {
      id: "foglio",
      sync: () => {},
      pendingText: () => "testo tenuto",
      commitPending: () => Promise.reject(new Error("rifiutato")),
      watchPending: (listener) => { listener(true); return () => {}; },
    });
    expect(await sessions.flushBeforeClose()).toEqual([DOC]);
    quiet.mockRestore();
  });
});
