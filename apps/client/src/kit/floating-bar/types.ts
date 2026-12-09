// Contratti tipati pubblici e elenco congelato `FB_DATA_ATTRS` del motore
// condiviso della barra fluttuante (`PLAN-ui/src/fub-barre.js`, `svg-barra.css`, T1).

import type { FreeStageBounds } from "./collision";

export type EditorBarKey =
  | "svg-full"
  | "svg-simple"
  | "docx"
  | "xlsx"
  | "pdf"
  | "exv"
  | "canvas";

export type EditorFavKey = "svg" | "docx" | "xlsx" | "pdf" | "exv" | "canvas";
export type DockSide = "sinistra" | "destra" | "basso";
export type BoxView = "tiles" | "rows" | "icons" | "folder";
export type BoxSizeMode = "auto" | "open" | "fold";
export type BoxWidth = "fit" | number;
export type LibraryMode = "cats" | "all" | "other";
export type LibraryFilter = "all" | "bar" | "lib" | "fav";

export interface FloatingBarItem {
  readonly id: string;
  readonly group: "tool" | "fmt" | "act" | "hist" | string;
  readonly label: string;
  readonly short?: string;
  readonly fullLabel?: string;
  readonly key?: string;
  readonly icon: string;
  readonly on?: boolean;
  readonly disabled?: boolean;
  readonly disabledReason?: string;
  readonly isAction?: boolean;
  readonly opensPop?: boolean;
  readonly val?: string;
  readonly hasColor?: boolean;
  readonly color?: string;
  readonly customHtml?: string;
  readonly cssVars?: Readonly<Record<string, string>>;
  readonly isFs?: boolean;
  readonly fsHtml?: string;
  readonly run: (anchor: HTMLElement) => void;
}

export interface FloatingBarBoxConfig {
  id: string;
  w: BoxWidth;
  size: BoxSizeMode;
  view: BoxView | null;
  order: string[] | null;
  extra: string[];
}

export interface FloatingBarTabConfig {
  id: string;
  name: string;
  icon: string;
  boxes: FloatingBarBoxConfig[];
  readonly ctx?: boolean;
}

export interface FloatingBarModule {
  readonly id: string;
  readonly title: string;
  readonly shortTitle?: string;
  readonly icon: string;
  readonly defaultView: Exclude<BoxView, "folder">;
  readonly defaultItems: readonly string[];
}

export interface FloatingBarDockStyleSpec {
  readonly swatchKind: "dot" | "swatch" | "dual" | "pair";
  readonly html: string;
  readonly fallbackHtml?: string;
  readonly fallbackCls?: string;
  readonly vars?: Readonly<Record<string, string>>;
  readonly label: string;
  readonly shortLabel?: string;
  readonly tip?: string;
  readonly disabled?: boolean;
  readonly run: (anchor: HTMLElement) => void;
}

