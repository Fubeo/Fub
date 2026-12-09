// @vitest-environment happy-dom
// «Ripristina gruppo» in testa alla pagina: l'avviso di riuscita e il suo
// «Annulla» contano solo le voci davvero ripristinate, anche quando una
// scrittura si ferma a metà.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry } from "../host/contract";

const fake = vi.hoisted(() => ({ failOn: null as string | null, entries: [] as unknown[] }));

vi.mock("../host/ipc", () => ({
  api: {
    resetSetting: vi.fn(async (key: string) => {
      if (key === fake.failOn) throw new Error("disco pieno");
    }),
    setSetting: vi.fn(async () => {}),
  },
}));
vi.mock("../host/query", () => ({ settings: async () => fake.entries }));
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
    vi.mocked(api.resetSetting).mockClear();
    vi.mocked(api.setSetting).mockClear();
    vi.mocked(notify).mockClear();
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

  it("se una scrittura fallisce a metà, l'avviso e «Annulla» contano solo le voci andate", async () => {
    fake.failOn = "b";
    await click(pageResetButton("Editor", [entry("a", 1), entry("b", 2), entry("c", 3)])!);
    expect(vi.mocked(api.resetSetting).mock.calls.map(([key]) => key)).toEqual(["a", "b"]);
    const calls = vi.mocked(notify).mock.calls;
    expect(calls.map(([, kind]) => kind)).toEqual(["guasto", "info"]);
    const [message, , action] = calls[1]!;
    expect(message).not.toContain("3");
    // «Annulla» rimette solo «a», l'unica ripristinata (e ancora al predefinito).
    fake.entries = [
      { spec: { key: "a" }, value: null, source: "default" },
      { spec: { key: "b" }, value: 2, source: "user" },
      { spec: { key: "c" }, value: 3, source: "user" },
    ];
    await (action as { run: () => Promise<void> }).run();
    expect(vi.mocked(api.setSetting).mock.calls).toEqual([["a", 1]]);
  });

  it("se fallisce la prima scrittura resta solo l'errore", async () => {
    fake.failOn = "a";
    await click(pageResetButton("Editor", [entry("a", 1), entry("b", 2)])!);
    expect(vi.mocked(notify).mock.calls.map(([, kind]) => kind)).toEqual(["guasto"]);
  });
});
