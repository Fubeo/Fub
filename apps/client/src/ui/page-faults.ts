// I guasti della pagina che nessuno ha raccolto: un'eccezione (`error` sulla
// finestra) o una promessa rifiutata (`unhandledrejection`). In un'app
// impacchettata la console della webview non si apre: senza questo, il giorno
// che un pannello resta vuoto nessuno sa perché.
//
// - Ogni guasto va al log di questa macchina (`api.logClientFault`): le regole
//   vere (l'interruttore `log.client-errors`, i tetti, il conto al minuto)
//   stanno nell'host, che della pagina non si fida. Qui c'è solo un freno, che
//   non lascia un errore in un ciclo di fotogrammi mandare una chiamata a
//   fotogramma.
// - Un rifiuto si dice anche a chi usa Fub, con un avviso, come prima; un'eccezione no:
//   molte non cambiano niente di ciò che si vede, e un avviso per ciascuna
//   sarebbe rumore.
// - La consegna che fallisce si tace: un rifiuto della consegna sarebbe un
//   altro guasto da consegnare.
import type { ClientFault } from "../host/ipc";
import { errorText } from "../host/errors";
import type { Lifetime } from "./lifetime";

/// Quanti guasti la pagina manda al più in un minuto: l'host ne scrive meno,
/// questo è solo il freno delle chiamate.
export const PAGE_FAULTS_PER_MINUTE = 30;
/// Lo stesso guasto entro questo tempo non si rimanda.
export const PAGE_FAULT_REPEAT_MS = 2_000;
const MINUTE_MS = 60_000;

export interface PageFaultOptions {
  /// Consegna il guasto al log della macchina.
  readonly send: (fault: ClientFault) => Promise<unknown>;
  /// Dice a chi usa Fub che un rifiuto non è stato raccolto.
  readonly tell: (reason: string) => void;
  readonly now?: () => number;
}

/// Il messaggio che il browser manda quando un `ResizeObserver` non riesce a
/// consegnare tutto in un fotogramma: per le specifiche non è un guasto.
const BENIGN = /^ResizeObserver loop/;

/// Il guasto di un rifiuto: il testo, e la pila se è un `Error`.
export function faultOfRejection(reason: unknown): ClientFault {
  return {
    kind: "rejection",
    message: errorText(reason),
    source: null,
    stack: reason instanceof Error ? (reason.stack ?? null) : null,
  };
}

/// Il guasto di un'eccezione: il testo, dove è nata e la pila.
export function faultOfError(event: ErrorEvent): ClientFault {
  const error: unknown = event.error;
  return {
    kind: "error",
    message: event.message || errorText(error),
    source: event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : null,
    stack: error instanceof Error ? (error.stack ?? null) : null,
  };
}

export function listenForPageFaults(lifetime: Lifetime, options: PageFaultOptions): void {
  const now = options.now ?? (() => Date.now());
  let since = 0;
  let sent = 0;
  let last: { key: string; at: number } | null = null;

  const deliver = (fault: ClientFault): void => {
    const at = now();
    const key = `${fault.kind}\n${fault.message}`;
    if (last !== null && last.key === key && at - last.at < PAGE_FAULT_REPEAT_MS) return;
    if (at - since >= MINUTE_MS) {
      since = at;
      sent = 0;
    }
    if (sent >= PAGE_FAULTS_PER_MINUTE) return;
    sent += 1;
    last = { key, at };
    try {
      void options.send(fault).catch(() => undefined);
    } catch {
      // Una consegna che non parte nemmeno si tace come una che fallisce.
    }
  };

  lifetime.listen(window, "unhandledrejection", (event: PromiseRejectionEvent) => {
    options.tell(errorText(event.reason));
    deliver(faultOfRejection(event.reason));
  });
  lifetime.listen(window, "error", (event: Event) => {
    // Un `error` che non è un `ErrorEvent` (un'immagine che non si carica,
    // se mai risalisse fin qui) non è un guasto del codice.
    if (!(event instanceof ErrorEvent) || BENIGN.test(event.message)) return;
    deliver(faultOfError(event));
  });
}
