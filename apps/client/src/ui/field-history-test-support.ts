import { openLifetime } from "./lifetime";

/// Preme Ctrl+Z e poi Ctrl+Maiusc+Z in `field` e dice che cosa ne è stato: i
/// passi chiesti alla pila del campo, i tasti consumati, quanti sono arrivati
/// al documento. happy-dom non ha `execCommand`: qui risponde come un browser
/// che ha un passo da fare.
export function pressFieldHistory(field: Element): { steps: string[]; prevented: boolean[]; reached: number } {
  const steps: string[] = [];
  const before = Object.getOwnPropertyDescriptor(document, "execCommand");
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    value: (command: string) => {
      steps.push(command);
      return true;
    },
  });
  let reached = 0;
  const life = openLifetime();
  life.listen(document, "keydown", () => { reached += 1; });
  try {
    const prevented = [{ key: "z" }, { key: "Z", shiftKey: true }].map((init) => {
      const event = new KeyboardEvent("keydown", { ...init, code: "KeyZ", ctrlKey: true, bubbles: true, cancelable: true });
      field.dispatchEvent(event);
      return event.defaultPrevented;
    });
    return { steps, prevented, reached };
  } finally {
    life.close();
    if (before) Object.defineProperty(document, "execCommand", before);
    else Reflect.deleteProperty(document, "execCommand");
  }
}

/// Ciò che fa un campo che ferma i suoi tasti e muove da sé la sua pila.
export const KEPT_HISTORY = { steps: ["undo", "redo"], prevented: [true, true], reached: 0 };
