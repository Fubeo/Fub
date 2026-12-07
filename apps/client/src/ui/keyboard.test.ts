// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CommandEntry } from "./commands";
import { openLifetime } from "./lifetime";
import { mountKeyboard } from "./keyboard";

const state = vi.hoisted(() => ({
  commands: [] as CommandEntry[],
  modal: false,
}));

vi.mock("./a11y", () => ({
  modalOpen: () => state.modal,
}));

vi.mock("./menu", () => ({
  closeContextMenu: vi.fn(),
}));

vi.mock("./commands", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./commands")>();
  return {
    ...actual,
    allCommands: () => state.commands,
  };
});

function makeCmd(overrides: Partial<CommandEntry> = {}): CommandEntry {
  return {
    id: "test.jump",
    title: "Salta",
    description: "Salta",
    layer: "global",
    binding: "Alt-j",
    declared: "Alt-j",
    spec: null,
    run: () => {},
    ...overrides,
  };
}

function setPlatform(value: string): void {
  Object.defineProperty(navigator, "platform", { value, configurable: true });
}

describe("keyboard inFields & inModals (T3)", () => {
  afterEach(() => {
    state.commands = [];
    state.modal = false;
    setPlatform("Linux x86_64");
    document.body.innerHTML = "";
  });

  it("fires inFields command inside an input on Linux, but yields on Mac for Option-only chords", () => {
    const executed: string[] = [];
    const life = openLifetime();
    mountKeyboard(life, (entry) => executed.push(entry.id));

    const input = document.createElement("input");
    document.body.append(input);
    input.focus();

    // Senza inFields: cede al campo
    state.commands = [makeCmd()];
    setPlatform("Linux x86_64");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "j", altKey: true, bubbles: true, cancelable: true }));
    expect(executed).toEqual([]);

    // Con inFields su Linux: parte anche nel campo
    state.commands = [makeCmd({ inFields: true })];
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "j", altKey: true, bubbles: true, cancelable: true }));
    expect(executed).toEqual(["test.jump"]);

    // Con inFields su Mac con solo Alt (Opzione): resta al campo per comporre caratteri
    setPlatform("MacIntel");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "j", altKey: true, bubbles: true, cancelable: true }));
    expect(executed).toEqual(["test.jump"]);

    life.close();
  });

  it("fires inModals command when a modal is open, and blocks normal commands", () => {
    const executed: string[] = [];
    const life = openLifetime();
    mountKeyboard(life, (entry) => executed.push(entry.id));

    state.modal = true;
    setPlatform("Linux x86_64");

    // Senza inModals: bloccato
    state.commands = [makeCmd()];
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "j", altKey: true, bubbles: true, cancelable: true }));
    expect(executed).toEqual([]);

    // Con inModals: esegue
    state.commands = [makeCmd({ inModals: true })];
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "j", altKey: true, bubbles: true, cancelable: true }));
    expect(executed).toEqual(["test.jump"]);

    life.close();
  });
});
