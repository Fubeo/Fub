// La vista dei riquadri (`panels/document.ts`): lo stato di modulo condiviso
// fra i suoi pezzi (le cornici dei riquadri, `#panes`, le dipendenze e lo stato
// del documento a fuoco).

import type { DocumentDeps, Pane } from "../state/document-controller";
import type { FormatBar } from "./format-bar";
import type { PaneBar } from "./pane-bar";
import type { SelectionBubble } from "./selection-bubble";
import type { StandingChip } from "./standing";

/// La cornice di un riquadro: i nodi che questa vista ha creato attorno
/// all'editor. Lo stato del riquadro — cosa mostra, con quale superficie — è
/// del controller (`Pane`), e da qui lo si legge soltanto.
export interface PaneFrame {
  id: string;
  root: HTMLElement;
  tabsShell: HTMLElement;
  tabsEl: HTMLElement;
  contentEl: HTMLElement;
  tabMenuEl: HTMLButtonElement;
  toolbarEl: HTMLElement;
  /// La barra di formattazione, sotto la toolbar: i pulsanti che i plugin
  /// offrono in `CommandSurface::Toolbar`. Vuota e nascosta senza nessuno.
  formatBar: FormatBar;
  /// Il bottone della modalità accesa, figlio del foglio dopo la barra di
  /// formato: sul computer la modalità la cambia la banda, e il bottone si
  /// vede solo sul telefono, nel tondo in basso a destra (`mobile.css`).
  modeCurrent: HTMLButtonElement;
  /// La bolla di selezione: la barra ristretta, accanto al testo scelto,
  /// quando la barra del foglio è spenta.
  selectionBubble: SelectionBubble;
  conflictEl: HTMLElement;
  /// Gli altri avvisi della nota, sotto il conflitto (bozza, ricaricato,
  /// sola lettura, errore di salvataggio, modalità limitata).
  noticeEl: HTMLElement;
  /// Lo stato vuoto: cosa fare quando il riquadro non ha tab.
  emptyEl: HTMLElement;
  /// La barra di scorrimento sul bordo destro della carta (`pane-bar.ts`).
  bar: PaneBar;
  /// Il chip dello stato del documento, accanto al percorso.
  standing: StandingChip;
  /// Firma dell'ultima striscia disegnata: un cambio di riquadro non deve
  /// ricreare tab identiche e togliere il fuoco al loro nodo DOM.
  tabsSignature: string | null;
  /// La linguetta da portare in vista al prossimo fotogramma
  /// (`drawTabOverflow`), e la richiesta di quel fotogramma, se c'è.
  tabRevealIndex: number;
  tabRevealFrame: number | null;
}
export const frames = new Map<string, PaneFrame>();
export let panesEl: HTMLElement;
export let deps: DocumentDeps;
/// Il gruppo dello stato del documento, trovato una volta: quando il riquadro
/// che lo ospita viene smontato esce dal documento, e `getElementById` non lo
/// ritroverebbe più.
export let paneStatusEl: HTMLElement | null = null;

export function setPanesEl(el: HTMLElement): void {
  panesEl = el;
}

export function setDeps(d: DocumentDeps): void {
  deps = d;
}

export function resolvePaneStatusEl(): HTMLElement | null {
  return (paneStatusEl ??= document.getElementById("pane-status"));
}

export function frameOf(pane: Pane): PaneFrame {
  return frames.get(pane.id)!;
}

export function panePanelId(id: string): string {
  return `pane-${id}-tabpanel`;
}
