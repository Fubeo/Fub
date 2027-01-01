// @vitest-environment happy-dom
// I pezzi di un gruppo ritagliato che il motore ha riscritto, e la forma che
// lo ritaglia: l'editor li tiene scelti anche se il formato del disegno non
// li legge, e un gesto che non passa dal motore non li tocca.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { describe as descrivi, outline, type OutlineNode } from "../describe";
import { PaintBuilder } from "../painter/paint";
import { SceneEngine } from "../scene/engine";
import { ROOT, type Op } from "../scene/ops";
import { t } from "../strings";
import { nodeOf } from "./arrange";
import { bodyItems } from "./body-pieces";
import { createDrawEditor, type DrawEditor } from "./editor";
import { SceneIndexer } from "./hit";

/// Il gruppo come lo scrive il motore (`crates/fub-disegno/tests/pezzi_scelti.rs`):
/// un ritaglio dentro l'altro, un pezzo nascosto e uno bloccato.
const gruppo = (x: number): string => `<g id="g1a2b3c4d"><defs><clipPath id="rjq1ew48l"><path d="M20 20 L320 20 L320 120 L20 120 Z"/></clipPath><clipPath id="r7lvlsznl"><path d="M20 20 L50 20 L50 50 L20 50 Z"/></clipPath><linearGradient id="ry2icbzcj" x1="0" y1="0" x2="10" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#00ff00"/></linearGradient></defs><g id="oo2l4lvwv" clip-path="url(#rjq1ew48l)" opacity="0.5"><g id="g5e5e5e5e" clip-path="url(#r7lvlsznl)"><rect id="oa1a1a1a1" x="${x}" y="20" width="40" height="30" fill="#ff0000"/><rect id="oc3c3c3c3" display="none" x="30" y="30" width="5" height="5" fill="#0000ff"/><rect id="oe5e5e5e5" fub:locked="true" x="30" y="30" width="5" height="5" fill="url(#ry2icbzcj)"/></g><rect id="ob2b2b2b2" x="200" y="20" width="40" height="30" fill="url(#ry2icbzcj)"/></g></g>`;
const RICETTA = `<metadata><vectorcraft:recipe xmlns:vectorcraft="urn:vectorcraft:editing" for="g1a2b3c4d" hash="d1a28125d58e22cb" v="1">x</vectorcraft:recipe></metadata>`;
const disegno = (dentro: string, ricetta = RICETTA): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300"><rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/>${ricetta}<rect id="o77777777" x="0" y="200" width="10" height="10" fill="#000000"/>${dentro}</svg>`;

const PEZZO = "oa1a1a1a1";
const MASCHERA = "rjq1ew48l";

let host: HTMLElement;
let owner: Lifetime;
let editor: DrawEditor;

function apri(source: string): void {
  editor = createDrawEditor(host, SceneEngine.open(source), owner);
  editor.setTool("select");
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
});

afterEach(() => {
  owner.close();
  host.remove();
});

function key(name: string, init: KeyboardEventInit = {}): void {
  host.querySelector<HTMLElement>(".draw-surface")!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }));
}

function scelti(...keys: string[]): readonly string[] {
  editor.select([]);
  editor.select(keys);
  return editor.selection;
}

