// I parametri di un comando che sono un modello del vault.
//
// La spec del comando li dichiara testo (il kernel accetta il percorso del
// modello, con o senza estensione), ma ricordarsi `Templates/Scheda di
// lettura.md` a memoria è il modo più facile di sbagliarlo (UX-414). La shell
// li conosce per nome, come le cartelle del disco di `path-fields.ts`, e la
// palette ci mette sopra i suggerimenti dei modelli: i file della cartella dei
// modelli, sottocartelle comprese, filtrati per nome mentre si scrive. Il campo
// resta libero: un modello fuori dalla cartella si scrive ancora per intero.

/// Il componente dei modelli e la sua impostazione «Cartella dei modelli»
/// (`crates/fub-features/src/template.rs`, `TEMPLATES_FOLDER_KEY`).
export const TEMPLATE_PLUGIN = "fub.template";
export const TEMPLATES_FOLDER_KEY = "template.folder";
/// La cartella di serie, `TEMPLATES_FOLDER_DEFAULT` del kernel.
export const TEMPLATES_FOLDER = "Templates";

/// La cartella dei modelli dal valore dell'impostazione, con la regola del
/// kernel (`template/names.rs`, `templates_folder`): spazi e slash ai capi
/// non contano, e vuota o illeggibile vale quella di serie, perché la radice
/// del vault come cartella dei modelli farebbe di ogni nota un modello.
export function templatesFolder(value: unknown): string {
  if (typeof value !== "string") return TEMPLATES_FOLDER;
  const folder = value.trim().replace(/^\/+|\/+$/g, "").trim();
  return folder || TEMPLATES_FOLDER;
}

/// La cartella dei modelli fra le impostazioni lette del vault.
export function templatesFolderOf(entries: readonly { spec: { key: string }; value: unknown }[]): string {
  return templatesFolder(entries.find((entry) => entry.spec.key === TEMPLATES_FOLDER_KEY)?.value);
}

/// I comandi di `fub.template` e il loro parametro che nomina un modello.
const TEMPLATE_PARAMS: Readonly<Record<string, readonly string[]>> = {
  "note.from_template": ["template"],
  "note.insert_template": ["template"],
  "note.daily": ["template"],
  "note.unique": ["template"],
  "note.extract": ["template"],
};

/// Se il parametro `param` del comando `command` nomina un modello.
export function isTemplateParam(command: string, param: string): boolean {
  return TEMPLATE_PARAMS[command]?.includes(param) ?? false;
}

/// Il nome di un modello come lo legge chi sceglie: il file senza cartella né
/// estensione (`Templates/Libri/Scheda di lettura.md` → «Scheda di lettura»).
export function templateName(path: string): string {
  const file = path.slice(path.lastIndexOf("/") + 1);
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(0, dot) : file;
}
