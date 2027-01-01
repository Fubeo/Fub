// Il passaggio da una Scrivania a quella che la ridisegna (`desk-board.ts`).
//
// Un payload nuovo rifà la Scrivania intera (`ui/node.ts`): la vecchia se ne va
// coi suoi elementi, e con lei il fuoco, lo scorrimento, le misure appena date
// e la corsa dei riquadri. Il prototipo sposta gli stessi elementi e non perde
// niente; qui la vecchia lascia una traccia prima di andarsene, e la nuova la
// raccoglie appena è nella pagina, qualunque sia il motivo del ridisegno e per
// quanto tardi arrivi.
import { focusLost } from "./a11y";
import { LIFT, liftFlip } from "./lift";

/// Una Scrivania montata, per chi la passa alla successiva.
export interface DeskHandover<M> {
  readonly element: HTMLElement;
  readonly teardown: () => void;
  /// Ciò che la Scrivania sa e il payload no: misure e mosse in viaggio.
  readonly memory: () => M;
  readonly adopt: (memory: M) => void;
}

const TILES = ".d-col > .tile[data-tile]";
/// I controlli di un riquadro che ce n'è uno solo: si ritrovano dal nome.
const HANDLES = ["box-grip", "box-more", "box-size", "d-pick", "d-link"] as const;

const gripOf = (tile: HTMLElement): HTMLElement | null => tile.querySelector<HTMLElement>(".box-grip");
const colsOf = (root: ParentNode): HTMLElement[][] =>
  [...root.querySelectorAll<HTMLElement>(".d-col")].map((col) => tilesOf(root).filter((el) => el.parentElement === col));

interface HeldFocus {
  readonly tile: string;
  /// Ritrova l'elemento nel riquadro nuovo; `null` se non c'è più niente di suo.
  readonly find: (tile: HTMLElement) => HTMLElement | null;
  /// Dove va se il riquadro nella Scrivania nuova non c'è.
  readonly gone: (root: HTMLElement) => HTMLElement | null;
}

interface Trace {
  readonly order: string;
  /// Un riquadro era a metà corsa: la riprende da lì, anche se l'ordine resta.
  readonly running: boolean;
  readonly rects: ReadonlyMap<string, DOMRect>;
  readonly tops: ReadonlyMap<string, number>;
  readonly scroll: number;
  readonly focus: HeldFocus | null;
}

const tilesOf = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(TILES)];
const orderOf = (root: ParentNode): string =>
  JSON.stringify(colsOf(root).map((col) => col.map((el) => el.dataset.tile)));

/// Il bottone di «Rimetti:» di un riquadro tolto.
const chipOf = (root: HTMLElement, tile: string): HTMLElement | null =>
  [...root.querySelectorAll<HTMLElement>(".d-chip[data-desk-show]")].find((el) => el.dataset.deskShow === tile) ?? null;

/// Dopo «Togli»: il riquadro che ne ha preso il posto, o il precedente, o quello
/// accanto nell'altra colonna; se non ne resta nessuno, il bottone che lo rimette.
function besideGone(root: HTMLElement, tile: string): HeldFocus["gone"] {
  const cols = colsOf(root);
  const col = cols.findIndex((each) => each.some((el) => el.dataset.tile === tile));
  const place = cols[col]?.findIndex((el) => el.dataset.tile === tile) ?? 0;
  return (next) => {
    const now = colsOf(next);
    const near = [now[col] ?? [], ...now.filter((_, i) => i !== col)].find((each) => each.length > 0);
    return near ? gripOf(near[Math.min(place, near.length - 1)]!) : chipOf(next, tile);
  };
}

/// La riga di un compito dopo un ridisegno: la stessa (il punto nel testo si
/// sposta quando la nota cambia sopra), o quella che ne ha preso il posto, o la
/// precedente, o la testata del riquadro.
function findTask(row: HTMLElement): HeldFocus["find"] {
  const same = (a: HTMLElement, b: HTMLElement): boolean =>
    a.dataset.doc === b.dataset.doc && nameOf(a) === nameOf(b);
  const nameOf = (el: HTMLElement): string => el.querySelector(".d-name")?.textContent ?? "";
  const place = [...(row.closest(".tile")?.querySelectorAll(".d-task") ?? [])].indexOf(row);
  return (tile) => {
    const rows = [...tile.querySelectorAll<HTMLElement>(".d-task")];
    return rows.find((each) => same(each, row) && each.dataset.at === row.dataset.at)
      ?? rows.find((each) => same(each, row))
      ?? rows[Math.min(place, rows.length - 1)]
      ?? gripOf(tile);
  };
}

