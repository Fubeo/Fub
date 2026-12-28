// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { namesNote } from "./document-shell-ports";

// La shell montata non serve a leggere un nome.
vi.mock("./document-controller-open", () => ({ linkedPdfPage: vi.fn(), openDocumentBeside: vi.fn() }));
vi.mock("./document-controller-modes", () => ({ reveal: vi.fn() }));
vi.mock("./document-controller-ports", () => ({ drawingImages: {}, pickDrawingImage: vi.fn(), pickVaultDrawing: vi.fn(), vaultDrawings: vi.fn() }));
vi.mock("./leave-pane", () => ({ leavesFocused: vi.fn() }));
vi.mock("./vault", () => ({ createNote: vi.fn(), folderOfNote: vi.fn() }));
vi.mock("../ui/web-viewer", () => ({ openWebLink: vi.fn() }));
vi.mock("../host/query", () => ({ resolvedReference: vi.fn() }));

describe("un link di un documento che non trova niente", () => {
  it.each(["Mostra", "Viaggi/Torino", "Versione 2.1"])("«%s» può nascere come nota", (name) => {
    expect(namesNote(name)).toBe(true);
  });

  it.each(["", "  ", "foto.png", "Lettera.docx", "Lettera.rtf", "Modello.dot", "Modello.dotx", "../fuori", "./qui"])("«%s» no", (name) => {
    expect(namesNote(name)).toBe(false);
  });
});
