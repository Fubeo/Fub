// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import skin from "../../../theme/scrittoio/skin/draw.css?raw";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { SceneEngine } from "../scene/engine";
import { deriveExport } from "../scene/export";
import type { PaperSource } from "./editor/carta";
import { createDrawEditor } from "./editor";

// La carta del disegno nell'editor vero (Piano 8 T19, casi limite): le
// tavole, il disegno senza pagina, due viste e l'esportazione.

const NS = `xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1"`;
const BOARDS = `<svg ${NS} viewBox="0 0 400 200" width="400" height="200"><view id="b1a2b3c4d" fub:role="board" viewBox="0 0 180 200"><title>Tavola 1</title></view><view id="b5e6f7a8b" fub:role="board" viewBox="220 0 180 200"><title>Tavola 2</title></view><g id="l1" fub:layer="Livello 1"><rect id="r1" x="20" y="20" width="40" height="30" fill="currentColor"/></g></svg>`;
const UNBOUNDED = `<svg ${NS}><g id="l1" fub:layer="Livello 1"><rect id="r1" x="20" y="20" width="40" height="30"/></g></svg>`;

let host: HTMLElement;
let owner: Lifetime;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
});

afterEach(() => {
  owner.close();
  host.remove();
});

/// Una carta dei PDF finta: notte o giorno, con chi la ascolta.
function fakePaper() {
  const listeners = new Set<() => void>();
  let night = false;
  const source: PaperSource = {
    isNight: () => (night ? { paper: [32, 37, 34], edge: "#3d4640" } : null),
    onChange: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  return {
    source,
    listeners,
    setNight(value: boolean) {
      night = value;
      for (const fn of [...listeners]) fn();
    },
  };
}

describe("la carta del disegno nell'editor (Piano 8 T19)", () => {
  it("le tavole sono fogli della stessa carta della pagina, di giorno e di notte", () => {
    const paper = fakePaper();
    const editor = createDrawEditor(host, SceneEngine.open(BOARDS), owner, { workspace: "simple", paperSource: paper.source });
    const sheets = [...host.querySelectorAll<HTMLElement>(".draw-page:not([hidden])")];
    expect(sheets.length).toBe(2);
    paper.setNight(true);
    expect(editor.element.dataset.carta).toBe("notte");
    // Ogni tavola sta sotto la radice che porta la carta, con la classe
    // della pagina: la stessa regola le dà fondo, bordo e ombra.
    for (const sheet of sheets) {
      expect(sheet.closest<HTMLElement>("[data-carta]")).toBe(editor.element);
    }
    expect(skin).toMatch(/\.draw-surface\[data-unbounded\],\s*\.draw-page\s*\{\s*background:\s*var\(--draw-paper/);
  });

  it("un disegno senza pagina prende la carta sulla superficie", () => {
    const paper = fakePaper();
    const editor = createDrawEditor(host, SceneEngine.open(UNBOUNDED), owner, { workspace: "simple", paperSource: paper.source });
    const surface = host.querySelector<HTMLElement>(".draw-surface")!;
    expect(surface.hasAttribute("data-unbounded")).toBe(true);
    paper.setNight(true);
    expect(surface.closest<HTMLElement>("[data-carta]")).toBe(editor.element);
    expect(editor.element.style.getPropertyValue("--draw-paper")).toBe("rgb(32 37 34)");
  });

  it("due viste dello stesso disegno: due ascoltatori, ognuno smontato con la sua vista", () => {
    const paper = fakePaper();
    const secondo = document.createElement("div");
    document.body.append(secondo);
    const sua = openLifetime();
    const a = createDrawEditor(host, SceneEngine.open(BOARDS), owner, { workspace: "simple", paperSource: paper.source });
    const b = createDrawEditor(secondo, SceneEngine.open(BOARDS), sua, { workspace: "simple", paperSource: paper.source });
    expect(paper.listeners.size).toBe(2);
    paper.setNight(true);
    expect(a.element.dataset.carta).toBe("notte");
    expect(b.element.dataset.carta).toBe("notte");
    sua.close();
    secondo.remove();
    expect(paper.listeners.size).toBe(1);
    paper.setNight(false);
    expect(a.element.dataset.carta).toBe("giorno");
  });

  it("l'esportazione SVG con la carta scura è uguale byte per byte a quella con la carta chiara", () => {
    const paper = fakePaper();
    const editor = createDrawEditor(host, SceneEngine.open(BOARDS), owner, { workspace: "simple", paperSource: paper.source });
    const giorno = deriveExport(editor.engine.text, { kind: "drawing" }, "paper");
    const tavola = deriveExport(editor.engine.text, { kind: "board", id: "b1a2b3c4d" }, "none");
    paper.setNight(true);
    expect(editor.element.dataset.carta).toBe("notte");
    expect(deriveExport(editor.engine.text, { kind: "drawing" }, "paper")).toBe(giorno);
    expect(deriveExport(editor.engine.text, { kind: "board", id: "b1a2b3c4d" }, "none")).toBe(tavola);
    expect(editor.engine.text).toBe(BOARDS);
    // Il filtro della carta scura sta solo nella pelle, mai nel file.
    expect(giorno).not.toMatch(/invert|hue-rotate|data-carta/);
  });
});
