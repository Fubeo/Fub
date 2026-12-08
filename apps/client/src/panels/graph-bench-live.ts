// Collegamento dal vivo della plancia «Modifica» al grafo vero (Piano 5 T14).
// Gestisce salvataggio differito dei preview, misure in `.gmeter`, transizione Esplora/Modifica e «Annulla».

import type { ChartMeter, GrafoChart } from "../grafo/chart";
import { saveConf, type GraphConf } from "../grafo/config";
import { lookOf } from "../grafo/looks";
import { PRESETS, type PresetId } from "../grafo/sim";
import { plural, resolvedLanguage, t, type Key } from "../i18n/strings";
import { animate, halt } from "../moto";
import { reducedMotion } from "../theme/reduced-motion";
import { Lifetime } from "../ui/lifetime";
import { notify, type NoticeHandle } from "../ui/notify";
import { createGraphBench, type BenchHost, type BenchStateKind, type PhaseKind } from "./graph-bench";
import type { GraphMode, GraphPaneEntry } from "./graph-pane";

export interface BenchLiveOptions {
  readonly root: HTMLElement;
  readonly stage: HTMLElement;
  readonly meter: HTMLElement;
  readonly chart: GrafoChart;
  readonly pane: GraphPaneEntry;
  readonly conf: GraphConf;
  readonly open: (id: string, beside: boolean) => void;
  readonly lifetime: Lifetime;
}

export interface BenchLive {
  readonly element: HTMLElement;
  setMode(mode: GraphMode): void;
  meter(m: ChartMeter): void;
  phase(p: PhaseKind): void;
  sync(): void;
  dispose(): void;
}

const PRESET_NAME: Record<PresetId, Key> = {
  lettura: "grafo.preset.lettura.name",
  organico: "grafo.preset.organico.name",
  compatto: "grafo.preset.compatto.name",
  densa: "grafo.preset.densa.name",
  arioso: "grafo.preset.arioso.name",
  elastico: "grafo.preset.elastico.name",
};

export function meterText(m: ChartMeter): string {
  const lang = resolvedLanguage();
  const fmtInt = new Intl.NumberFormat(lang, { maximumFractionDigits: 0 });
  const ms = m.asleep ? 0 : m.ms;
  const fmtMs = new Intl.NumberFormat(
    lang,
    ms < 1
      ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
      : { minimumFractionDigits: 1, maximumFractionDigits: 1 },
  );
  const parts = [
    t("grafo.meter.nodes_links", {
      nodes: fmtInt.format(m.nodes),
      links: fmtInt.format(m.links),
    }),
    m.asleep
      ? t("grafo.meter.asleep")
      : t("grafo.meter.running", {
          ms: fmtMs.format(ms),
          fps: fmtInt.format(Math.round(Math.min(m.fps, 240))),
        }),
  ];
  if (m.eco > 0 && !m.asleep) {
    parts.push(t("grafo.meter.eco", { level: fmtInt.format(m.eco) }));
  }
  if (m.paused) {
    parts.push(t("grafo.meter.paused"));
  }
  return parts.join(" · ");
}

