// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createManualDriver, setMotionDriver, setMotionPreference } from "../../moto";
import { changeMap, ENTER_MS, motionAllowed, playChange, REMOVE_MS, snapshotChange, STILL_CELLS } from "./motion";

describe("il moto della cornice", () => {
  it("una riga aggiunta è nuova, le altre si riconoscono", () => {
    expect(changeMap([["a"], ["b"]], [["a"], [""], ["b"]])).toEqual({ rows: [0, -1, 1], columns: [0] });
  });

  it("le righe ordinate vengono dal loro posto di prima", () => {
    expect(changeMap([["h"], ["b"], ["a"]], [["h"], ["a"], ["b"]])).toEqual({ rows: [0, 2, 1], columns: [0] });
  });

  it("una colonna tolta lascia le altre al loro posto", () => {
    expect(changeMap([["a", "b", "c"]], [["a", "c"]])).toEqual({ rows: [0], columns: [0, 2] });
  });

  it("un valore cambiato non sposta niente", () => {
    expect(changeMap([["a", "b"]], [["a", "x"]])).toEqual({ rows: [0], columns: [0, 1] });
  });

  it("oltre il limite di celle la tabella sta ferma", () => {
    expect(motionAllowed(STILL_CELLS + 1)).toBe(false);
  });

  // Col moto ridotto niente si muove, e una riga tolta non lascia fantasmi.
  it("col moto ridotto la tabella sta ferma", () => {
    setMotionPreference("reduced");
    try {
      expect(motionAllowed(4)).toBe(false);
    } finally {
      setMotionPreference("system");
    }
    expect(motionAllowed(4)).toBe(true);
  });

  // Il banco delle animazioni non misura un elemento che se ne va alla fine
  // del suo moto (l'ultima lettura non è la posa finale da nessuno dei due
  // lati): la forma del fantasma si prova qui, coi numeri del prototipo.
  describe("il fantasma di una cella tolta (il prototipo, `.tg-ghost`, riga 3580)", () => {
    afterEach(() => setMotionDriver(null));

    it("sfuma da 0,9 a 0 e scende a 0,96 in 170 ms, ease-out, poi se ne va", () => {
      const driver = createManualDriver();
      setMotionDriver(driver);
      const grid = document.createElement("div");
      document.body.append(grid);
      const cell = (text: string) => {
        const el = grid.appendChild(document.createElement("span"));
        el.textContent = text;
        el.getBoundingClientRect = () => new DOMRect(0, 0, 80, 24);
        return el;
      };
      const kept = cell("a");
      const removed = cell("b");
      const snapshot = snapshotChange(grid, [[kept], [removed]], [["a"], ["b"]], [["a"]]);
      expect(snapshot.ghosts).toHaveLength(1);
      removed.remove();
      playChange(snapshot, grid, [[kept]], [["a"]], grid);
      const ghost = driver.plays.find((entry) => entry.el !== kept && entry.el.textContent === "b");
      expect(ghost, "la cella tolta lascia il suo fantasma").toBeDefined();
      expect(ghost!.timing.duration).toBe(REMOVE_MS);
      expect(REMOVE_MS).toBe(170);
      // `ease-out` è `cubic-bezier(0, 0, 0.58, 1)`: il moto la scrive così.
      expect(ghost!.timing.easing).toMatch(/^(ease-out|cubic-bezier\(0, 0, 0\.58, 1\))$/);
      expect(Number(ghost!.keyframes[0]?.opacity)).toBeCloseTo(0.9);
      expect(Number(ghost!.keyframes[ghost!.keyframes.length - 1]?.opacity)).toBe(0);
      expect(String(ghost!.keyframes[ghost!.keyframes.length - 1]?.transform)).toMatch(/scale\(0\.96(, 0\.96)?\)/);
      driver.advance(REMOVE_MS + 20);
      expect(ghost!.el.isConnected, "alla fine il fantasma se ne va").toBe(false);
      grid.remove();
    });
  });

  describe("lettere e numeri (il prototipo, `anim()` con `!isTd`)", () => {
    afterEach(() => setMotionDriver(null));

    it("la lettera di una colonna nuova compare senza spostarsi, come le sue celle", () => {
      const driver = createManualDriver();
      setMotionDriver(driver);
      const grid = document.createElement("div");
      document.body.append(grid);
      const element = () => grid.appendChild(document.createElement("span"));
      const cells = [[element(), element()]];
      const letters = [element(), element()];
      const snapshot = { map: { rows: [0], columns: [0, -1] }, texts: [["a"]], rowTops: [0], columnLefts: [0], ghosts: [] };
      playChange(snapshot, grid, cells, [["a", ""]], grid, { letters, rows: [element()] });
      const play = (el: Element) => driver.plays.find((entry) => entry.el === el);
      expect(play(letters[0]!), "la lettera di prima resta ferma").toBeUndefined();
      expect(play(letters[1]!)?.timing.duration).toBe(ENTER_MS);
      expect(play(letters[1]!)?.keyframes[0]?.transform ?? "none").toMatch(/^(none|translate\(0px, 0px\).*)$/);
      expect(play(cells[0]![1]!)?.timing.duration).toBe(ENTER_MS);
      grid.remove();
    });
  });
});
