// La fila di chi cambia vault: aprire, riaprire, chiudere, passare alla demo.
//
// Uno alla volta, nell'ordine in cui sono stati chiesti: due giri che si
// intrecciano lascerebbero nell'host un vault e nella finestra un altro. Una
// **scelta** (aprire, chiudere, la demo) supera le scelte più vecchie, e non
// aspetta per sempre quella in corso: un disco di rete caduto può non
// rispondere mai, e chi ha scelto altro non deve restare fermo con lui.

/// Quanto una scelta aspetta il giro in corso, contato da quando la si fa.
export const CHOICE_PATIENCE_MS = 10_000;

/// Il posto in fila di chi cambia vault.
export interface Turn {
  /// Il vault che il giro apre o chiude, per nominarlo a chi aspetta.
  readonly vault: string;
  /// Chi è venuto dopo ha smesso di aspettare questo giro: se risponde ancora,
  /// non tocca più la finestra.
  dropped: boolean;
  /// La radice che il giro sta chiedendo all'host.
  entering?: string;
  /// La radice che l'host ha aperto per questo giro.
  opened?: string;
  /// Una scelta più nuova è già in fila.
  superseded(): boolean;
}

export interface TurnQueueHooks {
  /// Una scelta ha smesso di aspettare `turn`: arriva prima che parta.
  dropped(turn: Turn): void;
  /// Un giro abbandonato ha finito, bene o male: adesso si può rimediare a ciò
  /// che ha lasciato nell'host. Gira in fila, come gli altri.
  late(turn: Turn): Promise<void>;
}

export interface TurnQueue {
  /// Mette in fila una scelta. `overtaken` è la risposta se la si abbandona.
  choose<T>(vault: string, overtaken: T, job: (turn: Turn) => Promise<T>): Promise<T>;
  /// Mette in fila un giro che non è una scelta: non ne supera nessuna, e
  /// aspetta il suo turno senza limite.
  follow(vault: string, job: (turn: Turn) => Promise<void>): Promise<void>;
}

export function createTurnQueue(hooks: TurnQueueHooks): TurnQueue {
  let choices = 0;
  let running: { drop(): void } | null = null;
  const waiting: (() => void)[] = [];

  const next = (): void => {
    running = null;
    waiting.shift()?.();
  };

  function ask<T>(vault: string, overtaken: T, isChoice: boolean, job: (turn: Turn) => Promise<T>): Promise<T> {
    const mine = isChoice ? ++choices : null;
    const turn: Turn = { vault, dropped: false, superseded: () => mine !== null && mine !== choices };
    return new Promise<T>((resolve, reject) => {
      let patience: ReturnType<typeof setTimeout> | undefined;
      const start = (): void => {
        clearTimeout(patience);
        running = {
          drop: () => {
            turn.dropped = true;
            hooks.dropped(turn);
            resolve(overtaken);
            next();
          },
        };
        const ended = (): void => {
          if (turn.dropped) void follow(turn.entering ?? vault, () => hooks.late(turn)).catch((error: unknown) => console.error(error));
          else next();
        };
        // Chi ha chiesto lo sa prima che parta il prossimo.
        job(turn).then(resolve, reject).then(ended);
      };
      // Senza nessuno davanti si parte subito, col fuoco ancora dov'era chi
      // l'ha chiesto.
      if (!running) {
        start();
        return;
      }
      waiting.push(start);
      if (!isChoice) return;
      patience = setTimeout(() => {
        // Una scelta più nuova ha il suo tempo; questa non partirebbe comunque.
        const at = waiting.indexOf(start);
        if (at < 0 || turn.superseded()) return;
        waiting.splice(at, 1);
        waiting.unshift(start);
        running?.drop();
      }, CHOICE_PATIENCE_MS);
    });
  }

  const follow = (vault: string, job: (turn: Turn) => Promise<void>): Promise<void> => ask(vault, undefined, false, job);
  return { choose: (vault, overtaken, job) => ask(vault, overtaken, true, job), follow };
}
