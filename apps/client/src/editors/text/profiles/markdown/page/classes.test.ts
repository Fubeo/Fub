// Le azioni «Larghezza piena» e «Carattere» del menu ⋯ del riquadro (P6, P7):
// scrivono `cssclasses` con un passo d'annullamento, lasciano le altre classi,
// e non toccano ciò che non saprebbero riscrivere.

import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { MARKDOWN_ACTIONS, markdownActionState } from "../actions";
import { PAGE_WIDE_ACTION, pageFontAction } from "./page-action-ids";

function run(id: string, doc: string): { doc: string; ran: boolean } {
  const state = EditorState.create({ doc });
  const action = MARKDOWN_ACTIONS.get(id)!;
  let next = state;
  const ran = action.run({ state, dispatch: (tr) => { next = tr.state; } });
  return { doc: next.doc.toString(), ran };
}

const stateOf = (id: string, doc: string) => markdownActionState(MARKDOWN_ACTIONS.get(id)!, EditorState.create({ doc }));

describe("le azioni della pagina", () => {
  it("Larghezza piena accende e spegne `wide`, e crea il frontmatter se manca", () => {
    const on = run(PAGE_WIDE_ACTION, "Testo\n");
    expect(on.ran).toBe(true);
    expect(on.doc).toMatch(/^---\ncssclasses:[\s\S]*wide[\s\S]*---\nTesto\n$/);
    expect(stateOf(PAGE_WIDE_ACTION, on.doc)).toEqual({ enabled: true, active: true });
    const off = run(PAGE_WIDE_ACTION, on.doc);
    expect(off.doc).not.toContain("wide");
    expect(off.doc).toContain("Testo");
  });

  it("il carattere è uno solo, le classi d'altri restano, e «del tema» lo toglie", () => {
    const doc = "---\ncssclasses: [mia, serif]\n---\nTesto\n";
    const mono = run(pageFontAction("mono"), doc);
    expect(mono.doc).toContain("mia");
    expect(mono.doc).toContain("mono");
    expect(mono.doc).not.toContain("serif");
    expect(stateOf(pageFontAction("mono"), mono.doc).active).toBe(true);
    expect(stateOf(pageFontAction(null), mono.doc).active).toBe(false);
    const themed = run(pageFontAction(null), mono.doc);
    expect(themed.doc).not.toContain("mono");
    expect(stateOf(pageFontAction(null), themed.doc).active).toBe(true);
  });

  it("un gesto che non cambia niente non scrive", () => {
    const doc = "---\ncssclasses: [serif]\n---\n";
    const same = run(pageFontAction("serif"), doc);
    expect(same).toEqual({ doc, ran: true });
  });

  it("un frontmatter che YAML non legge, o un `cssclasses` con un commento, non si tocca", () => {
    for (const doc of ["---\n: [rotto\n---\nTesto\n", "---\ncssclasses: [serif] # mio\n---\n"]) {
      expect(stateOf(PAGE_WIDE_ACTION, doc).enabled, doc).toBe(false);
      expect(run(PAGE_WIDE_ACTION, doc), doc).toEqual({ doc, ran: false });
    }
  });
});
