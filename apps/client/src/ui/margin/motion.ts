// Le corse del margine su altezza, larghezza e colore (`spring` e `tween` del
// prototipo, `core.js`). `moto/animate.ts` muove solo posa e opacità: qui le
// stesse molle e lo stesso motore portano fotogrammi chiave che cambiano la
// disposizione, perché gli altri riquadri devono andare dietro a chi cresce.
//
// Come là, lo stato è già quello finale e una corsa mostra la differenza: non
// scrive stili in linea, e finita o fermata non lascia niente sull'elemento.
import { motionDriver, type DriverRun } from "../../moto/driver";
import { motionLevel } from "../../moto/level";
import { sampleSpring, springFor } from "../../moto/spring";
import type { Lifetime } from "../lifetime";

export interface SpringOptions {
  /// Da dove parte il valore che va a 1; di serie 0.
  readonly from?: number;
  /// L'elemento entra o esce: cambia la molla del livello «calmo».
  readonly presence?: boolean;
  /// Una volta, comunque finisca; `natural` se è arrivata in fondo.
  readonly onEnd?: (natural: boolean) => void;
}

export interface MarginRuns {
  /// Muove `el` con la molla Morbido: `pose` dà il fotogramma chiave al valore
  /// `k`, che va a 1 e può passarlo di poco. Una corsa per elemento: la nuova
  /// ferma la vecchia.
  spring(el: Element, pose: (k: number) => Keyframe, options?: SpringOptions): void;
  /// Una corsa a tempo, con la curva del prototipo. `onEnd` come in `spring`.
  tween(el: Element, frames: Keyframe[], ms: number, onEnd?: (natural: boolean) => void): void;
  /// Gli elementi in corsa.
  moving(): Element[];
  /// Ferma la corsa di `el`: torna subito al suo CSS.
  stop(el: Element): void;
  /// Ferma tutto: la disposizione è quella a riposo, e si può misurare.
  settle(): void;
}

/// La curva di serie di `tween` nel prototipo (`ease` del CSS).
export const EASE = "cubic-bezier(0.25, 0.1, 0.25, 1)";

/// Falso col moto ridotto, e dove il motore non mostra niente.
export function canMove(): boolean {
  return motionLevel() !== "reduced" && !motionDriver().instant;
}

interface Run {
  handle: DriverRun | null;
  readonly onEnd: ((natural: boolean) => void) | undefined;
}

/// `onStill` si chiama quando l'ultima corsa arriva in fondo da sé; non quando
/// si ferma: chi ferma sta per cambiare la disposizione, e misura da sé.
export function openRuns(lifetime: Lifetime, onStill?: () => void): MarginRuns {
  const runs = new Map<Element, Run>();

  const end = (el: Element, run: Run, natural: boolean): void => {
    if (runs.get(el) !== run) return;
    runs.delete(el);
    if (!natural) run.handle?.cancel();
    run.onEnd?.(natural);
    if (natural && runs.size === 0) onStill?.();
  };
  const stop = (el: Element): void => {
    const run = runs.get(el);
    if (run) end(el, run, false);
  };
  const settle = (): void => {
    for (const el of [...runs.keys()]) stop(el);
  };
  const play = (
    el: Element,
    frames: Keyframe[],
    duration: number,
    easing: string,
    onEnd?: (natural: boolean) => void,
  ): void => {
    stop(el);
    if (!canMove() || lifetime.closed) {
      onEnd?.(false);
      return;
    }
    const run: Run = { handle: null, onEnd };
    runs.set(el, run);
    run.handle = motionDriver().play(el, frames, { duration, delay: 0, easing }, () => end(el, run, true));
  };
  lifetime.add(settle);

  return {
    spring(el, pose, { from = 0, presence = false, onEnd } = {}) {
      const { values, duration } = sampleSpring(springFor("soft", motionLevel() === "calm", presence), { from, to: 1 });
      play(el, values.map(pose), duration, "linear", onEnd);
    },
    tween(el, frames, ms, onEnd) {
      play(el, frames, ms, EASE, onEnd);
    },
    moving: () => [...runs.keys()],
    stop,
    settle,
  };
}
