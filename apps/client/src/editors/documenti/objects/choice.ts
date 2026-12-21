// Gli oggetti scelti (T26). La scelta è la selezione del riquadro: il primo oggetto è selezionato come un
// carattere, gli altri vanno insieme (`pane.also`). Così i comandi, la barra e gli altri riquadri non hanno
// niente da imparare; qui si tiene solo che cosa sono gli oggetti, chiesto al motore quando cambia qualcosa.
import type { DxChosen, DxPartContext } from "../context";
import type { DocObject, DocPos, DocSelection } from "../engine/protocol";
import type { Frame } from "./frame";

/** Quanto è lungo un oggetto nel testo del motore, al più: un carattere di tre byte. */
export const OBJECT_LEN = 3;

export const posKey = (pos: DocPos): string => JSON.stringify([pos.story, pos.path, pos.off]);

/** Gli oggetti che seguono la mano: quelli nella riga li sposta il testo. */
export const floats = (object: DocObject): boolean => object.movable && object.wrap !== "inline";

/** Dove comincerebbe l'oggetto scelto da `selection`, o `null` se è certo testo. */
export function objectStart(selection: DocSelection | null): DocPos | null {
  if (!selection) return null;
  const { anchor, focus } = selection;
  if (JSON.stringify([anchor.story, anchor.path]) !== JSON.stringify([focus.story, focus.path])) return null;
  const length = Math.abs(anchor.off - focus.off);
  if (length === 0 || length > OBJECT_LEN) return null;
  return anchor.off < focus.off ? anchor : focus;
}

/** Dal fondo alla cima: togliere uno non sposta quelli ancora da togliere. */
export function fromLast(objects: readonly DocObject[]): DocObject[] {
  const compare = (a: DocPos, b: DocPos): number => {
    const story = JSON.stringify(a.story).localeCompare(JSON.stringify(b.story));
    if (story !== 0) return story;
    for (let i = 0; i < Math.max(a.path.length, b.path.length); i++) {
      const step = (a.path[i] ?? -1) - (b.path[i] ?? -1);
      if (step !== 0) return step;
    }
    return a.off - b.off;
  };
  return [...objects].sort((a, b) => compare(b.pos, a.pos));
}

export interface Choice {
  objects(): readonly DocObject[];
  has(object: DocObject): boolean;
  /** Se la scelta viene dalla tastiera che allarga la selezione: Maiusc e le frecce restano del testo. */
  extending(): boolean;
  choose(objects: readonly DocObject[]): void;
  /** Aggiunge un oggetto a quelli scelti, o lo toglie. */
  toggle(object: DocObject): void;
  /** Lascia gli oggetti, col cursore subito dopo il primo. */
  release(): void;
  /** Richiede gli oggetti scelti: il documento o la selezione sono cambiati. */
  refresh(force?: boolean): void;
  dispose(): void;
}

export function createChoice(ctx: DxPartContext, frame: Frame, changed: () => void): Choice {
  let chosen: readonly DocObject[] = [];
  let extending = false;
  let known = "";
  let race = 0;
  let queued = false;
  let forced = false;
  let dead = false;

  const key = (): string => JSON.stringify([ctx.pane.selection(), ctx.pane.also()]);
  const adopt = (objects: readonly DocObject[]): void => {
    chosen = objects;
    frame.show(objects);
    const first = objects[0];
    const was = ctx.state.get().chosen;
    const next: DxChosen | null = first ? { kind: first.kind, wrap: first.wrap, drawing: first.svg !== null, count: objects.length } : null;
    // Lo stesso oggetto richiesto di nuovo non è un cambiamento: il vassoio non si ridisegna.
    const same = was === next || (was !== null && next !== null && was.kind === next.kind && was.wrap === next.wrap && was.drawing === next.drawing && was.count === next.count);
    ctx.state.set({ selectedObject: first ? posKey(first.pos) : null, ...(same ? {} : { chosen: next }) });
    changed();
  };
  const drop = (): void => {
    extending = false;
    if (chosen.length > 0) adopt([]);
  };
  const usable = (): boolean => {
    const { mode, tool } = ctx.state.get();
    return mode !== "lettura" && (tool === null || tool === "riquadro");
  };

  const ask = async (): Promise<void> => {
    queued = false;
    if (dead) return;
    const now = key();
    if (now === known && !forced) return;
    known = now;
    forced = false;
    const mine = ++race;
    const start = usable() ? objectStart(ctx.pane.selection()) : null;
    if (!start) return drop();
    try {
      const { objects } = await ctx.doc.objects({ pos: [start, ...ctx.pane.also()] });
      if (mine !== race || dead) return;
      if (!objects[0]) return drop();
      if (chosen.length === 0) extending = true;
      adopt(objects.filter((object): object is DocObject => object !== null));
    } catch {
      // Il documento si chiude o il motore riparte: alla riapertura si richiede.
      if (mine === race && !dead) drop();
    }
  };

  const choose = (objects: readonly DocObject[]): void => {
    // Il principale è uno che si muove, se c'è: le frecce e la mano vanno con lui.
    const lead = objects.find(floats) ?? objects[0];
    if (!lead) return;
    const all = [lead, ...objects.filter((object) => object !== lead)];
    race += 1;
    extending = false;
    ctx.layers.ime.focus({ preventScroll: true });
    adopt(all);
    ctx.pane.setSelection({ anchor: lead.pos, focus: { ...lead.pos, off: lead.pos.off + OBJECT_LEN } }, all.slice(1).map((object) => object.pos));
    known = key();
    forced = false;
    // Il cursore nuovo può rispondere dopo la chiusura: niente da dire.
    void ctx.doc.caret().catch(() => {});
  };
  const has = (object: DocObject): boolean => chosen.some((one) => posKey(one.pos) === posKey(object.pos));
  const release = (): void => {
    const lead = chosen[0];
    if (!lead) return;
    race += 1;
    const selection = ctx.pane.selection();
    const end = { ...lead.pos, off: selection ? Math.max(selection.anchor.off, selection.focus.off) : lead.pos.off + OBJECT_LEN };
    drop();
    ctx.pane.setSelection({ anchor: end, focus: end });
    known = key();
    void ctx.doc.caret().catch(() => {});
  };

  return {
    objects: () => chosen,
    has,
    extending: () => extending,
    choose,
    toggle(object) {
      const rest = chosen.filter((one) => posKey(one.pos) !== posKey(object.pos));
      // Una formula è testo: si sceglie da sola.
      if (object.kind === "equation" || chosen.some((one) => one.kind === "equation")) return choose([object]);
      if (rest.length === chosen.length) return choose([...chosen, object]);
      if (rest.length > 0) choose(rest);
      else release();
    },
    release,
    refresh(force = false) {
      forced ||= force;
      if (queued) return;
      queued = true;
      // Un comando avvisa prima del documento e poi della selezione nuova: si chiede una volta, dopo.
      queueMicrotask(() => void ask());
    },
    dispose() {
      dead = true;
    },
  };
}
