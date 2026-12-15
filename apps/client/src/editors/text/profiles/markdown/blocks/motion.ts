// Il blocco vivo (N13): i gesti dei Blocchi si vedono accadere.
//
// Le righe sono di CodeMirror, che le può ricreare: non si anima l'elemento
// vecchio. Un gesto di blocco porta `blockGesture` sulla transazione; qui si
// leggono i riquadri delle righe in vista quando il DOM è ancora quello di
// prima (l'`update` dei plugin viene prima di quello della vista), li si
// rilegge appena il DOM nuovo è scritto (un `updateListener`, prima del
// fotogramma) e, appena finito il ciclo delle misure, quando il livello dei
// cursori ha già letto le righe ferme, si anima ogni riga dal posto vecchio
// al nuovo, con le molle di `moto`. Lo stato è già quello finale al primo
// fotogramma; finita la corsa sull'elemento non resta niente.
//
// Una battuta normale non anima niente: oltre all'annotazione si riconoscono
// soltanto i gesti che si fanno scrivendo — un a capo che fa nascere una
// riga, un Backspace che ne toglie una, «##␣» che cambia la specie del
// blocco — e costano un confronto del modello, non una lettura del layout.
// Con «ridotto» non si muove niente, come nel prototipo.
//
// Sopra le righe sta un livello (`layer()`) col velo della selezione di
// blocchi; le immagini di chi se ne va e il blocco in mano stanno nello
// scorrimento, fuori dal contenuto. Ogni gesto ha la sua frase nella regione
// viva. La posa di un blocco finisce lì: nessun alone, nessun colore dopo.
import { type ChangeSet, type EditorState, type Extension, type Range, StateEffect, StateField, type Text, Transaction } from "@codemirror/state";
import { type BlockInfo, BlockType, Decoration, type DecorationSet, EditorView, layer, type LayerMarker, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { animate, halt, liveState, motionLevel, prepareExit, springValue, stagger, STAGGER_MAX, type Ghost, type Motion, type Pose, type SpringValue } from "../../../../../moto";
import { openLifetime } from "../../../../../ui/lifetime";
import { softCursor } from "../../../soft-cursor";
import { BORN, blockGesture, type BlockGesture } from "../block-gesture";
import { liveStrings } from "../strings";
import { blockModel, kindName, type Block } from "./model";
import { sectionAt, siblingsOf } from "./move";
import { blockSelection, runOfSelection } from "./selection";

/// Oltre questo numero di righe in moto, sola dissolvenza: un gesto che
/// sposta mezza nota non deve far scorrere mezza nota.
export const MOVING_MAX = 60;
/// Quanto oltre la vista (px) una riga si anima ancora.
const MARGIN = 200;
/// La scala del blocco in mano.
export const LIFT_SCALE = 1.015;
/// La posa e lo scambio (E2): in 340 ms il blocco scende al suo posto, e i
/// vicini con la stessa curva, che supera l'arrivo di un soffio e torna.
export const SETTLE_MS = 340;
export const SETTLE_EASING = "cubic-bezier(0.22, 1.12, 0.36, 1)";
/// Lo scambio con la tastiera, le righe delle tabelle e le formule: il `flip`
/// del prototipo (PLAN-ui/editor.html, riga 2916), più corto della posa.
export const SWAP_MS = 260;
export const SWAP_EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";
/// Chi nasce sale di 6 px da sotto e appare in 200 ms (`insertAfter`, riga
/// 2760); chi se ne va sale di 4 px sparendo, in 120 ms lineari (riga 2903).
const BORN_Y = 6;
const BORN_MS = 200;
const GONE_Y = -4;
/// Il blocco lasciato lontano compare scendendo di 8 px, in 220 ms (riga 3009).
const FAR_Y = -8;
const FAR_MS = 220;
/// Il blocco che cambia specie riappare da 0,4 e da 0,985 in 200 ms
/// (`setType`, riga 2756), con la curva dello scambio.
const TYPE_FROM = { opacity: 0.4, scale: 0.985 } as const;
const TYPE_MS = 200;
/// La casella spuntata col clic: 0,8 → 1,08 → riposo in 260 ms lineari (riga
/// 4362); la spunta dentro cresce da 0,6 in 0,18 s (`.chk .i`, riga 342).
const CHECK_KEYFRAMES: Keyframe[] = [{ transform: "scale(0.8)" }, { transform: "scale(1.08)" }, { transform: "none" }];
const CHECK_MS = 260;
const TICK_MS = 180;
const TICK_EASING = "cubic-bezier(0.3, 1.6, 0.5, 1)";
/// La freccia di un ripiegabile gira in 0,18 s (`.toggle-h .tw`, riga 353).
const ARROW_MS = 180;
/// Le uscite: chi se ne va, e chi sale al suo posto entro lo stesso tempo.
const GONE_MS = 120;
const FOLD_MS = 110;
const RISE_DELAY = 20;
/// Da quanto sotto (px) entrano le parti della pagina.
const ARRIVE_Y = 6;
/// Lo sfalsamento di chi entra uno dopo l'altro.
const EACH_MS = 12;
/// La durata della dissolvenza quando le righe in moto sono troppe.
const CROWD_MS = 140;
/// Quanto (px) il cursore disegnato può scostarsi dalla testa della selezione
/// senza che lo si ridisegni.
const CURSOR_SLACK = 1.5;
/// Le chiavi della verifica del cursore e della sua conferma: una sola per
/// ciclo delle misure.
const realignKey = {};
const realignConfirmKey = {};
/// Il tempo (ms) dopo una modifica in cui il cursore non scivola: è una
/// raffica di battute.
const BURST_MS = 400;

/// Il riquadro di una riga del contenuto, e da che posizione comincia.
interface Box {
  readonly el: HTMLElement;
  readonly pos: number;
  /// Riga o widget, più la posizione: la testata della pagina e la prima
  /// riga cominciano tutte e due a 0.
  readonly key: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /// La dimensione del carattere, letta soltanto dove serve (una trasformazione).
  readonly font: number;
}

function boxKey(el: Element, pos: number): string {
  return `${el.classList.contains("cm-line") ? "l" : "w"}${pos}`;
}

/// La dimensione del carattere del testo di una riga: la più grande fra i suoi
/// testi, perché un titolo porta la sua dimensione su un segno dentro la riga,
/// non sulla riga, e accanto può avere segni più piccoli (l'etichetta del
/// livello, un codice in linea). I widget non contano.
function textSize(el: HTMLElement): number {
  let size = 0;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!node.textContent?.trim() || !parent || parent.closest("[contenteditable=false]")) continue;
    size = Math.max(size, parseFloat(getComputedStyle(parent).fontSize) || 0);
  }
  return size || parseFloat(getComputedStyle(el).fontSize) || 0;
}

