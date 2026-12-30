// Il motore di un disegno aperto, per l'editor: la sessione che si apre,
// manca, torna con «Riprova» o col motore riacceso, e le parti che non sa
// modificare. Diviso da `gesti.ts`, che lo riesporta.

import type { DrawingLoss } from "../../../host/contract";
import type { Teardown } from "../../../ui/lifetime";
import { InViaggio } from "./in-viaggio";
import type { MotoreAssente, SessioneMotore } from "./sessione";

/// Quanto un gesto aspetta il motore che si sta ancora aprendo.
export const ATTESA_APERTURA_MS = 2_000;

/// Il motore del disegno come lo vede l'editor: la sessione, che può essere
/// ancora in apertura, mancare, o tornare.
export interface MotoreDelDisegno {
  /// La sessione aperta; `"apertura"` finché si apre; `null` se il motore
  /// non c'è (spento, in errore, chiuso).
  adesso(): SessioneMotore | "apertura" | null;
  /// La sessione appena è aperta, aspettando al più `ms`; `null` se il
  /// motore non c'è o non si è aperto in tempo.
  pronta(ms: number): Promise<SessioneMotore | null>;
  /// Perché il motore manca (spento o fermo); `null` se c'è, si sta
  /// aprendo, o il disegno è finito.
  assente(): MotoreAssente | null;
  /// Apre una sessione nuova se il motore manca: «Riprova», o il motore
  /// riacceso. Niente se è aperto, se si sta aprendo, o dopo `chiudi()`.
  riapri(): void;
  /// Le parti che il motore non sa modificare nella sessione aperta: quelle
  /// dell'apertura e quelle che gli esiti hanno trovato dopo, una per
  /// elemento, nell'ordine in cui sono arrivate. `null` se non c'è una
  /// sessione aperta (si apre, spento, fermo, finito): allora non si sanno.
  /// Lo stesso array finché non cambia.
  perdite(): readonly DrawingLoss[] | null;
  /// Le parti che un esito ha trovato: si aggiungono a `perdite()` della
  /// sessione aperta, e chi ascolta `quandoCambia` lo sa se ce n'è una
  /// nuova. Senza sessione aperta non fa niente.
  trovate(losses: readonly DrawingLoss[]): void;
  /// Avvisa a ogni cambio di `adesso()`, di `assente()` o di `perdite()`. Il
  /// ritorno smette.
  quandoCambia(listener: () => void): Teardown;
  /// Le scritture del disegno in viaggio verso il motore. Chi ne prepara una
  /// prima di avere la sessione (la famiglia da caricare) la dichiara qui.
  readonly inViaggio?: InViaggio;
}

/// Il motore di un disegno aperto, per chi l'ha aperto: sa che il motore si è
/// spento, e lo chiude.
export interface MotoreAperto extends MotoreDelDisegno {
  /// Il motore si è spento nel vault: dà «spento» subito, senza aspettare la
  /// richiesta dopo, e chiude la sessione (o scarta quella che si sta aprendo)
  /// dopo il tracciato aperto, se c'è (`SessioneMotore.concludi`).
  spento(): void;
  chiudi(): Promise<void>;
}

/// Ciò che `motoreDa` tiene: la sessione, l'apertura in corso, il perché
/// manca, o il disegno finito (chiuso da chi l'ha aperto, o dalla
/// `DocumentSession` che non c'è più).

type StatoMotore = SessioneMotore | "apertura" | MotoreAssente | "finito";

