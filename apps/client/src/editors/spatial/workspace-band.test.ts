// Lo spazio salvato, rinominato ed eliminato dalla banda: ciò che si dice e si
// sceglie segue la scrittura, non la precede.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { notify } from "../../ui/notify";
import { pickFromList, promptText } from "../../ui/dialogs";
import { t } from "./strings";
import { salvaSpazio } from "./tools/saved-workspaces";
import { createWorkspaceBand, type WorkspaceBandDeps } from "./workspace-band";

vi.mock("../../ui/notify", () => ({ notify: vi.fn() }));
vi.mock("../../ui/dialogs", () => ({ pickFromList: vi.fn(), promptText: vi.fn() }));

const MIO = salvaSpazio([], { id: "mio", nome: "Mio", colonna: [], scheda: "design", sezione: null, righelli: false }) as readonly string[];

function banda(scritto: boolean, savedRaw: readonly string[] = [], space = "full") {
  const choose = vi.fn();
  const writeSaved = vi.fn(() => Promise.resolve(scritto));
  const deps = {
    read: () => ({ space, savedRaw }),
    componente: () => true,
    choose,
    writeSaved,
    snapshot: () => ({ colonna: [], scheda: "design", sezione: null, righelli: false }),
    reset: vi.fn(),
    openComponents: vi.fn(),
    failed: () => false,
    retry: vi.fn(),
    subscribe: () => () => undefined,
  } as unknown as WorkspaceBandDeps;
  const run = async (id: string): Promise<void> => {
    await createWorkspaceBand(deps).actions().find((each) => each.id === id)!.run();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { choose, writeSaved, run };
}

beforeEach(() => {
  vi.mocked(notify).mockReset();
  vi.mocked(promptText).mockReset().mockResolvedValue("Nuovo");
  vi.mocked(pickFromList).mockReset();
});

describe("gli spazi salvati dalla banda", () => {
  it("salvato, lo spazio si sceglie e lo si dice; non scritto, né l'uno né l'altro", async () => {
    const bene = banda(true);
    await bene.run("salva");
    expect(bene.writeSaved).toHaveBeenCalledTimes(1);
    expect(bene.choose).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(t("draw.workspace.saved", { name: "Nuovo" }));
    vi.mocked(notify).mockReset();
    const male = banda(false);
    await male.run("salva");
    expect(male.writeSaved).toHaveBeenCalledTimes(1);
    expect(male.choose).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("rinominato o eliminato solo se scritto", async () => {
    for (const azione of ["rinomina", "elimina"]) {
      for (const scritto of [true, false]) {
        vi.mocked(notify).mockReset();
        vi.mocked(pickFromList).mockReset().mockResolvedValueOnce("mio").mockResolvedValueOnce(azione);
        const b = banda(scritto, MIO, "mio");
        await b.run("gestisci");
        expect(b.writeSaved, azione).toHaveBeenCalledTimes(1);
        expect(vi.mocked(notify).mock.calls.length, azione).toBe(scritto ? 1 : 0);
        expect(b.choose.mock.calls, azione).toEqual(scritto && azione === "elimina" ? [["full"]] : []);
      }
    }
  });
});