describe("i pezzi di un gruppo riscritto dal motore", () => {
  it("si scelgono, anche dentro un altro ritaglio o insieme", () => {
    apri(disegno(gruppo(20)));
    expect(scelti(PEZZO)).toEqual([PEZZO]);
    expect(scelti("g5e5e5e5e")).toEqual(["g5e5e5e5e"]);
    expect(scelti("ob2b2b2b2", PEZZO)).toEqual([PEZZO, "ob2b2b2b2"]);
    // Con chi li contiene conta lui.
    expect(scelti(PEZZO, "g5e5e5e5e")).toEqual(["g5e5e5e5e"]);
    expect(scelti(PEZZO, "g1a2b3c4d")).toEqual(["g1a2b3c4d"]);
  });

  it("si scelgono le forme che ritagliano", () => {
    apri(disegno(gruppo(20)));
    expect(scelti(MASCHERA)).toEqual([MASCHERA]);
    expect(scelti("r7lvlsznl")).toEqual(["r7lvlsznl"]);
    // Una sfumatura del gruppo non è una forma: resta il gruppo.
    expect(scelti("ry2icbzcj")).toEqual(["g1a2b3c4d"]);
  });

  it("non si sceglie un pezzo bloccato o nascosto, né i pezzi di un gruppo così", () => {
    apri(disegno(gruppo(20)));
    expect(scelti("oe5e5e5e5")).toEqual([]);
    expect(scelti("oc3c3c3c3")).toEqual([]);
    for (const stato of ['display="none"', 'fub:locked="true"']) {
      apri(disegno(gruppo(20).replace('<g id="g1a2b3c4d"', `<g id="g1a2b3c4d" ${stato}`)));
      expect(scelti(PEZZO)).toEqual([]);
      expect(scelti(MASCHERA)).toEqual([]);
    }
  });

  it("senza la ricetta il gruppo non è del motore, e i suoi pezzi non si scelgono", () => {
    apri(disegno(gruppo(20), ""));
    expect(scelti(PEZZO)).toEqual([]);
    expect(scelti(MASCHERA)).toEqual([]);
  });

  it("la cornice sta sul pezzo che si vede, con la trasformazione di chi lo contiene", () => {
    const cornice = (source: string, id: string): readonly number[] => {
      const engine = SceneEngine.open(source);
      const unit = new SceneIndexer(new PaintBuilder(), (each) => engine.holder(each)).index(engine.model!).get(id)!;
      return [...unit.bounds!.min, ...unit.bounds!.max];
    };
    expect(cornice(disegno(gruppo(20)), PEZZO)).toEqual([20, 20, 50, 50]);
    expect(cornice(disegno(`<g id="g99999999" transform="translate(100 10)">${gruppo(20)}</g>`), PEZZO)).toEqual([120, 30, 150, 60]);
    expect(cornice(disegno(gruppo(20)), MASCHERA)).toEqual([20, 20, 320, 120]);
  });

  it("annulla e ripeti in un passo, col pezzo ancora scelto", () => {
    const prima = disegno(gruppo(20));
    apri(prima);
    editor.select([PEZZO]);
    // Il passo del motore (`con_gli_id_di_prima`): il gruppo riscritto al posto
    // di quello di prima, che riprende il suo id dopo essere entrato.
    const passo: Op = {
      op: "batch",
      ops: [
        { op: "remove", target: "g1a2b3c4d" },
        { op: "add", parent: ROOT, pos: { last: true }, raw: gruppo(60).replace('id="g1a2b3c4d"', 'id="o2k9x7b3q" xmlns:fub="https://fubeo.github.io/ns/scene/1"') },
        { op: "ident", path: [3], tag: "g", id: null },
        { op: "ident", path: [3], tag: "g", id: "g1a2b3c4d" },
      ],
    };
    expect(editor.perform("draw.action.delete", passo)).toBe(true);
    const dopo = editor.engine.text;
    expect(dopo).toContain('x="60"');
    expect(editor.selection).toEqual([PEZZO]);
    editor.undo();
    expect(editor.engine.text).toBe(prima);
    expect(editor.selection).toEqual([PEZZO]);
    editor.redo();
    expect(editor.engine.text).toBe(dopo);
    expect(editor.selection).toEqual([PEZZO]);
  });

  it("senza il motore un gesto sul pezzo si rifiuta, e il file resta com'è", () => {
    for (const id of [PEZZO, MASCHERA]) {
      const prima = disegno(gruppo(20));
      apri(prima);
      editor.select([id]);
      key("Delete");
      expect(editor.engine.text).toBe(prima);
      expect(host.textContent).toContain(t("draw.reason.bodyPiece"));
      for (const gesto of [() => key("ArrowRight"), () => key("d", { ctrlKey: true }), () => key("H", { code: "KeyH", shiftKey: true }), () => key("PageDown")]) {
        gesto();
        expect(editor.engine.text).toBe(prima);
        expect(editor.selection).toEqual([id]);
      }
    }
  });
});

