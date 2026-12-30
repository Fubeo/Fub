// Prove per `editors/pdf/annotation-session.ts` (T17): due fogli sullo stesso `.fubann`
// (il sync di uno non entra nell'annulla dell'altro), creazione al primo gesto e fallimento del comando.
import { describe, expect, it, vi } from "vitest";

vi.mock("../../ui/notify", () => ({
  notify: vi.fn(),
}));

import { notify } from "../../ui/notify";
import { createAnnotationSession, type PdfAnnotationHost } from "./annotation-session";

const EMPTY_FUBANN = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="Bando.pdf">
  <title>Bando</title>
</svg>
`;

function makeFakeHost(initial: Record<string, string> = {}) {
  const files = new Map<string, string>(Object.entries(initial));
  const surfaces = new Map<string, Map<string, { sync(update: { kind: "text"; text: string }): void }>>();
  let retained = 0;

  const host: PdfAnnotationHost = {
    retain() {
      retained++;
      return () => {
        retained--;
      };
    },
    async readForSurface(id: string) {
      const text = files.get(id);
      if (text === undefined) throw { kind: "not_found", message: id };
      return { text, revision: "1" } as unknown as Awaited<ReturnType<PdfAnnotationHost["readForSurface"]>>;
    },
    attachSurface(id: string, surface: { id: string; sync(update: { kind: "text"; text: string }): void }) {
      let map = surfaces.get(id);
      if (!map) {
        map = new Map();
        surfaces.set(id, map);
      }
      map.set(surface.id, surface);
      return () => {
        map?.delete(surface.id);
      };
    },
    acceptSurfaceChange(id: string, sourceSurfaceId: string, change: { text: string }) {
      files.set(id, change.text);
      for (const [sid, surface] of surfaces.get(id) ?? []) {
        if (sid !== sourceSurfaceId) surface.sync({ kind: "text", text: change.text });
      }
      return { kind: "accepted" };
    },
    text: (id: string) => files.get(id),
    vaultFor: () => undefined,
    async flush() {},
  } as unknown as PdfAnnotationHost;

  return { host, files, retainedCount: () => retained };
}

describe("editors/pdf/annotation-session", () => {
  it("le annotazioni che ci sono ma non si leggono lo dicono; un PDF mai annotato no", async () => {
    vi.mocked(notify).mockClear();
    const fake = makeFakeHost();
    const fail = (error: unknown) => ({ ...fake.host, readForSurface: async () => { throw error; } }) as PdfAnnotationHost;
    await createAnnotationSession({ pdfId: "Libri/Bando.pdf", host: fail({ kind: "not_found", message: "Bando.pdf.fubann" }) }).open();
    expect(notify).not.toHaveBeenCalled();
    await createAnnotationSession({ pdfId: "Libri/Bando.pdf", host: fail({ kind: "io", message: "permesso negato" }) }).open();
    expect(vi.mocked(notify).mock.calls).toEqual([["Le annotazioni di «Bando.pdf» ci sono ma non si leggono: permesso negato", "guasto"]]);
  });

  it("due fogli sullo stesso file si sincronizzano ma l'annulla resta separato", async () => {
    const fake = makeFakeHost({ "Bando.pdf.fubann": EMPTY_FUBANN });
    const s1 = createAnnotationSession({ pdfId: "Bando.pdf", host: fake.host });
    const s2 = createAnnotationSession({ pdfId: "Bando.pdf", host: fake.host });
    await Promise.all([s1.open(), s2.open()]);

    const added = await s1.add(1, { k: "rect", c: "#111111", s: 2, x: 10, y: 10, w: 40, h: 30 });
    expect(added).not.toBeNull();
    // Il secondo foglio vede subito il segno ma non ha niente nella sua pila undo.
    expect(s2.store.count()).toBe(1);
    expect(s2.store.canUndo()).toBe(false);
    expect(s1.store.canUndo()).toBe(true);

    // Undo sul primo foglio propaga al secondo.
    expect(await s1.undo()).toBe(true);
    expect(s2.store.count()).toBe(0);

    s1.dispose();
    s2.dispose();
    expect(fake.retainedCount()).toBe(0);
  });

  it("su un PDF bloccato il primo gesto non crea il file .fubann", async () => {
    const fake = makeFakeHost();
    const create = vi.fn(async () => {
      fake.files.set("Prestato.pdf.fubann", EMPTY_FUBANN);
    });
    const s = createAnnotationSession({ pdfId: "Prestato.pdf", host: fake.host, createFile: create });
    s.store.setLocked(true);
    await s.open();
    expect(await s.add(1, { k: "note", c: "menta", x: 20, y: 30, text: "No" })).toBeNull();
    expect(await s.swap(1, new Set(), [{ k: "rect", c: "#111111", s: 2, x: 0, y: 0, w: 5, h: 5 }])).toEqual([]);
    expect(create).not.toHaveBeenCalled();
    expect(fake.files.has("Prestato.pdf.fubann")).toBe(false);
    s.dispose();
  });

  it("crea il file .fubann al primo gesto e avvisa con notify se il comando fallisce", async () => {
    const fake = makeFakeHost();
    const createOk = vi.fn(async () => {
      fake.files.set("Nuovo.pdf.fubann", EMPTY_FUBANN);
    });
    const s = createAnnotationSession({ pdfId: "Nuovo.pdf", host: fake.host, createFile: createOk });
    await s.open();

    const mark = await s.add(1, { k: "note", c: "menta", x: 20, y: 30, text: "Prima nota" });
    expect(createOk).toHaveBeenCalledWith("Nuovo.pdf", undefined);
    expect(mark).not.toBeNull();
    expect(s.store.count()).toBe(1);
    expect(fake.files.get("Nuovo.pdf.fubann")).toContain('fub:note-color="mint"');
    s.dispose();

    // Fallimento del comando: gesto annullato e notify chiamata.
    const notifyMock = notify as unknown as ReturnType<typeof vi.fn>;
    notifyMock.mockClear();
    const sFail = createAnnotationSession({
      pdfId: "Rotto.pdf",
      host: fake.host,
      createFile: async () => {
        throw new Error("permesso negato");
      },
    });
    await sFail.open();
    // Il file che non c'è ancora non è un guasto: l'avviso è del gesto.
    expect(notifyMock).not.toHaveBeenCalled();
    expect(await sFail.add(1, { k: "rect", c: "#000000", s: 2, x: 0, y: 0, w: 10, h: 10 })).toBeNull();
    expect(notifyMock).toHaveBeenCalled();
    sFail.dispose();

    // Senza host: sola lettura.
    const ro = createAnnotationSession({ pdfId: "Bando.pdf", initialSource: EMPTY_FUBANN });
    expect(ro.store.writable()).toBe(false);
    ro.dispose();
  });

  it.each(["R&D.pdf", "R&amp;D #2.pdf", "100% vero?.pdf", "l'atto \"unico\".pdf"])("un PDF mai annotato di nome %s si può annotare", (name) => {
    const session = createAnnotationSession({ pdfId: `Atti/${name}`, host: makeFakeHost().host });
    expect(session.store.writable()).toBe(true);
    expect(session.store.notices()).toEqual([]);
  });
});
