// La catena dello scorrimento legato in un riquadro stretto: quando la testata
// non la mostra e la voce che la sostituisce nel menu «…». Il pulsante è di
// `shells/scrittoio/sheets/link-button.ts`.
import { t } from "../i18n/strings";
import { paneCanShowLinkButton, scrollMates, toggleScrollLink } from "../state/document-controller-commands";
import { pane as paneState } from "../state/layout";
import type { MenuItem } from "../ui/menu";
import { isBelow } from "../ui/width-steps";

/// Se il riquadro è così stretto che la catena sta nel menu «…»: accanto agli
/// altri pulsanti della testata coprirebbe il nome del file. Vale per la
/// testata a riga unica; quella del telefono la catena la tiene.
export function chainFolded(pane: HTMLElement): boolean {
  return isBelow(pane, "240px") && pane.querySelector(".pane-head") !== null;
}

/// La catena dello scorrimento legato come voce del menu «…», quando la
/// testata non la mostra (`chainFolded`). Un riquadro collegato che adesso non
/// scorre con nessuno si scollega, come col clic sulla catena.
export function chainMenuItems(paneId: string, pane: HTMLElement): MenuItem[] {
  if (!chainFolded(pane) || !paneCanShowLinkButton(paneId) || pane.classList.contains("is-version-preview")) return [];
  const together = scrollMates(paneId).length > 0;
  const run = (): void => toggleScrollLink(paneId);
  if (!together && paneState(paneId)?.link) return [{ label: t("commands.pane.unlink"), icon: "link", run }];
  return [{ label: t("legato.chain.unlinked"), icon: "link", choice: "checkbox", checked: together, run }];
}
