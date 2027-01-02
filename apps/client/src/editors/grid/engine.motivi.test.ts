// @vitest-environment happy-dom
// L'avviso della griglia dice perché un comando non entra nella lingua di chi
// guarda, mai con la prosa inglese del motore; chi riceve il rifiuto da `run`
// lo traduce una volta sola.
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n/strings";
import { held } from "./leap-test-support";
import { perche } from "./motivi";

vi.setConfig({ testTimeout: 20_000 });
afterEach(() => { vi.restoreAllMocks(); });

describe("l'avviso di un comando rifiutato", () => {
  it("spento dal motore: il perché tradotto", async () => {
    const sheet = await held();
    await sheet.release();
    expect(sheet.engine.command("review.nextComment")).toBe(false);
    expect(sheet.notice().textContent).toContain("In questa cartella non ci sono commenti.");
    expect(sheet.notice().textContent).not.toContain("there are no comments");
  });

  it("rifiutato dopo averlo dato: il perché tradotto", async () => {
    const sheet = await held();
    await sheet.release();
    const said: string[] = [];
    sheet.engine.watchRefused(({ reason }) => said.push(reason));
    sheet.grid.failCommand({ kind: "bad_args", message: "rewriting the workbook would lose 2 item(s)" });
    sheet.engine.command("home.bold");
    await sheet.turns();
    expect(sheet.notice().textContent).toContain("Riscrivere la cartella perderebbe delle parti che Fub non sa scrivere (elementi: 2).");
    expect(said.join()).not.toContain("would lose");
  });
});

describe("il perché di `run`", () => {
  it("la frase di un codice resta com'è, quella del motore si traduce", () => {
    expect(perche({ error: t("grid.refusal.no_cells"), refusal: "grid.special.no_cells" })).toBe(t("grid.refusal.no_cells"));
    expect(perche({ error: "nothing to undo" })).toBe("Non c'è niente da annullare.");
    expect(perche({ error: null })).toBeNull();
  });
});
