// La mappa delle impostazioni (`piano/cornice-impostazioni`, T1):
// decide in quale pagina e sezione sta ciascuna voce e con quale controllo
// si disegna. Lo schema (tipo, default, limiti, testi) resta nell'host.
import type { Key } from "../i18n/strings";
import { SETTINGS_PAGES } from "./settings-layout-pagine";

export { SETTINGS_PAGES };

export type ItemForm =
  | "cards"
  | "segmented"
  | "pick"
  | "switch"
  | "step"
  | "number"
  | "hue"
  | "text"
  | "list"
  | "theme"
  | "snippets"
  | "action";

export interface LayoutItem {
  readonly key: string;
  readonly form: ItemForm;
  readonly art?: string;
  readonly face?: string;
  readonly w?: number;
  readonly hl?: string;
  readonly live?: boolean;
  readonly dep?: readonly [string, unknown];
  readonly unit?: string;
  readonly scale?: number;
  readonly step?: number;
  readonly num?: boolean;
  readonly mono?: boolean;
  readonly short?: boolean;
  readonly stack?: boolean;
  readonly order?: boolean;
  readonly scene?: string;
  readonly cam?: string;
  readonly ends?: readonly [string, string];
  readonly glyph?: string;
  readonly ex?: readonly [string, string];
  /// Che cosa si ottiene con la voce spenta, se non è il testo scritto.
  readonly exOff?: string;
  /// La scena del foglio si volta in Sorgente per questa voce.
  readonly src?: boolean;
  /// La voce ha «Riproduci» nell'anteprima.
  readonly play?: boolean;
  /// Vale dal prossimo avvio.
  readonly restart?: boolean;
  readonly attende?: string;
  readonly command?: string;
}

export interface LayoutSection {
  readonly id: string;
  readonly title?: Key;
  readonly hint?: Key;
  readonly lay?: "togs" | "bare";
  readonly custom?: string;
  readonly component?: string;
  readonly items: readonly LayoutItem[];
}

export type SettingsGroupId = "tema" | "scrittura" | "vault" | "app";

export interface LayoutPage {
  readonly id: string;
  readonly group: SettingsGroupId;
  readonly title: Key;
  readonly icon: string;
  readonly lead?: Key;
  readonly scene?: string;
  readonly strip?: boolean;
  readonly custom?: string;
  readonly sections: readonly LayoutSection[];
}

export interface SettingsGroupDef {
  readonly id: SettingsGroupId;
  readonly title: Key;
  readonly pages: readonly string[];
}

export const SETTINGS_GROUPS: readonly SettingsGroupDef[] = [
  { id: "tema", title: "settings.group.tema", pages: ["temi", "colore", "testo", "spazio"] },
  { id: "scrittura", title: "settings.group.scrittura", pages: ["editor", "scrivi", "scorciatoie"] },
  { id: "vault", title: "settings.group.vault", pages: ["file", "copie", "componenti"] },
  { id: "app", title: "settings.group.app", pages: ["generali", "vault", "finestra", "avanzate", "info"] },
];

/// Chiavi dell'host che deliberatamente non stanno nella mappa, col motivo.
export const UNPLACED: Readonly<Record<string, string>> = {
  "chrome.formatbar.visible": "Sostituita da editor.toolbar (compatta/completa/nascosta); tenuta per compatibilità.",
  "chrome.rail.order": "L'ordine della barra laterale si cambia trascinando le icone direttamente sulla barra.",
  "chrome.rail.hidden": "La visibilità delle icone sulla barra laterale si gestisce dal menu contestuale della barra.",
  "draw.workspace": "Scelto dal pulsante nella testata del disegno, non dalle impostazioni.",
};

export interface SettingPlace {
  readonly page: LayoutPage;
  readonly section: LayoutSection;
  readonly item: LayoutItem;
}

let indexCache: Map<string, SettingPlace> | null = null;

function index(): Map<string, SettingPlace> {
  if (!indexCache) {
    indexCache = new Map();
    for (const page of SETTINGS_PAGES) {
      for (const section of page.sections) {
        for (const item of section.items) {
          indexCache.set(item.key, { page, section, item });
        }
      }
    }
  }
  return indexCache;
}

export function placeOf(key: string): SettingPlace | undefined {
  return index().get(key);
}

export function pageOf(key: string): LayoutPage | undefined {
  return index().get(key)?.page;
}

/// Dove cade una chiave del core che la mappa non nomina esplicitamente,
/// secondo il gruppo dichiarato dall'host.
export function fallbackPage(key: string, group: string): string {
  const g = group.toLowerCase();
  if (g.includes("appearance")) {
    if (
      key.includes("font") ||
      key.includes("body") ||
      key.includes("line-height") ||
      key.includes("measure")
    ) {
      return "testo";
    }
    if (
      key.includes("density") ||
      key.includes("bars") ||
      key.includes("motion") ||
      key.includes("compact")
    ) {
      return "spazio";
    }
    return "colore";
  }
  if (g.includes("chrome") || g.includes("panes")) return "finestra";
  if (g.includes("editor") || key.startsWith("editor.")) return "editor";
  if (g.includes("files") || g.includes("viewer") || g.includes("properties") || key.startsWith("files.")) return "file";
  if (g.includes("sync") || g.includes("backup") || g.includes("version")) return "copie";
  if (g.includes("privacy") || g.includes("profile") || g.includes("locale")) return "generali";
  if (g.includes("component") || g.includes("disegn") || key.startsWith("draw.") || key.startsWith("canvas.")) {
    return "componenti";
  }
  if (
    g.includes("publish") ||
    g.includes("live") ||
    g.includes("diagnostic") ||
    g.includes("develop") ||
    g.includes("external")
  ) {
    return "avanzate";
  }
  return "avanzate";
}
