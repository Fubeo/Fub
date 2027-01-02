// @vitest-environment happy-dom
//
// Cattura e applicazione di ciò che sta attorno ai riquadri in un workspace:
// cartelle aperte, spazio attivo e geometria delle barre laterali.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const writes = vi.hoisted(() => [] as [string, unknown][]);

vi.mock("../host/ipc", () => ({
  api: {
    viewState: async () => null,
    setViewState: async (key: string, value: unknown) => {
      writes.push([key, structuredClone(value)]);
    },
  },
}));

import type { ShellGeometry } from "./shell-geometry";
import { emptyMeta, enterVaultVisit, on, state } from "./store";
import { applySurroundings, captureSurroundings } from "./workspace-surroundings";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  writes.length = 0;
  enterVaultVisit("");
  state.meta = emptyMeta();
  state.expanded = new Set();
  state.activeSpace = null;
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("workspace-surroundings", () => {
  it("cattura copie di cartelle, spazio attivo e geometria delle barre", () => {
    document.body.innerHTML = `
      <aside id="sidebar"></aside>
      <div id="divider-sidebar" aria-valuenow="260"></div>
      <aside id="right-pane" hidden></aside>
      <div id="divider-inspector" aria-valuenow="300"></div>
      <nav id="views-ribbon">
        <button data-panel="notes" aria-pressed="true"></button>
        <button data-panel="search" hidden></button>
      </nav>
    `;
    state.expanded = new Set(["Note", "Progetti"]);
    state.activeSpace = "Progetti";

    const snap = captureSurroundings();
    // Mutare lo stato dopo la cattura non altera la copia.
    state.expanded.add("Altro");
    state.activeSpace = null;

    expect(snap).toEqual({
      expanded: ["Note", "Progetti"],
      activeSpace: "Progetti",
      geometry: {
        sidebar: { visible: true, width: 260 },
        inspector: { visible: false, width: 300 },
        panel: "notes",
        railOrder: ["notes", "search"],
        hiddenPanels: ["search"],
      },
    });
  });

  it("applica cartelle, spazio valido, annuncia l'organizzazione e ripristina la geometria", async () => {
    state.meta = { ...emptyMeta(), spaces: ["Lavoro", "Studio"] };
    let orgEvents = 0;
    const stopOrg = on("organization", () => {
      orgEvents += 1;
    });
    const restored: ShellGeometry[] = [];
    const onRestore = (e: Event) => {
      restored.push((e as CustomEvent<ShellGeometry>).detail);
    };
    window.addEventListener("shell:restore-geometry", onRestore);

    try {
      const geometry: ShellGeometry = { sidebar: { visible: false, width: 240 }, panel: "search" };
      applySurroundings({
        expanded: ["Lavoro", "Lavoro/Appunti"],
        activeSpace: "Lavoro",
        geometry,
      });
      await settle();

      expect([...state.expanded]).toEqual(["Lavoro", "Lavoro/Appunti"]);
      expect(state.activeSpace).toBe("Lavoro");
      expect(orgEvents).toBe(1);
      expect(restored).toEqual([geometry]);
      expect(writes).toContainEqual(["expanded", ["Lavoro", "Lavoro/Appunti"]]);
      expect(writes).toContainEqual(["activeSpace", "Lavoro"]);

      // Senza geometria non manda un nuovo evento di ripristino.
      applySurroundings({ expanded: [], activeSpace: null });
      expect(restored).toHaveLength(1);
    } finally {
      stopOrg();
      window.removeEventListener("shell:restore-geometry", onRestore);
    }
  });

  it("uno spazio che non esiste più diventa null", async () => {
    state.meta = { ...emptyMeta(), spaces: ["Esiste"] };
    applySurroundings({
      expanded: ["Cartella"],
      activeSpace: "Sparito",
    });
    await settle();

    expect([...state.expanded]).toEqual(["Cartella"]);
    expect(state.activeSpace).toBeNull();
    expect(writes).toContainEqual(["activeSpace", null]);
  });
});
