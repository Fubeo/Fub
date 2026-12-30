// Carta del PDF: segue il tema, sempre chiara, sempre scura, scura di notte (20-7) (T8).
// Portato da `PLAN-ui/src/pdf-view.js` (righe 16-52, 466-476, 485-486).
import { viewStateHere } from "../../state/here";
import { t } from "../../i18n/strings";
import { currentTheme } from "../../theme/theme";
import { iconEl } from "../../ui/icons";
import type { Lifetime, Teardown } from "../../ui/lifetime";
import type { RgbTriple } from "./night";
import type { PdfTone, PdfViewState } from "./state";

export type PdfPaperMode = "sistema" | "chiara" | "scura" | "orario";

export const PDV_NIGHT = {
  paper: [27, 36, 30] as RgbTriple,
  ink: [228, 233, 230] as RgbTriple,
  edge: "#29332d",
  from: 20,
  to: 7,
} as const;

const PAPER_STATE_KEY = "pdf.carta";
const PAPER_CHOICES: readonly (readonly [Exclude<PdfPaperMode, "sistema">, string, "pdf.paper.light" | "pdf.paper.dark" | "pdf.paper.schedule"])[] = [
  ["chiara", "sun", "pdf.paper.light"],
  ["scura", "moon", "pdf.paper.dark"],
  ["orario", "clock", "pdf.paper.schedule"],
];

let paperMode: PdfPaperMode = "sistema";
let paperOwn: Exclude<PdfPaperMode, "sistema"> = "orario";
let cachedTone: PdfTone | null = null;
const liveViews = new Set<PdfViewState>();
const paperListeners = new Set<() => void>();
let clockTimer: ReturnType<typeof setInterval> | null = null;
let themeStop: Teardown | null = null;
let holders = 0;

function isAppDark(): boolean {
  return currentTheme() === "dark";
}

function currentHour(): number {
  if (import.meta.env.DEV && typeof window !== "undefined") {
    const dev = (window as unknown as { __fub?: { pdfHour?: number } }).__fub;
    if (dev && typeof dev.pdfHour === "number") return dev.pdfHour;
  }
  return new Date().getHours();
}

/// Vero se la carta è scura adesso (esportato anche per SVG ed Excalidraw nel piano del disegno).
export function pdfPaperNight(): boolean {
  if (paperMode === "chiara") return false;
  if (paperMode === "scura") return true;
  if (paperMode === "orario") {
    const h = currentHour();
    return h >= PDV_NIGHT.from || h < PDV_NIGHT.to;
  }
  return isAppDark();
}

export function currentPaperMode(): PdfPaperMode {
  return paperMode;
}

export function onPaperChange(listener: () => void): Teardown {
  paperListeners.add(listener);
  return () => {
    paperListeners.delete(listener);
  };
}

function resolveTone(): PdfTone {
  if (cachedTone) return cachedTone;
  const darkPaper = pdfPaperNight();
  if (!darkPaper) {
    cachedTone = { night: null, key: "g" };
    return cachedTone;
  }
  const own = !isAppDark();
  const night = { paper: PDV_NIGHT.paper, ink: PDV_NIGHT.ink };
  cachedTone = {
    night,
    key: `${night.paper.join(".")}-${night.ink.join(".")}${own ? "-o" : ""}`,
  };
  return cachedTone;
}

function markPaperOnView(state: PdfViewState, tone: PdfTone): void {
  const el = state.els.root;
  el.dataset.paper = tone.night ? "notte" : "giorno";
  const own = Boolean(tone.night) && !isAppDark();
  if (own && tone.night) {
    el.style.setProperty("--pdv-paper", `rgb(${tone.night.paper.join(" ")})`);
    el.style.setProperty("--pdv-edge", PDV_NIGHT.edge);
  } else {
    el.style.removeProperty("--pdv-paper");
    el.style.removeProperty("--pdv-edge");
  }
}

export function retoneAll(): void {
  const prevKey = cachedTone?.key;
  cachedTone = null;
  const next = resolveTone();
  if (prevKey === next.key) return;
  for (const view of liveViews) {
    view.tone = next;
    markPaperOnView(view, next);
    view.emit("tone", next);
  }
  for (const listener of [...paperListeners]) listener();
}

