// I pezzi che rendono usabile ciò che la shell disegna anche senza mouse e
// senza vedere lo schermo (§12.4).
//
// Stanno in un modulo loro e non sparsi nei pannelli per la ragione che rende
// questa voce fattibile *adesso* e cara dopo: le regole di accessibilità non
// sono decorazioni per elemento, sono **invarianti** — «ciò che si clicca si
// raggiunge col linguetta», «una modale non lascia uscire il fuoco», «un campo ha un
// nome». Scritte una volta e chiamate da chi disegna valgono anche per i
// pannelli che non esistono ancora; ricopiate a mano trenta volte valgono nei
// ventinove in cui qualcuno si è ricordato.
//
// Il presidio che le tiene ferme è `ui/a11y.test.ts`, ed è la metà che la 0014
// chiede: *una promessa senza presidio meccanico decade*, e questa decadrebbe
// alla prima view nuova.
import { openLifetime, type Lifetime, type Teardown } from "./lifetime";
import { composingKey } from "../kit/ime";
import { isTab } from "../kit/sign-key";

/// Dove stava il fuoco prima che il puntatore premesse `control`. Chi apre un
/// pannello da un pulsante gli rende il fuoco alla chiusura: aperto da
/// tastiera è il pulsante stesso, ma il clic del puntatore dà il fuoco al
/// pulsante prima che il pannello si apra, e il fuoco tornava lì invece che
/// nel testo dove si stava scrivendo (UX-202). La funzione che torna dice a chi
/// renderlo: chi l'aveva prima del clic se c'è ancora, se no chi l'ha adesso.
export function focusBeforePress(control: HTMLElement, lifetime: Lifetime): () => HTMLElement | null {
  let before: HTMLElement | null = null;
  lifetime.listen(control, "pointerdown", () => {
    const active = document.activeElement;
    before = active instanceof HTMLElement && active !== document.body && active !== control ? active : null;
  });
  // Un tasto sul pulsante è un'apertura da tastiera: vale chi ha il fuoco.
  lifetime.listen(control, "keydown", () => {
    before = null;
  });
  return () => {
    const pressed = before;
    before = null;
    if (pressed?.isConnected) return pressed;
    const active = document.activeElement;
    return active instanceof HTMLElement ? active : null;
  };
}

/// Un id unico nel documento, per legare due elementi (`for`, `aria-labelledby`,
/// `aria-controls`).
///
/// Il contatore basta e non serve nient'altro: gli id vivono quanto il
/// documento, e la shell non li serializza da nessuna parte. Il prefisso serve
/// solo a chi legge il DOM con l'ispettore.
let counter = 0;
export function identifier(prefix: string): string {
  counter += 1;
  return `${prefix}-${counter}`;
}

/// Un id DOM deterministico per un elemento la cui identità resta la stessa fra
/// due ridisegni.
export function stableIdentifier(prefix: string, value: string): string {
  const encoded = Array.from(value, (character) => character.codePointAt(0)!.toString(16)).join("-");
  return `${prefix}-${encoded || "empty"}`;
}

/// Gli elementi che il browser rende già attivabili da tastiera per conto suo.
const NATIVE_INTERACTIVE = new Set(["BUTTON", "A", "INPUT", "SELECT", "TEXTAREA", "SUMMARY"]);