/// La testata della pagina (`page.ts`) sta sopra il primo blocco, alla sua
/// stessa posizione, ma non è di nessun blocco: nessun gesto la solleva né la
/// muove.
export function isPageHeader(el: Element): boolean {
  return el.classList.contains("cm-fub-page");
}

/// Se la riga o il widget `el` appartiene al tratto `span` di un blocco: ne
/// comincia dentro, per posizione nel documento e non per dove cade sullo
/// schermo, e non è la testata.
export function ownsRow(view: EditorView, el: Element, span: { readonly from: number; readonly to: number }): boolean {
  if (isPageHeader(el)) return false;
  let pos: number;
  try {
    pos = view.posAtDOM(el, 0);
  } catch {
    return false;
  }
  return pos >= span.from && pos <= span.to;
}

/// Le righe del contenuto in vista, con un margine: gli elementi figli del
/// contenuto, righe e widget di blocco, senza la testata. `font` dice di chi
/// leggere il carattere.
function visibleBoxes(view: EditorView, font: (pos: number) => boolean = () => false): Box[] {
  const scroller = view.scrollDOM.getBoundingClientRect();
  const out: Box[] = [];
  for (const child of Array.from(view.contentDOM.children)) {
    if (!(child instanceof HTMLElement) || isPageHeader(child)) continue;
    const rect = child.getBoundingClientRect();
    if (rect.height === 0 || rect.bottom < scroller.top - MARGIN || rect.top > scroller.bottom + MARGIN) continue;
    let pos: number;
    try {
      pos = view.posAtDOM(child, 0);
    } catch {
      continue;
    }
    out.push({
      el: child,
      pos,
      key: boxKey(child, pos),
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      // Una riga ancora in corsa si vede scalata: conta la dimensione vista.
      font: font(pos) ? textSize(child) * (liveState(child)?.pose.scaleY ?? 1) : 0,
    });
  }
  return out;
}

/// Un tratto cambiato: prima e dopo, con il testo che c'era e quello nuovo.
interface Changed {
  readonly fromA: number;
  readonly toA: number;
  readonly fromB: number;
  readonly toB: number;
}

function changedRanges(changes: ChangeSet): Changed[] {
  const out: Changed[] = [];
  changes.iterChangedRanges((fromA, toA, fromB, toB) => out.push({ fromA, toA, fromB, toB }));
  return out;
}

/// La posizione dopo il `k`-esimo a capo di `text` a partire da `from`, se c'è
/// entro `to`.
function afterBreak(doc: EditorState["doc"], from: number, to: number, k: number): number | null {
  if (k === 0) return from;
  let seen = 0;
  const iter = doc.iterRange(from, to);
  let at = from;
  for (let next = iter.next(); !next.done; next = iter.next()) {
    if (next.lineBreak) {
      at += 1;
      if (++seen === k) return at;
      continue;
    }
    for (let i = 0; i < next.value.length; i++) {
      at += 1;
      if (next.value.charCodeAt(i) === 10 && ++seen === k) return at;
    }
  }
  return null;
}

/// Quanti a capo ci sono fra `from` e `to`.
function breaksBetween(doc: EditorState["doc"], from: number, to: number): number {
  return to <= from ? 0 : doc.lineAt(to).number - doc.lineAt(from).number;
}

/// Da dove viene, nel documento di prima, la riga che nel nuovo comincia in
/// `pos`: l'annotazione la sa dire per chi l'ha riscritta; dentro un testo
/// sostituito si conta per righe, la `k`-esima con la `k`-esima; altrove la
/// posizione si riporta indietro. `null`: è nata ora.
function originOf(update: ViewUpdate, ranges: readonly Changed[], gesture: BlockGesture, pos: number): number | null {
  const told = gesture.origin?.(pos);
  if (told === BORN) return null;
  if (told !== undefined && told !== null) return told;
  const before = update.startState.doc;
  const after = update.state.doc;
  for (const range of ranges) {
    if (range.toB <= range.fromB || pos < range.fromB || pos > range.toB) continue;
    const k = breaksBetween(after, range.fromB, pos);
    if (k === 0 && before.lineAt(range.fromA).from !== range.fromA) return null;
    return afterBreak(before, range.fromA, range.toA, k);
  }
  return update.changes.invertedDesc.mapPos(pos, 1);
}

/// Il blocco più interno che contiene `pos`, per bisezione sui blocchi di
/// primo livello e poi giù fra i figli.
export function blockAt(blocks: readonly Block[], pos: number): Block | null {
  let lo = 0;
  let hi = blocks.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (blocks[mid]!.from <= pos) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  // `found` è l'ultimo che comincia prima di `pos`: lui o un suo antenato.
  for (let i = found; i >= 0; i = blocks[i]!.parent) {
    if (pos <= blocks[i]!.to) return blocks[i]!;
  }
  return null;
}

/// C'è un a capo nel testo che le modifiche inseriscono, o in quello che tolgono.
function breaks(update: ViewUpdate, side: "inserted" | "deleted"): boolean {
  let found = false;
  update.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    if (found) return;
    found = side === "inserted" ? inserted.lines > 1 : breaksBetween(update.startState.doc, fromA, toA) > 0;
  });
  return found;
}

/// I gesti che si fanno scrivendo. Una battuta che non cambia la specie del
/// blocco né il numero delle righe non è un gesto.
export function inferGesture(update: ViewUpdate): BlockGesture | null {
  const tr = update.transactions.find((each) => each.docChanged);
  if (!tr || tr.isUserEvent("undo") || tr.isUserEvent("redo")) return null;
  const input = tr.isUserEvent("input");
  if (!input && !tr.isUserEvent("delete")) return null;
  if (input && breaks(update, "inserted")) return { kind: "born" };
  if (!input && breaks(update, "deleted")) return { kind: "gone" };
  const before = update.startState.field(blockModel, false)?.blocks;
  const after = update.state.field(blockModel, false)?.blocks;
  if (!before || !after) return null;
  const head = update.state.selection.main.head;
  const now = blockAt(after, head);
  const was = blockAt(before, update.startState.selection.main.head);
  if (!now || !was || (now.kind === was.kind && now.level === was.level)) return null;
  return { kind: "transform", lead: { from: now.from, to: now.to } };
}

