// @vitest-environment happy-dom

// Un interruttore delle impostazioni commutato dal lanciatore senza chiuderlo.
// I casi generali stanno in `launcher.test.ts`, coi suoi stessi finti.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingEntry } from "../../../host/contract";
import { resetHintSources } from "../../../editors/core/hints";
import { resetShellCommands } from "../../../ui/commands";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { state } from "../../../state/store";
import { world } from "./launcher.test-data";

vi.mock("./sources", async () => (await import("./launcher.test-data")).factories["./sources"]!());
vi.mock("../../../i18n/strings", async () => (await import("./launcher.test-data")).factories["../../../i18n/strings"]!());
vi.mock("../../../ui/icons", async () => (await import("./launcher.test-data")).factories["../../../ui/icons"]!());
vi.mock("../../../ui/notify", async () => (await import("./launcher.test-data")).factories["../../../ui/notify"]!());
vi.mock("../../../host/query", async () => (await import("./launcher.test-data")).factories["../../../host/query"]!());
vi.mock("../../../state/note-facts", async () => (await import("./launcher.test-data")).factories["../../../state/note-facts"]!());
vi.mock("../../../ui/when", async () => (await import("./launcher.test-data")).factories["../../../ui/when"]!());
vi.mock("../../../host/ipc", async () => (await import("./launcher.test-data")).factories["../../../host/ipc"]!());
vi.mock("../../../state/document-controller", async () => (await import("./launcher.test-data")).factories["../../../state/document-controller"]!());
vi.mock("../../../state/organization", async () => (await import("./launcher.test-data")).factories["../../../state/organization"]!());
vi.mock("../../../panels/explorer-rows", async () => (await import("./launcher.test-data")).factories["../../../panels/explorer-rows"]!());
vi.mock("../../../state/people", async () => (await import("./launcher.test-data")).factories["../../../state/people"]!());
vi.mock("../../../state/document-windows", async () => (await import("./launcher.test-data")).factories["../../../state/document-windows"]!());
vi.mock("../../../state/layout", async () => (await import("./launcher.test-data")).factories["../../../state/layout"]!());
vi.mock("../../../state/leave-pane", async () => (await import("./launcher.test-data")).factories["../../../state/leave-pane"]!());
vi.mock("../../../state/palette-host", async () => (await import("./launcher.test-data")).factories["../../../state/palette-host"]!());
vi.mock("../../../state/recent", async () => (await import("./launcher.test-data")).factories["../../../state/recent"]!());
vi.mock("../../../state/vault", async () => (await import("./launcher.test-data")).factories["../../../state/vault"]!());
vi.mock("../../../state/command-memory", async () => (await import("./launcher.test-data")).factories["../../../state/command-memory"]!());
vi.mock("../../../ui/palette", async () => (await import("./launcher.test-data")).factories["../../../ui/palette"]!());

import { api } from "../../../host/ipc";
import { mountLauncher, type Launcher } from "./launcher";

async function settle(): Promise<void> {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve();
}

let lifetime: Lifetime;
let launcher: Launcher;
let vaultBefore = "";

beforeEach(() => {
  resetShellCommands();
  resetHintSources();
  world.log.length = 0;
  world.notices.length = 0;
  vaultBefore = state.vaultRoot;
  state.vaultRoot = "/vault";
  lifetime = openLifetime();
  launcher = mountLauncher(lifetime);
});

afterEach(() => {
  lifetime.close();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  state.vaultRoot = vaultBefore;
});

describe("un interruttore commutato sul posto", () => {
  it("se il secondo Ctrl+Invio è rifiutato, la riga tiene il valore del primo e il terzo parte da lì", async () => {
    const entry: SettingEntry = {
      spec: {
        key: "editor.spellcheck", label: "Ortografia", description: "Segna le parole.", group: "Editor", scope: "machine",
        kind: { kind: "toggle", default: false }, program_writable: true,
      },
      value: false,
      source: "default",
    };
    world.answer = () => ({ rows: [{ kind: "setting", key: "s:editor.spellcheck", entry }], note: null, total: null });
    const written = vi.spyOn(api, "setSetting")
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("disco pieno"))
      .mockResolvedValue(undefined);
    launcher.open("all");
    await settle();
    const press = () => document.querySelector(".launcher-input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
    press();
    press();
    await vi.waitFor(() => expect(written).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(document.querySelector(".launcher-status")?.textContent).toContain("disco pieno"));
    press();
    await vi.waitFor(() => expect(written).toHaveBeenCalledTimes(3));
    expect(written.mock.calls.map(([, value]) => value)).toEqual([true, false, false]);
    written.mockRestore();
  });
});
