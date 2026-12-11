// Renderer del protocollo di UI dichiarativa (`UiNode`) in elementi DOM nativi,
// e il **riconciliatore** che li aggiorna invece di ricostruirli.
//
// È lo stesso percorso che useranno i plugin: il core descrive, il frontend
// disegna con i suoi componenti e il suo tema.
//
// # Perché non basta ridisegnare (§2.8)
//
// Prima della seduta 2 montare una view era `target.innerHTML = ""` più un
// albero nuovo, e con tre pannelli in sola lettura non si notava. Con i nodi di
// input del §2.1 è fatale: un campo di testo perde **focus e contenuto** a ogni
// `IndexUpdated`, cioè a ogni salvataggio — scrivere due lettere di fila
// diventa impossibile. Qui l'albero nuovo si confronta con quello vecchio e si
// aggiorna ciò che è cambiato:
//
// - i figli si accoppiano per **chiave** quando ce l'hanno, per posizione
//   quando non ce l'hanno. È la ragione per cui la chiave è nel contratto e non
//   una convenzione della shell: senza, l'identità di una riga è la sua
//   posizione, e una lista che si riordina si porta dietro focus e selezione
//   sbagliati;
// - un nodo che cambia **specie** si ricostruisce (non c'è niente da salvare);
// - un sottoalbero **uguale** a quello disegnato non si tocca (`unchanged`):
//   in WebKit anche un elemento rifatto identico invalida e ridisegna, e le
//   view si ridisegnano a ogni salvataggio;
// - un campo che ha il **focus** non si sovrascrive col valore del provider: chi
//   sta scrivendo ha ragione, e il provider vedrà il valore quando l'azione
//   scatta.
//
// # Chi raccoglie i campi (§2.7)
//
// Quando un'azione scatta, i valori dei campi «in vigore» si leggono dal DOM
// risalendo al form che la contiene (o alla radice della view, fuori da un
// form). Leggerli dal DOM e non da uno stato parallelo è deliberato: lo stato
// parallelo è la seconda verità che diverge appena il riconciliatore tocca un
// nodo, ed è esattamente ciò che questo file esiste per evitare.
//
// # Chi instrada le azioni (0118, e un piano più in su)
//
// Vale la stessa regola, applicata a due altezze: **in un riconciliatore, una
// chiusura non cattura ciò che il riconciliatore aggiorna**. L'azione di un
// nodo sta in `links` e la si legge quando l'evento scatta; l'handler di tutto
// l'albero sta in `Montaggio.corrente` e ci si arriva attraverso la `Porta`.
// Fuori da `mountTree` un `ActionHandler` non passa: dentro gira solo la porta,
// che per un contenitore è una sola per sempre.
//
// # Chi muove ciò che cambia posto (`setNodeMotion`)
//
// Il riconciliatore non anima niente: mette il DOM nello stato nuovo, subito.
// Ma è il solo a sapere, nell'istante in cui applica l'accoppiamento dei
// figli, chi resta, chi esce e chi entra — e dopo quell'istante la
// corrispondenza non si ricostruisce più da fuori, perché una foglia che resta
// è un elemento nuovo. Per questo c'è una giuntura: un gancio facoltativo, di
// serie assente, chiamato **prima** e **dopo** quel giro con i soli elementi.
// Chi lo installa misura, e il movimento è affar suo.
//
// Tre cose la giuntura non concede: i dati della view (passano elementi, non
// nodi `UiNode`), la facoltà di fermare o rimandare una patch (non torna
// niente e non si aspetta nessuno), e quella di romperla (ciò che il gancio
// lancia muore lì). Senza gancio `children` non fa un passo in più.
import type { ActionRef, FieldValue, UiKind, UiNode, UiOption, UiValue } from "../host/contract";
import { customRenderer, NO_RENDER_CONTEXT, type CustomRenderContext } from "./custom";
import { setSanitizedHtml } from "./sanitize";
import { activatable, focusLost, identifier, notActivatable } from "./a11y";
import { DISCLOSURE_NS, markDisclosure } from "./disclosure";
import { resolvedLanguage, t } from "../i18n/strings";
import { errorText } from "../host/errors";
import { notify } from "./notify";
import { setTooltip } from "./tooltip";
import { markItemTicks } from "./node-tick";
import { tabIndexForKey } from "./tab-keys";
import { iconEl, iconsRevision } from "./icons";
import { offerNote } from "./drag-types";
import { drawPageMark } from "./page-mark";
import { FORMAT_ICON, formatKindOf } from "./format-kind";
import { pageIcon, pageIconsRevision } from "../state/page-icons";
import type { Lifetime, Teardown } from "./lifetime";
import { composingKey } from "../kit/ime";
import { jsonEqual } from "../kit/json-equal";
import { asDateTime, dateSkeleton, drawingDateTime, isDateField, readDate, writeDate } from "./date-field";

/// Cosa fa la shell quando un'azione scatta: la manda al provider con le due
/// metà — il payload che il provider aveva attaccato al nodo, e i campi che
/// l'utente ha compilato.
export type ActionHandler = (action: ActionRef, fields: FieldValue[]) => void | Promise<void>;

declare const PORT: unique symbol;

/// **La porta di un albero montato**: ciò che gira dentro questo file al posto
/// di un `ActionHandler`.
///
/// È un handler marchiato, e il marchio è il prendereddio. Un `ActionHandler` nudo
/// entra da `mountTree` e non va oltre: tutto il resto — il disegno, la
/// riconciliazione, gli ascoltatori, i renderer custom — riceve una `Porta`, che
/// per un contenitore è **una sola per sempre** e a ogni chiamata inoltra
/// all'handler dell'ultimo montaggio. Chi la cattura in una chiusura cattura un
/// rinvio, non una destinazione, e non può invecchiare.
///
/// La sola fabbrica è `instrada`. Un `ActionHandler` passato a una di queste
/// funzioni **non compila**: è la stessa forma con cui la
/// [0118](../../../docs/decisions/0189-ipc-sottile-e-tipizzato.md)
/// ha tolto a `dispatchAction` la facoltà di ricevere un `ActionRef`, un piano più in su.
export type Port = ActionHandler & { readonly [PORT]: true };

/// Ciò che la shell ricorda di un elemento che ha disegnato: il nodo da cui
/// viene (per il confronto al giro dopo), con quali ingressi della shell è
/// stato disegnato (`drawInputs`) e, se è un campo, come si legge il suo
/// valore adesso.
interface Rendered {
  node: UiNode;
  inputs?: string;
  read?: () => UiValue;
}

const rendered = new WeakMap<HTMLElement, Rendered>();

/// Ciò che un contenitore ricorda fra un montaggio e l'altro: l'albero (per il
/// confronto) e **chi instrada le sue azioni adesso**.
interface Mount {
  root: HTMLElement | null;
  /// L'handler dell'ultimo montaggio. Cambia; nessuno lo tiene.
  current: ActionHandler;
  /// Il rinvio a `corrente`. Non cambia mai identità: è ciò che tutti tengono.
  port: Port;
  /// Dove sta l'albero, per i renderer custom: lo dà l'ultimo montaggio.
  context: CustomRenderContext;
}

const mounted = new WeakMap<HTMLElement, Mount>();

/// Ciò che il disegno di un nodo legge **fuori** dal nodo: le icone delle
/// pagine, il set delle figure (registrazioni e tema) e la lingua delle poche
/// parole della shell. Un sottoalbero uguale al nodo di prima si salta solo se
/// anche questi sono quelli con cui era stato disegnato: altrimenti si rifà,
/// come prima del salto, e l'icona nuova di una pagina arriva al primo giro.
function drawInputs(): string {
  return `${pageIconsRevision()}|${iconsRevision()}|${resolvedLanguage()}`;
}

/// Gli ingressi del giro in corso: li legge una volta `mountTree` o
/// `patchTree`, e valgono per tutto il loro giro, che è sincrono.
let passInputs = "";
/// Vero mentre il giro in corso disegna o riconcilia ciò che sta **dentro un
/// form**. Un campo lì non ha bisogno di un'azione propria per servire: l'invio
/// del form manda tutti i suoi campi (`UiKind::Form` in `fub-abi`), quindi non
/// va disabilitato. Come `passInputs`, vale per un giro sincrono, e lo rimette
/// a posto chi lo cambia (`withinForm`).
let insideForm = false;

/// Esegue `run` con `insideForm` a `inside`, e lo rimette com'era dopo.
function withinForm<T>(inside: boolean, run: () => T): T {
  const before = insideForm;
  insideForm = inside;
  try {
    return run();
  } finally {
    insideForm = before;
  }
}

/// Se `el`, già nel DOM, sta dentro un form: per i giri che partono a metà
/// albero (una patch, «mostra altre»), dove il form non è passato di lì.
function enclosedInForm(el: HTMLElement): boolean {
  return el.parentElement?.closest(".ui-form") != null;
}
/// Il montaggio di una porta: il disegno riceve soltanto la porta, e da lì
/// risale al contesto senza che ogni funzione lo porti con sé.
const mountOfPort = new WeakMap<Port, Mount>();
/// Il contesto con cui un renderer custom ha disegnato il suo elemento.
const drawnIn = new WeakMap<HTMLElement, CustomRenderContext>();

function contextOf(port: Port): CustomRenderContext {
  return mountOfPort.get(port)?.context ?? NO_RENDER_CONTEXT;
}

/// Un frame sposta il fuoco nel suo documento figlio: Chromium non emette un
/// evento di fuoco sul documento ospite quando ci si entra col Tab, né gli
/// applica `:focus-visible`. Il monitor marca l'involucro solo per quella
/// navigazione, così la pelle può disegnare l'indicatore senza rendere il
/// frame meno interattivo. Vita della finestra (I08): montato una volta dal
export function mountWebviewFocusMonitor(lifetime: Lifetime): void {
  let keyboardTab = false;
  lifetime.listen(window, "keydown", (event) => {
    keyboardTab = event.key === "Tab";
  }, { capture: true });
  lifetime.listen(window, "blur", () => {
    const active = document.activeElement;
    if (
      keyboardTab &&
      active instanceof HTMLIFrameElement &&
      active.classList.contains("ui-webview")
    ) {
      active.parentElement?.classList.add("ui-webview-frame--keyboard");
    }
  }, { capture: true });
  lifetime.listen(window, "focus", () => {
    document
      .querySelectorAll(".ui-webview-frame--keyboard")
      .forEach((el) => el.classList.remove("ui-webview-frame--keyboard"));
    keyboardTab = false;
  }, { capture: true });
}

/// Dichiara chi instrada le azioni di questo contenitore **da adesso**.
///
/// È l'unico posto in cui un `ActionHandler` entra nel renderer, e l'unico in
/// cui una `Porta` nasce. Un rimontaggio non rifà la porta: aggiorna ciò a cui
/// rdispatchAction, e con una riga sola raggiunge ogni chiusura che l'aveva già presa —
/// un ascoltatore di campo, la linguetta di una scheda, il canvas di un
/// renderer custom che è sopravvissuto alla riconciliazione.
function route(container: HTMLElement, onAction: ActionHandler): Mount {
  const existing = mounted.get(container);
  if (existing) {
    existing.current = onAction;
    return existing;
  }
  const mount: Mount = {
    root: null,
    current: onAction,
    port: ((action, fields) => failure(action, () => mount.current(action, fields))) as Port,
    context: NO_RENDER_CONTEXT,
  };
  mounted.set(container, mount);
  mountOfPort.set(mount.port, mount);
  guardClickRuns(container);
  return mount;
}

