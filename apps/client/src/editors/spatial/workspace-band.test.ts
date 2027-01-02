// Lo spazio salvato, rinominato ed eliminato dalla banda: ciò che si dice e si
// sceglie segue la scrittura, non la precede.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { confirm } from "../../platform/confirm";
import { notify } from "../../ui/notify";
import { pickFromList, promptText } from "../../ui/dialogs";
import { t } from "./strings";
import { salvaSpazio } from "./tools/saved-workspaces";
import { createWorkspaceBand, type WorkspaceBandDeps } from "./workspace-band";

vi.mock("../../platform/confirm", () => ({ confirm: vi.fn() }));
vi.mock("../../ui/notify", () => ({ notify: vi.fn() }));
vi.mock("../../ui/dialogs", () => ({ pickFromList: vi.fn(), promptText: vi.fn() }));

const MIO = salvaSpazio([], { id: "mio", nome: "Mio", colonna: [], scheda: "design", sezione: null, righelli: false }) as readonly string[];

function banda(scritto: boolean, salvati: readonly string[] | (() => readonly string[]) = [], space = "full") {
  const choose = vi.fn();
  const writeSaved = vi.fn(() => Promise.resolve(scritto));
  const deps = {
    read: () => ({ space, savedRaw: typeof salvati === "function" ? salvati() : salvati }),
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
  vi.mocked(confirm).mockReset();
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

  it("col nome di uno spazio salvato chiede prima di sostituirlo, e il no non cambia niente", async () => {
    vi.mocked(promptText).mockResolvedValue("mio");
    vi.mocked(confirm).mockResolvedValue(false);
    const no = banda(true, MIO);
    await no.run("salva");
    expect(confirm).toHaveBeenCalledWith(t("draw.workspace.save.replace", { name: "Mio" }), expect.anything());
    expect(no.writeSaved).not.toHaveBeenCalled();
    expect(no.choose).not.toHaveBeenCalled();
    vi.mocked(confirm).mockResolvedValue(true);
    const si = banda(true, MIO);
    await si.run("salva");
    expect(si.writeSaved).toHaveBeenCalledTimes(1);
    expect(si.choose.mock.calls).toEqual([["mio"]]);
  });

  it("uno spazio sparito mentre si sceglieva si dice con parole, non con un codice", async () => {
    let salvati: readonly string[] = MIO;
    vi.mocked(pickFromList).mockResolvedValueOnce("mio").mockImplementationOnce(() => {
      salvati = [];
      return Promise.resolve("elimina");
    });
    const b = banda(true, () => salvati, "mio");
    await b.run("gestisci");
    expect(notify).toHaveBeenCalledWith(t("draw.workspace.manage.gone"), "guasto");
    expect(b.writeSaved).not.toHaveBeenCalled();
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