/// Rende attivabile da tastiera un elemento che risponde al click.
///
/// È la riga con la leva più lunga di questa voce. La shell disegna le cose
/// cliccabili come `div` — una voce di lista, l'etichetta di un albero, una
/// riga di tabella — e un `div` con un `addEventListener("click")` è, per chi
/// non usa il mouse, **niente**: non lo raggiunge il tab, non lo annuncia un
/// lettore di schermo, non lo attiva Invio. Non è un difetto di un pannello: è
/// un difetto del *renderer*, quindi si ripara nel renderer e vale per tutti i
/// pannelli, compresi quelli che scriverà un plugin.
///
/// Cosa fa, e cosa deliberatamente non fa:
///
/// - **Non tocca** ciò che è già interattivo. Mettere `tabindex` e
///   `role="button"` su un `<button>` non aggiunge niente e toglie qualcosa:
///   il ruolo implicito è già quello giusto, e un `role` esplicito ridondante è
///   la prima cosa che diverge quando l'elemento cambia.
/// - **Non impone `role="button"` a chi ha già un ruolo**. Una riga di tabella
///   è una riga, e chiamarla pulsante toglierebbe a un lettore di schermo la
///   struttura della tabella per dargli un'etichetta che ha già. Prende il
///   `tabindex` e il tasto, e resta ciò che è.
/// - Invio **e** barra spaziatrice, perché sono i due tasti che attivano un
///   pulsante nativo e chi li usa non sa di essere su un `div`. La barra si
///   ferma qui (`preventDefault`) o farebbe scorrere il pannello sotto.
export function activatable(el: HTMLElement): void {
  if (NATIVE_INTERACTIVE.has(el.tagName)) return;
  el.tabIndex = 0;
  if (!el.hasAttribute("role")) el.setAttribute("role", "button");
  if (el.dataset.activatable === "sì") return;
  el.dataset.activatable = "sì";
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    el.click();
  });
}

/// Toglie ciò che [`activatable`] aveva messo, quando un nodo smette di avere
/// un'azione.
///
/// Serve perché il riconciliatore (§2.8) **riusa** gli elementi: la stessa riga
/// che era cliccabile al giro scorso può non esserlo più a questo, e restare
/// raggiungibile col tab senza fare niente è peggio che non esserlo mai stata —
/// è un vicolo cieco in mezzo all'ordine di lettura.
export function notActivatable(el: HTMLElement): void {
  if (NATIVE_INTERACTIVE.has(el.tagName)) return;
  el.removeAttribute("tabindex");
  if (el.getAttribute("role") === "button") el.removeAttribute("role");
}

/// Gli elementi che possono prendere il fuoco dentro `root`, nell'ordine in cui
/// il tab li visiterebbe.
///
/// `tabindex="-1"` è escluso di proposito: vuol dire «raggiungibile da un
/// programma, non dal tab», ed è esattamente ciò che il contenitore di una
/// modale usa per potersi prendere il fuoco senza entrare nel giro.
/// Le trappole aperte, dalla più vecchia alla più recente.
///
/// È di modulo perché la regola che tiene è fra le trappole e non dentro una:
/// «comanda l'ultima» non si può scrivere in una superficie che le altre non le
/// vede. Si svuota da sé — ogni trappola si toglie quando la si scioglie — e a
/// shell ferma è vuota.
const trapStack: Trap[] = [];

/// Una trappola aperta: la superficie, e dove il fuoco torna quando si scioglie.
interface Trap {
  root: HTMLElement;
  previous: HTMLElement | null;
}

/// La superficie intrappolata `root` è stata aperta da dentro `container`:
/// sciogliendosi renderà il fuoco lì. Dice di chi è un menu montato fuori.
export function focusReturnsInto(root: HTMLElement, container: HTMLElement): boolean {
  return trapStack.some((trap) => trap.root === root && trap.previous !== null && container.contains(trap.previous));
}

/// Chi aveva il fuoco in `from` lo vuole adesso in `to`: ogni trappola aperta
/// che, sciogliendosi, lo renderebbe dentro `from` lo rende a `to`. Serve a
/// chi cambia sotto una superficie aperta (l'editor che passa alla Lettura
/// mentre una finestra chiede): la superficie si tiene il fuoco finché è
/// aperta, e chiusa non lo riporta su un elemento ormai nascosto.
export function redirectFocusReturn(from: HTMLElement, to: HTMLElement): void {
  for (const trap of trapStack) {
    if (trap.previous && trap.previous !== to && from.contains(trap.previous)) trap.previous = to;
  }
}

