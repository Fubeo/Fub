// I gesti del disegno sul motore (K5): gli strumenti Selezione, Rettangolo,
// Ellisse, Linea, Freccia e Testo del profilo «vector» chiedono al motore del
// disegno che cosa fare, invece di farlo da sé. Il Testo manda la parola del
// testo nuovo; dopo l'esito, il testo scelto ha il campo «Testo»
// dell'ispettore a fuoco.
//
// - **La penna di Fub guida.** I campioni arrivano dalla stessa pipeline di
//   ogni strumento (`ink/dom/pointer-adapter`, stabilizzati e senza il
//   palmo), in coordinate di scena: il primo diventa `down`, gli altri
//   `drag`, il rilascio `up`. Maiusc, Alt e Ctrl/⌘ sono quelli dell'evento
//   del puntatore in corso.
// - **Un fotogramma, una richiesta.** I campioni si accumulano; a ogni
//   fotogramma, se nessuna richiesta del gesto è in volo, partono gli eventi
//   nuovi come `preview`, e l'esito si disegna con i segni di oggi: la forma
//   sullo strato dell'anteprima (`showShape`), la selezione trasformata come
//   bozza del painter, il riquadro di selezione e le cornici. Una richiesta
//   porta al più `MAX_GESTURE_EVENTS` eventi: un gesto lungo si spezza.
// - **Un gesto, un passo.** Al rilascio parte `commit`: le operazioni
//   dell'esito passano una per una da `parseWireOp` e si applicano insieme
//   con `ctx.commit`, col nome dello strumento di oggi; i connettori che
//   seguono li aggiunge il seguito del motore della scena nello stesso passo
//   (`following` di `state.ts`). La selezione diventa quella dell'esito.
// - **La cornice tenuta.** Una Selezione manda la cornice che il client
//   tiene per più oggetti girati o ridimensionati (`ctx.kept`, se è ancora
//   quella della selezione), e tiene quella che l'esito rimanda, o nessuna.
// - **Uno alla volta.** Un gesto parte dopo che l'esito del precedente è
//   stato applicato: la copia del motore lo ha già avuto, e la selezione di
//   partenza è quella di dopo.
// - **Il motore che si apre.** Se al primo gesto la sessione si sta ancora
//   aprendo, il gesto aspetta al più `ATTESA_APERTURA_MS`; poi non fa
//   niente.
// - **Il motore che manca, e che torna.** Un gesto cominciato col motore
//   finisce col motore: se il motore si spegne o si ferma a metà, il gesto
//   si annulla (via l'anteprima, niente si scrive) e lo si dice col motivo;
//   i gesti dopo tornano agli strumenti di oggi. `motoreDa` sa perché il
//   motore manca e riapre una sessione nuova quando lo si chiede (il motore
//   riacceso, «Riprova»).
//
// - **Il tracciato aperto (T12).** La penna di Bézier e gli strumenti a più
//   clic (`A_PIU_CLIC` di `tracciati.ts`) al rilascio mandano un'anteprima: se
//   il motore dice `busy`, il tracciato resta aperto, i suoi segni si vedono,
//   e il clic dopo lo continua (stesso strumento e stessa revisione: il ponte
//   tiene il gesto). Lo chiudono Invio o Esc (il tasto va al motore), o lo
//   strumento cambiato (un `commit` senza tasti): un passo solo, col nome e la
//   selezione di partenza del primo clic. Un testo che cambia sotto (un'altra
//   superficie, il file riletto) lo chiude allo stesso modo, prima che la
//   copia del motore vada avanti (`tieniAperto` della sessione): i punti
//   messi restano nel file.
//
// L'inchiostro, l'evidenziatore, la gomma e la nota non passano mai di qua:
// sono di Fub, e non chiamano il motore.

import { DRAWING_COMMAND_TOOL_OPTION, DRAWING_COMMAND_TOOL_STATE, MAX_GESTURE_EVENTS, type DrawingAnchor, type DrawingFrame, type DrawingInput, type DrawingOutcome, type DrawingOverlay, type DrawingPointer, type DrawingTool, type DrawingToolState } from "../../../host/contract";
import type { InkSample } from "../../../ink/sample";
import { t as testo } from "../../../i18n/strings";
import type { CommitOutcome } from "../../../state/document-session-contract";
import type { Teardown } from "../../../ui/lifetime";
import type { PaintNode } from "../painter/paint";
import { angleOf, frameSize, gripAt, type Frame } from "../tools/frame";
import { IDENTITY, type Matrix, type Point } from "../scene/matrix";
import type { Reason } from "../scene/ops";
import type { Elem } from "../scene/serialize";
import { plural, t, type DrawKey } from "../strings";
import { transformedMatrix, transformValue } from "../tools/edit";
import { agganciDelMotore } from "../tools/grid";
import { ADDED, DOUBLE_TAP_MS, DOUBLE_TAP_PX, DRAG_PX, HIT_PX } from "../tools/editor/constants";
import type { EditorContext } from "../tools/editor/context";
import { matrixText } from "../tools/editor/helpers";
import type { GestureBase, MotoreGesture } from "../tools/editor/types";
import { motivoDellaRisposta } from "./in-viaggio";
import { motivoDelRifiuto } from "./rifiuto";
import { rifiutaGesto } from "./rifiuto-gesto";
import { pastigliaDelMotore } from "../tools/editor/sposta-avviso";
import { dritto, mossaDelMotoreScritta, rilascioDelMotore } from "../tools/editor/sposta-copia";
import { installGommaEPennello } from "./gomma-e-pennello";
import type { ArgomentiRifiutati, GestoMotore, MotoreAssente, SessioneMotore } from "./sessione";
import { cursoreDelloStrumento, motoreDelloStrumento, StatiStrumenti } from "./strumento";
import { Scrittura, STRUMENTI_CHE_SCRIVONO } from "./scrittura";
import { A_PIU_CLIC, segniComeForma, STRUMENTI_DEI_TRACCIATI, tieneLaMisura } from "./tracciati";
import { allineaFormaDaStatoMotore, formaSempliceSpec, preparaStrumentoSemplice, strumentoRichiedeMotore, STRUMENTI_DEL_MOTORE } from "./strumenti-semplice";
import { currentShapes, saveShapes } from "../preferences";
import { stilePerMotore } from "./stile-forme";
import { livelloPerClic, mutoPer } from "./livello-gesto";
import { livelloDelGesto, scriviOps } from "./livello-provvisorio";
export { STRUMENTI_DEL_MOTORE };
import { dopoLaFila, type InFila } from "./fila";
import { aPezzi, elemDi, frameAlMotore, frameDalMotore, matriceDi, opsDellEsito, riquadroDi } from "./gesti-conversioni";
export { aPezzi, elemDi, frameAlMotore, frameDalMotore, opsDellEsito };

/// Gli strumenti che scelgono un oggetto a clic e restano aperti fra un clic e
/// l'altro finché il motore dice `busy`: la Fusione (il primo oggetto, poi il
/// secondo che fa la fusione). Il doppio clic e l'Alt+clic aprono le opzioni.
const SCELGONO_A_CLIC: ReadonlySet<string> = new Set(["blend"]);
import { toScreen } from "../view";

/// I tasti che vanno a uno strumento del motore fuori da un gesto: Invio ed Esc
/// chiudono il tracciato aperto, e tutti vanno allo strumento che li prende
/// (`DrawingToolState.claims_keys`).
export type TastoDelloStrumento = "Enter" | "Escape" | "Delete" | "Backspace";

export { ATTESA_APERTURA_MS, motoreDa, type MotoreAperto, type MotoreDelDisegno } from "./apertura";
import { ATTESA_APERTURA_MS } from "./apertura";

/// Il motivo a parole di un'operazione che non vale.
const MOTIVI: Partial<Record<Reason, DrawKey>> = { limit: "draw.reason.limit" };