/// Dove sta un blocco, detto come il trascinamento: «Posizione 4 di 14, in
/// «I conti»», con la sezione (il titolo prima di lui, lui escluso).
export function placePhrase(state: EditorState, blocks: readonly Block[], index: number): string {
  const sibs = siblingsOf(blocks, index);
  const block = blocks[index]!;
  const n = String(sibs.indexOf(index) + 1);
  const total = String(sibs.length);
  const section = sectionAt(state, blocks, block.from, { from: block.from, to: block.to });
  return section === null
    ? liveStrings.t("blocks.drag.place", { n, total })
    : liveStrings.t("blocks.drag.place.in", { n, total, name: section });
}

/// La frase della regione viva per un gesto, nel documento nuovo.
export function gesturePhrase(state: EditorState, gesture: BlockGesture): string | null {
  // Una frase vuota: il gesto si vede e non si dice (un trascinamento annullato).
  if (gesture.say !== undefined) return gesture.say || null;
  const blocks = state.field(blockModel, false)?.blocks;
  const lead = gesture.lead && blocks ? blockAt(blocks, gesture.lead.from) : null;
  switch (gesture.kind) {
    case "drop":
    case "swap": {
      if (!lead || !blocks) return liveStrings.t("blocks.moved");
      return placePhrase(state, blocks, blocks.indexOf(lead));
    }
    case "transform":
      return lead ? liveStrings.t("blocks.transformed", { kind: kindName(lead) }) : null;
    case "born":
      return liveStrings.t("blocks.born");
    case "gone":
      return liveStrings.t("blocks.gone");
    case "columns":
      return liveStrings.t("blocks.columned");
    default:
      return null;
  }
}

/// Le righe del documento nuovo dentro `range`.
function inside(range: { from: number; to: number } | undefined, pos: number): boolean {
  return !!range && pos >= range.from && pos <= range.to;
}

/// La casella cliccata pulsa in tre tappe; `moto` corre fra due pose, e le tre
/// tappe del prototipo (riga 4362) passano dalla Web Animations API, sulla
/// sola trasformazione. Spuntata, la spunta dentro cresce da 0,6 e appare: lo
/// pseudo-elemento che il CSS mostra già a riposo.
function checkPop(checkbox: HTMLInputElement): void {
  if (typeof checkbox.animate === "function") checkbox.animate(CHECK_KEYFRAMES, { duration: CHECK_MS });
  if (checkbox.checked) animate(checkbox, { pseudo: "::before", from: { opacity: 0, scale: 0.6 }, duration: TICK_MS, easing: TICK_EASING });
}

/// L'origine della trasformazione di `el` in px dal suo angolo.
function originPx(el: Element): [number, number] {
  const match = /^(-?[\d.]+)px (-?[\d.]+)px/.exec(getComputedStyle(el).transformOrigin ?? "");
  return match ? [Number(match[1]), Number(match[2])] : [0, 0];
}

/// Ciò che il plugin ha letto prima del gesto.
interface Before {
  readonly gesture: BlockGesture;
  readonly boxes: ReadonlyMap<string, Box>;
  readonly ghosts: ReadonlyMap<string, Ghost>;
  /// Le righe che una trasformazione ha colto ancora in corsa: la loro
  /// immagine si spegne dov'è mentre la riga nuova appare, perché a metà
  /// crescita la riga è più larga o più stretta del suo riquadro di riposo e
  /// ripartire dalla sola scala del testo ne farebbe saltare i bordi.
  readonly handoffs: ReadonlyMap<string, Ghost>;
  readonly ranges: readonly Changed[];
  readonly update: ViewUpdate;
  /// I fondi colorati di prima, per il colore.
  readonly tints: readonly { left: number; top: number; width: number; height: number; color: string }[];
}

class BlockMotion {
  readonly life = openLifetime();
  /// La regione viva dei gesti.
  readonly live = document.createElement("div");
  /// Ciò che sta sopra le righe senza essere un segno del livello: le
  /// passate del colore.
  readonly float = document.createElement("div");
  /// Dove posano le immagini delle righe che se ne vanno: un contenuto finto,
  /// perché prendano la pelle delle righe vere.
  readonly ghostLayer = document.createElement("div");
  private alternate = false;
  /// Il cursore morbido: lo spostamento visibile del livello dei cursori.
  private cursorX: SpringValue | null = null;
  private cursorY: SpringValue | null = null;
  private lastEdit = 0;
  /// Ciò che `play` ha letto e che `flush` anima.
  private pending: Before | null = null;
  /// Le corse delle righe dell'ultimo gesto, finché durano.
  private lines: readonly Motion[] = [];

  constructor(readonly view: EditorView) {
    this.live.className = "cm-fub-block-live";
    this.live.setAttribute("aria-live", "polite");
    this.live.setAttribute("aria-atomic", "true");
    this.float.className = "cm-fub-block-float";
    this.float.setAttribute("aria-hidden", "true");
    this.ghostLayer.className = view.contentDOM.className;
    this.ghostLayer.style.padding = "0";
    this.float.append(this.ghostLayer);
    view.dom.append(this.live);
    view.scrollDOM.append(this.float);
    this.life.add(() => {
      this.live.remove();
      this.float.remove();
    });
  }

  /// La pagina che arriva: copertina, icona e titolo entrano uno dopo l'altro.
  /// Soltanto col gesto che porta a Scrittura (`pageArrives`): una nota che si
  /// apre, o una linguetta che torna, mostra la pagina ferma, e un gesto
  /// invertito a metà non la fa ripartire da zero.
  arrive(): void {
    if (motionLevel() === "reduced") return;
    const parts = this.view.contentDOM.querySelectorAll(".cm-fub-page-cover, .cm-fub-page-icon, .cm-fub-page-title");
    stagger(parts, (el) => animate(el, { from: { y: ARRIVE_Y, opacity: 0 }, spring: "wide" }), { each: EACH_MS, max: STAGGER_MAX });
  }

