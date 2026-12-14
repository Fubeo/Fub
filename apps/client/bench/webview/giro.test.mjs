// Il confronto di due giri dell'app vera (`giro.mjs`): quali foto cambiano
// con la soglia del banco visivo, le tappe che non arrivano più e gli errori
// nuovi della pagina. Il giro vero (l'app nella WebKitGTK) gira sul PC delle
// prove, non qui.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";

import { CORPUS, LIGHTS, READY_TO_CLICK_SCRIPT, STEPS, clickSteady, compareImages, compareRuns, summary } from "./giro.mjs";

const repo = join(import.meta.dirname, "../../../..");

/// Un PNG 100 × 100 grigio, con `marked` pixel neri in cima.
function png(marked = 0, width = 100) {
  const image = new PNG({ width, height: 100 });
  image.data.fill(200);
  for (let i = 0; i < marked; i++) image.data.fill(0, i * 4, i * 4 + 3);
  return PNG.sync.write(image);
}

function run(dir, shots, info) {
  mkdirSync(dir, { recursive: true });
  for (const [name, data] of Object.entries(shots)) writeFileSync(join(dir, name), data);
  writeFileSync(join(dir, "giro.json"), JSON.stringify(info));
}

describe("il giro dell'app vera", () => {
  it("ogni file da aprire c'è nel corpus, e ogni tappa ha un nome solo", () => {
    for (const s of STEPS.filter((s) => s.open)) expect(existsSync(join(repo, CORPUS, s.open)), s.open).toBe(true);
    expect(new Set(STEPS.map((s) => s.id)).size).toBe(STEPS.length);
    expect(LIGHTS).toEqual(["light", "dark"]);
  });

  it("una foto cambia oltre un millesimo di pixel, con l'immagine affiancata", () => {
    expect(compareImages(png(), png(5)).changed).toBe(false);
    const changed = compareImages(png(), png(50));
    expect(changed.changed).toBe(true);
    expect(changed.ratio).toBeCloseTo(0.005);
    expect(PNG.sync.read(changed.image).width).toBe(3 * 100 + 2 * 8);
    expect(compareImages(png(), png(0, 120))).toMatchObject({ changed: true, ratio: 1 });
  });

  it("il confronto dice foto cambiate, mancanti, tappe perse, errori e avvisi nuovi", () => {
    const root = mkdtempSync(join(tmpdir(), "giro-test-"));
    run(join(root, "a"), { "nota-light.png": png(), "menu-dark.png": png(), "pdf-dark.png": png() }, {
      commit: "a", steps: [{ id: "pdf", light: "dark", ok: true, toasts: ["manca il dizionario"] }], errors: ["vecchio"],
    });
    run(join(root, "b"), { "nota-light.png": png(80), "menu-dark.png": png(), "pdf-dark.png": png() }, {
      commit: "b", steps: [
        { id: "nota", light: "light", ok: true, toasts: ["manca il dizionario"] },
        { id: "pdf", light: "dark", ok: false, error: "attesa scaduta", toasts: ["salvataggio non riuscito"] },
      ], errors: ["vecchio", "nuovo"],
    });
    const report = compareRuns(join(root, "a"), join(root, "b"), join(root, "c"));
    expect(report.cambiate.map((r) => r.name)).toEqual(["nota-light.png"]);
    expect(report.uguali).toBe(2);
    expect(existsSync(join(root, "c", "nota-light.png"))).toBe(true);
    expect(existsSync(join(root, "c", "menu-dark.png"))).toBe(false);
    expect(JSON.parse(readFileSync(join(root, "c", "confronto.json"), "utf8")).dopo).toBe("b");
    expect(summary(report)).toEqual([
      "nota-light.png: 0.80% di pixel diversi",
      "tappa pdf (dark) non arriva più: attesa scaduta",
      "errore nuovo nella pagina: nuovo",
      "avviso nuovo: salvataggio non riuscito",
    ]);
  });
});

/// Lo script del clic fermo, fatto girare su un documento finto: `box` è il
/// riquadro della riga a ogni lettura, `covered` se il centro cade su altro.
function readyScript() {
  const run = new Function("window", "document", READY_TO_CLICK_SCRIPT.replace(/arguments\[0\]/g, "SEL"));
  return (state) => {
    const row = {
      scrollIntoView() {},
      getBoundingClientRect: () => state.box,
      contains: (hit) => hit === row,
    };
    const document = { querySelector: () => row, elementFromPoint: () => (state.covered ? {} : row) };
    return run.call(null, state.window, document);
  };
}

describe("il clic su una riga che si muove", () => {
  it("lo script dice pronto solo con la riga ferma fra due letture e scoperta", () => {
    const script = READY_TO_CLICK_SCRIPT.replace(/arguments\[0\]/g, "SEL");
    expect(script).toContain("elementFromPoint");
    const ready = readyScript();
    const window = {};
    globalThis.SEL = "riga";
    try {
      const at = (y, covered = false) => ready({ window, box: { x: 0, y, width: 100, height: 20 }, covered });
      expect(at(40)).toBe(false); // prima lettura
      expect(at(60)).toBe(false); // si è mossa
      expect(at(60, true)).toBe(false); // ferma ma coperta
      expect(at(60)).toBe(true);
      // Dopo un sì, la stessa posizione rivuole due letture.
      expect(at(60)).toBe(false);
      expect(at(60)).toBe(true);
    } finally {
      delete globalThis.SEL;
    }
  });

  it("un clic intercettato si riprova una volta, dopo un'altra attesa", async () => {
    const calls = [];
    let clicks = 0;
    const session = {
      waitFor: async () => { calls.push("attesa"); },
      click: async () => { calls.push("clic"); if (clicks++ === 0) throw new Error("WebDriver 400: element click intercepted"); },
    };
    await clickSteady(session, "riga");
    expect(calls).toEqual(["attesa", "clic", "attesa", "clic"]);
  });

  it("un secondo clic intercettato, o un altro errore, si dice", async () => {
    let tries = 0;
    const intercepted = { waitFor: async () => {}, click: async () => { tries++; throw new Error("element click intercepted"); } };
    await expect(clickSteady(intercepted, "riga")).rejects.toThrow(/intercepted/);
    expect(tries).toBe(2);
    let clicks = 0;
    const other = { waitFor: async () => {}, click: async () => { clicks++; throw new Error("no such element"); } };
    await expect(clickSteady(other, "riga")).rejects.toThrow(/no such element/);
    expect(clicks).toBe(1);
  });
});
