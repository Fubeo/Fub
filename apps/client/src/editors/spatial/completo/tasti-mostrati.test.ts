// @vitest-environment happy-dom
// Col motore attivo la barra della selezione, il Design e la finestra «Tasti»
// mostrano i tasti del motore, e tornano a quelli di Fub quando si spegne.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { SceneEngine } from "../scene/engine";
import { doc } from "../scene/test-support";
import { createDrawEditor, type DrawEditor } from "../tools/editor";
import { LAYER } from "../tools/test-support";
import { t } from "../strings";

vi.mock("../../../host/query", async (real) => ({
  ...(await real<typeof import("../../../host/query")>()),
  settings: () => Promise.resolve([]),
}));
vi.mock("../../../state/components", async (real) => ({
  ...(await real<typeof import("../../../state/components")>()),
  components: () => ({ on: (id: string) => id === "fub.disegno-completo" }),
  onComponents: () => () => undefined,
}));

const banco = vi.hoisted(() => ({ motore: true, colonna: new Set<() => void>() }));
const TASTI: Record<string, readonly [string, string]> = {
  "object.lock": ["Mod-2", "Ctrl+2"],
  "object.group": ["Mod-g", "Ctrl+G"],
  "object.transformAgain": ["Mod-d", "Ctrl+D"],
};
vi.mock("./index", () => ({
  apri: () => ({
    sezioni: { registra: () => false, di: () => [], ascolta: () => () => undefined, chiudi: () => undefined },
    spazio: () => undefined,
    colonna: () => [],
    strumentoMotore: () => null,
    ascoltaColonna: (listener: () => void) => {
      banco.colonna.add(listener);
      return () => banco.colonna.delete(listener);
    },
    conMotore: () => banco.motore,
    tasto: (id: string) => (id in TASTI ? { tasto: TASTI[id]![0], scritta: TASTI[id]![1] } : null),
    scritta: (tasto: string) => tasto.replace("Mod", "Ctrl").replace("Shift", "Maiusc").replaceAll("-", "+"),
    tastiStrumenti: () => [["A", "Selezione diretta"]],
    menu: () => Promise.resolve([]),
    ricerca: () => Promise.resolve(null),
    gemello: () => null,
    cassetto: () => undefined,
    preparaStrumento: () => Promise.resolve(true),
    fila: () => null,
  }),
}));

const SOURCE = doc(
  `<title>Prova</title>${LAYER}<rect id="oa1a1a1a1" x="60" y="60" width="20" height="20" fill="#000"/><rect id="ob2b2b2b2" x="90" y="60" width="20" height="20" fill="#000"/></g>`,
);

let host: HTMLElement;
let owner: Lifetime;
let editor: DrawEditor;

async function arrivati(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise((ok) => setTimeout(ok, 0));
}

beforeEach(async () => {
  banco.motore = true;
  host = document.createElement("div");
  document.body.append(host);
  owner = openLifetime();
  editor = createDrawEditor(host, SceneEngine.open(SOURCE), owner, { workspace: "full" });
  await arrivati();
  editor.select(["oa1a1a1a1", "ob2b2b2b2"]);
});
afterEach(() => {
  owner.close();
  document.body.replaceChildren();
});

const arrange = (name: string): HTMLElement => host.querySelector<HTMLElement>(`.draw-arrange [aria-label="${name}"]`)!;

describe("i tasti mostrati nel Completo", () => {
  it("la barra della selezione mostra quelli del motore, e quelli di Fub quando si spegne", () => {
    expect(arrange("Raggruppa").title).toBe("Raggruppa (Ctrl+G)");
    expect(arrange("Duplica").title).toBe("Duplica");
    expect(arrange("Duplica").hasAttribute("aria-keyshortcuts")).toBe(false);
    banco.motore = false;
    for (const each of [...banco.colonna]) each();
    expect(arrange("Duplica").title).toBe("Duplica (Ctrl+D)");
    expect(arrange("Duplica").getAttribute("aria-keyshortcuts")).toBe("Control+D");
  });

  it("«Tasti» elenca solo ciò che vale: strumenti del motore, comandi con un tasto, niente lettere di Fub", async () => {
    host.querySelector<HTMLButtonElement>(`button[aria-label="${t("draw.chrome.menu")}"]`)!.click();
    await arrivati();
    const voce = [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find((each) => each.textContent!.includes("Tasti del disegno"))!;
    expect(voce.textContent).not.toContain("?");
    voce.click();
    await arrivati();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"], dialog')!;
    const rows = [...dialog.querySelectorAll("tr")].map((row) => [[...row.querySelectorAll("kbd")].map((key) => key.textContent).join(" "), row.lastElementChild?.textContent ?? ""]);
    const keyOf = (action: string): string | undefined => rows.find((row) => row[1] === action)?.[0];
    expect(keyOf("Selezione diretta")).toBe("A");
    expect(keyOf("Blocca")).toBe("Ctrl+2");
    expect(keyOf("Ripeti la trasformazione")).toBe("Ctrl+D");
    expect(keyOf("Duplica")).toBeUndefined();
    expect(keyOf("Separa")).toBeUndefined();
    expect(dialog.querySelector(".keys-note")?.textContent).toContain("Impostazioni › Scorciatoie");
  });
});
