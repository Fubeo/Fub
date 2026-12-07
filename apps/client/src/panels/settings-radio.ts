// Helper roving-tabindex per i radiogroup delle impostazioni.

export function settleRadioGroup(group: HTMLElement): void {
  const buttons = [...group.querySelectorAll<HTMLButtonElement>('button[role="radio"]')];
  const enabled = buttons.filter((button) => !button.disabled);
  const checked = enabled.find((button) => button.getAttribute("aria-checked") === "true");
  const tabbable = checked ?? enabled[0];
  for (const button of buttons) button.tabIndex = button === tabbable ? 0 : -1;
}

export function installRadioGroup(
  group: HTMLElement,
  select: (button: HTMLButtonElement) => void,
): void {
  const buttons = [...group.querySelectorAll<HTMLButtonElement>('button[role="radio"]')];
  if (buttons.length === 0) return;
  settleRadioGroup(group);

  const activate = (button: HTMLButtonElement): void => {
    for (const candidate of buttons) {
      const selected = candidate === button;
      candidate.setAttribute("aria-checked", String(selected));
      candidate.tabIndex = selected ? 0 : -1;
    }
    button.focus();
    select(button);
  };

  for (const button of buttons) {
    button.addEventListener("click", () => {
      if (!button.disabled) activate(button);
    });
    button.addEventListener("keydown", (event) => {
      const enabled = buttons.filter((candidate) => !candidate.disabled);
      const index = enabled.indexOf(button);
      if (index === -1) return;
      let next: number | null = null;
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        next = (index - 1 + enabled.length) % enabled.length;
      } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        next = (index + 1) % enabled.length;
      } else if (event.key === "Home") {
        next = 0;
      } else if (event.key === "End") {
        next = enabled.length - 1;
      }
      if (next === null) return;
      event.preventDefault();
      activate(enabled[next]!);
    });
  }
}
