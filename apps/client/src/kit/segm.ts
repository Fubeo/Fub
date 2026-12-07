// La scelta a segmenti della cornice (`createSegm`): un pozzetto `.segm`
// (`role="radiogroup"`) con i suoi pulsanti `role="radio"` e un foglietto
// `i.thumb` mosso da `createGlider`. È la trasposizione di `segm` del
// prototipo (`core.js` 95, `tokens.css` 96–102).
import { createGlider } from "../moto/glider";
import { SPRINGS } from "../moto/spring";
import { iconEl } from "../ui/icons";
import type { Lifetime } from "../ui/lifetime";
import { radioKeys } from "./form";

export interface SegmChoice {
  readonly value: string;
  readonly label: string;
  readonly icon?: string;
}

export interface SegmOptions {
  readonly label: string;
  readonly choices: readonly SegmChoice[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly lifetime: Lifetime;
}

export interface SegmHandle {
  readonly element: HTMLElement;
  value(): string;
  set(value: string, animate?: boolean): void;
}

export function createSegm(options: SegmOptions): SegmHandle {
  const element = document.createElement("div");
  element.className = "segm";
  element.setAttribute("role", "radiogroup");
  element.setAttribute("aria-label", options.label);

  const thumb = document.createElement("i");
  thumb.className = "thumb";
  thumb.setAttribute("aria-hidden", "true");
  element.append(thumb);

  const buttons = options.choices.map((choice) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "radio");
    button.dataset.v = choice.value;
    if (choice.icon) {
      const icon = iconEl(choice.icon);
      if (icon) button.append(icon);
      const span = document.createElement("span");
      span.textContent = choice.label;
      button.append(span);
    } else {
      button.textContent = choice.label;
    }
    element.append(button);
    return button;
  });

  // La molla `soft`, come il `glider` del simulatore (`core.js` 81, 98).
  const glider = createGlider(element, thumb, { spring: SPRINGS.soft, lifetime: options.lifetime });
  let current = options.value;

  const set = (nextValue: string, animate = true): void => {
    current = nextValue;
    const activeIndex = options.choices.findIndex((choice) => choice.value === current);
    buttons.forEach((button, index) => {
      const selected = index === activeIndex;
      button.setAttribute("aria-checked", String(selected));
      button.tabIndex = selected || (activeIndex === -1 && index === 0) ? 0 : -1;
    });
    const target = activeIndex >= 0 ? buttons[activeIndex]! : null;
    glider.to(target, { instant: !animate });
  };

  const choose = (index: number): void => {
    const choice = options.choices[index];
    if (!choice) return;
    const changed = choice.value !== current;
    if (changed) {
      set(choice.value, true);
      options.onChange(choice.value);
    }
    buttons[index]!.focus();
  };

  buttons.forEach((button, index) => {
    options.lifetime.listen(button, "click", () => choose(index));
  });
  radioKeys(buttons, choose, options.lifetime);
  set(options.value, false);

  return {
    element,
    value: () => current,
    set,
  };
}
