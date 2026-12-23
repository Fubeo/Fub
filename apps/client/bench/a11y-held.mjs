// **Il giro del Tab in un riquadro che tiene del testo**, la parte di
// `a11y.mjs` che parla con la pagina. Il giudizio sta in `a11y-rules.mjs`
// (`heldEdgeGap`, `heldExitGap`).
//
// Un riquadro non modale in cui si è scritto senza confermare riprende il fuoco
// che gli si toglie (`src/kit/held-outside.ts`): il giro del documento non può
// partire, e quello giusto è del riquadro, come per una finestra modale. Non è
// una trappola (WCAG 2.1.2) solo se ai capi si sente come uscirne e Esc esce:
// si prova qui.
import { heldEdgeGap, heldExitGap } from "./a11y-rules.mjs";

/// Il segno del riquadro, messo dal banco.
export const HELD = "data-a11y-tiene";

const finding = (rule, where, reason) => ({ source: "browser", rule, where, reason });

/// Dopo che il fuoco è stato messo sul `body`: se un riquadro non modale se lo
/// riprende, lo segna e mette il punto di partenza prima del suo primo
/// controllo. Ogni altra scena resta com'era, col fuoco sul `body`.
export async function findHeld(page) {
  return page.evaluate(async (mark) => {
    // Chi riprende il fuoco lo fa un compito dopo.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const active = document.activeElement;
    if (!active || active === document.body) return false;
    if ([...document.querySelectorAll('[aria-modal="true"], [role="menu"]')].some((el) => el.checkVisibility())) return false;
    const surface = active.closest('.kit-popover, [role="dialog"]');
    if (!surface) return false;
    surface.setAttribute(mark, "");
    // Il fuoco sul riquadro stesso vale già un capo: si parte da un segnaposto
    // davanti a tutto, che se ne va col primo Tab.
    const start = document.createElement("span");
    start.tabIndex = -1;
    start.addEventListener("blur", () => setTimeout(() => start.remove(), 0), { once: true });
    surface.prepend(start);
    start.focus({ preventScroll: true });
    return true;
  }, HELD);
}

/// Un Tab dal capo del riquadro, avanti o indietro, e che cosa ne segue.
async function pressEdge(page, back) {
  const ready = await page.evaluate(([mark, first]) => {
    const surface = document.querySelector(`[${mark}]`);
    const stops = [...(surface?.querySelectorAll("[data-a11y-probe]") ?? [])]
      .sort((a, b) => Number(a.dataset.a11yProbe) - Number(b.dataset.a11yProbe));
    const edge = first ? stops[0] : stops.at(-1);
    if (!edge) return false;
    edge.focus({ preventScroll: true });
    // Conta l'annuncio fatto da questo Tab, non quello rimasto da prima.
    window.__a11yAnnounced = [];
    window.__a11yLive?.disconnect();
    window.__a11yLive = new MutationObserver((records) => {
      for (const record of records) {
        const node = record.target instanceof Element ? record.target : record.target.parentElement;
        const live = node?.closest('[aria-live="polite"], [aria-live="assertive"], [role="status"]:not([aria-live]), [role="alert"]:not([aria-live])');
        const text = live?.textContent?.trim();
        if (text) window.__a11yAnnounced.push(text);
      }
    });
    window.__a11yLive.observe(document.body, { childList: true, characterData: true, subtree: true });
    return true;
  }, [HELD, back]);
  if (!ready) return heldEdgeGap(null);
  await page.keyboard.press(back ? "Shift+Tab" : "Tab");
  // L'annuncio arriva un attimo dopo l'avviso; se non arriva lo dice il giudizio.
  await page.waitForFunction(() => window.__a11yAnnounced.length > 0, null, { timeout: 2_000 }).catch((error) => {
    if (error?.name !== "TimeoutError") throw error;
  });
  return heldEdgeGap(await page.evaluate((mark) => {
    window.__a11yLive.disconnect();
    const seen = [...document.querySelectorAll("#toasts .toast")].filter((toast) => {
      const box = toast.getBoundingClientRect();
      return toast.checkVisibility({ visibilityProperty: true }) && box.width > 0 && box.height > 0 &&
        box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
    });
    return {
      inside: document.querySelector(`[${mark}]`)?.contains(document.activeElement) ?? false,
      notices: seen.map((toast) => toast.querySelector(".toast-text")?.textContent?.trim() ?? ""),
      announced: window.__a11yAnnounced,
    };
  }, HELD));
}

/// Alla fine del giro: dai due capi il fuoco resta e l'avviso dice come uscire,
/// poi Esc chiude il riquadro e il fuoco va a chi l'aveva aperto.
export async function inspectHeld(page) {
  const failures = [];
  for (const back of [false, true]) {
    const gap = await pressEdge(page, back);
    if (gap !== null) failures.push(finding("held-exit", back ? "primo controllo" : "ultimo controllo", `${back ? "Maiusc+Tab" : "Tab"} dal capo del riquadro che tiene del testo: ${gap}`));
  }
  await page.evaluate((mark) => {
    const surface = document.querySelector(`[${mark}]`);
    window.__a11yHeld = {
      surface,
      opener: surface?.id ? document.querySelector(`[aria-controls="${CSS.escape(surface.id)}"][aria-expanded="true"]`) : null,
    };
  }, HELD);
  await page.keyboard.press("Escape");
  const gap = heldExitGap(await page.evaluate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const { surface, opener } = window.__a11yHeld;
    const active = document.activeElement;
    return {
      found: surface !== null,
      open: surface?.isConnected ?? false,
      focused: active !== null && active !== document.body && active.checkVisibility(),
      opener: opener?.isConnected ? active === opener : null,
    };
  }));
  if (gap !== null) failures.push(finding("held-exit", "Esc", `Esc nel riquadro che tiene del testo: ${gap}`));
  await page.evaluate((mark) => {
    document.querySelector(`[${mark}]`)?.removeAttribute(mark);
    delete window.__a11yHeld;
    delete window.__a11yLive;
    delete window.__a11yAnnounced;
  }, HELD);
  return failures;
}
