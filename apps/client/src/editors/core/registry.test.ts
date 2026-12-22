// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createDocumentSurfaceRegistry } from "./bootstrap";
import type { EditorSurface, SurfaceFamily, SurfaceFactory } from "./registry";
import { DocumentSurfaceRegistry, SurfaceRegistrationConflict } from "./registry";
import { forwardNotice } from "../../state/kernel";
import { mountStrings } from "../../i18n/strings";
import { canvasCoreReady } from "../canvas/wasm/core";

// La tela si monta subito solo col nucleo già carico, come dopo la prima lavagna.
beforeAll(async () => {
  await canvasCoreReady();
});

const localeState = vi.hoisted(() => ({ value: "it" }));
vi.mock("../../host/query", () => ({
  settings: async () => [{ spec: { key: "locale.language" }, value: localeState.value }],
}));

function factory(family: SurfaceFamily, destroyed: string[], mountedProfiles: string[]): SurfaceFactory {
  return {
    mount(profile, context): EditorSurface {
      mountedProfiles.push(profile);
      let text = "";
      return {
        family,
        profile,
        surfaceId: `${context.paneId}:${context.documentId}`,
        modes: [
          {
            id: "edit",
            label: () => "Edit",
            presentation: "surface",
            contextMode: "source",
            looks: ["tema"],
          },
        ],
        setMode: vi.fn(),
        buffer: {
          setDoc(value) {
            text = value;
          },
          syncDoc(update) {
            text = typeof update === "string" ? update : update.text;
          },
          getDoc() {
            return text;
          },
        },
        focus: vi.fn(),
        reveal: vi.fn(() => true),
        selections: vi.fn(),
        setReadOnly: vi.fn(),
        setTheme: vi.fn(),
        destroy() {
          destroyed.push(context.documentId);
        },
      };
    },
  };
}

const mountContext = {
  paneId: "pane-a",
  documentId: "note.md",
  parent: {} as HTMLElement,
};

