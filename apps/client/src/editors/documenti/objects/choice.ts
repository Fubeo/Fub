// Gli oggetti scelti (T26). La scelta è la selezione del riquadro: il primo oggetto è selezionato come un
// carattere, gli altri vanno insieme (`pane.also`). Così i comandi, la barra e gli altri riquadri non hanno
// niente da imparare; qui si tiene solo che cosa sono gli oggetti, chiesto al motore quando cambia qualcosa.
import type { DxChosen, DxPartContext, DxSought } from "../context";
import type { DocObject, DocPos, DocSelection, DocWrap } from "../engine/protocol";
import { after, chosenObjects, OBJECT_LEN, objectStart, posKey } from "../object-at";
import type { Frame } from "./frame";
import type { KnownObjects, Pick } from "./pick";

/** Gli oggetti che seguono la mano: quelli nella riga li sposta il testo. */
export const floats = (object: DocObject): boolean => object.movable && object.wrap !== "inline";

/** Il testo gira attorno solo a ciò che sta nel corpo: altrove (una nota, un'intestazione, una casella) un oggetto resta nella riga. */
export const wrapsHere = (to: DocWrap, places: readonly DocPos[]): boolean => to === "inline" || places.every((pos) => pos.story === "body");

/** Ciò che di un oggetto non cambia quando il testo lo sposta. */
const identity = (o: DocObject): string => JSON.stringify([o.kind, o.w, o.h, o.deg, o.flipH, o.flipV, o.wrap, o.textBox, o.hf, o.svg, o.alt, o.ink, o.pos.story]);

/**
 * `object`, letto in `was`, fra quelli che la pagina ha `now`: al suo posto se il documento non è cambiato,
 * altrimenti l'unico uguale. Fra due gemelli, o se non c'è più, `null`: non si indovina.
 */
export function sameObject(object: DocObject, was: KnownObjects | undefined, now: KnownObjects): DocObject | null {
  const id = identity(object);
  const like = (known: KnownObjects): DocObject[] => known.objects.filter((one) => identity(one) === id);
  const here = (known: KnownObjects): DocObject | undefined => like(known).find((one) => posKey(one.pos) === posKey(object.pos));
  const still = here(now);
  if (was && was.revision === now.revision && here(was) && still) return still;
  const found = like(now);
  return found.length === 1 && (!was || like(was).length <= 1) ? found[0]! : null;
}

/** Ognuno una volta sola: due letture di momenti diversi possono dare lo stesso oggetto. */
const distinct = (objects: readonly DocObject[]): DocObject[] => [...new Map(objects.map((object) => [posKey(object.pos), object] as const)).values()];
const sameKey = (a: DocObject, b: DocObject): boolean => posKey(a.pos) === posKey(b.pos);

/** Dal fondo alla cima: togliere uno non sposta quelli ancora da togliere. */
export function fromLast(places: readonly DocPos[]): DocPos[] {
  const compare = (a: DocPos, b: DocPos): number => {
    const story = JSON.stringify(a.story).localeCompare(JSON.stringify(b.story));
    if (story !== 0) return story;
    for (let i = 0; i < Math.max(a.path.length, b.path.length); i++) {
      const step = (a.path[i] ?? -1) - (b.path[i] ?? -1);
      if (step !== 0) return step;
    }
    return a.off - b.off;
  };
  return [...places].sort((a, b) => compare(b, a));
}

export interface Choice {
  objects(): readonly DocObject[];
  has(object: DocObject): boolean;
  /** Se la scelta viene dalla tastiera che allarga la selezione: Maiusc e le frecce restano del testo. */
  extending(): boolean;
  choose(objects: readonly DocObject[]): void;
  /** Sceglie al turno ciò che `find` trova allora, o niente: ciò che si preme dopo trova la scelta fatta. */
  chooseAtTurn(find: () => Promise<readonly DocObject[]>): Promise<void>;
  /** Aggiunge un oggetto a quelli scelti, o lo toglie. */
  toggle(object: DocObject): void;
  /** Una scelta (`chooseAtTurn`) aspetta ancora il suo turno: che cosa prenderà non si sa. */
  pending(): boolean;
  /** Lascia gli oggetti, col cursore subito dopo il primo; con dei comandi in fila, ciò che sarà scelto al turno. */
  release(): void;
  /** Richiede gli oggetti scelti: il documento o la selezione sono cambiati. */
  refresh(force?: boolean): void;
  dispose(): void;
}