/// Il fuoco l'ha preso qualcos'altro, di proposito: le trappole aperte la cui
/// superficie soddisfa `owns`, sciogliendosi, non lo riportano indietro. È il
/// clic fuori da un menu che cade su ciò che prende il fuoco (il testo di una
/// nota, un campo): il clic l'ha già dato lì, e riportarlo sul pulsante che
/// aveva aperto il menu manderebbe al pulsante le battute dopo (IMP-151).
/// Escape e una scelta da tastiera lasciano il ritorno com'è.
export function keepFocusWhereItIs(owns: (root: HTMLElement) => boolean): void {
  for (const trap of trapStack) {
    if (owns(trap.root)) trap.previous = null;
  }
}

/// Chi chiude la superficie `root` porta lui il fuoco altrove, più tardi: la
/// sua trappola, sciogliendosi, non lo riporta indietro, e chi chiude riceve
/// l'elemento a cui sarebbe tornato, per rimetterlo lì se poi nessuno lo
/// prende. È la scelta nel selettore rapido: il fuoco lo porta l'apertura nel
/// documento, e riportarlo prima sul vecchio editor costava un ricalcolo dello
/// stile di tutta la pagina sul percorso del gesto.
export function takeFocusReturn(root: HTMLElement): HTMLElement | null {
  for (let i = trapStack.length - 1; i >= 0; i--) {
    const trap = trapStack[i]!;
    if (trap.root !== root) continue;
    const previous = trap.previous;
    trap.previous = null;
    return previous;
  }
  return null;
}

/// Il fuoco non sta da nessuna parte: l'elemento che lo aveva è stato tolto.
export function focusLost(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || active === document.documentElement;
}

/// Una finestra modale è aperta: una superficie che intrappola il fuoco e si
/// dichiara modale (`aria-modal="true"`), in cima o sotto un menu aperto da
/// lei. Mentre c'è, il fondo non si tocca: è la regola delle scorciatoie
/// globali (`ui/keyboard.ts`, IMP-152).
export function modalOpen(): boolean {
  return trapStack.some((trap) => trap.root.isConnected && trap.root.getAttribute("aria-modal") === "true");
}

export function focusableElements(root: HTMLElement): HTMLElement[] {
  const selector =
    'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => el.tabIndex >= 0 && !el.hasAttribute("disabled") && el.offsetParent !== null,
  );
}

/// Porta il fuoco dentro una zona della finestra, come fa F6: sulla scheda
/// scelta se la zona ha delle schede (la barra, l'ispettore), se no sul primo
/// elemento che il tab raggiunge, o sulla zona stessa se non ne ha.
export function focusZone(zone: HTMLElement): void {
  const reachable = focusableElements(zone);
  const chosen = reachable.find((el) => el.getAttribute("role") === "tab" && el.getAttribute("aria-selected") === "true");
  const first = chosen ?? reachable[0];
  if (first) {
    first.focus();
    return;
  }
  if (!zone.hasAttribute("tabindex")) zone.tabIndex = -1;
  zone.focus();
}

