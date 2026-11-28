// La casella che lascia il menu aperto (`MenuItem.keep`): la spunta cambia
// subito, il gesto si fa, e se il gesto dice che non è riuscito la spunta
// torna com'era, perché il menu non mostri una scelta che non è stata scritta.

/// Commuta la spunta di `button` e fa `run`. `false`, o una promessa che dà
/// `false` o fallisce, la rimette com'era, a meno che un clic dopo l'abbia già
/// cambiata o il menu sia chiuso.
export function toggleKept(button: HTMLElement, run: (() => unknown) | undefined): void {
  const show = (on: boolean): void => {
    button.setAttribute("aria-checked", String(on));
    const check = button.querySelector(".menu-check");
    if (check) check.textContent = on ? "✓" : "";
  };
  const was = button.getAttribute("aria-checked") === "true";
  show(!was);
  const undo = (): void => {
    if (button.isConnected && button.getAttribute("aria-checked") === String(!was)) show(was);
  };
  const outcome = run?.();
  if (outcome === false) undo();
  else if (outcome instanceof Promise) outcome.then((ok) => { if (ok === false) undo(); }, undo);
}