  update(update: ViewUpdate): void {
    if (update.docChanged) this.lastEdit = Date.now();
    if (update.transactions.some((tr) => tr.effects.some((effect) => effect.is(pageArrives)))) {
      this.view.requestMeasure({ read: () => null, write: () => this.arrive() });
    }
    // La selezione di blocchi che si spegne: il livello toglie i suoi
    // riquadri, e la loro immagine si spegne da dov'era, anche a metà entrata.
    if (update.startState.field(blockSelection, false) && !update.state.field(blockSelection, false)) {
      for (const mark of Array.from(this.view.scrollDOM.querySelectorAll<HTMLElement>(".cm-fub-block-mark"))) {
        prepareExit(mark).play({ layer: this.float, to: { opacity: 0 }, duration: GONE_MS, easing: "ease-out" });
      }
    }
    const told = update.transactions.map((tr) => tr.annotation(blockGesture)).find((each) => each !== undefined);
    const gesture = told ?? (update.docChanged ? inferGesture(update) : null);
    if (gesture) {
      const phrase = gesturePhrase(update.state, gesture);
      if (phrase) this.say(phrase);
      this.play(update, gesture);
    } else if (update.docChanged) {
      this.settle();
    } else if (update.selectionSet) {
      this.glide(update);
    }
  }

  /// Una battuta che non è un gesto, mentre le righe dell'ultimo arrivano
  /// ancora (una lettera scritta subito dopo Invio): le righe vanno subito al
  /// loro posto, prima che CodeMirror le ridisegni e rimisuri il cursore. Il
  /// testo in cui si scrive sta fermo, e il cursore è dove va la lettera.
  settle(): void {
    const lines = this.lines;
    this.lines = [];
    for (const motion of lines) motion.finish();
  }

  say(text: string): void {
    // Una frase uguale alla precedente si rilegge: cambia di uno spazio.
    this.alternate = !this.alternate;
    this.live.textContent = this.alternate ? text : `${text} `;
  }

  play(update: ViewUpdate, gesture: BlockGesture): void {
    // Col moto ridotto niente si muove, come nel prototipo (`if (!reduced())`):
    // resta la frase della regione viva, già detta.
    if (motionLevel() === "reduced") return;
    const view = this.view;
    const ranges = changedRanges(update.changes);
    // Il DOM è ancora quello di prima.
    const old = visibleBoxes(view, (pos) => gesture.kind === "transform" && ranges.some((range) => pos >= range.fromA && pos <= range.toA));
    const boxes = new Map(old.map((box) => [box.key, box]));
    // Prima le righe che una trasformazione coglie in corsa: la loro immagine
    // fa anche da uscita, se poi nessuna riga nuova viene da loro.
    const handoffs = new Map<string, Ghost>();
    if (gesture.kind === "transform") {
      for (const box of old) if (box.font > 0 && liveState(box.el)) handoffs.set(box.key, prepareExit(box.el));
    }
    const ghosts = new Map<string, Ghost>();
    if (!gesture.origin) {
      for (const box of old) {
        if (handoffs.has(box.key)) continue;
        // Una riga che comincia dentro un tratto tolto, o subito dopo: se
        // nessuna riga nuova viene da lei, se ne va (lo si sa soltanto dopo,
        // ma l'immagine si prende adesso).
        const removed = ranges.some((range) => range.toA > range.fromA && box.pos >= range.fromA && box.pos <= range.toA);
        const hidden = gesture.hides && box.pos >= gesture.hides.from && box.pos <= gesture.hides.to;
        if (removed || hidden) ghosts.set(box.key, prepareExit(box.el));
      }
    }
    const tints = gesture.kind === "color" ? this.readTints(update, ranges) : [];
    const before: Before = { gesture, boxes, ghosts, handoffs, ranges, update, tints };
    // Il DOM nuovo si legge appena CodeMirror lo ha scritto (`flush`, da
    // `updateListener`): letto più tardi, un gesto che ne interrompe un altro
    // salterebbe. Le corse partono poi nel ciclo delle misure, prima del
    // fotogramma.
    this.pending = before;
  }

  /// Il gesto in sospeso, col DOM ormai quello nuovo.
  ///
  /// I riquadri di dopo si leggono subito; le corse partono appena finito il
  /// ciclo delle misure che CodeMirror ha già chiesto per questa battuta, prima
  /// del fotogramma. In quel ciclo il livello dei cursori legge le righe, anche
  /// più volte (una riga che cambia altezza ne chiede un'altra lettura): devono
  /// essere ferme. Fatte partire prima, la riga nata (8 px più su) o quella che
  /// scivola sarebbero lette in corsa, e il cursore resterebbe dove la riga
  /// stava in quel momento finché un'altra battuta non lo ridisegna.
  flush(): void {
    const before = this.pending;
    this.pending = null;
    if (!before) return;
    const after = this.measureAfter(before);
    this.view.requestMeasure({
      read: () => null,
      // Il microtask gira quando il ciclo intero è finito, e prima del disegno.
      write: () => queueMicrotask(() => {
        if (!this.life.closed) this.animate(before, after);
      }),
    });
  }

  /// Il cursore ridisegnato mentre una riga era in corsa (una lettera scritta
  /// subito dopo Invio) è rimasto dove la riga stava allora. A corse finite,
  /// se il cursore disegnato non è dove CodeMirror mette la testa della
  /// selezione, una transazione con la stessa selezione, fuori dalla
  /// cronologia, fa ridisegnare il livello. Di solito coincide, e non succede
  /// niente.
  ///
  /// Uno scarto visto si riguarda al giro dopo dello stesso ciclo (`confirm`):
  /// al primo il livello dei cursori può non aver ancora scritto il cursore di
  /// una battuta appena arrivata.
  realignCursor(confirm = false): void {
    if (this.life.closed) return;
    this.view.requestMeasure({
      key: confirm ? realignConfirmKey : realignKey,
      read: (view) => {
        const layerEl = view.scrollDOM.querySelector<HTMLElement>(":scope > .cm-cursorLayer");
        const main = view.state.selection.main;
        // Lo scivolare del cursore morbido sposta il livello apposta.
        if (!layerEl || layerEl.style.translate || !main.empty) return false;
        const drawn = layerEl.querySelector(".cm-cursor-primary")?.getBoundingClientRect();
        const head = view.coordsAtPos(main.head, main.assoc || 1);
        if (!drawn || !head || drawn.height === 0) return false;
        return Math.abs(drawn.top - head.top) > CURSOR_SLACK || Math.abs(drawn.left - head.left) > CURSOR_SLACK;
      },
      // Dentro il ciclo delle misure CodeMirror non accetta transazioni: la
      // si manda appena il ciclo è finito.
      write: (stale, view) => {
        if (!stale) return;
        if (!confirm) {
          this.realignCursor(true);
          return;
        }
        queueMicrotask(() => {
          if (!this.life.closed) view.dispatch({ selection: view.state.selection, annotations: Transaction.addToHistory.of(false) });
        });
      },
    });
  }

