// Il router degli eventi del kernel.
//
// Prima c'era una funzione sola — `handleKernelEvent` — che conosceva
// privatamente ogni pannello: la lista file, il cestino, la ricerca,
// l'anteprima, la cronologia, l'editor. Aggiungere un pannello significava
// tornare lì, e il §1.2 lo nomina come il sintomo principale del monolite.
//
// Qui l'evento non viene *smistato a mano*: chi ha interesse **dichiara quale
// evento gli interessa**, e chi arriva dopo non tocca questo file. La differenza
// pratica è che il router non importa nessun pannello — quindi non può
// diventare, con l'uso, il posto dove sta la logica di tutti.
import { onKernelEvent } from "../host/ipc";
import type { KernelEvent, KernelNotice, Origin } from "../host/contract";
import { errorText } from "../host/errors";
import { notify } from "../ui/notify";
import { t } from "../i18n/strings";

type EventType = KernelEvent["type"];

/// Un ascoltatore riceve l'evento **già ristretto alla sua variante** (quindi
/// con i suoi campi, senza `if` di riconoscimento) e l'origine, che dice chi ha
/// chiesto l'operazione (decisione 0012) — è ciò che distingue «l'ha riscritta
/// un'altra applicazione» da «l'abbiamo riscritta noi».
type TypedHandler<T extends EventType> = (
  event: Extract<KernelEvent, { type: T }>,
  origin: Origin,
) => void;

/// Come il router li tiene: la restrizione alla variante è una promessa fatta a
/// chi si iscrive, non un'informazione che serva qui — al momento della
/// consegna il tipo è già stato usato per scegliere la lista.
type AnyHandler = (event: KernelEvent, origin: Origin) => void;
type TypedRegistration = { handler: AnyHandler };
type AnyRegistration = { handler: (n: KernelNotice) => void };

const forType = new Map<EventType, TypedRegistration[]>();
const forAny: AnyRegistration[] = [];

/// Iscrive un ascoltatore a **un** tipo di evento e restituisce il suo
/// smontaggio.
export function onEvent<T extends EventType>(
  type: T,
  handler: TypedHandler<T>,
): () => void {
  const registration: TypedRegistration = {
    handler: handler as unknown as AnyHandler,
  };
  const list = forType.get(type);
  if (list) list.push(registration);
  else forType.set(type, [registration]);

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const current = forType.get(type);
    if (!current) return;
    const index = current.indexOf(registration);
    if (index < 0) return;
    current.splice(index, 1);
    if (current.length === 0) forType.delete(type);
  };
}

/// Iscrive un ascoltatore a **tutti** gli eventi e restituisce il suo
/// smontaggio.
///
/// Serve a chi reagisce per **maschera dichiarata** invece che per tipo noto:
/// l'host dei pannelli (`ui/panel-host.ts`) invoca chi ha dichiarato interesse
/// per quell'evento, e l'elenco dei tipi non lo conosce questa shell — per una
/// view del protocollo lo porta il `ViewSpec` a runtime. È l'unico caso
/// legittimo; un pannello che si iscrive qui per comodità sta ricostruendo il
/// vecchio smistatore.
export function onAnyEvent(handler: (n: KernelNotice) => void): () => void {
  const registration: AnyRegistration = { handler };
  forAny.push(registration);
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const index = forAny.indexOf(registration);
    if (index >= 0) forAny.splice(index, 1);
  };
}

/// I vault che questa finestra ha **lasciato** (#216).
///
/// L'host tiene una sessione per vault aperto, e un vault lasciato può restare
/// aperto: la demo tiene quello di prima per tornarci, e il vault lasciato si
/// chiude solo dopo che il nuovo è già aperto, con i suoi ultimi fatti ancora
/// in viaggio sul canale. Il canale è uno, e ogni notice dice di quale vault è
/// (`KernelNotice.vault`): ciò che viene da un vault lasciato non è di quello
/// che la finestra mostra, anche quando nomina una nota con lo stesso id.
///
/// È un elenco di vault lasciati e non «il vault corrente» per l'ordine
/// dell'apertura: i primi fatti del vault in cui si entra (il job
/// dell'indice) partono prima che la risposta di `open_vault` dica alla shell
/// la sua radice, e non devono cadere.
const leftVaults = new Set<string>();

/// La finestra lascia `root`: da qui i suoi fatti non arrivano agli
/// ascoltatori, finché non ci si rientra.
export function leaveVault(root: string): void {
  if (root) leftVaults.add(root);
}

/// La finestra entra (o rientra) in `root`: i suoi fatti tornano a passare.
/// Va chiamata **prima** di chiedere l'apertura all'host. Dice se `root` era
/// fra i lasciati, perché un'apertura rifiutata ce lo rimetta.
export function enterVault(root: string): boolean {
  return leftVaults.delete(root);
}

/// Se `root` è un vault che la finestra ha lasciato e non riaperto.
export function isLeftVault(root: string): boolean {
  return leftVaults.has(root);
}

/// Il notice è di questa finestra? Un fatto senza vault (della macchina)
/// sempre; uno di un vault lasciato no — tranne l'apertura e la chiusura, che
/// nominano la loro radice e servono proprio a chi segue un vault che se ne
/// va (un import che aspetta il suo job, un controllo in corso).
function belongsHere(n: KernelNotice): boolean {
  if (n.vault === undefined || !leftVaults.has(n.vault)) return true;
  return n.event.type === "vault_opened" || n.event.type === "vault_closed";
}

function dispatchNotice(n: KernelNotice): void {
  if (!belongsHere(n)) return;
  // Prima i generici, poi i tipizzati. L'ordine conta per un motivo solo, ma
  // vero: le view dichiarative si ridisegnano da `refresh` qualunque sia
  // Copie: un ascoltatore può smontarsi mentre viene chiamato senza saltare il
  // successivo, né far eseguire una registrazione aggiunta a metà del turno.
  for (const { handler } of [...forAny]) invokeHandler(() => handler(n));
  for (const { handler } of [...(forType.get(n.event.type) ?? [])]) {
    invokeHandler(() => handler(n.event, n.origin));
  }
}


/// Un ascoltatore che sbaglia non deve zittire gli altri: sarebbe metà finestra
/// ferma senza che nulla lo dica, il difetto che il §20.3 chiama «esito buttato
/// via». Qui l'esito si nomina e si prosegue.
function invokeHandler(fn: () => void): void {
  try {
    fn();
  } catch (e) {
    notify(t("kernel.listener_failed", { reason: errorText(e) }), "guasto");
  }
}

/// Attacca il router al canale del kernel. Da invocare una volta sola, dal
/// punto di montaggio.
export function startKernelRouter(): Promise<() => void> {
  return onKernelEvent(dispatchNotice);
}

/// Consegna al router un notice arrivato **per tiraggio** (l'avviso di
/// sessione, §25.5) invece che dal canale.
///
/// La diagnosi «la cartella di configurazione non si può scrivere» nasce
/// all'avvio del backend, quando nessun ascoltatore esiste ancora: una spinta
/// sarebbe persa, e la shell la tira appena il router è in piedi. Un notice
/// tirato è un notice come gli altri — passa da `dispatchNotice` perché ogni
/// ascoltatore lo veda, e l'unica alternativa sarebbe un secondo canale per i
/// guasti, che è esattamente ciò che questo router esiste per non avere.
export function forwardNotice(n: KernelNotice): void {
  dispatchNotice(n);
}
