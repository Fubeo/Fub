// Il pacchetto dei documenti sull'IPC dell'host (ADR 0255): i due comandi
// `read_document_package` e `write_document_package`, e `read_document_font`
// per i caratteri del sistema, con la `invoke` nativa iniettata da
// `host/ipc.ts`, l'unico modulo che importa Tauri.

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
