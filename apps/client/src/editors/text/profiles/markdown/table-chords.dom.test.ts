// @vitest-environment happy-dom
// Un comando della tabella dato con una cella scelta, dalla tastiera o dal
// lanciatore, lascia lì il fuoco: la volta dopo vale sulla stessa cella.
import { afterEach, describe, expect, it } from "vitest";
import { markdownKeymap } from "./commands";
import { TABLE_CHORDS } from "./table-chords";
import { press, setup, unmountAll } from "./table-cell-test-support";

const NOTE = "Paragrafo.\n\n| A | B |\n| --- | --- |\n| uno | 1 |\n| due | 2 |\n| tre | 3 |\n";
const table = (...rows: string[]) => `Paragrafo.\n\n| A | B |\n| --- | --- |\n${rows.join("\n")}\n`;

function chord(target: HTMLElement, key: string, more: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, ctrlKey: true, altKey: true, bubbles: true, cancelable: true, ...more });
  target.dispatchEvent(event);
  return event;
}

afterEach(unmountAll);

describe("i comandi della tabella con una cella scelta", () => {
  it("chi ridà il fuoco alla nota lo lascia sulla cella", async () => {
    const { ed, parent, grid } = await setup(NOTE);
    grid.focus();
    press(grid, "ArrowDown");
    for (const atteso of [table("| due | 2 |", "| uno | 1 |", "| tre | 3 |"), table("| due | 2 |", "| tre | 3 |", "| uno | 1 |")]) {
      expect(ed.editorActions!.run("markdown.table.row.down", {})).toBe(true);
      ed.focus!();
      expect(document.activeElement).toBe(parent.querySelector(".tb-grid"));
      expect(ed.buffer.getDoc()).toBe(atteso);
    }
  });

  it("le scorciatoie di righe e colonne valgono anche lì", async () => {
    const { ed, parent, grid } = await setup(NOTE);
    grid.focus();
    press(grid, "ArrowDown");
    expect(chord(grid, "ArrowDown").defaultPrevented).toBe(true);
    expect(ed.buffer.getDoc()).toBe(table("| due | 2 |", "| uno | 1 |", "| tre | 3 |"));
    const now = () => parent.querySelector<HTMLElement>(".tb-grid")!;
    // Una riga nuova riallinea le colonne nel file: qui contano le celle.
    const rows = () => ed.buffer.getDoc().replace(/ +/g, " ");
    chord(now(), "ArrowDown", { shiftKey: true });
    expect(rows()).toBe(table("| due | 2 |", "| uno | 1 |", "| | |", "| tre | 3 |"));
    chord(now(), "Backspace");
    expect(rows()).toBe(table("| due | 2 |", "| uno | 1 |", "| tre | 3 |"));
    expect(document.activeElement).toBe(now());
  });

  it("sono le stesse del testo", () => {
    const keys = new Set(markdownKeymap.map((binding) => binding.key));
    for (const key of Object.values(TABLE_CHORDS)) expect(keys.has(key), key).toBe(true);
  });
});
