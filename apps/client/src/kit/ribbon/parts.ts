// I contratti della barra a schede che chi la monta legge o riempie: lo stato
// di un comando, le frasi della barra, le voci del tasto destro, un controllo
// montato e i pezzi con cui si disegnano le specie di controllo proprie.
// `ribbon.ts` li monta e li riesporta.
import type { Lifetime } from "../../ui/lifetime";
import type { ExtraControl, Params, RibbonGroup } from "./types";

/// Lo stato di un comando del catalogo: se c'è, è servito.
export interface RibbonCommandState {
  readonly id: string;
  readonly enabled: boolean;
  readonly reason?: string | null;
}

/// Le frasi della barra stessa, nella lingua di chi la monta.
export interface RibbonStrings {
  /// Il nome della fila delle schede.
  label(): string;
  collapse(): string;
  expand(): string;
  /// Il suggerimento di un controllo spento.
  unavailable(label: string, reason: string): string;
  /// Un menu senza voci servite.
  empty(): string;
  /// Il nome della mini-barra.
  mini(): string;
  /// Il nome della fila dei pulsanti accanto alle schede (`quick`).
  quick?(): string;
}

/// Una voce del menu del tasto destro, con la forma del menu dell'editor
/// (`SurfaceMenuItem`).
export interface RibbonMenuItem {
  readonly id: string;
  readonly label: string;
  readonly icon?: string;
  readonly enabled?: boolean;
  readonly description?: string;
  readonly checked?: boolean;
  readonly items?: readonly RibbonMenuItem[];
  readonly run?: () => void;
}

/// Un controllo montato.
export interface RibbonItem<V, C, K extends string> {
  readonly control: C;
  readonly group: RibbonGroup<C, K>;
  readonly wrap: HTMLElement;
  /// Visibile adesso.
  shown: boolean;
  update(view: V): void;
  /// Ciò che fa la sua lettera.
  activate(): void;
  relabel(): void;
}

/// I pezzi della barra con cui chi la monta disegna le sue specie di
/// controllo (`RibbonOptions.extra`).
export interface RibbonParts<V, K extends string> {
  readonly life: Lifetime;
  /// La classe `name` col prefisso della barra.
  cls(name: string): string;
  /// Un id nuovo col prefisso della barra.
  id(): string;
  t(key: K): string;
  wrap(control: ExtraControl<V, K>): HTMLElement;
  button(control: ExtraControl<V, K>, label: () => string, onPress: (button: HTMLButtonElement) => void): HTMLButtonElement;
  chevron(): Element;
  /// Spento con la ragione del catalogo nel suggerimento, o acceso.
  availability(el: HTMLElement, id: string, label: string): void;
  /// Un nome da riscrivere quando cambia la lingua.
  relabel(name: () => void): void;
  /// Dà il comando `id`.
  give(id: string, params: Params | null | undefined): void;
  view(): V;
  closePopover(): void;
  /// Apre `content` in un riquadro sotto `anchor`; `local` si chiude con lui.
  showPopover(anchor: HTMLElement, content: HTMLElement, label: string, local: Lifetime, className?: string): void;
  /// Le frecce fra le caselle di una griglia di `columns` colonne.
  gridKeys(lifetime: Lifetime, container: HTMLElement, cells: readonly HTMLButtonElement[], columns: number): void;
}
