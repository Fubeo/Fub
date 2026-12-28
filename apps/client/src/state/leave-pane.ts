// Una scheda che se ne va dal suo riquadro: chiusa, o coperta da un altro
// documento. È la regola di chi porta via la pagina (`open-fields.ts`), stretta
// ai campi che stanno in ciò che se ne va: chi scrive da sé scrive, chi aspetta
// un gesto ferma tutto, col fuoco nel campo e l'avviso.
//
// Conta dove sta il campo, non di quale documento è: lo stesso documento aperto
// altrove non tiene il testo del campo che si chiude qui.
import { t } from "../i18n/strings";
import type { Lifetime } from "../ui/lifetime";
import { notify, showBesideField, type NoticeHandle } from "../ui/notify";
import { panes, type Pane } from "./document-controller-state";
import { Closing, HELD_WAIT_MS } from "./document-session-held";
import { activateTab, activeDoc, activeTab, copyLayout, focusPane, followRenames, foresee, layout, openIn, sameOverride, sameTab, tabOverride, type Layout, type Tab } from "./layout";
import { commitFields, fieldsHold, focusedField, focusHeld, type WrittenText } from "./open-fields";

/// Le parti che stanno registrando per andarsene.
const recording = new Map<HTMLElement, Promise<boolean>>();

/// Chi sta già registrando qualcosa di `area`: lei, ciò che la contiene (il
/// riquadro del campo) o ciò che contiene. Due giri insieme scriverebbero due
/// volte lo stesso campo.
function recordingIn(area: HTMLElement): Promise<boolean> | undefined {
  for (const [other, running] of recording) if (other.contains(area) || area.contains(other)) return running;
  return undefined;
}

/// L'avviso di una scheda rimasta aperta: un guasto resta a galla finché non lo
/// si chiude, e dopo la domanda seguente non sarebbe più vero.
let kept: NoticeHandle | null = null;

/// Il campo a cui si è tolto il fuoco per farlo scrivere: il giro di disegno che
/// segue lo conta come se lo avesse ancora, e non lascia il fuoco sul `body`.
let left: HTMLElement | null = null;

export function takeLeftField(): HTMLElement | null {
  const field = left;
  left = null;
  return document.activeElement === document.body ? field : null;
}

/// Un campo che scrive quando perde il fuoco e non si dichiara: glielo si toglie,
/// come fa un clic fuori. Un testo intero (l'editor) non è un campo.
function leaveField(area: HTMLElement): void {
  const at = focusedField();
  if (!at || at.isContentEditable || !area.contains(at)) return;
  left = at;
  at.blur();
}

/// Premere la cornice (le linguette, le testate, l'albero, la barra della
/// finestra) non toglie il fuoco a un campo di un riquadro che tiene del testo:
/// uno che perdendolo lo lascia (il titolo) l'avrebbe già perso quando la scheda
/// chiede. È la regola dei pulsanti della finestra (`ui/titlebar.ts`), e non un
/// elenco: vale per tutto ciò che prenderebbe il fuoco e non è testo da scrivere,
/// tolti il contenuto dei riquadri e ciò che si apre sopra la pagina. Un comando
/// che poi porta via la scheda chiede (`leaving`). Finché il testo è lì, da una
/// linguetta o da una riga non si trascina.
export function keepFieldOnFrame(lifetime: Lifetime): void {
  lifetime.listen(window, "mousedown", (event: MouseEvent) => {
    const at = focusedField();
    const pane = at && [...panes.values()].find((r) => r.root.contains(at));
    if (!pane || !(event.target instanceof Element) || !onFrame(event.target)) return;
    if (fieldsHold(undefined, pane.root)) event.preventDefault();
  }, { capture: true });
}

const WRITTEN = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
const ABOVE = "[role='dialog'], [aria-modal], .context-menu, .toast-stack";

/// Vero se `target` prenderebbe il fuoco e sta nella cornice.
function onFrame(target: Element): boolean {
  if (!target.closest("button, a[href], summary, [tabindex]") || target.closest(`${WRITTEN}, ${ABOVE}`)) return false;
  return ![...panes.values()].some((r) => r.editorEl.contains(target) || r.viewEl.contains(target));
}

/// Se `area` può andarsene. Senza niente da tenere la risposta è subito `true`,
/// e chi chiama prosegue nello stesso passo.
///
/// Mentre si aspetta l'host, una seconda chiusura della stessa parte, o di
/// una che la contiene o che ci sta dentro, non ne comincia un'altra (`false`);
/// con `queue` (un'apertura) aspetta il suo turno.
/// Ciò che `closing` ha già lasciato indietro (un host che tace) non conta più.
export function leaveArea(area: HTMLElement, queue = false, closing = new Closing()): true | Promise<boolean> {
  const running = recordingIn(area);
  if (running) return queue ? running.then(() => leaveArea(area, true, closing)) : Promise.resolve(false);
  withdrawKept();
  if (!fieldsHold(closing, area)) {
    leaveField(area);
    if (!fieldsHold(closing, area)) return true;
  }
  const mine = record(area, closing).finally(() => recording.delete(area));
  recording.set(area, mine);
  return mine;
}

