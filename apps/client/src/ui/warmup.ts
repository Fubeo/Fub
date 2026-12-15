// Il lavoro che si fa prima che serva, quando l'utente non sta facendo niente.
//
// Certe prime volte costano più delle altre per ragioni che non sono di chi
// apre la cosa: la WebView compila le sue procedure di disegno al primo canvas
// che le usa, un carattere caricato tardi ricalcola lo stile della pagina. Chi
// ha una prima volta cara le registra qui un compito (`register`), e la shell,
// a consegna finita, fa partire la coda (`start`).
//
// Le regole:
//
// - **Mai sopra un gesto.** Il primo compito aspetta `startMs` dalla partenza,
//   e ogni passo aspetta che puntatore, tastiera e rotella stiano fermi da
//   `quietMs`; poi un fotogramma, così il passo ha davanti un fotogramma
//   intero e non ruba quello di un'animazione. Un compito con più passi pesanti
//   chiama `next()` prima di ognuno: fra un passo e l'altro torna il silenzio.
// - **Uno alla volta**, nell'ordine in cui sono stati registrati. Un compito
//   registrato a coda partita si mette in fondo.
// - **È un suggerimento.** Un errore non si dice a nessuno e non ferma i
//   compiti dopo: senza riscaldamento la prima volta costa come prima.
// - **Ha un padrone.** Lo smontaggio di `register` toglie il compito che non è
//   partito e ferma quello partito al suo prossimo `next()`; chiudere la vita
//   data a `start` ferma la coda allo stesso modo.
// - **Si può chiedere se ha finito** (`pending`): chi deve guardare la pagina
//   senza lavoro a riposo in sospeso (il banco del moto, che confronta due
//   scatti al pixel) aspetta che non ci sia più niente in coda né in corso.
// - **Si può far correre** (`hurry`): chi ha bisogno della pagina già scaldata
//   e non ha nessuno davanti da non disturbare (il banco, che ricarica la
//   pagina a ogni scena) fa il lavoro rimasto subito, senza il ritardo della
//   partenza né il silenzio fra i passi.
import type { Lifetime, Teardown } from "./lifetime";

/// Un compito di riscaldamento. `next()` si risolve quando si può fare il
/// passo dopo, e rifiuta quando il compito non deve più continuare.
export type WarmTask = (next: () => Promise<void>) => Promise<void> | void;

export interface WarmupOptions {
  /// Quanto aspettare dalla partenza prima del primo compito.
  readonly startMs?: number;
  /// Quanto devono stare fermi puntatore, tastiera e rotella prima di un passo.
  readonly quietMs?: number;
  /// Per i test: il fotogramma (predefinito `requestAnimationFrame`).
  readonly frame?: (run: () => void) => void;
  /// Per i test: l'orologio (predefinito `performance.now`).
  readonly now?: () => number;
}

/// Dopo la consegna l'app ha ancora l'ultima entrata delle regioni e i primi
/// dati del vault in arrivo: due secondi la lasciano finire.
export const WARM_START_MS = 2000;
/// Una pausa più lunga di quella fra due tasti o due movimenti del mouse di chi
/// sta lavorando.
export const WARM_QUIET_MS = 600;

const INPUT = ["pointerdown", "pointermove", "keydown", "wheel"] as const;

/// Il rifiuto di `next()` quando il compito deve smettere.
class Stopped extends Error {}

export interface Warmups {
  register(task: WarmTask): Teardown;
  start(lifetime: Lifetime, options?: WarmupOptions): void;
  /// Se la coda partita ha ancora lavoro davanti: un compito in corso o uno
  /// che aspetta il suo turno (anche prima che scada `startMs`). Senza una
  /// vita aperta data a `start` non gira niente, e non c'è niente in sospeso.
  pending(): boolean;
  /// Da qui in poi la coda non aspetta più: né il ritardo della partenza né
  /// il silenzio prima di un passo (resta il fotogramma). Vale anche per una
  /// coda fatta partire dopo, o ripartita con un'altra vita.
  hurry(): void;
}

