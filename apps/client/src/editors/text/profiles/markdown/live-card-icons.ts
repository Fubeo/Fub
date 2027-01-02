// Le figure delle schede vive (`live-cards.ts`): l'icona di ogni specie, quelle
// che il set non ha, e i nodi della testata.
import type { CardKind } from "../../../core/cards/contract";
import { icon as iconMarkup, registerIcon } from "../../../../ui/icons";

/// L'icona della testata per ogni specie: le figure del set.
export const KIND_ICON: Readonly<Record<CardKind, string>> = {
  note: "notes",
  document: "format-word",
  sheet: "format-sheet",
  pdf: "book",
  image: "image",
  web: "prop-url",
  craft: "format-drawing",
  file: "archive",
  drawing: "format-drawing",
  canvas: "dashboard",
};

/// Le figure che il set non ha: «Apri» (come quella della trasclusione) e «A tutta pagina».
const ICONS: Readonly<Record<string, readonly string[]>> = {
  "live-card-open": ["M13.5 4.5h6v6", "M19.5 4.5 12 12", "M17.25 14.25v4.5a1.5 1.5 0 0 1-1.5 1.5h-10.5a1.5 1.5 0 0 1-1.5-1.5v-10.5a1.5 1.5 0 0 1 1.5-1.5h4.5"],
  "live-card-full": ["M14.25 4.5h5.25v5.25", "M19.5 4.5 13.5 10.5", "M9.75 19.5H4.5v-5.25", "M4.5 19.5l6-6"],
  // «Estrai» (T49): la citazione del prototipo, il filo e le righe.
  "live-card-extract": ["M5 5v14", "M9 8h10M9 12h10M9 16h6"],
};

/// Registra le figure che il set non ha ancora, una volta per tutte.
export function liveCardIcons(): void {
  for (const [name, paths] of Object.entries(ICONS)) if (iconMarkup(name) === "") registerIcon(name, paths);
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/// Un'icona del set come nodo; nessun nodo se il set non ce l'ha.
export function iconNode(name: string): Element | null {
  const markup = iconMarkup(name);
  if (markup === "") return null;
  const template = document.createElement("template");
  template.innerHTML = markup;
  return template.content.firstElementChild;
}
