// «Nuova Base» nell'host finto (`fake.ts` la chiama): lo stesso contratto di
// `base.create` della feature Base (`crates/fub-features/src/base/create.rs`),
// in italiano come il resto di questo vault. La palette, i menu «Nuovo» e il
// «/» si provano su di lui, e il banco lo dichiara con `?nuovo=tutto`.
import type { CommandOutcome, CommandSpec, InvokeMode, PluginError } from "./contract";

/// Lo spec di `base.create` come lo dichiara la feature, con le frasi del suo
/// catalogo: elencarlo fra i comandi dell'host finto accende il comando.
export function baseCreateSpec(): CommandSpec {
  const text = (name: string, title: string, description: string) =>
    ({ name, title, description, kind: { kind: "text" as const }, required: false });
  return {
    id: "base.create",
    title: "Nuova Base",
    description: "Crea un file .base con una vista Tabella sulle note della sua cartella e lo apre. Senza cartella nasce in quella delle note nuove. Si annulla mandandolo nel cestino.",
    keybinding: null,
    params: [
      text("name", "Nome", "Il nome della Base. Senza nome, il primo libero fra «Base», «Base 1», …"),
      text("folder", "Cartella", "La cartella in cui nasce, e di cui mostra le note. Vuota è la radice del vault."),
      text("view", "Vista", "Il nome della vista Tabella. Senza, «Tabella»."),
    ],
    scope: { writes: true, reach: "document", reversible: true },
    surfaces: [],
  };
}

/// Ciò che il comando chiede al vault finto.
export interface FakeBaseVault {
  has(id: string): boolean;
  /// Scrive il file nuovo e lo annuncia.
  create(id: string, text: string): void;
  /// Il valore di `files.new-note-folder`, se c'è.
  newNoteFolder(): string | null;
}

/// Ciò che `fake.ts` dà ai comandi della Base.
export interface FakeBaseHost {
  /// I comandi elencati: la feature Base c'è se c'è `base.create`, come
  /// nel registro vero.
  listed(): readonly { readonly id: string }[];
  readonly docs: { has(id: string): boolean };
  write(id: string, text: string): unknown;
  emit(event: { type: "document_changed"; id: string }): unknown;
  readonly settings: readonly { readonly spec: { readonly key: string }; readonly value: unknown }[];
}

/// I comandi della Base nel finto: l'esito di `base.create`, o `undefined`
/// per ogni altro comando. Senza `base.create` elencato il comando non c'è.
export function fakeBases(host: FakeBaseHost): (id: string, args: Record<string, unknown> | null, mode: InvokeMode) => CommandOutcome | undefined {
  const vault: FakeBaseVault = {
    has: (id) => host.docs.has(id),
    create: (id, text) => {
      host.write(id, text);
      host.emit({ type: "document_changed", id });
    },
    newNoteFolder: () => {
      const value = host.settings.find((entry) => entry.spec.key === "files.new-note-folder")?.value;
      return typeof value === "string" ? value : null;
    },
  };
  return (id, args, mode) => {
    if (id !== "base.create") return undefined;
    if (!host.listed().some((spec) => spec.id === id)) throw { kind: "unknown_command", message: id } satisfies PluginError;
    return fakeBaseCreate(args, mode, vault);
  };
}

/// Il testo della Base nuova, lo stesso di `source` nel comando vero: il
/// filtro sulla cartella in cui nasce (niente nella radice) e una vista Tabella.
export function fakeBaseText(doc: string, view: string): string {
  const folder = doc.includes("/") ? doc.slice(0, doc.lastIndexOf("/")) : "";
  const filter = folder === ""
    ? ""
    : `filters:\n  condition:\n    file: path\n    op: in_folder\n    value: ${JSON.stringify(folder)}\n`;
  return `${filter}views:\n  - name: ${JSON.stringify(view)}\n    type: table\n`;
}

/// La cartella delle note nuove come la legge il comando vero (`for_note`
/// senza una nota): una cartella relativa alla nota («./…») è la radice.
function newNoteFolder(value: string | null): string {
  const trimmed = (value ?? "").trim();
  return trimmed === "." || trimmed.startsWith("./") ? "" : trimmed.replace(/^\/+|\/+$/g, "");
}

/// Un'estensione che il vault finto sa aprire come un altro formato: un nome
/// che la porta non è il nome di una Base.
const OTHER_FORMATS = /\.(md|markdown|txt|canvas|svg|docx|odt|rtf|xlsx|xls|ods|csv)$/i;

const bad = (message: string): PluginError => ({ kind: "bad_args", message });

export function fakeBaseCreate(args: Record<string, unknown> | null, mode: InvokeMode, vault: FakeBaseVault): CommandOutcome {
  const view = typeof args?.view === "string" ? args.view.trim() : "Tabella";
  if (view === "") throw bad("Il nome della vista è vuoto.");
  const folder = typeof args?.folder === "string"
    ? args.folder.trim().replace(/^\/+|\/+$/g, "")
    : newNoteFolder(vault.newNoteFolder());
  const placed = (name: string) => (folder !== "" && !name.includes("/") ? `${folder}/${name}` : name);
  const given = typeof args?.name === "string" ? args.name.trim() : "";
  let doc: string;
  if (given !== "") {
    if (OTHER_FORMATS.test(given)) throw bad(`«${placed(given)}» non è il nome di una Base: una Base è un file \`.base\`.`);
    doc = placed(/\.base$/i.test(given) ? given : `${given}.base`);
  } else {
    // Il primo nome libero della famiglia, come `free_name`: «Base», «Base 1», …
    doc = placed("Base.base");
    for (let n = 1; vault.has(doc); n += 1) doc = placed(`Base ${n}.base`);
  }
  if (vault.has(doc)) {
    throw { kind: "already_exists", message: `«${doc}» c'è già: una Base nuova non prende il posto di un file.` } satisfies PluginError;
  }
  if (mode === "dry_run") {
    return { notify: null, effect: { kind: "plan", summary: `Crea la Base «${doc}»`, docs: [doc], edits: [] }, undo: null, partial: null };
  }
  vault.create(doc, fakeBaseText(doc, view));
  return {
    notify: `Creata la Base «${doc}»`,
    effect: { kind: "navigate", doc },
    undo: { label: `la creazione della Base «${doc}»`, steps: [{ kind: "command", command: "note.trash", args: { doc } }] },
    partial: null,
  };
}
