// Interruttore `.tog` del documento (`PLAN.md` T11).
import type { Lifetime } from "../../../ui/lifetime";

export interface DocToggleOptions {
  readonly label: string;
  readonly checked: boolean;
  readonly dataAttr?: string;
  readonly onChange: (checked: boolean) => void;
  readonly lifetime: Lifetime;
}

export interface DocToggleHandle {
  readonly element: HTMLElement;
  readonly button: HTMLButtonElement;
  checked(): boolean;
  set(next: boolean): void;
}

export function createDocToggle(opts: DocToggleOptions): DocToggleHandle {
  const doc = document;
  let value = opts.checked;

  const row = doc.createElement("label");
  row.className = "dx-tog-row";

  const text = doc.createElement("span");
  text.textContent = opts.label;

  const button = doc.createElement("button");
  button.type = "button";
  button.className = "tog";
  button.setAttribute("role", "switch");
  button.setAttribute("aria-checked", String(value));
  button.setAttribute("aria-label", opts.label);
  if (opts.dataAttr) button.setAttribute(opts.dataAttr, String(value));

  const set = (next: boolean): void => {
    value = next;
    button.setAttribute("aria-checked", String(value));
    if (opts.dataAttr) button.setAttribute(opts.dataAttr, String(value));
  };

  opts.lifetime.listen(button, "click", () => {
    set(!value);
    opts.onChange(value);
  });

  row.append(text, button);
  return {
    element: row,
    button,
    checked: () => value,
    set,
  };
}
