// @vitest-environment happy-dom
// Gli strumenti del motore nella barra fluttuante (`chrome/barra-fluttuante.ts`) si comportano
// come nella colonna (`casellaMotore`): una famiglia non ancora portata, in arrivo o in errore
// lascia la voce accesa, perché è sceglierla che porta (o riprova) la famiglia. Spenta, non si
// potrebbe mai accendere: «Punti», «Gruppo» e «Lazo» restavano grigi per sempre.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { SceneEngine } from "../scene/engine";
import { doc } from "../scene/test-support";
import { createDrawEditor, type DrawEditor, type DrawEditorOptions } from "../tools/editor";
import { LAYER } from "../tools/test-support";
import { t } from "../strings";

const stato = vi.hoisted(() => ({
  acceso: true as boolean | null,
  ascolti: new Set<() => void>(),
  /// Lo spazio scelto nel vault; `null` quello di serie, `"guasto"` una lettura che non riesce.
  vault: null as "simple" | "full" | "guasto" | null,
}));

vi.mock("../../../host/query", async (real) => ({
  ...(await real<typeof import("../../../host/query")>()),
  settings: (plugin?: string) => {
    if (stato.vault === "guasto") return Promise.reject(new Error("ipc"));
    if (plugin !== "fub.draw" || stato.vault === null) return Promise.resolve([]);
    return Promise.resolve([{ spec: { key: "draw.workspace" }, value: stato.vault, source: "vault" }]);
  },
}));

vi.mock("../../../state/components", async (real) => ({
  ...(await real<typeof import("../../../state/components")>()),
  components: () => (stato.acceso === null ? null : { on: (id: string) => id === "fub.disegno-completo" && stato.acceso === true }),
  onComponents: (listener: () => void) => {
    stato.ascolti.add(listener);
    return () => stato.ascolti.delete(listener);
  },
}));

const apri = vi.hoisted(() => vi.fn());
vi.mock("./index", () => ({ apri }));
/// Il Completo che `apri` torna: basta il suo registro delle sezioni, vuoto
/// (la scheda Risorse ne prende da lì).
/// Lo stato della famiglia di ogni strumento del motore che il Completo finto conosce.
const FAMIGLIE: Record<string, "assente" | "in-arrivo" | "pronta" | "errore"> = { directSelection: "assente", lasso: "in-arrivo", groupSelection: "errore", magicWand: "pronta" };

const completoFinto = () => ({
  sezioni: { registra: () => false, di: () => [], ascolta: () => () => undefined, chiudi: () => undefined },
  spazio: () => undefined,
  colonna: () => [],
  strumentoMotore: (id: string) => (id in FAMIGLIE ? { nome: id, icona: "cursor", famiglia: FAMIGLIE[id]! } : null),
  ascoltaColonna: () => () => undefined,
  // La colonna di Fub: lo strumento scelto resta quello (`strumento-colonna.ts`).
  conMotore: () => false,
  gemello: () => null,
  cassetto: () => undefined,
  preparaStrumento: () => Promise.resolve(true),
  fila: () => null,
});

const SOURCE = doc(`<title>Prova</title>${LAYER}<rect id="o1a2b3c4d" x="60" y="60" width="20" height="20" fill="none" stroke="#000000" stroke-width="2"/></g>`);

let host: HTMLElement;
let owner: Lifetime;
let editor: DrawEditor;

function mount(options: DrawEditorOptions = {}): DrawEditor {
  editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, options);
  return editor;
}

/// Gli `import()` e i loro `then` arrivati in fondo.
async function arrivati(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise((ok) => setTimeout(ok, 0));
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
  stato.acceso = true;
  stato.vault = null;
  stato.ascolti.clear();
  apri.mockReset();
  apri.mockImplementation(completoFinto);
});

afterEach(() => {
  owner.close();
  host.remove();
});

describe("gli strumenti del motore nella barra fluttuante", () => {
  it("si vedono e si possono scegliere in ogni stato della famiglia; il nome dice lo stato", async () => {
    mount({ workspace: "full", barra: "fluttuante" });
    await arrivati();
    const voce = (id: string): HTMLElement | null => host.querySelector<HTMLElement>(`[data-fb-id="tool:${id}"]`);
    for (const id of Object.keys(FAMIGLIE)) {
      expect(voce(id), id).not.toBeNull();
      expect(voce(id)!.getAttribute("aria-disabled"), id).not.toBe("true");
      expect((voce(id) as HTMLButtonElement).disabled, id).toBe(false);
    }
    // Il nome è quello corto del prototipo («Lazo», non «Strumento Lazo»), con lo stato accanto.
    expect(voce("lasso")!.getAttribute("aria-label")).toBe(t("draw.engine.tool.preparing", { tool: "Lazo" }));
    expect(voce("directSelection")!.getAttribute("aria-label")).toBe("Selezione diretta");
    expect(voce("groupSelection")!.getAttribute("aria-label")).toBe(t("draw.engine.tool.failed", { tool: "Selezione gruppo" }));
  });

  it("le voci che ricadono sull'Inchiostro di Fub tengono il nome del prototipo", async () => {
    mount({ workspace: "full", barra: "fluttuante" });
    await arrivati();
    const nome = (id: string): string | null => host.querySelector<HTMLElement>(`[data-fb-id="tool:${id}"]`)?.getAttribute("aria-label") ?? null;
    // Prima erano quattro «Inchiostro» (il nome dello strumento di Fub), e «Inchiostro» mancava.
    expect(nome("pen")).toBe("Penna");
    expect(nome("pencil")).toBe("Matita");
    expect(nome("paintbrush")).toBe("Pennello");
    expect(nome("ink")).toBe("Inchiostro");
    expect(nome("blobBrush")).toBe("Pennello tondo");
    // Gli strumenti del Completo che nella colonna si chiamano «X (Completo)»: nella barra no.
    expect(nome("rectangle")).toBe("Rettangolo");
    expect(nome("eraser")).toBe("Gomma");
    expect(nome("type")).toBe("Testo");
  });
});