function withdrawKept(): void {
  kept?.withdraw();
  kept = null;
}

async function record(area: HTMLElement, closing: Closing): Promise<boolean> {
  const written = new Set<WrittenText>();
  do {
    const refused = await commitFields(HELD_WAIT_MS, written, closing, area);
    if (refused.length > 0) {
      const back = takeLeftField();
      if (back?.isConnected) back.focus({ preventScroll: true });
      focusHeld(area);
      const reason = refused.map((each) => t("document.held", { ...each }).replace(/^: /, "")).join("; ");
      kept = notify(t("document.kept_tab", { reason }), "guasto");
      showBesideField();
      return false;
    }
    leaveField(area);
  } while (fieldsHold(closing, area));
  return true;
}

/// Se ciò che il riquadro `paneId` mostra può lasciare il posto a un'altra resa
/// della stessa scheda (un'altra modalità).
export function leavesShown(paneId: string): true | Promise<boolean> {
  const r = panes.get(paneId);
  return r && onView(paneId, r) ? leaveArea(r.root) : true;
}

/// Il campo in cui si scrive adesso, se sta in un riquadro e tiene del testo.
function heldFocus(closing?: Closing): HTMLElement | null {
  const at = focusedField();
  return at && [...panes.values()].some((r) => r.root.contains(at)) && fieldsHold(closing, at) ? at : null;
}

/// Se il fuoco può lasciare il campo in cui si scrive, quando un gesto lo porta
/// altrove e la scheda resta dov'è: nel suo testo, in un altro riquadro, in una
/// domanda. Un campo che perdendo il fuoco lascia il testo (il titolo) lo
/// perderebbe lo stesso.
export function leavesFocused(closing = new Closing()): true | Promise<boolean> {
  const at = heldFocus(closing);
  return at ? leaveArea(at, true, closing) : true;
}

/// Fa `go`, un comando che porta il fuoco in un altro riquadro (dividere, aprire
/// accanto, andare al riquadro vicino), quando il campo in cui si scrive può
/// lasciarlo; `null` se tiene il testo. Un clic altrove non passa di qui: è chi
/// scrive che se ne va. Senza niente da tenere succede nello stesso passo.
export function takingFocus<T>(go: () => T): T | null | Promise<T | null> {
  const may = leavesFocused();
  return may === true ? go() : may.then((ok) => (ok ? go() : null));
}

/// Dov'è adesso la scheda che al gesto stava a `index` del riquadro `pane`, o -1:
/// mentre si aspettava può essersene andata, o aver cambiato posto, o nome (il
/// titolo scritto prima di chiudere).
export type At = (pane: string, index: number) => number;

/// Un cambio della disposizione. Lavora **soltanto** su `l`, perché prima si prova
/// su una copia, e ritrova con `at` le schede prese per indice.
export type Change<T> = (l: Layout, at: At) => T;

export interface LeaveOptions {
  /// Un'apertura: aspetta il suo turno invece di lasciar perdere.
  readonly queue?: boolean;
  /// La chiusura di una domanda di prima, se questa è la stessa.
  readonly closing?: Closing;
  /// Un comando, e non un clic: se il cambio porta il fuoco in un altro riquadro
  /// chiede anche al campo in cui si scrive (`takingFocus`).
  readonly command?: boolean;
}

/// Due schede si vedono allo stesso modo: stessa superficie, stessi argomenti.
function sameShown(a: Tab | null, b: Tab | null): boolean {
  if (!a || !b) return a === b;
  return sameTab(a, b) && sameOverride(tabOverride(a), tabOverride(b))
    && (a.k !== "view" || b.k !== "view" || JSON.stringify(a.params ?? null) === JSON.stringify(b.params ?? null));
}

/// La scheda che si vede nel riquadro `id`. Un documento che non si apre non ha
/// una superficie (`shown` è `null`), ma la sua testata sì, col titolo in modifica.
function onView(id: string, { shown }: Pick<Pane, "shown">): Tab | null {
  return shown ?? activeTab(id);
}

/// I riquadri in cui `change` toglie la scheda che si vede. Lo sa soltanto la
/// disposizione: una vista già aperta altrove, i riquadri collegati, una scheda
/// riaperta nel suo riquadro ne cambiano uno che non è quello col fuoco. Se
/// nessun campo tiene o ha il fuoco non c'è niente da chiedere a nessuno.
function changing(change: (l: Layout) => unknown, command = false): HTMLElement[] {
  const at = focusedField();
  if (!fieldsHold() && !(at && [...panes.values()].some((r) => r.root.contains(at)))) return [];
  const after = foresee(change);
  const areas = [...panes].filter(([id, r]) => {
    const shown = onView(id, r);
    if (!shown) return false;
    if (!after.panes[id]) return true;
    const next = activeTab(id, after);
    // Un cambio di prima, non ancora disegnato, non è di questo.
    return !sameShown(shown, next) && !(layout.panes[id] && sameShown(activeTab(id), next));
  }).map(([, r]) => r.root);
  const held = command && after.focus !== layout.focus ? heldFocus() : null;
  return held && !areas.some((area) => area.contains(held)) ? [...areas, held] : areas;
}

