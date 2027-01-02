// «Sposta in…», «Blocco sincronizzato…» e «Trasforma in foglio» dalla palette:
// i comandi del nucleo vogliono i byte del blocco e i valori delle celle, che
// nessuno può scrivere in un modulo. Al suo posto parte il gesto della nota
// aperta, sul blocco o sulla tabella del cursore, con le sue domande.
import { BLOCK_MOVE_ACTION, BLOCK_SYNC_ACTION, TABLE_SHEET_ACTION } from "../editors/text/profiles/markdown/cursor-actions";
import { COMMANDS } from "../host/contract-settings";
import { t } from "../i18n/strings";
import { registerCommandForm } from "../ui/commands";
import { notify } from "../ui/notify";
import { rememberCommand } from "./command-memory";
import { runEditorAction } from "./document-controller-modes";

/// Registra i tre moduli; restituisce chi li toglie.
export function registerCursorCommandForms(): () => void {
  const removers = ([
    [COMMANDS.moveBlock, BLOCK_MOVE_ACTION, "commands.cursor.block"],
    [COMMANDS.syncBlock, BLOCK_SYNC_ACTION, "commands.cursor.block"],
    [COMMANDS.tableSheet, TABLE_SHEET_ACTION, "commands.cursor.table"],
  ] as const).map(([command, action, missing]) => registerCommandForm(command, () => {
    if (runEditorAction(action) === "done") rememberCommand(command);
    else notify(t(missing), "info");
  }));
  return () => {
    for (const remove of removers) remove();
  };
}
