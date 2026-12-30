// Stato condiviso di una singola vista PDF e piccolo bus sincrono fra i suoi pezzi (T5).
import type { Lifetime, Teardown } from "../../ui/lifetime";
import type { PdfAnnotationSession } from "./annotation-session";
import type { PdfDoc, PdfTileHandle, PdfTileNight } from "./doc";
import type { PdfAnchor, PdfLayout, PdfZoomFit } from "./layout";

export type PdfModeId = "view" | "edit";

export interface PdfTone {
  readonly night: PdfTileNight | null;
  readonly key: string;
}

export interface PdfTileRec {
  readonly gen: string;
  readonly c: number;
  readonly r: number;
  el: HTMLCanvasElement | null;
  handle: PdfTileHandle | null;
}

export interface PdfPageRec {
  readonly i: number;
  readonly el: HTMLDivElement;
  readonly base: HTMLCanvasElement;
  readonly tbox: HTMLDivElement;
  readonly marks: HTMLDivElement;
  readonly pt: HTMLDivElement;
  backdrop: HTMLImageElement | null;
  txt: HTMLDivElement | null;
  hi: SVGSVGElement | null;
  ann: SVGSVGElement | null;
  bkey: string;
  bwant: string;
  breq: PdfTileHandle | null;
  tiles: Map<string, PdfTileRec>;
  want: Set<string>;
  gen: string;
  tr: readonly [number, number, number, number] | null;
  px: number;
  pose: string;
  dead: boolean;
  /// I segni sono cambiati mentre la pagina era da parte: si ridisegnano quando torna.
  stale: boolean;
}

export interface PdfViewEventMap {
  page: number;
  zoom: number;
  layout: PdfLayout;
  tone: PdfTone;
  mode: PdfModeId;
  ann: number | null;
  /// I segni di una pagina sono appena stati ridisegnati.
  marks: PdfPageRec;
  zoompop: HTMLElement;
  state: PdfDoc["state"];
  /// La lingua è cambiata: ogni parte riscrive le parole che ha già in vista.
  words: null;
}

export type PdfViewEvent = keyof PdfViewEventMap;

export interface PdfViewElements {
  readonly root: HTMLDivElement;
  readonly bar: HTMLDivElement;
  readonly body: HTMLDivElement;
  readonly thumbs: HTMLDivElement;
  readonly tsc: HTMLDivElement;
  readonly tsp: HTMLDivElement;
  readonly stage: HTMLDivElement;
  readonly scroll: HTMLDivElement;
  readonly space: HTMLDivElement;
  readonly live: HTMLCanvasElement;
  readonly hbar: HTMLDivElement;
  readonly stateEl: HTMLDivElement;
  readonly pgIn: HTMLInputElement;
  readonly pgTotal: HTMLSpanElement;
  readonly findIn: HTMLInputElement;
  readonly hitsEl: HTMLSpanElement;
  readonly zoomBtn: HTMLButtonElement;
}

export interface PdfViewState {
  readonly title: string;
  readonly documentId: string;
  doc: PdfDoc;
  readonly els: PdfViewElements;
  readonly annotations: PdfAnnotationSession | null;
  readonly openExternal: (() => void) | null;
  readonly retry: () => void;
  mode: PdfModeId;
  fit: PdfZoomFit;
  requestedZoom: number;
  zoom: number;
  layout: PdfLayout;
  cw: number;
  ch: number;
  dpr: number;
  q: number;
  cur: number;
  on: boolean;
  laid: boolean;
  keep: PdfAnchor | null;
  zooming: boolean;
  tone: PdfTone;
  readonly pages: Map<number, PdfPageRec>;
  readonly parked: Map<number, PdfPageRec>;
  onEvent<K extends PdfViewEvent>(event: K, listener: (payload: PdfViewEventMap[K]) => void): Teardown;
  emit<K extends PdfViewEvent>(event: K, payload: PdfViewEventMap[K]): void;
}

export type PdfViewWire = (state: PdfViewState, life: Lifetime) => void;

export const DEFAULT_TONE: PdfTone = { night: null, key: "g" };

export const EMPTY_LAYOUT: PdfLayout = {
  zoom: 1,
  pages: [],
  totalHeight: 0,
  maxPageWidth: 0,
  columnWidth: 0,
};

export function createViewBus(): Pick<PdfViewState, "onEvent" | "emit"> {
  const listeners = new Map<PdfViewEvent, Set<(payload: never) => void>>();
  return {
    onEvent<K extends PdfViewEvent>(event: K, listener: (payload: PdfViewEventMap[K]) => void): Teardown {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener as (payload: never) => void);
      return () => {
        set?.delete(listener as (payload: never) => void);
      };
    },
    emit<K extends PdfViewEvent>(event: K, payload: PdfViewEventMap[K]): void {
      const set = listeners.get(event);
      if (!set) return;
      for (const listener of [...set]) {
        (listener as (p: PdfViewEventMap[K]) => void)(payload);
      }
    },
  };
}