/// Se `change` coprirebbe del testo non confermato: per la shell che mostra una
/// scheda da sé, senza che nessuno l'abbia chiesta, e perciò non ferma nessuno.
export function coversHeld(change: (l: Layout) => unknown): boolean {
  return changing(change).some((area) => fieldsHold(undefined, area));
}

/// Fa un `change` della shell lasciando davanti le schede che tengono del testo:
/// ciò che rimette sta dietro di loro, nella striscia.
export function behindHeld<T>(change: (l: Layout) => T): T {
  const front = [...panes].flatMap(([id, r]) => {
    const tab = fieldsHold(undefined, r.root) ? activeTab(id) : null;
    return tab ? [{ id, tab }] : [];
  });
  const done = change(layout);
  for (const { id, tab } of front) {
    const p = layout.panes[id];
    const at = p?.tabs.findIndex((each) => sameTab(each, tab)) ?? -1;
    if (at >= 0 && at !== p!.active) activateTab(id, at);
  }
  return done;
}

function through<T>(change: Change<unknown>, options: LeaveOptions, end: (at: At) => T): T | null | Promise<T | null> {
  const closing = options.closing ?? new Closing();
  /// La disposizione al gesto, dopo un'attesa.
  let asked: Layout | null = null;
  let stop: () => void = () => {};
  const within = (l: Layout): At => (pane, index) => {
    if (!asked) return index;
    const was = asked.panes[pane]?.tabs[index];
    const tabs = l.panes[pane]?.tabs ?? [];
    if (!was) return -1;
    const here = tabs[index];
    return here && sameTab(here, was) ? index : tabs.findIndex((tab) => sameTab(tab, was));
  };
  const step = (): T | null | Promise<T | null> => {
    const areas = changing((l) => change(l, within(l)), options.command);
    const before = asked ?? (areas.length > 0 ? copyLayout() : null);
    if (before && !asked) stop = followRenames(before);
    for (const area of areas) {
      const may = leaveArea(area, options.queue, closing);
      if (may === true) continue;
      asked = before;
      return may.then((ok) => (ok ? step() : null));
    }
    if (!fieldsHold()) withdrawKept();
    return end(within(layout));
  };
  let waits = false;
  try {
    const done = step();
    waits = done instanceof Promise;
    return done instanceof Promise ? done.finally(() => stop()) : done;
  } finally {
    if (!waits) stop();
  }
}

/// Fa `change` quando ogni riquadro in cui toglie la scheda che si vede può
/// lasciarla, e rende ciò che `change` ha reso, o `null` se una tiene del testo.
/// Gli altri riquadri non si toccano, e se niente cambia non si chiede niente.
///
/// Senza attese succede tutto nello stesso passo, `then` compreso. Dopo un'attesa
/// il cambio si riprova sulla disposizione di adesso, e se riguarda un altro
/// riquadro si chiede anche a lui.
export function leaving<T>(change: Change<T>, then?: (done: T) => void, options: LeaveOptions = {}): T | null | Promise<T | null> {
  return through(change, options, (at) => {
    const done = change(layout, at);
    then?.(done);
    return done;
  });
}

/// Come `leaving`, senza fare il cambio: per chi prima ha da salvare.
export function mayLeave(change: Change<unknown>, options: LeaveOptions = {}): true | Promise<boolean> {
  const done = through(change, options, () => true as const);
  return done instanceof Promise ? done.then((ok) => ok === true) : true;
}

/// Una nota che non c'è ancora: nessun documento si chiama così.
const UNBORN = "";

/// Mette `doc` nel riquadro `asked`, quello del gesto; se intanto non c'è più, in
/// quello col fuoco. Il fuoco resta al riquadro in cui si è andati nel frattempo.
/// Rende il riquadro in cui sta.
export function openInAsked(asked: string, doc: string, l: Layout): string {
  const here = l.focus;
  const pane = l.panes[asked] ? asked : here;
  openIn(pane, doc, l);
  if (pane !== here) focusPane(here, l);
  return pane;
}

/// Se il riquadro `asked` può mostrare `doc`, che ci porta il fuoco. Senza `doc` è
/// una nota ancora da creare: si chiede prima di farla nascere, sennò resterebbe un
/// file che nessuno ha aperto.
export function leavesFor(doc: string | null, asked = layout.focus, closing = new Closing()): true | Promise<boolean> {
  const pane = layout.panes[asked] ? asked : layout.focus;
  const focused = (): true | Promise<boolean> => (layout.focus === pane ? leavesFocused(closing) : true);
  // Riaprire ciò che si vede porta soltanto il fuoco.
  const may = doc !== null && activeDoc(pane) === doc
    ? true
    : mayLeave((l) => openInAsked(asked, doc ?? UNBORN, l), { queue: true, closing });
  return may === true ? focused() : may.then((ok) => ok && focused());
}

/// Se una nota nuova nel riquadro col fuoco coprirebbe del testo non confermato.
export function newCoversHeld(): boolean {
  return heldFocus() !== null || coversHeld((l) => openIn(l.focus, UNBORN, l));
}
