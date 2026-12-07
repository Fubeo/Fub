// Riga «Trova / Sostituisci» comune al documento e al foglio (`PLAN.md` T9).
// Porting fedele di `dxFindOpen` (`docx-cmd.js:629-653`) e `xlFindOpen` (`xlsx-ops.js:391-414`).
import { iconEl } from "../../ui/icons";
import type { Lifetime } from "../../ui/lifetime";
import { officeText } from "./strings";

export interface OfficeFindStatus {
  readonly current: number;
  readonly total: number;
}

export interface OfficeFindOptions {
  readonly canReplace: boolean;
  readonly onSearch: (query: string) => OfficeFindStatus;
  readonly onNext: () => OfficeFindStatus;
  readonly onPrev: () => OfficeFindStatus;
  readonly onReplaceOne?: (replacement: string) => OfficeFindStatus;
  readonly onReplaceAll?: (replacement: string) => OfficeFindStatus;
  readonly onClose: () => void;
  readonly lifetime: Lifetime;
}

export interface OfficeFindRowHandle {
  readonly element: HTMLElement;
  readonly input: HTMLInputElement;
  readonly replaceInput: HTMLInputElement;
  open(initialQuery?: string, showReplace?: boolean): void;
  close(): void;
  setStatus(status: OfficeFindStatus): void;
  isOpen(): boolean;
}

