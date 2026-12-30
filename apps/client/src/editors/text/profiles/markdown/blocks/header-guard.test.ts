// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { blockModel } from "./model";
import { blocksOptions } from "./handles";
import { pageHeaderExtension } from "./page";
import { parsed } from "../test-support";
import { moveSiblings, siblingsOf } from "./move";
import { isHiddenHeaderBlock, pinnedHeadCount } from "./header-guard";

describe("blocks/header-guard (nessun trascinamento sul titolo ripiegato)", () => {
  it("nasconde alle maniglie e blocca lo spostamento del primo H1 ripiegato nel titolo della nota", () => {
    const doc = "# Sintassi di Fub\n\n## Titoli\n\nUn paragrafo.";
    const state = parsed(EditorState.create({
      doc,
      extensions: [
        markdown(),
        blockModel,
        blocksOptions.of({ page: () => "Sintassi di Fub" }),
        pageHeaderExtension,
      ],
    }));
    const blocks = state.field(blockModel).blocks;
    expect(blocks[0]?.kind).toBe("heading");
    expect(isHiddenHeaderBlock(state, blocks[0])).toBe(true);
    expect(isHiddenHeaderBlock(state, blocks[1])).toBe(false);

    const sibs = siblingsOf(blocks, 0);
    expect(pinnedHeadCount(state, blocks, sibs)).toBe(1);
    // Il titolo H1 ripiegato non si può spostare giù
    expect(moveSiblings(state, blocks, 0, 0, 2)).toBeNull();
    // Nessun blocco può salire sopra il titolo H1 ripiegato
    expect(moveSiblings(state, blocks, 1, 1, 0)).toBeNull();
    // I blocchi del corpo continuano a spostarsi normalmente fra loro
    expect(moveSiblings(state, blocks, 1, 1, -1)).not.toBeNull();
  });

  it("lascia libero un H1 che non coincide col nome della nota", () => {
    const doc = "# Benvenuto in Fub\n\nUn paragrafo.";
    const state = parsed(EditorState.create({
      doc,
      extensions: [
        markdown(),
        blockModel,
        blocksOptions.of({ page: () => "Benvenuto" }),
        pageHeaderExtension,
      ],
    }));
    const blocks = state.field(blockModel).blocks;
    expect(isHiddenHeaderBlock(state, blocks[0])).toBe(false);
    expect(moveSiblings(state, blocks, 0, 0, -1)).not.toBeNull();
  });
});