/// **Il secondo clic di un doppio clic vale solo sul controllo del primo**
/// (IMP-103, la stessa regola delle schede di IMP-013).
///
/// Il primo clic su una voce del pannello Collegamenti apre la nota, il
/// pannello si ridisegna con le voci della nota nuova, e il secondo clic, 180
/// ms dopo, cadeva sulla voce che intanto era scivolata sotto il puntatore:
/// apriva una terza nota. Vale per ogni albero dichiarativo, perché ogni
/// pannello può ridisegnarsi fra i due clic.
///
/// Il controllo della prima pressione si ricorda con la sua azione: il
/// riconciliatore può riusare lo stesso elemento per un nodo diverso, e lì
/// l'elemento è lo stesso ma la voce no. Un clic che continua una serie
/// (`detail` > 1) arriva solo se cade sullo stesso elemento con la stessa
/// azione; la sua pressione, se cade altrove, non sposta nemmeno il fuoco, che
/// resta dove l'ha messo il primo clic (l'editor della nota aperta). Il clic da
/// tastiera (`detail` 0) e il clic singolo non cambiano.
let firstPress: { control: HTMLElement | null; action: string | null } = { control: null, action: null };

/// Il controllo d'azione più interno sotto un evento: l'elemento che ha un
/// ascoltatore di clic con un'azione in vigore.
function clickControl(target: EventTarget | null): HTMLElement | null {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    if (el instanceof HTMLElement && links.get(el)?.get("click")) return el;
  }
  return null;
}

function clickActionOf(control: HTMLElement | null): string | null {
  const link = control ? links.get(control)?.get("click") : null;
  return link ? JSON.stringify(link.action) : null;
}

function continuesFirstPress(control: HTMLElement): boolean {
  return firstPress.control === control && firstPress.action === clickActionOf(control);
}

function guardClickRuns(container: HTMLElement): void {
  container.addEventListener("mousedown", (event) => {
    const control = clickControl(event.target);
    if (event.detail <= 1) {
      firstPress = { control, action: clickActionOf(control) };
      return;
    }
    if (control && !continuesFirstPress(control)) event.preventDefault();
  }, { capture: true });
}

/// **Un'azione che va storta lo dice**, e lo dice qui.
///
/// Il difetto misurato nominava `viewAction` in `ui/views.ts`, cioè il posto in
/// cui si *vede*: un `throw` da lì lasciava la vista com'era, uguale a un click
/// che non aveva fatto niente, e la promessa finiva rifiutata senza che nessuno
/// la guardasse. Ma quello è il **testimone**, non l'autore: il ripiego di
/// `patch`, l'`applyIntent` di un `ViewUpdate` che naviga, la `flushPendingSave`
/// che esce prima e il prossimo `mountTree` che qualcuno scriverà passano tutti
/// **da qui**, perché la `Porta` è l'unica strada che un'azione ha per uscire da
/// un albero montato. Una regola che vale per tutti i chiamanti si scrive nel
/// posto che tutti attraversano: il secondo chiamante non deve ricordarsi di
/// niente, e non può dimenticarsene.
///
/// La porta **non è una seconda superficie d'errore**: il canale è il centro
/// notifiche di `ui/notify.ts` (§20.4, decisione 0080), lo stesso da cui passano
/// `refreshPanel` e la palette, e la frase la compone `errorText` come ovunque.
/// Ciò che si aggiunge è quale azione, perché «qualcosa non è andato» senza il
/// nome dell'azione è la metà che non aiuta.
///
/// **La vista resta com'era, ed è giusto così**: il provider non ha risposto,
/// quindi non c'è niente di nuovo da disegnare. Ciò che mancava non era il
/// ridisegno — era dirlo.
function failure(action: ActionRef, execute: () => void | Promise<void>): void | Promise<void> {
  const tell = (e: unknown): void => {
    notify(t("views.action_failed", { action: action.action, reason: errorText(e) }), "guasto");
  };
  // I due modi in cui un handler va storto sono due, e nessuno dei due prende
  // l'altro: un `throw` sincrono non arriva mai a una `.catch`, e una promessa
  // rifiutata non passa da un `try` che è già uscito.
  let result: void | Promise<void>;
  try {
    result = execute();
  } catch (e) {
    tell(e);
    return;
  }
  return Promise.resolve(result).catch(tell);
}

// ---------------------------------------------------------------------------
// Montaggio e riconciliazione
// ---------------------------------------------------------------------------

/// Monta (o aggiorna) l'albero di una view dentro `container`.
///
/// La prima volta disegna; dalla seconda **riconcilia**. Il chiamante non deve
/// sapere quale delle due sta succedendo: è la stessa chiamata, ed è ciò che
/// impedisce che qualcuno "ottimizzi" ricostruendo. `context` dice ai renderer
/// custom dove sta l'albero (il documento che lo contiene, se c'è).
export function mountTree(
  container: HTMLElement,
  node: UiNode,
  onAction: ActionHandler,
  context: CustomRenderContext = NO_RENDER_CONTEXT,
): void {
  const mount = route(container, onAction);
  mount.context = context;
  passInputs = drawInputs();
  const previous = mount.root;
  if (previous && previous.parentElement === container) {
    mount.root = reconcile(previous, node, mount.port);
    return;
  }
  for (const child of [...container.children]) unmount(child);
  container.replaceChildren();
  const el = renderUiNode(node, mount.port);
  container.appendChild(el);
  mount.root = el;
}

/// Rimpiazza il solo nodo con questa chiave (`ViewUpdate::Patch`).
///
/// Torna `false` se la chiave non c'è: **non è un errore** — è una view
/// cambiata sotto — e chi chiama ridisegna intero.
export function patchTree(container: HTMLElement, key: string, node: UiNode): boolean {
  const mount = mounted.get(container);
  if (!mount?.root) return false;
  const target = findByKey(mount.root, key);
  if (!target) return false;
  passInputs = drawInputs();
  // La porta del contenitore, non un handler ripescato dal sottoalbero: un
  // patch arriva senza il contesto del render, e ciò che risale dall'elemento è
  // **il primo** montaggio, non l'ultimo. Riconciliare con quello riscriverebbe
  // i legami del sottoalbero patchato con l'handler di ieri — cioè disferebbe
  // la 0118 proprio dove nessuno guarda.
  const updated = withinForm(enclosedInForm(target), () => reconcile(target, node, mount.port));
  if (target === mount.root) mount.root = updated;
  // Un patch dentro una tabella (una riga, una cella) può portare o togliere
  // il suo bottone.
  markButtonTable(updated.parentElement?.closest("table.ui-table") ?? null);
  return true;
}

/// Dimentica ciò che è montato qui: il prossimo giro ridisegna da zero.
///
/// La **porta** invece resta, ed è deliberato: è l'identità che dura quanto il
/// contenitore, e rifarla lascerebbe in giro rinvii che non inoltrano più a
/// nessuno.
export function unmountTree(container: HTMLElement): void {
  const mount = mounted.get(container);
  if (mount) mount.root = null;
  for (const child of [...container.children]) unmount(child);
  container.replaceChildren();
}

/// Come si smonta ciò che un renderer custom ha acceso su un elemento.
///
/// Serve perché un renderer può possedere qualcosa che il DOM non raccoglie da
/// sé — un ciclo di animazione, un timer, un `ResizeObserver` — e togliere
/// l'elemento non lo spegne. Nessun altro nodo ne ha bisogno: quelli sono
/// elementi e basta.
const disposers = new WeakMap<HTMLElement, () => void>();

/// Spegne ciò che sta per essere tolto: `el` e tutto quello che ha sotto.
///
/// Si cammina il sottoalbero e non il solo `el` perché un nodo custom sta quasi
/// sempre **dentro** ciò che viene sostituito — è una foglia dell'albero di una
/// view, e a essere rimpiazzata è la view intera.
function unmount(el: Element): void {
  disposers.get(el as HTMLElement)?.();
  disposers.delete(el as HTMLElement);
  for (const inside of el.querySelectorAll<HTMLElement>(".ui-custom")) {
    disposers.get(inside)?.();
    disposers.delete(inside);
  }
}

// ---------------------------------------------------------------------------
// La domanda prima di un gesto distruttivo (`fub_abi::ui::CONFIRM_NS`)
// ---------------------------------------------------------------------------
//
// Un `Custom` che questa shell non disegna da sé: il `fallback` è la domanda,
// testo e bottoni, e si disegna e si riconcilia come ogni altro albero. Ciò
// che il nodo aggiunge è quello che una fila di bottoni non sa dire (IMP-110):
// il fuoco va al «no» quando la domanda compare, Esc preme il «no», e quando
// la domanda sparisce il fuoco torna al nodo con la sua stessa chiave — il
// bottone che l'ha aperta. Non è un registro di `ui/custom.ts` perché lì un
// renderer disegna da sé e non riceve il `fallback`, che qui è tutto.

/// Il `ns` del nodo, gemello di `fub_abi::ui::CONFIRM_NS`.
export const CONFIRM_NS = "fub.confirm";

/// Il «no» di ogni domanda disegnata, letto al momento dell'Esc: la
/// riconciliazione lo aggiorna senza rifare l'ascoltatore.
const confirmCancels = new WeakMap<HTMLElement, ActionRef | null>();

/// Il «no» dal payload `{ cancel: ActionRef }`, o `null` se non regge la forma.
function confirmCancel(payload: unknown): ActionRef | null {
  if (!payload || typeof payload !== "object") return null;
  const cancel = (payload as { cancel?: unknown }).cancel;
  if (!cancel || typeof cancel !== "object") return null;
  const action = (cancel as { action?: unknown }).action;
  return typeof action === "string" && action !== "" ? (cancel as ActionRef) : null;
}

function sameAction(a: ActionRef, b: ActionRef): boolean {
  return a.action === b.action && jsonEqual(a.payload ?? null, b.payload ?? null);
}

/// Il bottone del «no» fra i figli della domanda, se il provider l'ha disegnato.
function cancelButton(el: HTMLElement): HTMLElement | null {
  const cancel = confirmCancels.get(el);
  if (!cancel) return null;
  for (const child of el.children) {
    const node = rendered.get(child as HTMLElement)?.node;
    if (node?.node === "button" && sameAction(node.action, cancel)) return child as HTMLElement;
  }
  return null;
}

function wireConfirm(el: HTMLElement, payload: unknown, onAction: Port): void {
  el.classList.add("ui-confirm");
  confirmCancels.set(el, confirmCancel(payload));
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || composingKey(e) || e.defaultPrevented) return;
    const cancel = confirmCancels.get(el);
    if (!cancel) return;
    // Esc qui è la risposta alla domanda, e basta: non chiude anche la barra
    // o il dialogo che la contiene.
    e.preventDefault();
    e.stopPropagation();
    // Il bottone, quando c'è, così Esc passa dalla stessa strada del clic
    // (anche dal suo «occupato» se il «no» è già in volo).
    const button = cancelButton(el);
    if (button) button.click();
    else void onAction(cancel, []);
  });
  // La domanda compare al posto del bottone che l'ha aperta, e quel bottone se
  // n'è andato col fuoco: il fuoco va al «no», così Esc e Invio arrivano alla
  // domanda e la scelta sicura è quella sotto il dito. Solo se il fuoco era
  // perso o stava già in questo pannello: una domanda non lo ruba altrove.
  queueMicrotask(() => {
    if (!el.isConnected) return;
    const scope = el.closest(".declared-view") ?? el.parentElement;
    if (!focusLost() && !scope?.contains(document.activeElement)) return;
    cancelButton(el)?.focus();
  });
  // Quando la domanda se ne va col fuoco dentro, il fuoco torna al nodo con
  // la sua chiave, che il ridisegno ha messo al suo posto.
  disposers.set(el, () => {
    const key = el.dataset.key;
    const scope = el.closest(".declared-view") ?? el.parentElement;
    if (!key || !scope || !el.contains(document.activeElement)) return;
    queueMicrotask(() => {
      if (!focusLost()) return;
      scope.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
    });
  });
}

function findByKey(root: HTMLElement, key: string): HTMLElement | null {
  const matches: HTMLElement[] = [];
  if (rendered.get(root)?.node.key === key) matches.push(root);
  matches.push(...root.querySelectorAll<HTMLElement>(`[data-key="${CSS.escape(key)}"]`));
  // Una patch identifica un nodo per chiave, quindi una chiave ambigua non è
  // un bersaglio: scegliere il primo trasformerebbe un albero malformato in
  // una mutazione deterministica ma sbagliata. Chi chiama farà il full render.
  return matches.length === 1 ? matches[0] : null;
}

