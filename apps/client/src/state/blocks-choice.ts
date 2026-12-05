// Accendere o spegnere i blocchi (maniglie e selezione) e dirlo: la sola
// strada del comando «Blocchi: maniglie e selezione» e della casella del menu
// ⋯ della nota, perché dicano le stesse cose e trattino lo stesso guasto.

import { errorText } from "../host/errors";
import { t } from "../i18n/strings";
import { displayBinding } from "../ui/commands";
import { notify } from "../ui/notify";
import { blocksPreferred, setBlocksPreference } from "./editor-blocks";

/// Scrive la scelta e lo dice con l'avviso; una scrittura che non riesce
/// lascia la scelta di prima, dice perché e dà `false`.
export async function chooseBlocks(on: boolean): Promise<boolean> {
  const chord = displayBinding("Mod-a");
  try {
    await setBlocksPreference(on);
  } catch (error) {
    notify(t("pane.menu.blocks.failed", { reason: errorText(error) }), "guasto");
    return false;
  }
  notify(t(on ? "pane.menu.blocks.turned_on" : "pane.menu.blocks.turned_off", { chord }), "info");
  return true;
}

/// Accende i blocchi se sono spenti e li spegne se sono accesi, partendo dalla
/// preferenza vera e non da ciò che un menu aveva letto all'apertura: è la
/// strada del comando, della scorciatoia e della casella del menu ⋯.
export function toggleBlocks(): Promise<boolean> {
  return chooseBlocks(!blocksPreferred());
}
