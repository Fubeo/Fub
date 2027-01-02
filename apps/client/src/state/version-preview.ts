// Anteprima di una versione storica direttamente sopra la pagina della nota (`PLAN.md` Piano 4 T7).
// Porting tipato di `histPreview`, `drawPreview`, `closePreview`, `diffSnap` (`PLAN-ui/history.js`).

import type { ActionRef } from "../host/contract";
import type { HistoryTreePreview } from "../host/contract-history";
import { resolvedLanguage, t } from "../i18n/strings";
import { composingKey } from "../kit/ime";
import { animate, DURATION, enter } from "../moto";
import { alignSequences, diffLines, MAX_CELLS, type DiffLine } from "../ui/compare";
import type { OnAction } from "../ui/custom";
import { iconEl } from "../ui/icons";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { setTooltip } from "../ui/tooltip";
import { isNoteDoc } from "./note-cards";

export interface VersionPreviewDeps {
  readonly hostFor: (doc: string) => HTMLElement | null;
  readonly dismissNotePeek?: () => void;
  readonly isNote?: (doc: string) => boolean;
  readonly renderMarkdownBody?: (container: HTMLElement, doc: string, text: string, life: Lifetime) => void;
  readonly renderStaticHtml?: (container: HTMLElement, doc: string, text: string) => void;
  readonly renderHeader?: (doc: string, text: string, life: Lifetime) => HTMLElement | null;
  readonly now?: () => number;
  /// Il riquadro `host` ha appena preso o lasciato `.is-version-preview`.
  readonly onHostChange?: (host: HTMLElement) => void;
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
    if (child.classList.contains("cm-fub-page") || child.classList.contains("block-frontmatter-unparsed")) {
      continue;
    }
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

function wrapRemovedBlock(docObj: Document, removed: HTMLElement, asListItem: boolean): HTMLElement {
  const outer = docObj.createElement(asListItem ? "li" : "div");
  outer.className = "dif-del";
  const gone = docObj.createElement(asListItem ? "span" : "div");
  gone.className = "dif-gone";
  if (asListItem) {
    gone.textContent = (removed.textContent ?? "").trim();
  } else {
    const clone = removed.cloneNode(true) as HTMLElement;
    clone.removeAttribute("id");
    gone.append(clone);
  }
  outer.append(gone);
  return outer;
}

/// Il confronto di un testo che non è una nota: il testo di adesso riga per
/// riga, con le righe aggiunte segnate e quelle sparite barrate al loro posto.
/// Capo e coda uguali restano fuori dal confronto, che costa il prodotto delle
/// righe: un registro lungo con una riga in più si confronta lo stesso.
export function fillLineDiff(pre: HTMLElement, thenText: string, nowText: string): void {
  const docObj = pre.ownerDocument;
  const then = thenText.split("\n");
  const now = nowText.split("\n");
  const shortest = Math.min(then.length, now.length);
  let head = 0;
  while (head < shortest && then[head] === now[head]) head += 1;
  let tail = 0;
  while (tail < shortest - head && then[then.length - 1 - tail] === now[now.length - 1 - tail]) tail += 1;

  const middle = changedLines(then.slice(head, then.length - tail), now.slice(head, now.length - tail));
  const lines = [
    ...now.slice(0, head).map((text) => ({ kind: "same" as const, text })),
    ...middle,
    ...now.slice(now.length - tail, now.length).map((text) => ({ kind: "same" as const, text })),
  ];

  pre.replaceChildren();
  let i = 0;
  while (i < lines.length) {
    const kind = lines[i]!.kind;
    let text = "";
    while (i < lines.length && lines[i]!.kind === kind) {
      text += i < lines.length - 1 ? `${lines[i]!.text}\n` : lines[i]!.text;
      i += 1;
    }
    if (kind === "same") {
      pre.append(text);
      continue;
    }
    const mark = docObj.createElement("span");
    mark.className = kind === "mine" ? "dif-add" : "dif-del";
    if (kind === "mine") {
      mark.textContent = text;
    } else {
      const gone = docObj.createElement("span");
      gone.className = "dif-gone";
      gone.textContent = text;
      mark.append(gone);
    }
    pre.append(mark);
  }
}

/// Le righe di mezzo, dove i due testi si separano. Un lato vuoto non è una
/// riga vuota: `"".split` ne darebbe una che nessuno ha scritto.
function changedLines(then: readonly string[], now: readonly string[]): DiffLine[] {
  if (then.length === 0) return now.map((text) => ({ kind: "mine", text }));
  if (now.length === 0) return then.map((text) => ({ kind: "theirs", text }));
  return diffLines(then.join("\n"), now.join("\n"));
}

/// Applica i segni `.dif-add`, `.dif-chg` e `.dif-del` (con contenuto dentro
/// `.dif-gone`) confrontando i blocchi di `thenText` contro quelli già montati
/// in `pageEl`.
export function applyBlockDiff(
  pageEl: HTMLElement,
  thenText: string,
  doc: string,
  renderScratch: (container: HTMLElement, doc: string, text: string) => void,
): void {
  const docObj = pageEl.ownerDocument;
  const scratch = docObj.createElement("div");
  renderScratch(scratch, doc, thenText);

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
  let lastAnchor: HTMLElement | null = null;
  while (i < ops.length) {
    const op = ops[i]!;
    if (op.kind === "same") {
      lastAnchor = op.b;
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
      lastAnchor = adds[k]!;
    }
    for (let k = paired; k < adds.length; k++) {
      adds[k]!.classList.add("dif-add");
      lastAnchor = adds[k]!;
    }
    if (dels.length > paired) {
      const remaining = dels.slice(paired);
      const inList = lastAnchor?.tagName === "LI" && lastAnchor.parentElement !== null;
      const inserted: HTMLElement[] = [];

      if (coalesce) {
        const outer = docObj.createElement(inList ? "li" : "div");
        outer.className = "dif-del";
        const gone = docObj.createElement(inList ? "span" : "p");
        gone.className = "dif-gone";
        gone.textContent = remaining.map((el) => (el.textContent ?? "").trim()).join("\n");
        outer.append(gone);
        inserted.push(outer);
      } else {
        for (const removed of remaining) {
          inserted.push(wrapRemovedBlock(docObj, removed, inList && removed.tagName === "LI"));
        }
      }

      for (const el of inserted) {
        if (lastAnchor && lastAnchor.parentElement) {
          const targetAnchor =
            el.tagName === "LI" || lastAnchor.parentElement === pageEl
              ? lastAnchor
              : lastAnchor.parentElement;
          targetAnchor.after(el);
        } else {
          pageEl.append(el);
        }
        lastAnchor = el;
      }
    }
  }
}

function formatSinceThen(added: number, removed: number): string {
  if (added > 0 && removed > 0) {
    return t("history.sinceThen", { add: String(added), del: String(removed) });
  }
  if (added > 0) {
    return t("history.sinceThenAdded", { add: String(added) });
  }
  if (removed > 0) {
    return t("history.sinceThenRemoved", { del: String(removed) });
  }
  return t("history.nothingChanged");
}

function measureTopOffset(targetHost: HTMLElement): number {
  const formatBar = targetHost.querySelector<HTMLElement>(":scope > .format-bar");
  if (formatBar && formatBar.offsetHeight > 0) return formatBar.offsetTop;
  const paneHead = targetHost.querySelector<HTMLElement>(":scope > .pane-head:not([hidden])");
  if (paneHead && paneHead.offsetHeight > 0) return paneHead.offsetTop + paneHead.offsetHeight;
  const paneTabs = targetHost.querySelector<HTMLElement>(":scope > .pane-tabs:not([hidden])");
  if (paneTabs && paneTabs.offsetHeight > 0) return paneTabs.offsetTop + paneTabs.offsetHeight;
  return formatBar ? formatBar.offsetTop : 0;
}

export function createVersionPreview(deps: VersionPreviewDeps): VersionPreviewHandle {
  const isNote = deps.isNote ?? isNoteDoc;
  const renderMarkdownBody =
    deps.renderMarkdownBody ?? ((container, doc, text) => defaultRenderBody(container, doc, text));
  const renderStaticHtml =
    deps.renderStaticHtml ?? ((container, doc, text) => defaultRenderBody(container, doc, text));

  let hostEl: HTMLElement | null = null;
  let overlayEl: HTMLElement | null = null;
  let inerted: HTMLElement[] = [];
  let prevFocus: HTMLElement | null = null;
  let sessionLife: Lifetime | null = null;
  let activeCloseRef: ActionRef | null = null;
  let activeOnAction: OnAction | null = null;
  let activeDocId: string | null = null;
  let activeTs: number | null = null;
  let escArmed = false;

  const teardown = (animateReveal: boolean): void => {
    sessionLife?.close();
    sessionLife = null;

    if (overlayEl) {
      overlayEl.remove();
      overlayEl = null;
    }
    if (hostEl) {
      hostEl.classList.remove("is-version-preview");
      deps.onHostChange?.(hostEl);
      for (const el of inerted) {
        el.inert = false;
        if (animateReveal) {
          animate(el, {
            from: { opacity: 0 },
            duration: DURATION.swap,
            easing: "cubic-bezier(0.25, 0.1, 0.25, 1)",
            whenReduced: "none",
          });
        }
      }
      hostEl = null;
    }
    inerted = [];
    activeCloseRef = null;
    activeOnAction = null;
    activeDocId = null;
    activeTs = null;
    escArmed = false;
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
    const sameVersion = wasOpen && activeDocId === doc && activeTs === preview.ts;
    const prevScrollTop = sameVersion
      ? (overlayEl?.querySelector<HTMLElement>(".version-preview-page")?.scrollTop ?? 0)
      : 0;

    if (!wasOpen) {
      teardown(false);
      prevFocus =
        targetHost.ownerDocument.activeElement instanceof HTMLElement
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
    activeDocId = doc;
    activeTs = preview.ts;
    escArmed = false;

    if (!wasOpen) {
      targetHost.classList.add("is-version-preview");
      inerted = Array.from(targetHost.children).filter(
        (child): child is HTMLElement =>
          child instanceof HTMLElement &&
          !child.inert &&
          !child.classList.contains("pane-head") &&
          !child.classList.contains("pane-tabs") &&
          !child.classList.contains("version-preview"),
      );
      for (const el of inerted) el.inert = true;
      deps.onHostChange?.(targetHost);
    }

    const root = docObj.createElement("div");
    root.className = "version-preview";
    root.setAttribute("role", "region");
    const when = formatVersionWhen(preview.ts, deps.now?.());
    root.setAttribute("aria-label", t("history.versionOf", { when }));
    root.style.setProperty("--version-preview-top", `${measureTopOffset(targetHost)}px`);

    // Banda superiore `.preview-banner`
    const banner = docObj.createElement("div");
    banner.className = "preview-banner";
    banner.setAttribute("role", "status");

    const eye = iconEl("eye");
    if (eye) banner.append(eye);

    const heading = docObj.createElement("b");
    heading.textContent = t("history.versionOf", { when });
    banner.append(heading);

    const meta = docObj.createElement("small");
    const parts: string[] = [];
    if (preview.note) parts.push(preview.note);
    if (preview.compare) {
      // Senza i conti il confronto non si è potuto fare: dire «niente di
      // diverso» sarebbe falso, e il perché sta nella pagina sotto.
      if (preview.added !== undefined && preview.removed !== undefined) {
        parts.push(formatSinceThen(preview.added, preview.removed));
      }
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
      // Stretta, la riga nasconde la scritta (`history.css`): il nome resta.
      cmpBtn.setAttribute("aria-label", t("history.compareNow"));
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
    restoreBtn.setAttribute("aria-label", t("history.restore"));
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
    // La pagina scorre e non ha controlli: senza un fermo di Tab, da tastiera
    // non si potrebbe leggere oltre lo schermo.
    page.tabIndex = 0;
    // `document`, non un'altra `region`: il riquadro attorno è già la regione
    // con questo nome, e due punti di riferimento uguali non si distinguono.
    page.setAttribute("role", "document");
    page.setAttribute("aria-label", t("history.versionOf", { when }));

    if (preview.kind !== "text") {
      const notice = docObj.createElement("p");
      notice.className = "version-preview-cannot-show";
      notice.textContent = t("history.cannotShow");
      page.append(notice);
    } else if (!isNote(doc)) {
      const pre = docObj.createElement("pre");
      if (preview.compare && preview.current !== undefined && preview.text !== undefined) {
        fillLineDiff(pre, preview.text, preview.current);
      } else {
        pre.textContent = preview.text ?? "";
      }
      page.append(pre);
    } else {
      page.classList.add("markdown-rendered");
      const shownText = preview.compare && preview.current !== undefined ? preview.current : (preview.text ?? "");
      renderMarkdownBody(page, doc, shownText, life);
      if (preview.compare && preview.current !== undefined && preview.text !== undefined) {
        applyBlockDiff(page, preview.text, doc, renderStaticHtml);
      }
      const header = deps.renderHeader?.(doc, shownText, life) ?? null;
      if (header) {
        header.dataset.mdPinned = "";
        const titleText = header.querySelector(".cm-fub-page-title")?.textContent?.trim() ?? "";
        const firstH1 = page.querySelector<HTMLElement>(":scope > h1:first-of-type");
        if (firstH1 && titleText && firstH1.textContent?.trim().toLocaleLowerCase() === titleText.toLocaleLowerCase()) {
          header.dataset.titleFold = "";
        }
        page.prepend(header);
      }
    }

    root.append(banner, page);
    targetHost.append(root);
    overlayEl = root;
    page.scrollTop = sameVersion ? prevScrollTop : 0;

    if (!wasOpen) {
      enter(banner, { from: { y: -6, opacity: 0 }, whenReduced: "none" });
    }
    if (!sameVersion) {
      enter(page, { from: { y: 6, opacity: 0 }, whenReduced: "none" });
    }

    life.listen(docObj, "pointerdown", () => {
      escArmed = false;
    });
    life.listen(docObj, "keydown", (ev) => {
      const ke = ev as KeyboardEvent;
      if (ke.key !== "Escape") {
        escArmed = false;
        return;
      }
      if (composingKey(ke)) return;
      if (ke.defaultPrevented && !escArmed) {
        escArmed = true;
        return;
      }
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
