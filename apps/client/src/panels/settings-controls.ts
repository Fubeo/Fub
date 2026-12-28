// I controlli delle voci dalla mappa (`piano/cornice-impostazioni`, T7):
// `cards`, `pick`, `step`, `action` e la gestione delle dipendenze (`dep`).
// Gli altri controlli (`segmented`, `switch`, `number`, `text`, `list`)
// restano in `settings-fields.ts` con tutte le invarianti R11.
import { api } from "../host/ipc";
import type { SettingEntry, SettingValue } from "../host/contract";
import { catalogFor, languageCurrent, resolvedLanguage, t, type Key } from "../i18n/strings";
import { SERIES_THEME_ID, THEME_KEY, currentThemeId, selectTheme } from "../theme/theme";
import { allCommands } from "../ui/commands";
import { iconEl } from "../ui/icons";
import { showContextMenu, type MenuItem } from "../ui/menu";
import { cardFigure } from "../shells/scrittoio/preferences/anteprima/figure";
import type { LayoutItem } from "./settings-layout";
import { optionLabel, parseSettingNumber, show, shownChoice, visibleChoices, type NumberProblem } from "./settings-model";
import { blockedRows, installRadioGroup, refuseRow, writeRow } from "./settings";

/// Disegna il controllo speciale dichiarato in `item.form`, oppure `null` se
/// la riga usa il controllo generico di `settings-fields.ts`.
export function renderMappedControl(
  entry: SettingEntry,
  item: LayoutItem,
  controlId: string,
): HTMLElement | null {
  if (item.form === "cards" && entry.spec.kind.kind === "choice") {
    return renderCardsControl(entry, item, controlId);
  }
  if (item.form === "pick" && entry.spec.kind.kind === "choice") {
    return renderPickControl(entry, controlId);
  }
  if (item.form === "step" && entry.spec.kind.kind === "number") {
    return renderStepControl(entry, item, controlId);
  }
  if (item.form === "action") {
    return renderActionControl(item, controlId);
  }
  return null;
}

/// La riga breve sotto il nome di una scelta, per le voci che ne hanno una
/// (`settings.card.<voce>.<scelta>` nel catalogo).
function cardNote(key: string, value: string): string | undefined {
  return catalogFor(languageCurrent())[`settings.card.${key}.${value}`];
}

/// Scrive una scelta. Il tema ha un gesto suo — sceglie una luce **della
/// serie**, e con essa il tema di serie — qualunque controllo lo mostri: un
/// valore fuori dalle scelte lo fa cadere in una tendina, e la tendina non deve
/// diventare una strada che salta `selectTheme`.
export function writeChoice(key: string, value: string): Promise<void> {
  return key === THEME_KEY
    ? selectTheme(SERIES_THEME_ID, value as "" | "light" | "dark")
    : api.setSetting(key, value);
}

/// Con un tema installato attivo nessuna delle luci della serie è quella
/// corrente.
export function themeChoiceElsewhere(key: string): boolean {
  return key === THEME_KEY && currentThemeId() !== SERIES_THEME_ID;
}

/// `cards`: radiogroup di card con figura e nota breve opzionale.
function renderCardsControl(entry: SettingEntry, item: LayoutItem, controlId: string): HTMLElement {
  const kind = entry.spec.kind;
  if (kind.kind !== "choice") return document.createElement("div");

  const options = visibleChoices(kind.options);
  const group = document.createElement("div");
  group.id = controlId;
  group.className = "setting-cards";
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-labelledby", `${controlId}-label`);
  if (item.art) group.dataset.art = item.art;
  // Quante card per fila lo decide la pelle dal loro numero; oltre le sei, o
  // con una scelta sola, dalla larghezza minima di una card.
  group.dataset.n = String(options.length);
  group.style.setProperty("--card-w", `${item.w ?? 148}px`);

  const current = themeChoiceElsewhere(entry.spec.key) ? null : shownChoice(entry);
  const disabled = blockedRows.has(entry.spec.key);
  for (const option of options) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "setting-card";
    btn.setAttribute("role", "radio");
    btn.dataset.choice = option.value;
    btn.setAttribute("aria-checked", String(option.value === current));
    btn.disabled = disabled;

    const figure = cardFigure(entry.spec.key, item.art, item.face, option.value);
    if (figure) btn.append(figure);

    const title = document.createElement("span");
    title.className = "setting-card-label";
    const label = optionLabel(option);
    const said = cardNote(entry.spec.key, option.value);
    // L'host scrive nome e spiegazione in una riga sola («Armonia — segue il
    // tema»): con la nota sotto, nel nome la spiegazione sarebbe doppia.
    title.textContent = said ? label.split(" — ")[0]! : label;
    btn.append(title);

    if (said) {
      const note = document.createElement("small");
      note.className = "setting-card-note";
      note.textContent = said;
      btn.append(note);
    }
    group.append(btn);
  }

  installRadioGroup(group, (selected) => {
    const value = selected.dataset.choice ?? "";
    const label = selected.querySelector(".setting-card-label")?.textContent ?? value;
    void writeRow(entry.spec.key, label, () => writeChoice(entry.spec.key, value));
  });
  return group;
}