  /// Il fondo colorato delle righe che il colore tocca, prima del gesto.
  readTints(update: ViewUpdate, ranges: readonly Changed[]): Before["tints"] {
    const out: { left: number; top: number; width: number; height: number; color: string }[] = [];
    for (const range of ranges) {
      const line = this.view.domAtPos(range.fromA).node;
      const el = line instanceof HTMLElement ? line : line.parentElement;
      const row = el?.closest(".cm-line");
      if (!row) continue;
      for (const mark of Array.from(row.querySelectorAll<HTMLElement>("[class*='fub-bg-']"))) {
        const color = getComputedStyle(mark).backgroundColor;
        for (const rect of Array.from(mark.getClientRects())) {
          out.push({ left: rect.left, top: rect.top, width: rect.width, height: rect.height, color });
        }
      }
    }
    void update;
    return out;
  }

  /// I riquadri di dopo, a corse ferme: una corsa viva sull'elemento che
  /// CodeMirror ha tenuto ripartirebbe da dov'è, non dal posto vecchio.
  measureAfter(before: Before): { boxes: Box[]; live: Map<Element, ReturnType<typeof liveState>> } {
    const live = new Map<Element, ReturnType<typeof liveState>>();
    for (const child of Array.from(this.view.contentDOM.children)) {
      const state = liveState(child);
      if (!state) continue;
      live.set(child, state);
      halt(child);
    }
    const transform = before.gesture.kind === "transform";
    const lead = before.gesture.lead;
    return {
      boxes: visibleBoxes(this.view, (pos) => transform && (inside(lead, pos) || before.ranges.some((range) => pos >= range.fromB && pos <= range.toB))),
      live,
    };
  }