/// Aggiorna `el` perché mostri `next`, o lo sostituisce se non è possibile.
/// Restituisce l'elemento che ora rappresenta il nodo (lo stesso, o il nuovo).
/// Una tabella con un bottone in una cella (la griglia dei giorni) lo dice con
/// `ui-table-buttons`, che la pelle veste: un `:has()` della tabella davanti
/// alle sue celle ripasserebbe lo stile di tutta la pagina a ogni elemento
/// aggiunto. Si rifà quando la tabella o una sua riga cambiano.
function markButtonTable(table: Element | null): void {
  table?.classList.toggle("ui-table-buttons", table.querySelector("td > .ui-button") !== null);
}

function reconcile(el: HTMLElement, next: UiNode, onAction: Port): HTMLElement {
  const drawn = rendered.get(el);
  const prev = drawn?.node;
  // Un sottoalbero uguale a quello disegnato non si tocca: né foglie rifatte
  // né attributi riscritti. In WebKit ogni elemento sostituito invalida stile
  // e layout, e una view lunga (i collegamenti in uscita di una nota da 5.000
  // righe sono 33.000 elementi) ridisegnata uguale a ogni salvataggio teneva
  // fermo il thread della finestra per 130 ms.
  if (drawn && prev && drawn.inputs === passInputs && unchanged(prev, next)) {
    rendered.set(el, { ...drawn, node: next });
    return el;
  }
  if (!prev || prev.node !== next.node) {
    const newItem = renderUiNode(next, onAction);
    unmount(el);
    el.replaceWith(newItem);
    return newItem;
  }
  if (update(el, prev, next, onAction)) {
    rendered.set(el, { ...rendered.get(el)!, node: next, inputs: passInputs });
    key(el, next);
    dragSource(el, next);
    return el;
  }
  const newItem = renderUiNode(next, onAction);
  unmount(el);
  el.replaceWith(newItem);
  return newItem;
}

/// Le specie che il confronto di `unchanged` non dà mai per uguali: un campo ha
/// uno stato dell'utente che `applyField` rimette in riga col nodo anche quando
/// il nodo non cambia (il valore del provider torna in un campo che ha perso
/// il fuoco), e un nodo custom ha il suo confronto, che guarda anche dove è
/// disegnato.
const NEVER_UNCHANGED: ReadonlySet<string> = new Set([
  "text_input",
  "text_area",
  "date_picker",
  "number",
  "slider",
  "checkbox",
  "select",
  "radio",
  "custom",
]);

/// Vero se `next` è lo stesso dato di `prev`, campo per campo, e nel
/// sottoalbero non c'è una specie di `NEVER_UNCHANGED`. I nodi arrivano da un
/// JSON: oggetti, liste e valori semplici, senza `undefined` né cicli. Il
/// confronto costa una visita dell'albero, molto meno di un elemento rifatto.
function unchanged(prev: unknown, next: unknown): boolean {
  if (prev === null || next === null || typeof prev !== "object" || typeof next !== "object") return prev === next;
  if (Array.isArray(prev) || Array.isArray(next)) {
    if (!Array.isArray(prev) || !Array.isArray(next) || prev.length !== next.length) return false;
    for (let i = 0; i < next.length; i++) if (!unchanged(prev[i], next[i])) return false;
    return true;
  }
  const before = prev as Record<string, unknown>;
  const after = next as Record<string, unknown>;
  if (typeof after.node === "string" && NEVER_UNCHANGED.has(after.node)) return false;
  const keys = Object.keys(after);
  if (keys.length !== Object.keys(before).length) return false;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(before, key) || !unchanged(before[key], after[key])) return false;
  }
  return true;
}

/// Prova ad aggiornare `el` in posto. `false` = ricostruiscilo.
///
/// La divisione non è per comodità: **i campi si aggiornano** perché hanno uno
/// stato dell'utente da non buttare via (focus, cursore, ciò che si sta
/// scrivendo), i **contenitori** si aggiornano perché contengono campi, e le
/// **foglie** cambiate si ricostruiscono perché non hanno niente da
/// conservare. Una foglia uguale non arriva qui: la salta `reconcile`.
function update(
  el: HTMLElement,
  prev: UiNode,
  next: UiNode,
  onAction: Port,
): boolean {
  switch (next.node) {
    case "stack": {
      if (prev.node !== "stack") return false;
      el.style.flexDirection = next.dir === "row" ? "row" : "column";
      el.dataset.dir = next.dir === "row" ? "row" : "column";
      el.style.gap = `${next.gap}px`;
      children(el, next.children, onAction);
      return true;
    }
    case "list":
      if (prev.node !== "list") return false;
      drawListItems(el, next.items, onAction, false);
      markListItems(el);
      return true;
    case "tree":
      if (prev.node !== "tree") return false;
      children(el, next.roots, onAction);
      return true;
    case "section": {
      if (prev.node !== "section") return false;
      const details = el as HTMLDetailsElement;
      const title = details.querySelector("summary");
      if (title) title.textContent = next.title;
      // `collapsed` è lo stato INIZIALE: se l'utente ha aperto la sezione, un
      // ridisegno non gliela richiude.
      children(childrenContainer(el), next.children, onAction);
      return true;
    }
    case "tree_item": {
      if (prev.node !== "tree_item") return false;
      // Lo span interno nasce col disegno (A04: vedi `draw`): un riuso da prima
      // dell'altezza minima non lo ha, e lo crea invece di riscrivere la riga.
      // Altezza, allineamento ed ellissi li scrive la struttura
      // (`structure.css`), non lo stile in linea: la pelle li può cambiare.
      const row = el.querySelector<HTMLElement>(":scope > .ui-tree-label");
      if (row) {
        let text = row.querySelector<HTMLElement>(":scope > span");
        if (!text) {
          text = document.createElement("span");
          row.replaceChildren(text);
        }
        text.textContent = next.label;
        connect(row, next.action, onAction);
      }
      // Gli stati ARIA seguono il nodo anche nel riuso: una cartella aperta che
      // resta `aria-expanded="false"`, per chi la legge, non si è aperta.
      if (next.selected) el.setAttribute("aria-selected", "true");
      else el.removeAttribute("aria-selected");
      // Anche il gruppo, come nel disegno: una foglia che diventa ramo (l'indice
      // dei titoli che arriva dopo il primo disegno) lascerebbe i suoi figli
      // `treeitem` senza un genitore che li contenga.
      const group = childrenContainer(el);
      if (next.children.length > 0) {
        el.setAttribute("aria-expanded", String(next.expanded));
        group.setAttribute("role", "group");
      } else {
        el.removeAttribute("aria-expanded");
        group.removeAttribute("role");
      }
      group.hidden = !next.expanded;
      children(group, next.children, onAction);
      markItemTicks(el);
      return true;
    }
    case "tab":
      if (prev.node !== "tab") return false;
      children(childrenContainer(el), next.children, onAction);
      return true;
    case "tabs": {
      if (prev.node !== "tabs") return false;
      // Quale scheda è aperta è stato della shell: `active` vale alla prima
      // apertura, e un ridisegno non riporta l'utente sulla scheda uno.
      children(childrenContainer(el), next.tabs, onAction);
      tabHeaders(el, next.tabs, onAction);
      return true;
    }
    case "form": {
      if (prev.node !== "form") return false;
      withinForm(true, () => children(childrenContainer(el), next.children, onAction));
      const dispatchAction = el.querySelector<HTMLButtonElement>(":scope > .ui-submit");
      if (dispatchAction) {
        dispatchAction.textContent = next.submit_label;
        connect(dispatchAction, next.submit, onAction);
      }
      return true;
    }
    case "table": {
      if (prev.node !== "table") return false;
      const sameColumns = prev.columns.length === next.columns.length;
      if (sameColumns) {
        const headers = el.querySelectorAll<HTMLTableCellElement>(":scope > thead > tr > th");
        next.columns.forEach((col, i) => {
          const th = headers[i];
          if (!th) return;
          th.textContent = col.title;
          th.style.textAlign = col.align === "start" ? "left" : col.align === "end" ? "right" : "center";
        });
      }
      const body = childrenContainer(el);
      children(body, next.rows, onAction);
      markButtonTable(el);
      return sameColumns;
    }
    case "row":
      if (prev.node !== "row") return false;
      rowCells(el as HTMLTableRowElement, next.cells, onAction);
      connect(el, next.action, onAction);
      markButtonTable(el.closest("table.ui-table"));
      return true;
    case "custom": {
      if (prev.node !== "custom" || prev.ns !== next.ns) return false;
      // **Un `ns` che questa shell conosce non si riconcilia: o è lo stesso
      // dato, o si rifà.** Dentro quell'elemento c'è un widget che il
      // riconciliatore non ha disegnato e non sa leggere — un canvas, e domani
      // una mappa o una tabella virtualizzata — quindi l'unica cosa onesta che
      // possa dire di lui è se il `payload` è cambiato. Se non lo è, lo lascia
      // in pace: è ciò che tiene in vita una simulazione mentre il resto della
      // view si ridisegna intorno.
      const previousRenderer = customRenderer(prev.ns, prev.payload);
      const nextRenderer = customRenderer(next.ns, next.payload);
      if (previousRenderer !== nextRenderer) return false;
      if (nextRenderer) {
        return jsonEqual(prev.payload, next.payload)
          && drawnIn.get(el)?.container === contextOf(onAction).container;
      }
      const hadFocus = el.contains(document.activeElement);
      asDateTime(next.ns, () => children(el, next.fallback, onAction));
      if (next.ns === CONFIRM_NS) confirmCancels.set(el, confirmCancel(next.payload));
      if (next.ns === DISCLOSURE_NS) markDisclosure(el, next.payload, hadFocus);
      return true;
    }
    // **I campi non hanno un elenco da riallineare qui.** Ce l'avevano — il
    // valore, l'azione, il testo di un'etichetta che c'era già — ed era per
    // costruzione un *secondo* elenco accanto a quello che scrive il disegno:
    // due elenchi che nessuno confronta divergono, e divergevano su nove voci
    // (segnaposto, righe, estremi, `multiple`, le opzioni, il nome del campo,
    // l'etichetta che compare o sparisce, e il lettore del valore). Adesso
    // l'elenco è uno solo, e lo scrive `applicaCampo` in tutte e due le vite
    // del campo.
    case "text_input":
    case "text_area":
    case "date_picker":
    case "number":
    case "slider":
    case "checkbox":
    case "select":
    case "radio":
      return applyField(el, next, onAction);
    // Le foglie: niente da conservare, il disegno costa meno del confronto.
    default:
      return false;
  }
}

/// Il contenitore dei figli di un nodo composito (quelli che hanno anche una
/// testata: sezione, scheda, form, tabella, voce d'albero).
function childrenContainer(el: HTMLElement): HTMLElement {
  return el.querySelector<HTMLElement>(":scope > .ui-children") ?? el;
}

/// Cosa fare di un figlio nuovo: reusere quello che c'era (a quale posto) o
/// disegnarlo da capo.
export type Pairing = { reuse: number } | { create: true };

/// Accoppia i figli vecchi con i nuovi — **per chiave**, dove c'è.
///
/// È il cuore del §2.8, ed è una funzione pura apposta: la regola si prova
/// senza un DOM, e ciò che qui può essere sbagliato non è il disegno ma la
/// decisione. Le due righe che contano:
///
/// - un nodo **con chiave** reuse il vecchio di quella chiave, **ovunque
///   fosse**. È ciò che rende un riordino uno spostamento invece di un
///   rimescolamento di contenuti — senza, la riga 1 riceve i dati della riga 2,
///   e con essi il focus e la selezione di qualcun altro;
/// - un nodo **senza chiave** reuse il prossimo vecchio senza chiave, in
///   ordine. È il comportamento di prima della seduta, ed è giusto per ciò che
///   non si riordina: una testata, un separatore, un segnaposto.
///
/// Una chiave che compare due volte fra i fratelli è un albero malformato: la
/// prima occorrenza reuse, la seconda disegna. Non è un errore che si alza —
/// una view che sbaglia le chiavi deve restare disegnabile — ma non è nemmeno
/// silenzioso a valle: perde lo stato a ogni giro, che è il sintomo giusto.
export function pair(
  previous: readonly (string | undefined)[],
  newItems: readonly (string | undefined)[],
): Pairing[] {
  const forKey = new Map<string, number>();
  const withoutKey: number[] = [];
  previous.forEach((k, i) => {
    if (k === undefined) withoutKey.push(i);
    else if (!forKey.has(k)) forKey.set(k, i);
  });

  const used = new Set<number>();
  let nextWithoutKey = 0;
  return newItems.map((k) => {
    let candidate: number | undefined;
    if (k !== undefined) {
      candidate = forKey.get(k);
    } else {
      candidate = withoutKey[nextWithoutKey++];
    }
    if (candidate === undefined || used.has(candidate)) return { create: true };
    used.add(candidate);
    return { reuse: candidate };
  });
}