/// Chiude il fuoco dentro una superficie modale finché resta aperta.
///
/// Le due cose che una modale deve fare e che nessuna di questa shell faceva:
///
/// 1. **Non lasciare uscire il tab.** Una modale da cui il fuoco scappa mette
///    chi non vede a interagire con la UI *sotto* — che è ancora lì, la legge
///    ancora, e non è più quella che sta guardando. Peggio: non c'è modo di
///    accorgersene, perché visivamente non succede niente.
/// 2. **Chiudersi con Escape.** È il gesto che tutti provano per primo, ed è
///    l'unico che funziona senza sapere dov'è il pulsante di chiusura.
///
/// Rende la funzione che scioglie la trappola: chi apre una modale la tiene, e
/// la chiama quando la chiude. Senza, il secondo `apri()` metterebbe un secondo
/// ascoltatore sopra il primo e a quel punto Escape chiuderebbe due volte.
///
/// Lo `Teardown` che torna è il tipo di `ui/lifetime.ts`, ed è pensato per finire
/// in una `Lifetime` (`lifetime.aggiungi(trapFocus(...))`) invece che in una
/// variabile che qualcuno deve ricordarsi di chiamare — è così che lo prendono
/// il menu contestuale e il selettore di icona.
///
/// **Quando ce ne sono due aperte, comanda l'ultima** (difetto 0149). Prima non
/// comandava nessuna: gli ascoltatori stanno tutti su `document` in cattura,
/// quindi partivano *tutti*, nell'ordine in cui erano stati attaccati — cioè il
/// **primo** ad aprirsi si riprendeva il tab, e Escape chiudeva due superfici
/// con un tasto solo. Chi prende il fuoco non era chi sta sopra: era chi era
/// arrivato prima, che è l'esatto contrario di ciò che vede chi guarda lo
/// schermo. La pila qui sotto è quella regola detta una volta: le superfici si
/// aprono e si chiudono a nido — un selettore di icona sopra un menu, la palette
/// sopra la modale delle view — e a nido l'ultima aperta è quella che si sta
/// guardando. Le altre non si sciolgono: **stanno ferme**, e tornano a comandare
/// quando quella sopra se ne va.
///
/// Che l'ultima aperta sia anche quella dipinta sopra non è un caso da sperare:
/// una superficie che intrappola il fuoco sta sul piano `--z-modal`, ed è scritto
/// in `theme/scrittoio/structure.css` accanto ai piani.
///
/// **Chi sa già dove va il fuoco lo dice** (`moveFocus: false`): la trappola
/// allora non lo mette sul primo elemento, e il chiamante lo mette subito dopo
/// dentro `root` (il campo del lanciatore, la voce scelta di un menu). In
/// WebKit ogni `focus()` ricalcola lo stile della pagina, e cercare il primo
/// elemento raggiungibile ne forza il layout (`offsetParent`): due spostamenti
/// del fuoco all'apertura costavano due ricalcoli nel fotogramma del gesto.
///
/// **Si apre in cima.** Il fuoco iniziale non fa scorrere la superficie
/// (`preventScroll`), e chi lo mette da sé con `moveFocus: false` fa lo stesso:
/// il primo comando può stare in fondo, e chi apre deve leggere dall'inizio.
/// Il giro del Tab, invece, scorre: lì il fuoco lo sposta chi guarda.
export function trapFocus(root: HTMLElement, close: () => void, options: TrapOptions = {}): Teardown {
  const lifetime = openLifetime();
  // *Questa* trappola nella pila: conta la sua identità (due trappole sulla
  // stessa `root` sono due), e porta dove il fuoco tornerà.
  const io: Trap = { root, previous: document.activeElement as HTMLElement | null };
  trapStack.push(io);
  lifetime.add(() => {
    // `filter`, non `pop`: chi apre e chi chiude non sono obbligati a farlo in
    // ordine — una superficie sotto può chiudersi per conto suo (un comando, un
    // documento che sparisce) mentre sopra ce n'è un'altra, e togliere la cima
    // lascerebbe a comandare una trappola che non c'è più.
    const where = trapStack.lastIndexOf(io);
    if (where >= 0) trapStack.splice(where, 1);
  });
  // Il fuoco torna da dove era partito. È la metà che si dimentica: senza,
  // chiudere una modale rimanda chi naviga da tastiera all'inizio del
  // documento, e deve rifare tutta la strada per tornare dov'era. Sta *prima*
  // dell'ascoltatore perché `chiudi()` disfa in ordine inverso: così a spostare
  // il fuoco è l'ultimo passo, quando la trappola non è più attaccata.
  // Si legge alla chiusura: `redirectFocusReturn` può averlo spostato.
  lifetime.add(() => {
    if (io.previous?.isConnected) io.previous.focus();
  });

  const onKey = (e: KeyboardEvent) => {
    // Aperta ma non in cima: c'è una superficie sopra questa, e il tasto è suo.
    if (trapStack[trapStack.length - 1] !== io) return;
    // Esc durante la composizione (IME) scarta il candidato, non la modale.
    if (composingKey(e)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      // Un campo di ricerca pieno si svuota prima: è l'Escape che il campo ha
      // di suo, e che la cattura qui sopra gli toglierebbe chiudendo tutto.
      const field = e.target;
      if (field instanceof HTMLInputElement && field.type === "search" && field.value !== "" && root.contains(field)) {
        field.value = "";
        field.dispatchEvent(new Event("input", { bubbles: true }));
        return;
      }
      close();
      return;
    }
    // Maiusc+Tab su WebKitGTK arriva senza nome: lo dice il tasto fisico.
    if (!isTab(e)) return;
    // Un menu non tiene il Tab: lo chiude, il fuoco torna a chi l'ha aperto e
    // il browser lo porta da lì al controllo dopo, o prima con Maiusc (WAI-ARIA,
    // «Menu»). Per questo niente `preventDefault`: lo spostamento è il suo.
    if (options.onTab && root.contains(document.activeElement)) {
      options.onTab();
      return;
    }
    const inside = focusableElements(root);
    if (inside.length === 0) {
      // Una modale senza niente da mettere a fuoco esiste (un messaggio, un
      // pannello ancora vuoto): il tab non deve poterne uscire lo stesso.
      e.preventDefault();
      root.focus();
      return;
    }
    const first = inside[0]!;
    const last = inside[inside.length - 1]!;
    const current = document.activeElement;
    // Il giro si chiude a mano solo ai due estremi: in mezzo comanda il
    // browser, che conosce l'ordine di lettura meglio di questa lista.
    if (e.shiftKey && (current === first || !root.contains(current))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (current === last || !root.contains(current))) {
      e.preventDefault();
      first.focus();
    }
  };

  // In **cattura**: un pannello che gestisce le frecce o Escape per conto suo
  // (la palette dei comandi) non deve poter mangiare il tasto prima che la
  // trappola lo veda.
  lifetime.listen(document, "keydown", onKey, { capture: true });

  // WebKitGTK scrive dove sta la **selezione**, non dove sta il fuoco: con il
  // fuoco sulla superficie e non in un suo campo, uno spazio sostituiva il
  // testo scelto nella nota di sotto. Ciò che si batte qui non esce di qui.
  lifetime.listen(document, "beforeinput", (e) => {
    if (trapStack[trapStack.length - 1] !== io) return;
    if (!root.contains(document.activeElement)) return;
    if (e.target instanceof Node && !root.contains(e.target)) e.preventDefault();
  }, { capture: true });

  if (options.moveFocus !== false) {
    const inside = focusableElements(root);
    // Senza scorrere: una superficie si apre dall'inizio. Il browser porta in
    // vista chi prende il fuoco, e se il primo comando sta in fondo (i pulsanti
    // di un dialogo lungo) chi guarda la vedrebbe già a metà, con l'inizio
    // saltato. Il fuoco resta lì: Tab e le frecce lo mostrano quando si muove.
    (inside[0] ?? root).focus({ preventScroll: true });
  }

  return () => lifetime.close();
}

export interface TrapOptions {
  /// `false`: il fuoco lo mette dentro `root` il chiamante, subito dopo.
  readonly moveFocus?: boolean;
  /// Il Tab esce dalla superficie invece di girarci dentro: la trappola chiama
  /// `onTab`, che la chiude rimettendo il fuoco a chi l'ha aperta, e lascia al
  /// browser il passo al controllo dopo. È il Tab di un menu; una finestra
  /// modale non lo passa, e il giro resta.
  readonly onTab?: () => void;
}