  animate(before: Before, after: { boxes: Box[]; live: Map<Element, ReturnType<typeof liveState>> }): void {
    const { gesture, boxes, ghosts, handoffs, update } = before;
    const reduced = motionLevel() === "reduced";
    if (gesture.far) {
      this.arriveFar(gesture.lead);
      return;
    }
    const matched = new Set<string>();
    const born: Box[] = [];
    const moves: { box: Box; from: Pose; typed: boolean }[] = [];
    const pairs: { box: Box; was: Box; lead: boolean }[] = [];
    for (const box of after.boxes) {
      const origin = originOf(update, before.ranges, gesture, box.pos);
      const was = origin === null ? undefined : boxes.get(boxKey(box.el, origin));
      if (origin === null || (!was && !reduced && origin !== null && this.bornHere(before, box.pos))) {
        born.push(box);
        continue;
      }
      if (!was) continue;
      matched.add(was.key);
      pairs.push({ box, was, lead: inside(gesture.lead, box.pos) });
    }
    // L'immagine sollevata era il protagonista intero, scalato dal suo bordo
    // alto: ogni sua riga riparte da dove si vedeva lì dentro.
    const leadTop = Math.min(...pairs.filter((pair) => pair.lead).map((pair) => pair.was.top));
    for (const { box, was, lead } of pairs) {
      const lift = lead && gesture.lift ? gesture.lift : null;
      // Le righe del blocco che ha cambiato specie: misurate col carattere.
      const typed = gesture.kind === "transform" && was.font > 0 && box.font > 0;
      const scale = lift ? lift.scale ?? 1 : 1;
      const [ox, oy] = scale !== 1 ? originPx(box.el) : [0, 0];
      const top = lift ? leadTop + lift.y + scale * (was.top - leadTop) : was.top;
      const x = was.left + (lift?.x ?? 0) - box.left - ox * (1 - scale);
      const y = top - box.top - oy * (1 - scale);
      const live = after.live.get(box.el);
      if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5 && scale === 1 && !live && !typed) continue;
      const handoff = handoffs.get(was.key);
      if (handoff) handoff.play({ layer: this.ghostLayer, to: { opacity: 0 }, duration: GONE_MS, easing: "ease-out" });
      // Le righe di un blocco alto che il blocco in mano non mostrava (oltre
      // il suo taglio) entrano in dissolvenza mentre scendono.
      const clipped = lift?.clip !== undefined && was.top - leadTop >= lift.clip;
      moves.push({ box, typed, from: { x, y, ...(scale !== 1 ? { scale } : {}), ...(typed ? TYPE_FROM : {}), ...(handoff || clipped ? { opacity: 0 } : {}) } });
    }
    const leaving = [...ghosts, ...handoffs].filter(([key]) => !matched.has(key)).map(([, ghost]) => ghost);
    const exit = gesture.kind === "fold" ? FOLD_MS : GONE_MS;
    const crowd = moves.length > MOVING_MAX;
    // Chi se ne va: in dissolvenza alzandosi, entro il tempo dell'uscita.
    for (const ghost of leaving) ghost.play({ layer: this.ghostLayer, to: { y: GONE_Y, opacity: 0 }, duration: exit, easing: "linear" });
    const rising = leaving.length > 0;
    const lines: Motion[] = [];
    for (const { box, from, typed } of moves) {
      const live = after.live.get(box.el);
      if (crowd) {
        animate(box.el, { from: { opacity: 0.4 }, duration: CROWD_MS, easing: "ease-out" });
        continue;
      }
      lines.push(animate(box.el, {
        from,
        ...(live ? { velocity: live.velocity } : {}),
        // Il blocco che cambia specie riappare col suo tempo; chi sale al posto
        // di ciò che esce finisce col tempo dell'uscita; la posa e lo scambio
        // hanno il loro tempo, lo stesso per tutte le righe.
        ...(typed
          ? { duration: TYPE_MS, easing: SWAP_EASING }
          : rising
            ? { delay: RISE_DELAY, duration: exit - RISE_DELAY, easing: "ease-out" }
            : gesture.kind === "drop"
              ? { duration: SETTLE_MS, easing: SETTLE_EASING }
              : gesture.kind === "swap" ? { duration: SWAP_MS, easing: SWAP_EASING } : { spring: "soft" }),
      }));
    }
    // Chi nasce sale di poco e appare; aprendo un ripiegabile, uno dopo
    // l'altro.
    lines.push(stagger(born, (box) => animate(box.el, {
      from: { y: BORN_Y, opacity: 0 },
      duration: BORN_MS,
      easing: "ease-out",
    }), { each: gesture.kind === "fold" ? EACH_MS : 0, max: STAGGER_MAX }));
    if (lines.some((motion) => motion.running)) {
      this.lines = lines;
      void Promise.all(lines.map((motion) => motion.finished)).then(() => {
        if (this.lines === lines) this.lines = [];
        this.realignCursor();
      });
    }
    if (reduced) return;
    this.extras(gesture, after.boxes, before);
  }

  /// Il blocco lasciato lontano: la vista lo ha già portato al centro (le
  /// misure prese prima dello scorrimento non valgono più), e le sue righe
  /// compaiono scendendo; i vicini non scorrono, come nel prototipo.
  arriveFar(lead: { from: number; to: number } | undefined): void {
    if (!lead) return;
    const lines: Motion[] = [];
    for (const child of Array.from(this.view.contentDOM.children)) {
      if (!(child instanceof HTMLElement) || isPageHeader(child)) continue;
      let pos: number;
      try {
        pos = this.view.posAtDOM(child, 0);
      } catch {
        continue;
      }
      if (inside(lead, pos)) lines.push(animate(child, { from: { y: FAR_Y, opacity: 0 }, duration: FAR_MS, easing: "ease-out" }));
    }
    this.lines = lines;
  }

  /// Una riga del documento nuovo che nessuna riga vecchia in vista spiega,
  /// dentro un testo inserito: è nata ora anche se la posizione si riporta.
  bornHere(before: Before, pos: number): boolean {
    return before.gesture.kind === "fold" && !!before.gesture.lead && pos > before.gesture.lead.from && !before.boxes.has(`l${pos}`);
  }

  /// Ciò che ogni gesto aggiunge al moto delle righe.
  extras(gesture: BlockGesture, boxes: readonly Box[], before: Before): void {
    const leadBoxes = boxes.filter((box) => inside(gesture.lead, box.pos));
    switch (gesture.kind) {
      // La trasformazione non aggiunge niente: i segni nuovi (la casella, il
      // punto, l'icona) riappaiono col blocco, come nel prototipo.
      case "fold": {
        const arrow = leadBoxes[0]?.el.querySelector(".cm-fub-details-arrow");
        const open = arrow?.getAttribute("aria-expanded") === "true";
        if (arrow) animate(arrow, { from: { rotate: open ? -90 : 90 }, duration: ARROW_MS, easing: "ease" });
        break;
      }
      case "check":
        for (const box of leadBoxes) {
          for (const checkbox of Array.from(box.el.querySelectorAll<HTMLInputElement>(".cm-fub-checkbox"))) checkPop(checkbox);
        }
        break;
      case "columns":
        for (const box of boxes) {
          for (const label of Array.from(box.el.querySelectorAll(".cm-fub-column-label"))) {
            animate(label, { from: { scaleX: 0 }, spring: "soft" });
          }
        }
        break;
      case "color":
        this.retreat(before.tints, leadBoxes);
        break;
      default:
        break;
    }
  }

  /// La sagoma di un riquadro, nello scorrimento, alle coordinate della finestra.
  placed(className: string, rect: { left: number; top: number; width: number; height: number }): HTMLElement {
    const scroller = this.view.scrollDOM.getBoundingClientRect();
    const el = document.createElement("div");
    el.className = className;
    el.style.left = `${rect.left - scroller.left + this.view.scrollDOM.scrollLeft}px`;
    el.style.top = `${rect.top - scroller.top + this.view.scrollDOM.scrollTop}px`;
    el.style.width = `${rect.width}px`;
    el.style.height = `${rect.height}px`;
    this.float.append(el);
    return el;
  }

  /// Il fondo vecchio si ritira verso destra, sotto il nuovo che è già lì; il
  /// testo riceve una passata del colore nuovo che si spegne.
  retreat(tints: Before["tints"], boxes: readonly Box[]): void {
    for (const tint of tints) {
      const el = this.placed("cm-fub-block-tint", tint);
      el.style.background = tint.color;
      this.removeAfter(el, animate(el, { from: { scaleX: 1 }, to: { scaleX: 0 }, spring: "snap" }));
    }
    for (const box of boxes) {
      const el = this.placed("cm-fub-block-pass", box);
      this.removeAfter(el, animate(el, { from: { opacity: 0.5 }, to: { opacity: 0 }, duration: 360, easing: "ease-out" }));
    }
  }

  removeAfter(el: HTMLElement, motion: Motion): void {
    if (!motion.running) {
      el.remove();
      return;
    }
    void motion.finished.then(() => el.remove());
  }

  /// Il cursore morbido: il livello dei cursori parte da dove si vedeva e
  /// scivola al posto nuovo. Mai durante una raffica di battute, mai col moto
  /// ridotto, mai per un salto più lungo della vista.
  glide(update: ViewUpdate): void {
    const view = this.view;
    if (!update.state.facet(softCursor) || motionLevel() === "reduced" || Date.now() - this.lastEdit < BURST_MS) return;
    const layerEl = view.scrollDOM.querySelector<HTMLElement>(":scope > .cm-cursorLayer");
    const cursor = layerEl?.querySelector(".cm-cursor-primary");
    if (!layerEl || !cursor) return;
    // Letto qui, prima che CodeMirror ridisegni i cursori: è dove il
    // cursore si vede adesso, scivolata in corso compresa (il livello è già
    // spostato di quanto la molla segna).
    const was = cursor.getBoundingClientRect();
    view.requestMeasure({
      read: (v) => v.coordsAtPos(v.state.selection.main.head),
      write: (now) => {
        if (!now) return;
        // Il livello riparte da dove si vedeva: lo scarto fra lì e il posto
        // nuovo, che la molla riporta a zero.
        const dx = was.left - now.left;
        const dy = was.top - now.top;
        if (Math.abs(dy) > view.scrollDOM.clientHeight || (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5)) return;
        const write = (): void => {
          const x = this.cursorX?.get() ?? 0;
          const y = this.cursorY?.get() ?? 0;
          layerEl.style.translate = Math.abs(x) < 0.05 && Math.abs(y) < 0.05 ? "" : `${x}px ${y}px`;
        };
        this.cursorX ??= springValue({ spring: "soft", initial: 0, onUpdate: write, lifetime: this.life });
        this.cursorY ??= springValue({ spring: "soft", initial: 0, onUpdate: write, lifetime: this.life });
        this.cursorX.jump(dx);
        this.cursorY.jump(dy);
        this.cursorX.set(0);
        this.cursorY.set(0);
      },
    });
  }

  destroy(): void {
    this.life.close();
  }
}