/// `pick`: pulsante che apre il menu dell'app (`ui/menu.ts`) con `menuitemradio`.
function renderPickControl(entry: SettingEntry, controlId: string): HTMLElement {
  const kind = entry.spec.kind;
  if (kind.kind !== "choice") return document.createElement("div");

  const options = visibleChoices(kind.options);
  const current = shownChoice(entry);
  const currentOpt = options.find((o) => o.value === current);
  const btn = document.createElement("button");
  btn.id = controlId;
  btn.type = "button";
  btn.className = "setting-pick";
  btn.setAttribute("aria-haspopup", "menu");
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-labelledby", `${controlId}-label ${controlId}-value`);
  btn.disabled = blockedRows.has(entry.spec.key);

  const label = document.createElement("span");
  label.id = `${controlId}-value`;
  label.className = "setting-pick-label";
  label.textContent = currentOpt ? optionLabel(currentOpt) : t("settings.off_choices", { value: current });

  const arrow = document.createElement("span");
  arrow.className = "setting-pick-arrow";
  arrow.setAttribute("aria-hidden", "true");
  const chevron = iconEl("chevron-down");
  if (chevron) arrow.append(chevron);

  btn.append(label, arrow);

  const openMenu = (): void => {
    if (btn.disabled) return;
    btn.setAttribute("aria-expanded", "true");
    const items: MenuItem[] = options.map((opt) => {
      const text = optionLabel(opt);
      return {
        label: text,
        role: "menuitemradio",
        checked: opt.value === current,
        action: () => {
          if (opt.value === current) return;
          void writeRow(entry.spec.key, text, () => writeChoice(entry.spec.key, opt.value));
        },
      };
    });
    showContextMenu(btn, items, {
      label: entry.spec.label,
      onClose: () => {
        btn.setAttribute("aria-expanded", "false");
        if (btn.isConnected && !btn.disabled) btn.focus({ preventScroll: true });
      },
    });
  };

  btn.addEventListener("click", openMenu);
  btn.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    openMenu();
  });

  return btn;
}

