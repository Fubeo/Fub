// «Nuova Base» nell'host finto: lo stesso contratto di `base.create`
// (`crates/fub-features/src/base/create.rs`), perché la palette, i menu
// «Nuovo» e il «/» si provano su di lui. La cartella, il nome libero, il
// testo, la simulazione, i rifiuti, l'annullamento.

import { describe, expect, it } from "vitest";
import type { CommandSpec, SettingEntry } from "./contract";
import { createFakeHost } from "./fake";
import { baseCreateSpec, fakeBaseText } from "./fake-base";

function creating(files: Record<string, string> = {}, folder?: string, commands: CommandSpec[] = [baseCreateSpec()]) {
  const settings: SettingEntry[] = folder === undefined
    ? []
    : [{ spec: { key: "files.new-note-folder" }, value: folder } as unknown as SettingEntry];
  const fake = createFakeHost({ file: files, commands, settings });
  const invoke = (args: Record<string, unknown>, mode: "dry_run" | "apply" = "apply") =>
    fake.module.api.invokeCommand("base.create", args, mode);
  return { fake, invoke };
}

describe("«Nuova Base» nell'host finto", () => {
  it("il testo è quello del comando vero: il filtro sulla cartella e una vista Tabella", () => {
    expect(fakeBaseText("Libri/2026/Base.base", "Tabella")).toBe(
      'filters:\n  condition:\n    file: path\n    op: in_folder\n    value: "Libri/2026"\nviews:\n  - name: "Tabella"\n    type: table\n',
    );
    expect(fakeBaseText("Base.base", "Table")).toBe('views:\n  - name: "Table"\n    type: table\n');
  });

  it("la simulazione nomina il file senza scriverlo; applicato nasce, si apre e si annulla col cestino", async () => {
    const { fake, invoke } = creating({ "Libri/Letture.md": "# Letture\n" });
    expect(await invoke({ folder: "Libri" }, "dry_run")).toEqual({
      notify: null,
      effect: { kind: "plan", summary: "Crea la Base «Libri/Base.base»", docs: ["Libri/Base.base"], edits: [] },
      undo: null,
      partial: null,
    });
    expect(fake.files()["Libri/Base.base"]).toBeUndefined();
    const done = await invoke({ folder: "Libri" });
    expect(done).toMatchObject({
      notify: "Creata la Base «Libri/Base.base»",
      effect: { kind: "navigate", doc: "Libri/Base.base" },
      undo: { steps: [{ kind: "command", command: "note.trash", args: { doc: "Libri/Base.base" } }] },
    });
    expect(fake.files()["Libri/Base.base"]).toBe(fakeBaseText("Libri/Base.base", "Tabella"));
    // Il nome libero dopo: «Base 1», come `free_name` del kernel.
    expect(await invoke({ folder: "Libri" }, "dry_run")).toMatchObject({ effect: { docs: ["Libri/Base 1.base"] } });
  });

  it("senza cartella nasce in quella delle note nuove; il nome e la vista dati restano", async () => {
    const { fake, invoke } = creating({}, "Inbox");
    expect(await invoke({})).toMatchObject({ effect: { doc: "Inbox/Base.base" } });
    expect(await invoke({ folder: "", name: "Letture.base", view: "Elenco" })).toMatchObject({ effect: { doc: "Letture.base" } });
    expect(fake.files()["Letture.base"]).toBe(fakeBaseText("Letture.base", "Elenco"));
  });

  it("un nome preso o di un altro formato si rifiuta, e il file resta", async () => {
    const { fake, invoke } = creating({ "Libri/Spesa.base": "views: []\n" });
    await expect(invoke({ folder: "Libri", name: "Spesa" })).rejects.toMatchObject({ kind: "already_exists" });
    await expect(invoke({ folder: "", name: "Appunti.md" })).rejects.toMatchObject({ kind: "bad_args" });
    expect(fake.files()["Libri/Spesa.base"]).toBe("views: []\n");
  });

  it("senza la feature Base il comando non c'è", async () => {
    const { invoke } = creating({}, undefined, []);
    await expect(invoke({})).rejects.toMatchObject({ kind: "unknown_command" });
  });
});