export interface FloatingBarUtilSpec {
  readonly html: string;
  readonly vars?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

export interface FloatingBarInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface FloatingBarAdapter {
  readonly key: EditorBarKey;
  readonly favKey?: EditorFavKey;
  readonly groupKey?: string;
  readonly el: HTMLElement;
  readonly bar: HTMLElement;
  readonly ribAfter: HTMLElement;
  readonly dock: HTMLElement | null;
  readonly stage: HTMLElement;
  readonly popHost?: HTMLElement | null;
  readonly defaults: readonly string[];
  readonly keepFocus?: boolean;
  readonly bottomClearancePx?: number;
  readonly custTabs: readonly (readonly [string, string])[];
  active(): boolean;
  modules(): readonly FloatingBarModule[];
  defaultTabs(): readonly FloatingBarTabConfig[];
  ctxTabs?(): readonly FloatingBarTabConfig[];
  normId?(id: string): string;
  resolve(id: string, iconSize?: number): FloatingBarItem | null;
  catalog(): readonly FloatingBarItem[];
  utilHtml?(): FloatingBarUtilSpec | string;
  onUtil?(actionKey: string, anchor: HTMLElement): void;
  dockStyle?(): FloatingBarDockStyleSpec | null;
  extraExclusions?(): readonly HTMLElement[];
  onLayoutChange?(insets: FloatingBarInsets): void;
  onAfterRun?(itemId: string): void;
}

export interface FloatingBarUndoSnapshot {
  readonly pinned: boolean;
  readonly ribLabels: boolean;
  readonly favOn: boolean;
  readonly favLabels: boolean;
  readonly items: readonly string[];
  readonly tabs: readonly FloatingBarTabConfig[];
  readonly openTab: string | null;
  readonly lastTab: string | null;
  readonly seq: number;
}

export interface FloatingBarStoreState {
  readonly key: EditorBarKey;
  readonly favKey: EditorFavKey;
  readonly defaults: readonly string[];
  favOn: boolean;
  favLabels: boolean;
  ribLabels: boolean;
  pinned: boolean;
  items: string[];
  tabs: FloatingBarTabConfig[];
  openTab: string | null;
  lastTab: string | null;
  seq: number;
  revision: number;
  custMode: "fav" | "tabs";
  custTabId: string | null;
  custGroup: string;
  custQuery: string;
}

export interface FloatingBarStoragePort {
  read<T>(key: string): Promise<T | null> | T | null;
  write(key: string, value: unknown): Promise<void> | void;
  remove?(key: string): Promise<void> | void;
}

export type FavMutationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "limit" | "duplicate" | "missing" };

export type TabMutationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "last-tab" | "missing" };

export interface FloatingBarController {
  readonly key: EditorBarKey;
  readonly favKey: EditorFavKey;
  readonly state: FloatingBarStoreState;
  sync(): void;
  getFreeBounds(): FreeStageBounds;
  openTab(tabId: string | null): void;
  closeRib(instant?: boolean): void;
  closeMore(instant?: boolean): void;
  openLibrary(customize?: boolean, focusSearch?: boolean): void;
  closeLibrary(instant?: boolean): void;
  setCustomizing(on: boolean): void;
  setPinned(pinned: boolean): void;
  setRibLabels(on: boolean): void;
  setFavOn(on: boolean): void;
  setFavLabels(on: boolean): void;
  addFav(id: string): FavMutationResult;
  removeFav(id: string): FavMutationResult;
  undo(): boolean;
  resetDefaults(): void;
  destroy(): void;
}

/**
 * Elenco congelato di tutti gli attributi `data-*` vestiti da `svg-barra.css`
 * e scritti dal motore `floating-bar` / adattatori (`PLAN.md` T1).
 * Mantenuto esportato così `anatomia.test.ts` verifica che nessun attributo
 * vestito dalla pelle resti orfano.
 */
export const FB_DATA_ATTRS = Object.freeze([
  "data-v61",
  "data-v64",
  "data-fb",
  "data-fb-pinned",
  "data-fb-rib-labels",
  "data-fb-customizing",
  "data-fb-lib",
  "data-fb-lib-narrow",
  "data-favbar",
  "data-fav-labels",
  "data-side",
  "data-density",
  "data-boxes",
  "data-view",
  "data-eff-view",
  "data-folded",
  "data-auto-fold",
  "data-sizing",
  "data-sq",
  "data-stack",
  "data-open",
  "data-active",
  "data-has-active",
  "data-ctx",
  "data-pinned",
  "data-pinned-dot",
  "data-quiet",
  "data-compact",
  "data-svb-compact",
  "data-svb-slim",
  "data-svb-drag",
  "data-svb-dragging",
  "data-dragging",
  "data-drop",
  "data-axis",
  "data-w",
  "data-deck-n",
  "data-nocol",
  "data-none",
  "data-on-bar",
  "data-kb",
  "data-tone",
  "data-disabled",
  "data-has-arrow",
  "data-has-val",
  "data-sep",
  "data-v64-pop",
  "data-v64-sep",
  "data-v64-src",
  "data-fb7-swatch",
  "data-ro",
  "data-broken",
  "data-mode",
  "data-pdv",
  "data-svv",
  "data-exv-b",
  "data-lv-cam",
  "data-pn",
] as const);

export type FbDataAttr = (typeof FB_DATA_ATTRS)[number];
