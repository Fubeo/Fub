// Il modo `,` del lanciatore: cerca le impostazioni con la stessa porta della
// pagina delle impostazioni, le apre con ↵ e commuta gli interruttori sul posto
// con Ctrl↵ (D6).
//
// Nessun DOM qui: la lettura, il filtro, il quadro dell'anteprima e il gesto
// (aprire nelle Impostazioni o scrivere un interruttore) sono puri e provabili
// da soli (`settings-mode.test.ts`), tenendo snello `launcher.ts`.
import type { SettingEntry } from "../../../host/contract";
import { errorText } from "../../../host/errors";
import { api } from "../../../host/ipc";
import { settings } from "../../../host/query";
import { t } from "../../../i18n/strings";
import { normalizeSearch, optionLabel, searchText, show, shownChoice } from "../../../panels/settings-model";
import { vaultVisit } from "../../../state/store";
import { keybindingKey, readBinding, shortcutCommands, showSetting } from "../../../ui/commands";
import { isPermissionKey } from "../../../ui/permissions";
import { Queue } from "../../../ui/race";
import { filterByText, type OpenWay } from "./model";
import type { PreviewCard, PreviewFact } from "./preview";

/// Quante impostazioni compaiono nel gruppo di «Tutto» (come `palette.js`).
export const ALL_SETTINGS_LIMIT = 4;

/// La riga di un'impostazione nell'elenco del lanciatore.
export interface SettingRow {
  kind: "setting";
  key: string;
  entry: SettingEntry;
  /// L'esito dell'ultimo Ctrl↵ su questa riga («Acceso», «Spento», o un motivo).
  feedback?: string;
  /// Vero quando `feedback` è un errore o un blocco.
  failed?: boolean;
}

/// Che cosa fa attivare una riga di impostazione.
export type SettingOutcome =
  | { kind: "opened" }
  | { kind: "toggled"; entry: SettingEntry; label: string }
  | { kind: "blocked"; reason: string }
  | { kind: "failed"; reason: string };

/// Le porte sostituibili nei test.
export interface SettingDeps {
  load?: () => Promise<SettingEntry[]>;
  write?: (key: string, value: boolean) => Promise<void>;
  open?: (key: string) => boolean | void;
  lockReason?: (entry: SettingEntry) => string | null;
}

/// Una voce può portare un blocco da criterio (stringa col motivo o booleano).
type MaybeLockedEntry = SettingEntry & { locked?: boolean | string };

/// L'elenco delle impostazioni lette finché il lanciatore è aperto.
let cached: SettingEntry[] | null = null;
let reading: Promise<SettingEntry[]> | null = null;

interface InFlightToggle {
  pending: number;
  last?: boolean;
}

/// Le scritture sugli interruttori corrono una alla volta in ordine: due
/// Ctrl↵ ravvicinati sulla stessa chiave leggono il valore scritto dal primo,
/// finché restano chiamate in coda o in volo; quando finiscono, la memoria si
/// scorda così una modifica fatta altrove non resta coperta.
const toggleQueue = new Queue();
const inFlightToggles = new Map<string, InFlightToggle>();

/// Le chiavi di scorciatoie e permessi hanno schede dedicate nelle Impostazioni
/// e non compaiono come voci di configurazione nel lanciatore.
export function visibleSettings(entries: readonly SettingEntry[]): SettingEntry[] {
  const shortcuts = new Set(shortcutCommands().map((command) => keybindingKey(command.id)));
  return entries.filter((entry) => !isPermissionKey(entry.spec.key) && !shortcuts.has(entry.spec.key));
}

async function fetchSettings(load: () => Promise<SettingEntry[]>): Promise<SettingEntry[]> {
  return visibleSettings(await load());
}

/// Comincia a leggere le impostazioni all'apertura del lanciatore: la risposta
/// corre mentre la persona scrive.
export function prefetchSettings(load: () => Promise<SettingEntry[]> = settings): void {
  cached = null;
  const current = fetchSettings(load);
  reading = current;
  current.then(
    (entries) => {
      if (reading !== current) return;
      cached = entries;
      reading = null;
    },
    () => {
      if (reading === current) reading = null;
    },
  );
}

/// Dimentica l'elenco letto (chiusura o test).
export function forgetSettings(): void {
  cached = null;
  reading = null;
}

/// Legge le impostazioni (dalla cache se già arrivate, altrimenti dalla porta).
export async function loadSettings(load?: () => Promise<SettingEntry[]>): Promise<SettingEntry[]> {
  if (load) return fetchSettings(load);
  if (cached !== null) return cached;
  if (reading !== null) return reading;
  const current = fetchSettings(settings);
  reading = current;
  try {
    const entries = await current;
    if (reading === current) {
      cached = entries;
      reading = null;
    }
    return entries;
  } catch (error) {
    if (reading === current) reading = null;
    throw error;
  }
}

/// Aggiorna una voce nella cache dopo una scrittura riuscita sul posto.
function updateCached(updated: SettingEntry): void {
  if (!cached) return;
  cached = cached.map((entry) => (entry.spec.key === updated.spec.key ? updated : entry));
}

/// Le voci che somigliano alla domanda, col motore del lanciatore (`filterByText`)
/// normalizzato senza diacritici: prima quelle la cui etichetta comincia con la
/// domanda, poi le altre che contengono ogni parola in etichetta, descrizione,
/// chiave, gruppo o opzioni.
export function searchSettings(entries: readonly SettingEntry[], query: string, limit?: number): SettingEntry[] {
  const normalized = normalizeSearch(query).trim();
  if (normalized === "") return limit === undefined ? [...entries] : entries.slice(0, limit);
  const found = filterByText(entries, normalized, (entry) => searchText(entry), true);
  return limit === undefined ? found : found.slice(0, limit);
}

