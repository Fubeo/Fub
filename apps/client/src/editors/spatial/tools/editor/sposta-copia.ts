// Stato dell'ultima mossa nel Semplice (Alt lascia una copia, Ctrl+D ripete, Piano 8 T5).
// Porting fedele di `PLAN-ui/src/svg-v27.js` righe 739-780 (`svzMoveLive`, `svzAltCopy`, `svzRepeat`).

export interface LastSimpleMove {
  readonly dx: number;
  readonly dy: number;
  readonly copia: boolean;
}

export interface SimpleMoveTracker {
  record(dx: number, dy: number, copia: boolean): void;
  get(): LastSimpleMove | null;
  clear(): void;
}

export function createSimpleMoveTracker(): SimpleMoveTracker {
  let last: LastSimpleMove | null = null;
  return {
    record(dx, dy, copia) {
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return;
      last = { dx, dy, copia };
    },
    get: () => last,
    clear() {
      last = null;
    },
  };
}

/**
 * Formatta la pastiglia dello spostamento (`→ 12  ↓ 4`) con le frecce del verso
 * e valori assoluti convertiti nell'unità corrente della banda.
 */
export function formatMovePill(
  dx: number,
  dy: number,
  formatCoord: (value: number) => string = (v) => String(Math.round(Math.abs(v))),
): string {
  const hArrow = dx < 0 ? "←" : "→";
  const vArrow = dy < 0 ? "↑" : "↓";
  return `${hArrow} ${formatCoord(Math.abs(dx))}  ${vArrow} ${formatCoord(Math.abs(dy))}`;
}

export interface MoveHintHandle {
  readonly pillEl: HTMLElement;
  readonly hintEl: HTMLElement;
  update(opts: {
    readonly clientX: number;
    readonly clientY: number;
    readonly dx: number;
    readonly dy: number;
    readonly alt: boolean;
    readonly formatCoord?: (v: number) => string;
  }): void;
  hide(): void;
  destroy(): void;
}

/**
 * Costruisce pastiglia e suggerimento con nodi DOM (`<kbd>`, `<span>`), senza `innerHTML`.
 */
export function createMoveFeedback(host: HTMLElement): MoveHintHandle {
  const doc = host.ownerDocument;

  const pillEl = doc.createElement("div");
  pillEl.className = "draw-move-pill";
  pillEl.setAttribute("aria-hidden", "true");
  pillEl.hidden = true;

  const hintEl = doc.createElement("div");
  hintEl.className = "draw-move-hint";
  hintEl.setAttribute("aria-hidden", "true");
  hintEl.hidden = true;

  let lastAlt: boolean | null = null;
  const paintHint = (alt: boolean): void => {
    if (lastAlt === alt) return;
    lastAlt = alt;
    hintEl.replaceChildren();
    const kbdAlt = doc.createElement("kbd");
    kbdAlt.textContent = "Alt";
    if (alt) {
      const s1 = doc.createElement("span");
      s1.textContent = " Lasci una copia · poi ";
      const kbdDup = doc.createElement("kbd");
      kbdDup.textContent = "Ctrl D";
      const s2 = doc.createElement("span");
      s2.textContent = " la ripete";
      hintEl.append(kbdAlt, s1, kbdDup, s2);
    } else {
      const s1 = doc.createElement("span");
      s1.textContent = " lascia una copia · ";
      const kbdShift = doc.createElement("kbd");
      kbdShift.textContent = "Maiusc";
      const s2 = doc.createElement("span");
      s2.textContent = " dritto";
      hintEl.append(kbdAlt, s1, kbdShift, s2);
    }
  };

  host.append(pillEl, hintEl);

  return {
    pillEl,
    hintEl,
    update(opts) {
      const hostRect = host.getBoundingClientRect();
      pillEl.textContent = formatMovePill(opts.dx, opts.dy, opts.formatCoord);
      // Sul puntatore: lo scarto lo dà `translate` nel tema (14 px a destra,
      // sopra di una volta e mezza la sua altezza), come `svzMoveLive`.
      pillEl.style.setProperty("left", `${Math.round(opts.clientX - hostRect.left)}px`);
      pillEl.style.setProperty("top", `${Math.round(opts.clientY - hostRect.top)}px`);
      pillEl.hidden = false;
      paintHint(opts.alt);
      hintEl.hidden = false;
    },
    hide() {
      pillEl.hidden = true;
      hintEl.hidden = true;
    },
    destroy() {
      pillEl.remove();
      hintEl.remove();
    },
  };
}
