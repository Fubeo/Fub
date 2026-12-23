// @vitest-environment happy-dom
// Un segnalibro web si apre fuori soltanto se è http(s), anche quando il
// bersaglio non è passato da chi legge i segnalibri.

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../host/ipc", () => ({ api: {} }));
vi.mock("../host/query", () => ({ resolvedReference: vi.fn() }));
vi.mock("./document-controller", () => ({ openDocument: vi.fn(async () => true), reveal: vi.fn() }));

const { openBookmarkTarget, mountShellOwnerCommands } = await import("./shell-commands");
const { allCommands, registerComponentRow, registerSettingRow, resetShellCommands } = await import("../ui/commands");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("il bersaglio web di un segnalibro", () => {
  it("apre un indirizzo http(s) e lascia cadere ogni altro schema", async () => {
    const opened: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      opened.push(this.href);
    });
    await openBookmarkTarget({ k: "web", url: "https://esempio.it/a" });
    for (const url of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", " https://esempio.it/"]) {
      await openBookmarkTarget({ k: "web", url });
    }
    expect(opened).toEqual(["https://esempio.it/a"]);
  });
});

describe("il correttore nella palette", () => {
  it("si trova cercando «Correttore», e porta al suo interruttore e alla lingua del testo", async () => {
    resetShellCommands();
    mountShellOwnerCommands();
    const proof = () => allCommands().filter((command) => command.id.startsWith("shell.proof."));
    // Senza il pannello delle impostazioni i comandi non portano da nessuna parte.
    expect(proof()).toEqual([]);
    const rows: string[] = [];
    const stops = [registerComponentRow((id) => rows.push(`componente ${id}`)), registerSettingRow((key) => rows.push(`impostazione ${key}`))];
    const found = proof();
    expect(found.map((command) => command.title)).toEqual(["Correttore: accendi o spegni", "Correttore: lingua del testo"]);
    for (const command of found) await command.run!();
    expect(rows).toEqual(["componente fub.proof", "impostazione proof.language"]);
    stops.forEach((stop) => stop());
    resetShellCommands();
  });
});
