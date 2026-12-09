// La riga dei suggerimenti (E6): al centro della banda, in grigio, i tasti
// utili per ciò che si sta facendo. «Ctrl B grassetto · Ctrl I corsivo ·
// Ctrl K collega» con del testo scelto, «/ inserisce un blocco · @ persone e
// date» su una riga qualunque.
//
// La porta sta in `editors/core/hints.ts`: chi ha il fuoco (un editor, il suo
// «/») apre una fonte e dice che cosa sta facendo come elenco di voci: un id di
// comando con la frase che lo accompagna, o un tasto che non è un comando (le
// frecce di un elenco, il «/» che si scrive). Qui c'è la riga, che si abbona
// alla porta e scrive i comandi coi tasti **della persona**:
// l'accordo di `allCommands()`, cambiato nelle Preferenze o dichiarato, letto
// con `displayBinding` e scritto come lo scrive il prototipo, coi tasti separati
// da uno spazio e i nomi della lingua («Ctrl Invio», «Maiusc», `ui/spoken-keys.ts`,
// UX-005). Una scorciatoia tolta dalla persona toglie la voce; due
// comandi sullo stesso tasto lasciano la voce a quello che il tasto esegue.
//
// La riga cambia dopo una pausa breve, non a ogni battuta né a ogni freccia: la
// fonte avvisa (`changed`, che conta un cambiamento e basta), e la riga rilegge
// il contesto solo quando chi scrive si ferma. Nessuna IPC: l'impostazione
// `editor.hints` si legge al montaggio e quando cambia.
//
// Finché la riga sa già che si riscriverà da sé (una pausa in corso, la
// lettura dell'impostazione in volo) porta `data-pending`: chi la guarda da
// fuori, un test o chi fotografa la finestra, aspetta che l'attributo se ne
// vada invece di indovinare un tempo.
//
// È `aria-hidden`: i gesti si annunciano da sé (il grassetto messo, il blocco
// scelto), la riga no. Non c'è al telefono né sotto i 620 px (`frame.css`).
import { currentHints, type HintItem, onHintsChanged } from "../../../editors/core/hints";
import { settings } from "../../../host/query";
import { onLanguage } from "../../../i18n/strings";
import { onEvent } from "../../../state/kernel";
import {
  allCommands,
  type CommandEntry,
  displayBinding,
  foldedChord,
  keyboardPlatform,
  type KeyboardPlatform,
  keyName,
  modifierName,
  onKeyOverridesLoaded,
  parseChords,
} from "../../../ui/commands";
import type { Lifetime } from "../../../ui/lifetime";
import { Race } from "../../../ui/race";
import { spokenKeys } from "../../../ui/spoken-keys";

/// L'impostazione che accende e spegne la riga: spenta di serie, come nel
/// simulatore (`boot.js` 6), finché non la si accende.
export const HINTS_SETTING = "editor.hints";

/// L'attributo della riga quando dice soltanto una cosa del momento, coi
/// suggerimenti spenti: la riga di stato allora è un cartellino («float»).
export const HINTS_MOMENT_ATTRIBUTE = "data-moment";

/// Una voce senza tasti e senza comando: una frase del momento.
function isMoment(item: HintItem): boolean {
  return !("command" in item) && item.keys.length === 0;
}

/// La pausa senza cambiamenti dopo la quale la riga si riscrive (ms).
export const HINTS_PAUSE_MS = 300;

/// L'attributo che la riga porta mentre sta per riscriversi da sé.
export const HINTS_PENDING_ATTRIBUTE = "data-pending";

/// Una voce come la riga la scrive: i tasti già letti e la frase.
export interface HintPart {
  readonly keys: readonly string[];
  readonly say: string;
}

/// Un tasto come si legge: `Mod` è Ctrl (⌘ sul Mac), `Shift-ArrowUp` è
/// «Maiusc ↑», `/` resta `/`, `Escape` è «Esc».
function keyLabel(key: string, platform: KeyboardPlatform): string {
  const held = modifierName(key, platform);
  if (held !== null) return held;
  return parseChords(key) ? displayBinding(key, platform) : keyName(key, platform);
}

/// La chiave con cui due tasti si riconoscono uguali nella stessa riga.
function sameKey(binding: string): string {
  return foldedChord(binding) ?? binding.toLowerCase();
}

