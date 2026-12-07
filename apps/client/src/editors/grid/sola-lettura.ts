// Apertura di sola lettura di una sessione grid su `CellReaderPort` (spostata
// senza modifiche da `cell-reader.ts` per essere condivisa con `thumb.ts`, Piano 7 T45).

import type { GridBytesSession } from "../../host/contract";
import { GRID_BYTES_PROTOCOL_VERSION, GRID_FAMILY } from "../../host/contract";
import { isErrorKind } from "../../host/errors";
import type { SheetCardPort } from "./card";
import type { GridHost } from "./engine";
import { validateBytesSession } from "./workbook";

export interface ReadOnlyGridPort {
  readonly host: GridHost;
  readonly source: SheetCardPort["source"];
}

export interface OpenedReadOnlyGrid {
  readonly surface: string;
  readonly session: GridBytesSession;
}

/// Apre la sessione di sola lettura del file; `null` se il file non c'è. Una
/// base vecchia (`conflict`) si riprova una volta con quella di adesso.
export async function openReadOnlyGrid(
  port: ReadOnlyGridPort,
  path: string,
): Promise<OpenedReadOnlyGrid | null> {
  for (let attempt = 0; ; attempt++) {
    const source = await port.source(path);
    if (source === null) return null;
    const surface = (await port.host.listGridSurfaces()).find(
      (candidate) =>
        candidate.family === GRID_FAMILY &&
        candidate.protocol_version === GRID_BYTES_PROTOCOL_VERSION &&
        candidate.format === source.format,
    );
    if (!surface) throw new Error("no grid surface for the cell value");
    let session: GridBytesSession;
    try {
      session = await port.host.openGridBytes(surface.id, path, source.journal, source.base);
    } catch (error) {
      if (attempt === 0 && isErrorKind(error, "conflict")) continue;
      throw error;
    }
    try {
      validateBytesSession(session);
    } catch (error) {
      void port.host.closeGridBytes(surface.id, session.instance).catch(() => {});
      throw error;
    }
    return { surface: surface.id, session };
  }
}
