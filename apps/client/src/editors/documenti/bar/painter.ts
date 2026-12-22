// «Copia formato»: prende l'aspetto del testo scelto e lo dà alla prossima
// scelta fatta nel documento, col mouse o con la tastiera, una volta sola. È
// il gesto che aveva l'editor ricco. Il pennello del motore
// (`edit.formatPainter`) sta nella sessione del documento, dove ogni comando
// di ogni riquadro lo consumerebbe: chi lo tiene in mano, e quando si dà, si
// decide qui. L'aspetto preso invece è uno per documento, quindi anche il
// pennello: prenderlo in un riquadro posa quello degli altri.
import { openLifetime } from "../../../ui/lifetime";
import type { Disposer, DxPartContext } from "../context";
import type { DocSelection } from "../engine/protocol";
import { MULTI_CLICK_MS } from "../geometry";
import { keyAction } from "../input/keys";
import { isCollapsed, sameSelection } from "../input/selection";

export interface PainterDeps {
  editable(): boolean;
  /** Un comando del vassoio: `false` se non è riuscito. */
  run(command: string, params?: Readonly<Record<string, unknown>>, extra?: { readonly stay?: boolean }): Promise<boolean>;
  /** Il pennello è cambiato: il pulsante si ridisegna. */
  changed(): void;
}

export interface Painter {
  armed(): boolean;
  /** Prende l'aspetto della scelta, o posa il pennello se è già in mano (o sta arrivando). */
  toggle(): void;
  readonly dispose: Disposer;
}

/** Come si posa il pennello di ogni documento, se un riquadro lo tiene. */
const inHand = new WeakMap<object, () => void>();

const MODIFIERS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock"]);
/** Il tasto sceglie del testo: il Maiusc con le frecce e i loro compagni, o Ctrl+A. */
const chooses = (event: KeyboardEvent): boolean => {
  const action = keyAction(event, false, 0);
  return action?.kind === "cmd" && (action.command === "select.all" || action.params?.["extend"] === true);
};

export function createPainter(ctx: DxPartContext, deps: PainterDeps): Painter {
  const life = openLifetime();
  const { root, stage, ime } = ctx.layers;
  const shared = ctx.doc.shared;
  let armed = false;
  /** L'aspetto chiesto al motore e non ancora arrivato: chi lo chiede di nuovo lo posa. */
  let taking = false;
  let take = 0;
  /** La scelta con la tastiera (o col Maiusc e il mouse) che si sta facendo, e com'era la selezione prima. */
  let choosing: { readonly before: DocSelection | null } | null = null;
  /** Il Maiusc è giù: lo dice ogni tasto e ogni passo del mouse, anche col pennello non ancora in mano. */
  let shift = false;
  /** Ogni gesto nuovo scarta quello di prima, anche in attesa. */
  let round = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const forget = (): void => {
    round += 1;
    choosing = null;
    clearTimeout(timer);
  };
  const drop = (): void => {
    forget();
    take += 1;
    taking = false;
    if (inHand.get(shared) === drop) inHand.delete(shared);
    if (!armed) return;
    armed = false;
    if (!life.closed) deps.changed();
  };
  /** Dà l'aspetto a `made`, se è ancora ciò che è scelto: nel frattempo può averla cambiata Trova, un commento, un altro riquadro. */
  const paint = (made: DocSelection | null): void => {
    if (!armed) return;
    if (!deps.editable()) {
      drop();
      return;
    }
    if (!made || isCollapsed(made) || !sameSelection(ctx.pane.selection(), made) || ctx.state.get().selectedObject !== null) return;
    drop();
    void deps.run("edit.pasteFormat");
  };
  /** La scelta con la tastiera è finita: si dà quando i suoi comandi sono tornati, se ha cambiato qualcosa. */
  const chosen = (): void => {
    if (!choosing) return;
    const { before } = choosing;
    forget();
    const mine = round;
    // Lo stato si legge dopo i comandi già in fila.
    void ctx.doc.state([]).then(
      () => {
        if (mine !== round) return;
        const now = ctx.pane.selection();
        if (!sameSelection(now, before)) paint(now);
      },
      () => {},
    );
  };

  // La scelta col mouse la dice chi la fa, quando anche l'ultimo passo è
  // tornato dal motore: una selezione messa da altri (Trova, i commenti, le
  // revisioni, Annulla) non passa di qui.
  life.add(ctx.bus.on("text:picked", ({ clicks }) => {
    if (!armed) return;
    forget();
    if (shift) {
      // Col Maiusc ancora giù la scelta si può allungare. Quello del rilascio non
      // basta: può essersi alzato mentre il motore rispondeva.
      choosing = { before: null };
      return;
    }
    const made = ctx.pane.selection();
    // Dopo la parola può venire il terzo clic, che prende il paragrafo.
    if (clicks > 1) timer = setTimeout(() => paint(made), MULTI_CLICK_MS);
    else paint(made);
  }));
  const track = (event: { readonly shiftKey: boolean }): void => void (shift = event.shiftKey);
  life.listen(stage, "pointerdown", (event) => {
    track(event);
    forget();
  }, { capture: true });
  life.listen(stage, "pointerup", track, { capture: true });
  life.listen(document, "keydown", track, { capture: true });
  // In cattura: Esc posa il pennello, prima che il documento lo prenda per sé.
  life.listen(root, "keydown", (event) => {
    if (!armed && !taking) return;
    if (event.key === "Escape" && ctx.keys.depth() === 0) {
      event.preventDefault();
      event.stopPropagation();
      drop();
      return;
    }
    if (MODIFIERS.has(event.key)) return;
    // `before` nullo è voluto (il mouse col Maiusc): qualunque scelta finale vale.
    const before = choosing ? choosing.before : ctx.pane.selection();
    forget();
    if (event.target !== ime || !chooses(event)) return;
    choosing = { before };
    // Ctrl+A è una scelta intera: basta che il campo del testo l'abbia mandata.
    if (!event.shiftKey) timer = setTimeout(chosen, 0);
  }, { capture: true });
  life.listen(document, "keyup", (event) => {
    track(event);
    if (!shift && event.key === "Shift") chosen();
  }, { capture: true });
  // Un Maiusc lasciato altrove non dà `keyup`: la scelta a metà non vale.
  life.listen(ime, "blur", forget);
  life.add(ctx.state.subscribe(() => {
    if ((armed || taking) && !deps.editable()) drop();
  }));
  // Riaperto (riletto da fuori, il motore ripartito), il motore non ha più l'aspetto preso.
  life.add(ctx.doc.subscribe((opened) => {
    if (opened) drop();
  }));
  life.add(drop);

  return {
    armed: () => armed,
    toggle() {
      if (armed || taking) {
        drop();
        return;
      }
      if (!deps.editable()) return;
      inHand.get(shared)?.();
      inHand.set(shared, drop);
      taking = true;
      const mine = take;
      void deps.run("edit.copyFormat", undefined, { stay: true }).then((copied) => {
        if (mine !== take) return;
        if (!copied || !deps.editable()) {
          drop();
          return;
        }
        taking = false;
        armed = true;
        deps.changed();
      });
    },
    dispose: () => life.close(),
  };
}