export const blockMotion = ViewPlugin.fromClass(BlockMotion);

/// Dice `text` nella regione viva dei gesti: il trascinamento annuncia lì
/// ogni cambio di posto, senza una transazione.
export function announceGesture(view: EditorView, text: string): void {
  view.plugin(blockMotion)?.say(text);
}

/// Chiamato da CodeMirror a DOM aggiornato, nella stessa battuta del gesto.
const flushMotion = EditorView.updateListener.of((update) => update.view.plugin(blockMotion)?.flush());

// ── La posa del trascinamento ────────────────────────────────────────────────

/// Ciò che il trascinamento tiene fermo finché dura: le righe del blocco in
/// mano, invisibili al loro posto, e le righe scostate per aprire il posto.
/// Sta nelle decorazioni perché CodeMirror riscrive gli attributi delle
/// righe: una proprietà messa a mano non durerebbe.
export interface DragPose {
  /// Il blocco in mano, le cui righe restano invisibili.
  readonly lifted: { readonly from: number; readonly to: number } | null;
  /// I tratti di righe scostate e di quanto (px), senza sovrapporsi; le
  /// decorazioni li scrivono soltanto sulle righe in vista.
  readonly parted: readonly PartedRun[] | null;
}

/// Un tratto di righe che scivola di `dy` px.
export interface PartedRun {
  readonly from: number;
  readonly to: number;
  readonly dy: number;
}

/// Di quanto si vede scostata, nella posa, la riga che comincia in `pos`.
export function partedShift(parted: DragPose["parted"], pos: number): number {
  if (!parted) return 0;
  for (const run of parted) if (pos >= run.from && pos <= run.to) return run.dy;
  return 0;
}

function sameParted(a: DragPose["parted"], b: DragPose["parted"]): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((run, i) => run.from === b[i]!.from && run.to === b[i]!.to && run.dy === b[i]!.dy);
}

/// Due pose uguali: il trascinamento non ridice ciò che c'è già.
export function samePose(a: DragPose, b: DragPose): boolean {
  return a.lifted?.from === b.lifted?.from && a.lifted?.to === b.lifted?.to && sameParted(a.parted, b.parted);
}

export const setDragPose = StateEffect.define<DragPose | null>();

/// Il gesto che porta la nota in Scrittura da un'altra modalità: la pagina
/// arriva (`BlockMotion.arrive`). Lo manda la superficie dopo il cambio.
export const pageArrives = StateEffect.define<null>();

const STILL: DragPose = { lifted: null, parted: null };

export const dragPose = StateField.define<DragPose>({
  create: () => STILL,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setDragPose)) return effect.value ?? STILL;
    // Il testo cambia sotto un trascinamento soltanto da fuori: la posa si
    // scioglie, e il trascinamento la ricalcola al prossimo movimento.
    return tr.docChanged ? STILL : value;
  },
});

const LIFTED = Decoration.line({ class: "cm-fub-block-lifted" });

/// Una decorazione per ogni riga di `[from, to]`.
function eachLine(doc: Text, from: number, to: number, deco: Decoration, out: Range<Decoration>[]): void {
  for (let pos = Math.max(0, from); pos <= Math.min(to, doc.length);) {
    const line = doc.lineAt(pos);
    out.push(deco.range(line.from));
    pos = line.to + 1;
  }
}

/// Le decorazioni della posa, soltanto sulle righe in vista: un tratto
/// scostato può arrivare in fondo a una nota lunga, e le righe che entrano in
/// vista scorrendo vanno scostate anche loro.
function poseSet(view: EditorView): DecorationSet {
  const state = view.state;
  const pose = state.field(dragPose);
  if (pose === STILL) return Decoration.none;
  const { from: lo, to: hi } = view.viewport;
  const out: Range<Decoration>[] = [];
  if (pose.lifted) eachLine(state.doc, Math.max(lo, pose.lifted.from), Math.min(hi, pose.lifted.to), LIFTED, out);
  for (const run of pose.parted ?? []) {
    if (run.dy === 0) continue;
    const parted = Decoration.line({ attributes: { style: `translate: 0 ${run.dy}px` } });
    eachLine(state.doc, Math.max(lo, run.from), Math.min(hi, run.to), parted, out);
  }
  return Decoration.set(out, true);
}

const poseDecorations = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) {
    this.decorations = poseSet(view);
  }
  update(update: ViewUpdate): void {
    const was = update.startState.field(dragPose);
    const now = update.state.field(dragPose);
    if (was !== now || (now !== STILL && update.viewportChanged)) this.decorations = poseSet(update.view);
  }
}, { decorations: (plugin) => plugin.decorations });

// ── La selezione di blocchi, sopra le righe ─────────────────────────────────

/// Un riquadro della selezione. `delay` c'è soltanto per chi è appena
/// entrato nella selezione: chi è ridisegnato per altre ragioni non rientra.
class SelectedMarker implements LayerMarker {
  constructor(
    readonly key: number,
    readonly left: number,
    readonly top: number,
    readonly width: number,
    readonly height: number,
    readonly delay: number | null,
  ) {}

  draw(): HTMLElement {
    const el = document.createElement("div");
    el.className = "cm-fub-block-mark";
    this.place(el);
    if (this.delay !== null) animate(el, { from: { opacity: 0 }, delay: this.delay, spring: "snap" });
    return el;
  }