/// Le voci scritte coi tasti della persona. Una voce senza tasti non c'è; un
/// tasto si dice una volta sola per riga (la prima voce che lo usa).
export function resolveHints(
  items: readonly HintItem[],
  entries: readonly CommandEntry[] = allCommands(),
  platform: KeyboardPlatform = keyboardPlatform(globalThis.navigator?.platform ?? ""),
): HintPart[] {
  const byId = new Map<string, CommandEntry>();
  // Il primo comando per accordo è quello che il tasto esegue: `allCommands`
  // è già nell'ordine dell'arbitrato della tastiera.
  const winner = new Map<string, string>();
  for (const entry of entries) {
    if (!byId.has(entry.id)) byId.set(entry.id, entry);
    const binding = entry.binding;
    if (binding === null) continue;
    const chord = foldedChord(binding.split("||")[0]!.trim());
    if (chord !== null && !winner.has(chord)) winner.set(chord, entry.id);
  }
  const seen = new Set<string>();
  const out: HintPart[] = [];
  for (const item of items) {
    if ("command" in item) {
      const entry = byId.get(item.command);
      let binding: string | null;
      let mine = false;
      if (entry?.binding) {
        binding = entry.binding.split("||")[0]!.trim();
        mine = true;
      } else if (entry && entry.declared) {
        // Dichiarato e tolto dalla persona: la scorciatoia non c'è più.
        binding = null;
      } else binding = item.chord ?? null;
      if (!binding) continue;
      // Il tasto lo esegue un altro comando: non è il tasto di questo.
      const chord = foldedChord(binding);
      if (mine && chord !== null && winner.get(chord) !== item.command) continue;
      const key = sameKey(binding);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ keys: [spokenKeys(displayBinding(binding, platform), "word")], say: item.say });
    } else {
      if (item.keys.length === 0) {
        if (item.say !== "") out.push({ keys: [], say: item.say });
        continue;
      }
      const fresh = item.keys.filter((key) => !seen.has(sameKey(key)));
      if (fresh.length === 0 || fresh.length !== item.keys.length) continue;
      for (const key of fresh) seen.add(sameKey(key));
      out.push({ keys: fresh.map((key) => spokenKeys(keyLabel(key, platform), "word")), say: item.say });
    }
  }
  return out;
}

/// Disegna le voci come una riga di testo, quella del prototipo: un `kbd` per
/// tasto (attaccati, «↑↓»), uno spazio e la frase, « · » fra una voce e
/// l'altra. Gli spazi sono caratteri veri, non margini: la riga si legge e si
/// misura come il testo che è.
function drawParts(element: HTMLElement, parts: readonly HintPart[]): void {
  const children: Node[] = [];
  parts.forEach((part, index) => {
    const item = document.createElement("span");
    item.className = "status-hints-item";
    for (const key of part.keys) {
      const kbd = document.createElement("kbd");
      kbd.className = "status-hints-key";
      kbd.textContent = key;
      item.append(kbd);
    }
    const say = document.createElement("span");
    say.className = "status-hints-say";
    say.textContent = part.say;
    if (part.keys.length > 0) item.append(" ", say);
    else item.append(say);
    if (index > 0) {
      const dot = document.createElement("span");
      dot.className = "status-hints-dot";
      // Spazi che non si perdono: la voce e il punto sono blocchi in riga, ai
      // cui bordi uno spazio normale sparirebbe.
      dot.textContent = "\u00a0·\u00a0";
      children.push(dot);
    }
    children.push(item);
  });
  element.replaceChildren(...children);
}

/// Nasconde dalla fine le voci che non ci stanno: una voce o c'è intera o non
/// c'è, mai «Ctrl+B gras…». La somma delle celle (T55) e le voci della
/// superficie prendono il loro posto, e la riga cede. Solo scritture: le
/// larghezze arrivano dall'osservatore dopo l'impaginazione del browser, mai
/// lette qui (leggerle costringerebbe a rifare subito il layout della pagina,
/// foglio compreso: con un disegno di 50 000 elementi 40–70 ms a volta).
function fit(element: HTMLElement, room: number, widths: WeakMap<Element, number>): void {
  if (room < 0) return;
  let used = 0;
  let cut = false;
  let dot: Element | undefined;
  for (const kid of element.children) {
    if (kid.classList.contains("status-hints-dot")) {
      dot = kid;
      continue;
    }
    const need = (widths.get(kid) ?? 0) + (dot ? (widths.get(dot) ?? 0) : 0);
    if (!cut && used + need <= room + 1) used += need;
    else cut = true;
    for (const each of dot ? [dot, kid] : [kid]) {
      if ((each as HTMLElement).hidden !== cut) (each as HTMLElement).hidden = cut;
    }
    dot = undefined;
  }
}