/// Che cosa l'inizio, i campioni, la fine e l'annullo di un gesto sul motore
/// danno agli altri pezzi dell'editor.
export interface GestiMotoreContext {
  /// Il gesto sul motore dello strumento di adesso; `null` se lo strumento
  /// lo fa da sé: senza motore, sul foglio delle annotazioni, dentro un
  /// gruppo isolato, o con uno strumento che non passa dal motore.
  motoreBegin: (base: GestureBase) => MotoreGesture | null;
  motoreSamples: (g: MotoreGesture, samples: readonly InkSample[]) => void;
  motoreEnd: (g: MotoreGesture) => void;
  motoreCancel: (g: MotoreGesture) => void;
  /// Lo strumento del motore scelto (il suo id nel motore), o `null` se lo
  /// strumento è uno di quelli di oggi (K6 T8). Con lui il gesto manda
  /// `DrawingTool::Engine`, e lo strumento di prima non cambia finché questo
  /// non è pronto.
  motoreTool: string | null;
  /// Sceglie lo strumento del motore `id` (o nessuno, con `null`). La sua
  /// famiglia si prepara con `prepara`; se non arriva, lo strumento di prima
  /// resta e lo si dice.
  sceltaMotore: (id: string | null) => void;
  /// Torna alla Selezione: col Completo aperto quella di VectorCraft (`selection`),
  /// come fa lui dopo Esc su un tracciato o all'uscita dal testo; senza, quella di Fub.
  tornaAllaSelezione: () => void;
  /// Lo stato dello strumento del motore `id`, dall'ultimo esito che l'ha
  /// portato; `null` se non ne ha ancora.
  statoStrumento: (id: string) => DrawingToolState | null;
  /// Rilegge dal motore lo stato dello strumento `id` e lo registra, anche se
  /// ne aveva già uno: dopo un comando che lo cambia (i punti scelti, T12).
  rileggiStato: (id: string) => void;
  /// Fa partire `lavoro` (un comando del motore) quando i gesti già finiti
  /// hanno la loro risposta, e il gesto dopo aspetta lui: l'ordine è quello
  /// in cui chi disegna li ha chiesti (#579). Se la fila non si libera,
  /// `lavoro` non parte e torna `null` (`dopoLaFila` in `fila.ts`).
  inFila: InFila;
  /// Avvisa a ogni stato registrato di uno strumento del motore, con il suo id
  /// (`StatiStrumenti.ascolta`). Il ritorno smette questo ascoltatore.
  ascoltaStati: (ascolto: (id: string) => void) => Teardown;
  /// Avvisa quando cambia lo strumento del motore scelto, e quando la sua
  /// preparazione finisce (la famiglia è pronta, o non è arrivata). Il ritorno
  /// smette questo ascoltatore.
  ascoltaStrumentoMotore: (ascolto: () => void) => Teardown;
  /// La famiglia dello strumento del motore `id` si prepara: risolve `true` se
  /// è pronta. Di serie è pronta da sé; il Completo la porta con la sua
  /// preparazione (`completo/index.ts`).
  preparaStrumento: (id: string) => Promise<boolean>;
  /// Manda l'opzione `chiave` (con il valore JSON `valore`) dello strumento
  /// `id` (`disegno.strumento.opzione`). Il gesto dopo la vede; un gesto in
  /// corso no.
  opzioneMotore: (id: string, chiave: string, valore: unknown) => void;
  /// Un clic senza trascinare con uno strumento del motore (il suo id e il punto
  /// del clic nel disegno): il Completo apre la finestra della forma, se la
  /// forma ne ha una. Di serie non fa niente.
  /// `doppio`: il doppio clic o l'Alt+clic di uno strumento che sceglie a clic
  /// (la Fusione apre le sue opzioni).
  clicStrumento: (strumento: string, punto: { readonly x: number; readonly y: number }, doppio?: boolean) => void;
  /// Un trascinamento di uno strumento del motore che ha cambiato il disegno (il suo id), dopo che
  /// l'esito è entrato: il Completo apre i Dati del grafico appena disegnato, come VectorCraft
  /// (`Dialog("graphData")`). Di serie non fa niente.
  gestoFinito: (strumento: string) => void;
  /// Invio o Esc, quando nessun gesto è in corso: chiude il tracciato aperto
  /// della penna (il tasto va al motore, che lo chiude a modo suo); senza
  /// tracciato aperto, Esc con uno strumento dei tracciati torna alla
  /// Selezione. `true` se il tasto è servito.
  motoreTasto: (tasto: TastoDelloStrumento) => boolean;
  /// Il testo che si scrive e il tracciato aperto, che il documento non ha
  /// ancora: chi tiene le bozze e le chiusure li ascolta e li fa scrivere.
  sospeso: {
    ascolta(ascolto: (tenuto: boolean) => void): Teardown;
    /// Chiude ciò che è aperto come lo strumento cambiato; la promessa arriva
    /// quando il passo è entrato.
    /// Rifiuta con la ragione se non è entrato, `"nothing"` se non c'era niente
    /// da scrivere.
    registra(): Promise<CommitOutcome>;
  };
  /// Una freccia durante il trascinamento di uno strumento del motore: va
  /// allo strumento, nell'anteprima del gesto, come in VectorCraft (la Forma
  /// parametrica e le forme ne cambiano i numeri mentre si trascina; uno
  /// strumento che non la prende la ignora). `true` se il gesto c'è.
  motoreFreccia: (tasto: DrawingInput) => boolean;
  /// La Gomma dei punti (K6 T12, giro 2): a rilascio, il tratto del trascinamento
  /// va al motore in un solo comando (`gomma-punti.ts`).
  gommaPuntiEnd: (punti: readonly Point[]) => void;
  /// Il mouse passa sul foglio senza premere, nel punto `p` della scena; `null`
  /// quando esce dal foglio o preme. Con uno strumento del motore scelto il
  /// passaggio va al motore (cursore e segni, come in VectorCraft).
  motoreSopra: (p: Point | null) => void;
  /// La vista è cambiata (zoom, spostamento, rotazione): i segni che restano
  /// sul foglio senza un gesto (la Misura, il passaggio) si rifanno alla
  /// scala nuova, come VectorCraft che li ridisegna a ogni fotogramma.
  /// Facoltativo: la vista nasce prima dei gesti del motore.
  motoreVista?: () => void;
  /// Il Pennello tondo (K6 T12, giro 2): a rilascio il colpo va al motore in un solo comando col colore.
  pennelloEnd: (punti: readonly Point[], colore: string) => void;
}

/// Ciò che il gesto tiene e gli altri pezzi non leggono.
interface Interno {
  /// La sessione e la richiesta di base, prese alla prima richiesta; la
  /// sessione è `null` se il motore non c'era.
  readonly avvio: Promise<{ readonly sessione: SessioneMotore; readonly base: Omit<GestoMotore, "phase" | "events"> } | null>;
  /// Le richieste del gesto, una dopo l'altra.
  catena: Promise<unknown>;
  /// Il primo punto, l'oggetto sotto di lui e la cornice di allora.
  from: Point | null;
  hit: string | null;
  frame: Frame | null;
  /// Alt premuto quando il gesto è cominciato.
  alt: boolean;
  /// Il motore è mancato a metà gesto: il gesto è già stato annullato, e
  /// le richieste dopo non partono.
  perso: boolean;
  /// Il gesto è stato annullato da chi disegna (`motoreCancel`).
  annullato: boolean;
  /// Lascia partire i comandi che la sessione tiene fermi mentre il gesto è
  /// nel motore (`SessioneMotore.trattieni`); `lasciato` dopo la prima volta.
  lascia: () => void;
  lasciato: boolean;
  /// `ctx.picks` al rilascio, o `null` se il gesto non ha ancora un rilascio
  /// da confermare: se intanto cresce, chi disegna ha scelto dell'altro.
  scelte: number | null;
}

/// Com'è finito il `commit` che chiude un aperto: `"nothing"` se non c'era
/// niente da scrivere (del testo battuto e poi tolto).
type Chiusura = CommitOutcome | { readonly rifiuto: string };

/// Il tracciato o il testo aperto fra un clic e l'altro.
interface Aperto {
  readonly primo: MotoreGesture;
  ultimo: MotoreGesture;
  /// I segni del tracciato dopo l'ultimo clic: tornano quando il mouse esce.
  segni?: readonly DrawingOverlay[];
}

