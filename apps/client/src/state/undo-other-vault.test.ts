// «Annulla» su un avviso rimasto dopo il cambio di vault: `undoLastOperation`
// controlla la permanenza del gesto (`vaultVisit`) prima di parlare con l'host,
// così un clic tardivo non disfa l'ultima operazione del vault aperto adesso.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeHost, type FakeHost } from "../host/fake";

const box = vi.hoisted(() => ({ host: null as FakeHost | null }));

vi.mock("../host/ipc", () => ({
  api: new Proxy(
    {},
    {
      get: (_target, name: string) => (...args: unknown[]) => {
        if (!box.host) throw new Error("l'host finto non è stato montato");
        return (box.host.module.api as unknown as Record<string, (...a: unknown[]) => unknown>)[name]!(...args);
      },
    },
  ),
}));

import { t } from "../i18n/strings";
import { enterVaultVisit, leaveVaultVisit, state, vaultVisit } from "./store";
import { undoLastOperation } from "./vault";

describe("undoLastOperation e la permanenza nel vault", () => {
  beforeEach(async () => {
    const host = createFakeHost({ root: "/a", file: { "prima.md": "testo" } });
    box.host = host;
    enterVaultVisit("/a");
    // Un'operazione annullabile nel registro del finto, così `vault.undo` ha
    // qualcosa da disfare quando la permanenza regge.
    await host.module.api.invokeCommand("note.rename", { doc: "prima.md", to: "dopo.md" }, "apply", "/a");
    host.calls.length = 0;
  });

  afterEach(() => {
    state.vaultRoot = "";
    box.host = null;
  });

  it("nella stessa permanenza invoca vault.undo una volta", async () => {
    const visit = vaultVisit();
    expect(visit).not.toBeNull();
    await undoLastOperation(visit);
    expect(box.host!.atGate("invokeCommand").map((call) => call.args)).toEqual([
      ["vault.undo", undefined, undefined, "/a"],
    ]);
    expect(box.host!.files()).toEqual({ "prima.md": "testo" });
  });

  it("dopo leaveVaultVisit rifiuta e non manda nessuna chiamata all'host", async () => {
    const visit = vaultVisit();
    leaveVaultVisit();
    await expect(undoLastOperation(visit)).rejects.toThrow(t("undo.other_vault"));
    expect(box.host!.calls).toEqual([]);
  });

  it("dopo il cambio di vault rifiuta con la frase nuova e non tocca il vault aperto", async () => {
    const visit = vaultVisit();
    leaveVaultVisit();
    enterVaultVisit("/b");
    await expect(undoLastOperation(visit)).rejects.toThrow(
      "il vault di quell'operazione è stato chiuso, e da qui non si può più annullare",
    );
    expect(box.host!.calls).toEqual([]);
  });

  it("con visit null rifiuta sempre, sia nel vault sia fra un vault e l'altro", async () => {
    await expect(undoLastOperation(null)).rejects.toThrow(t("undo.other_vault"));
    leaveVaultVisit();
    await expect(undoLastOperation(null)).rejects.toThrow(t("undo.other_vault"));
    expect(box.host!.calls).toEqual([]);
  });
});
