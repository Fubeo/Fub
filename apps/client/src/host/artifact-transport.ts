// Un artefatto (un file esportato) che passa al sistema: i byte sono il corpo
// binario del comando, il nome e il tipo stanno nell'intestazione, come nel
// deposito di un file. Un elenco di numeri in JSON peserebbe quattro volte
// tanto sui PDF e sulle immagini grandi.

import type { TauriInvoke } from "../editors/media/transport";

export const ARTIFACT_HEADER = "x-fub-artifact";

export type SaveArtifactOutcome = { status: "saved"; path: string } | { status: "cancelled" };
/** How «Print…» went: opened in the system PDF program, no such program, or not written. */
export type PrintArtifactOutcome = { status: "opened" } | { status: "no_viewer" } | { status: "unwritable"; reason: string };

function named(suggestedName: string, mediaType: string): { headers: Record<string, string> } {
  const header = { suggested_name: suggestedName, media_type: mediaType };
  return { headers: { [ARTIFACT_HEADER]: encodeURIComponent(JSON.stringify(header)) } };
}

export async function saveArtifact(
  invoke: TauriInvoke,
  suggestedName: string,
  mediaType: string,
  bytes: Uint8Array,
): Promise<SaveArtifactOutcome> {
  return invoke<SaveArtifactOutcome>("save_artifact", bytes, named(suggestedName, mediaType));
}

export async function printArtifact(
  invoke: TauriInvoke,
  suggestedName: string,
  mediaType: string,
  bytes: Uint8Array,
): Promise<PrintArtifactOutcome> {
  return invoke<PrintArtifactOutcome>("print_artifact", bytes, named(suggestedName, mediaType));
}
