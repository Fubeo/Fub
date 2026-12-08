// @vitest-environment happy-dom
// La riga dei suggerimenti del disegno: che cosa dice, e quando tace.
import { describe, expect, it } from "vitest";
import type { DrawingToolState } from "../../../../host/contract";
import { currentHints } from "../../../core/hints";
import { featuresFor } from "../registry";
import { banco, mount, surface } from "../editor-test-support";
import type { EditorContext } from "./context";
import { vociDelDisegno } from "./suggerimenti";

describe("la riga dei suggerimenti del disegno", () => {
  it("col fuoco sul foglio dice i tasti di Fub, e tace senza fuoco o in sola lettura", () => {
    const editor = mount();
    expect(currentHints()).toBeNull();
    surface().focus();
    expect(currentHints()).toEqual({
      id: "disegno",
      items: [
        { keys: ["v"], say: "scegli" },
        { keys: ["r"], say: "rettangolo" },
        { keys: ["e"], say: "gomma" },
        { keys: ["#"], say: "griglia" },
        { command: "shell.mode.reading", say: "torna a guardare" },
      ],
    });
    // Un campo dove si scrive tiene i suoi tasti: la riga lascia la parola.
    const campo = document.createElement("input");
    banco.host.querySelector(".draw-editor")!.append(campo);
    campo.focus();
    expect(currentHints()).toBeNull();
    surface().focus();
    editor.setReadOnly(true);
    expect(currentHints()).toBeNull();
    editor.setReadOnly(false);
    document.body.focus();
    surface().blur();
    expect(currentHints()).toBeNull();
  });

  it("smontato l'editor la sua fonte se ne va", () => {
    mount();
    surface().focus();
    expect(currentHints()?.id).toBe("disegno");
    banco.editor.dispose();
    expect(currentHints()).toBeNull();
  });

  describe("col motore", () => {
    const root = document.createElement("div");
    const foglio = document.createElement("div");
    foglio.tabIndex = 0;
    root.append(foglio);
    document.body.append(root);

    const stato = (fatto: Partial<DrawingToolState>): DrawingToolState => ({
      busy: false, transforming: false, wants_text: false, composing: false, cursor: "arrow", options: null, ...fatto,
    });
    const ctx = (fatto: Partial<EditorContext>): EditorContext =>
      ({
        root,
        editable: () => true,
        motoreTool: null,
        statoStrumento: () => null,
        features: featuresFor("full", "vector"),
        completoMotore: () => null,
        ...fatto,
      }) as unknown as EditorContext;

    it("con la Penna a tracciato aperto: finire, togliere l'ultimo punto, chiudere", () => {
      foglio.focus();
      const penna = ctx({ motoreTool: "pen", statoStrumento: () => stato({ busy: true, claims_keys: ["Enter", "Backspace", "Escape"] }) });
      expect(vociDelDisegno(penna)).toEqual([
        { keys: ["Enter"], say: "finisci" },
        { keys: ["Backspace"], say: "togli l'ultimo punto" },
        { keys: [], say: "un clic sul primo punto chiude" },
      ]);
      // Senza il tracciato aperto la Penna non ha niente da finire.
      const ferma = ctx({ motoreTool: "pen", statoStrumento: () => stato({ busy: false }) });
      expect(vociDelDisegno(ferma)?.some((voce) => voce.say === "finisci")).toBe(false);
    });

    it("coi punti: Canc solo con punti scelti, Alt per la maniglia", () => {
      foglio.focus();
      const senza = ctx({ motoreTool: "directSelection", statoStrumento: () => stato({}) });
      const alt = { keys: ["Alt"], say: "spezza la maniglia" };
      expect(vociDelDisegno(senza)).toEqual([{ keys: [], say: "trascina un punto per spostarlo" }, alt]);
      const con = ctx({ motoreTool: "directSelection", statoStrumento: () => stato({ anchors: [{ element: "o1", index: 0 } as never] }) });
      expect(vociDelDisegno(con)).toEqual([
        { keys: ["Delete"], say: "togli il punto" },
        { keys: [], say: "trascina un punto per spostarlo" },
        alt,
      ]);
    });

    it("coi tasti di VectorCraft: solo le lettere degli strumenti pronti", () => {
      foglio.focus();
      const pronti: Record<string, string> = { v: "selection", a: "directSelection" };
      const completo = { conMotore: () => true, strumentoDelTasto: (evento: { key: string }) => pronti[evento.key] ?? null };
      expect(vociDelDisegno(ctx({ completoMotore: () => completo as never }))).toEqual([
        { keys: ["v"], say: "selezione" },
        { keys: ["a"], say: "punti" },
        { keys: ["Mod"], say: "senza agganci" },
        { keys: ["Mod-y"], say: "contorni" },
      ]);
    });
  });
});
