// I bersagli visibili di «Salta» (`piano/cornice-impostazioni`, T5).
// Esclude elementi nascosti, `inert`, disabilitati, trasparenti (anche per un
// antenato) e coperti (controllati con `elementFromPoint` in 3 punti), e ordina
// in ordine di lettura (righe di 14 px, poi da sinistra a destra).

export const JUMP_SELECTOR = [
  "a[href]",
  "a.lnk",
  "button",
  'input:not([type="hidden"])',
  "select",
  "textarea",
  "summary",
  '[contenteditable="true"]',
  '[contenteditable="plaintext-only"]',
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
  '[role="option"]',
  '[role="treeitem"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="radio"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="gridcell"][tabindex]',
  "[data-note]",
  ".pill-in[data-person]",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

export interface JumpRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface JumpTarget {
  readonly el: Element;
  readonly svg: boolean;
  readonly inline: boolean;
  readonly rect: JumpRect;
}

export interface CollectTargetsOptions {
  readonly root: HTMLElement;
  readonly elementFromPoint?: (x: number, y: number) => Element | null;
}

function isVisible(el: Element, stopAt: Element): boolean {
  const cs = getComputedStyle(el);
  if (cs.pointerEvents === "none") return false;
  for (let n: Element | null = el; n && n !== stopAt; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (s.display === "none" || s.visibility === "hidden" || Number.parseFloat(s.opacity) < 0.05) {
      return false;
    }
  }
  return true;
}

export function collectJumpTargets(options: CollectTargetsOptions): JumpTarget[] {
  const { root } = options;
  const hitTest =
    options.elementFromPoint ??
    (typeof document.elementFromPoint === "function"
      ? (x: number, y: number) => document.elementFromPoint(x, y)
      : null);

  const ar = root.getBoundingClientRect();
  const out: JumpTarget[] = [];
  const seen = new Set<Element>();

  for (const el of root.querySelectorAll(JUMP_SELECTOR)) {
    if (
      el.closest('.jump-layer, [hidden], [inert], [aria-hidden="true"]') ||
      el.matches(':disabled, [aria-disabled="true"]')
    ) {
      continue;
    }
    // Nell'editor: i blocchi contenteditable non sono bersagli (contano solo link e controlli).
    if (
      el.closest(".pane-editor, .cm-editor") &&
      el.matches('[contenteditable], [tabindex]:not(a, button, input, select, textarea, [role])')
    ) {
      continue;
    }
    const r = el.getBoundingClientRect();
    if (
      r.width < 4 ||
      r.height < 4 ||
      r.right <= ar.left ||
      r.left >= ar.right ||
      r.bottom <= ar.top ||
      r.top >= ar.bottom
    ) {
      continue;
    }
    if (!isVisible(el, root)) continue;

    if (hitTest) {
      const x0 = Math.max(r.left, ar.left) + 1;
      const x1 = Math.min(r.right, ar.right) - 1;
      const y0 = Math.max(r.top, ar.top) + 1;
      const y1 = Math.min(r.bottom, ar.bottom) - 1;
      const pts: readonly (readonly [number, number])[] = [
        [(x0 + x1) / 2, (y0 + y1) / 2],
        [x0 + Math.min(6, (x1 - x0) / 2), (y0 + y1) / 2],
        [(x0 + x1) / 2, y0 + Math.min(4, (y1 - y0) / 2)],
      ];
      let ok = false;
      for (const [x, y] of pts) {
        const h = hitTest(x, y);
        if (h && (h === el || el.contains(h)) && h.closest(JUMP_SELECTOR) === el) {
          ok = true;
          break;
        }
      }
      if (!ok) continue;
    }

    if (seen.has(el)) continue;
    seen.add(el);
    out.push({
      el,
      svg: el instanceof SVGElement,
      inline: getComputedStyle(el).display === "inline",
      rect: {
        left: Math.max(r.left, ar.left),
        top: Math.max(r.top, ar.top),
        right: Math.min(r.right, ar.right),
        bottom: Math.min(r.bottom, ar.bottom),
      },
    });
  }

  out.sort(
    (a, b) =>
      Math.round((a.rect.top + a.rect.bottom) / 28) - Math.round((b.rect.top + b.rect.bottom) / 28) ||
      a.rect.left - b.rect.left,
  );
  return out;
}
