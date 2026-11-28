// I blocchi come preferenza (`editor.blocks`, della macchina, accesa di
// serie): accesi, Scrittura è come Notion; spenti, come un editor di testo.
// L'autorità è il file delle impostazioni; qui resta soltanto l'ultimo valore
// letto, perché una superficie nuova si monti già nello stato giusto e il
// menu «…» del riquadro sappia dire la scelta senza aspettare una lettura.
// Con i blocchi, lo stesso per le altre scelte di Scrittura che quel menu
// commuta (P4, P5, P9): la riga dei suggerimenti, il clic su un link, la
// macchina da scrivere. Il valore di ciascuna lo leggono, da sé, i loro
// padroni (`hints-row.ts`, `note-peek.ts`, `engine.ts`).
import { api } from "../host/ipc";
import type { SettingEntry } from "../host/contract";
import { settings } from "../host/query";
import type { Lifetime } from "../ui/lifetime";
import { onEvent } from "./kernel";
import { LINK_CLICK_KEY, linkClickOf, type LinkClick } from "./note-peek";

export const EDITOR_BLOCKS_KEY = "editor.blocks";
/// Le stesse chiavi di `HINTS_SETTING` (`hints-row.ts`) e di
/// `EDITOR_TYPEWRITER_KEY` (`engine.ts`): ripetute qui perché lo stato non
/// tiri dentro la shell né CodeMirror; la prova le confronta.
export const HINTS_KEY = "editor.hints";
export const TYPEWRITER_KEY = "editor.typewriter";

/// Le scelte di Scrittura del menu «…», com'erano all'ultima lettura.
export interface WritingChoices {
  readonly hints: boolean;
  readonly linkClick: LinkClick;
  readonly typewriter: boolean;
}
/// Una scelta che si scrive dal menu, con la sua chiave.
export type WritingChoice =
  | { readonly key: typeof HINTS_KEY | typeof TYPEWRITER_KEY; readonly value: boolean }
  | { readonly key: typeof LINK_CLICK_KEY; readonly value: LinkClick };

const DEFAULT_CHOICES: WritingChoices = { hints: true, linkClick: "apri", typewriter: false };
const WATCHED: ReadonlySet<string> = new Set([EDITOR_BLOCKS_KEY, HINTS_KEY, LINK_CLICK_KEY, TYPEWRITER_KEY]);

let known = true;
let choices = DEFAULT_CHOICES;

/// L'ultimo valore letto: acceso finché nessuno ha letto il contrario.
export function blocksPreferred(): boolean {
  return known;
}

/// Il valore di `editor.blocks` in un elenco di impostazioni appena letto, che
/// diventa l'ultimo noto. Un valore che non è un booleano spento vale acceso,
/// come il predefinito.
export function rememberBlocks(entries: readonly SettingEntry[]): boolean {
  const value = (key: string): unknown => entries.find((entry) => entry.spec.key === key)?.value;
  known = value(EDITOR_BLOCKS_KEY) !== false;
  // Come le leggono i padroni: i suggerimenti accesi se non spenti, la
  // macchina da scrivere solo se accesa, un clic che non si conosce apre.
  choices = { hints: value(HINTS_KEY) !== false, linkClick: linkClickOf(value(LINK_CLICK_KEY)), typewriter: value(TYPEWRITER_KEY) === true };
  return known;
}

/// Le altre scelte di Scrittura all'ultima lettura: quelle di serie finché
/// nessuno ha letto.
export function writingChoices(): WritingChoices {
  return choices;
}

/// Tiene il valore ricordato allineato al file finché `lifetime` è vivo: lo
/// legge all'avvio della finestra, prima che si apra una nota, così una nota
/// coi blocchi spenti non mostra le maniglie per un attimo; poi a ogni vault
/// aperto e a ogni `setting_changed` della chiave. Una lettura vecchia non
/// copre una più nuova, e una lettura fallita lascia il valore di prima.
export function mountBlocksPreference(lifetime: Lifetime): void {
  let read = 0;
  const again = (): void => {
    const mine = ++read;
    void settings().then(
      (entries) => {
        if (mine === read) rememberBlocks(entries);
      },
      () => {},
    );
  };
  lifetime.add(onEvent("setting_changed", (event) => {
    if (WATCHED.has(event.key)) again();
  }));
  lifetime.add(onEvent("vault_opened", again));
  lifetime.add(() => {
    read += 1;
    known = true;
    choices = DEFAULT_CHOICES;
  });
  again();
}

/// Scrive la preferenza. Il valore ricordato cambia soltanto se la scrittura
/// riesce: una scrittura fallita lascia quello di prima, e l'errore torna a
/// chi l'ha chiesta. Le superfici montate lo sanno da `setting_changed`.
export async function setBlocksPreference(on: boolean): Promise<void> {
  await api.setSetting(EDITOR_BLOCKS_KEY, on);
  known = on;
}

/// Scrive una delle altre scelte, con la stessa regola dei blocchi: il valore
/// ricordato cambia soltanto se la scrittura riesce.
export async function setWritingChoice(choice: WritingChoice): Promise<void> {
  await api.setSetting(choice.key, choice.value);
  choices = choice.key === LINK_CLICK_KEY
    ? { ...choices, linkClick: choice.value }
    : { ...choices, [choice.key === HINTS_KEY ? "hints" : "typewriter"]: choice.value };
}
