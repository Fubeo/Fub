// «Copia formato»: prende l'aspetto del testo scelto e lo dà alla prossima
// scelta finita, del mouse o della tastiera, una volta sola. È il gesto che
// aveva l'editor ricco; il motore ha un pennello suo (`edit.formatPainter`),
// ma sta nella sessione del documento, che i riquadri si dividono: il pennello
// in mano è di un riquadro solo, e sta qui.
import { openLifetime } from "../../../ui/lifetime";
import type { Disposer, DxPartContext } from "../context";
import type { DocSelection } from "../engine/protocol";
import { isCollapsed } from "../input/selection";

/** L'ultimo passo del trascinamento torna dal motore dopo il rilascio: la scelta è finita quando sta ferma. */
const SETTLED_MS = 120;

export interface PainterDeps {
  editable(): boolean;
  /** Un comando del vassoio: `false` se non è riuscito. */
  run(command: string, params?: Readonly<Record<string, unknown>>, extra?: { readonly stay?: boolean }): Promise<boolean>;
  /** Il pennello è cambiato: il pulsante si ridisegna. */
  changed(): void;
}

export interface Painter {
  armed(): boolean;
  /** Prende l'aspetto della scelta, o posa il pennello se è già in mano. */
  toggle(): void;
  readonly dispose: Disposer;
}

const same = (a: DocSelection | null, b: DocSelection | null): boolean => JSON.stringify(a) === JSON.stringify(b);

export function createPainter(ctx: DxPartContext, deps: PainterDeps): Painter {
  const life = openLifetime();
  const { root, stage } = ctx.layers;
  let armed = false;
  let from: DocSelection | null = null;
  let pressed = false;
  let shift = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const drop = (): void => {
    clearTimeout(timer);
    if (!armed) return;
    armed = false;
    from = null;
    deps.changed();
  };
  const paint = (): void => {
    if (!armed || pressed || shift) return;
    if (!deps.editable()) {
      drop();
      return;
    }
    const now = ctx.pane.selection();
    if (!now || isCollapsed(now) || same(now, from) || ctx.state.get().selectedObject !== null) return;
    drop();
    void deps.run("edit.pasteFormat");
  };
  const settle = (): void => {
    clearTimeout(timer);
    if (armed) timer = setTimeout(paint, SETTLED_MS);
  };

  life.listen(stage, "pointerdown", () => {
    pressed = true;
  });
  // Il rilascio può cadere fuori dalla carta.
  for (const type of ["pointerup", "pointercancel"] as const) {
    life.listen(document, type, () => {
      pressed = false;
      settle();
    });
  }
  // In cattura: Esc posa il pennello, prima che il documento lo prenda per sé.
  life.listen(root, "keydown", (event) => {
    shift = event.shiftKey;
    if (!armed || event.key !== "Escape" || ctx.keys.depth() > 0) return;
    event.preventDefault();
    event.stopPropagation();
    drop();
  }, { capture: true });
  life.listen(document, "keyup", (event) => {
    if (shift === event.shiftKey) return;
    shift = event.shiftKey;
    settle();
  });
  life.add(ctx.pane.subscribe(settle));
  life.add(ctx.state.subscribe(() => {
    if (armed && !deps.editable()) drop();
  }));
  life.add(() => clearTimeout(timer));

  return {
    armed: () => armed,
    toggle() {
      if (armed) {
        drop();
        return;
      }
      if (!deps.editable()) return;
      void deps.run("edit.copyFormat", undefined, { stay: true }).then((copied) => {
        if (!copied || life.closed || !deps.editable()) return;
        armed = true;
        from = ctx.pane.selection();
        deps.changed();
      });
    },
    dispose: () => life.close(),
  };
}
