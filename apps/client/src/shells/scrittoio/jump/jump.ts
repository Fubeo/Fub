// Salta a ciò che vedi (`piano/cornice-impostazioni`, T5; `PLAN-ui/sorgenti/salta.js`).
// Mostra una lettera su ogni controllo visibile della finestra: batti la lettera
// per arrivarci (clic su bottoni/link, fuoco con cursore in fondo sui campi).
import { t } from "../../../i18n/strings";
import { composingKey } from "../../../kit/ime";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { notify } from "../../../ui/notify";
import { closeTooltip } from "../../../ui/tooltip";
import { alphabetWithout, buildJumpLabels } from "./labels";
import { collectJumpTargets, type JumpTarget } from "./targets";

const TAP_MS = 300;
const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "submit",
  "reset",
  "checkbox",
  "radio",
  "range",
  "color",
  "file",
  "image",
]);

interface JumpMark {
  readonly el: Element;
  readonly label: string;
  readonly node: HTMLSpanElement;
}

export interface JumpOpenOptions {
  readonly root?: HTMLElement | null;
  readonly ownLetter?: string;
  readonly heldModifiers?: readonly string[];
  readonly elementFromPoint?: (x: number, y: number) => Element | null;
}

interface ActiveJump {
  readonly root: HTMLElement;
  readonly layer: HTMLDivElement;
  readonly marks: readonly JumpMark[];
  readonly life: Lifetime;
  readonly openedAt: number;
  held: readonly string[] | null;
  typed: string;
}

let active: ActiveJump | null = null;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function letterFromEvent(e: KeyboardEvent): string {
  if (e.ctrlKey || e.metaKey) return "";
  let c = [...e.key].length === 1 ? e.key.toLowerCase() : "";
  if (!/^[a-z]$/.test(c) && e.altKey && /^Key[A-Z]$/.test(e.code)) {
    c = e.code.slice(3).toLowerCase();
  }
  return /^[a-z]$/.test(c) ? c : "";
}

function paintMarks(session: ActiveJump): void {
  const typed = session.typed;
  for (const m of session.marks) {
    const hit = m.label.startsWith(typed);
    if (hit) delete m.node.dataset.off;
    else m.node.dataset.off = "";
    const chars = [...m.node.children] as HTMLElement[];
    for (let i = 0; i < chars.length; i++) {
      if (hit && i < typed.length) chars[i]!.dataset.done = "";
      else delete chars[i]!.dataset.done;
    }
  }
}

function shakeNo(session: ActiveJump): void {
  delete session.layer.dataset.no;
  void session.layer.offsetWidth;
  session.layer.dataset.no = "";
}

function arriveAt(el: Element): void {
  closeJump();
  const tag = el.tagName;
  const type = (el.getAttribute("type") ?? "").toLowerCase();
  const isField =
    (el instanceof HTMLElement && el.isContentEditable) ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    (tag === "INPUT" && !NON_TEXT_INPUT_TYPES.has(type)) ||
    el.matches('[role="slider"], [role="spinbutton"]');

  if (el instanceof HTMLElement) {
    el.focus({ preventScroll: true });
    if (isField) {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        try {
          const n = el.value.length;
          el.setSelectionRange(n, n);
        } catch {
          // Alcuni input non supportano setSelectionRange.
        }
      }
      return;
    }
    el.click();
    return;
  }
  // Nodi SVG: non hanno `.click()` standard in tutti gli ambienti.
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
}

export function isJumpOpen(): boolean {
  return active !== null;
}

export function closeJump(): void {
  const session = active;
  if (!session) return;
  active = null;
  delete session.root.dataset.jumping;
  session.life.close();
  session.layer.remove();
}

export function toggleJump(options: JumpOpenOptions = {}): boolean {
  if (active) {
    closeJump();
    return false;
  }
  return openJump(options);
}

