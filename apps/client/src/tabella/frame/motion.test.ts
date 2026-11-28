// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { createManualDriver, setMotionDriver } from "../../moto";
import { changeMap, ENTER_MS, motionAllowed, playChange, STILL_CELLS } from "./motion";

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
