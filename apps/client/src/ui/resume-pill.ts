// La pillola «Ripreso… · Dall'inizio» (`piano/cornice-margine`, T14):
// compare in basso al centro del foglio a fuoco quando la ripresa (T9) ha
// spostato il documento lontano dall'inizio, e se ne va da sé dopo 4 s.
import { on } from "../state/store";
import { layout } from "../state/layout";
import { panes } from "../state/document-controller-state";
import { panesWithDoc } from "../state/document-controller-commands";
import { onResumed, type ResumedSpot } from "../state/resume";
import { onEvent } from "../state/kernel";
import { settings } from "../host/query";
import { settingTouches } from "../state/setting-change";
import { reducedMotion } from "../theme/reduced-motion";
import { t } from "../i18n/strings";
import { openLifetime, type Lifetime } from "./lifetime";

const RESUME_NOTE_KEY = "files.resume-note";
const INITIAL_HIDE_MS = 4000;
const EXTEND_HIDE_MS = 1500;
const SCROLL_GRACE_MS = 600;
const FAR_TOP_PX = -120;

function isFarEnough(spot: ResumedSpot): boolean {
  if (typeof spot.pdfPage === "number" && spot.pdfPage > 1) return true;
  return spot.point.offset > 0 || spot.point.top < FAR_TOP_PX;
}

export interface ResumePillOptions {
  readonly root?: ParentNode;
  readonly initialEnabled?: boolean;
}

export function mountResumePill(lifetime: Lifetime, options: ResumePillOptions = {}): void {
  const root = options.root ?? document;
  let enabled = options.initialEnabled ?? true;
  let activeLife: Lifetime | null = null;
  let activeEl: HTMLElement | null = null;

  const rereadSetting = async (): Promise<void> => {
    try {
      const entry = (await settings()).find((e) => e.spec.key === RESUME_NOTE_KEY);
      if (!entry) return;
      enabled = entry.value !== false;
      if (!enabled) dismiss(true);
    } catch {
      // Mantiene l'ultimo valore letto.
    }
  };

  const dismiss = (immediate: boolean): void => {
    const el = activeEl;
    const life = activeLife;
    activeEl = null;
    activeLife = null;
    life?.close();
    if (!el) return;
    if (immediate || reducedMotion() || typeof el.animate !== "function") {
      el.remove();
      return;
    }
    const anim = el.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 160,
      easing: "ease",
      fill: "forwards",
    });
    const finish = () => el.remove();
    anim.onfinish = finish;
    anim.oncancel = finish;
  };

  const show = (spot: ResumedSpot): void => {
    if (lifetime.closed || !enabled) return;
    if (spot.paneId !== layout.focus) return;
    if (panesWithDoc(spot.doc).length !== 1) return;
    if (!isFarEnough(spot)) return;

    const paneEl = root.querySelector<HTMLElement>(`.pane[data-pane="${CSS.escape(spot.paneId)}"]`);
    if (!paneEl) return;
    const host = paneEl.querySelector<HTMLElement>(".pane-sheet") ?? paneEl;

    dismiss(true);

    const pillLife = openLifetime();
    activeLife = pillLife;

    const pill = document.createElement("div");
    pill.className = "rp-pill";
    pill.setAttribute("role", "status");

    const text = document.createElement("span");
    text.textContent =
      typeof spot.pdfPage === "number" && spot.pdfPage > 1
        ? t("legato.resume.page", { n: spot.pdfPage })
        : t("legato.resume.spot");

    const topBtn = document.createElement("button");
    topBtn.type = "button";
    topBtn.textContent = t("legato.resume.top");

    pill.append(text, topBtn);
    host.append(pill);
    activeEl = pill;

    if (!reducedMotion() && typeof pill.animate === "function") {
      pill.animate(
        [
          { opacity: 0, transform: "translate(-50%, 6px)" },
          { opacity: 1, transform: "translate(-50%, 0)" },
        ],
        { duration: 180, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      );
    }

    const arrivedAt = performance.now();

    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleHide = (ms: number): void => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        if (pillLife.closed) return;
        if (pill.matches(":hover, :focus-within")) {
          scheduleHide(EXTEND_HIDE_MS);
          return;
        }
        dismiss(false);
      }, ms);
    };
    pillLife.add(() => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    });
    scheduleHide(INITIAL_HIDE_MS);

    pillLife.listen(topBtn, "click", () => {
      dismiss(false);
      const surface = panes.get(spot.paneId)?.surface;
      surface?.scrollLink?.follow({ offset: 0, top: 0 });
      surface?.focus?.();
    });

    const scrollLink = panes.get(spot.paneId)?.surface?.scrollLink;
    if (scrollLink) {
      pillLife.add(
        scrollLink.onScroll(() => {
          if (performance.now() - arrivedAt > SCROLL_GRACE_MS) {
            dismiss(false);
          }
        }),
      );
    }

    pillLife.add(
      on("active-doc", () => {
        dismiss(true);
      }),
    );
    pillLife.add(
      on("layout", () => {
        if (!pill.isConnected || layout.focus !== spot.paneId) {
          dismiss(true);
        }
      }),
    );
  };

  lifetime.add(onResumed(show));
  lifetime.add(
    onEvent("setting_changed", ({ key }) => {
      if (settingTouches(key, (k) => k === RESUME_NOTE_KEY)) {
        void rereadSetting();
      }
    }),
  );
  if (options.initialEnabled === undefined) {
    void rereadSetting();
  }
  lifetime.add(() => dismiss(true));
}