describe("DocumentSurfaceRegistry", () => {
  it("prefers a valid override, then an exact format, then the source fallback", () => {
    const registry = new DocumentSurfaceRegistry();
    registry.register({
      owner: "core.text",
      family: "text",
      defaultProfile: "plain-text",
      profiles: ["markdown"],
      factory: factory("text", [], []),
      formats: { markdown: "markdown" },
      sources: { text: "plain-text" },
    });
    registry.register({
      owner: "plugin.grid",
      family: "grid",
      defaultProfile: "sheet",
      factory: factory("grid", [], []),
    });

    expect(
      registry.resolve({ formatId: "markdown", sourceKind: "text", override: { family: "grid" } }),
    ).toMatchObject({ owner: "plugin.grid", family: "grid", profile: "sheet" });
    expect(registry.resolve({ formatId: "markdown", sourceKind: "text" })).toMatchObject({
      owner: "core.text",
      family: "text",
      profile: "markdown",
    });
    expect(registry.resolve({ formatId: "unknown", sourceKind: "text" })).toMatchObject({
      owner: "core.text",
      family: "text",
      profile: "plain-text",
    });
  });

  it("rejects bindings to profiles the family did not register", () => {
    const registry = new DocumentSurfaceRegistry();
    expect(() =>
      registry.register({
        owner: "core.text",
        family: "text",
        defaultProfile: "plain-text",
        factory: factory("text", [], []),
        formats: { markdown: "markdown" },
      }),
    ).toThrow("selects unregistered profile markdown");
  });

  it("shows a file by its name ending before its format, and gives it back when the owner leaves", () => {
    const registry = new DocumentSurfaceRegistry();
    registry.register({
      owner: "core.text",
      family: "text",
      defaultProfile: "plain-text",
      profiles: ["markdown"],
      factory: factory("text", [], []),
      formats: { markdown: "markdown" },
      sources: { text: "plain-text" },
    });
    const leave = registry.register({
      owner: "plugin.draw",
      family: "excalidraw",
      defaultProfile: "exv",
      factory: factory("excalidraw", [], []),
      suffixes: { ".excalidraw.md": "exv" },
    });
    const at = (documentId: string) => {
      const resolved = registry.resolve({ formatId: "markdown", sourceKind: "text", documentId });
      return resolved && `${resolved.family}/${resolved.profile}`;
    };

    expect(at("Disegni/Mappa.Excalidraw.md")).toBe("excalidraw/exv");
    expect(at("Disegni/Mappa.excalidraw.md#^abc")).toBe("excalidraw/exv");
    expect(at("Note/Mappa.md")).toBe("text/markdown");
    // Il contenuto dichiara la fine del nome (l'intestazione di Excalidraw).
    expect(
      registry.resolve({ formatId: "markdown", sourceKind: "text", documentId: "Note/Mappa.md", contentSuffix: ".excalidraw.md" })?.family,
    ).toBe("excalidraw");
    expect(
      registry.resolve({
        formatId: "markdown",
        sourceKind: "text",
        documentId: "Disegni/Mappa.excalidraw.md",
        override: { family: "text", profile: "markdown" },
      })?.family,
    ).toBe("text");
    expect(() =>
      registry.register({
        owner: "plugin.other",
        family: "other",
        defaultProfile: "x",
        factory: factory("other", [], []),
        suffixes: { ".EXCALIDRAW.md": "x" },
      }),
    ).toThrow(SurfaceRegistrationConflict);

    leave();
    expect(at("Disegni/Mappa.excalidraw.md")).toBe("text/markdown");
  });

  it("ignores an override profile the family did not register and uses the registered binding", () => {
    const registry = new DocumentSurfaceRegistry();
    registry.register({
      owner: "core.text",
      family: "text",
      defaultProfile: "plain-text",
      profiles: ["markdown"],
      factory: factory("text", [], []),
      formats: { markdown: "markdown" },
      sources: { text: "plain-text" },
    });

    expect(
      registry.resolve({
        formatId: "markdown",
        sourceKind: "text",
        override: { family: "text", profile: "invented" },
      }),
    ).toMatchObject({ family: "text", profile: "markdown" });
  });

  it("routes a workbook to the grid", async () => {
    const registry = createDocumentSurfaceRegistry({
      onChange: vi.fn(),
      onSelectionChange: vi.fn(),
      onOpenWikilink: vi.fn(),
      onOpenPath: vi.fn(),
      onOpenDocument: vi.fn(),
      onSearchTag: vi.fn(),
      completions: {
        searchNotes: async () => [],
        listTags: async () => [],
      },
    });

    // Una cartella di Excel arriva a byte, e la griglia la apre sulla
    // protocollo a byte: senza un host che la serva lo dice.
    expect(registry.resolve({ formatId: "xlsx", sourceKind: "bytes", documentId: "conti.xlsx" })).toMatchObject({
      owner: "fub.shell.grid",
      family: "grid",
      profile: "workbook",
    });
    const parent = document.createElement("div");
    // La griglia è di un componente: il suo codice arriva con `load`.
    await registry.load({ formatId: "xlsx", sourceKind: "bytes", documentId: "conti.xlsx" });
    const surface = registry.mount(
      { formatId: "xlsx", sourceKind: "bytes", documentId: "conti.xlsx" },
      { paneId: "conti", documentId: "conti.xlsx", parent },
    );
    const heard = vi.fn();
    surface.status!.subscribe(heard);
    surface.buffer!.setDoc("");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(parent.querySelector<HTMLElement>(".grid-surface")?.dataset.gridProtocol).toBe("unavailable");
    // La shell lo sa, e non dice «Salvato» di una cartella che non si è aperta.
    await vi.waitFor(() => expect(heard).toHaveBeenCalled());
    expect(surface.status!.unreadable!()).toBe(true);
    expect(parent.querySelector<HTMLElement>(".grid-notice")?.hidden).toBe(false);
    surface.destroy();
    expect(parent.querySelector(".grid-surface")).toBeNull();
  });

  it("selects canvas and local media profiles without a network fallback", async () => {
    const registry = createDocumentSurfaceRegistry({
      onChange: vi.fn(), onSelectionChange: vi.fn(), onOpenWikilink: vi.fn(),
      onOpenPath: vi.fn(), onOpenDocument: vi.fn(), onSearchTag: vi.fn(),
      completions: { searchNotes: async () => [], listTags: async () => [] },
    });
    expect(registry.resolve({ formatId: "canvas", sourceKind: "text", documentId: "board.canvas" }))
      .toMatchObject({ owner: "fub.shell.canvas", family: "canvas", profile: "canvas" });
    for (const [id, profile] of [
      ["photo.PNG", "media-image"], ["recording.m4a", "media-audio"],
      ["movie.webm", "media-video"], ["report.pdf", "media-pdf"], ["report.pdf#page=3", "media-pdf"],
    ]) {
      expect(registry.resolve({ formatId: null, sourceKind: "bytes", documentId: id }))
        .toMatchObject({ family: "viewer", profile });
      expect(registry.showsBytes(id)).toBe(true);
    }
    // Ciò che nessuna vista sa mostrare non è del visualizzatore: il registro
    // lo dice, e la superficie resta quella d'errore.
    expect(registry.resolve({ formatId: null, sourceKind: "bytes", documentId: "unknown.bin" }))
      .toMatchObject({ family: "error" });
    expect(registry.showsBytes("unknown.bin")).toBe(false);
    expect(registry.showsBytes("notes/Idea.md")).toBe(false);
    const parent = document.createElement("div");
    const viewer = registry.mount(
      { formatId: null, sourceKind: "bytes", documentId: "photo.PNG" },
      { paneId: "photo", documentId: "photo.PNG", parent },
    );
    expect(parent.querySelector(".document-surface-viewer")?.textContent)
      .toBeTruthy();
    expect(parent.querySelector("img, audio, video, iframe")).toBeNull();
    viewer.destroy();
    await registry.load({ formatId: "canvas", sourceKind: "text", documentId: "board.canvas" });
    const board = registry.mount(
      { formatId: "canvas", sourceKind: "text", documentId: "board.canvas" },
      { paneId: "board", documentId: "board.canvas", parent },
    );
    board.buffer!.setDoc(JSON.stringify({
      nodes: [{ id: "remote", type: "link", x: 0, y: 0, width: 100, height: 100, url: "https://example.com" }],
      edges: [],
    }));
    expect(parent.querySelector<HTMLButtonElement>(".canvas-open-url")?.disabled).toBe(true);
    expect(parent.querySelector("iframe, video, audio")).toBeNull();
    board.destroy();
  });

  it("declares the capabilities each built-in surface really has", async () => {
    const registry = createDocumentSurfaceRegistry({
      onChange: vi.fn(), onSelectionChange: vi.fn(), onOpenWikilink: vi.fn(),
      onOpenPath: vi.fn(), onOpenDocument: vi.fn(), onSearchTag: vi.fn(),
      completions: { searchNotes: async () => [], listTags: async () => [] },
    });
    const capabilities = (surface: EditorSurface) => ({
      buffer: surface.buffer !== undefined,
      reveal: typeof surface.reveal === "function",
      references: typeof surface.insertReferences === "function",
      presentation: typeof surface.mountPresentation === "function",
      printable: surface.printable === true,
    });
    const cases = [
      [{ formatId: "markdown", sourceKind: "text" }, "note.md",
        { buffer: true, reveal: true, references: true, presentation: true, printable: true }],
      [{ formatId: null, sourceKind: "text" }, "notes.txt",
        { buffer: true, reveal: true, references: false, presentation: false, printable: false }],
      [{ formatId: "xlsx", sourceKind: "bytes" }, "conti.xlsx",
        { buffer: true, reveal: false, references: false, presentation: false, printable: false }],
      [{ formatId: "canvas", sourceKind: "text" }, "board.canvas",
        { buffer: true, reveal: true, references: false, presentation: false, printable: true }],
      // I byte di un media non sono un testo: la superficie non finge un buffer.
      [{ formatId: null, sourceKind: "bytes" }, "photo.png",
        { buffer: false, reveal: false, references: false, presentation: false, printable: false }],
    ] as const;
    for (const [request, documentId, expected] of cases) {
      const parent = document.createElement("div");
      await registry.load({ ...request, documentId });
      const surface = registry.mount({ ...request, documentId }, { paneId: documentId, documentId, parent });
      expect(capabilities(surface), `${surface.family}/${surface.profile}`).toEqual(expected);
      surface.destroy();
    }
  });

  it("keeps unknown canvas fields when an edit flows through the source surface", async () => {
    const changes: Array<{ text: string }> = [];
    const registry = createDocumentSurfaceRegistry({
      onChange: (_pane, change) => changes.push(change),
      onSelectionChange: vi.fn(), onOpenWikilink: vi.fn(), onOpenPath: vi.fn(),
      onOpenDocument: vi.fn(), onSearchTag: vi.fn(),
      completions: { searchNotes: async () => [], listTags: async () => [] },
    });
    const parent = document.createElement("div");
    // La lavagna è di un componente: il suo codice arriva con `load`.
    await registry.load({ formatId: "canvas", sourceKind: "text", documentId: "board.canvas" });
    const surface = registry.mount(
      { formatId: "canvas", sourceKind: "text", documentId: "board.canvas" },
      { paneId: "board", documentId: "board.canvas", parent, formatId: "canvas" },
    );
    const original = JSON.stringify({
      nodes: [{ id: "n", type: "text", x: 40, y: 40, width: 100, height: 100, text: "hello", vendorNode: { kept: 1 } }],
      edges: [], vendorRoot: ["preserved"],
    });
    surface.buffer!.setDoc(original);
    expect(surface.buffer!.getDoc()).toBe(original);
    const viewport = parent.querySelector<HTMLElement>(".canvas-viewport")!;
    viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(changes).toHaveLength(1);
    expect(JSON.parse(changes[0]!.text)).toMatchObject({
      vendorRoot: ["preserved"], nodes: [{ x: 48, vendorNode: { kept: 1 } }],
    });
    surface.destroy();
  });

  it("rejects corrupt canvas without changing its source and selects the existing error surface", async () => {
    const registry = createDocumentSurfaceRegistry({
      onChange: vi.fn(), onSelectionChange: vi.fn(), onOpenWikilink: vi.fn(),
      onOpenPath: vi.fn(), onOpenDocument: vi.fn(), onSearchTag: vi.fn(),
      completions: { searchNotes: async () => [], listTags: async () => [] },
    });
    const parent = document.createElement("div");
    await registry.load({ formatId: "canvas", sourceKind: "text", documentId: "bad.canvas" });
    const board = registry.mount(
      { formatId: "canvas", sourceKind: "text", documentId: "bad.canvas" },
      { paneId: "bad", documentId: "bad.canvas", parent },
    );
    expect(() => board.buffer!.setDoc("{")).toThrow("canvas JSON");
    expect(board.buffer!.getDoc()).toBe("");
    board.destroy();
    const failure = registry.mount(
      { formatId: null, sourceKind: "text", override: { family: "error" } },
      { paneId: "bad", documentId: "bad.canvas", parent, errorReason: "canvas JSON non valido" },
    );
    expect(failure.family).toBe("error");
    expect(parent.querySelector('[role="alert"]')?.textContent).toContain("canvas JSON non valido");
    failure.destroy();
  });

  it("un documento che non si apre dice che non si apre, e il motivo tecnico resta in Dettagli (IMP-115)", () => {
    const registry = createDocumentSurfaceRegistry({
      onChange: vi.fn(), onSelectionChange: vi.fn(), onOpenWikilink: vi.fn(),
      onOpenPath: vi.fn(), onOpenDocument: vi.fn(), onSearchTag: vi.fn(),
      completions: { searchNotes: async () => [], listTags: async () => [] },
    });
    const parent = document.createElement("div");
    const failure = registry.mount(
      { formatId: null, sourceKind: "text", override: { family: "error" } },
      {
        paneId: "pane-docx",
        documentId: "vuoto.docx",
        parent,
        errorReason: "parse failed: rich codec: not a valid zip package",
      },
    );
    const alert = parent.querySelector<HTMLElement>('[role="alert"]')!;
    expect(alert.getAttribute("aria-label")).toBe("Questo documento non si apre");
    expect(alert.querySelector("p")?.textContent).toBe("Questo documento non si apre");
    expect(alert.querySelector("summary")?.textContent).toBe("Dettagli");
    expect(alert.querySelector("details")?.textContent).toContain("parse failed: rich codec");
    expect(alert.textContent).not.toContain("[object Object]");
    failure.destroy();
  });

  it("closes a media handle when its surface closes during a pending read", async () => {
    let finishRead!: (bytes: ArrayBuffer) => void;
    const read = new Promise<ArrayBuffer>((resolve) => { finishRead = resolve; });
    const close = vi.fn(async () => {});
    const readChunk = vi.fn(() => read);
    const registry = createDocumentSurfaceRegistry({
      onChange: vi.fn(), onSelectionChange: vi.fn(), onOpenWikilink: vi.fn(),
      onOpenPath: vi.fn(), onOpenDocument: vi.fn(), onSearchTag: vi.fn(),
      completions: { searchNotes: async () => [], listTags: async () => [] },
      media: {
        transport: {
          open: async () => ({
            handle: "7", id: "recording.mp3", len: 8,
            mime: "audio/mpeg", kind: "audio", revision: null,
          }),
          read_chunk: readChunk,
          close,
        },
        assetUrl: (handle) => `fub-asset://localhost/${handle}`,
      },
    });
    const parent = document.createElement("div");
    const audio = registry.mount(
      { formatId: null, sourceKind: "bytes", documentId: "recording.mp3" },
      { paneId: "audio", documentId: "recording.mp3", parent },
    );
    await vi.waitFor(() => expect(parent.querySelector(".media-surface")).not.toBeNull());
    await vi.waitFor(() => expect(readChunk).toHaveBeenCalledTimes(1));
    audio.destroy();
    await vi.waitFor(() => expect(close).toHaveBeenCalledWith("7"));
    finishRead(new Uint8Array(8).buffer);
    await Promise.resolve();
    expect(parent.querySelector("audio, video, img")).toBeNull();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("ignores an unavailable override instead of leaving the pane empty", () => {
    const registry = new DocumentSurfaceRegistry();
    registry.register({
      owner: "core.text",
      family: "text",
      defaultProfile: "plain-text",
      factory: factory("text", [], []),
      sources: { text: "plain-text" },
    });

    expect(
      registry.resolve({
        formatId: "unclaimed",
        sourceKind: "text",
        override: { family: "grid", profile: "sheet" },
      }),
    ).toMatchObject({ family: "text", profile: "plain-text" });
  });

  it.each([
    ["family:text", { family: "text" as const }],
    ["format:markdown", { family: "viewer" as const, formats: { markdown: "other" } }],
    ["source:text", { family: "viewer" as const, sources: { text: "other" } }],
  ])("rejects a %s collision and names both owners", (key, incoming) => {
    const registry = new DocumentSurfaceRegistry();
    registry.register({
      owner: "first.owner",
      family: "text",
      defaultProfile: "plain-text",
      profiles: ["markdown"],
      factory: factory("text", [], []),
      formats: { markdown: "markdown" },
      sources: { text: "plain-text" },
    });

    expect(() =>
      registry.register({
        owner: "second.owner",
        defaultProfile: "other",
        factory: factory(incoming.family, [], []),
        ...incoming,
      }),
    ).toThrowError(
      expect.objectContaining<Partial<SurfaceRegistrationConflict>>({
        key,
        existingOwner: "first.owner",
        incomingOwner: "second.owner",
      }),
    );
  });

  it("unregisters bindings, destroys every owned instance, and falls back", () => {
    const registry = new DocumentSurfaceRegistry();
    const destroyed: string[] = [];
    const profiles: string[] = [];
    const unregisterMarkdown = registry.register({
      owner: "plugin.markdown",
      family: "structured",
      defaultProfile: "markdown",
      factory: factory("structured", destroyed, profiles),
      formats: { markdown: "markdown" },
    });
    registry.register({
      owner: "core.text",
      family: "text",
      defaultProfile: "plain-text",
      factory: factory("text", destroyed, profiles),
      sources: { text: "plain-text" },
    });

    const first = registry.mount({ formatId: "markdown", sourceKind: "text" }, mountContext);
    const second = registry.mount(
      { formatId: "markdown", sourceKind: "text" },
      { ...mountContext, paneId: "pane-b", documentId: "other.md" },
    );
    unregisterMarkdown();

    expect(destroyed).toEqual(["note.md", "other.md"]);
    first.destroy();
    second.destroy();
    expect(destroyed, "destroy after owner unload must be idempotent").toEqual([
      "note.md",
      "other.md",
    ]);
    expect(registry.resolve({ formatId: "markdown", sourceKind: "text" })).toMatchObject({
      owner: "core.text",
      family: "text",
      profile: "plain-text",
    });
    expect(registry.mount({ formatId: "markdown", sourceKind: "text" }, mountContext)).toMatchObject({
      family: "text",
      profile: "plain-text",
    });
  });

  it("names the source view the natural surface declares, only while it resolves", () => {
    const registry = new DocumentSurfaceRegistry();
    const unregisterText = registry.register({
      owner: "core.text",
      family: "text",
      defaultProfile: "plain-text",
      profiles: ["svg"],
      factory: factory("text", [], []),
      sources: { text: "plain-text" },
    });
    registry.register({
      owner: "plugin.draw",
      family: "draw",
      defaultProfile: "vector",
      profiles: ["sketch", "board", "lost"],
      factory: factory("draw", [], []),
      formats: { "draw.vector": "vector", "draw.sketch": "sketch", "draw.board": "board", "draw.lost": "lost" },
      sourceViews: {
        vector: { family: "text", profile: "svg" },
        sketch: { family: "text" },
        lost: { family: "text", profile: "invented" },
      },
    });

    expect(registry.sourceView({ formatId: "draw.vector", sourceKind: "text" }))
      .toEqual({ family: "text", profile: "svg" });
    // A tab already on the view still names it: the way back is computed from
    // the document's own surface, not from the override that replaced it.
    expect(registry.sourceView({
      formatId: "draw.vector",
      sourceKind: "text",
      override: { family: "text", profile: "svg" },
    })).toEqual({ family: "text", profile: "svg" });
    // Without a profile the view takes the family's default, spelled out.
    expect(registry.sourceView({ formatId: "draw.sketch", sourceKind: "text" }))
      .toEqual({ family: "text", profile: "plain-text" });
    // Opt-in: a profile without an entry offers nothing, nor does a view to a
    // profile its family does not register, nor a document on another surface.
    expect(registry.sourceView({ formatId: "draw.board", sourceKind: "text" })).toBeNull();
    expect(registry.sourceView({ formatId: "draw.lost", sourceKind: "text" })).toBeNull();
    expect(registry.sourceView({ formatId: null, sourceKind: "text" })).toBeNull();

    unregisterText();
    expect(registry.sourceView({ formatId: "draw.vector", sourceKind: "text" })).toBeNull();
  });

  it("rejects source views of unregistered profiles, without a family, or of themselves", () => {
    const register = (sourceViews: Record<string, { family: string; profile?: string }>) => () =>
      new DocumentSurfaceRegistry().register({
        owner: "plugin.draw",
        family: "draw",
        defaultProfile: "vector",
        profiles: ["sketch"],
        factory: factory("draw", [], []),
        sourceViews,
      });

    expect(register({ invented: { family: "text" } })).toThrow("source view of unregistered profile invented");
    expect(register({ vector: { family: " " } })).toThrow("source view family of vector must not be empty");
    expect(register({ vector: { family: "text", profile: "" } }))
      .toThrow("source view profile of vector must not be empty");
    expect(register({ vector: { family: "draw" } })).toThrow("profile vector names itself as its source view");
    expect(register({ sketch: { family: "draw", profile: "sketch" } }))
      .toThrow("profile sketch names itself as its source view");
    // Another profile of the same family is a view, not the surface itself.
    expect(register({ sketch: { family: "draw" } })).not.toThrow();
  });

  it("accepts a family the shell does not know, bound to its own format", () => {
    const registry = new DocumentSurfaceRegistry();
    registry.register({
      owner: "plugin.diagram",
      family: "diagram",
      defaultProfile: "board",
      factory: factory("diagram", [], []),
      formats: { "plugin.diagram": "board" },
    });

    expect(registry.resolve({ formatId: "plugin.diagram", sourceKind: "text" })).toMatchObject({
      owner: "plugin.diagram",
      family: "diagram",
      profile: "board",
    });
    expect(registry.mount({ formatId: "plugin.diagram", sourceKind: "text" }, mountContext).family)
      .toBe("diagram");
  });

  it("writes an SVG as text beside its preview, and leaves other text files plain", () => {
    const registry = createDocumentSurfaceRegistry({
      onChange: vi.fn(), onSelectionChange: vi.fn(), onOpenWikilink: vi.fn(),
      onOpenPath: vi.fn(), onOpenDocument: vi.fn(), onSearchTag: vi.fn(),
      completions: { searchNotes: async () => [], listTags: async () => [] },
    });
    for (const id of ["arte/logo.svg", "ICONA.SVG"]) {
      expect(registry.resolve({ formatId: null, sourceKind: "text", documentId: id }))
        .toMatchObject({ owner: "fub.shell.text", family: "text", profile: "svg" });
      // Il visualizzatore lo declina: un SVG ha un testo, e si scrive.
      expect(registry.showsBytes(id)).toBe(false);
      expect(registry.opensWithoutFormat(id)).toBe(true);
    }
    // Il testo senza profilo suo resta testo semplice, mai la superficie
    // d'errore; ma l'esploratore non lo offre come un file da aprire.
    expect(registry.resolve({ formatId: null, sourceKind: "text", documentId: "leggimi.txt" }))
      .toMatchObject({ family: "text", profile: "plain-text" });
    expect(registry.resolve({ formatId: null, sourceKind: "text" }))
      .toMatchObject({ family: "text", profile: "plain-text" });
    expect(registry.opensWithoutFormat("leggimi.txt")).toBe(false);
    expect(registry.opensWithoutFormat("archivio.zip")).toBe(false);
    expect(registry.opensWithoutFormat("foto.png")).toBe(true);
    // Un formato vince sulla classificazione della shell.
    expect(registry.resolve({ formatId: "markdown", sourceKind: "text", documentId: "strano.svg" }))
      .toMatchObject({ profile: "markdown" });
    // Con la feature `draw` dell'host un `.svg` è un documento del formato
    // `svg`: è un disegno, e il suo testo è la vista sorgente.
    expect(registry.resolve({ formatId: "svg", sourceKind: "text", documentId: "arte/logo.svg" }))
      .toMatchObject({ owner: "fub.shell.canvas", family: "canvas", profile: "vector" });
    expect(registry.sourceView({ formatId: "svg", sourceKind: "text", documentId: "arte/logo.svg" }))
      .toEqual({ family: "text", profile: "svg" });
    expect(registry.resolve({ formatId: "svg", sourceKind: "text", documentId: "arte/logo.svg", override: { family: "text", profile: "svg" } }))
      .toMatchObject({ owner: "fub.shell.text", family: "text", profile: "svg" });
    // Lo stesso per le annotazioni di un PDF, formato `fubann`: sono il
    // profilo `pdf` della tela, e il loro testo è SVG.
    const annotations = { formatId: "fubann", sourceKind: "text", documentId: "bandi/Bando.pdf.fubann" } as const;
    expect(registry.resolve(annotations))
      .toMatchObject({ owner: "fub.shell.canvas", family: "canvas", profile: "pdf" });
    expect(registry.sourceView(annotations)).toEqual({ family: "text", profile: "svg" });
    expect(registry.resolve({ ...annotations, override: { family: "text", profile: "svg" } }))
      .toMatchObject({ owner: "fub.shell.text", family: "text", profile: "svg" });
  });

  it("lets the source owner decline a document, which then falls to the error surface", () => {
    const registry = new DocumentSurfaceRegistry();
    registry.register({
      owner: "core.viewer",
      family: "viewer",
      defaultProfile: "bytes",
      factory: factory("viewer", [], []),
      sources: { bytes: "bytes" },
      selectSourceProfile: (request, fallback) => request.documentId?.endsWith(".png") ? fallback : null,
    });

    expect(registry.showsBytes("photo.png")).toBe(true);
    expect(registry.showsBytes("archive.zip")).toBe(false);
    expect(registry.resolve({ formatId: null, sourceKind: "bytes", documentId: "archive.zip" })).toBeNull();

    registry.register({
      owner: "core.error",
      family: "error",
      defaultProfile: "unsupported",
      factory: factory("error", [], []),
    });
    expect(registry.resolve({ formatId: null, sourceKind: "bytes", documentId: "archive.zip" }))
      .toMatchObject({ family: "error" });
  });

  it("rejects a source profile the owner did not register", () => {
    const registry = new DocumentSurfaceRegistry();
    registry.register({
      owner: "core.viewer",
      family: "viewer",
      defaultProfile: "bytes",
      factory: factory("viewer", [], []),
      sources: { bytes: "bytes" },
      selectSourceProfile: () => "invented",
    });

    expect(() => registry.showsBytes("photo.png")).toThrow("selected unregistered profile invented");
  });

  it("uses the explicit error surface only after format and source fallbacks", () => {
    const registry = new DocumentSurfaceRegistry();
    registry.register({
      owner: "core.error",
      family: "error",
      defaultProfile: "unsupported",
      factory: factory("error", [], []),
    });

    expect(registry.resolve({ formatId: null, sourceKind: "bytes" })).toMatchObject({
      owner: "core.error",
      family: "error",
      profile: "unsupported",
    });
  });

  it("rejects and destroys a mounted surface with no declared mode", () => {
    const registry = new DocumentSurfaceRegistry();
    const destroyed: string[] = [];
    const base = factory("text", destroyed, []);
    registry.register({
      owner: "core.text",
      family: "text",
      defaultProfile: "plain-text",
      sources: { text: "plain-text" },
      factory: {
        mount(profile, context) {
          return { ...base.mount(profile, context), modes: [] };
        },
      },
    });

    expect(() =>
      registry.mount({ formatId: null, sourceKind: "text" }, mountContext),
    ).toThrow("declares no modes");
    expect(destroyed).toEqual(["note.md"]);
  });
  it("localizes static fallback text and aria labels, then updates live", async () => {
    document.body.replaceChildren();
    localStorage.clear();
    localStorage.setItem("fub.locale.language", "en");
    const stopStrings = mountStrings(() => {});
    const viewerParent = document.createElement("div");
    const errorParent = document.createElement("div");
    document.body.append(viewerParent, errorParent);
    const registry = createDocumentSurfaceRegistry({
      onChange: vi.fn(),
      onSelectionChange: vi.fn(),
      onOpenWikilink: vi.fn(),
      onOpenPath: vi.fn(),
      onOpenDocument: vi.fn(),
      onSearchTag: vi.fn(),
      completions: {
        searchNotes: async () => [],
        listTags: async () => [],
      },
    });
    let viewer: EditorSurface | undefined;
    let error: EditorSurface | undefined;
    try {
      viewer = registry.mount(
        { formatId: null, sourceKind: "bytes" },
        { paneId: "pane-bytes", documentId: "image.bin", parent: viewerParent },
      );
      error = registry.mount(
        { formatId: null, sourceKind: "text", override: { family: "error" } },
        { paneId: "pane-error", documentId: "unknown", parent: errorParent },
      );
      const viewerElement = viewerParent.firstElementChild as HTMLElement;
      const errorElement = errorParent.firstElementChild as HTMLElement;
      expect(viewerElement.textContent).toBe("Binary preview unavailable");
      expect(viewerElement.getAttribute("aria-label")).toBe("Binary preview unavailable");
      expect(errorElement.textContent).toBe("No surface available");
      expect(errorElement.getAttribute("aria-label")).toBe("No surface available");

      const changeLanguage = async (value: string) => {
        localeState.value = value;
        forwardNotice({
          event: { type: "setting_changed", key: "locale.language", scope: "machine" },
          origin: { actor: { kind: "kernel" }, batch: null },
        });
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      };

      await changeLanguage("it");
      expect(viewerElement.textContent).toBe("Anteprima binaria non disponibile");
      expect(viewerElement.getAttribute("aria-label")).toBe("Anteprima binaria non disponibile");
      expect(errorElement.textContent).toBe("Nessuna superficie disponibile");
      expect(errorElement.getAttribute("aria-label")).toBe("Nessuna superficie disponibile");

      await changeLanguage("en");
      expect(viewerElement.textContent).toBe("Binary preview unavailable");
      expect(viewerElement.getAttribute("aria-label")).toBe("Binary preview unavailable");

      viewer.destroy();
      viewer = undefined;
      await changeLanguage("it");
      expect(viewerElement.textContent).toBe("Binary preview unavailable");
    } finally {
      viewer?.destroy();
      error?.destroy();
      stopStrings();
      localStorage.clear();
      document.body.replaceChildren();
    }
  });

});
