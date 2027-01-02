// @vitest-environment happy-dom
// Un segnalibro web si apre fuori soltanto se è http(s), anche quando il
// bersaglio non è passato da chi legge i segnalibri.

import { afterEach, describe, expect, it, vi } from "vitest";

const disk = vi.hoisted(() => ({ fails: false }));
vi.mock("../host/ipc", () => ({ api: {
  viewState: async () => { if (disk.fails) throw new Error("illeggibile"); return null; },
  setViewState: async () => {},
} }));
const notified = vi.hoisted(() => [] as unknown[][]);
vi.mock("../ui/notify", () => ({ notify: (...args: unknown[]) => notified.push(args) }));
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

describe("una cartella in un segnalibro", () => {
  it("si fa mostrare dall'albero, che ne chiede il contenuto e apre le cartelle sopra", async () => {
    const { on } = await import("./store");
    const shown: string[] = [];
    const off = on("reveal-folder", (folder) => shown.push(folder));
    await openBookmarkTarget({ k: "folder", path: "Progetti/Archivio" });
    off();
    expect(shown).toEqual(["Progetti/Archivio"]);
  });
});

describe("una vista con argomenti in un segnalibro", () => {
  it("si riapre con i suoi argomenti, da sola e fra le schede", async () => {
    const { activeTab } = await import("./layout");
    await openBookmarkTarget({ k: "view", view: "acme:lista", params: { filtro: "x" } });
    expect(activeTab()).toMatchObject({ k: "view", view: "acme:lista", params: { filtro: "x" } });
    await openBookmarkTarget({ k: "tabs", tabs: [{ k: "view", view: "acme:lista", params: { filtro: "y" } }] });
    expect(activeTab()).toMatchObject({ k: "view", view: "acme:lista", params: { filtro: "y" } });
  });
});

describe("«Salva come segnalibro» dalla palette", () => {
  it("dice «salvato» solo se il segnalibro è arrivato sul disco", async () => {
    const { layout, openIn } = await import("./layout");
    const { state } = await import("./store");
    const { t } = await import("../i18n/strings");
    state.vaultRoot = "/vault";
    openIn(layout.focus, "nota.md", layout);
    resetShellCommands();
    mountShellOwnerCommands();
    const save = allCommands().find((command) => command.id === "shell.bookmarks.save")!;
    notified.length = 0;
    disk.fails = true;
    await save.run!();
    disk.fails = false;
    await save.run!();
    expect(notified).toEqual([[t("bookmarks.save_failed"), "guasto"], [t("bookmarks.saved"), "info"]]);
    resetShellCommands();
    state.vaultRoot = "";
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
