// @vitest-environment happy-dom

// Dove va il fuoco quando il lanciatore si chiude per aprire un documento:
// lo prende il documento, non torna prima all'editor di prima. In WebKit quel
// ritorno, con lo strato del lanciatore ancora nella pagina, ricalcolava stile
// e layout di tutto prima che l'apertura cominciasse. I casi generali del
// lanciatore stanno in `launcher.test.ts`, coi suoi stessi finti.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { press } from "../../../kit/testing";
import { resetHintSources } from "../../../editors/core/hints";
import { resetShellCommands } from "../../../ui/commands";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { state } from "../../../state/store";
import type { Listing, Row } from "./sources";
import { world } from "./launcher.test-data";
import { createManualDriver, setMotionDriver } from "../../../moto/driver";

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

import { ASK_DELAY_MS, mountLauncher, type Launcher } from "./launcher";

const listed = (rows: Row[]): Listing => ({ rows, note: null, total: null });
const note = (doc: string): Row => ({ kind: "note", key: `n:${doc}`, doc, hit: "name", at: null, snippet: null });
const offer = (name: string): Listing => ({ rows: [], note: "nessuna", total: null, suggest: true, create: name });
const field = (): HTMLInputElement => document.querySelector(".launcher-input") as HTMLInputElement;
const surface = (): HTMLElement | null => document.querySelector(".launcher");

async function settle(): Promise<void> {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve();
}

let lifetime: Lifetime;
let launcher: Launcher;
let vaultBefore = "";
let elsewhere: HTMLElement;
let editor: HTMLElement;

beforeEach(() => {
  resetShellCommands();
  resetHintSources();
  world.log.length = 0;
  world.notices.length = 0;
  world.openFails = false;
  world.opened = null;
  world.created = "Nuova.md";
  world.named = [];
  world.answer = () => listed([note("Uno.md"), note("Due.md")]);
  world.modified = async () => null;
  world.render = async (doc) => ({ html: `<p>Resa di ${doc}</p>`, parts: [] });
  vaultBefore = state.vaultRoot;
  state.vaultRoot = "/vault";
  document.body.innerHTML = '<button id="altrove" type="button">Altrove</button><div id="editor" tabindex="-1"></div>';
  elsewhere = document.getElementById("altrove")!;
  editor = document.getElementById("editor")!;
  // Il fuoco è dell'editor di prima: è lui che lo aveva aprendo il lanciatore.
  elsewhere.focus();
  lifetime = openLifetime();
  launcher = mountLauncher(lifetime);
});

afterEach(() => {
  lifetime.close();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  state.vaultRoot = vaultBefore;
});

describe("il fuoco quando si apre un documento", () => {
  it("scegliendo una nota il fuoco non torna a chi l'aveva: lo prende il documento aperto", async () => {
    world.opened = () => editor.focus();
    launcher.open("all");
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    press(field(), "Enter");
    expect(surface()).toBeNull();
    await settle();
    expect(world.log).toEqual(["open Uno.md"]);
    expect(document.activeElement).toBe(editor);
    expect(focus.mock.contexts).toEqual([editor]);
  });

  it("se il documento non prende il fuoco, finita l'apertura torna a chi l'aveva", async () => {
    launcher.open("all");
    press(field(), "Enter");
    // Chiuso il lanciatore, mentre il documento si apre, nessuno ha il fuoco.
    expect(document.activeElement).toBe(document.body);
    await settle();
    expect(world.log).toEqual(["open Uno.md"]);
    expect(document.activeElement).toBe(elsewhere);
  });

  it("un'apertura fallita lo dice e rende il fuoco a chi l'aveva", async () => {
    world.openFails = true;
    launcher.open("all");
    press(field(), "Enter");
    await settle();
    expect(world.notices.map((each) => each.tone)).toEqual(["guasto"]);
    expect(document.activeElement).toBe(elsewhere);
  });

  it("chi aveva il fuoco e intanto è sparito non lo riprende", async () => {
    world.opened = () => elsewhere.remove();
    launcher.open("all");
    press(field(), "Enter");
    await settle();
    expect(elsewhere.isConnected).toBe(false);
    expect(document.activeElement).toBe(document.body);
    expect(world.log).toEqual(["open Uno.md"]);
  });

  it("Maiusc-Invio che crea la nota non riporta il fuoco all'editor di prima", async () => {
    world.answer = () => offer("Idea");
    world.opened = () => editor.focus();
    launcher.open("all");
    vi.useFakeTimers();
    field().value = "Idea";
    field().dispatchEvent(new Event("input", { bubbles: true }));
    vi.advanceTimersByTime(ASK_DELAY_MS);
    vi.useRealTimers();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    press(field(), "Enter", { shiftKey: true });
    await settle();
    expect(world.log).toEqual(["create Idea in -", "open Nuova.md", "focus editor"]);
    expect(focus.mock.contexts).toEqual([editor]);
  });
});

describe("il fuoco quando non si apre niente", () => {
  it("Esc lo rende subito a chi l'aveva", () => {
    launcher.open("all");
    press(field(), "Escape");
    expect(surface()).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });
});

// L'uscita del lanciatore: un'immagine (`prepareExit`) che sfuma in 140 ms
// (`DURATION.swap`).
// Chiudendo per aprire un documento non c'è: copiarla e misurarla costava
// 6–8 ms prima dell'apertura, e la corsa andava in pari con lei.
describe("l'uscita del lanciatore", () => {
  const ghost = (): Element | null => document.body.querySelector(":scope > [inert]");

  beforeEach(() => {
    // Un layout finto con un riquadro vero, e un moto che non è istantaneo:
    // senza, `prepareExit` non farebbe immagini in nessuno dei due casi.
    setMotionDriver(createManualDriver());
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 300));
  });

  afterEach(() => {
    setMotionDriver(null);
  });

  it("scegliendo una nota se ne va di colpo, senza immagine che sfuma", async () => {
    world.opened = () => editor.focus();
    launcher.open("all");
    press(field(), "Enter");
    expect(surface()).toBeNull();
    expect(ghost()).toBeNull();
    await settle();
    expect(world.log).toEqual(["open Uno.md"]);
    expect(ghost()).toBeNull();
  });

  it("con Esc sfuma come nel simulatore", () => {
    launcher.open("all");
    press(field(), "Escape");
    // Resta solo l'immagine, inerte: la scheda vera non c'è più.
    expect(document.querySelector(".launcher:not([inert] *, [inert])")).toBeNull();
    expect(ghost()).not.toBeNull();
  });
});