/// Ciò che la shell vuole sapere quando i figli di un contenitore vengono
/// riaccoppiati, per muoverli. Riceve elementi e basta.
///
/// Le due chiamate valgono per **un** contenitore e vanno a coppie, ma si
/// annidano: fra il `before` e l'`after` di un contenitore passano quelli dei
/// contenitori che ha dentro. Al primo disegno non c'è accoppiamento, e non
/// c'è chiamata; un nodo sostituito intero (la radice che cambia specie, una
/// foglia colpita da una patch) non passa di qui.
export interface NodeMotion {
  /// Prima che `parent` venga toccato: il DOM è ancora quello vecchio.
  /// `kept` sono i figli che restano, nell'ordine in cui staranno; `leaving`
  /// quelli che escono, nell'ordine in cui stanno; `entering` quanti ne
  /// nasceranno (non esistono ancora).
  before?(
    parent: HTMLElement,
    kept: readonly HTMLElement[],
    leaving: readonly HTMLElement[],
    entering: number,
  ): void;
  /// A giro finito: il DOM è quello nuovo. `kept[i]` è ciò che ora sta per il
  /// `kept[i]` di `before` — lo stesso elemento, o quello che lo ha sostituito
  /// (le foglie si ricostruiscono); `entered` sono i nuovi, in ordine.
  after?(
    parent: HTMLElement,
    kept: readonly HTMLElement[],
    entered: readonly HTMLElement[],
  ): void;
}

/// Il gancio installato. Uno solo: è un fatto della shell, non di un albero.
let nodeMotion: NodeMotion | null = null;

/// Installa il gancio di movimento (o lo toglie, con `null`). Il disfacimento
/// toglie soltanto il proprio: chi è arrivato dopo resta.
export function setNodeMotion(motion: NodeMotion | null): Teardown {
  nodeMotion = motion;
  return () => {
    if (motion && nodeMotion === motion) nodeMotion = null;
  };
}

/// Applica l'accoppiamento al DOM: riconcilia ciò che si reuse, disegna il
/// resto, toglie ciò che non serve più e **sposta** invece di ricreare.
function children(parent: HTMLElement, nodes: UiNode[], onAction: Port, end: ChildNode | null = null): void {
  const existing = Array.from(parent.children).filter(
    (c): c is HTMLElement => c instanceof HTMLElement && rendered.has(c),
  );
  const plan = pair(
    existing.map((el) => rendered.get(el)!.node.key),
    nodes.map((n) => n.key),
  );

  // Letto una volta: un gancio tolto o cambiato a metà non spaia le chiamate.
  const motion = nodeMotion;
  if (motion?.before) {
    const reused = new Set<number>();
    const kept: HTMLElement[] = [];
    for (const choice of plan) {
      if (!("reuse" in choice)) continue;
      reused.add(choice.reuse);
      kept.push(existing[choice.reuse]!);
    }
    const leaving = existing.filter((_, i) => !reused.has(i));
    try {
      motion.before(parent, kept, leaving, plan.length - kept.length);
    } catch {
      // Un movimento mancato non ferma chi sta cambiando lo stato.
    }
  }

  const used = new Set<HTMLElement>();
  const finalNodes = nodes.map((node, i) => {
    const choice = plan[i]!;
    if ("reuse" in choice) {
      const el = existing[choice.reuse]!;
      used.add(el);
      return reconcile(el, node, onAction);
    }
    return renderUiNode(node, onAction);
  });

  for (const el of existing) {
    if (!used.has(el)) {
      unmount(el);
      el.remove();
    }
  }
  // Rimettere in ordine: `insertBefore` di un nodo già figlio lo SPOSTA, e
  // spostarlo conserva focus, scroll e stato — che è tutto il punto.
  // `end` è ciò che resta in coda e non si sposta (il «mostra altre» di un
  // elenco lungo): spostare un elemento che ha il fuoco glielo toglie.
  let reference: ChildNode | null = end;
  for (let i = finalNodes.length - 1; i >= 0; i--) {
    const el = finalNodes[i]!;
    if (el.nextSibling !== reference || el.parentElement !== parent) {
      parent.insertBefore(el, reference);
    }
    reference = el;
  }

  if (motion?.after) {
    const kept: HTMLElement[] = [];
    const entered: HTMLElement[] = [];
    finalNodes.forEach((el, i) => ("reuse" in plan[i]! ? kept : entered).push(el));
    try {
      motion.after(parent, kept, entered);
    } catch {
      // Come sopra: il DOM è già quello giusto.
    }
  }
}

// ---------------------------------------------------------------------------
// Disegno
// ---------------------------------------------------------------------------

function renderUiNode(node: UiNode, onAction: Port): HTMLElement {
  const el = draw(node, onAction);
  rendered.set(el, { ...(rendered.get(el) ?? {}), node, inputs: passInputs });
  key(el, node);
  dragSource(el, node);
  return el;
}

function key(el: HTMLElement, node: UiNode): void {
  if (node.key !== undefined) el.dataset.key = node.key;
  else delete el.dataset.key;
}

/// Gli elementi che hanno già il loro ascoltatore di `dragstart`.
const dragSources = new WeakSet<HTMLElement>();

/// Un nodo che nomina una nota (`drag`) si trascina come una nota dell'albero:
/// nell'editor diventa un link, sulla striscia delle schede si apre. Fuori
/// dall'app non porta il file: il nodo viene da un provider, e il percorso su
/// disco lo offre soltanto ciò che la shell disegna da sé.
///
/// L'ascoltatore si attacca una volta e legge il nodo **corrente**: un riuso
/// che cambia nota, o che toglie il trascinamento, non ne aggiunge un altro.
/// Vive e muore con l'elemento.
function dragSource(el: HTMLElement, node: UiNode): void {
  const doc = node.drag?.kind === "document" ? node.drag.doc : undefined;
  if (doc === undefined && !dragSources.has(el)) return;
  el.draggable = doc !== undefined;
  if (dragSources.has(el)) return;
  dragSources.add(el);
  el.addEventListener("dragstart", (event) => {
    // Un nodo trascinabile dentro un altro: parte quello più interno.
    if (event.target !== el) return;
    const now = rendered.get(el)?.node.drag;
    if (now?.kind !== "document" || !event.dataTransfer) {
      event.preventDefault();
      return;
    }
    offerNote(event.dataTransfer, now.doc);
  });
}

/// L'icona di una voce che nomina un documento: quella che la pagina si è
/// data (`icon:`, un'emoji o una figura del set), o la figura del suo formato,
/// e per ciò che non ha una specie quella della nota. È decorazione: il nome
/// lo dice già il titolo della voce.
function documentIcon(doc: string): HTMLElement {
  const span = document.createElement("span");
  span.className = "ui-list-item-icon";
  span.setAttribute("aria-hidden", "true");
  if (!drawPageMark(span, pageIcon(doc))) {
    const figure = iconEl(FORMAT_ICON[formatKindOf(doc) ?? "note"]);
    if (figure) span.appendChild(figure);
  }
  return span;
}

/// Riconcilia le celle di una riga già disegnata. Ogni nodo sta dentro il suo
/// `td`, come lo mette il disegno: i figli diretti della riga sono le celle
/// HTML, non i nodi, quindi l'accoppiamento si fa cella per cella. Accoppiare
/// sulla riga non trovava nessun vecchio figlio (i `td` non sono nodi
/// disegnati) e attaccava i nodi nuovi alla riga fuori dalle celle, accanto a
/// quelle vecchie: una seconda griglia a ogni ridisegno (IMP-4801).
function rowCells(row: HTMLTableRowElement, cells: readonly UiNode[], onAction: Port): void {
  for (const empty of Array.from(row.querySelectorAll<HTMLTableCellElement>(":scope > td.ui-empty-cell"))) {
    empty.remove();
  }
  cells.forEach((cell, i) => {
    let td = row.cells[i];
    if (!td) {
      td = document.createElement("td");
      row.appendChild(td);
    }
    children(td, [cell], onAction);
  });
  while (row.cells.length > cells.length) {
    const extra = row.cells[row.cells.length - 1]!;
    for (const child of Array.from(extra.children)) {
      if (child instanceof HTMLElement) unmount(child);
    }
    extra.remove();
  }
  ensureRowCell(row);
}

function ensureRowCell(row: HTMLTableRowElement): void {
  if (row.cells.length > 0) return;
  const td = document.createElement("td");
  td.className = "ui-empty-cell";
  row.appendChild(td);
}

/// Quante voci di un elenco si disegnano subito, e quante ne aggiunge ogni
/// «mostra altre». Un elenco lungo costa per ogni elemento che ha nel DOM, anche
/// quando non si vede: i collegamenti in uscita di una nota da 5.000 righe sono
/// 4.756 voci e 33.000 elementi nel cassetto, e con loro nella pagina aprire il
/// cassetto costava 300 ms di stile e layout più un fotogramma da 800 ms, e la
/// barra, i menu e il binario 20–70 ms ciascuno anche a cassetto chiuso. Le voci
/// oltre la soglia restano nel nodo, non nel DOM: si mostrano a richiesta.
export const LIST_PAGE = 200;
const LIST_MORE = "ui-list-more";

/// Quante voci mostra adesso ogni elenco: la soglia, o di più se la persona ne
/// ha chieste altre. Un ridisegno della view non le richiude.
const listShown = new WeakMap<HTMLElement, number>();

/// Disegna (o riconcilia) le voci visibili di un elenco e, se ne restano fuori,
/// la riga «mostra altre» in coda. `fresh` è il primo disegno: i figli si
/// aggiungono e basta, senza l'accoppiamento.
function drawListItems(el: HTMLElement, items: readonly UiNode[], onAction: Port, fresh: boolean): void {
  const limit = Math.max(LIST_PAGE, listShown.get(el) ?? 0);
  const visible = items.length > limit ? items.slice(0, limit) : (items as UiNode[]);
  let more = el.querySelector<HTMLElement>(`:scope > .${LIST_MORE}`);
  if (fresh) {
    for (const item of visible) el.appendChild(renderUiNode(item, onAction));
  } else {
    children(el, visible, onAction, more);
  }
  const rest = items.length - visible.length;
  if (rest <= 0) {
    more?.remove();
    return;
  }
  if (!more) {
    more = div(LIST_MORE);
    more.setAttribute("role", "listitem");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ui-button";
    button.addEventListener("click", () => showMoreItems(el, onAction));
    more.appendChild(button);
    el.appendChild(more);
  }
  const button = more.firstElementChild as HTMLButtonElement;
  const label = t("views.list_more", { count: String(Math.min(LIST_PAGE, rest)), total: String(items.length) });
  if (button.textContent !== label) button.textContent = label;
}