/// Il motore che `apri` apre (`apriSessione` di `sessione.ts`), riaperto con
/// `riapri()`. Ogni apertura è una sessione nuova: un'istanza nuova del
/// motore, col testo che `apri` legge in quel momento. Un'apertura alla
/// volta; l'esito di un'apertura che un `spento()` o un `chiudi()` ha reso
/// vecchia si scarta, e la sua sessione si chiude.
///
/// `inViaggio` è quello che `apri` dà alle sue sessioni.
export function motoreDa(apri: () => Promise<SessioneMotore | MotoreAssente>, inViaggio = new InViaggio()): MotoreAperto {
  let stato: StatoMotore = "apertura";
  /// Il numero dell'apertura che vale: una più vecchia arriva e si scarta.
  let giro = 0;
  /// Un'apertura è in volo, anche scartata: la nuova aspetta che torni.
  let inVolo = false;
  /// Un `riapri()` arrivato mentre un'apertura scartata era in volo.
  let ancora = false;
  /// Smette di ascoltare la sessione aperta.
  let lasciaSessione: Teardown = () => {};
  const attese = new Set<() => void>();
  const ascolti = new Set<() => void>();
  /// Le parti che gli esiti hanno trovato, con la sessione che le ha date:
  /// una sessione nuova riparte dalle sue.
  let trovate: Trovate = { sessione: null, voci: [] };
  /// L'ultimo elenco dato da `perdite()`, finché sessione e trovate restano.
  let elenco: { readonly sessione: SessioneMotore; readonly trovate: Trovate; readonly voci: readonly DrawingLoss[] } | null = null;

  const avvisaAscolti = (): void => {
    for (const listener of [...ascolti]) {
      try {
        listener();
      } catch (error) {
        console.error(error);
      }
    }
  };

  const cambia = (next: StatoMotore): void => {
    stato = next;
    const pronti = [...attese];
    attese.clear();
    for (const each of pronti) each();
    avvisaAscolti();
  };

  /// Segue la sessione aperta: quando si ferma o si chiude da sé.
  const segui = (sessione: SessioneMotore): void => {
    const smettiAssente = sessione.quandoAssente((assente) => {
      if (stato !== sessione) return;
      lascia();
      cambia(assente);
    });
    const smettiChiusa = sessione.quandoChiusa(() => {
      if (stato !== sessione) return;
      lascia();
      cambia("finito");
    });
    lasciaSessione = () => {
      smettiAssente();
      smettiChiusa();
    };
  };
  const lascia = (): void => {
    lasciaSessione();
    lasciaSessione = () => {};
  };

  const arrivata = (mio: number, aperta: SessioneMotore | MotoreAssente): void => {
    inVolo = false;
    if (mio !== giro || stato === "finito") {
      if (aperta.kind === "sessione") void aperta.chiudi();
      if (ancora && stato !== "finito") {
        ancora = false;
        apriOra();
      }
      return;
    }
    if (aperta.kind === "assente") {
      cambia(aperta);
      return;
    }
    const sua = aperta.stato();
    if (sua === "aperta") {
      segui(aperta);
      cambia(aperta);
    } else {
      // Chiusa appena aperta: la `DocumentSession` era già finita.
      cambia(sua === "chiusa" ? "finito" : sua);
    }
  };

  const apriOra = (): void => {
    const mio = ++giro;
    inVolo = true;
    cambia("apertura");
    let apertura: Promise<SessioneMotore | MotoreAssente>;
    try {
      apertura = apri();
    } catch (error) {
      apertura = Promise.reject(error);
    }
    void apertura.then(
      (aperta) => arrivata(mio, aperta),
      (error: unknown) => {
        console.error(error);
        arrivata(mio, { kind: "assente", perche: "errore" });
      },
    );
  };

  const adesso = (): SessioneMotore | "apertura" | null => {
    if (stato === "apertura") return stato;
    if (stato === "finito" || stato.kind === "assente") return null;
    return stato.stato() === "aperta" ? stato : null;
  };

  const perdite = (): readonly DrawingLoss[] | null => {
    const sessione = intera(adesso());
    if (sessione === null) return null;
    // Le trovate di un'altra sessione si lasciano qui, una volta.
    if (trovate.sessione !== sessione) trovate = { sessione, voci: [] };
    if (elenco === null || elenco.sessione !== sessione || elenco.trovate !== trovate) {
      elenco = { sessione, trovate, voci: unaPerElemento([...sessione.losses, ...trovate.voci]) };
    }
    return elenco.voci;
  };

  apriOra();
  return {
    inViaggio,
    adesso,
    perdite,
    trovate(losses) {
      const prima = perdite();
      if (prima === null || losses.length === 0) return;
      const note = new Set(prima.map((loss) => loss.element));
      const nuove = unaPerElemento(losses.filter((loss) => !note.has(loss.element)));
      if (nuove.length === 0) return;
      trovate = { sessione: trovate.sessione, voci: [...trovate.voci, ...nuove] };
      avvisaAscolti();
    },
    assente() {
      if (stato === "apertura" || stato === "finito") return null;
      if (stato.kind === "assente") return stato;
      const sua = stato.stato();
      return sua === "aperta" || sua === "chiusa" ? null : sua;
    },
    riapri() {
      if (stato === "finito" || adesso() !== null) return;
      if (inVolo) {
        ancora = true;
        return;
      }
      lascia();
      apriOra();
    },
    quandoCambia(listener) {
      if (stato === "finito") return () => {};
      ascolti.add(listener);
      return () => {
        ascolti.delete(listener);
      };
    },
    spento() {
      if (stato === "finito") return;
      ancora = false;
      const prima = stato;
      if (prima !== "apertura" && prima.kind === "assente" && prima.perche === "spento") return;
      // L'apertura in volo, se c'è, è vecchia: il suo esito si chiude.
      giro++;
      lascia();
      // Prima di «spento»: chi ha il tracciato aperto lo lascia alla sessione,
      // e non lo dà per perso.
      if (prima !== "apertura" && prima.kind === "sessione") {
        prima.concludi().catch((error: unknown) => console.error(error));
      }
      cambia({ kind: "assente", perche: "spento" });
    },
    pronta(ms) {
      if (adesso() !== "apertura") return Promise.resolve(intera(adesso()));
      return new Promise((resolve) => {
        const fatto = (): void => {
          clearTimeout(timer);
          attese.delete(fatto);
          resolve(intera(adesso()));
        };
        const timer = setTimeout(() => {
          attese.delete(fatto);
          resolve(null);
        }, ms);
        attese.add(fatto);
      });
    },
    async chiudi() {
      if (stato === "finito") return;
      const prima = stato;
      giro++;
      ancora = false;
      lascia();
      cambia("finito");
      ascolti.clear();
      if (prima !== "apertura" && prima.kind === "sessione") await prima.chiudi();
    },
  };
}

/// Le parti trovate dagli esiti di `sessione`.
interface Trovate {
  readonly sessione: SessioneMotore | null;
  readonly voci: readonly DrawingLoss[];
}

/// `losses` con una parte sola per elemento: la prima.
function unaPerElemento(losses: readonly DrawingLoss[]): DrawingLoss[] {
  const visti = new Set<string>();
  return losses.filter((loss) => {
    if (visti.has(loss.element)) return false;
    visti.add(loss.element);
    return true;
  });
}

/// La sessione, se è aperta.
const intera = (stato: SessioneMotore | "apertura" | null): SessioneMotore | null => (stato === null || stato === "apertura" ? null : stato);
