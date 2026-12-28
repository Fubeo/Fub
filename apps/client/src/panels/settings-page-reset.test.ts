// @vitest-environment happy-dom
// «Ripristina gruppo» in testa alla pagina: l'avviso di riuscita e il suo
// «Annulla» contano solo le voci davvero ripristinate, anche quando una
// scrittura si ferma a metà.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry } from "../host/contract";

const fake = vi.hoisted(() => ({
  failOn: null as string | null,
  entries: [] as unknown[],
  settingsError: null as Error | null,
}));

vi.mock("../host/ipc", () => ({
  api: {
    resetSetting: vi.fn(async (key: string) => {
      if (key === fake.failOn) throw new Error("disco pieno");
    }),
    setSetting: vi.fn(async (key: string) => {
      if (key === fake.failOn) throw new Error("disco pieno");
    }),
  },
}));
vi.mock("../host/query", () => ({
  settings: vi.fn(async () => {
    if (fake.settingsError) throw fake.settingsError;
    return fake.entries;
  }),
}));
vi.mock("../ui/notify", () => ({ notify: vi.fn() }));
vi.mock("../ui/tooltip", () => ({ setTooltip: () => {} }));
// Lo stesso contratto di `write` in `settings.ts`: un errore diventa un avviso
// di guasto, mai un rifiuto che arriva a chi chiama.
vi.mock("./settings", async () => {
  const { notify } = await import("../ui/notify");
  return {
    write: async (action: () => Promise<void>) => {
      try {
        await action();
      } catch {
        notify("guasto", "guasto");
      }
    },
  };
});

import { api } from "../host/ipc";
import { t } from "../i18n/strings";
import { enterVaultVisit, leaveVaultVisit } from "../state/store";
import { notify } from "../ui/notify";
import { pageResetButton } from "./settings-page-reset";

function entry(key: string, value: unknown): SettingEntry {
  return { spec: { key }, value, source: "user" } as unknown as SettingEntry;
}