/// Il «mostra altre»: un'altra pagina di voci, dal nodo disegnato adesso. Il
/// fuoco resta sul bottone; quando le voci finiscono il bottone se ne va e il
/// fuoco passa alla prima voce nuova, invece di cadere sul corpo della pagina.
function showMoreItems(el: HTMLElement, onAction: Port): void {
  const node = rendered.get(el)?.node;
  if (node?.node !== "list") return;
  const before = Math.max(LIST_PAGE, listShown.get(el) ?? 0);
  listShown.set(el, before + LIST_PAGE);
  const more = el.querySelector<HTMLElement>(`:scope > .${LIST_MORE}`);
  const hadFocus = more?.contains(document.activeElement) ?? false;
  passInputs = drawInputs();
  withinForm(enclosedInForm(el), () => drawListItems(el, node.items, onAction, false));
  markListItems(el);
  if (hadFocus && !more?.isConnected) {
    const first = el.children[before];
    if (first instanceof HTMLElement) {
      if (first.tabIndex < 0 && !first.hasAttribute("tabindex")) first.tabIndex = -1;
      first.focus();
    }
  }
}

/// Ogni figlio di una lista è una sua voce, anche quando il provider non ci
/// mette un `list_item` ma una riga — una voce con un bottone accanto, come le
/// menzioni da collegare. Senza, il bottone risultava figlio diretto della
/// lista, che ammette solo voci, e le voci annidate nella riga si
/// annunciavano come voci della lista esterna. La riga diventa la voce, e le
/// voci che contiene smettono di dichiararsi tali (non quelle di una lista
/// annidata, che sono sue): una voce che si attiva diventa il bottone che è,
/// come l'etichetta di un albero, le altre restano testo.
function markListItems(list: HTMLElement): void {
  for (const child of list.children) {
    if (!(child instanceof HTMLElement) || child.classList.contains("ui-list-item")) continue;
    if (child.classList.contains(LIST_MORE)) continue;
    child.setAttribute("role", "listitem");
    markItemTicks(child);
    for (const inner of child.querySelectorAll<HTMLElement>('.ui-list-item[role="listitem"]')) {
      if (inner.parentElement?.closest('[role="list"]') !== list) continue;
      if (inner.hasAttribute("tabindex")) inner.setAttribute("role", "button");
      else inner.removeAttribute("role");
    }
  }
}