  place(el: HTMLElement): void {
    el.style.left = `${this.left}px`;
    el.style.top = `${this.top}px`;
    el.style.width = `${this.width}px`;
    el.style.height = `${this.height}px`;
  }

  update(el: HTMLElement, prev: LayerMarker): boolean {
    if (!(prev instanceof SelectedMarker) || prev.key !== this.key) return false;
    this.place(el);
    return true;
  }

  eq(other: LayerMarker): boolean {
    return other instanceof SelectedMarker && other.key === this.key &&
      other.left === this.left && other.top === this.top && other.width === this.width && other.height === this.height;
  }
}

/// I blocchi selezionati l'ultima volta che il livello li ha disegnati, per
/// vista: chi c'era già non rientra.
const lastSelected = new WeakMap<EditorView, ReadonlySet<number>>();

/// Dove sta una riga, in alto e in basso, dall'inizio del documento. Un
/// widget di blocco che sostituisce la riga (una scheda viva) dice da sé
/// dove sono i suoi bordi (`coordsAtPos`, cioè `WidgetType.coordsAt`): la
/// riga di CodeMirror ne comprende anche l'aria intorno, che il velo non
/// copre. I widget di blocco attaccati alla riga, prima o dopo (la testata
/// della pagina sopra la prima riga: titolo e proprietà), CodeMirror li
/// conta nella riga, ma non sono del blocco: il velo li lascia fuori, sennò
/// chi seleziona il primo paragrafo vede scelta tutta la pagina (IMP-6106).
function rowExtent(view: EditorView, line: BlockInfo): { top: number; bottom: number } {
  const parts: readonly BlockInfo[] = Array.isArray(line.type) ? line.type : [line];
  let first = 0;
  while (first < parts.length - 1 && parts[first]!.type === BlockType.WidgetBefore) first++;
  let last = parts.length - 1;
  while (last > first && parts[last]!.type === BlockType.WidgetAfter) last--;
  const head = parts[first]!;
  const tail = parts[last]!;
  if (head === tail && head.type === BlockType.WidgetRange) {
    const box = view.coordsAtPos(head.from, 1);
    if (box && box.bottom > box.top) return { top: box.top - view.documentTop, bottom: box.bottom - view.documentTop };
  }
  return { top: head.top, bottom: tail.bottom };
}

/// I riquadri dei blocchi selezionati in vista, dall'inizio della prima riga
/// alla fine dell'ultima e larghi quanto il contenuto; chi entra ora entra
/// uno dopo l'altro.
export function selectedMarkers(view: EditorView): readonly LayerMarker[] {
  const state = view.state;
  const value = state.field(blockSelection, false);
  const before = lastSelected.get(view) ?? new Set<number>();
  const now = new Set<number>();
  const out: LayerMarker[] = [];
  const run = value ? runOfSelection(state.field(blockModel).blocks, value) : null;
  if (run) {
    const blocks = state.field(blockModel).blocks;
    const scroller = view.scrollDOM.getBoundingClientRect();
    const content = view.contentDOM.getBoundingClientRect();
    // L'origine del livello, come la calcola CodeMirror.
    const left = content.left - scroller.left + view.scrollDOM.scrollLeft;
    const top = view.documentTop - scroller.top + view.scrollDOM.scrollTop;
    // Il velo copre la colonna del testo, non il margine del foglio: lo
    // dicono i rientri del contenuto e delle righe.
    const pads = [view.contentDOM, view.contentDOM.querySelector(".cm-line")].map((el) => (el ? getComputedStyle(el) : null));
    const inset = pads.reduce((sum, style) => sum + (parseFloat(style?.paddingLeft ?? "") || 0), 0);
    const width = content.width - inset - pads.reduce((sum, style) => sum + (parseFloat(style?.paddingRight ?? "") || 0), 0);
    const reduced = motionLevel() === "reduced";
    let fresh = 0;
    for (const index of siblingsOf(blocks, run.first).filter((i) => i >= run.first && i <= run.last)) {
      const block = blocks[index]!;
      if (block.to < view.viewport.from || block.from > view.viewport.to) continue;
      const first = rowExtent(view, view.lineBlockAt(Math.max(block.from, view.viewport.from)));
      const last = rowExtent(view, view.lineBlockAt(Math.min(block.to, view.viewport.to)));
      now.add(block.from);
      const delay = before.has(block.from) || reduced ? null : Math.min(fresh++, STAGGER_MAX - 1) * EACH_MS;
      out.push(new SelectedMarker(block.from, left + inset, top + first.top, width, last.bottom - first.top, delay));
    }
  }
  lastSelected.set(view, now);
  return out;
}

const selectionLayer = layer({
  above: true,
  class: "cm-fub-block-layer",
  // Una battuta senza selezione di blocchi non chiede nemmeno una misura.
  updateOnDocViewUpdate: false,
  update(update) {
    const now = update.state.field(blockSelection, false);
    const was = update.startState.field(blockSelection, false);
    if (!now && !was) return false;
    return now !== was || update.docChanged || update.viewportChanged || update.geometryChanged;
  },
  markers: selectedMarkers,
});

export const blockMotionExtension: Extension = [
  dragPose,
  poseDecorations,
  selectionLayer,
  blockMotion,
  flushMotion,
  EditorView.baseTheme({
    // Le righe si scalano dal loro angolo: un titolo cresce dal suo inizio.
    ".cm-content > .cm-line": { transformOrigin: "0 0" },
    ".cm-fub-block-live": {
      position: "absolute",
      width: "1px",
      height: "1px",
      overflow: "hidden",
      clipPath: "inset(50%)",
      whiteSpace: "nowrap",
    },
    ".cm-fub-block-float": { position: "absolute", top: "0", left: "0", width: "0", height: "0", pointerEvents: "none", zIndex: "151" },
    ".cm-fub-block-tint, .cm-fub-block-pass": { position: "absolute", pointerEvents: "none", borderRadius: "4px" },
    ".cm-fub-block-tint": { transformOrigin: "100% 50%" },
    ".cm-fub-block-pass": { opacity: "0" },
    ".cm-fub-block-mark": { position: "absolute", pointerEvents: "none", borderRadius: "4px" },
    ".cm-fub-block-lifted": { opacity: "0" },
  }),
];