export function createBenchLive(options: BenchLiveOptions): BenchLive {
  const { root, stage, meter: meterEl, chart, pane, open, lifetime } = options;
  const ownLife = new Lifetime();
  lifetime.add(() => dispose());

  let conf: GraphConf = options.conf;
  let mode: GraphMode = "esplora";
  let dirtyPreview = false;
  let activeNotice: NoticeHandle | null = null;
  let resizeRaf = 0;
  let disposed = false;

  const withdrawNotice = (): void => {
    activeNotice?.withdraw();
    activeNotice = null;
  };

  const applyConf = (next: GraphConf, preview: boolean): void => {
    conf = next;
    chart.setConf(next);
    if (preview) {
      dirtyPreview = true;
    } else {
      dirtyPreview = false;
      saveConf(next);
    }
  };

  const host: BenchHost = {
    conf: () => conf,
    setConf: (next, o) => {
      withdrawNotice();
      applyConf(next, o?.preview === true);
    },
    selected: () => {
      const s = chart.state();
      return s.sel >= 0 ? (s.meta[s.sel] ?? null) : null;
    },
    pinnedCount: () => chart.state().pins.size,
    isPinned: (id) => chart.state().pins.has(id),
    tool: () => chart.state().tool,
    setTool: (id) => {
      chart.setTool(id);
      root.dataset.cur = mode === "modifica" ? id : "hand";
    },
    paused: () => chart.state().paused,
    setPaused: (on) => chart.setPaused(on),
    step: () => chart.step(),
    speed: () => chart.state().speed,
    setSpeed: (v) => chart.setSpeed(v),
    load: () => chart.state().load,
    setLoad: (n) => {
      chart.setLoad(n);
      meterEl.hidden = !(mode === "modifica" || n > 0);
    },
    warm: () => chart.warm(),
    unpinAll: () => {
      withdrawNotice();
      const was = chart.unpinAll();
      if (was.length === 0) return;
      bench.sync();
      activeNotice = notify(
        plural(was.length, "grafo.bench.unpin_done.one", "grafo.bench.unpin_done.other"),
        "info",
        {
          label: t("app.undo"),
          hint: t("grafo.undo.unpin"),
          run: () => {
            activeNotice = null;
            for (const id of was) chart.pin(id, true);
            bench.sync();
          },
        },
      );
    },
    reset: () => {
      withdrawNotice();
      const prev: GraphConf = {
        ...conf,
        physics: { ...conf.physics },
        graphics: { ...conf.graphics },
      };
      const base = conf.base;
      const next: GraphConf = {
        ...conf,
        physics: PRESETS[base](),
        graphics: lookOf(base),
        preset: base,
        base,
      };
      applyConf(next, false);
      bench.sync();
      activeNotice = notify(
        t("grafo.bench.reset_done", { name: t(PRESET_NAME[base]) }),
        "info",
        {
          label: t("app.undo"),
          hint: t("grafo.undo.reset"),
          run: () => {
            activeNotice = null;
            applyConf(prev, false);
            bench.sync();
          },
        },
      );
    },
    shuffle: () => {
      withdrawNotice();
      chart.shuffle();
    },
    pin: (id, on) => {
      withdrawNotice();
      chart.pin(id, on);
    },
    open,
    tryStyle: (id) => chart.tryStyle(id),
    pulse: () => chart.pulse(),
    asleep: () => chart.state().asleep,
    colors: () => chart.state().C,
  };

  const bench = createGraphBench(host, ownLife);
  bench.element.hidden = true;

  const scheduleResize = (): void => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      if (disposed) return;
      chart.resize();
      chart.kick(0);
    });
  };

  const setMode = (nextMode: GraphMode): void => {
    if (disposed || nextMode === mode) return;
    mode = nextMode;
    root.dataset.mode = nextMode;
    halt(bench.element);
    bench.element.getAnimations?.().forEach((a) => a.cancel());

    if (nextMode === "modifica") {
      chart.setMode("modifica");
      bench.element.hidden = false;
      root.dataset.cur = chart.state().tool;
      bench.sync();
      if (!reducedMotion()) {
        // Il simulatore (`graph-edit.js` 172) dà all'opacità `o01(v * 1.6)`:
        // piena al 62,5 % della molla. Arrivare a 1,6 fa la stessa retta,
        // perché ogni fotogramma tiene l'opacità fra 0 e 1.
        animate(bench.element, {
          from: { x: 28, opacity: 0 },
          to: { opacity: 1.6 },
          spring: "wide",
          whenReduced: "none",
          lifetime: ownLife,
        });
      }
    } else {
      chart.setMode("esplora");
      root.dataset.cur = "hand";
      if (reducedMotion() || typeof bench.element.animate !== "function") {
        bench.element.hidden = true;
      } else {
        const closing = bench.element.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 140,
          fill: "forwards",
        });
        void closing.finished
          .then(() => {
            if (!disposed && mode !== "modifica") {
              bench.element.hidden = true;
              bench.element.getAnimations?.().forEach((a) => a.cancel());
            }
          })
          .catch(() => {});
      }
    }

    stage.style.cursor = "";
    meterEl.hidden = !(mode === "modifica" || chart.state().load > 0);
    pane.update({ mode: nextMode });
    scheduleResize();
  };

  const meter = (m: ChartMeter): void => {
    if (disposed) return;
    const show = mode === "modifica" || chart.state().load > 0;
    meterEl.hidden = !show;
    if (!show) return;
    const text = meterText(m);
    if (meterEl.textContent !== text) meterEl.textContent = text;
    const kind: BenchStateKind = m.paused ? "pausa" : m.asleep ? "fermo" : "moto";
    const label = m.paused
      ? t("grafo.bench.state.paused")
      : m.asleep
        ? t("grafo.bench.state.asleep")
        : m.alive
          ? t("grafo.bench.state.alive")
          : t("grafo.bench.state.settling");
    bench.setState(kind, label);
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    withdrawNotice();
    if (dirtyPreview) {
      dirtyPreview = false;
      saveConf(conf);
    }
    if (resizeRaf) {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = 0;
    }
    halt(bench.element);
    bench.dispose();
    ownLife.close();
  };

  return {
    element: bench.element,
    setMode,
    meter,
    phase: (p) => {
      if (!disposed) bench.setPhase(p);
    },
    sync: () => {
      if (!disposed) bench.sync();
    },
    dispose,
  };
}