export function openJump(options: JumpOpenOptions = {}): boolean {
  if (active) closeJump();
  closeTooltip();

  const root = options.root ?? document.getElementById("app") ?? document.body;
  if (!root) return false;

  const targets: JumpTarget[] = collectJumpTargets({
    root,
    elementFromPoint: options.elementFromPoint,
  });
  if (targets.length === 0) {
    notify(t("jump.empty"), "info");
    return false;
  }

  const abc = alphabetWithout(options.ownLetter ?? "j");
  const labels = buildJumpLabels(targets.length, abc);

  const layer = document.createElement("div");
  layer.className = "jump-layer";
  layer.setAttribute("aria-hidden", "true");

  const ar = root.getBoundingClientRect();
  const ox = ar.left + root.clientLeft;
  const oy = ar.top + root.clientTop;
  const W = root.clientWidth || ar.width || 800;
  const H = root.clientHeight || ar.height || 600;
  const placed: { x: number; y: number; w: number; h: number }[] = [];

  const marks: JumpMark[] = targets.slice(0, labels.length).map((target, idx) => {
    const label = labels[idx]!;
    const w = 8 + label.length * 8;
    const h = 16;
    const r = target.rect;
    const bw = r.right - r.left;
    const bh = r.bottom - r.top;

    const corner = target.inline || (bw <= 40 && bh <= 40);
    const mid = target.svg && bw <= 40 && bh <= 40;
    let x = mid
      ? (r.left + r.right) / 2 - ox - w / 2
      : corner
        ? r.left - ox - 4
        : r.left - ox - w + 7;
    let y = mid
      ? (r.top + r.bottom) / 2 - oy - h / 2
      : corner
        ? r.top - oy - 7
        : bh > 30
          ? r.top - oy + 2
          : (r.top + r.bottom) / 2 - oy - h / 2;

    x = clamp(x, 2, Math.max(2, W - w - 2));
    y = clamp(y, 2, Math.max(2, H - h - 2));

    const hits = (cx: number, cy: number): boolean =>
      placed.some((p) => cx < p.x + p.w + 1 && p.x < cx + w + 1 && cy < p.y + p.h && p.y < cy + h);
    if (hits(x, y)) {
      const alts: readonly (readonly [number, number])[] = [
        [x - 4, y],
        [x, y - 9],
        [x, y + 9],
      ];
      const found = alts
        .map(([ax, ay]) => [clamp(ax, 2, Math.max(2, W - w - 2)), clamp(ay, 2, Math.max(2, H - h - 2))] as const)
        .find(([ax, ay]) => !hits(ax, ay));
      if (found) {
        x = found[0];
        y = found[1];
      } else {
        for (let k = 0; k < 4 && hits(x, y); k++) {
          x = clamp(x + w + 2, 2, Math.max(2, W - w - 2));
        }
      }
    }
    placed.push({ x, y, w, h });

    const node = document.createElement("span");
    node.className = "jump-mark";
    node.style.left = `${Math.round(x)}px`;
    node.style.top = `${Math.round(y)}px`;
    node.style.width = `${w}px`;
    for (const ch of label) {
      const iEl = document.createElement("i");
      iEl.textContent = ch.toUpperCase();
      node.append(iEl);
    }
    layer.append(node);
    return { el: target.el, label, node };
  });

  const life = openLifetime();
  const session: ActiveJump = {
    root,
    layer,
    marks,
    life,
    openedAt: performance.now(),
    held: options.heldModifiers && options.heldModifiers.length > 0 ? options.heldModifiers : null,
    typed: "",
  };

  life.listen(
    document,
    "keydown",
    (e: KeyboardEvent) => {
      if (active !== session) return;
      if (composingKey(e)) return;
      if (["Alt", "Control", "Meta", "Shift", "AltGraph"].includes(e.key)) return;
      if (e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeJump();
        return;
      }
      if (e.key === "Backspace" && session.typed.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        session.typed = session.typed.slice(0, -1);
        paintMarks(session);
        return;
      }
      const ch = letterFromEvent(e);
      if (ch) {
        e.preventDefault();
        e.stopPropagation();
        const next = session.typed + ch;
        const hits = session.marks.filter((m) => m.label.startsWith(next));
        if (hits.length === 0) {
          shakeNo(session);
          return;
        }
        if (hits.length === 1 && hits[0]!.label === next) {
          arriveAt(hits[0]!.el);
          return;
        }
        session.typed = next;
        paintMarks(session);
        return;
      }
      // Le cifre e altri caratteri singoli non arrivano al foglio: scuotono lo strato.
      if (!e.ctrlKey && !e.metaKey && [...e.key].length === 1) {
        e.preventDefault();
        e.stopPropagation();
        shakeNo(session);
        return;
      }
      // Senza modificatori il tasto chiude la modalità senza arrivare al foglio.
      if (!e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
      }
      closeJump();
    },
    { capture: true },
  );

  life.listen(
    window,
    "keyup",
    (e: KeyboardEvent) => {
      if (active !== session || !session.held || !session.held.includes(e.key)) return;
      session.held = null;
      if (!session.typed && performance.now() - session.openedAt > TAP_MS) {
        closeJump();
      }
    },
    { capture: true },
  );

  life.listen(window, "blur", closeJump);
  life.listen(window, "resize", closeJump);
  life.listen(document, "pointerdown", closeJump, { capture: true });
  life.listen(document, "wheel", closeJump, { capture: true, passive: true });
  life.listen(
    document,
    "scroll",
    (e: Event) => {
      if (e.target !== document && e.target !== document.documentElement) closeJump();
    },
    { capture: true },
  );

  root.append(layer);
  root.dataset.jumping = "";
  active = session;

  const raf = requestAnimationFrame(() => {
    if (active === session) layer.dataset.on = "";
  });
  life.add(() => cancelAnimationFrame(raf));

  return true;
}