/// Monta i gesti sul motore.
export function installGestiMotore(ctx: EditorContext): void {
  const porta = ctx.options.motore;
  const interni = new WeakMap<MotoreGesture, Interno>();
  /// L'esito dell'ultimo gesto applicato: il gesto dopo parte da lì.
  let ultimo: Promise<unknown> = Promise.resolve();
  /// Lo stato degli strumenti del motore fra un gesto e l'altro (K6 T8).
  const stati = new StatiStrumenti();
  /// La preparazione della famiglia di ogni strumento del motore scelto: il
  /// gesto aspetta, e risolve `false` se non arriva.
  const preparazioni = new Map<string, Promise<boolean>>();
  /// Chi ascolta il cambio di strumento del motore o della sua preparazione.
  const cambi = new Set<() => void>();
  const avvisa = (): void => {
    for (const ascolto of [...cambi]) if (cambi.has(ascolto)) ascolto();
  };
  // I punti della Selezione diretta stanno sul foglio a gesto fermo
  // (`tools/editor/marks.ts`): un altro strumento, o un suo stato nuovo coi
  // punti scelti, li ridisegna.
  cambi.add(() => ctx.showHandles());
  stati.ascolta(() => ctx.showHandles());
  // Un'opzione delle forme del Semplice (raggio, lati, punte) che il motore ha rifiutato o
  // adattato: si tiene la sua e la si scrive nelle preferenze (Piano 8 T4, casi limite).
  stati.ascolta((id) => {
    if (ctx.disposed || formaSempliceSpec(ctx.tool)?.engineId !== id) return;
    const tenuta = allineaFormaDaStatoMotore(ctx.tool, stati.stato(id), currentShapes());
    if (tenuta === null) return;
    saveShapes(tenuta);
    ctx.syncControls();
  });
  ctx.motoreTool = null;
  /// Il tracciato aperto di uno strumento a più clic: il gesto del primo
  /// clic (il nome del passo e la selezione di partenza) e quello dell'ultimo
  /// (la sua catena porta il `commit` che lo chiude).
  let aperto: Aperto | null = null;
  /// L'aperto che ha qualcosa da perdere: del testo battuto, o un secondo
  /// punto. Il primo clic da solo non disegna niente.
  let tenuto: Aperto | null = null;
  /// I `commit` di chiusura partiti e non ancora nel documento, e se l'aperto
  /// aveva qualcosa da perdere: fin lì ce l'ha.
  const chiusure = new Map<Promise<Chiusura>, boolean>();
  const ascoltiSospeso = new Set<(tenuto: boolean) => void>();
  const tieni = (): void => {
    tenuto = aperto;
    if (tenuto !== null) for (const ascolto of [...ascoltiSospeso]) ascolto(true);
  };
  /// Lo dice a chi ascolta, se non resta più niente da perdere.
  const piuNiente = (): void => {
    if (tenuto !== null || [...chiusure.values()].includes(true)) return;
    for (const ascolto of [...ascoltiSospeso]) ascolto(false);
  };
  /// Non c'è più niente da perdere in `a` (senza, in nessuno).
  const lasciaTenuto = (a: Aperto | null = tenuto): void => {
    if (tenuto === null || tenuto !== a) return;
    tenuto = null;
    piuNiente();
  };
  /// L'aperto `a` si chiude con `lavoro`: da qui lo tiene la chiusura, e un
  /// aperto nuovo comincia vuoto.
  const inChiusura = (a: Aperto, lavoro: Promise<Chiusura>): Promise<void> => {
    const teneva = tenuto === a;
    if (teneva) tenuto = null;
    chiusure.set(lavoro, teneva);
    return lavoro.finally(() => {
      chiusure.delete(lavoro);
      if (teneva) piuNiente();
    }).then(() => {});
  };
  ctx.sospeso = {
    ascolta(ascolto) {
      ascoltiSospeso.add(ascolto);
      return () => ascoltiSospeso.delete(ascolto);
    },
    async registra() {
      if (tenuto !== null && tenuto === aperto) chiudiAperto([]);
      const esiti = await Promise.all(chiusure.keys());
      await ultimo;
      for (const esito of esiti) if (typeof esito === "object") throw new Error(esito.rifiuto);
      return esiti.length > 0 && esiti.every((esito) => esito === "nothing") ? "nothing" : undefined;
    },
  };
  /// Toglie il tracciato aperto dalla sessione (`tieniAperto`): ogni volta
  /// che `aperto` cambia.
  let lasciaAperto: Teardown = () => {};
  /// La tastiera del testo che si scrive (K6 T16): la casella nascosta, gli
  /// ingressi che aspettano il loro fotogramma e la richiesta in volo.
  const scrittura = new Scrittura(ctx.surface, {
    manda: (inputs) => {
      ingressi.push(...inputs);
      tieni();
      programmaScrittura();
    },
    esci: () => {
      chiudiAperto([{ kind: "key", key: "Escape", code: "Escape", pressed: true }]);
      ctx.tornaAllaSelezione();
      ctx.surface.focus({ preventScroll: true });
    },
    chiudi: () => {
      chiudiAperto([]);
    },
    annulla: () => {
      if (!chiudiAperto([])) return;
      ctx.surface.focus({ preventScroll: true });
      // Il passo del testo è l'ultimo appena arriva: Ctrl+Z toglie lui.
      void ultimo.then(() => {
        if (!ctx.disposed) ctx.undo();
      });
    },
  });
  /// I segni dell'ultima Misura (la linea e le sue misure), in coordinate di
  /// scena: restano sul foglio fino alla misura dopo, come in VectorCraft
  /// (`xform/measure.rs`), e tornano se quella si annulla con Esc. Li toglie
  /// lo strumento cambiato.
  let misura: readonly DrawingOverlay[] | null = null;
  const mostraMisura = (): void => {
    if (misura !== null && tieneLaMisura(ctx.motoreTool)) ctx.showShape(segniComeForma(misura, ctx.camera.scale, ctx.docUnit()), IDENTITY);
  };
  const ingressi: DrawingInput[] = [];
  let fotogrammaScrittura: number | null = null;
  let scritturaInVolo = false;
  /// Il testo aperto non è più: via la casella e ciò che aspettava.
  const lasciaScrittura = (): void => {
    if (fotogrammaScrittura !== null) cancelAnimationFrame(fotogrammaScrittura);
    fotogrammaScrittura = null;
    scrittura.chiudi(ctx.surface);
  };
  ctx.life.add(() => {
    ingressi.length = 0;
    lasciaScrittura();
  });
  // Di serie la famiglia è pronta da sé; il Completo la sostituisce con la sua
  // preparazione (`ctx.preparaStrumento`), che porta la famiglia dall'indice.
  // Di serie il clic non fa niente: il Completo lo sostituisce (`completo/index.ts`).
  ctx.clicStrumento = () => undefined;
  ctx.gestoFinito = () => undefined;
  ctx.preparaStrumento = (id) => {
    const porta = ctx.options.preparaMotore;
    return porta === undefined ? Promise.resolve(true) : porta(id).catch(() => false);
  };

  /// Il cursore della superficie per lo strumento del motore scelto: la croce se la voce è accesa e lo strumento
  /// disegna; altrimenti il cursore che lo strumento dice, o quello di serie finché il suo stato non si legge.
  const applyToolCursor = (): void => {
    const id = ctx.motoreTool;
    ctx.surface.style.cursor = cursoreDelloStrumento(id, id === null ? undefined : stati.stato(id)?.cursor, ctx.preciseCursors);
  };
  ctx.applyToolCursor = applyToolCursor;

  /// Sceglie lo strumento del motore `id`, o torna a quelli di oggi con
  /// `null`. Il gesto in corso si annulla (come per ogni cambio di strumento).
  /// Se la famiglia non arriva, lo strumento di prima torna e lo si dice.
  const sceltaMotore = (id: string | null): void => {
    if (id === ctx.motoreTool) return;
    // Il tracciato aperto si chiude com'è, in un passo, prima di cambiare.
    chiudiAperto([]);
    ctx.cancelGesture();
    ctx.motoreSopra(null);
    if (misura !== null) {
      misura = null;
      ctx.showShape(null, IDENTITY);
    }
    if (id === null) {
      ctx.motoreTool = null;
      ctx.surface.style.cursor = "";
      avvisa();
      return;
    }
    const precedente = ctx.motoreTool;
    // Lo strumento lasciato perde i suoi punti scelti (il motore ne prepara uno
    // nuovo): i tasti che prendeva tornano alle scorciatoie.
    const lasciato = precedente === null ? null : stati.stato(precedente);
    if (precedente !== null && lasciato !== null && lasciato.claims_keys !== undefined) {
      const { claims_keys: _, ...senza } = lasciato;
      stati.registra(precedente, senza, false);
    }
    ctx.motoreTool = id;
    applyToolCursor();
    const pronta = ctx.preparaStrumento(id);
    preparazioni.set(id, pronta);
    avvisa();
    void pronta.then((ok) => {
      // Una preparazione fallita non resta: chi la chiede dopo riprova.
      if (!ok && preparazioni.get(id) === pronta) preparazioni.delete(id);
      if (ctx.disposed) return;
      if (!ok && ctx.motoreTool === id) {
        ctx.motoreTool = precedente;
        ctx.announce(t("draw.engine.prepare.failed"));
      }
      // Pronta: lo stato dello strumento si legge subito, così la sua fila
      // c'è prima del primo gesto.
      if (ok && ctx.motoreTool === id && stati.stato(id) === null) leggiStato(id);
      // La fine della preparazione avvisa: la fila dello strumento si monta solo
      // ora che la sua famiglia è pronta (o si toglie, se non è arrivata).
      avvisa();
    });
  };
  ctx.sceltaMotore = sceltaMotore;
  // La Selezione della colonna di adesso: quella del motore solo se la colonna
  // è sua; finché il motore non arriva, o spento, quella di Fub.
  ctx.tornaAllaSelezione = (): void => {
    const completo = ctx.completoMotore?.() ?? null;
    if (completo !== null && completo.conMotore?.() !== false) sceltaMotore("selection");
    else ctx.pickTool("select");
  };

  /// La sessione per un comando in fila: quella aperta, o quella che si sta
  /// aprendo quando arriva il suo turno. `null` se il motore non c'è.
  const sessioneInFila = (): (() => Promise<SessioneMotore | null>) | null => {
    const sessione = porta?.adesso() ?? null;
    if (sessione === null) return null;
    return () => (sessione === "apertura" ? porta!.pronta(ATTESA_APERTURA_MS) : Promise.resolve(sessione));
  };

  /// Legge lo stato dello strumento `id` (`disegno.strumento.stato`), in fila
  /// con i gesti come un'opzione, e lo registra. Senza motore, o con un esito
  /// senza stato, non fa niente: la fila arriva col primo gesto.
  const leggiStato = (id: string, forza = false): void => {
    const sessione = sessioneInFila();
    if (sessione === null) return;
    const done = ultimo
      .then(sessione)
      .then((aperta) => aperta?.comando({ id: DRAWING_COMMAND_TOOL_STATE, selection: [], value: { strumento: id } }) ?? null)
      .then((esito) => {
        if (ctx.disposed || esito === null || "kind" in esito) return;
        if (esito.state && (forza || stati.stato(id) === null)) {
          stati.registra(id, esito.state);
          if (ctx.motoreTool === id) applyToolCursor();
        }
      })
      .catch((error: unknown) => {
        console.error(error);
      });
    ultimo = done;
  };
  ctx.inFila = (lavoro, tarda) => {
    const done = dopoLaFila(ultimo, lavoro, tarda);
    ultimo = done.catch(() => {});
    return done;
  };
  ctx.statoStrumento = (id) => stati.stato(id);
  ctx.rileggiStato = (id) => leggiStato(id, true);
  ctx.ascoltaStati = (ascolto) => stati.ascolta(ascolto);
  ctx.ascoltaStrumentoMotore = (ascolto) => {
    cambi.add(ascolto);
    return () => {
      cambi.delete(ascolto);
    };
  };

  /// Manda l'opzione dello strumento `id` (`disegno.strumento.opzione`). Va in
  /// fila con i gesti, così il gesto dopo la vede e quello in corso no. Un
  /// esito con lo stato dello strumento lo registra; senza motore non fa niente.
  ctx.opzioneMotore = (id, chiave, valore) => {
    const sessione = sessioneInFila();
    if (sessione === null) return;
    const done = ultimo
      .then(sessione)
      .then((aperta) => aperta?.comando({ id: DRAWING_COMMAND_TOOL_OPTION, selection: [], value: { strumento: id, chiave, valore } }) ?? null)
      .then((esito) => {
        if (esito === null) return;
        if ("kind" in esito) {
          // Un valore che il motore non prende si dice con la sua frase.
          if (esito.kind === "argomenti" && !ctx.disposed) ctx.announce(esito.message);
          return;
        }
        if (esito.state) stati.registra(id, esito.state);
      })
      .catch((error: unknown) => {
        console.error(error);
      });
    ultimo = done;
  };

  const evento = (kind: DrawingPointer["kind"], sample: { readonly x: number; readonly y: number; readonly p?: number }): DrawingPointer => ({
    kind,
    x: sample.x,
    y: sample.y,
    // Un campione senza pressione (il mouse, un dito) è premuto in pieno, come in VectorCraft
    // (`PointerEvent::new`, pressione 1): il Pennello ne fa un contorno uniforme.
    pressure: kind === "up" ? 0 : (sample.p ?? 1),
    shift: ctx.shift,
    alt: ctx.alt,
    cmd: ctx.free,
  });

  /// La matrice del livello `layer`, o di dove andrebbe una forma nuova: le
  /// forme dell'anteprima stanno nelle sue coordinate.
  const layerMatrix = (layer: string | null): Matrix => {
    const found = layer === null ? null : livelloDelGesto(ctx, layer);
    return found?.matrix ?? ctx.destinationNow()?.matrix ?? IDENTITY;
  };

  /// La cornice che il client tiene per la selezione di adesso (`ctx.kept`,
  /// come la legge `frameOf`), nella forma del contratto; `null` se non ne
  /// tiene una.
  const cornicePerIlMotore = (): DrawingFrame | null => {
    const kept = ctx.kept;
    if (kept === null || kept.index !== ctx.currentIndex() || kept.keys !== ctx.selection.join("\n")) return null;
    return frameAlMotore(kept.frame);
  };

  /// Tiene la cornice `frame` che l'esito rimanda per la selezione `keys`
  /// (`ctx.kept`, come `applyFrame`), o nessuna.
  const tieniCornice = (frame: DrawingFrame | null, keys: readonly string[]): void => {
    const lette = frame === null ? null : frameDalMotore(frame);
    ctx.kept = lette === null ? null : { index: ctx.currentIndex(), keys: ctx.inOrder(keys).join("\n"), frame: lette };
  };

  /// I punti scelti dello strumento del motore `motore`, per la richiesta di
  /// base del gesto: niente se non ne ha.
  const puntiPortati = (motore: string | null): { anchors?: DrawingAnchor[] } => {
    const punti = motore === null ? [] : (stati.stato(motore)?.anchors ?? []);
    return punti.length > 0 ? { anchors: [...punti] } : {};
  };

  /// La richiesta di base di un gesto con lo strumento `tool` sul livello
  /// `layer`, presa adesso: la stessa per un gesto e per un passaggio del
  /// mouse, perché il motore tiene lo strumento preparato fra i due solo se
  /// è uguale (`gesti/strumento.rs`, «chiave»).
  const baseDelGesto = (tool: DrawingTool, layer: string | null, motore: string | null): Omit<GestoMotore, "phase" | "events"> => {
    const shape = tool !== "select";
    const { color, width } = ctx.style();
    return {
      tool,
      layer,
      selection: [...ctx.selection],
      zoom: ctx.camera.scale,
      snap: { grid: ctx.snapOn() ? ctx.snapStep() : null, free: ctx.free, ...agganciDelMotore(ctx.grid) },
      style: shape ? stilePerMotore(tool, { color, width, shapeFill: ctx.shapeFill, fillOpacity: ctx.fillOpacity, strokeOpacity: ctx.strokeOpacity, fillColor: ctx.fillColor, strokeNone: ctx.strokeNone, fullWorkspace: ctx.workspace === "full", isPdfFolio: ctx.folio !== undefined }) : null,
      // Il Testo scrive la parola del testo nuovo, che poi si cambia
      // nel campo «Testo» dell'ispettore.
      text: tool === "text" ? t("draw.text.new") : null,
      frame: shape ? null : cornicePerIlMotore(),
      // I punti che lo strumento ha scelto al gesto di prima, e che il
      // foglio mostra pieni: il motore li rimette nella selezione.
      ...puntiPortati(motore),
    };
  };

  // --- Il passaggio del mouse ------------------------------------------------
  //
  // Come in VectorCraft, il mouse che passa sul foglio senza premere va allo
  // strumento del motore scelto: la Selezione diretta illumina il punto sotto
  // il mouse e cambia il cursore, la Penna col tracciato aperto mostra il
  // segmento che seguirà. Un passaggio è un'anteprima con un solo evento
  // `move`, al più uno per fotogramma e uno in volo; non scrive niente e non
  // cambia lo stato registrato dello strumento (solo il cursore e i segni).

  /// L'ultimo punto del mouse non ancora mandato, e il fotogramma che lo manda.
  let sopra: Point | null = null;
  let fotogrammaSopra: number | null = null;
  let sopraInVolo = false;
  /// Cresce a ogni uscita del mouse (o gesto, o strumento cambiato): un esito
  /// partito prima è vecchio e non rimette i segni.
  let giroSopra = 0;
  /// I segni del passaggio sono sul foglio, e quelli che il motore ha dato.
  let segniSopra = false;
  let ultimiSopra: readonly DrawingOverlay[] = [];

  const togliSegniSopra = (): void => {
    if (!segniSopra) return;
    segniSopra = false;
    if (ctx.current === null) {
      ctx.showShape(segniComeForma(aperto?.segni ?? [], ctx.camera.scale, ctx.docUnit()), IDENTITY);
      mostraMisura();
    }
  };

  ctx.motoreSopra = (p) => {
    // Sopra un testo che si scrive il passaggio non mostra niente: lo coprirebbe.
    if (p === null || ctx.motoreTool === null || ctx.current !== null || porta === undefined || (aperto !== null && scrive(aperto.ultimo))) {
      giroSopra += 1;
      sopra = null;
      if (fotogrammaSopra !== null) cancelAnimationFrame(fotogrammaSopra);
      fotogrammaSopra = null;
      togliSegniSopra();
      return;
    }
    sopra = p;
    if (fotogrammaSopra === null && !sopraInVolo) fotogrammaSopra = requestAnimationFrame(mandaSopra);
  };
  ctx.life.add(() => {
    if (fotogrammaSopra !== null) cancelAnimationFrame(fotogrammaSopra);
  });

  /// I segni del passaggio, con la misura che resta, alla scala di adesso.
  /// `false` se non ce n'è nessuno.
  const mostraSopra = (id: string): boolean => {
    const conMisura = misura !== null && tieneLaMisura(id) ? misura : [];
    const segni = segniComeForma([...conMisura, ...ultimiSopra], ctx.camera.scale, ctx.docUnit());
    if (segni === null) return false;
    segniSopra = true;
    ctx.showShape(segni, IDENTITY);
    return true;
  };
  ctx.motoreVista = () => {
    if (ctx.disposed || ctx.current !== null) return;
    const id = ctx.motoreTool;
    if (segniSopra && id !== null) mostraSopra(id);
    else mostraMisura();
  };

  /// Il livello di un clic o di un passaggio del mouse.
  const livelloDelClic = (tool: DrawingTool): string | null => livelloPerClic(ctx, tool, aperto?.primo.layer);

  const mandaSopra = (): void => {
    fotogrammaSopra = null;
    const p = sopra;
    const id = ctx.motoreTool;
    const sessione = porta?.adesso();
    if (p === null || id === null || ctx.current !== null || ctx.disposed || sopraInVolo) return;
    if (sessione === undefined || sessione === null || sessione === "apertura") return;
    if (ctx.folio !== undefined || ctx.isolatedNode() !== null) return;
    sopra = null;
    sopraInVolo = true;
    const giro = giroSopra;
    const tool = motoreDelloStrumento(id);
    const richiesta: GestoMotore = { ...baseDelGesto(tool, livelloDelClic(tool), id), phase: "preview", events: [evento("move", { x: p[0], y: p[1] })] };
    const done = ultimo
      .then(() => sessione.gesto(richiesta))
      .then((esito) => {
        // Un gesto cominciato, un altro strumento, o il mouse uscito: il
        // passaggio è vecchio.
        if (ctx.disposed || ctx.current !== null || ctx.motoreTool !== id || giro !== giroSopra) return;
        if (esito === null || "kind" in esito || esito.refused !== null) {
          togliSegniSopra();
          return;
        }
        if (esito.state) ctx.surface.style.cursor = cursoreDelloStrumento(id, esito.state.cursor, ctx.preciseCursors);
        // Misura e ispeziona legge il tracciato sotto il mouse accanto alla misura che resta.
        ultimiSopra = esito.preview?.overlays ?? [];
        if (!mostraSopra(id)) togliSegniSopra();
      })
      .catch((error: unknown) => {
        console.error(error);
      })
      .finally(() => {
        sopraInVolo = false;
        if (sopra !== null && fotogrammaSopra === null && !ctx.disposed) fotogrammaSopra = requestAnimationFrame(mandaSopra);
      });
    ultimo = done;
  };

  const motoreBegin = (base: GestureBase): MotoreGesture | null => {
    if (porta === undefined || ctx.folio !== undefined || ctx.isolatedNode() !== null) return null;
    // Lo strumento del motore scelto (K6 T8) manda il suo id; gli altri sono
    // quelli di K5.
    const motore = ctx.motoreTool;
    const tool = motore !== null ? motoreDelloStrumento(motore) : STRUMENTI_DEL_MOTORE.get(ctx.tool);
    if (tool === undefined || porta.adesso() === null) return null;
    // In un livello senza id le forme che Fub sa fare le fa Fub, in un passo.
    if (motore === null && !strumentoRichiedeMotore(ctx.tool) && mutoPer(ctx, tool) !== null) return null;
    // Un clic mentre si scrive chiude il testo com'è, in un passo, prima del
    // gesto nuovo: il clic dopo è un testo nuovo, o un altro strumento.
    if (aperto !== null && scrive(aperto.ultimo)) chiudiAperto([]);
    // I segni del passaggio del mouse lasciano il posto a quelli del gesto.
    ctx.motoreSopra(null);
    const layer = livelloDelClic(tool);
    const g: MotoreGesture = {
      ...base,
      kind: "motore",
      tool,
      pending: [],
      inFlight: false,
      sent: 0,
      last: null,
      frame: null,
      ended: false,
      intent: tool === "select" ? null : "shape",
      label: tool === "select" ? "draw.action.move" : motore !== null ? "draw.engine.tool" : ctx.toolLabel(ctx.tool),
      before: ctx.selection,
      layer,
      matrix: null,
      marquee: null,
      units: [],
      lines: null,
    };
    const precedente = ultimo;
    // La richiesta di base si prende quando parte: dopo l'esito del gesto
    // di prima, con la selezione che ha lasciato.
    // La famiglia dello strumento del motore: il gesto aspetta che sia pronta,
    // e se non arriva non parte (lo strumento di prima è già tornato).
    const semplice = motore === null ? formaSempliceSpec(ctx.tool) : null;
    const attesa = motore !== null
      ? (preparazioni.get(motore) ?? Promise.resolve(true))
      : semplice !== null
        ? (preparazioni.get(semplice.engineId) ?? preparaStrumentoSemplice(porta, ctx.tool).then((r) => r === "pronta"))
        : Promise.resolve(true);
    const avvio = precedente
      .then(() => attesa)
      .then((pronta) => (pronta ? porta.pronta(ATTESA_APERTURA_MS) : null))
      .then((sessione) => {
        if (sessione === null || ctx.disposed) return null;
        // Un comando a metà gesto (la guida dei colori che legge) farebbe
        // scartare il gesto al motore: la sessione lo tiene fermo fino alla
        // fine del gesto (`lasciaComandi`).
        const inner = interni.get(g);
        if (inner !== undefined && !inner.lasciato) inner.lascia = sessione.trattieni();
        g.before = ctx.selection;
        return { sessione, base: baseDelGesto(tool, layer, motore) };
      });
    interni.set(g, { avvio, catena: avvio, from: null, hit: null, frame: null, alt: false, perso: false, annullato: false, lascia: () => {}, lasciato: false, scelte: null });
    return g;
  };
  ctx.motoreBegin = motoreBegin;

  /// Il gesto `g` è finito nel motore: i comandi chiesti intanto partono.
  const lasciaComandi = (g: MotoreGesture): void => {
    const inner = interni.get(g)!;
    if (inner.lasciato) return;
    inner.lasciato = true;
    inner.lascia();
  };

  /// Manda `events` nella fase `phase`, dopo le richieste già partite del
  /// gesto: l'esito, o `null` se non c'è (motore assente, sessione chiusa,
  /// gesto che non è partito).
  const send = (g: MotoreGesture, phase: GestoMotore["phase"], events: DrawingPointer[], inputs: DrawingInput[] = []): Promise<DrawingOutcome | null> => {
    const inner = interni.get(g)!;
    let motivo: string | null = null;
    g.sent += events.length;
    const request = inner.catena.then(() => inner.avvio).then(async (started) => {
      if (started === null || inner.perso) {
        // Chi chiude aspetta questo gesto: non è entrato, e lo deve sapere.
        if (!ctx.disposed) motivo = motivoDellaRisposta(porta?.assente() ?? null);
        return null;
      }
      const outcome = await started.sessione.gesto({ ...started.base, phase, events, ...(inputs.length > 0 ? { inputs } : {}) });
      if (outcome !== null && !("kind" in outcome)) {
        // Le parti che il gesto ha trovato vanno nel chip «N parti restano
        // come sono» (`standing.ts`).
        if (outcome.losses.length > 0) porta!.trovate(outcome.losses);
        // Lo stato dello strumento del motore che ha fatto il gesto: il gesto
        // dopo lo legge, e il cursore del foglio segue lo strumento scelto.
        if (typeof g.tool === "object" && outcome.state) {
          // Un'anteprima a metà gesto tiene lo stato senza rifare i pannelli
          // (a ogni fotogramma costerebbe il disegno fluido); l'esito che
          // chiude il gesto, o un'anteprima dopo il rilascio, avvisa.
          stati.registra(g.tool.engine.id, outcome.state, phase !== "preview" || g.ended);
          if (ctx.motoreTool === g.tool.engine.id) applyToolCursor();
        }
        motivo = motivoDellaRisposta(outcome);
        return outcome;
      }
      // Il motore è mancato a metà: fermo (`outcome` dice perché), o la
      // sessione chiusa mentre la richiesta era in volo (spento, o il
      // disegno finito). Un gesto che il motore rifiuta per i suoi argomenti
      // si annulla allo stesso modo, con la frase del motore; la sessione
      // resta aperta per il gesto dopo.
      const perche = outcome ?? porta!.assente();
      if (perche !== null) motivo = motivoDellaRisposta(perche);
      perso(g, perche);
      return null;
    }).catch((error: unknown): null => {
      console.error(error);
      motivo = motivoDellaRisposta(null);
      return null;
    });
    inner.catena = request;
    if (phase === "commit") porta?.inViaggio?.segue(request, () => motivo);
    return request;
  };

  /// Il motore è mancato mentre il gesto era in corso: il gesto non cambia
  /// strada, si annulla. Via l'anteprima, la selezione di prima, niente si
  /// scrive, e lo si dice col motivo; il gesto dopo fa da sé (`motoreBegin`
  /// trova il motore che manca). Una volta per gesto.
  const perso = (g: MotoreGesture, assente: MotoreAssente | ArgomentiRifiutati | null): void => {
    const inner = interni.get(g)!;
    if (inner.perso) return;
    inner.perso = true;
    lasciaComandi(g);
    g.pending.length = 0;
    if (ctx.disposed || inner.annullato) return;
    clearPreview(g);
    if (!sceltoDopo(g) && g.before.join("\n") !== ctx.selection.join("\n")) ctx.select(g.before, true);
    ctx.showHandles();
    // Senza un perché, è il disegno che finisce: non c'è niente da dire.
    if (assente === null) return;
    if (assente.kind === "argomenti") {
      ctx.announce(assente.message);
      return;
    }
    const reason = assente.perche === "spento" ? "draw.reason.engine_off" : "draw.reason.engine_stopped";
    ctx.announce(t("draw.rejected", { reason: t(reason) }));
  };

  /// Chiede il fotogramma che manderà gli eventi nuovi.
  const schedule = (g: MotoreGesture): void => {
    if (g.frame !== null || g.ended || ctx.disposed) return;
    g.frame = requestAnimationFrame(() => {
      g.frame = null;
      flushPreview(g);
    });
  };
  ctx.life.add(() => {
    const g = ctx.current;
    if (g?.kind === "motore" && g.frame !== null) cancelAnimationFrame(g.frame);
  });

  const flushPreview = (g: MotoreGesture): void => {
    if (g.ended || g.inFlight || g.pending.length === 0 || ctx.disposed) return;
    const events = g.pending.splice(0, MAX_GESTURE_EVENTS);
    g.inFlight = true;
    void send(g, "preview", events).then((outcome) => {
      g.inFlight = false;
      if (g.ended || ctx.disposed || ctx.current !== g) return;
      if (outcome !== null) showPreview(g, outcome);
      if (g.pending.length > 0) schedule(g);
    });
  };

  /// Il primo punto della Selezione: che cosa il gesto fa, per il nome del
  /// passo e per l'annuncio, come lo sceglie lo strumento di oggi.
  const firstPoint = (g: MotoreGesture, p: Point): void => {
    const inner = interni.get(g)!;
    inner.from = p;
    if (g.tool !== "select") return;
    const view = ctx.frameNow();
    const grip = view === null ? null : gripAt(view, p, ctx.camera.scale, g.pointer);
    inner.frame = view?.frame ?? null;
    if (grip !== null) {
      g.intent = grip === "rotate" ? "rotate" : "resize";
      g.label = grip === "rotate" ? "draw.action.rotate" : "draw.action.resize";
      return;
    }
    const hit = ctx.currentIndex().at(p, HIT_PX[g.pointer] / ctx.camera.scale);
    inner.hit = hit?.key ?? null;
    g.intent = hit === null ? "marquee" : "move";
    g.label = "draw.action.move";
  };

  /// Nel Semplice uno spostamento con Maiusc va dritto (T5): il punto mandato
  /// al motore resta sull'asse più lungo dal punto preso. Il motore non usa
  /// Maiusc per spostare: il punto è la sola via.
  const drittoSeMaiusc = (g: MotoreGesture, event: DrawingPointer): DrawingPointer => {
    const from = interni.get(g)!.from;
    if (event.kind !== "drag" || !event.shift || g.tool !== "select" || g.intent !== "move" || ctx.workspace !== "simple" || ctx.folio !== undefined || from === null) return event;
    const [dx, dy] = dritto(event.x - from[0], event.y - from[1]);
    return { ...event, x: from[0] + dx, y: from[1] + dy };
  };

  const motoreSamples = (g: MotoreGesture, samples: readonly InkSample[]): void => {
    if (g.ended || interni.get(g)!.perso) return;
    for (const sample of samples) {
      const kind = g.last === null ? "down" : "drag";
      if (g.last === null) firstPoint(g, [sample.x, sample.y]);
      const event = drittoSeMaiusc(g, evento(kind, sample));
      if (g.last === null) interni.get(g)!.alt = event.alt;
      // Il puntatore che torna sul punto di prima, coi tasti di prima (il
      // rilascio arriva anche come campione), non dice niente di nuovo.
      const last = g.last;
      if (last !== null && last.x === event.x && last.y === event.y && last.shift === event.shift && last.alt === event.alt && last.cmd === event.cmd) continue;
      g.pending.push(event);
      g.last = event;
    }
    schedule(g);
  };
  ctx.motoreSamples = motoreSamples;

  /// L'anteprima di un esito: la forma, la selezione trasformata e il
  /// riquadro di selezione.
  const showPreview = (g: MotoreGesture, outcome: DrawingOutcome): void => {
    ctx.readFirst(() => {
      const preview = outcome.preview;
      if (outcome.selection.join("\n") !== ctx.selection.join("\n")) {
        ctx.selection = ctx.inOrder(outcome.selection);
        ctx.syncControls();
      }
      // La forma nuova; senza, i segni del motore (il tracciato aperto della
      // penna), che stanno in coordinate di scena.
      const forma = elemDi(preview?.shape ?? null);
      if (forma !== null && scrive(g)) {
        anteprimaDelTesto(g, forma, preview?.overlays ?? []);
        ctx.showHandles();
        return;
      }
      if (forma !== null) ctx.showShape(forma, layerMatrix(g.layer));
      else ctx.showShape(segniComeForma(preview?.overlays ?? [], ctx.camera.scale, ctx.docUnit()), IDENTITY);
      // Il riquadro di selezione: nel campo suo, o fra i segni del motore
      // (la Selezione diretta lo dice come un segno `marquee`).
      const segnoRiquadro = (preview?.overlays ?? []).find((s): s is Extract<DrawingOverlay, { kind: "marquee" }> => s.kind === "marquee");
      g.marquee = riquadroDi(preview?.marquee ?? null) ?? riquadroDi(segnoRiquadro?.rect ?? null);
      g.matrix = matriceDi(preview?.matrix ?? null);
      if (g.matrix === null) {
        ctx.painter.setDraft(null);
      } else {
        if (g.units.length === 0) g.units = ctx.selectedUnits();
        const transforms = new Map<PaintNode, string | null>();
        const carried = new Map<object, Matrix>();
        for (const unit of g.units) {
          const next = transformedMatrix(unit, g.matrix);
          if (next === null) continue;
          const value = transformValue(next);
          for (const paint of unit.paints) transforms.set(paint, value);
          ctx.followImages(carried, unit, next);
        }
        const paths = ctx.followingDraft(g, g.matrix, transforms);
        ctx.painter.setDraft({ transforms, carried, paths });
      }
      pastigliaDelMotore(ctx, g);
      ctx.showHandles();
    });
  };

  /// Il gesto `g` è di uno strumento che scrive (K6 T16).
  const scrive = (g: MotoreGesture): boolean => typeof g.tool === "object" && STRUMENTI_CHE_SCRIVONO.has(g.tool.engine.id);

  /// Chiede il fotogramma che manderà gli ingressi del testo.
  const programmaScrittura = (): void => {
    if (fotogrammaScrittura !== null || ctx.disposed) return;
    fotogrammaScrittura = requestAnimationFrame(() => {
      fotogrammaScrittura = null;
      mandaScrittura();
    });
  };

  /// Gli ingressi scritti dall'ultimo fotogramma, in una richiesta d'anteprima
  /// dopo le richieste del testo aperto; una alla volta, e quelli arrivati nel
  /// frattempo partono al fotogramma dopo.
  const mandaScrittura = (): void => {
    const a = aperto;
    if (a === null || scritturaInVolo || ingressi.length === 0 || ctx.disposed) return;
    const g = a.ultimo;
    const lotto = ingressi.splice(0);
    scritturaInVolo = true;
    void send(g, "preview", [], lotto).then((esito) => {
      scritturaInVolo = false;
      if (ctx.disposed || aperto !== a) return;
      if (esito !== null && esito.refused === null) showPreview(g, esito);
      if (ingressi.length > 0) programmaScrittura();
    });
  };

  /// L'anteprima del testo che si scrive: il testo nelle coordinate del suo
  /// livello, il cursore e la selezione del motore in quelle della scena, e il
  /// testo del disegno che si sta cambiando nascosto sotto. La casella nascosta
  /// va sul cursore, per la finestra dell'IME.
  const anteprimaDelTesto = (g: MotoreGesture, forma: Elem, segni: readonly DrawingOverlay[]): void => {
    const id = forma.attrs.id;
    const { id: _tolto, ...attrs } = forma.attrs;
    const testo: Elem = id === undefined ? forma : { ...forma, attrs };
    const nelLivello: Elem = { tag: "g", attrs: { transform: matrixText(layerMatrix(g.layer)) }, children: [testo] };
    const cursore = segniComeForma(segni, ctx.camera.scale, ctx.docUnit());
    ctx.showShape({ tag: "g", attrs: {}, children: cursore === null ? [nelLivello] : [nelLivello, cursore] }, IDENTITY);
    const sotto = id === undefined ? null : ctx.currentIndex().get(id);
    ctx.painter.setDraft(sotto === null ? null : { hidden: new Set(sotto.paints) });
    const riga = segni.find((s): s is Extract<DrawingOverlay, { kind: "line" }> => s.kind === "line");
    if (riga !== undefined) {
      const [ax, ay] = toScreen(ctx.camera, riga.a);
      const [bx, by] = toScreen(ctx.camera, riga.b);
      scrittura.posa(Math.min(ax, bx), Math.min(ay, by), Math.hypot(bx - ax, by - ay));
    }
  };

  /// Via l'anteprima del gesto.
  const clearPreview = (g: MotoreGesture): void => {
    ctx.moveFeedback?.hide();
    g.matrix = null;
    g.marquee = null;
    ctx.showShape(null, IDENTITY);
    ctx.painter.setDraft(null);
  };

  /// Il rilascio della Misura: gli ultimi eventi come anteprima, i cui segni
  /// restano sul foglio, poi il `commit`, che non cambia il disegno. La
  /// sessione rimette lo strumento a capo dopo il `commit`: i segni li tiene
  /// il client.
  const misuraFinita = (g: MotoreGesture, eventi: DrawingPointer[]): void => {
    const ultimi = send(g, "preview", eventi);
    const done = ultimi.then((anteprima) => {
      if (ctx.disposed) return;
      if (anteprima !== null && anteprima.refused === null) {
        const segni = anteprima.preview?.overlays ?? [];
        misura = segni.length > 0 ? segni : null;
      }
      const outcome = send(g, "commit", []);
      void outcome.finally(() => lasciaComandi(g));
      return outcome.then((esito) => {
        if (ctx.disposed) return;
        if (esito === null) clearPreview(g);
        else applyOutcome(g, esito, tapOf(g));
        mostraMisura();
        ctx.showHandles();
      });
    });
    ultimo = done;
  };

  const motoreEnd = (g: MotoreGesture): void => {
    if (g.ended) return;
    // Spostare nel Semplice con Alt lascia una copia, senza la mossa (T5).
    if (rilascioDelMotore(ctx, g, interni.get(g)?.from ?? null)) return;
    g.ended = true;
    if (g.frame !== null) cancelAnimationFrame(g.frame);
    g.frame = null;
    if (g.last !== null) g.pending.push(evento("up", g.last));
    const pezzi = aPezzi(g.pending.splice(0));
    // Gli eventi oltre il tetto di una richiesta partono prima, come
    // anteprime che non si disegnano.
    for (const pezzo of pezzi.slice(0, -1)) void send(g, "preview", pezzo);
    // Il secondo clic vicino al primo: dopo il suo rilascio, il doppio clic.
    const doppio = doppioClicDi(g);
    if (typeof g.tool === "object" && SCELGONO_A_CLIC.has(g.tool.engine.id)) {
      // Il primo oggetto scelto resta aperto finché il motore dice `busy`; il
      // doppio clic o l'Alt+clic chiudono la scelta (nel motore) e aprono la
      // finestra delle opzioni dello strumento.
      const strumento = g.tool.engine.id;
      const { from: giu, alt: conAlt } = interni.get(g)!;
      tieniAperto(g, pezzi[pezzi.length - 1] ?? []);
      if (doppio !== null) mandaDoppioClic(g, doppio);
      const punto = doppio ?? (conAlt && giu !== null ? { x: giu[0], y: giu[1] } : null);
      if (punto !== null) void ultimo.finally(() => { if (!ctx.disposed) ctx.clicStrumento(strumento, punto, true); });
      return;
    }
    if (typeof g.tool === "object" && (A_PIU_CLIC.has(g.tool.engine.id) || STRUMENTI_CHE_SCRIVONO.has(g.tool.engine.id))) {
      tieniAperto(g, pezzi[pezzi.length - 1] ?? []);
      if (doppio !== null) mandaDoppioClic(g, doppio);
      return;
    }
    if (typeof g.tool === "object" && tieneLaMisura(g.tool.engine.id)) {
      misuraFinita(g, pezzi[pezzi.length - 1] ?? []);
      return;
    }
    interni.get(g)!.scelte = ctx.picks;
    const outcome = send(g, "commit", pezzi[pezzi.length - 1] ?? []);
    // Prima dell'esito: chi lo applica può chiedere un comando.
    void outcome.finally(() => lasciaComandi(g));
    const tap = tapOf(g);
    const clic = clicDi(g);
    const done = outcome.then((esito) => {
      if (ctx.disposed) return;
      if (esito === null) {
        clearPreview(g);
        ctx.showHandles();
        return;
      }
      applyOutcome(g, esito, tap);
      if (!sceltoDopo(g)) mossaDelMotoreScritta(ctx, g, esito);
      if (clic !== null) ctx.clicStrumento(clic.strumento, clic.punto);
      else if (typeof g.tool === "object" && esito.refused === null && esito.ops !== null) ctx.gestoFinito(g.tool.engine.id);
      seguiCambio(esito);
    });
    ultimo = done;
    if (doppio !== null) mandaDoppioClic(g, doppio);
  };
  ctx.motoreEnd = motoreEnd;

  /// Il clic di prima di uno strumento del motore, per riconoscere il doppio
  /// clic: lo strumento, il punto di scena, quando, con che puntatore.
  let clicPrima: { readonly strumento: string; readonly x: number; readonly y: number; readonly tempo: number; readonly pointer: MotoreGesture["pointer"] } | null = null;

  /// Il punto del doppio clic se `g` è il secondo clic di uno strumento del
  /// motore vicino al primo (`DOUBLE_TAP_MS`, `DOUBLE_TAP_PX` in pixel dello
  /// schermo, lo stesso strumento e puntatore), come i clic di VectorCraft:
  /// giù, su, giù, su e poi il doppio clic a parte. Un doppio clic consuma i
  /// due clic: il terzo ricomincia.
  const doppioClicDi = (g: MotoreGesture): { readonly x: number; readonly y: number } | null => {
    const clic = typeof g.tool === "object" ? clicDi(g) : null;
    const prima = clicPrima;
    clicPrima = null;
    if (clic === null) return null;
    const tempo = performance.now();
    const { x, y } = clic.punto;
    const vicino =
      prima !== null &&
      prima.strumento === clic.strumento &&
      prima.pointer === g.pointer &&
      tempo - prima.tempo <= DOUBLE_TAP_MS &&
      Math.hypot(x - prima.x, y - prima.y) * ctx.camera.scale <= DOUBLE_TAP_PX[g.pointer];
    if (vicino) return { x, y };
    clicPrima = { strumento: clic.strumento, x, y, tempo, pointer: g.pointer };
    return null;
  };

  /// Manda il doppio clic al motore dopo il secondo clic `g`. Il testo che si
  /// scrive lo prende nello stesso tracciato aperto (la parola sotto il
  /// cursore), senza chiuderlo; ogni altro strumento lo riceve come un gesto
  /// suo, in coda a quello del clic: la penna sul tracciato aperto, la
  /// Selezione col commit (il testo che passa al Testo, il gruppo isolato).
  const mandaDoppioClic = (g: MotoreGesture, punto: { readonly x: number; readonly y: number }): void => {
    const doppio = evento("double_click", { x: punto.x, y: punto.y });
    const a = aperto;
    if (a !== null && a.ultimo === g && scrive(g)) {
      const esito = send(g, "preview", [doppio]);
      ultimo = esito.then((e) => {
        if (ctx.disposed || aperto !== a || e === null || e.refused !== null) return;
        if (e.state?.busy === true) showPreview(g, e);
        seguiCambio(e);
      });
      return;
    }
    const g2 = motoreBegin({ stroke: g.stroke, pointer: g.pointer, page: null });
    if (g2 === null) return;
    g2.pending.push(doppio);
    motoreEnd(g2);
  };

  /// Lo strumento a cui il motore chiede di passare dopo un gesto (il doppio
  /// clic della Selezione su un testo passa al Testo): lo si sceglie come dalla
  /// colonna, solo se si lavora con uno strumento del motore.
  const seguiCambio = (esito: DrawingOutcome): void => {
    const verso = esito.state?.switch_tool;
    if (verso === undefined || ctx.motoreTool === null || verso === ctx.motoreTool || ctx.disposed) return;
    sceltaMotore(verso);
  };

  /// Ferma i comandi da subito: senza più il tracciato aperto da proteggere, una
  /// lettura che lo aspettava passerebbe davanti alle richieste del gesto non
  /// ancora in fila, e il motore lo butterebbe.
  const fermaIComandi = (): Teardown => {
    const sessione = porta?.adesso() ?? null;
    return sessione === null || sessione === "apertura" ? () => {} : sessione.trattieni();
  };

  /// Il rilascio di uno strumento a più clic: gli ultimi eventi come
  /// anteprima. Se il motore lavora ancora (`busy`), il tracciato resta
  /// aperto coi suoi segni; se ha finito da sé, si chiude subito.
  const tieniAperto = (g: MotoreGesture, eventi: DrawingPointer[]): void => {
    const seguito = aperto !== null;
    aperto = { primo: aperto?.primo ?? g, ultimo: g };
    // Un clic dopo il primo: il tracciato ha un lato, il testo le sue parole.
    if (tenuto !== null || (seguito && !scrive(g))) tieni();
    const riparti = fermaIComandi();
    lasciaAperto();
    lasciaAperto = () => {};
    const ultimi = send(g, "preview", eventi);
    const done = ultimi.then(async (esito) => {
      // Chiuso nel frattempo (Invio, Esc, lo strumento cambiato), o un
      // clic dopo che lo continua: niente da fare qui.
      if (ctx.disposed || aperto?.ultimo !== g) return;
      if (esito === null) {
        lasciaTenuto(aperto);
        aperto = null;
        lasciaScrittura();
        clearPreview(g);
        ctx.showHandles();
        return;
      }
      if (esito.refused === null && esito.state?.busy === true) {
        // Lo strumento che scrive vuole la tastiera: la casella prima
        // dell'anteprima, che la posa sul cursore.
        if (esito.state.wants_text && scrive(g)) scrittura.apri(t("draw.engine.type.box"));
        showPreview(g, esito);
        aperto.segni = esito.preview?.overlays ?? [];
        await proteggiAperto(g);
        return;
      }
      chiudiAperto([]);
      seguiCambio(esito);
    });
    // Il clic è finito e il tracciato è protetto: un comando dopo lo chiude, in
    // un passo (`SessioneMotore.comando`), invece di farlo scartare.
    void done.finally(() => {
      lasciaComandi(g);
      riparti();
    });
    ultimo = done;
  };

  /// Il tracciato aperto all'ultimo clic `g` non si perde se il testo cambia
  /// sotto: il primo sync della sessione lo chiude prima di partire, in un
  /// passo come Invio (il `commit` senza tasti, come lo strumento cambiato).
  const proteggiAperto = (g: MotoreGesture): Promise<void> =>
    interni.get(g)!.avvio.then((started) => {
      const a = aperto;
      if (started === null || ctx.disposed || a === null || a.ultimo !== g) return;
      lasciaAperto();
      let finita: (esito: Chiusura) => void = () => {};
      lasciaAperto = started.sessione.tieniAperto({
        chiusura: () => {
          if (aperto === a) aperto = null;
          void inChiusura(a, new Promise<Chiusura>((resolve) => { finita = resolve; }));
          lasciaAperto = () => {};
          // Ciò che si è scritto e non è ancora partito va col commit.
          const scritti = ingressi.splice(0);
          lasciaScrittura();
          return { ...started.base, phase: "commit", events: [], ...(scritti.length > 0 ? { inputs: scritti } : {}) };
        },
        chiuso: (esito) => {
          if (esito !== null && "kind" in esito) {
            perso(g, esito);
            finita(chiusoCon(a, null));
            return;
          }
          if (esito !== null && esito.losses.length > 0) porta!.trovate(esito.losses);
          finita(chiusoCon(a, esito));
        },
      });
    });

  /// L'esito del `commit` che ha chiuso il tracciato aperto `a`: un passo col
  /// nome e la selezione di partenza del primo clic.
  const chiusoCon = (a: Aperto, esito: DrawingOutcome | null): Chiusura => {
    const rifiutato = { rifiuto: testo("document.held_lost") };
    if (ctx.disposed) return rifiutato;
    const g = a.ultimo;
    g.before = a.primo.before;
    g.label = a.primo.label;
    if (esito === null) {
      clearPreview(g);
      ctx.showHandles();
      return rifiutato;
    }
    const scritto = applyOutcome(g, esito, null);
    if (scritto !== false) return scritto === null ? "nothing" : undefined;
    const motivo = esito.refused === null ? null : motivoDelRifiuto(esito.refused);
    // Il motore ha già lasciato ciò che era aperto: la ragione lo dice.
    return motivo === null ? rifiutato : { rifiuto: testo("document.held_lost_why", { reason: t(motivo).replace(/\.$/, "") }) };
  };

  /// Chiude il tracciato aperto con i tasti `inputs` (nessuno: lo strumento
  /// cambiato): il `commit` va dopo le richieste dell'ultimo clic, e l'esito
  /// è un passo col nome e la selezione di partenza del primo. `false` se non
  /// c'era un tracciato aperto.
  const chiudiAperto = (inputs: DrawingInput[]): boolean => {
    const a = aperto;
    if (a === null) return false;
    aperto = null;
    const riparti = fermaIComandi();
    lasciaAperto();
    lasciaAperto = () => {};
    // Ciò che si è scritto e aspetta il suo fotogramma parte col commit, prima
    // del tasto che chiude.
    const tutti = [...ingressi.splice(0), ...inputs];
    lasciaScrittura();
    const commit = send(a.ultimo, "commit", [], tutti);
    void commit.finally(riparti);
    ultimo = inChiusura(a, commit.then((esito) => chiusoCon(a, esito)));
    return true;
  };

  // Il motore spento da un'altra parte, o fermo, ha già lasciato ciò che era
  // aperto: si chiude qui, e lo si dice subito (`perso`).
  if (porta !== undefined) ctx.life.add(porta.quandoCambia(() => { if (porta.assente() !== null) chiudiAperto([]); }));

  ctx.motoreFreccia = (tasto) => {
    const g = ctx.current;
    if (g?.kind !== "motore" || g.ended || typeof g.tool !== "object" || g.last === null || ctx.disposed) return false;
    if (g.frame !== null) cancelAnimationFrame(g.frame);
    g.frame = null;
    // I punti non ancora mandati vanno prima del tasto, nella stessa richiesta.
    const events = g.pending.splice(0, MAX_GESTURE_EVENTS);
    void send(g, "preview", events, [tasto]).then((outcome) => {
      if (g.ended || ctx.disposed || ctx.current !== g) return;
      if (outcome !== null) showPreview(g, outcome);
      if (g.pending.length > 0) schedule(g);
    });
    return true;
  };

  /// Il tasto `tasto` allo strumento del motore scelto, se lui lo prende
  /// prima delle scorciatoie (`DrawingToolState.claims_keys`, come
  /// `Tool::claims_key` di VectorCraft: la Larghezza con dei punti scelti
  /// prende Canc ed Esc): un gesto senza puntatore, col solo tasto, che si
  /// chiude in un passo. `false` se non lo prende, o se un gesto è in corso.
  const tastoPreso = (tasto: TastoDelloStrumento): boolean => {
    const motore = ctx.motoreTool;
    if (motore === null || ctx.current !== null || ctx.disposed) return false;
    if (!(stati.stato(motore)?.claims_keys ?? []).includes(tasto)) return false;
    const g = motoreBegin({ stroke: 0, pointer: "mouse", page: null });
    if (g === null) return false;
    g.ended = true;
    const esito = send(g, "commit", [], [{ kind: "key", key: tasto, code: tasto, pressed: true }]);
    void esito.finally(() => lasciaComandi(g));
    ultimo = esito.then((e) => {
      if (ctx.disposed) return;
      if (e === null) {
        clearPreview(g);
        ctx.showHandles();
        return;
      }
      applyOutcome(g, e, null);
    });
    return true;
  };

  /// Il tasto `tasto` allo strumento col tracciato aperto `a`, che continua
  /// (la Curvatura con Canc toglie l'ultimo punto): si chiude solo se il motore
  /// dice di aver finito.
  const tastoNelTracciato = (a: Aperto, tasto: TastoDelloStrumento): void => {
    const g = a.ultimo;
    ultimo = send(g, "preview", [], [{ kind: "key", key: tasto, code: tasto, pressed: true }]).then((esito) => {
      if (ctx.disposed || aperto !== a || a.ultimo !== g || esito === null || esito.refused !== null) return;
      if (esito.state?.busy !== true) {
        chiudiAperto([]);
        return;
      }
      showPreview(g, esito);
      a.segni = esito.preview?.overlays ?? [];
    });
  };

  ctx.motoreTasto = (tasto) => {
    if (aperto !== null) {
      if (tasto === "Enter" || tasto === "Escape") return chiudiAperto([{ kind: "key", key: tasto, code: tasto, pressed: true }]);
      // Canc non chiude il tracciato aperto e non toglie gli oggetti scelti sotto.
      if ((stati.stato(ctx.motoreTool ?? "")?.claims_keys ?? []).includes(tasto)) tastoNelTracciato(aperto, tasto);
      return true;
    }
    if (tastoPreso(tasto)) return true;
    if (tasto === "Escape" && ctx.motoreTool !== null && STRUMENTI_DEI_TRACCIATI.has(ctx.motoreTool)) {
      ctx.tornaAllaSelezione();
      return true;
    }
    return false;
  };

  installGommaEPennello(ctx, porta, (id) => preparazioni.get(id) ?? Promise.resolve(true));

  /// Un tocco della Selezione su un oggetto, senza trascinare: per il doppio
  /// tocco, che isola un gruppo come oggi.
  const tapOf = (g: MotoreGesture): { readonly key: string; readonly at: Point; readonly time: number } | null => {
    const inner = interni.get(g)!;
    if (g.tool !== "select" || g.intent !== "move" || inner.hit === null || inner.from === null || g.last === null || ctx.shift) return null;
    const moved = Math.hypot(g.last.x - inner.from[0], g.last.y - inner.from[1]) * ctx.camera.scale;
    return moved <= DRAG_PX[g.pointer] ? { key: inner.hit, at: inner.from, time: performance.now() } : null;
  };

  /// Un clic senza trascinare con uno strumento del motore: il suo id e il punto
  /// del clic, con lo stesso criterio del tocco (`DRAG_PX`, in pixel dello
  /// schermo). `null` se il gesto ha trascinato o non c'è uno strumento del motore.
  const clicDi = (g: MotoreGesture): { readonly strumento: string; readonly punto: { readonly x: number; readonly y: number } } | null => {
    const strumento = ctx.motoreTool;
    const inner = interni.get(g)!;
    if (strumento === null || inner.from === null || g.last === null) return null;
    const moved = Math.hypot(g.last.x - inner.from[0], g.last.y - inner.from[1]) * ctx.camera.scale;
    if (moved > DRAG_PX[g.pointer]) return null;
    return { strumento, punto: { x: inner.from[0], y: inner.from[1] } };
  };

  /// Dopo il rilascio di `g` chi disegna ha scelto altro da sé.
  const sceltoDopo = (g: MotoreGesture): boolean => {
    const { scelte } = interni.get(g)!;
    return scelte !== null && scelte !== ctx.picks;
  };

  /// L'esito del rilascio: le operazioni in un passo, la selezione, e lo si
  /// dice.
  /// Dice che cosa ne è stato del documento: `true` scritto, `null` non c'era
  /// niente da scrivere, `false` rifiutato.
  const applyOutcome = (g: MotoreGesture, outcome: DrawingOutcome, tap: ReturnType<typeof tapOf>): boolean | null => {
    clearPreview(g);
    // Chi disegna ha scelto altro dopo il rilascio (Ctrl+A subito dopo un
    // clic, col motore lento): la sua scelta resta, e della risposta vale
    // solo ciò che scrive (#579). Il passo scritto la segue da sé (`commit`).
    const superato = sceltoDopo(g);
    const scegli = (keys: readonly string[]): void => (superato ? ctx.showHandles() : ctx.select(keys, true));
    if (outcome.refused !== null) {
      scegli(outcome.selection);
      rifiutaGesto(ctx, g, outcome.refused);
      return outcome.refused === "empty" ? null : false;
    }
    const read = opsDellEsito(outcome.ops);
    if ("reason" in read) {
      console.error(`motore del disegno: un'operazione dell'esito non vale (${read.reason}): ${read.detail}`);
      scegli(g.before);
      ctx.announce(t("draw.rejected", { reason: t(MOTIVI[read.reason] ?? "draw.reason.invalid") }));
      return false;
    }
    const inner = interni.get(g)!;
    if (read.ops.length > 0) {
      const agganciati = ctx.hookedIn(ctx.unitsOf(outcome.selection));
      if (!scriviOps(ctx, g.label, read.ops)) {
        scegli(g.before);
        return false;
      }
      ctx.lastTap = null;
      // Più oggetti tengono la cornice com'è diventata: prima di sceglierli,
      // perché le cornici e il pannello la mostrino già.
      if (g.tool === "select" && !superato) tieniCornice(outcome.frame, outcome.selection);
      scegli(outcome.selection);
      ctx.announce(ctx.noted(said(g, inner, outcome.selection), ctx.detachedNote(agganciati)));
      // Il testo nuovo si scrive subito, nel campo «Testo» dell'ispettore.
      if (g.tool === "text" && !superato) ctx.focusWords();
      return true;
    }
    scegli(outcome.selection);
    if (superato) return null;
    if (g.tool !== "select") {
      ctx.showHandles();
      // Un clic del Testo su un testo che c'è lo sceglie, per cambiarlo.
      if (g.tool === "text" && outcome.selection.length > 0) ctx.focusWords();
      return null;
    }
    if (!doubleTap(g, tap)) ctx.announceSelection();
    return null;
  };

  /// Il doppio tocco su un gruppo lo isola, come con lo strumento di oggi.
  const doubleTap = (g: MotoreGesture, tap: ReturnType<typeof tapOf>): boolean => {
    const previous = ctx.lastTap;
    ctx.lastTap = tap;
    if (tap === null || previous === null || previous.key !== tap.key || tap.time - previous.time > DOUBLE_TAP_MS) return false;
    const apart = Math.hypot(tap.at[0] - previous.at[0], tap.at[1] - previous.at[1]) * ctx.camera.scale;
    if (apart > DOUBLE_TAP_PX[g.pointer]) return false;
    const unit = ctx.currentIndex().get(tap.key);
    // Il doppio clic su un testo ci entra (K6 T16): le parole si cambiano nel
    // campo «Testo» dell'ispettore, e la conferma è un passo solo.
    if (unit !== null && unit.role === "text") {
      ctx.lastTap = null;
      ctx.showHandles();
      return ctx.focusWords();
    }
    if (unit === null || !ctx.isolable(unit) || !ctx.isolate(unit, tap.at, g.pointer)) return false;
    ctx.lastTap = null;
    return true;
  };

  /// Che cosa si dice di un gesto che ha scritto; `scelti` sono gli oggetti
  /// del gesto, che chi disegna può non avere più scelti.
  const said = (g: MotoreGesture, inner: Interno, scelti: readonly string[]): string => {
    // Uno strumento del motore (K6 T12) non è una forma di K5: lo si dice
    // com'è, col conto degli oggetti.
    if (typeof g.tool === "object") return `${t("draw.engine.done")} ${ctx.objects()}`;
    if (g.intent === "shape") return `${t(g.tool === "text" ? "draw.added.text" : ADDED[g.tool as "rect" | "ellipse" | "line" | "arrow"])} ${ctx.objects()}`;
    const units = ctx.unitsOf(scelti);
    const moved = plural(units.length, "draw.moved.one", "draw.moved.other");
    const after = g.intent === "resize" || g.intent === "rotate" ? ctx.frameOf(units) : null;
    if (after === null) return moved;
    if (g.intent === "resize") {
      const [width, height] = frameSize(after);
      return t("draw.resized", { width: ctx.lengthSpoken(width), height: ctx.lengthSpoken(height) });
    }
    const before = inner.frame === null ? 0 : angleOf(inner.frame.matrix);
    let turn = angleOf(after.matrix) - before;
    turn = ((((turn + 180) % 360) + 360) % 360) - 180;
    return t(turn > 0 ? "draw.rotated.clockwise" : "draw.rotated.counter", { angle: ctx.degreesText(Math.abs(turn)) });
  };

  const motoreCancel = (g: MotoreGesture): void => {
    if (g.ended) return;
    g.ended = true;
    ctx.moveFeedback?.hide();
    interni.get(g)!.annullato = true;
    if (g.frame !== null) cancelAnimationFrame(g.frame);
    g.frame = null;
    g.pending.length = 0;
    // Il motore lascia il gesto solo se ne ha visto qualcosa; con lui, il
    // tracciato aperto che il gesto continuava.
    if (g.sent > 0) {
      // Il gesto dopo aspetta che il motore abbia lasciato questo.
      ultimo = send(g, "cancel", []).then(() => {}).finally(() => lasciaComandi(g));
      lasciaTenuto();
      aperto = null;
      ingressi.length = 0;
      lasciaScrittura();
      lasciaAperto();
      lasciaAperto = () => {};
    } else {
      lasciaComandi(g);
    }
    clearPreview(g);
    // La misura di prima torna dopo che chi annulla ha pulito le anteprime
    // (`clearPreviews` in `curvature-tool.ts`).
    if (typeof g.tool === "object" && tieneLaMisura(g.tool.engine.id)) queueMicrotask(mostraMisura);
    if (g.before.join("\n") !== ctx.selection.join("\n")) ctx.select(g.before, true);
  };
  ctx.motoreCancel = motoreCancel;
}
