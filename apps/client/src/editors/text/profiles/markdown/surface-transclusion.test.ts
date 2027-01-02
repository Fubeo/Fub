// @vitest-environment happy-dom
// «Apri» di una trasclusione nella superficie vera: arriva alla nota d'origine
// per percorso, e se non c'è più lo dice invece di crearne una.
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../../../host/ipc";
import { recentNotices } from "../../../../ui/notify";
import { mountMarkdownSurface } from "./surface";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("«Apri» di una trasclusione", () => {
  it("apre il percorso dell'origine, e un'origine sparita si dice senza seguire il wikilink, che la creerebbe", async () => {
    vi.spyOn(api, "queryIndex").mockImplementation(async (query) => {
      if (query.kind !== "render_embed") throw new Error(`domanda inattesa: ${query.kind}`);
      return { kind: "render_embed", value: { doc_id: "Riunioni/Novembre.md", html: "<h2>Decisioni</h2><p>Detto.</p>", parts: [] } };
    });
    const followed: string[] = [];
    const paths: [string, string | undefined][] = [];
    const parent = document.createElement("div");
    document.body.append(parent);
    const ed = mountMarkdownSurface({ paneId: "riquadro", documentId: "notes/current.md", parent }, {
      onChange: () => {},
      onSelectionChange: () => {},
      onOpenWikilink: (page) => { followed.push(page); },
      onOpenPath: async (path, from) => {
        paths.push([path, from]);
        throw new Error("il documento non esiste");
      },
      onSearchTag: () => {},
      completions: { searchNotes: async () => [], listTags: async () => [] },
    });
    try {
      ed.setMode("live_preview");
      ed.buffer.setDoc("Prima.\n\n![[Novembre#Decisioni]]\n");
      const open = await vi.waitFor(() => {
        const found = parent.querySelector<HTMLButtonElement>(".cm-content .transclusion-open");
        if (!found) throw new Error("la trasclusione non c'è ancora");
        return found;
      });
      open.click();
      await vi.waitFor(() => expect(recentNotices().some((notice) => notice.text.includes("il documento non esiste"))).toBe(true));
      expect(paths).toEqual([["/Riunioni/Novembre.md#Decisioni", "notes/current.md"]]);
      expect(followed).toEqual([]);
    } finally {
      ed.destroy();
    }
  });
});