async function click(button: HTMLButtonElement): Promise<void> {
  button.click();
  await vi.waitFor(() => expect(vi.mocked(notify)).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("«Ripristina gruppo» della pagina", () => {
  beforeEach(() => {
    fake.failOn = null;
    fake.entries = [];
    fake.settingsError = null;
    vi.mocked(api.resetSetting).mockClear();
    vi.mocked(api.setSetting).mockClear();
    vi.mocked(notify).mockClear();
    enterVaultVisit("/a");
  });

  afterEach(() => {
    enterVaultVisit("");
  });

  it("non c'è senza voci cambiate", () => {
    expect(pageResetButton("Editor", [])).toBeNull();
  });

  it("ripristina tutte le voci e l'avviso le conta tutte", async () => {
    await click(pageResetButton("Editor", [entry("a", 1), entry("b", 2), entry("c", 3)])!);
    expect(vi.mocked(api.resetSetting).mock.calls.map(([key]) => key)).toEqual(["a", "b", "c"]);
    const [message, kind, action] = vi.mocked(notify).mock.calls[vi.mocked(notify).mock.calls.length - 1]!;
    expect(kind).toBe("info");
    expect(message).toContain("3");
    expect(action).toMatchObject({ run: expect.any(Function) });
  });

  it("se una scrittura fallisce a metà le altre vanno avanti, e l'avviso e «Annulla» contano solo le voci andate", async () => {
    fake.failOn = "b";
    await click(pageResetButton("Editor", [entry("a", 1), entry("b", 2), entry("c", 3)])!);
    expect(vi.mocked(api.resetSetting).mock.calls.map(([key]) => key)).toEqual(["a", "b", "c"]);
    const calls = vi.mocked(notify).mock.calls;
    expect(calls.map(([, kind]) => kind)).toEqual(["guasto", "info"]);
    const [message, , action] = calls[1]!;
    expect(message).not.toContain("3");
    expect(message).toContain("2");
    // «Annulla» rimette «a» e «c», le due ripristinate (e ancora al predefinito).
    fake.entries = [
      { spec: { key: "a" }, value: null, source: "default" },
      { spec: { key: "b" }, value: 2, source: "user" },
      { spec: { key: "c" }, value: null, source: "default" },
    ];
    await (action as { run: () => Promise<void> }).run();
    expect(vi.mocked(api.setSetting).mock.calls).toEqual([["a", 1], ["c", 3]]);
  });

  it("se non si ripristina niente resta solo l'errore", async () => {
    fake.failOn = "a";
    await click(pageResetButton("Editor", [entry("a", 1)])!);
    expect(vi.mocked(notify).mock.calls.map(([, kind]) => kind)).toEqual(["guasto"]);
  });

  it("«Annulla» dopo un cambio di vault non scrive niente e dice perché", async () => {
    await click(pageResetButton("Editor", [entry("a", 1), entry("b", 2)])!);
    const [, , action] = vi.mocked(notify).mock.calls[vi.mocked(notify).mock.calls.length - 1]!;
    vi.mocked(notify).mockClear();
    fake.entries = [
      { spec: { key: "a" }, value: null, source: "default" },
      { spec: { key: "b" }, value: null, source: "default" },
    ];
    leaveVaultVisit();
    enterVaultVisit("/b");
    await (action as { run: () => Promise<void> }).run();
    expect(api.setSetting).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(
      t("commands.undo_failed", { reason: t("undo.other_vault") }),
      "guasto",
    );
  });

  it("«Annulla» con settings() in errore non tace e dice perché", async () => {
    await click(pageResetButton("Editor", [entry("a", 1)])!);
    const [, , action] = vi.mocked(notify).mock.calls[vi.mocked(notify).mock.calls.length - 1]!;
    vi.mocked(notify).mockClear();
    fake.settingsError = new Error("host non risponde");
    await (action as { run: () => Promise<void> }).run();
    expect(api.setSetting).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(
      t("commands.undo_failed", { reason: "host non risponde" }),
      "guasto",
      { label: t("app.retry"), run: expect.any(Function) },
    );
    // I valori di prima non sono persi: «Riprova» li rimette.
    const [, , retry] = vi.mocked(notify).mock.calls[0]!;
    fake.settingsError = null;
    fake.entries = [{ spec: { key: "a" }, value: null, source: "default" }];
    await (retry as { run: () => Promise<void> }).run();
    expect(vi.mocked(api.setSetting).mock.calls).toEqual([["a", 1]]);
  });

  it("«Annulla» che non rimette una voce rimette le altre e offre «Riprova»", async () => {
    await click(pageResetButton("Editor", [entry("a", 1), entry("b", 2)])!);
    const [, , action] = vi.mocked(notify).mock.calls[vi.mocked(notify).mock.calls.length - 1]!;
    vi.mocked(notify).mockClear();
    fake.entries = [
      { spec: { key: "a" }, value: null, source: "default" },
      { spec: { key: "b" }, value: null, source: "default" },
    ];
    fake.failOn = "a";
    await (action as { run: () => Promise<void> }).run();
    expect(vi.mocked(api.setSetting).mock.calls.map(([key]) => key)).toEqual(["a", "b"]);
    expect(vi.mocked(notify).mock.calls).toEqual([
      [t("commands.undo_failed", { reason: "disco pieno" }), "guasto", { label: t("app.retry"), run: expect.any(Function) }],
    ]);
  });

  it("se il vault cambia a metà del ripristino, smette di azzerare le voci che restano", async () => {
    vi.mocked(api.resetSetting).mockImplementationOnce(async () => {
      leaveVaultVisit();
      enterVaultVisit("/b");
    });
    await click(pageResetButton("Editor", [entry("a", 1), entry("b", 2)])!);
    expect(vi.mocked(api.resetSetting).mock.calls.map(([key]) => key)).toEqual(["a"]);
  });

  it("se il vault cambia a metà di «Annulla», smette di scrivere e dice perché", async () => {
    await click(pageResetButton("Editor", [entry("a", 1), entry("b", 2)])!);
    const [, , action] = vi.mocked(notify).mock.calls[vi.mocked(notify).mock.calls.length - 1]!;
    vi.mocked(notify).mockClear();
    fake.entries = [
      { spec: { key: "a" }, value: null, source: "default" },
      { spec: { key: "b" }, value: null, source: "default" },
    ];
    vi.mocked(api.setSetting).mockImplementationOnce(async () => {
      leaveVaultVisit();
      enterVaultVisit("/b");
    });
    await (action as { run: () => Promise<void> }).run();
    expect(vi.mocked(api.setSetting).mock.calls).toEqual([["a", 1]]);
    expect(notify).toHaveBeenCalledWith(
      t("commands.undo_failed", { reason: t("undo.other_vault") }),
      "guasto",
    );
  });
});