export function createChoice(ctx: DxPartContext, frame: Frame, pick: Pick, changed: () => void): Choice {
  let chosen: readonly DocObject[] = [];
  let extending = false;
  let known = "";
  /** La selezione di cui `chosen` dice gli oggetti; vuota se intanto il documento è cambiato. */
  let seen = "";
  let race = 0;
  let queued = false;
  let forced = false;
  let dead = false;
  /** Le scelte messe da qui che aspettano ancora i comandi prima di loro: gli oggetti si richiedono dopo. */
  let placing = 0;

  const key = (selection = ctx.pane.selection(), also = ctx.pane.also()): string =>
    JSON.stringify([selection && [selection.anchor, selection.focus, selection.cells], also]);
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
    if (dead || placing > 0) return;
    const now = key();
    if (now === known && !forced) return;
    known = now;
    forced = false;
    const mine = ++race;
    const start = usable() ? objectStart(ctx.pane.selection()) : null;
    if (!start) {
      seen = now;
      return drop();
    }
    try {
      const objects = await chosenObjects(ctx);
      if (mine !== race || dead) return;
      if (!forced) seen = now;
      if (objects.length === 0) return drop();
      if (chosen.length === 0) extending = true;
      adopt(objects);
    } catch {
      // Il documento si chiude o il motore riparte: alla riapertura si richiede.
      if (mine === race && !dead) drop();
    }
  };

  const refresh = (force = false): void => {
    forced ||= force;
    if (force) seen = "";
    if (queued) return;
    queued = true;
    // Un comando avvisa prima del documento e poi della selezione nuova: si chiede una volta, dopo.
    queueMicrotask(() => void ask());
  };
  /** La selezione che sceglie questi oggetti, il primo come un carattere. */
  const selecting = ([lead, ...rest]: readonly DocObject[]): { selection: DocSelection; also: DocPos[] } => ({
    selection: { anchor: lead!.pos, focus: { ...lead!.pos, off: lead!.pos.off + OBJECT_LEN } },
    also: rest.map((object) => object.pos),
  });
  /** Gli stessi oggetti nel documento di adesso; `null` se anche uno solo non si ritrova con certezza. */
  const again = async (objects: readonly DocObject[], was: ReadonlyMap<number, KnownObjects | undefined>): Promise<readonly DocObject[] | null> => {
    const now = new Map<number, KnownObjects>();
    for (const page of was.keys()) now.set(page, await pick.read(page));
    const found = objects.map((object) => sameObject(object, was.get(object.page), now.get(object.page)!));
    return found.every((object) => object !== null) ? found : null;
  };

  const pagesOf = (objects: readonly DocObject[]) => new Map(objects.map(({ page }) => [page, pick.known(page)] as const));
  /** I posti di questi oggetti valgono adesso: niente in fila, e la pagina letta è quella di ora. */
  const certain = (objects: readonly DocObject[]): boolean =>
    !ctx.doc.busy() && objects.every((object) => {
      const page = pick.known(object.page);
      return page?.fresh === true && page.objects.some((one) => sameKey(one, object));
    });
  /** Il principale è uno che si muove, se c'è: le frecce e la mano vanno con lui. */
  const led = (objects: readonly DocObject[]): readonly DocObject[] => {
    const lead = objects.find(floats) ?? objects[0];
    return lead ? [lead, ...objects.filter((object) => object !== lead)] : [];
  };
  /**
   * La scelta si fa al turno, coi posti di allora: `find` dà gli oggetti, nessuno per lasciarli (il cursore
   * va dopo il principale), `null` se non si ritrovano. Intanto si vede `shown`. `relative`: parte da ciò che è scelto.
   */
  const atTurn = (shown: readonly DocObject[], find: () => Promise<readonly DocObject[] | null>, relative = false): Promise<void> => {
    const mine = ++race;
    extending = false;
    if (shown.length > 0) adopt(shown);
    else drop();
    placing += 1;
    let arrived = false;
    /** Il turno è venuto: se nessuno ha scelto altro, si vede ciò che è scelto davvero. */
    const settle = (found: readonly DocObject[]): void => {
      arrived = true;
      placing -= 1;
      if (mine !== race || dead) return;
      if (found.length > 0) return adopt(found);
      drop();
      refresh(true);
    };
    return ctx.pane.seek(async (): Promise<DxSought | null | undefined> => {
      let found: readonly DocObject[] = [];
      try {
        const all = await find();
        if (!all) return null;
        if (all.length === 0) {
          const [lead] = await chosenObjects(ctx);
          const now = ctx.pane.selection();
          return lead && now ? { selection: after(now) } : undefined;
        }
        found = led(distinct(all));
        const sought = selecting(found);
        known = key(sought.selection, sought.also);
        seen = known;
        return sought;
      } finally {
        settle(found);
      }
    }, { relative }).then(() => {
      if (!arrived) settle([]);
    });
  };

  const choose = (objects: readonly DocObject[]): void => {
    const all = led(distinct(objects));
    if (all.length === 0) return;
    ctx.layers.ime.focus({ preventScroll: true });
    if (certain(all)) {
      race += 1;
      extending = false;
      adopt(all);
      const { selection, also } = selecting(all);
      forced = false;
      known = key(selection, also);
      seen = known;
      ctx.pane.setSelection(selection, also);
    } else {
      // I comandi in fila, o un cambiamento appena arrivato, possono averli spostati: si ritrovano al turno.
      const pages = pagesOf(all);
      void atTurn(all, () => again(all, pages));
    }
    // Il cursore nuovo può rispondere dopo la chiusura: niente da dire.
    void ctx.doc.caret().catch(() => {});
  };
  let sought = 0;
  const chooseAtTurn = (find: () => Promise<readonly DocObject[]>): Promise<void> => {
    ctx.layers.ime.focus({ preventScroll: true });
    sought += 1;
    const done = atTurn([], async () => {
      sought -= 1;
      return find();
    });
    void ctx.doc.caret().catch(() => {});
    return done;
  };
  /** Lo stesso oggetto, anche se uno dei due è stato letto prima che il testo lo spostasse. */
  const alike = (a: DocObject, b: DocObject): boolean =>
    sameKey(a, b) || (identity(a) === identity(b) && (pick.known(b.page)?.objects ?? []).filter((one) => identity(one) === identity(b)).length <= 1);
  const has = (object: DocObject): boolean => chosen.some((one) => alike(one, object));
  const toggle = (object: DocObject): void => {
    // Una formula è testo: si sceglie da sola.
    if (object.kind === "equation" || chosen.some((one) => one.kind === "equation")) return choose([object]);
    const without = (all: readonly DocObject[], same: (one: DocObject) => boolean, add: DocObject): readonly DocObject[] => {
      const rest = all.filter((one) => !same(one));
      return rest.length === all.length ? [...all, add] : rest;
    };
    if (seen === key() && certain([object, ...chosen])) {
      const next = without(chosen, (one) => sameKey(one, object), object);
      return next.length > 0 ? choose(next) : release();
    }
    // Se è già fra quelli scelti si sa solo al turno: qui i posti letti possono essere di momenti diversi.
    ctx.layers.ime.focus({ preventScroll: true });
    const pages = pagesOf([object]);
    void atTurn(without(chosen, (one) => alike(one, object), object), async () => {
      const it = (await again([object], pages))?.[0];
      if (!it) return null;
      const now = await chosenObjects(ctx);
      return now.some((one) => one.kind === "equation") ? [it] : without(now, (one) => sameKey(one, it), it);
    }, true);
    void ctx.doc.caret().catch(() => {});
  };
  const release = (): void => {
    const lead = chosen[0];
    if (lead && !ctx.doc.busy() && seen === key()) {
      race += 1;
      drop();
      const now = ctx.pane.selection();
      const end = { ...lead.pos, off: now ? Math.max(now.anchor.off, now.focus.off) : lead.pos.off + OBJECT_LEN };
      const selection = { anchor: end, focus: end };
      known = key(selection, []);
      seen = known;
      ctx.pane.setSelection(selection);
    } else if (lead || ctx.doc.busy()) {
      // Ciò che è scelto lo dice il turno: un oggetto si lascia, il testo resta com'è.
      void atTurn([], async () => [], true);
    } else return;
    void ctx.doc.caret().catch(() => {});
  };

  return {
    objects: () => chosen,
    has,
    extending: () => extending,
    choose,
    chooseAtTurn,
    pending: () => sought > 0,
    toggle,
    release,
    refresh,
    dispose() {
      dead = true;
    },
  };
}
