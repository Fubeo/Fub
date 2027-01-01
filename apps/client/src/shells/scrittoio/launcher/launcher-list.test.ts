// @vitest-environment happy-dom

// L'elenco del lanciatore quando i documenti cambiano mentre non lo si può
// rifare: una risposta in arrivo, le azioni aperte. I casi generali stanno in
// `launcher.test.ts`, coi suoi stessi finti.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetHintSources } from "../../../editors/core/hints";
import { resetShellCommands } from "../../../ui/commands";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { emit, state } from "../../../state/store";
import { world } from "./launcher.test-data";
import type { Listing, Row } from "./sources";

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

import { forwardNotice } from "../../../state/kernel";
import { mountLauncher, type Launcher } from "./launcher";

const note = (doc: string): Row => ({ kind: "note", key: `n:${doc}`, doc, hit: "name", at: null, snippet: null });
const listed = (...docs: string[]): Listing => ({ rows: docs.map(note), note: null, total: null });

async function settle(): Promise<void> {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve();
}

const titles = (): string[] => [...document.querySelectorAll(".launcher-row-title")].map((each) => each.textContent ?? "");
const press = (key: string): void => {
  document.querySelector(".launcher-input")!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
};

let lifetime: Lifetime;
let launcher: Launcher;
let vaultBefore = "";

beforeEach(() => {
  resetShellCommands();
  resetHintSources();
  world.asked.length = 0;
  world.log.length = 0;
  vaultBefore = state.vaultRoot;
  state.vaultRoot = "/vault";
  lifetime = openLifetime();
  launcher = mountLauncher(lifetime);
});

afterEach(() => {
  lifetime.close();
  document.body.replaceChildren();
  state.vaultRoot = vaultBefore;
});

describe("una nota trovata per un alias", () => {
  it("mostra l'alias e di chi è", async () => {
    world.answer = () => ({ rows: [{ ...note("Persone/Rossi.md"), alias: "Mario" } as Row], note: null, total: null });
    launcher.open("all");
    await settle();
    expect(titles()).toEqual(["Mario"]);
    expect(document.querySelector(".launcher-row-meta")?.textContent).toContain("Persone/Rossi.md");
  });
});

describe("trascinare una riga", () => {
  const row = (n: number): HTMLElement => document.querySelectorAll<HTMLElement>(".launcher-row")[n]!;
  const pressed = (cell: HTMLElement): boolean => {
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    cell.dispatchEvent(down);
    return !down.defaultPrevented;
  };
  const lift = (cell: HTMLElement): Map<string, string> => {
    const offered = new Map<string, string>();
    const start = new Event("dragstart", { bubbles: true }) as DragEvent;
    Object.defineProperty(start, "dataTransfer", {
      value: { effectAllowed: "none", setData: (type: string, value: string) => offered.set(type, value) },
    });
    cell.dispatchEvent(start);
    return offered;
  };

  it("porta la nota; il lanciatore lascia passare il rilascio e poi si chiude", async () => {
    world.answer = () => listed("Uno.md", "Due.md");
    launcher.open("all");
    await settle();
    expect(pressed(row(1))).toBe(true);
    const offered = lift(row(1));
    expect(offered.get("application/x-fub-note")).toBe("Due.md");
    expect(offered.get("text/uri-list")).toContain("Due.md");
    const layer = document.querySelector<HTMLElement>(".launcher-layer")!;
    expect(layer.style.pointerEvents).toBe("");
    const cell = row(1);
    cell.dispatchEvent(new Event("drag", { bubbles: true }));
    expect(layer.style.pointerEvents).toBe("none");
    cell.dispatchEvent(new Event("dragend", { bubbles: true }));
    expect(launcher.isOpen).toBe(false);
  });

  it("un file che non è un documento si offre come allegato", async () => {
    world.answer = () => listed("Foto/mare.png");
    launcher.open("all");
    await settle();
    const offered = lift(row(0));
    expect(offered.has("application/x-fub-note")).toBe(false);
    expect(JSON.parse(offered.get("application/x-fub-entries")!)).toEqual([{ id: "Foto/mare.png", note: false }]);
  });

  it("le altre righe non si trascinano, e premerle lascia il fuoco al campo", async () => {
    world.answer = () => ({ rows: [{ kind: "tag", key: "t:a", name: "a", count: 1 } as Row], note: null, total: null });
    launcher.open("all");
    await settle();
    expect(row(0).getAttribute("draggable")).toBeNull();
    expect(pressed(row(0))).toBe(false);
  });

  it("premere e rilasciare senza trascinare rende il fuoco al campo", async () => {
    world.answer = () => listed("Uno.md");
    launcher.open("all");
    await settle();
    const input = document.querySelector<HTMLElement>(".launcher-input")!;
    input.blur();
    row(0).dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    expect(document.activeElement).toBe(input);
  });
});

describe("un elenco nato prima di un cambio dei documenti", () => {
  it("una risposta chiesta prima del cambio e arrivata dopo si rifà", async () => {
    let land!: (value: Listing) => void;
    world.answer = () => new Promise<Listing>((resolve) => (land = resolve));
    launcher.open("all");
    emit("documents");
    world.answer = () => listed("Due.md");
    land(listed("Cancellata.md", "Due.md"));
    await settle();
    expect(titles()).toEqual(["Due"]);
    expect(world.asked).toHaveLength(2);
  });

  it("tornando dalle azioni la nota sparita intanto non c'è più", async () => {
    world.answer = () => listed("Cancellata.md", "Due.md");
    launcher.open("all");
    await settle();
    press("Tab");
    world.answer = () => listed("Due.md");
    emit("documents");
    expect(world.asked).toHaveLength(1);
    press("Tab");
    await settle();
    expect(titles()).toEqual(["Due"]);
  });

  it("senza cambi, tornare dalle azioni non rifà la domanda", async () => {
    world.answer = () => listed("Uno.md");
    launcher.open("all");
    await settle();
    press("Tab");
    press("Tab");
    await settle();
    expect(titles()).toEqual(["Uno"]);
    expect(world.asked).toHaveLength(1);
  });
});

describe("una risposta data mentre il vault indicizza", () => {
  const counted = (): string => document.querySelector(".launcher-status")?.textContent ?? "";
  const indexed = async (): Promise<void> => {
    forwardNotice({ origin: { actor: { kind: "kernel" }, batch: null }, event: { type: "index_updated" } } as never);
    await settle();
  };

  it("lo dice accanto al conto, e finita l'indicizzazione si rifà una volta", async () => {
    world.answer = () => ({ ...listed("Uno.md"), partial: true });
    launcher.open("all");
    await settle();
    expect(counted()).toBe("launcher.status.one · launcher.status.indexing");
    world.answer = () => listed("Uno.md", "Zio.md");
    await indexed();
    expect(titles()).toEqual(["Uno", "Zio"]);
    expect(counted()).toBe('launcher.status.count {"count":2}');
    await indexed();
    expect(world.asked).toHaveLength(2);
  });

  it("si rifà anche se non aveva ancora trovato niente", async () => {
    world.answer = () => ({ rows: [], note: "launcher.note.all.indexing", total: null, partial: true });
    launcher.open("all");
    await settle();
    world.answer = () => listed("Zio.md");
    await indexed();
    expect(titles()).toEqual(["Zio"]);
  });
});