function draw(node: UiNode, onAction: Port): HTMLElement {
  switch (node.node) {
    case "stack": {
      const el = div("ui-stack");
      el.style.display = "flex";
      el.style.flexDirection = node.dir === "row" ? "row" : "column";
      // La direzione anche come attributo: la pelle veste le righe (vanno a
      // capo, la voce si stringe, i bottoni no) senza leggere uno stile inline.
      el.dataset.dir = node.dir === "row" ? "row" : "column";
      el.style.gap = `${node.gap}px`;
      for (const child of node.children) el.appendChild(renderUiNode(child, onAction));
      return el;
    }
    case "text": {
      const el = div("ui-text");
      el.textContent = node.content;
      return el;
    }
    case "heading": {
      const el = document.createElement(`h${Math.min(Math.max(node.level, 1), 6)}`);
      el.className = "ui-heading";
      el.textContent = node.content;
      return el;
    }
    case "list": {
      const el = div("ui-list");
      // Il ruolo fa dire a un lettore di schermo «lista, sei elementi» e la fa
      // saltare: un `div` pieno di `div` è una lista solo per chi guarda.
      el.setAttribute("role", "list");
      drawListItems(el, node.items, onAction, true);
      markListItems(el);
      return el;
    }
    case "list_item": {
      const el = div("ui-list-item");
      // Stessa regola dell'albero (A04): il bersaglio è la voce intera, che può
      // ricevere il fuoco via `activatable`. Multilinea consentita: `min` e non
      // altezza fissa. La misura sta in `structure.css` (`.ui-list-item`), e
      // non in linea, perché la pelle la possa cambiare.
      el.setAttribute("role", "listitem");
      // `selected` è uno stato del nodo (§2.1), e va detto anche a chi non
      // vede lo sfondo cambiato. `aria-current` e non `aria-selected`: il
      // secondo vale dentro un widget di selezione (una listbox), e questa è
      // una lista — dichiarare uno stato in un contesto che non lo prevede è
      // il modo di farlo ignorare in silenzio.
      if (node.selected) el.setAttribute("aria-current", "true");
      else el.removeAttribute("aria-current");
      connect(el, node.action, onAction);
      // Una voce che nomina una nota (`drag`) ne porta l'icona in testa, come
      // nell'albero: quella della pagina, o la figura del formato.
      if (node.drag?.kind === "document") el.appendChild(documentIcon(node.drag.doc));
      const title = div("ui-list-item-title");
      title.textContent = node.title;
      el.appendChild(title);
      if (node.subtitle) {
        const sub = div("ui-list-item-subtitle");
        sub.textContent = node.subtitle;
        el.appendChild(sub);
      }
      return el;
    }
    case "button": {
      const el = document.createElement("button");
      el.className = `ui-button intent-${node.intent}`;
      el.textContent = node.label;
      connect(el, node.action, onAction);
      return el;
    }
    case "html": {
      const el = div("ui-html");
      // Riservato al codice fidato: il kernel rifiuta questa variante da un
      // provider non fidato (`UiNode::validate_untrusted`), in un punto solo.
      //
      // E passa comunque dal sanitizer (§3.6): i due prendereddi rispondono a due
      // domande diverse — il kernel dice *chi* può mandare markup, questo dice
      // *quale* markup entra nella webview. Il codice fidato non è codice
      // infallibile, e la fonte di un frammento «già escapato lato Rust» può
      // essere un embed o un tema.
      setSanitizedHtml(el, node.html);
      return el;
    }
    case "web_view": {
      // Monitor montato una volta dal punto di montaggio (I08): qui solo il frame.
      const frame = document.createElement("iframe");
      frame.className = "ui-webview";
      // Il nodo è del solo codice fidato (`UiNode::validate_untrusted`) e la
      // CSP non apre frame; un indirizzo che non è `https:` resta comunque
      // fuori, e il frame vuoto è `about:blank`.
      if (/^https:\/\//i.test(node.url)) frame.src = node.url;
      frame.style.height = `${node.height}px`;
      frame.setAttribute("sandbox", "allow-scripts");
      // Un `<iframe>` senza titolo è, per chi lo incontra navigando, «frame»
      // e basta — e non c'è modo di sapere se valga la pena entrarci. Per un
      // frame il nome accessibile è il `title`, e solo lui: un `aria-label`
      // l'audit non lo legge. Il contratto non porta un titolo per questo nodo,
      // quindi il meglio che si possa dire è l'indirizzo: è poco, ed è comunque
      // l'unica cosa vera che la shell sappia. Un titolo vero è roba del
      // contratto, non di qui.
      frame.title = node.url;
      frame.setAttribute("role", "document");
      // Chromium porta il fuoco di un frame nel documento figlio: l'elemento
      // iframe non entra quindi in `:focus-visible`, e un anello applicato a
      // lui non può essere dipinto. Un involucro non interattivo osserva il
      // fuoco con `:focus-within`, senza togliere al frame il suo Tab o il suo
      // documento interattivo.
      const shell = document.createElement("div");
      shell.className = "ui-webview-frame";
      shell.appendChild(frame);
      return shell;
    }
    case "section": {
      const el = document.createElement("details");
      el.className = "ui-section";
      el.open = !node.collapsed;
      const summary = document.createElement("summary");
      summary.textContent = node.title;
      el.appendChild(summary);
      const body = div("ui-children");
      for (const child of node.children) body.appendChild(renderUiNode(child, onAction));
      el.appendChild(body);
      return el;
    }
    case "table": {
      const el = document.createElement("table");
      el.className = "ui-table";
      const head = document.createElement("thead");
      const hr = document.createElement("tr");
      for (const col of node.columns) {
        const th = document.createElement("th");
        th.textContent = col.title;
        th.style.textAlign = col.align === "start" ? "left" : col.align === "end" ? "right" : "center";
        hr.appendChild(th);
      }
      head.appendChild(hr);
      el.appendChild(head);
      const body = document.createElement("tbody");
      body.className = "ui-children";
      for (const row of node.rows) body.appendChild(renderUiNode(row, onAction));
      el.appendChild(body);
      markButtonTable(el);
      return el;
    }
    case "row": {
      const el = document.createElement("tr");
      el.className = "ui-row";
      connect(el, node.action, onAction);
      for (const cell of node.cells) {
        const td = document.createElement("td");
        td.appendChild(renderUiNode(cell, onAction));
        el.appendChild(td);
      }
      ensureRowCell(el);
      return el;
    }
    case "tree": {
      const el = div("ui-tree");
      el.setAttribute("role", "tree");
      for (const root of node.roots) el.appendChild(renderUiNode(root, onAction));
      return el;
    }
    case "tree_item": {
      const el = div("ui-tree-item");
      const row = div("ui-tree-label");
      // A04 sul bersaglio vero, non sul contenitore: il fuoco va alla riga
      // (attivabile qui sotto), quindi è la riga a dover valere 32px a densità
      // normale e almeno 24px ovunque. `space-9` è 24/32/36px nelle tre
      // densità: il pavimento a 28px è la V13 per la compatta, e per G04
      // l'accessibilità prevale sulla scala quando la scala scende sotto. La
      // misura la scrive `structure.css` (`.ui-tree-label`).
      // Il testo in un elemento anonimo non si restringe e l'ellissi della
      // pelle morirebbe: sta in uno `span` che può farlo, senza classi nuove
      // (`.ui-tree-label > span` nella struttura).
      const text = document.createElement("span");
      text.textContent = node.label;
      row.appendChild(text);
      connect(row, node.action, onAction);
      // Il ruolo sta sul **contenitore** e non sull'etichetta, perché è il
      // contenitore ad avere i figli: un `treeitem` che non contiene il proprio
      // gruppo è un albero piatto per chi lo legge. Il nome però viene
      // dall'etichetta e non dal contenitore, o sarebbe l'etichetta *più tutto
      // il sottoalbero* — che su una cartella con cento note è un nome lungo
      // cento note.
      const labelId = identifier("albero");
      row.id = labelId;
      el.setAttribute("role", "treeitem");
      el.setAttribute("aria-labelledby", labelId);
      if (node.selected) el.setAttribute("aria-selected", "true");
      el.appendChild(row);
      const children = div("ui-children");
      children.hidden = !node.expanded;
      // `aria-expanded` solo su chi ha davvero dei figli: dichiararlo su una
      // foglia annuncia «compresso» a chi non ha niente da espandere.
      if (node.children.length > 0) {
        el.setAttribute("aria-expanded", String(node.expanded));
        children.setAttribute("role", "group");
      }
      for (const child of node.children) children.appendChild(renderUiNode(child, onAction));
      el.appendChild(children);
      markItemTicks(el);
      return el;
    }
    case "tabs": {
      const el = div("ui-tabs");
      const bar = div("ui-tab-bar");
      el.appendChild(bar);
      const body = div("ui-children");
      for (const tab of node.tabs) body.appendChild(renderUiNode(tab, onAction));
      el.appendChild(body);
      showTab(el, Math.min(node.active, Math.max(node.tabs.length - 1, 0)));
      tabHeaders(el, node.tabs, onAction);
      return el;
    }
    case "tab": {
      const el = div("ui-tab");
      // Il pannello di una scheda. L'`aria-labelledby` che lo lega alla sua
      // linguetta lo mette `intestazioniSchede`, perché è là che le linguette
      // nascono e solo là si sa quale appartiene a quale.
      el.setAttribute("role", "tabpanel");
      el.id = identifier("scheda");
      const body = div("ui-children");
      for (const child of node.children) body.appendChild(renderUiNode(child, onAction));
      el.appendChild(body);
      return el;
    }
    case "badge": {
      const el = document.createElement("span");
      el.className = `ui-badge intent-${node.intent}`;
      el.textContent = node.label;
      return el;
    }
    case "icon": {
      // La figura del set della shell (`ui/icons.ts`), di serie o registrata.
      // Un nome che questa shell non conosce non disegna niente: un'icona
      // mancante non deve rompere un pannello.
      const el = document.createElement("span");
      el.className = "ui-icon";
      el.dataset.icon = node.name;
      const svg = iconEl(node.name);
      if (svg) el.append(svg);
      setTooltip(el, node.name);
      return el;
    }
    case "progress": {
      const el = div("ui-progress");
      const bar = document.createElement("progress");
      if (node.value !== null) {
        bar.max = 1;
        bar.value = node.value;
      }
      el.appendChild(bar);
      if (node.label) {
        const text = div("ui-progress-label");
        text.textContent = node.label;
        // La `<progress>` prende il nome dall'etichetta che le sta accanto.
        // Senza, un lettore di schermo annuncia «barra di avanzamento, 40%» —
        // e il 40% *di cosa* è precisamente l'informazione che serve.
        const id = identifier("avanzamento");
        text.id = id;
        bar.setAttribute("aria-labelledby", id);
        el.appendChild(text);
      }
      return el;
    }
    case "separator":
      return document.createElement("hr");
    case "empty_state": {
      const el = div("ui-empty-state");
      const title = div("ui-empty-title");
      title.textContent = node.title;
      el.appendChild(title);
      if (node.detail) {
        const detail = div("ui-empty-detail");
        detail.textContent = node.detail;
        el.appendChild(detail);
      }
      if (node.action) {
        const button = document.createElement("button");
        button.className = "ui-button intent-primary";
        // U43: il bottone dice ciò che fa, non ripete il testo del pannello.
        // L'azione è ciò che il provider ha dichiarato: nome leggibile, non id.
        button.textContent = node.title;
        connect(button, node.action, onAction);
        el.appendChild(button);
      }
      return el;
    }
    case "key_value": {
      const el = document.createElement("dl");
      el.className = "ui-key-value";
      for (const entry of node.entries) {
        const dt = document.createElement("dt");
        dt.textContent = entry.label;
        const dd = document.createElement("dd");
        dd.textContent = entry.value;
        el.append(dt, dd);
      }
      return el;
    }
    // Un campo si disegna come si riconcilia: lo scheletro, e poi lo stesso
    // `applicaCampo` che gli riscriverà addosso ogni nodo successivo.
    case "text_input":
    case "date_picker":
    case "text_area":
    case "number":
    case "slider":
    case "checkbox":
    case "select":
    case "radio": {
      const el = fieldSkeleton(node);
      applyField(el, node, onAction);
      return el;
    }
    case "form": {
      const el = document.createElement("form");
      el.className = "ui-form";
      const body = div("ui-children");
      withinForm(true, () => {
        for (const child of node.children) body.appendChild(renderUiNode(child, onAction));
      });
      el.appendChild(body);
      const dispatchAction = document.createElement("button");
      dispatchAction.type = "submit";
      dispatchAction.className = "ui-button ui-submit intent-primary";
      dispatchAction.textContent = node.submit_label;
      connect(dispatchAction, node.submit, onAction);
      el.appendChild(dispatchAction);
      // Un form nella pagina naviga, se qualcuno lo lascia fare.
      el.addEventListener("submit", (e) => e.preventDefault());
      return el;
    }
    case "custom": {
      // **Il ramo che aspettava il suo primo cliente**, e il cliente è
      // arrivato: dalla §3.3 il grafo è un `ViewProvider` che manda i suoi nodi
      // e i suoi archi dentro un `Custom`, e questa shell sa disegnarlo.
      //
      // Quali `ns` conosca non è scritto qui: sta in `ui/custom.ts`, e chi ne
      // registra uno non tocca questo file. Un `ns` sconosciuto continua a
      // ricevere il **fallback**, che è ciò che il contratto chiede a chi non
      // lo conosce — ed è la condizione normale per un plugin di terzi fino a
      // M5, non un caso d'errore.
      const el = div("ui-custom");
      el.dataset.ns = node.ns;
      const draw = customRenderer(node.ns, node.payload);
      if (draw) {
        // Lo smontaggio torna dal renderer e si mette da parte: un canvas con
        // un `requestAnimationFrame` in volo su un elemento che nessuno guarda
        // più è un ciclo che continua a girare per sempre, e a saperlo è solo
        // chi lo ha acceso.
        // Quello che il renderer riceve è la **porta**, e conta perché lui è
        // l'unico a cui il riconciliatore non ridà niente: se il payload non
        // cambia, l'elemento resta e il widget dentro pure, per quanti
        // ridisegni faccia la view intorno. Un handler nudo qui invecchierebbe
        // e ci resterebbe.
        const context = contextOf(onAction);
        drawnIn.set(el, context);
        const unmount = draw(el, node.payload, onAction, context);
        if (unmount) disposers.set(el, unmount);
      } else {
        asDateTime(node.ns, () => node.fallback.forEach((child) => el.appendChild(renderUiNode(child, onAction))));
        if (node.ns === CONFIRM_NS) wireConfirm(el, node.payload, onAction);
        if (node.ns === DISCLOSURE_NS) markDisclosure(el, node.payload);
      }
      return el;
    }
    case "pending": {
      const el = div("ui-pending");
      // I due stati del §2.5 sono le uniche cose che compaiono **da sole**,
      // dopo che l'utente ha smesso di guardare: chi non vede lo schermo non
      // ha modo di accorgersene se nessuno glielo dice. `status` e non
      // `alert`: «sto caricando» non interrompe ciò che si sta leggendo.
      el.setAttribute("role", "status");
      el.textContent = node.label ?? "…";
      return el;
    }
    case "failed": {
      const el = div("ui-failed");
      // Qui invece sì: un guasto è la cosa che va detta subito, o l'utente
      // resta ad aspettare un pannello che ha già smesso di provarci.
      el.setAttribute("role", "alert");
      const messageElement = div("ui-failed-message");
      messageElement.textContent = node.message;
      el.appendChild(messageElement);
      if (node.retry) {
        const button = document.createElement("button");
        button.className = "ui-button";
        button.textContent = t("app.retry");
        // U43: bersaglio reale >=24px anche nel fallback d'errore; il bottone
        // nativo ha già nome accessibile dal suo testo (V15: niente aria extra).
        button.style.minHeight = "max(var(--space-8, 24px), 24px)";
        connect(button, node.retry, onAction);
        el.appendChild(button);
      }
      return el;
    }
  }
}

// ---------------------------------------------------------------------------
// Pezzi comuni
// ---------------------------------------------------------------------------

function div(className: string): HTMLElement {
  const el = document.createElement("div");
  el.className = className;
  return el;
}

// ---------------------------------------------------------------------------
// I campi (§2.1)
// ---------------------------------------------------------------------------
//
// **Un campo ha un elenco solo di attributi, e lo attraversano tutte e due le
// sue vite.** Prima ne aveva due — quello che il disegno scriveva e quello che
// la riconciliazione riscriveva — e due elenchi che nessuno confronta
// divergono: divergevano su nove voci, e ogni voce era un campo reuseto che
// mostrava o mandava la forma di ieri funzionando. È la stessa regola della
// [0118](../../../docs/decisions/0189-ipc-sottile-e-tipizzato.md)
// spostata dagli ascoltatori agli attributi: chi ne aggiunge uno lo scrive qui
// dentro e ce l'ha in tutte e due le vite senza saperlo.

/// I nodi che sono un **campo**: portano un `field`, un valore che l'utente
/// cambia, un'etichetta e un'azione.
type Field = Extract<UiKind, { field: string }>;

/// Lo scheletro di un campo: gli elementi che vivono quanto il campo.
///
/// Non scrive **niente** che venga dal nodo se non la sua specie — che è
/// l'unica cosa che il riconciliatore non può cambiare senza ricostruire.
function fieldSkeleton(node: Field): HTMLElement {
  switch (node.node) {
    case "text_input":
    case "date_picker": {
      const el = node.node === "date_picker" ? dateSkeleton() : drawingDateTime() ? dateSkeleton("date_time") : div("ui-text-input");
      if (!el.querySelector("input")) el.appendChild(document.createElement("input"));
      return el;
    }
    case "text_area": {
      const el = div("ui-text-area");
      el.appendChild(document.createElement("textarea"));
      return el;
    }
    case "number":
    case "slider": {
      const el = div(node.node === "slider" ? "ui-slider" : "ui-number");
      el.appendChild(document.createElement("input"));
      return el;
    }
    case "checkbox": {
      // Il contenitore **è** la `<label>`: la spunta la nomina l'avvolgimento,
      // che vale quanto un `for` e non ha bisogno di un id.
      const el = document.createElement("label");
      el.className = "ui-checkbox";
      const input = document.createElement("input");
      input.type = "checkbox";
      const text = document.createElement("span");
      text.className = "ui-field-label";
      el.append(input, text);
      return el;
    }
    case "select": {
      const el = div("ui-select");
      el.appendChild(document.createElement("select"));
      return el;
    }
    case "radio":
      return div("ui-radio");
  }
}

/// **Tutto ciò che di un campo dipende dal nodo, in un posto solo.**
///
/// La chiamano il disegno e la riconciliazione con la stessa riga. `false` =
/// lo scheletro non è quello di questa specie, cioè ricostruiscilo.
function applyField(el: HTMLElement, node: Field, onAction: Port): boolean {
  switch (node.node) {
    case "text_input":
    case "date_picker": {
      const input = el.querySelector("input");
      if (!input) return false;
      if (node.node === "text_input") attribute(input, "placeholder", node.placeholder);
      if (isDateField(el)) writeDate(input, node.value ?? ""); else writeValue(input, node.value ?? "");
      value(el, () => ({ type: "text", value: isDateField(el) ? readDate(input) : input.value }));
      staticControl(input, node.action);
      actionsOfField(input, node.action, onAction);
      break;
    }
    case "text_area": {
      const area = el.querySelector("textarea");
      if (!area) return false;
      area.rows = node.rows;
      writeValue(area, node.value);
      value(el, () => ({ type: "text", value: area.value }));
      staticControl(area, node.action);
      actionsOfField(area, node.action, onAction);
      break;
    }
    case "number":
    case "slider": {
      const input = el.querySelector("input");
      if (!input) return false;
      input.type = node.node === "slider" ? "range" : "number";
      // Gli estremi **prima** del valore: un `range` con i suoi limiti ancora
      // da scrivere ritaglia il valore che gli si dà, e il ritaglio non si
      // disfa quando i limiti arrivano.
      attribute(input, "min", node.min === null ? null : String(node.min));
      attribute(input, "max", node.max === null ? null : String(node.max));
      attribute(input, "step", node.step === null ? null : String(node.step));
      writeValue(input, node.value === null ? "" : String(node.value));
      value(el, () => ({ type: "number", value: Number(input.value) }));
      staticControl(input, node.action);
      actionsOfField(input, node.action, onAction);
      break;
    }
    case "checkbox": {
      const input = el.querySelector("input");
      if (!input) return false;
      if (document.activeElement !== input) input.checked = node.value;
      value(el, () => ({ type: "bool", value: input.checked }));
      staticControl(input, node.action);
      actionsOfField(input, node.action, onAction);
      break;
    }
    case "select": {
      const select = el.querySelector("select");
      if (!select) return false;
      select.multiple = node.multiple;
      options(select, node.options, node.value);
      value(el, () => {
        const choices = Array.from(select.selectedOptions).map((o) => o.value);
        // `multiple` si legge **dal DOM**, non dal nodo di questo giro: quel
        // nodo è vecchio al giro dopo, e un select diventato multiplo
        // continuerebbe a riportare un `text` — la 0118 applicata al valore.
        return select.multiple
          ? { type: "choices", value: choices }
          : { type: "text", value: choices[0] ?? "" };
      });
      staticControl(select, node.action);
      actionsOfField(select, node.action, onAction);
      break;
    }
    case "radio": {
      radioButtons(el, node, onAction);
      // Il valore di un gruppo di radio è ciò che è spuntato adesso, e basta:
      // niente variabile catturata a fare da memoria: sarebbe la «seconda
      // verità» che la testata di questo file esiste per non avere.
      value(el, () => ({
        type: "text",
        value: el.querySelector<HTMLInputElement>("input[type=radio]:checked")?.value ?? "",
      }));
      break;
    }
  }
  // Ciò che vale per ogni campo, e in fondo perché il controllo e l'etichetta
  // devono esistere già.
  //
  // Il nome del campo sta **sul contenitore** e in nessun altro posto: c'era
  // anche un `data-field` su ogni controllo, e non lo leggeva nessuno — un
  // secondo posto dove scrivere la stessa cosa è la prima metà di due cose che
  // divergono, che è il difetto di cui questa sezione è la cura.
  el.dataset.field = node.field;
  label(el, node.label);
  bindLabel(el, node.field);
  return true;
}

/// Un attributo che c'è o non c'è: `null` lo toglie.
///
/// La differenza si vede solo al riuso — un campo che perde il segnaposto e se
/// lo tiene scritto sotto suggerisce quello di un altro nodo — ed è la ragione
/// per cui non basta assegnare la proprietà quando c'è.
function attribute(el: HTMLElement, name: string, value: string | null): void {
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

/// Il valore del provider, senza sovrascrivere chi sta scrivendo.
///
/// Chi ha le dita sul campo ha ragione: il valore nuovo lo vedrà al prossimo
/// giro, quando avrà smesso — e intanto l'azione manda ciò che c'è davvero.
function writeValue(control: HTMLInputElement | HTMLTextAreaElement, v: string): void {
  if (document.activeElement !== control && control.value !== v) control.value = v;
}

/// Le opzioni di un `select`, riconciliate invece che rifatte.
///
/// Un'opzione in più o in meno non ricostruisce il campo: prima lo faceva —
/// `update` tornava `false` appena l'elenco cambiava — e un `select` che
/// perdeva il fuoco a ogni cambio di opzioni è la stessa cosa che il §2.8
/// esiste per non fare.
function options(select: HTMLSelectElement, options: UiOption[], value: string[]): void {
  while (select.options.length > options.length) select.remove(select.options.length - 1);
  options.forEach((option, i) => {
    const opt = select.options[i] ?? select.appendChild(document.createElement("option"));
    opt.value = option.value;
    opt.textContent = option.label;
  });
  if (document.activeElement === select) return;
  for (const opt of Array.from(select.options)) opt.selected = value.includes(opt.value);
}

interface RadioReconciliation {
  /// Ultimo valore arrivato dal provider. È quello da applicare quando il
  /// controllo non è più in mano all'utente.
  providerValue: string | null;
  /// Una scelta locale non ancora confermata dal provider. Un rerender può
  /// quindi portare ancora il valore precedente senza cancellare la scelta.
  pendingValue: string | null;
  listenersInstalled: boolean;
}

const radioReconciliation = new WeakMap<HTMLElement, RadioReconciliation>();

function applyRadioValue(el: HTMLElement, value: string | null): void {
  for (const input of el.querySelectorAll<HTMLInputElement>("input[type=radio]")) {
    input.checked = value !== null && input.value === value;
  }
}

function installRadioReconciliation(el: HTMLElement, state: RadioReconciliation): void {
  if (state.listenersInstalled) return;
  state.listenersInstalled = true;
  // `change` is the point at which the browser has applied the user's choice.
  // Keep that choice until the provider acknowledges it or the group blurs.
  el.addEventListener("change", () => {
    state.pendingValue = el.querySelector<HTMLInputElement>("input[type=radio]:checked")?.value ?? null;
  });
  // `focusout` bubbles and carries the next focus target. Moving between two
  // radios in the same group must not reconcile in the middle of the move.
  el.addEventListener("focusout", (event) => {
    const related = (event as FocusEvent).relatedTarget;
    if (related instanceof Node && el.contains(related)) return;
    state.pendingValue = null;
    applyRadioValue(el, state.providerValue);
  });
}

/// I bottoni di un gruppo di radio, riconciliati.
///
/// **Il nome del gruppo è l'identità di questo gruppo**, non il nome del campo.
/// Era `radio-${field}`, cioè una stringa sola per tutto il documento: due view
/// che mostrano lo stesso campo — due pannelli, che è la forma normale di una
/// view — erano per il browser un gruppo solo, e scegliere di qua deselezionava
/// di là. Dentro un `<form>` non succedeva, e non per merito di questo codice:
/// il browser scopa già un gruppo al suo form, per specifica.
///
/// Il nome è l'id del contenitore, che è **lo stesso elemento** che porta
/// `role="radiogroup"`: l'esclusività nativa e quella dichiarata sono lo stesso
/// gruppo, o sono due gruppi che dicono due cose diverse allo stesso utente.
function radioButtons(el: HTMLElement, node: Field & { node: "radio" }, onAction: Port): void {
  if (!el.id) el.id = identifier("gruppo-radio");
  let state = radioReconciliation.get(el);
  if (!state) {
    state = { providerValue: node.value, pendingValue: null, listenersInstalled: false };
    radioReconciliation.set(el, state);
  }
  state.providerValue = node.value;
  installRadioReconciliation(el, state);

  const active = document.activeElement;
  const focused =
    active instanceof HTMLInputElement && active.type === "radio" && el.contains(active);
  // A provider value equal to the pending local value is the acknowledgement:
  // it is safe to apply it and forget the pending choice. A different value
  // while focused is still a stale response and must leave the DOM untouched.
  const acknowledged = state.pendingValue !== null && state.pendingValue === node.value;
  const preserveActive = focused && !acknowledged;

  const rows = Array.from(el.querySelectorAll<HTMLElement>(":scope > .ui-radio-option"));
  for (const row of rows.slice(node.options.length)) row.remove();
  node.options.forEach((option, i) => {
    const row = rows[i] ?? newItemOption(el);
    const input = row.querySelector<HTMLInputElement>("input")!;
    input.name = el.id;
    input.value = option.value;
    staticControl(input, node.action);
    row.querySelector<HTMLElement>("span")!.textContent = option.label;
    actionsOfField(input, node.action, onAction);
  });
  if (!preserveActive) {
    applyRadioValue(el, node.value);
    state.pendingValue = null;
  }
}

function newItemOption(el: HTMLElement): HTMLElement {
  const row = document.createElement("label");
  row.className = "ui-radio-option";
  const input = document.createElement("input");
  input.type = "radio";
  row.append(input, document.createElement("span"));
  el.appendChild(row);
  return row;
}

/// L'etichetta di un campo — **anche quando compare o sparisce**.
///
/// Riallineava solo il testo di un'etichetta che c'era già, e sono i due versi
/// dello stesso difetto: un campo reuseto che perdeva l'etichetta se la teneva
/// addosso, e uno che la guadagnava restava anonimo. Non si vedono finché non è
/// lo stesso elemento a fare due nodi diversi.
function label(el: HTMLElement, label: string | null): void {
  const existing = el.querySelector<HTMLElement>(":scope > .ui-field-label");
  if (label === null) {
    existing?.remove();
    return;
  }
  if (existing) {
    existing.textContent = label;
    return;
  }
  // Un `<div>` accanto a un `<input>` *sembra* un'etichetta solo a chi guarda:
  // un lettore di schermo annuncia «casella di testo» senza il suo nome.
  const text = document.createElement("label");
  text.className = "ui-field-label";
  text.textContent = label;
  el.prepend(text);
}

/// Lega l'etichetta di un campo al controllo che nomina.
///
/// Passa da qui **ogni** campo del protocollo, che è il motivo per cui sta qui
/// e non in sei posti: è l'ultima cosa che `applicaCampo` fa, quindi è l'unico
/// punto in cui il controllo esiste già e l'etichetta pure.
///
/// I due casi che non lega, e vanno bene entrambi:
///
/// - **Il gruppo di radio.** Non c'è un controllo solo da nominare, ce ne sono
///   N, e ognuno ha già la propria `<label>` che lo avvolge. L'etichetta del
///   gruppo diventa allora una didascalia — che un `for` verso un solo bottone
///   renderebbe peggio, non meglio, perché nominerebbe la prima opzione col
///   nome del gruppo.
/// - **La casella di spunta.** Il suo contenitore *è* la `<label>`, e
///   l'avvolgimento è già un legame — quello implicito, che vale quanto il
///   `for` e non ha bisogno di un id.
///
/// # Quando l'etichetta non c'è affatto
///
/// `label` è `Option<Text>` per cinque campi su sette (`text_area`, `number`,
/// `select`, `slider`, `date_picker`), e chi la lascia vuota non sta chiedendo
/// un campo anonimo: sta dicendo che il contesto attorno lo spiega già. Solo
/// che il contesto lo vede chi guarda lo schermo — chi ascolta sente «casella
/// di testo» e deve compilarla a indovinare. È il difetto che il prendereddio di
/// questa voce ha trovato per primo.
///
/// Il ripiego è il **nome del campo**, ed è brutto apposta: `tags` non è prosa,
/// è un identificatore, e si nota. È lo stesso gradino ultimo della scala della
/// [decisione 0040](../../../docs/decisions/0192-impostazioni-locale-e-temi.md) — «brutto,
/// onesto e soprattutto cercabile» —, per la stessa ragione: un ripiego che
/// inventasse un'etichetta plausibile («Testo») renderebbe un campo senza nome
/// indistinguibile da uno nominato male.
function bindLabel(el: HTMLElement, field: string): void {
  // Un gruppo di radio si nomina **in blocco** anche qui: mettere il nome del
  // campo su ogni bottone coprirebbe l'etichetta della singola opzione, che è
  // l'unica cosa buona che quel bottone abbia già.
  const radio = el.querySelector("input[type=radio]") !== null;
  // Per decidere se un nome *esiste* vale ogni `.ui-field-label` — anche lo
  // `<span>` della casella di spunta, che nomina per avvolgimento. Per
  // decidere se **legarlo** vale solo la `<label>`, che è l'unica ad avere un
  // `for`.
  const visible = el.querySelector<HTMLElement>(":scope > .ui-field-label");
  const control = el.querySelector<HTMLElement>("input, textarea, select");
  if (!visible) {
    // Un'etichetta che se ne va si porta via il proprio legame: un
    // `aria-labelledby` verso un elemento che non c'è più è un nome che nessuno
    // legge, ed è il difetto che `verificaAccessibilita` chiama «riferimento
    // nel vuoto».
    el.removeAttribute("aria-labelledby");
    if (radio) {
      el.setAttribute("role", "radiogroup");
      el.setAttribute("aria-label", field);
      return;
    }
    control?.setAttribute("aria-label", field);
    return;
  }

  // E il verso opposto: un campo che *guadagna* un'etichetta non tiene il
  // ripiego, o si ritroverebbe nominato due volte e la seconda col nome brutto.
  el.removeAttribute("aria-label");
  control?.removeAttribute("aria-label");
  const label = el.querySelector<HTMLLabelElement>(":scope > label.ui-field-label");
  if (!label || !control) return;
  // Il nome va al **gruppo**, che è ciò che `radiogroup` esiste per rendere
  // nominabile.
  if (radio) {
    if (!label.id) label.id = identifier("gruppo");
    el.setAttribute("role", "radiogroup");
    el.setAttribute("aria-labelledby", label.id);
    return;
  }
  if (label.htmlFor) return;
  if (!control.id) control.id = identifier("campo");
  label.htmlFor = control.id;
}

/// Registra come si legge il valore di questo campo, adesso.
function value(el: HTMLElement, read: () => UiValue): void {
  rendered.set(el, { ...(rendered.get(el) ?? { node: { node: "separator" } as UiNode }), read });
}

/// Cosa manda un elemento quando un suo evento scatta, **adesso**.
///
/// # Perché una mappa e non una chiusura
///
/// Un ascoltatore registrato una volta sola con l'`ActionRef` catturato dentro
/// la chiusura è giusto finché l'elemento è nuovo, e diventa **silenziosamente
/// sbagliato** il primo giro che il riconciliatore (§2.8) lo reuse: il campo
/// mostra il valore nuovo, ha il focus giusto, e manda l'azione di ieri. Non
/// smette di funzionare — fa la cosa sbagliata funzionando, che è peggio.
///
/// La riparazione non è togliere e rimettere l'ascoltatore a ogni
/// riconciliazione (funziona, e va ripetuta a mano dal prossimo che ne aggiunge
/// uno): è che la chiusura **non abbia niente da invecchiare**. Qui dentro
/// l'ascoltatore cattura solo l'elemento e il nome dell'evento — due cose che
/// non cambiano mai — e legge l'azione da questa mappa quando l'evento scatta.
/// Un ascoltatore nuovo registrato da `ascolta` eredita la proprietà gratis.
interface Link {
  action: ActionRef;
  onAction: Port;
  when?: (e: Event) => boolean;
}

/// L'azione in vigore per ogni evento di ogni elemento. `null` = l'elemento ha
/// l'ascoltatore ma il nodo che rappresenta adesso non ha azione.
const links = new WeakMap<HTMLElement, Map<string, Link | null>>();

/// **L'unica porta da cui si registra un ascoltatore d'azione.**
///
/// Chiamarla due volte sullo stesso elemento e sullo stesso evento non
/// accumula: la seconda aggiorna l'azione e il predicato. È ciò che rende
/// sicuro richiamarla dal riconciliatore con la stessa disinvoltura con cui la
/// chiama il disegno.
function listen(
  el: HTMLElement,
  event: string,
  action: ActionRef | null,
  onAction: Port,
  when?: (e: Event) => boolean,
): void {
  let bindings = links.get(el);
  if (!bindings) {
    bindings = new Map();
    links.set(el, bindings);
  }
  const registered = bindings.has(event);
  bindings.set(event, action ? { action, onAction, when } : null);
  if (registered) return;
  el.addEventListener(event, (e) => {
    const link = links.get(el)?.get(event);
    if (!link) return;
    if (link.when && !link.when(e)) return;
    if (event === "click" && e instanceof MouseEvent && e.detail > 1 && !continuesFirstPress(el)) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    void dispatchAction(el, event);
  });
}

/// Un'azione su un elemento cliccabile.
function connect(el: HTMLElement, action: ActionRef | null, onAction: Port): void {
  if (!action) {
    el.classList.remove("clickable");
    // Non basta togliere il click: se questo elemento era attivabile e viene
    // reuseto dal riconciliatore (§2.8) per un nodo senza azione, resterebbe
    // nel giro del tab senza fare niente.
    notActivatable(el);
  } else {
    el.classList.add("clickable");
    // Cliccabile e attivabile sono la stessa cosa, e da qui in poi lo sono per
    // costruzione: passa di qui **ogni** azione di **ogni** nodo dichiarativo,
    // quindi anche quelli dei pannelli che non sono ancora stati scritti.
    activatable(el);
  }
  listen(el, "click", action, onAction);
}

/// **Tutti** gli ascoltatori d'azione di un campo, in un posto solo.
///
/// La chiamano il disegno e la riconciliazione, con le stesse due righe: chi
/// aggiungerà un terzo ascoltatore a un campo lo scrive qui, e lo ha in
/// entrambe le vite del campo senza ricordarsene.
function staticControl(
  control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  action: ActionRef | null,
): void {
  // Un campo senza azione è dato da leggere, non un editor senza salvataggio.
  // Lasciarlo modificabile produce uno stato che sembra accettato e sparisce al
  // primo ridisegno. Il browser espone già la semantica corretta: `disabled`.
  // Dentro un form invece il salvataggio c'è, ed è l'invio: i campi per
  // aggiungere una proprietà o salvare una query non hanno un'azione propria
  // e devono potersi scrivere (IMP-108, IMP-112).
  control.disabled = action === null && !insideForm;
}

function actionsOfField(
  control: HTMLElement,
  action: ActionRef | null,
  onAction: Port,
): void {
  listen(control, "change", action, onAction);
  // Invio = «ho finito»: senza, un campo di ricerca costringerebbe a uscirne
  // per essere ascoltato. Solo dove Invio non vuol già dire altro — in un
  // `<textarea>` è un a capo, su una casella di spunta è la spunta.
  if (acceptEnter(control)) {
    listen(control, "keydown", action, onAction, (e) => (e as KeyboardEvent).key === "Enter" && !composingKey(e as KeyboardEvent));
  }
}

function acceptEnter(control: HTMLElement): boolean {
  if (!(control instanceof HTMLInputElement)) return false;
  return control.type === "text";
}

/// Manda l'azione **in vigore** per questo evento, col suo payload e coi campi
/// in vigore: quelli del form che la contiene, o quelli dell'albero intero
/// fuori da un form.
///
/// Non prende un `ActionRef`, e la mancanza è il prendereddio: un'azione qui non si
/// può passare, quindi non si può catturare in una chiusura e non può
/// invecchiare. Chi ci riprovasse non compila.
/// Gli elementi la cui azione è in volo.
const inFlight = new WeakSet<HTMLElement>();

async function dispatchAction(from: HTMLElement, event: string): Promise<void> {
  const link = links.get(from)?.get(event);
  if (!link) return;
  // Un bottone premuto due volte mentre il provider risponde alla prima
  // ripeteva l'azione: un ripristino, un invio, un «collega» doppi. Finché la
  // prima non torna l'elemento è occupato, e lo dice (`aria-busy`). Solo per
  // i click: un campo cambiato di nuovo porta un valore nuovo, e scartarlo
  // perderebbe ciò che si è scritto.
  if (event === "click") {
    if (inFlight.has(from)) return;
    inFlight.add(from);
    from.setAttribute("aria-busy", "true");
  }
  try {
    await link.onAction(link.action, activeFields(from));
  } finally {
    if (event === "click") {
      inFlight.delete(from);
      from.removeAttribute("aria-busy");
    }
  }
}

export function activeFields(from: HTMLElement): FieldValue[] {
  const scope = from.closest<HTMLElement>(".ui-form") ?? rootOf(from);
  if (!scope) return [];
  const found = new Map<string, UiValue>();
  const candidates = [scope, ...Array.from(scope.querySelectorAll<HTMLElement>("[data-field]"))];
  for (const el of candidates) {
    const field = el.dataset.field;
    const read = rendered.get(el)?.read;
    if (!field || !read) continue;
    // Un campo dichiarato due volte compare una volta sola, con l'ultimo
    // valore: è la regola scritta accanto a `UiAction::fields`.
    found.set(field, read());
  }
  return [...found].map(([field, value]) => ({ field, value }));
}

/// La radice dell'albero disegnato che contiene `el`.
///
/// Si sale **prima** fino al primo elemento che il renderer ha disegnato, e poi
/// fino alla cima: chi manda un'azione può stare su un pezzo di scocca che
/// questo file ha messo lì senza che sia un nodo — la linguetta di una scheda è
/// il caso —, e partire da lui dava «nessuna radice», cioè nessun campo.
function rootOf(el: HTMLElement): HTMLElement | null {
  let current: HTMLElement | null = el;
  while (current && !rendered.has(current)) current = current.parentElement;
  let last: HTMLElement | null = null;
  while (current && rendered.has(current)) {
    last = current;
    current = current.parentElement;
  }
  return last;
}

/// Le linguette di un gruppo di schede: le disegna la shell, perché cambiare
/// scheda è una piega — non serve un giro dal provider (§2.1).
///
/// **Si reuseno, non si rifanno.** Erano l'ultimo pezzo d'albero che non
/// passava da `children`: un `barra.replaceChildren()` a ogni riconciliazione, cioè
/// esattamente ciò che il §2.8 esiste per non fare. Chi ci stava sopra col tab
/// perdeva il fuoco a ogni ridisegno della view attorno — e siccome un ridisegno
/// arriva anche da un `IndexUpdated`, bastava salvare per far saltare via il
/// fuoco di chi stava navigando le schede.
///
/// I due pezzi della riparazione non si separano. La posizione della linguetta
/// vive nel `data-index` del bottone e si aggiorna quando il bottone viene
/// riusato; **l'azione no**, e passa da `ascolta` per la ragione della 0118:
/// una chiusura che cattura `tab` manderebbe l'azione del giro in cui è nata, e
/// finché i bottoni si ricostruivano quella chiusura era fresca per caso.
function tabHeaders(el: HTMLElement, tabs: UiNode[], onAction: Port): void {
  const bar = el.querySelector<HTMLElement>(":scope > .ui-tab-bar");
  if (!bar) return;
  bar.setAttribute("role", "tablist");
  // I pannelli, nell'ordine in cui stanno: servono a legare ogni linguetta al
  // suo (`aria-controls`) e viceversa (`aria-labelledby`). È la coppia che
  // permette a un lettore di schermo di dire «scheda 2 di 3, selezionata» e di
  // saltare direttamente al contenuto invece di leggere anche le altre.
  const panels = Array.from(
    el.querySelectorAll<HTMLElement>(":scope > .ui-children > .ui-tab"),
  );
  const existing = Array.from(bar.querySelectorAll<HTMLElement>(":scope > .ui-tab-button"));
  const usedElements = new Set<HTMLElement>();
  tabs.forEach((tab, i) => {
    if (tab.node !== "tab") return;
    const button = existing[i] ?? newItemTab(bar, el, i);
    usedElements.add(button);
    button.dataset.index = String(i);
    button.textContent = tab.label;
    const panel = panels[i];
    if (panel) {
      if (!button.id) button.id = identifier("linguetta");
      button.setAttribute("aria-controls", panel.id);
      panel.setAttribute("aria-labelledby", button.id);
    }
    // Chi ha chiesto di saperlo lo sa; chi non ha dichiarato un'azione non
    // viene disturbato per una piega — e se smette di dichiararla, `ascolta`
    // spegne la sua senza togliere l'ascoltatore.
    listen(button, "click", tab.action, onAction);
  });
  for (const button of existing) if (!usedElements.has(button)) button.remove();
  arrowsBetweenTabs(bar, el);
  markActiveTab(el);
}

/// Una linguetta nuova, con l'indice iniziale della scheda che mostra; il
/// `data-index` viene poi aggiornato se il bottone viene riusato.
function newItemTab(bar: HTMLElement, group: HTMLElement, index: number): HTMLElement {
  const button = document.createElement("button");
  button.className = "ui-tab-button";
  button.setAttribute("role", "tab");
  button.dataset.index = String(index);
  button.addEventListener("click", () => showTab(group, Number(button.dataset.index ?? "0")));
  bar.appendChild(button);
  return button;
}

/// Le frecce dentro una barra di schede: ← → per spostarsi, Home/Fine per
/// andare agli estremi.
///
/// L'ascoltatore sta sulla **barra** e non sulle linguette, e si registra una
/// volta sola: `intestazioniSchede` ridisegna i figli a ogni giro, e un
/// ascoltatore per linguetta sarebbe un ascoltatore in più a ogni ridisegno su
/// un elemento che nel frattempo è stato buttato.
function arrowsBetweenTabs(bar: HTMLElement, group: HTMLElement): void {
  if (bar.dataset.frecce === "sì") return;
  bar.dataset.frecce = "sì";
  bar.addEventListener("keydown", (e) => {
    const buttons = Array.from(
      bar.querySelectorAll<HTMLElement>(":scope > .ui-tab-button"),
    );
    // Il giro si chiude: dall'ultima si torna alla prima. È ciò che fa un tab
    // widget nativo, e chi ci arriva col tasto se lo aspetta.
    const next = tabIndexForKey(Number(group.dataset.active ?? "0"), e.key, buttons.length);
    if (next === null) return;
    e.preventDefault();
    buttons[next]?.click();
    buttons[next]?.focus();
  });
}

function showTab(el: HTMLElement, index: number): void {
  el.dataset.active = String(index);
  markActiveTab(el);
}

function markActiveTab(el: HTMLElement): void {
  const active = Number(el.dataset.active ?? "0");
  const body = el.querySelector<HTMLElement>(":scope > .ui-children");
  const buttons = el.querySelectorAll<HTMLElement>(":scope > .ui-tab-bar > .ui-tab-button");
  buttons.forEach((b, i) => {
    b.setAttribute("aria-selected", String(i === active));
    // Il tab visita **il gruppo**, non ogni linguetta: dentro ci si muove con
    // le frecce. È la convenzione dei tab widget, ed è ciò che evita che una
    // barra da otto schede diventi otto fermate prima del contenuto.
    b.tabIndex = i === active ? 0 : -1;
  });
  if (!body) return;
  Array.from(body.children).forEach((c, i) => {
    if (c instanceof HTMLElement) c.hidden = i !== active;
  });
}
