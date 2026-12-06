// Anteprima di una versione storica direttamente sopra la pagina della nota (`PLAN.md` Piano 4 T7).
// Porting tipato di `histPreview`, `drawPreview`, `closePreview`, `diffSnap` (`PLAN-ui/history.js`).

import type { ActionRef } from "../host/contract";
import type { HistoryTreePreview } from "../host/contract-history";
import { resolvedLanguage, t } from "../i18n/strings";
import { composingKey } from "../kit/ime";
import { DURATION, enter } from "../moto";
import type { OnAction } from "../ui/custom";
import { iconEl } from "../ui/icons";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { alignSequences, MAX_CELLS } from "../ui/compare";
import { setTooltip } from "../ui/tooltip";

export interface VersionPreviewDeps {
  readonly hostFor: (doc: string) => HTMLElement | null;
  readonly dismissNotePeek?: () => void;
  readonly renderMarkdownBody?: (container: HTMLElement, doc: string, text: string) => void;
  readonly now?: () => number;
}

export interface VersionPreviewHandle {
  show(preview: HistoryTreePreview, doc: string, onAction: OnAction): void;
  hide(): void;
  isOpen(): boolean;
  dispose(): void;
}

const DAY_MS = 86_400_000;
const DIFF_COALESCE_LIMIT = 300;

export function formatVersionTime(tsMs: number): string {
  return new Date(tsMs).toLocaleTimeString(resolvedLanguage(), {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatVersionDay(tsMs: number, nowMs = Date.now()): string {
  const a = new Date(tsMs);
  const b = new Date(nowMs);
  const d = Math.round(
    (new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime() -
      new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime()) /
      DAY_MS,
  );
  if (d === 0) return t("history.today");
  if (d === 1) return t("history.yesterday");
  return a
    .toLocaleDateString(resolvedLanguage(), {
      weekday: "short",
      day: "numeric",
      month: "short",
    })
    .replace(".", "");
}

export function formatVersionWhen(tsMs: number, nowMs = Date.now()): string {
  return `${formatVersionDay(tsMs, nowMs)}, ${formatVersionTime(tsMs)}`;
}

function defaultRenderBody(container: HTMLElement, _doc: string, text: string): void {
  container.replaceChildren();
  const doc = container.ownerDocument;
  const paragraphs = text.split(/\n{2,}/);
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      const ul = doc.createElement("ul");
      for (const line of trimmed.split("\n")) {
        const li = doc.createElement("li");
        li.textContent = line.replace(/^[-*]\s+/, "");
        ul.append(li);
      }
      container.append(ul);
    } else {
      const p = doc.createElement("p");
      p.textContent = trimmed;
      container.append(p);
    }
  }
}

function collectDiffBlocks(root: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const child of Array.from(root.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.tagName === "UL" || child.tagName === "OL") {
      for (const li of Array.from(child.querySelectorAll<HTMLElement>(":scope > li"))) {
        out.push(li);
      }
    } else {
      out.push(child);
    }
  }
  return out;
}

/// Applica i segni `.dif-add`, `.dif-chg` e `.dif-del` (dentro `.dif-gone`)
/// confrontando i blocchi di `thenText` contro quelli già montati in `pageEl`.
export function applyBlockDiff(
  pageEl: HTMLElement,
  thenText: string,
  doc: string,
  renderBody: (container: HTMLElement, doc: string, text: string) => void,
): void {
  const scratch = pageEl.ownerDocument.createElement("div");
  renderBody(scratch, doc, thenText);

  const thenBlocks = collectDiffBlocks(scratch);
  const nowBlocks = collectDiffBlocks(pageEl);
  if (thenBlocks.length * nowBlocks.length > MAX_CELLS) return;

  const ops = alignSequences(
    thenBlocks,
    nowBlocks,
    (a, b) => (a.textContent ?? "").trim() === (b.textContent ?? "").trim(),
  );
  if (!ops) return;

  const changedCount = ops.filter((op) => op.kind !== "same").length;
  const coalesce = changedCount > DIFF_COALESCE_LIMIT;

  let i = 0;
  let lastInserted: HTMLElement | null = null;
  while (i < ops.length) {
    const op = ops[i]!;
    if (op.kind === "same") {
      lastInserted = op.b;
      i += 1;
      continue;
    }

    const dels: HTMLElement[] = [];
    const adds: HTMLElement[] = [];
    while (i < ops.length && ops[i]!.kind === "del") {
      dels.push((ops[i]! as { kind: "del"; value: HTMLElement }).value);
      i += 1;
    }
    while (i < ops.length && ops[i]!.kind === "add") {
      adds.push((ops[i]! as { kind: "add"; value: HTMLElement }).value);
      i += 1;
    }

    const paired = Math.min(dels.length, adds.length);
    for (let k = 0; k < paired; k++) {
      adds[k]!.classList.add("dif-chg");
      lastInserted = adds[k]!;
    }
    for (let k = paired; k < adds.length; k++) {
      adds[k]!.classList.add("dif-add");
      lastInserted = adds[k]!;
    }
    if (dels.length > paired) {
      const remaining = dels.slice(paired);
      const gone = pageEl.ownerDocument.createElement("div");
      gone.className = "dif-gone";
      if (coalesce) {
        const merged = pageEl.ownerDocument.createElement("p");
        merged.className = "dif-del";
        merged.textContent = remaining.map((el) => (el.textContent ?? "").trim()).join("\n");
        gone.append(merged);
      } else {
        for (const removed of remaining) {
          const clone = removed.cloneNode(true) as HTMLElement;
          clone.classList.add("dif-del");
          gone.append(clone);
        }
      }
      if (lastInserted && lastInserted.parentElement === pageEl) {
        lastInserted.after(gone);
      } else {
        pageEl.append(gone);
      }
      lastInserted = gone;
    }
  }
}

