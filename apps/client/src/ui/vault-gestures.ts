import { t } from "../i18n/strings";
import { paletteHost } from "../state/palette-host";
import { state } from "../state/store";
import { allCommands } from "./commands";
import { startCommand } from "./palette";

/// I gesti sul vault intero che il menu File e il chip del vault offrono:
/// snapshot completo e ripristino, cioè i comandi dell'host con il loro modulo
/// (che ora sceglie le cartelle col dialogo di sistema). Senza vault aperto, o
/// senza il comando nel registro, la voce non c'è.
/// L'icona è quella del menu del vault nel simulatore (`menus.js` 5); il menu
/// File la ignora.
const VAULT_GESTURES = [
  { command: "import.prepare", label: "menu.file.import_notes", icon: "import" },
  { command: "vault.export", label: "menu.file.export_vault", icon: "export" },
  { command: "vault.snapshot.create", label: "menu.file.snapshot_create", icon: "archive" },
  { command: "vault.snapshot.apply", label: "menu.file.snapshot_apply", icon: "history" },
] as const;

export function vaultGestures(): { label: string; icon: string; run(): void }[] {
  if (!state.vaultRoot) return [];
  return VAULT_GESTURES.flatMap(({ command, label, icon }) => {
    const entry = allCommands().find((candidate) => candidate.id === command);
    return entry ? [{ label: t(label), icon, run: () => startCommand(entry, paletteHost) }] : [];
  });
}
