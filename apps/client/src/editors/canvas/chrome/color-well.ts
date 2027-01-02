// Il pozzo del colore dell'ispettore della lavagna: il pallino col nome, e il
// riquadro coi colori della lavagna, quelli delle note e «Altro…».

import { t } from "../../../i18n/strings";
import { identifier } from "../../../ui/a11y";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { createColorPicker, openPopover, type PopoverHandle } from "../../../kit";
import { colorChoiceOf, colorLook, colorMenuLabel, colorName, colorValueOf, NOTE_COLORS, writeColor, type CanvasColorChoice } from "../colors";
import { pickerText } from "../pen-menu";

/** Il valore del pozzo: `undefined` quello di serie, `null` se è misto. */
export type WellValue = string | undefined | null;

export interface ColorWell {
  readonly element: HTMLElement;
  setValue(value: WellValue): void;
  setDisabled(disabled: boolean): void;
}

/**
 * Il pozzo del colore della scheda (T47): un pulsante col colore e il suo
 * nome, che apre la lista delle scelte del menu della tela; «Altro…» mette il
 * selettore del kit nella stessa finestra. `write` riceve il colore da
 * scrivere, `undefined` per toglierlo.
 */
export function colorWell(life: Lifetime, dom: Document, write: (color: string | undefined) => void, readOnly: () => boolean): ColorWell {
  let value: WellValue = undefined;
  let popover: PopoverHandle | null = null;

  const element = dom.createElement("div");
  element.className = "kit-color-well";
  const button = dom.createElement("button");
  button.type = "button";
  button.className = "kit-color-well-button";
  button.id = identifier("canvas-inspector-color");
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  const chip = dom.createElement("span");
  chip.className = "kit-color-chip";
  chip.setAttribute("aria-hidden", "true");
  const name = dom.createElement("span");
  button.append(chip, name);
  element.append(button);

  const paint = (): void => {
    chip.classList.toggle("none", value === undefined);
    chip.classList.toggle("mixed", value === null);
    const look = typeof value === "string" ? colorLook(value) : null;
    if (look) chip.dataset.canvasColor = look.key;
    else delete chip.dataset.canvasColor;
    if (look?.custom) chip.style.setProperty("--canvas-color", look.custom);
    else chip.style.removeProperty("--canvas-color");
    const shown = value === null ? t("canvas.inspector.color_mixed") : colorName(value);
    name.textContent = shown;
    button.setAttribute("aria-label", t("canvas.options.color_value", { name: shown }));
  };

  const close = (): void => {
    popover?.close();
  };

  const pick = (list: HTMLElement, own: Lifetime): void => {
    const current = typeof value === "string" && value.startsWith("#") ? value : null;
    const picker = createColorPicker({
      value: current,
      text: pickerText(),
      free: true,
      lifetime: own,
      onChange: (color) => {
        const written = writeColor(color);
        if (written !== null) write(written);
        close();
      },
    });
    list.replaceChildren(picker.element);
    picker.focus();
  };

  const open = (): void => {
    if (popover !== null || readOnly()) return;
    const own = openLifetime();
    const list = dom.createElement("div");
    list.className = "canvas-inspector-swatches";
    list.setAttribute("role", "radiogroup");
    list.setAttribute("aria-label", t("canvas_menu.color"));
    const chosen = value === null ? null : colorChoiceOf(value ?? undefined);
    const swatch = (choice: CanvasColorChoice): HTMLButtonElement => {
      const item = dom.createElement("button");
      item.type = "button";
      item.className = "canvas-inspector-swatch";
      item.setAttribute("role", "radio");
      item.setAttribute("aria-checked", String(choice === chosen));
      const dot = dom.createElement("span");
      dot.className = "kit-color-chip";
      dot.setAttribute("aria-hidden", "true");
      const color = colorValueOf(choice);
      if (choice === "none") dot.classList.add("none");
      else if (typeof color === "string") {
        const look = colorLook(color);
        if (look) dot.dataset.canvasColor = look.key;
      }
      const label = dom.createElement("span");
      label.textContent = colorMenuLabel(choice);
      item.append(dot, label);
      own.listen(item, "click", () => {
        if (choice === "other") {
          pick(list, own);
          return;
        }
        write(colorValueOf(choice) ?? undefined);
        close();
      });
      return item;
    };
    const notes = dom.createElement("p");
    notes.className = "canvas-inspector-heading";
    notes.textContent = t("canvas_menu.color.notes");
    const plain: CanvasColorChoice[] = ["none", "1", "2", "3", "4", "5", "6"];
    list.append(
      ...plain.map(swatch),
      notes,
      ...NOTE_COLORS.map((note) => swatch(note.id)),
      swatch("other"),
    );
    popover = openPopover({
      anchor: button,
      content: list,
      label: t("canvas_menu.color"),
      className: "canvas-inspector-popover",
      lifetime: own,
      onClose: () => {
        button.setAttribute("aria-expanded", "false");
        popover = null;
        own.close();
      },
    });
    button.setAttribute("aria-expanded", "true");
  };

  life.listen(button, "click", () => {
    if (popover !== null) close();
    else open();
  });
  life.add(close);
  paint();

  return {
    element,
    setValue(next) {
      value = next;
      paint();
    },
    setDisabled(disabled) {
      button.disabled = disabled;
      if (disabled) close();
    },
  };
}