/// Monta la riga nella banda, prima di `before` (il lato destro). La banda ne
/// monta una per finestra; la riga ascolta la porta finché vive.
export function mountHintsRow(lifetime: Lifetime, band: HTMLElement, before: Element | null): HTMLElement {
  const element = document.createElement("span");
  element.id = "status-hints";
  element.className = "status-hints";
  element.setAttribute("aria-hidden", "true");
  if (before?.parentElement === band) band.insertBefore(element, before);
  else band.append(element);
  lifetime.add(() => element.remove());

  let on = false;
  let drawn = "";
  let parts: HintPart[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let changes = 0;
  let seen = 0;
  let reading = 0;
  // Lo spazio della riga e la larghezza di ogni voce, come li ha dati
  // l'ultimo giro dell'osservatore; -1 finché non è arrivato.
  let room = -1;
  const widths = new WeakMap<Element, number>();
  let observer: ResizeObserver | undefined;
  const watch = (): void => {
    if (!observer) return;
    observer.disconnect();
    observer.observe(element);
    for (const kid of element.children) observer.observe(kid);
  };

  // In attesa finché c'è un timer armato o una lettura in volo: la riga cambierà
  // ancora senza che nessuno la tocchi.
  const markPending = (): void => {
    const pending = !lifetime.closed && (timer !== undefined || reading > 0);
    if (pending === element.hasAttribute(HINTS_PENDING_ATTRIBUTE)) return;
    if (pending) element.setAttribute(HINTS_PENDING_ATTRIBUTE, "");
    else element.removeAttribute(HINTS_PENDING_ATTRIBUTE);
  };

  const draw = (): void => {
    if (lifetime.closed) return;
    // Con i suggerimenti spenti resta ciò che dura un momento e non è un
    // tasto (il nodo del grafo sotto il puntatore): il simulatore lo posa sul
    // fondo come cartellino (`statusFit`, `sheet.js` 172, «float»).
    const current = currentHints();
    const moment = !on && current !== null && current.items.length > 0 && current.items.every(isMoment);
    const context = on || moment ? current : null;
    parts = context ? resolveHints(context.items) : [];
    element.hidden = !on && !(moment && parts.length > 0);
    element.toggleAttribute(HINTS_MOMENT_ATTRIBUTE, moment);
    const id = context?.id ?? "";
    if (element.dataset.context !== id) {
      if (id) element.dataset.context = id;
      else delete element.dataset.context;
    }
    const signature = JSON.stringify(parts);
    if (signature === drawn) return;
    drawn = signature;
    drawParts(element, parts);
    fit(element, room, widths);
    watch();
  };
  // Un solo timer, che non si riarma a ogni battuta: una battuta conta e basta.
  // Alla scadenza, se nel frattempo è cambiato qualcosa, aspetta un'altra
  // pausa intera; se no ridisegna. Nessun orologio letto: la riga si ferma
  // dopo una pausa fra una e due volte `HINTS_PAUSE_MS`.
  const fire = (): void => {
    if (seen !== changes) {
      seen = changes;
      timer = setTimeout(fire, HINTS_PAUSE_MS);
      return;
    }
    timer = undefined;
    draw();
    markPending();
  };
  const schedule = (): void => {
    if (lifetime.closed) return;
    // Spenti, resta solo la frase del momento (il nodo sotto il puntatore):
    // il simulatore la scrive subito (`setHints`, `sheet.js` 166), e con la
    // pausa il cartellino direbbe il nodo di prima.
    if (!on) {
      clearTimeout(timer);
      timer = undefined;
      draw();
      markPending();
      return;
    }
    changes += 1;
    if (timer !== undefined) return;
    seen = changes;
    timer = setTimeout(fire, HINTS_PAUSE_MS);
    markPending();
  };
  lifetime.add(onHintsChanged(schedule));
  lifetime.add(() => {
    clearTimeout(timer);
    timer = undefined;
    element.removeAttribute(HINTS_PENDING_ATTRIBUTE);
  });

  // Una finestra più larga o più stretta, o voci nuove: l'osservatore dà le
  // misure già fatte dal browser, e la riga nasconde o rimostra le voci.
  // Una voce nascosta misura zero: vale la misura di quando si vedeva.
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver((entries) => {
      if (lifetime.closed) return;
      for (const entry of entries) {
        const width = entry.contentRect.width;
        if (entry.target === element) room = Math.round(width);
        else if (width > 0) widths.set(entry.target, width);
      }
      fit(element, room, widths);
    });
    watch();
    lifetime.add(() => observer?.disconnect());
  }

  const reads = new Race();
  lifetime.add(() => reads.cancel());
  const readSetting = (): void => {
    reading += 1;
    markPending();
    void reads
      .last(async (expected) => {
        const entries = await expected(settings().catch(() => null));
        if (lifetime.closed || !entries) return;
        on = entries.find((entry) => entry.spec.key === HINTS_SETTING)?.value === true;
        draw();
      })
      .finally(() => {
        reading -= 1;
        markPending();
      });
  };
  readSetting();
  lifetime.add(onEvent("setting_changed", ({ key }) => {
    if (key === HINTS_SETTING) readSetting();
  }));
  // Una scorciatoia cambiata: la mappa degli accordi la rilegge
  // `mountKeyOverrides`, una volta sola; la riga si ridisegna quando quella
  // lettura arriva, non prima, o direbbe il tasto vecchio.
  lifetime.add(onKeyOverridesLoaded(schedule));
  lifetime.add(onLanguage(() => {
    drawn = "";
    schedule();
  }));
  draw();
  return element;
}
