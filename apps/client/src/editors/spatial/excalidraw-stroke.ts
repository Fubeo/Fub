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
/// L'ultimo tratto che si sa scritto: quello a cui si torna se una scelta
/// non si scrive.
let confirmed: ExcalidrawStroke = "hand";
/// Cresce a ogni scelta: una lettura partita prima non riscrive `last`.
let version = 0;
/// Cresce a ogni lettura: vale solo la risposta dell'ultima partita.
let reads = 0;
/// Le scritture, una dopo l'altra: su disco resta l'ultima scelta. Mentre ce
/// n'è una in fila le letture non contano: direbbero un valore di passaggio.
let writes: Promise<unknown> = Promise.resolve();
let pending = 0;
/// Una lettura chiesta o arrivata mentre c'erano scritture in fila: si rifà
/// quando la fila si vuota, per non perdere un cambio fatto altrove.
let reread = false;

/// Un valore che non è un tratto conosciuto vale a mano, come quello di serie.
export function strokeOf(value: unknown): ExcalidrawStroke {
  return value === "clean" ? "clean" : "hand";
}

export function currentExcalidrawStroke(): ExcalidrawStroke {
  return last;
}

async function readStroke(): Promise<ExcalidrawStroke> {
  // Partita con scritture in fila, direbbe un valore di passaggio.
  if (pending > 0) {
    reread = true;
    return last;
  }
  const asked = version;
  const mine = ++reads;
  try {
    const entry = (await settings(DRAW_BUNDLE)).find((item) => item.spec.key === EXCALIDRAW_STROKE_KEY);
    // Superata da una scelta o arrivata con scritture in fila: si rilegge,
    // ora o quando la fila si vuota.
    if (entry && (asked !== version || pending > 0)) {
      if (pending > 0) reread = true;
      else if (mine === reads) void readStroke();
    }
    if (entry && asked === version && mine === reads && pending === 0) {
      const read = strokeOf(entry.value);
      confirmed = read;
      // Vale per tutti i disegni aperti, non solo per chi ha chiesto: le
      // letture partite insieme da più disegni tengono solo l'ultima.
      if (read !== last) {
        last = read;
        for (const watcher of [...watchers]) watcher(read);
      }
    }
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
  // Ogni disegno riceve un tratto una volta sola, anche se gli arriva sia
  // dalla sua lettura sia da quella di un altro disegno.
  let given: ExcalidrawStroke | null = null;
  const give = (stroke: ExcalidrawStroke): void => {
    if (stopped || stroke === given) return;
    given = stroke;
    apply(stroke);
  };
  const read = (): void => {
    const ticket = ++generation;
    void readStroke().then((stroke) => {
      // Una lettura superata torna un valore vecchio: vale solo se è ancora
      // quello di adesso.
      if (ticket === generation && stroke === last) give(stroke);
    });
  };
  watchers.add(give);
  const stop = onEvent("setting_changed", (event) => {
    if (event.key === EXCALIDRAW_STROKE_KEY) read();
  });
  read();
  return () => {
    stopped = true;
    watchers.delete(give);
    stop();
  };
}

/// Sceglie il tratto dal riquadro dello zoom: i disegni aperti lo prendono
/// subito; le scritture vanno in fila, e una che non riesce lo dice. Se nel
/// frattempo non se n'è scelto un altro, il tratto torna l'ultimo scritto.
export function saveExcalidrawStroke(stroke: ExcalidrawStroke): void {
  if (stroke === last) return;
  const mine = ++version;
  last = stroke;
  for (const watcher of [...watchers]) watcher(stroke);
  pending++;
  writes = writes
    .then(() => api.setSetting(EXCALIDRAW_STROKE_KEY, stroke))
    .then(
      () => {
        confirmed = stroke;
      },
      (error: unknown) => {
        notify(t("exv.stroke.save_failed", { reason: errorText(error) }), "guasto");
        if (mine !== version) return;
        last = confirmed;
        for (const watcher of [...watchers]) watcher(confirmed);
      },
    )
    .finally(() => {
      pending--;
      if (pending === 0 && reread) {
        reread = false;
        void readStroke();
      }
    });
}
