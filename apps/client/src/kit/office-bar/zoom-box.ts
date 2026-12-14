// Riquadro dello zoom comune al documento e al foglio (`PLAN.md` T9).
// Porting fedele di `ofZoomBox` (`PLAN-ui/src/office.js:65-89`), usando solo
// `style.setProperty(...)` per le variabili `--p` e `--d` (zero `style=""`).
import { iconEl } from "../../ui/icons";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { officePop } from "./popover";
import { officeText } from "./strings";

export interface OfficeZoomFitChoice {
  readonly mode: string;
  readonly icon: string;
  readonly label: string;
}

export interface OfficeZoomBoxOptions {
  readonly min: number;
  readonly max: number;
  readonly ticks: readonly number[];
  readonly fits?: readonly OfficeZoomFitChoice[];
  readonly get: () => { readonly z: number; readonly mode: string };
  readonly onZoom: (z: number, live: boolean) => void;
  readonly onMode: (mode: string) => void;
  readonly buildExtra?: (host: HTMLElement) => void;
  readonly syncExtra?: (host: HTMLElement) => void;
  /// Dove costruirlo: il riquadro del vassoio (`officeZoom`); di serie un
  /// elemento nuovo.
  readonly host?: HTMLElement;
  readonly lifetime: Lifetime;
}

export interface OfficeZoomBoxHandle {
  readonly element: HTMLElement;
  sync(): void;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createOfficeZoomBox(opts: OfficeZoomBoxOptions): OfficeZoomBoxHandle {
  const { lifetime } = opts;
  const doc = document;
  const logRatio = Math.log(opts.max / opts.min);
  const toNorm = (z: number): number => Math.log(z / opts.min) / logRatio;
  const fromNorm = (t: number): number => opts.min * Math.exp(t * logRatio);

  const el = opts.host ?? doc.createElement("div");
  el.classList.add("pdv-zp", "of-zoom");
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", officeText("zoom"));

  if (opts.fits && opts.fits.length > 0) {
    const fitRow = doc.createElement("div");
    fitRow.className = "pdv-zr";
    fitRow.setAttribute("role", "group");
    fitRow.setAttribute("aria-label", officeText("fitPage"));
    for (const f of opts.fits) {
      const b = doc.createElement("button");
      b.type = "button";
      b.className = "pdv-zf";
      b.dataset.zm = f.mode;
      b.setAttribute("aria-label", f.label);
      b.dataset.tip = f.label;
      const ic = iconEl(f.icon);
      if (ic) b.append(ic);
      else b.textContent = f.label;
      fitRow.append(b);
    }
    el.append(fitRow);
  }

  const track = doc.createElement("div");
  track.className = "pdv-zk";

  const ticksRow = doc.createElement("span");
  ticksRow.className = "pdv-zt";
  for (const x of opts.ticks) {
    const tick = doc.createElement("i");
    tick.style.setProperty("--d", toNorm(x / 100).toFixed(4));
    if (x === 100) tick.className = "def";
    ticksRow.append(tick);
  }

  const range = doc.createElement("input");
  range.type = "range";
  range.min = "0";
  range.max = "1000";
  range.step = "1";
  range.setAttribute("aria-label", officeText("zoom"));
  ticksRow.append(range);
  track.append(ticksRow);

  for (const x of opts.ticks) {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "pdv-zl";
    btn.dataset.zto = String(x);
    btn.style.setProperty("--d", toNorm(x / 100).toFixed(4));
    btn.setAttribute("aria-label", officeText("percent", { n: String(x) }));
    btn.tabIndex = -1;
    btn.textContent = String(x);
    track.append(btn);
  }
  el.append(track);

  if (opts.buildExtra) {
    const rule = doc.createElement("i");
    rule.className = "pdv-zh";
    el.append(rule);
    opts.buildExtra(el);
  }

  const sync = (): void => {
    const state = opts.get();
    const norm = clamp(toNorm(state.z), 0, 1);
    const pct = Math.round(state.z * 100);
    track.style.setProperty("--p", norm.toFixed(4));
    range.value = String(Math.round(norm * 1000));
    range.setAttribute("aria-valuetext", `${pct} %`);
    for (const b of el.querySelectorAll<HTMLElement>("[data-zm]")) {
      b.setAttribute("aria-pressed", String(b.dataset.zm === state.mode));
    }
    for (const b of el.querySelectorAll<HTMLElement>("[data-zto]")) {
      b.toggleAttribute("data-on", Number(b.dataset.zto) === pct);
    }
    opts.syncExtra?.(el);
  };

  lifetime.listen(el, "click", (e) => {
    const btn = e.target instanceof Element ? e.target.closest<HTMLElement>("button") : null;
    if (!btn) return;
    if (btn.dataset.zm) {
      opts.onMode(btn.dataset.zm);
      sync();
    } else if (btn.dataset.zto) {
      opts.onZoom(Number(btn.dataset.zto) / 100, false);
      sync();
    }
  });

  lifetime.listen(range, "input", () => {
    let norm = Number(range.value) / 1000;
    for (const x of opts.ticks) {
      const target = toNorm(x / 100);
      if (Math.abs(norm - target) < 0.016) norm = target;
    }
    opts.onZoom(fromNorm(norm), true);
    sync();
  });

  sync();
  return { element: el, sync };
}

/// Lo zoom come riquadro del vassoio, centrato sul suo pulsante: `ofZoomBox`
/// di `PLAN-ui/src/office.js` (righe 69-88). Lo stesso pulsante lo richiude
/// (`null`).
export function officeZoom(
  anchor: HTMLElement,
  opts: Omit<OfficeZoomBoxOptions, "host">,
  host?: HTMLElement,
): OfficeZoomBoxHandle | null {
  let handle: OfficeZoomBoxHandle | null = null;
  // Il riquadro vive meno del pannello: i suoi ascoltatori stanno in una vita
  // sua, chiusa quando il riquadro si chiude; se si chiude prima il pannello,
  // si chiude anche il riquadro.
  if (opts.lifetime.closed) return null;
  const own = openLifetime();
  const el = officePop(anchor, (pop) => (handle = createOfficeZoomBox({ ...opts, lifetime: own, host: pop })), {
    label: officeText("zoom"),
    center: true,
    focus: '[aria-pressed="true"], input',
    host,
    // Il legame col pannello vive quanto il riquadro: chiuso il riquadro, il
    // pannello non tiene niente (aprire e chiudere non accumula).
    lifetime: opts.lifetime,
    done: () => own.close(),
  });
  if (!el) {
    own.close();
    return null;
  }
  return handle;
}