/// `step`: meno, valore numerico modificabile (frecce, PagSu/PagGiù, Invio, blur)
/// con scala/unità opzionali, più.
function renderStepControl(entry: SettingEntry, item: LayoutItem, controlId: string): HTMLElement {
  const kind = entry.spec.kind;
  if (kind.kind !== "number") return document.createElement("div");

  const scale = item.scale ?? 1;
  const rawStep = item.step ?? (kind.min !== null && kind.max !== null && kind.max - kind.min <= 4 ? 0.1 : 1);
  const displayStep = rawStep * scale;
  const minRaw = kind.min;
  const maxRaw = kind.max;
  const currentRaw = typeof entry.value === "number" ? entry.value : kind.default;
  // Ultimo valore chiesto da questo controllo, anche mentre un salvataggio è in volo.
  let chosen = currentRaw;

  const formatDisplay = (raw: number): string => {
    const scaled = Number((raw * scale).toFixed(4));
    return String(scaled);
  };

  const clampRaw = (raw: number): number => {
    let next = raw;
    if (minRaw !== null && next < minRaw) next = minRaw;
    if (maxRaw !== null && next > maxRaw) next = maxRaw;
    return Number(next.toFixed(6));
  };

  const box = document.createElement("div");
  box.className = "setting-step";
  const disabled = blockedRows.has(entry.spec.key);

  const minus = document.createElement("button");
  minus.type = "button";
  minus.className = "setting-step-btn";
  minus.dataset.step = "minus";
  minus.textContent = "−";
  minus.setAttribute("aria-label", t("settings.step.decrease", { label: entry.spec.label }));
  minus.disabled = disabled || (minRaw !== null && currentRaw <= minRaw);

  const input = document.createElement("input");
  input.id = controlId;
  input.type = "text";
  input.inputMode = "decimal";
  input.className = "setting-step-input";
  input.value = formatDisplay(currentRaw);
  input.disabled = disabled;
  input.setAttribute("role", "spinbutton");
  input.setAttribute("aria-valuenow", formatDisplay(currentRaw));
  if (minRaw !== null) input.setAttribute("aria-valuemin", formatDisplay(minRaw));
  if (maxRaw !== null) input.setAttribute("aria-valuemax", formatDisplay(maxRaw));

  const plus = document.createElement("button");
  plus.type = "button";
  plus.className = "setting-step-btn";
  plus.dataset.step = "plus";
  plus.textContent = "+";
  plus.setAttribute("aria-label", t("settings.step.increase", { label: entry.spec.label }));
  plus.disabled = disabled || (maxRaw !== null && currentRaw >= maxRaw);

  const commitRaw = (raw: number): void => {
    const next = clampRaw(raw);
    input.value = formatDisplay(next);
    input.setAttribute("aria-valuenow", input.value);
    if (next === chosen) return;
    chosen = next;
    // Riaccende il pulsante spento sul bordo appena ci si allontana; spegnerlo resta al ridisegno.
    if (!disabled && minRaw !== null && next > minRaw) minus.disabled = false;
    if (!disabled && maxRaw !== null && next < maxRaw) plus.disabled = false;
    void writeRow(entry.spec.key, show(next), () => api.setSetting(entry.spec.key, next));
  };

  const NUMBER_ERROR: Record<NumberProblem["problem"], Key> = {
    empty: "settings.number.empty",
    syntax: "settings.number.syntax",
    finite: "settings.number.finite",
    precision: "settings.number.precision",
    ambiguous: "settings.number.ambiguous",
    min: "settings.number.min",
    max: "settings.number.max",
  };

  const parseInput = (): { readonly value: number } | NumberProblem => {
    const scaledKind = {
      kind: "number" as const,
      default: Number((kind.default * scale).toFixed(6)),
      min: minRaw !== null ? Number((minRaw * scale).toFixed(6)) : null,
      max: maxRaw !== null ? Number((maxRaw * scale).toFixed(6)) : null,
    };
    const parsed = parseSettingNumber(input.value, scaledKind, resolvedLanguage());
    if ("problem" in parsed) return parsed;
    return { value: Number((parsed.value / scale).toFixed(6)) };
  };

  // Se il testo è quello scritto dal controllo stesso si parte da `chosen` senza rileggerlo.
  const base = (): number => {
    if (input.value === formatDisplay(chosen)) return chosen;
    const parsed = parseInput();
    return "problem" in parsed ? chosen : parsed.value;
  };

  const commitText = (): void => {
    const parsed = parseInput();
    if ("problem" in parsed) {
      const msg = t(NUMBER_ERROR[parsed.problem], {
        min: minRaw !== null ? formatDisplay(minRaw) : "",
        max: maxRaw !== null ? formatDisplay(maxRaw) : "",
      });
      refuseRow(entry.spec.key, msg, input.value);
      return;
    }
    commitRaw(parsed.value);
  };

  minus.addEventListener("click", () => commitRaw(base() - rawStep));
  plus.addEventListener("click", () => commitRaw(base() + rawStep));
  input.addEventListener("change", commitText);
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      commitRaw(base() + rawStep);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      commitRaw(base() - rawStep);
    } else if (event.key === "PageUp") {
      event.preventDefault();
      commitRaw(base() + rawStep * 5);
    } else if (event.key === "PageDown") {
      event.preventDefault();
      commitRaw(base() - rawStep * 5);
    } else if (event.key === "Enter") {
      event.preventDefault();
      commitText();
    }
  });

  box.append(minus, input);
  if (item.unit) {
    const unit = document.createElement("span");
    unit.className = "setting-step-unit";
    unit.textContent = item.unit;
    unit.setAttribute("aria-hidden", "true");
    box.append(unit);
  }
  box.append(plus);
  box.dataset.stepDelta = String(displayStep);
  return box;
}

/// `action`: un pulsante che invoca `item.command` (nascosto se assente).
function renderActionControl(item: LayoutItem, controlId: string): HTMLElement {
  const btn = document.createElement("button");
  btn.id = controlId;
  btn.type = "button";
  btn.className = "settings-btn";
  const command = item.command ? allCommands().find((c) => c.id === item.command && c.run !== null) : undefined;
  if (!command) {
    btn.hidden = true;
    return btn;
  }
  btn.textContent = command.title;
  btn.addEventListener("click", () => {
    void command.run?.();
  });
  return btn;
}

/// Applica la dipendenza `item.dep` a una riga: se la chiave da cui dipende non
/// ha il valore atteso, spegne i controlli della riga e la marca `data-dep-off`.
export function applyDependency(
  rowEl: HTMLElement,
  item: LayoutItem | undefined,
  byKey: ReadonlyMap<string, SettingEntry>,
): void {
  if (!item?.dep) return;
  const [depKey, depVal] = item.dep;
  const depEntry = byKey.get(depKey);
  if (!depEntry) return;
  const active = depEntry.value === (depVal as SettingValue);
  if (active) {
    delete rowEl.dataset.depOff;
    return;
  }
  rowEl.dataset.depOff = "true";
  for (const ctrl of rowEl.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement>(
    "input, select, textarea, button",
  )) {
    ctrl.disabled = true;
  }
  const text = rowEl.querySelector(".setting-text");
  if (text && !text.querySelector(".setting-dep-note")) {
    const note = document.createElement("div");
    note.className = "setting-dep-note muted";
    note.textContent = t("settings.dep.requires" as Key, { name: depEntry.spec.label });
    text.append(note);
  }
}