/// Le ricette come le scrive il motore: solo ciò che l'elenco ne legge.
function ricetta(node: object, id = "g1a2b3c4d"): string {
  const testo = btoa(JSON.stringify({ format: "vectorcraft-recipe", version: 1, node: { id: 1, ...node } }));
  return `<metadata><vectorcraft:recipe xmlns:vectorcraft="urn:vectorcraft:editing" for="${id}" hash="d1a28125d58e22cb" v="1">${testo}</vectorcraft:recipe></metadata>`;
}
const RITAGLIATO = ricetta({ kind: { type: "group", children: [], clip: true } });
const CON_EFFETTO = ricetta({ appearance: {}, kind: { type: "group", children: [] } });

/// L'elenco degli oggetti di `source`, una voce per riga, rientrata.
function elenco(source: string): string[] {
  const engine = SceneEngine.open(source);
  const model = engine.model!;
  const righe = (nodes: readonly OutlineNode[], depth = 0): string[] =>
    nodes.flatMap((node) => [`${"  ".repeat(depth)}${descrivi(node, { parts: true })}`, ...righe(node.children, depth + 1)]);
  return righe(outline(engine.scene(), undefined, (item) => bodyItems(model, nodeOf(model, item), item)));
}

describe("l'elenco degli oggetti di un gruppo riscritto dal motore", () => {
  const PEZZI = '<rect id="oa1a1a1a1" x="0" y="0" width="9" height="9" fill="#000000"/><ellipse id="oc3c3c3c3" display="none" cx="5" cy="5" rx="4" ry="4" fill="#000000"/>';
  const SOTTO = "Rettangolo";

  it("ha i pezzi coi loro figli e il loro stato, senza il `g` del ritaglio", () => {
    expect(elenco(disegno(gruppo(20), RITAGLIATO))).toEqual([
      SOTTO,
      "Gruppo, 2 oggetti",
      "  Gruppo, 3 oggetti",
      "    Rettangolo",
      "    Rettangolo, nascosto",
      "    Rettangolo, bloccato",
      "  Rettangolo",
    ]);
  });

  it("dice il nome di ogni pezzo, anche di un gruppo", () => {
    const nomi = gruppo(20)
      .replace('clip-path="url(#r7lvlsznl)">', 'clip-path="url(#r7lvlsznl)"><title>Ruote</title>')
      .replace('height="30" fill="#ff0000"/>', 'height="30" fill="#ff0000"><title>Mozzo</title></rect>');
    expect(elenco(disegno(nomi, RITAGLIATO)).slice(1, 4)).toEqual(["Gruppo, 2 oggetti", "  Gruppo «Ruote», 3 oggetti", "    Rettangolo «Mozzo»"]);
  });

  it("salta i `g` degli effetti, uno dentro l'altro, e legge i figli che il documento ha già", () => {
    const filtro = '<defs><filter id="rf1f1f1f1"><feGaussianBlur stdDeviation="2"/></filter></defs>';
    const dentro = (corpo: string): string => disegno(`<g id="g1a2b3c4d">${filtro}${corpo}</g>`, CON_EFFETTO);
    const attesi = ["  Rettangolo", "  Ellisse, nascosto"];
    const uno = `<g id="oe1e1e1e1" filter="url(#rf1f1f1f1)"><g id="oe3e3e3e3">${PEZZI}</g></g>`;
    expect(elenco(dentro(uno))).toEqual([SOTTO, "Gruppo, 2 oggetti", ...attesi]);
    expect(elenco(dentro(`<g id="oe2e2e2e2" filter="url(#rf1f1f1f1)">${uno}</g>`))).toEqual([SOTTO, "Gruppo, 2 oggetti", ...attesi]);
  });

  it("un oggetto solo che il motore ha scritto come gruppo non mostra l'interno, e non dice «0 oggetti»", () => {
    for (const altra of [ricetta({ appearance: {}, kind: { type: "path" } }), RICETTA, ""]) {
      expect(elenco(disegno(gruppo(20), altra))).toEqual([SOTTO, "Gruppo"]);
    }
    expect(elenco(disegno('<g id="g1a2b3c4d"></g>', ""))).toEqual([SOTTO, "Gruppo, 0 oggetti"]);
  });
});