export function createVersionPreview(deps: VersionPreviewDeps): VersionPreviewHandle {
  const renderBody = deps.renderMarkdownBody ?? defaultRenderBody;
  let hostEl: HTMLElement | null = null;
  let overlayEl: HTMLElement | null = null;
  let inerted: HTMLElement[] = [];
  let prevFocus: HTMLElement | null = null;
  let sessionLife: Lifetime | null = null;
  let activeCloseRef: ActionRef | null = null;
  let activeOnAction: OnAction | null = null;

  const teardown = (animateReveal: boolean): void => {
    sessionLife?.close();
    sessionLife = null;

    if (overlayEl) {
      overlayEl.remove();
      overlayEl = null;
    }
    if (hostEl) {
      hostEl.classList.remove("is-version-preview");
      for (const el of inerted) {
        el.inert = false;
        if (animateReveal && typeof el.animate === "function") {
          el.animate([{ opacity: 0.4 }, { opacity: 1 }], {
            duration: DURATION.swap,
            easing: "cubic-bezier(0.25, 0.1, 0.25, 1)",
          });
        }
      }
      hostEl = null;
    }
    inerted = [];
    activeCloseRef = null;
    activeOnAction = null;
    if (prevFocus && prevFocus.isConnected) {
      prevFocus.focus();
    }
    prevFocus = null;
  };

  const show = (preview: HistoryTreePreview, doc: string, onAction: OnAction): void => {
    const targetHost = deps.hostFor(doc);
    if (!targetHost) return;

    deps.dismissNotePeek?.();
    const wasOpen = overlayEl !== null && hostEl === targetHost;
    if (!wasOpen) {
      teardown(false);
      prevFocus = targetHost.ownerDocument.activeElement instanceof HTMLElement
        ? targetHost.ownerDocument.activeElement
        : null;
    } else {
      sessionLife?.close();
      overlayEl?.remove();
    }

    const docObj = targetHost.ownerDocument;
    const life = openLifetime();
    sessionLife = life;
    hostEl = targetHost;
    activeCloseRef = preview.close;
    activeOnAction = onAction;

    if (!wasOpen) {
      targetHost.classList.add("is-version-preview");
      inerted = Array.from(targetHost.children).filter(
        (child): child is HTMLElement => child instanceof HTMLElement && !child.inert,
      );
      for (const el of inerted) el.inert = true;
    }

    const root = docObj.createElement("div");
    root.className = "version-preview";
    root.setAttribute("role", "region");
    const when = formatVersionWhen(preview.ts, deps.now?.());
    root.setAttribute("aria-label", t("history.versionOf", { when }));

    const formatBar = targetHost.querySelector<HTMLElement>(".format-bar");
    if (formatBar) {
      root.style.setProperty("--version-preview-top", `${formatBar.offsetTop}px`);
    }

    // Banda superiore `.preview-banner`
    const banner = docObj.createElement("div");
    banner.className = "preview-banner";

    const eye = iconEl("eye");
    if (eye) banner.append(eye);

    const heading = docObj.createElement("b");
    heading.textContent = t("history.versionOf", { when });
    banner.append(heading);

    const meta = docObj.createElement("small");
    const parts: string[] = [];
    if (preview.note) parts.push(preview.note);
    if (preview.compare) {
      const added = preview.added ?? 0;
      const removed = preview.removed ?? 0;
      parts.push(
        added > 0 || removed > 0
          ? t("history.sinceThen", { add: String(added), del: String(removed) })
          : t("history.nothingChanged"),
      );
    } else if (preview.words !== undefined) {
      parts.push(t("history.wordsReadOnly", { n: String(preview.words) }));
    }
    meta.textContent = parts.join(" · ");
    banner.append(meta);

    const grow = docObj.createElement("span");
    grow.className = "grow";
    banner.append(grow);

    if (preview.toggle) {
      const cmpBtn = docObj.createElement("button");
      cmpBtn.type = "button";
      cmpBtn.className = "preview-banner-btn";
      cmpBtn.dataset.action = "toggle";
      cmpBtn.setAttribute("aria-pressed", String(preview.compare));
      const ico = iconEl("compare");
      if (ico) cmpBtn.append(ico);
      const lbl = docObj.createElement("span");
      lbl.textContent = t("history.compareNow");
      cmpBtn.append(lbl);
      const toggleRef = preview.toggle;
      life.listen(cmpBtn, "click", () => onAction(toggleRef, []));
      banner.append(cmpBtn);
    }

    const restoreBtn = docObj.createElement("button");
    restoreBtn.type = "button";
    restoreBtn.className = "preview-banner-btn is-primary";
    restoreBtn.dataset.action = "restore";
    const rIco = iconEl("version-restore");
    if (rIco) restoreBtn.append(rIco);
    const rLbl = docObj.createElement("span");
    rLbl.textContent = t("history.restore");
    restoreBtn.append(rLbl);
    life.listen(restoreBtn, "click", () => onAction(preview.restore, []));
    banner.append(restoreBtn);

    if (preview.copy) {
      const copyBtn = docObj.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "preview-banner-btn is-icon";
      copyBtn.dataset.action = "copy";
      copyBtn.setAttribute("aria-label", t("history.copyText"));
      setTooltip(copyBtn, t("history.copyText"));
      const cIco = iconEl("copy");
      if (cIco) copyBtn.append(cIco);
      const copyRef = preview.copy;
      life.listen(copyBtn, "click", () => onAction(copyRef, []));
      banner.append(copyBtn);
    }

    const closeBtn = docObj.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "preview-banner-btn is-icon";
    closeBtn.dataset.action = "close";
    closeBtn.setAttribute("aria-label", t("history.closePreview"));
    setTooltip(closeBtn, `${t("history.close")}|Esc`);
    const xIco = iconEl("close");
    if (xIco) closeBtn.append(xIco);
    life.listen(closeBtn, "click", () => {
      const ref = activeCloseRef;
      const fn = activeOnAction;
      teardown(true);
      if (ref && fn) fn(ref, []);
    });
    banner.append(closeBtn);

    // Corpo pagina `.version-preview-page`
    const page = docObj.createElement("article");
    page.className = "version-preview-page";

    if (preview.kind !== "text") {
      const notice = docObj.createElement("p");
      notice.className = "version-preview-cannot-show";
      notice.textContent = t("history.cannotShow");
      page.append(notice);
    } else if (preview.compare && preview.current !== undefined && preview.text !== undefined) {
      renderBody(page, doc, preview.current);
      applyBlockDiff(page, preview.text, doc, renderBody);
    } else {
      renderBody(page, doc, preview.text ?? "");
    }

    root.append(banner, page);
    targetHost.append(root);
    overlayEl = root;

    if (!wasOpen) {
      enter(banner, { from: { y: -6 }, whenReduced: "none" });
    }
    enter(page, { from: { y: 6 }, whenReduced: "none" });

    life.listen(docObj, "keydown", (ev) => {
      const ke = ev as KeyboardEvent;
      if (ke.key !== "Escape" || composingKey(ke)) return;
      ke.preventDefault();
      ke.stopPropagation();
      const ref = activeCloseRef;
      const fn = activeOnAction;
      teardown(true);
      if (ref && fn) fn(ref, []);
    });
  };

  return {
    show,
    hide: () => teardown(true),
    isOpen: () => overlayEl !== null,
    dispose: () => teardown(false),
  };
}
