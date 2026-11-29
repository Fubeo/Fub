// La cartella dei modelli del vault, per chi ne propone i modelli fuori dalla
// palette (il «Nuova scheda» della base). La palette non passa di qui: i
// campi che nominano un modello lo dichiarano nella spec del comando
// (`ParamShape::NoteInFolder`, `palette-shapes.ts`).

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
