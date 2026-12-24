// @vitest-environment happy-dom
// Il testo che una superficie comincia a tenere mentre la sessione legge il
// disco, con la Sorgente vera di un disegno Excalidraw: registra il file
// intero, e ricaricato sotto di lei scriverebbe sopra il testo appena letto.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mountExvSurface } from "../editors/spatial/exv-surface";
import type { DocumentSource, Origin, PluginError, WriteBase } from "../host/contract";
import { DocumentSessionCollection } from "./document-session";
import { acceptText, fakeApi } from "./document-session-test-support";
import { textRevision } from "./text-revision";

const DOC = "Prova.excalidraw.md";
const WATCHER: Origin = { actor: { kind: "watcher" }, batch: null };
const file = (label: string) =>
  `# Excalidraw Data\n\n%%\n## Drawing\n\`\`\`json\n${JSON.stringify({ type: "excalidraw", version: 2, elements: [], appState: { label }, files: {} })}\n\`\`\`\n%%\n`;

/** La sessione vera su un disco finto, con la Sorgente aperta e a fuoco. */
async function openSource() {
  let disk = file("prima");
  const read = async (): Promise<DocumentSource> =>
    ({ text: disk, revision: textRevision(disk), format_id: "markdown", source_kind: "text", text_kind: "source" });
  const api = fakeApi();
  api.readDocument = read;
  api.writeDocument = vi.fn(async (_id: string, text: string, base: WriteBase) => {
    if (base.kind === "descends_from" && base.value !== textRevision(disk)) {
      throw { kind: "conflict", message: "cambiato sul disco" } satisfies PluginError;
    }
    disk = text;
    return textRevision(text);
  });
  const sessions = new DocumentSessionCollection(api);
  const parent = document.createElement("div");
  document.body.append(parent);
  const surface = mountExvSurface({ paneId: "p", documentId: DOC, formatId: "markdown", parent } as never, null, {
    onChange: ({ text, operation }) => void sessions.acceptSurfaceChange(DOC, "p", { text, operation }),
  });
  surface.buffer!.setDoc(await sessions.read(DOC));
  sessions.attachSurface(DOC, {
    id: "p",
    sync: (update) => surface.buffer!.syncDoc(update.kind === "operation" ? { text: update.text, operation: update.operation } : update.text),
    pendingText: () => surface.buffer!.pendingText!(),
    commitPending: () => surface.buffer!.commitPending!(),
    watchPending: (listener) => surface.buffer!.watchPending!(listener),
  });
  surface.setMode!("source");
  const pre = parent.querySelector<HTMLElement>(".exv-pre")!;
  pre.tabIndex = 0;
  pre.focus();
  expect(document.activeElement).toBe(pre);
  return {
    sessions,
    surface,
    disk: () => disk,
    outside: (text: string) => { disk = text; },
    type: (text: string) => {
      pre.textContent = text;
      pre.dispatchEvent(new Event("input"));
    },
    /** La prossima lettura resta in volo finché non si chiama il ritorno. */
    holdRead: () => {
      let open = (): void => {};
      api.readDocument = async () => {
        api.readDocument = read;
        await new Promise<void>((resolve) => { open = resolve; });
        return read();
      };
      return () => open();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("testo tenuto da quando la lettura del disco è partita", () => {
  it("un cambio da fuori diventa una scelta, e il file di fuori non si copre", async () => {
    const pane = await openSource();
    pane.outside(file("fuori"));
    const release = pane.holdRead();
    const change = pane.sessions.handleExternalChange(DOC, WATCHER);
    await vi.advanceTimersByTimeAsync(0);
    pane.type(file("mio"));
    release();
    const outcome = await change;
    await vi.advanceTimersByTimeAsync(2_000);

    expect(pane.disk()).toBe(file("fuori"));
    expect(outcome).toEqual({ kind: "warning", cause: "altra_app" });
    expect(pane.sessions.inspect(DOC)).toMatchObject({ text: file("mio"), dirty: true, result: "conflitto" });
    pane.surface.destroy();
  });

  it("«Usa la versione sul disco» non passa sopra a ciò che si è scritto dopo la scelta", async () => {
    const pane = await openSource();
    pane.outside(file("fuori"));
    acceptText(pane.sessions, DOC, file("mio"));
    await pane.sessions.flush(DOC);
    expect(pane.sessions.inspect(DOC)!.result).toBe("conflitto");
    const release = pane.holdRead();
    const resolving = pane.sessions.resolveConflict(DOC, "theirs");
    await vi.advanceTimersByTimeAsync(0);
    pane.type(file("ancora mio"));
    release();
    const outcome = await resolving;
    await vi.advanceTimersByTimeAsync(2_000);

    expect(pane.disk()).toBe(file("fuori"));
    expect(pane.sessions.inspect(DOC)).toMatchObject({ text: file("ancora mio"), result: "conflitto" });
    expect(outcome).toMatchObject({ kind: "discarded", reload: { kind: "stale" } });
    pane.surface.destroy();
  });
});
