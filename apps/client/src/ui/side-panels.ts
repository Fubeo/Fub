// I due pannelli laterali — la sidebar e l'ispettore — come gesti.
//
// Chi possiede la regola è la shell adattiva (`desktop-shell.ts`): sa dove
// passano i breakpoint, quando un pannello è affiancato e quando è un
// cassetto. Chi chiede un pannello (un comando, la rail, il trigger della
// ricerca) non sa niente di tutto questo: dice «mostralo» o «alternalo», e il
// controller registrato decide se allargare il layout o aprire il cassetto.
import type { Teardown } from "./lifetime";

export type SidePanel = "sidebar" | "inspector";

export interface SidePanelController {
  /// Il pannello si vede adesso, affiancato o come cassetto.
  visible(side: SidePanel): boolean;
  /// Mostra il pannello; a finestra stretta apre il cassetto.
  reveal(side: SidePanel): void;
  /// Mostra o nasconde il pannello.
  toggle(side: SidePanel): void;
  /// Chi ha scelto nel pannello qualcosa che si mostra fuori (un documento
  /// dall'albero) lo dice: un cassetto sovrapposto si chiude e lascia il
  /// fuoco a chi lo prende, un pannello affiancato resta com'è.
  dismiss(side: SidePanel): void;
}

let controller: SidePanelController | null = null;

/// Registra il proprietario; il teardown lo toglie solo se è ancora lui.
export function setSidePanelController(next: SidePanelController): Teardown {
  controller = next;
  return () => {
    if (controller === next) controller = null;
  };
}

export function sidePanelVisible(side: SidePanel): boolean {
  return controller?.visible(side) ?? true;
}

export function revealSidePanel(side: SidePanel): void {
  controller?.reveal(side);
}

export function toggleSidePanel(side: SidePanel): void {
  controller?.toggle(side);
}

export function dismissSidePanel(side: SidePanel): void {
  controller?.dismiss(side);
}

/// Il fotogramma in attesa di `showInSidePanel`, da cancellare se ne arriva
/// un altro prima.
let revealFrame = 0;

/// Mostra un pannello che vive dentro un pannello laterale (i segnalibri e i
/// workspace stanno nella barra laterale): toglie `hidden` e mostra il pannello
/// che lo contiene. Senza il secondo passo, a finestra stretta e sul telefono,
/// dove la barra è un cassetto chiuso, il comando non farebbe vedere niente.
export function showInSidePanel(side: SidePanel, element: HTMLElement): void {
  element.hidden = false;
  revealSidePanel(side);
  // Sta in fondo alla barra, sotto l'albero: la barra scorre fino a lui, o
  // sul telefono se ne vedrebbe solo il titolo. Al fotogramma dopo, quando il
  // cassetto appena aperto ha una misura su cui scorrere. Una seconda chiamata
  // prima di quel fotogramma prende il posto della prima: scorre solo l'ultima.
  cancelAnimationFrame(revealFrame);
  revealFrame = requestAnimationFrame(() => {
    revealFrame = 0;
    if (!element.hidden && element.isConnected) element.scrollIntoView?.({ block: "nearest" });
  });
}

/// «Mostra o nascondi» un pannello dentro un pannello laterale: si nasconde
/// solo se adesso si vede davvero, cioè anche il suo contenitore si vede;
/// altrimenti si mostra. Restituisce se alla fine è mostrato.
export function toggleInSidePanel(side: SidePanel, element: HTMLElement): boolean {
  if (!element.hidden && sidePanelVisible(side)) {
    element.hidden = true;
    return false;
  }
  showInSidePanel(side, element);
  return true;
}