export function createOfficeFindRow(opts: OfficeFindOptions): OfficeFindRowHandle {
  const { lifetime } = opts;
  const doc = document;

  const root = doc.createElement("div");
  root.className = "of-find";
  root.setAttribute("role", "search");
  root.setAttribute("aria-label", officeText("findLabel"));
  root.hidden = true;

  // Prima riga: cerca + conteggio + prev/next + toggle replace + chiudi
  const row1 = doc.createElement("div");
  row1.className = "of-fr";

  const searchIcon = iconEl("search");
  if (searchIcon) row1.append(searchIcon);

  const input = doc.createElement("input");
  input.type = "search";
  input.className = "of-fi";
  input.placeholder = officeText("findPlaceholder");
  input.setAttribute("aria-label", officeText("findPlaceholder"));

  const countEl = doc.createElement("span");
  countEl.className = "of-fn";
  countEl.setAttribute("aria-live", "polite");

  const prevBtn = doc.createElement("button");
  prevBtn.type = "button";
  prevBtn.className = "gb";
  prevBtn.dataset.f = "prev";
  prevBtn.setAttribute("aria-label", officeText("prev"));
  prevBtn.disabled = true;
  prevBtn.textContent = "↑";

  const nextBtn = doc.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "gb";
  nextBtn.dataset.f = "next";
  nextBtn.setAttribute("aria-label", officeText("next"));
  nextBtn.disabled = true;
  nextBtn.textContent = "↓";

  const sep = doc.createElement("i");
  sep.className = "gsep";

  const repToggle = doc.createElement("button");
  repToggle.type = "button";
  repToggle.className = "gb";
  repToggle.dataset.f = "rep";
  repToggle.setAttribute("aria-expanded", "false");
  repToggle.setAttribute("aria-label", officeText("toggleReplace"));
  repToggle.hidden = !opts.canReplace;
  repToggle.textContent = "⇄";

  const closeBtn = doc.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "gb";
  closeBtn.dataset.f = "close";
  closeBtn.setAttribute("aria-label", officeText("close"));
  closeBtn.textContent = "×";

  row1.append(input, countEl, prevBtn, nextBtn, sep, repToggle, closeBtn);

  // Seconda riga: sostituisci (nascosta di serie)
  const row2 = doc.createElement("div");
  row2.className = "of-fr of-fr2";
  row2.hidden = true;

  const replaceInput = doc.createElement("input");
  replaceInput.type = "text";
  replaceInput.className = "of-fi";
  replaceInput.placeholder = officeText("replacePlaceholder");
  replaceInput.setAttribute("aria-label", officeText("replacePlaceholder"));

  const oneBtn = doc.createElement("button");
  oneBtn.type = "button";
  oneBtn.className = "of-btn";
  oneBtn.dataset.f = "one";
  oneBtn.textContent = officeText("replaceOne");
  oneBtn.disabled = true;

  const allBtn = doc.createElement("button");
  allBtn.type = "button";
  allBtn.className = "of-btn";
  allBtn.dataset.f = "all";
  allBtn.textContent = officeText("replaceAll");
  allBtn.disabled = true;

  row2.append(replaceInput, oneBtn, allBtn);
  root.append(row1, row2);

  let lastAnnounced = "";
  const setStatus = (status: OfficeFindStatus): void => {
    const q = input.value.trim();
    let label = "";
    if (q.length > 0) {
      label =
        status.total === 0
          ? officeText("noResults")
          : officeText("countOf", { cur: String(status.current), tot: String(status.total) });
    }
    // Evita di riscrivere la stessa stringa in `aria-live` ad ogni battuta.
    if (label !== lastAnnounced) {
      lastAnnounced = label;
      countEl.textContent = label;
    }
    const hasMatches = q.length > 0 && status.total > 0;
    prevBtn.disabled = !hasMatches;
    nextBtn.disabled = !hasMatches;
    oneBtn.disabled = !hasMatches || !opts.canReplace;
    allBtn.disabled = !hasMatches || !opts.canReplace;
  };

  const runSearch = (): void => {
    const q = input.value;
    if (!q.trim()) {
      setStatus({ current: 0, total: 0 });
      opts.onSearch("");
      return;
    }
    setStatus(opts.onSearch(q));
  };

  const close = (): void => {
    if (root.hidden) return;
    root.hidden = true;
    row2.hidden = true;
    repToggle.setAttribute("aria-expanded", "false");
    opts.onClose();
  };

  const open = (initialQuery?: string, showReplace = false): void => {
    root.hidden = false;
    if (initialQuery !== undefined) input.value = initialQuery;
    const openRep = opts.canReplace && showReplace;
    row2.hidden = !openRep;
    repToggle.setAttribute("aria-expanded", String(openRep));
    runSearch();
    input.focus();
    input.select();
  };

  lifetime.listen(input, "input", runSearch);
  lifetime.listen(input, "keydown", (e) => {
    const ke = e as KeyboardEvent;
    if (ke.key === "Enter") {
      ke.preventDefault();
      if (!input.value.trim()) return;
      setStatus(ke.shiftKey ? opts.onPrev() : opts.onNext());
    } else if (ke.key === "Escape") {
      ke.preventDefault();
      close();
    }
  });
  lifetime.listen(replaceInput, "keydown", (e) => {
    const ke = e as KeyboardEvent;
    if (ke.key === "Enter" && opts.onReplaceOne && !oneBtn.disabled) {
      ke.preventDefault();
      setStatus(opts.onReplaceOne(replaceInput.value));
    } else if (ke.key === "Escape") {
      ke.preventDefault();
      close();
    }
  });
  lifetime.listen(prevBtn, "click", () => setStatus(opts.onPrev()));
  lifetime.listen(nextBtn, "click", () => setStatus(opts.onNext()));
  lifetime.listen(repToggle, "click", () => {
    if (!opts.canReplace) return;
    const next = row2.hidden;
    row2.hidden = !next;
    repToggle.setAttribute("aria-expanded", String(next));
    if (next) replaceInput.focus();
  });
  lifetime.listen(oneBtn, "click", () => {
    if (opts.onReplaceOne) setStatus(opts.onReplaceOne(replaceInput.value));
  });
  lifetime.listen(allBtn, "click", () => {
    if (opts.onReplaceAll) setStatus(opts.onReplaceAll(replaceInput.value));
  });
  lifetime.listen(closeBtn, "click", close);

  return {
    element: root,
    input,
    replaceInput,
    open,
    close,
    setStatus,
    isOpen: () => !root.hidden,
  };
}
