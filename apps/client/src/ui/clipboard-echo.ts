// **Un tasto, una copia.** In WebKitGTK una sola pressione di Ctrl+C o Ctrl+X
// manda due eventi `copy` o `cut` quando il primo è stato preso da chi disegna
// (`preventDefault`): il secondo arriva da 1 a 70 ms dopo, senza un altro tasto
// in mezzo. Preso anche quello, Taglia su una riga della nota ne portava via
// due, e le copie che scrivono da sé negli appunti si fermavano a vicenda con
// un avviso falso.
//
// Qui il secondo si ferma prima che qualcuno lo senta. Un evento di copia preso
// riscrive gli appunti anche se non porta niente: l'eco rimette ciò che il
// primo aveva scritto, o resta non preso se il primo scrive da sé più tardi.
import type { Lifetime } from "./lifetime";

/// Entro quanto un secondo evento può essere l'eco del primo. È largo: a
/// distinguere due gesti veri è il tasto o il clic in mezzo, non il tempo.
const ECHO_MS = 500;

interface Heard {
  readonly event: ClipboardEvent;
  readonly at: number;
  readonly written: Map<string, string>;
}

/// Ascolta gli eventi di copia di `target` prima di tutti gli altri.
export function dropClipboardEchoes(lifetime: Lifetime, target: Window = window): void {
  let last: Heard | null = null;
  // Un gesto nuovo: la copia che segue è sua.
  const gesture = (): void => {
    last = null;
  };
  const heard = (event: ClipboardEvent): void => {
    const at = performance.now();
    if (last && last.event.type === event.type && at - last.at < ECHO_MS && last.event.defaultPrevented) {
      event.stopImmediatePropagation();
      if (last.written.size === 0) return;
      event.preventDefault();
      for (const [type, value] of last.written) event.clipboardData?.setData(type, value);
      return;
    }
    const written = new Map<string, string>();
    last = { event, at, written };
    const data = event.clipboardData;
    if (!data) return;
    // Ciò che si scrive si annota mentre si scrive: dopo l'evento non si legge
    // più, e non tutti lasciano salire l'evento fin qui.
    const write = data.setData.bind(data);
    data.setData = (type, value) => {
      written.set(type, value);
      write(type, value);
    };
  };
  lifetime.listen(target, "keydown", gesture, { capture: true });
  lifetime.listen(target, "pointerdown", gesture, { capture: true });
  lifetime.listen(target, "copy", heard, { capture: true });
  lifetime.listen(target, "cut", heard, { capture: true });
}
