// Il pacchetto dei documenti sull'IPC dell'host (ADR 0255): i comandi
// `read_document_package`, `write_document_package`, quelli della bozza
// (`save_document_draft`, `read_document_draft_package`), `read_document_font`
// per i caratteri del sistema e `read_document_rendition` per le immagini che
// la WebView non legge, con la `invoke` nativa iniettata da `host/ipc.ts`,
// l'unico modulo che importa Tauri.

import type { TauriInvoke } from "../editors/media/transport";
import type { DocumentSource } from "./contract-commands";
import {
  DOCUMENT_WRITE_HEADER,
  DocumentPackageFailure,
  isDocumentPackageError,
  isDocumentWriteHeader,
  isPackageMeta,
  type DocumentWriteHeader,
  type ReadPackage,
} from "./contract-documents";

/// Quante volte la lettura ricomincia quando il file cambia fra i metadati e
/// i byte: un file che cambia di continuo non si legge, e lo dice.
const READ_ATTEMPTS = 3;

/// L'errore di un comando del pacchetto: quello del contratto diventa
/// [`DocumentPackageFailure`]; quello dell'host resta il `PluginError` che è.
export function packageFailure(error: unknown): unknown {
  return isDocumentPackageError(error) ? new DocumentPackageFailure(error) : error;
}

/// Legge il pacchetto di `id` sotto la chiave di apertura `open`: i metadati
/// e la revisione da `read_document` con `prefer: "package"`, poi i byte di
/// quella revisione. Un documento che non è di videoscrittura è
/// `unreadable_package`; un file cambiato fra le due letture si rilegge.
export async function readDocumentPackage(
  invoke: TauriInvoke,
  id: string,
  open: string,
  vault?: string,
): Promise<ReadPackage> {
  const where = vault ? { vault } : {};
  for (let attempt = 1; ; attempt += 1) {
    const source = await invoke<DocumentSource>("read_document", { id, open, prefer: "package", ...where });
    if (source.text_kind !== "package" || !isPackageMeta(source.package)) {
      throw new DocumentPackageFailure({ kind: "unreadable_package" });
    }
    try {
      const bytes = await invoke<ArrayBuffer>("read_document_package", { id, base: source.revision, ...where });
      return { meta: source.package, bytes: new Uint8Array(bytes), revision: source.revision };
    } catch (error) {
      const changed = isDocumentPackageError(error) && error.kind === "conflict";
      if (!changed || attempt >= READ_ATTEMPTS) throw packageFailure(error);
    }
  }
}

/// Scrive `bytes` come pacchetto di `header.id`: il corpo binario, e i
/// parametri nell'intestazione `x-fub-document-write` (JSON con
/// percent-encoding). Dà la revisione dei byte sul disco.
export async function writeDocumentPackage(
  invoke: TauriInvoke,
  header: DocumentWriteHeader,
  bytes: Uint8Array,
): Promise<{ revision: string }> {
  if (!isDocumentWriteHeader(header)) throw new DocumentPackageFailure({ kind: "unreadable_package" });
  const encoded = encodeURIComponent(JSON.stringify(header));
  try {
    const revision = await invoke<string>("write_document_package", bytes, {
      headers: { [DOCUMENT_WRITE_HEADER]: encoded },
    });
    return { revision };
  } catch (error) {
    throw packageFailure(error);
  }
}

/// I byte del carattere installato nel sistema per `family` nello stile
/// chiesto, o `null` quando il sistema non l'ha: l'host risponde col corpo
/// vuoto. Un nome che l'host rifiuta (vuoto, con caratteri di controllo,
/// troppo lungo) resta il suo `PluginError`.
export async function readDocumentFont(
  invoke: TauriInvoke,
  family: string,
  bold: boolean,
  italic: boolean,
): Promise<Uint8Array | null> {
  const bytes = await invoke<ArrayBuffer>("read_document_font", { family, bold, italic });
  return bytes.byteLength > 0 ? new Uint8Array(bytes) : null;
}

/// Il PNG di un'immagine del documento che la WebView non decodifica (un
/// TIFF, un EMF o un WMF): i byte dell'immagine vanno all'host come corpo
/// binario, e `null` quando l'host risponde vuoto (non c'è resa). Un'immagine
/// oltre il tetto resta il `PluginError` dell'host.
export async function readDocumentRendition(invoke: TauriInvoke, image: Uint8Array): Promise<Uint8Array | null> {
  const bytes = await invoke<ArrayBuffer>("read_document_rendition", image);
  return bytes.byteLength > 0 ? new Uint8Array(bytes) : null;
}

/// Scrive la bozza del pacchetto di `id`, partito dalla revisione `base`: i
/// byte come corpo, i parametri nella stessa intestazione della scrittura.
export async function saveDocumentDraft(
  invoke: TauriInvoke,
  id: string,
  base: string,
  bytes: Uint8Array,
  vault?: string,
): Promise<void> {
  const header: DocumentWriteHeader = { id, base, create: false, ...(vault ? { vault } : {}) };
  if (!isDocumentWriteHeader(header)) throw new DocumentPackageFailure({ kind: "unreadable_package" });
  try {
    await invoke<null>("save_document_draft", bytes, {
      headers: { [DOCUMENT_WRITE_HEADER]: encodeURIComponent(JSON.stringify(header)) },
    });
  } catch (error) {
    throw packageFailure(error);
  }
}

/// L'ultima bozza del pacchetto di `id`, o `null` se non c'è. Il corpo è una
/// riga JSON `{ base, at }`, un a capo e i byte (`read_document_draft_package`).
export async function readDocumentDraftPackage(
  invoke: TauriInvoke,
  id: string,
  vault?: string,
): Promise<{ base: string; at: string; bytes: Uint8Array } | null> {
  let body: ArrayBuffer;
  try {
    body = await invoke<ArrayBuffer>("read_document_draft_package", { id, ...(vault ? { vault } : {}) });
  } catch (error) {
    throw packageFailure(error);
  }
  return draftFrame(new Uint8Array(body));
}

/// La bozza nel corpo di `read_document_draft_package`; un corpo di forma
/// diversa è `unreadable_package`.
export function draftFrame(frame: Uint8Array): { base: string; at: string; bytes: Uint8Array } | null {
  if (frame.byteLength === 0) return null;
  const split = frame.indexOf(0x0a);
  let head: unknown = null;
  try {
    head = split > 0 ? JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(frame.subarray(0, split))) : null;
  } catch {
    head = null;
  }
  const base = (head as { base?: unknown } | null)?.base;
  const at = (head as { at?: unknown } | null)?.at;
  if (typeof base !== "string" || !/^\d+$/.test(base) || typeof at !== "string" || !/^\d+$/.test(at)) {
    throw new DocumentPackageFailure({ kind: "unreadable_package" });
  }
  return { base, at, bytes: frame.slice(split + 1) };
}