/// Una riga di impostazione pronta per l'elenco.
export function settingRow(entry: SettingEntry): SettingRow {
  return { kind: "setting", key: `s:${entry.spec.key}`, entry };
}

/// Le impostazioni da mostrare in «Tutto» quando la persona ha scritto almeno
/// due caratteri: poche voci, dopo file e comandi.
export async function settingsForAll(query: string, load?: () => Promise<SettingEntry[]>): Promise<SettingRow[]> {
  const written = query.trim();
  if (written.length < 2) return [];
  const entries = await loadSettings(load).catch((): SettingEntry[] => []);
  return searchSettings(entries, written, ALL_SETTINGS_LIMIT).map(settingRow);
}

/// Il testo leggibile del valore attuale di una voce.
export function settingValueText(entry: SettingEntry): string {
  const kind = entry.spec.kind;
  if (kind.kind === "toggle") return t(Boolean(entry.value) ? "finestra.launcher.setting.on" : "finestra.launcher.setting.off");
  if (kind.kind === "choice") {
    const shown = shownChoice(entry);
    const option = kind.options.find((candidate) => candidate.value === shown);
    return option ? optionLabel(option) : shown;
  }
  return show(entry.value);
}

/// Il quadro dell'anteprima per una voce di impostazione.
export function settingCard(entry: SettingEntry): PreviewCard {
  const group = entry.spec.group || t("settings.group.other");
  const value = settingValueText(entry);
  const facts: PreviewFact[] = [
    { icon: "settings", parts: [t("finestra.launcher.setting.where", { group })] },
  ];
  if (value !== "") facts.push({ icon: "eye", parts: [t("finestra.launcher.setting.now", { value })] });
  if (entry.spec.kind.kind === "toggle") {
    const chord = readBinding("Mod-Enter");
    if (chord) {
      const sentence = t("finestra.launcher.preview.setting_toggle", { key: "\uE000" });
      const [before = "", ...rest] = sentence.split("\uE000");
      facts.push({ icon: "keyboard", parts: rest.length === 0 ? [sentence] : [before, { key: chord }, rest.join("")] });
    }
  }
  return {
    // Col valore: la scheda si ridisegna quando l'interruttore cambia sul posto.
    key: `s:${entry.spec.key}\u0000${value}`,
    icon: "settings",
    title: entry.spec.label,
    text: entry.spec.description,
    facts,
  };
}

/// Motivo del blocco da criterio, se la voce non si può cambiare.
export function policyLockReason(entry: SettingEntry, custom?: (entry: SettingEntry) => string | null): string | null {
  const fromCustom = custom?.(entry);
  if (fromCustom) return fromCustom;
  const locked = (entry as MaybeLockedEntry).locked;
  if (typeof locked === "string" && locked.trim() !== "") return locked;
  if (locked === true) return t("finestra.launcher.setting.locked");
  return null;
}

/// Attiva una riga di impostazione:
/// - `Ctrl↵` (`way === "split"`) su un interruttore: lo commuta sul posto senza
///   aprire la pagina delle Impostazioni; se bloccato o se la scrittura fallisce
///   lascia il valore com'era e restituisce il motivo;
/// - `↵`, o `Ctrl↵` su qualunque voce che non sia un interruttore: apre la
///   pagina delle Impostazioni su quella chiave (D6).
export async function activateSetting(
  entry: SettingEntry,
  way: OpenWay,
  deps: SettingDeps = {},
): Promise<SettingOutcome> {
  const open = deps.open ?? showSetting;
  if (way !== "split" || entry.spec.kind.kind !== "toggle") {
    open(entry.spec.key);
    return { kind: "opened" };
  }
  const locked = policyLockReason(entry, deps.lockReason);
  if (locked !== null) return { kind: "blocked", reason: locked };
  const key = entry.spec.key;
  const write = deps.write ?? ((k: string, value: boolean) => api.setSetting(k, value));
  // Una voce del vault si scrive nel vault in cui la si è commutata: `setSetting`
  // scrive in quello aperto quando arriva.
  const ofVault = entry.spec.scope === "vault";
  const visit = vaultVisit();
  const slotKey = ofVault ? `${visit ?? ""}\n${key}` : key;
  const existing = inFlightToggles.get(slotKey);
  const slot: InFlightToggle = existing ?? { pending: 0 };
  if (!existing) inFlightToggles.set(slotKey, slot);
  slot.pending += 1;
  return toggleQueue.enqueue(async (): Promise<SettingOutcome> => {
    try {
      if (ofVault && (visit === null || visit !== vaultVisit())) {
        return { kind: "failed", reason: t("settings.draft.vault_closed") };
      }
      const current = slot.last ?? Boolean(entry.value);
      const next = !current;
      try {
        await write(key, next);
      } catch (error) {
        return { kind: "failed", reason: errorText(error) };
      }
      slot.last = next;
      const updated: SettingEntry = { ...entry, value: next, source: entry.spec.scope };
      if (!ofVault || visit === vaultVisit()) updateCached(updated);
      return {
        kind: "toggled",
        entry: updated,
        label: t(next ? "finestra.launcher.setting.on" : "finestra.launcher.setting.off"),
      };
    } finally {
      slot.pending -= 1;
      if (slot.pending === 0 && inFlightToggles.get(slotKey) === slot) inFlightToggles.delete(slotKey);
    }
  });
}
