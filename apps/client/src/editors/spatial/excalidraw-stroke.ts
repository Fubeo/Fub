// Il tratto dei disegni di Excalidraw (`draw.excalidraw-stroke`): a mano come
// li disegna Excalidraw, o pulito come il resto di Fub. Nel simulatore è
// `ob.exstyle` (`obs-excalidraw.js:106`, `obs-exv.js:216`): cambia solo come
// si guarda il disegno, il file non si tocca. L'impostazione è di `fub.draw`
// (`crates/fub-features/src/draw.rs`, `DRAW_EXCALIDRAW_STROKE_KEY`), e vale per
// questa macchina.

import { errorText } from "../../host/errors";
import { api } from "../../host/ipc";
import { settings } from "../../host/query";
import { t } from "../../i18n/strings";
import { onEvent } from "../../state/kernel";
import { notify } from "../../ui/notify";

export const EXCALIDRAW_STROKE_KEY = "draw.excalidraw-stroke";
export const EXCALIDRAW_STROKES = ["hand", "clean"] as const;
export type ExcalidrawStroke = (typeof EXCALIDRAW_STROKES)[number];

const DRAW_BUNDLE = "fub.draw";
const watchers = new Set<(stroke: ExcalidrawStroke) => void>();
/// L'ultimo tratto letto o scelto: a mano finché non si sa altro.
let last: ExcalidrawStroke = "hand";
/// Cresce a ogni scelta: una lettura partita prima non riscrive `last`.
let version = 0;
/// Le scritture, una dopo l'altra: su disco resta l'ultima scelta.
let writes: Promise<unknown> = Promise.resolve();

/// Un valore che non è un tratto conosciuto vale a mano, come quello di serie.
export function strokeOf(value: unknown): ExcalidrawStroke {
  return value === "clean" ? "clean" : "hand";
}

export function currentExcalidrawStroke(): ExcalidrawStroke {
  return last;
}

async function readStroke(): Promise<ExcalidrawStroke> {
  const asked = version;
  try {
    const entry = (await settings(DRAW_BUNDLE)).find((item) => item.spec.key === EXCALIDRAW_STROKE_KEY);
    if (entry && asked === version) last = strokeOf(entry.value);
  } catch {
    // Senza le impostazioni vale l'ultimo tratto.
  }
  return last;
}

/// Dà il tratto ad `apply` adesso e a ogni suo cambio, anche da un'altra
/// finestra o dalle Impostazioni; una lettura superata da una più recente non
/// arriva. Torna la funzione che smette.
export function watchExcalidrawStroke(apply: (stroke: ExcalidrawStroke) => void): () => void {
  let generation = 0;
  let stopped = false;
  const read = (): void => {
    const ticket = ++generation;
    void readStroke().then((stroke) => {
      if (!stopped && ticket === generation) apply(stroke);
    });
  };
  watchers.add(apply);
  const stop = onEvent("setting_changed", (event) => {
    if (event.key === EXCALIDRAW_STROKE_KEY) read();
  });
  read();
  return () => {
    stopped = true;
    watchers.delete(apply);
    stop();
  };
}

/// Sceglie il tratto dal riquadro dello zoom: i disegni aperti lo prendono
/// subito; le scritture vanno in fila, e una che non riesce lo dice. Se nel
/// frattempo non se n'è scelto un altro, il tratto torna quello scritto
/// davvero, riletto dalle impostazioni.
export function saveExcalidrawStroke(stroke: ExcalidrawStroke): void {
  if (stroke === last) return;
  const mine = ++version;
  last = stroke;
  for (const watcher of [...watchers]) watcher(stroke);
  writes = writes
    .then(() => api.setSetting(EXCALIDRAW_STROKE_KEY, stroke))
    .catch(async (error: unknown) => {
      notify(t("exv.stroke.save_failed", { reason: errorText(error) }), "guasto");
      if (mine !== version) return;
      const actual = await readStroke();
      if (mine !== version) return;
      for (const watcher of [...watchers]) watcher(actual);
    });
}