function heldFocus(root: HTMLElement): HeldFocus | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !root.contains(active)) return null;
  // Da «Rimetti:» segue il riquadro che torna; finché non torna resta lì.
  const back = active.closest<HTMLElement>(".d-chip[data-desk-show]")?.dataset.deskShow;
  if (back) return { tile: back, find: gripOf, gone: (next) => chipOf(next, back) };
  const tile = active.closest<HTMLElement>(".tile[data-tile]")?.dataset.tile;
  if (!tile) return null;
  const gone = besideGone(root, tile);
  const task = active.closest<HTMLElement>(".d-task");
  if (task) return { tile, find: findTask(task), gone };
  const handle = HANDLES.find((name) => active.classList.contains(name));
  if (handle) return { tile, find: (el) => el.querySelector<HTMLElement>(`.${handle}`), gone };
  // Una nota, un giorno del mese o le frecce che lo girano.
  const own = ([[".d-row, .d-card", "doc"], [".cal [data-day]", "day"], [".cal [data-cal-nav]", "calNav"]] as const)
    .find(([selector]) => active.matches(selector));
  // Un tasto che ha girato il mese ha già scelto il giorno dove arrivare.
  const wanted = own && (own[1] === "day" && active.dataset.dayNext || active.dataset[own[1]]);
  return {
    tile,
    gone,
    find: (el) => (own
      ? [...el.querySelectorAll<HTMLElement>(own[0])].find((each) => each.dataset[own[1]] === wanted) ?? null
      : null),
  };
}

function traceOf(root: HTMLElement): Trace {
  const tiles = tilesOf(root);
  return {
    order: orderOf(root),
    running: tiles.some((el) => typeof el.getAnimations === "function" && el.getAnimations().some((run) => run.id === "lift")),
    rects: new Map(tiles.map((el) => [el.dataset.tile!, el.getBoundingClientRect()])),
    tops: new Map(tiles.map((el) => [el.dataset.tile!, el.querySelector(".box-b")?.scrollTop ?? 0])),
    scroll: root.querySelector(".d-scroll")?.scrollTop ?? 0,
    focus: heldFocus(root),
  };
}

function settle(root: HTMLElement, trace: Trace): void {
  const tiles = tilesOf(root);
  const scroller = root.querySelector(".d-scroll");
  if (scroller) scroller.scrollTop = trace.scroll;
  for (const el of tiles) {
    const body = el.querySelector(".box-b");
    if (body) body.scrollTop = trace.tops.get(el.dataset.tile!) ?? 0;
  }
  const moved = orderOf(root) !== trace.order;
  // Chi nel frattempo è andato altrove ci resta.
  if (trace.focus && focusLost()) {
    const tile = tiles.find((el) => el.dataset.tile === trace.focus!.tile);
    // Ciò che non si ritrova (una cella della Base, che si ridisegna da sé)
    // lascia il fuoco al riquadro solo se è il riquadro a essersi spostato.
    const target = tile ? trace.focus.find(tile) ?? (moved ? gripOf(tile) : null) : trace.focus.gone(root);
    target?.focus();
  }
  if (!moved && !trace.running) return;
  // Il fuoco può aver scorso la pagina: la corsa è dei riquadri, non sua.
  const shift = trace.scroll - (scroller?.scrollTop ?? 0);
  const before = new Map<HTMLElement, DOMRect>();
  for (const el of tiles) {
    const rect = trace.rects.get(el.dataset.tile!);
    if (rect && rect.width > 0) before.set(el, new DOMRect(rect.left, rect.top + shift, rect.width, rect.height));
  }
  liftFlip(tiles, before, LIFT.ms, LIFT.ease);
}

const boards = new WeakMap<Element, DeskHandover<unknown>>();

/// Mette `board` in `host` e restituisce come smontarla: chi viene dopo, nello
/// stesso posto, ne raccoglie la traccia.
export function mountHandover<M>(host: HTMLElement, board: DeskHandover<M>): () => void {
  boards.set(board.element, board as DeskHandover<unknown>);
  host.replaceChildren(board.element);
  return () => {
    const scope = host.isConnected ? host.parentElement : null;
    const trace = scope && traceOf(board.element);
    const memory = board.memory();
    board.teardown();
    if (!scope || !trace) return;
    // Chi smonta sostituisce `host` subito dopo, nello stesso giro.
    queueMicrotask(() => {
      const next = [...scope.querySelectorAll(".desk-view")]
        .map((el) => boards.get(el))
        .find((each) => each !== undefined && each.element !== board.element);
      if (!next) return;
      next.adopt(memory);
      settle(next.element, trace);
    });
  };
}