export function createWarmups(): Warmups {
  interface Entry {
    readonly task: WarmTask;
    removed: boolean;
  }
  const queue: Entry[] = [];
  let kick: (() => void) | null = null;
  /// Il lavoro della partenza in carica: `null` senza una vita aperta.
  let busy: (() => boolean) | null = null;
  /// Toglie le attese della partenza in carica (`hurry`).
  let wake: (() => void) | null = null;
  let hurried = false;

  return {
    register(task) {
      const entry: Entry = { task, removed: false };
      queue.push(entry);
      kick?.();
      return () => {
        entry.removed = true;
        const index = queue.indexOf(entry);
        if (index >= 0) queue.splice(index, 1);
      };
    },
    start(lifetime, options = {}) {
      if (kick !== null || lifetime.closed) return;
      const startMs = options.startMs ?? WARM_START_MS;
      const quietMs = options.quietMs ?? WARM_QUIET_MS;
      let pendingFrame: number | null = null;
      const frame =
        options.frame ??
        ((run: () => void) => {
          pendingFrame = requestAnimationFrame(() => {
            pendingFrame = null;
            run();
          });
        });
      const now = options.now ?? (() => performance.now());
      let lastInput = now();
      for (const type of INPUT) {
        lifetime.listen(window, type, () => (lastInput = now()), { capture: true, passive: true });
      }
      const timers = new Set<ReturnType<typeof setTimeout>>();
      const later = (run: () => void, ms: number): ReturnType<typeof setTimeout> => {
        const timer = setTimeout(() => {
          timers.delete(timer);
          run();
        }, ms);
        timers.add(timer);
        return timer;
      };
      const cancel = (timer: ReturnType<typeof setTimeout>): void => {
        clearTimeout(timer);
        timers.delete(timer);
      };
      lifetime.add(() => {
        for (const timer of timers) clearTimeout(timer);
        timers.clear();
        if (pendingFrame !== null) cancelAnimationFrame(pendingFrame);
        pendingFrame = null;
      });

      /// Si risolve dopo `quietMs` senza ingressi e un fotogramma; non si
      /// risolve più a vita chiusa (la coda resta ferma lì, senza timer).
      /// Il silenzio che un passo sta aspettando: `hurry` lo interrompe.
      let silence: { timer: ReturnType<typeof setTimeout>; check: () => void } | null = null;
      const quiet = (): Promise<void> =>
        new Promise((resolve) => {
          const check = (): void => {
            silence = null;
            if (lifetime.closed) return;
            const wait = hurried ? 0 : lastInput + quietMs - now();
            if (wait > 0) silence = { timer: later(check, wait), check };
            else frame(() => later(() => (lifetime.closed ? undefined : resolve()), 0));
          };
          check();
        });

      let running = false;
      let started = false;
      const run = async (): Promise<void> => {
        if (running || !started) return;
        running = true;
        try {
          while (!lifetime.closed && queue.length > 0) {
            const entry = queue.shift()!;
            const next = async (): Promise<void> => {
              await quiet();
              if (entry.removed || lifetime.closed) throw new Stopped();
            };
            try {
              await entry.task(next);
            } catch {
              // Un suggerimento: senza riscaldamento la prima volta costa
              // come prima, e i compiti dopo partono lo stesso.
            }
          }
        } finally {
          running = false;
        }
      };
      const begin = (): void => {
        started = true;
        void run();
      };
      const startTimer = later(begin, hurried ? 0 : startMs);
      const ownKick = (): void => void run();
      const ownBusy = (): boolean => running || queue.length > 0;
      const ownWake = (): void => {
        if (lifetime.closed) return;
        if (!started) {
          cancel(startTimer);
          begin();
        }
        if (silence !== null) {
          const { timer, check } = silence;
          cancel(timer);
          check();
        }
      };
      kick = ownKick;
      busy = ownBusy;
      wake = ownWake;
      // A vita chiusa la coda si può far ripartire con un'altra vita (una
      // shell rimontata): i compiti non ancora partiti aspettano lì.
      lifetime.add(() => {
        if (kick === ownKick) kick = null;
        if (busy === ownBusy) busy = null;
        if (wake === ownWake) wake = null;
      });
    },
    pending() {
      return busy?.() ?? false;
    },
    hurry() {
      hurried = true;
      wake?.();
    },
  };
}

/// La coda dell'app: i compiti si registrano dove nasce la prima volta cara,
/// la shell la fa partire a consegna finita.
export const warmups: Warmups = createWarmups();