export function setPaperMode(mode: PdfPaperMode): void {
  if (mode !== "sistema") paperOwn = mode;
  paperMode = mode;
  void viewStateHere().write(PAPER_STATE_KEY, mode).catch(() => {});
  retoneAll();
}

function parsePaperMode(raw: string | null): PdfPaperMode {
  if (raw === "sistema" || raw === "chiara" || raw === "scura" || raw === "orario") return raw;
  return "sistema";
}

function appendPaperControls(pop: HTMLElement): void {
  const sep = document.createElement("i");
  sep.className = "pdv-zh";

  const sysBtn = document.createElement("button");
  sysBtn.type = "button";
  sysBtn.className = "tog pdv-zsys";
  sysBtn.setAttribute("role", "switch");
  sysBtn.dataset.zsys = "";
  sysBtn.textContent = t("pdf.paper.system");
  sysBtn.append(document.createElement("i"));

  const row = document.createElement("div");
  row.className = "pdv-zr pdv-zpap";
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", t("pdf.paper.label"));

  for (const [mode, iconName, key] of PAPER_CHOICES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pdv-zf";
    btn.dataset.zpaper = mode;
    btn.setAttribute("aria-label", t(key));
    const svg = iconEl(iconName);
    if (svg) btn.append(svg);
    row.append(btn);
  }

  const syncControls = (): void => {
    const isSys = paperMode === "sistema";
    sysBtn.setAttribute("aria-checked", String(isSys));
    row.hidden = isSys;
    for (const btn of row.querySelectorAll<HTMLButtonElement>("[data-zpaper]")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.zpaper === paperMode));
    }
  };

  sysBtn.addEventListener("click", () => {
    setPaperMode(paperMode === "sistema" ? paperOwn : "sistema");
    syncControls();
  });

  row.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-zpaper]");
    if (!btn) return;
    setPaperMode(parsePaperMode(btn.dataset.zpaper ?? null));
    syncControls();
  });

  syncControls();
  pop.append(sep, sysBtn, row);
}

/// Tiene accesa la carta finché `life` è aperta: con il primo che la tiene partono il cambio
/// di tema e l'orologio della carta «di notte», con l'ultimo che la lascia si fermano; ogni
/// presa rilegge la scelta salvata. La tengono le viste PDF e i disegni (la stessa carta,
/// come `svvPaper` del simulatore).
export function holdPaper(life: Lifetime): void {
  holders += 1;
  if (holders === 1) {
    // Senza nessuno che la tenesse il tema può essere cambiato senza dirlo.
    cachedTone = null;
    if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
      const mo = new MutationObserver(() => retoneAll());
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      themeStop = () => mo.disconnect();
    }
    clockTimer = setInterval(() => {
      if (paperMode === "orario") retoneAll();
    }, 60_000);
  }

  let disposed = false;
  void viewStateHere()
    .read(PAPER_STATE_KEY)
    .then((saved) => {
      if (disposed || typeof saved !== "string") return;
      const parsed = parsePaperMode(saved);
      if (parsed !== paperMode) {
        if (parsed !== "sistema") paperOwn = parsed;
        paperMode = parsed;
        retoneAll();
      }
    })
    .catch(() => {});

  life.add(() => {
    disposed = true;
    holders -= 1;
    if (holders === 0) {
      themeStop?.();
      themeStop = null;
      if (clockTimer !== null) {
        clearInterval(clockTimer);
        clockTimer = null;
      }
    }
  });
}

export function wirePaper(state: PdfViewState, life: Lifetime): void {
  liveViews.add(state);
  life.add(() => {
    liveViews.delete(state);
  });
  holdPaper(life);

  const tone = resolveTone();
  state.tone = tone;
  markPaperOnView(state, tone);

  life.add(state.onEvent("zoompop", (pop) => appendPaperControls(pop)));
}

/// La carta di un disegno (`svvPaper` di `svg-view.js` 502–504): scura quando lo è quella
/// dei PDF. Nel tema chiaro è la carta di notte dei PDF con il suo bordo; nel tema scuro il
/// foglio del tema col bordo di sempre, che dà la pelle (`null`).
export function drawPaperTone(): { readonly paper: RgbTriple | string | null; readonly edge: string | null } | null {
  if (!pdfPaperNight()) return null;
  return isAppDark() ? { paper: null, edge: null } : { paper: PDV_NIGHT.paper, edge: PDV_NIGHT.edge };
}
