// L'host finto: rinominare una nota e spostarne molte, come `note.rename` e
// `note.move` del kernel.
import { childName } from "../rules/organizer";
import type { CommandOutcome, Failure, KernelEvent, Organization, PluginError } from "./contract";
import type { Document } from "./fake-options";
import { moveNote, renameRewritesCounted } from "./fake-vault";

/// Ciò che dell'host finto serve per spostare: i documenti, l'organizzazione,
/// la scrittura che cambia revisione e gli eventi.
export interface FakeMoveHost {
  docs: Map<string, Document>;
  organization: () => Organization;
  write: (id: string, text: string) => string;
  emit: (event: KernelEvent) => unknown;
}

/// `note.rename`. Come il kernel, una destinazione occupata è un rifiuto e mai
/// una sovrascrittura: la nota che c'era resta, e quella spostata pure. La
/// rinomina si porta dietro i wikilink che la nominavano (anche quelli della
/// nota stessa): le note toccate cambiano revisione e lo dicono con
/// `document_changed`.
export function renameInFake(host: FakeMoveHost, from: string, to: string): number {
  const { docs } = host;
  const before = docs.get(from);
  if (!before) throw new Error(`host fake: «${from}» non esiste`);
  if (to !== from && docs.has(to)) throw { kind: "already_exists", message: `«${to}» c'è già` } satisfies PluginError;
  const { texts: rewritten, links } = renameRewritesCounted(new Map([...docs].map(([id, entry]) => [id, entry.text])), from, to);
  docs.delete(from);
  docs.set(to, before);
  moveNote(host.organization(), from, to);
  const own = rewritten.get(from);
  if (own !== undefined) host.write(to, own);
  host.emit({ type: "document_renamed", from, to });
  for (const [id, text] of rewritten) {
    if (id === from) continue;
    host.write(id, text);
    host.emit({ type: "document_changed", id });
  }
  return links;
}

/// `note.move`: ogni nota nella cartella col suo nome, una rinomina alla
/// volta. Una che non si sposta non ferma le altre e finisce nell'esito
/// parziale col suo errore; una già lì non ha niente da fare.
export function moveInFake(host: FakeMoveHost, args: Record<string, unknown> | null | undefined): CommandOutcome {
  const docs = Array.isArray(args?.docs) ? [...new Set(args.docs.map(String))] : [];
  const folder = String(args?.folder ?? "").trim().replace(/^\/+|\/+$/g, "");
  const failures: Failure[] = [];
  let done = 0;
  for (const from of docs) {
    const to = folder ? `${folder}/${childName(from)}` : childName(from);
    if (to === from) continue;
    try {
      renameInFake(host, from, to);
      done += 1;
    } catch (error) {
      const known = typeof error === "object" && error !== null && "kind" in error;
      failures.push({ subject: from, error: known ? (error as PluginError) : { kind: "not_found", message: from } });
    }
  }
  const partial = failures.length ? { attempted: docs.length, done, failures } : null;
  return { notify: null, effect: { kind: "done" }, undo: null, partial };
}
