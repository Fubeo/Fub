// Il pannello dell'icona della pagina, come `iconPicker` del prototipo
// «Fub, la cornice nuova» (PLAN-ui/editor.html, script 2842–2852; CSS 469,
// 473–474, 499–502, 527–530): piccolo, sotto l'icona; in cima le schede
// Figure ed Emoji e, a destra, «Togli»; sotto la ricerca e la griglia di
// otto colonne. La scelta si scrive nel frontmatter (`icon:`), il pannello
// si chiude, il fuoco torna sull'icona e l'avviso dice che cosa è stato
// scritto.
//
// Differenze volute dal prototipo, ognuna col suo motivo:
// - la ricerca filtra la scheda aperta (il prototipo la mostra e basta): le
//   figure per nome, le emoji coi loro nomi in italiano e in inglese;
// - le figure sono quelle del set di Fub (`PAGE_FIGURES`), le sole che
//   `icon: fub:<nome>` sa disegnare: un nome che l'app non conosce non si
//   scrive;
// - «Togli» c'è sempre ed è sempre acceso, come nel prototipo; in una nota
//   senza un'icona sua non scrive niente e l'avviso dice perché: non c'è
//   niente da togliere, o l'icona che si vede viene dal tipo e si cambia nella
//   nota del tipo (l'icona del tipo non sta nella nota). Il prototipo, che
//   non ha i tipi, diceva «Tolta l'icona» anche quando non c'era.
import { openPopover, type PopoverHandle } from "../../../../../kit";
import { composingKey } from "../../../../../kit/ime";
import { catalogLanguage, resolvedLanguage } from "../../../../../i18n/strings";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { iconEl } from "../../../../../ui/icons";
import { figureLabel, figureValue, PAGE_FIGURES, type PageFigure } from "../../../../../ui/page-mark";
import { matchEmoji } from "../completions";
import { liveStrings } from "../strings";
import { withCode } from "../../../../../ui/notify";
import type { PageData, PageHost } from "./header";

/// Le emoji della scheda prima di cercare: quelle del prototipo (`EMO`,
/// riga 2841), nello stesso ordine.
export const PICKER_EMOJI: readonly string[] = [
  "🌱", "🌿", "🌷", "🏛", "🖼", "🎨", "🧰", "📘", "📅", "🗓", "✏️", "📌", "⭐", "💡", "🔖", "🧭",
  "🎯", "📦", "🧪", "🗂", "📎", "🪴", "🏷", "🔔", "☕", "🚲", "🏔", "🌊", "🍋", "🧵", "🪵", "🔭",
];

/// Quante emoji trovate mostra la griglia: le stesse quattro righe di otto
/// della scheda prima di cercare, così il pannello non cambia misura
/// scrivendo.
const FOUND_LIMIT = 32;

type Tab = "figures" | "emoji";

/// Dove va il fuoco dopo una scelta: sull'icona della testata rifatta (il
/// prototipo lo rimette su `#picon`); senza icona, su «Aggiungi un'icona»;
/// se non c'è nemmeno quello, nel testo.
function focusAfter(host: PageHost, root: HTMLElement): void {
  const icon = root.isConnected ? root.querySelector<HTMLElement>("button.cm-fub-page-icon:not(:disabled)") : null;
  const add = root.isConnected ? root.querySelector<HTMLElement>(".cm-fub-page-tool[data-tool=icon]") : null;
  const target = icon ?? add;
  if (target) target.focus({ preventScroll: true });
  else host.focusText();
}

/// Apre il pannello dell'icona sotto `anchor`. `root` è la testata: si rifà
/// con la scrittura, e il fuoco torna sulla sua icona nuova.
export function openIconPicker(
  host: PageHost,
  anchor: HTMLElement,
  data: PageData,
  life: Lifetime,
  closed: () => void,
  root: HTMLElement,
): PopoverHandle {
  const own = openLifetime();
  let tab: Tab = "figures";
  let query = "";
  let first: string | null = null;
  let asked = 0;
  const language = catalogLanguage(resolvedLanguage()) === "it" ? "it" : "en";

  const body = document.createElement("div");
  body.className = "cm-fub-icon-picker";

  // Le schede (`.slash-tabs`): Figure ed Emoji sono schede vere; «Togli» sta
  // nella stessa riga, a destra, ma è un pulsante.
  const tabs = document.createElement("div");
  tabs.className = "cm-fub-icon-tabs";
  const tablist = document.createElement("div");
  tablist.className = "cm-fub-icon-tablist";
  tablist.setAttribute("role", "tablist");
  tablist.setAttribute("aria-label", liveStrings.t("page.icon.picker"));
  const tabButton = (which: Tab, text: string): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "tab");
    button.dataset.tab = which;
    button.textContent = text;
    own.listen(button, "click", () => {
      if (tab === which) return;
      tab = which;
      draw();
    });
    tablist.append(button);
    return button;
  };
  const figuresTab = tabButton("figures", liveStrings.t("page.icon.figures"));
  const emojiTab = tabButton("emoji", liveStrings.t("page.icon.emoji"));
  const gap = document.createElement("span");
  gap.className = "cm-fub-icon-tabs-gap";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "cm-fub-icon-remove";
  remove.textContent = liveStrings.t("page.icon.remove_short");
  remove.setAttribute("aria-label", liveStrings.t("page.icon.remove"));
  own.listen(remove, "click", () => {
    // Anche un valore che la testata non mostra (un path scritto da un'altra
    // app) è un'icona della nota, e «Togli» lo toglie.
    if (data.icon || host.currentProperty("icon")?.value.trim()) {
      choose(null);
      return;
    }
    // Niente da scrivere: il pannello si chiude e l'avviso dice com'è.
    popover.close();
    const typed = data.noteType?.state === "typed" && data.noteType.type.icon ? data.noteType.type : null;
    host.notify?.(typed ? liveStrings.t("page.icon.from_type", { type: typed.name }) : liveStrings.t("page.icon.nothing"), "info");
    focusAfter(host, root);
  });
  tabs.append(tablist, gap, remove);

  // La ricerca (`.m-s`): la lente e il campo nudo.
  const search = document.createElement("div");
  search.className = "cm-fub-icon-search";
  const lens = iconEl("search");
  lens?.setAttribute("aria-hidden", "true");
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = liveStrings.t("page.icon.search");
  input.setAttribute("aria-label", liveStrings.t("page.icon.search_label"));
  search.append(...(lens ? [lens] : []), input);

  // La griglia (`.ip-g`).
  const grid = document.createElement("div");
  grid.className = "cm-fub-icon-grid";
  grid.setAttribute("role", "tabpanel");
  body.append(tabs, search, grid);

  const choose = (value: string | null): void => {
    popover.close();
    host.writeProperty("icon", value);
    // L'avviso dice soltanto ciò che è stato scritto davvero: una voce che la
    // testata non sa riscrivere apre lo YAML, e allora niente avviso.
    const now = host.currentProperty("icon")?.value ?? null;
    if (value === null ? now === null || now === "" : now === value) {
      // Come il prototipo: la riga scritta si mostra com'è nel file.
      const message = value === null
        ? liveStrings.t("page.icon.removed")
        : withCode((m) => liveStrings.t(value.startsWith("fub:") ? "page.icon.written_figure" : "page.icon.written_emoji", m), { line: `icon: ${value}` });
      host.notify?.(message, "info");
    }
    focusAfter(host, root);
  };

  const choice = (content: Node | string, value: string, label: string | null): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.icon = value;
    if (typeof content === "string") button.textContent = content;
    else button.append(content);
    if (label) {
      button.setAttribute("aria-label", label);
      button.title = label;
    }
    if (value === data.icon) button.setAttribute("aria-pressed", "true");
    own.listen(button, "click", () => choose(value));
    return button;
  };

  const empty = (text: string): HTMLElement => {
    const none = document.createElement("p");
    none.className = "cm-fub-icon-empty";
    none.textContent = text;
    return none;
  };

  const drawFigures = (): void => {
    const wanted = query.trim().toLocaleLowerCase();
    const shown: { name: PageFigure; drawn: SVGElement }[] = [];
    for (const name of PAGE_FIGURES) {
      if (wanted !== "" && !figureLabel(name).toLocaleLowerCase().includes(wanted) && !name.includes(wanted)) continue;
      // Una figura che nessuno disegna adesso non si offre.
      const drawn = iconEl(name);
      if (drawn) shown.push({ name, drawn });
    }
    first = shown[0] ? figureValue(shown[0].name) : null;
    grid.replaceChildren(...shown.map(({ name, drawn }) => choice(drawn, figureValue(name), figureLabel(name))));
    if (shown.length === 0) grid.append(empty(liveStrings.t("page.icon.none_figure")));
  };

  const drawEmoji = (): void => {
    const question = ++asked;
    const text = query.trim();
    void import("../emoji-data").then(({ EMOJI }) => {
      if (question !== asked || own.closed || tab !== "emoji") return;
      const named = (char: string): string | null => {
        const entry = EMOJI.find((item) => item.char === char || item.char === char.replace(/️/g, ""));
        const name = entry ? (language === "it" ? entry.it : entry.en)[0] : undefined;
        return name ? name.replace(/_/g, " ") : null;
      };
      const found = text
        ? matchEmoji(EMOJI, text, language).slice(0, FOUND_LIMIT).map(({ char, name }) => ({ char, name: name.replace(/_/g, " ") }))
        : PICKER_EMOJI.map((char) => ({ char, name: named(char) }));
      first = found[0]?.char ?? null;
      grid.replaceChildren(...found.map(({ char, name }) => choice(char, char, name)));
      if (found.length === 0) grid.append(empty(liveStrings.t("page.icon.none")));
    }, () => {
      if (question !== asked || own.closed || tab !== "emoji") return;
      grid.replaceChildren(empty(liveStrings.t("page.icon.unavailable")));
    });
  };

  const draw = (): void => {
    figuresTab.setAttribute("aria-selected", String(tab === "figures"));
    emojiTab.setAttribute("aria-selected", String(tab === "emoji"));
    figuresTab.tabIndex = tab === "figures" ? 0 : -1;
    emojiTab.tabIndex = tab === "emoji" ? 0 : -1;
    grid.setAttribute("aria-label", liveStrings.t(tab === "figures" ? "page.icon.figures" : "page.icon.emoji"));
    first = null;
    if (tab === "figures") {
      asked++;
      drawFigures();
    } else {
      drawEmoji();
    }
  };

  own.listen(input, "input", () => {
    query = input.value;
    draw();
  });
  own.listen(input, "keydown", (event: KeyboardEvent) => {
    if (event.key !== "Enter" || composingKey(event)) return;
    event.preventDefault();
    if (first) choose(first);
  });
  // ← → fra le due schede, come una barra di schede.
  own.listen(tablist, "keydown", (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    tab = tab === "figures" ? "emoji" : "figures";
    draw();
    (tab === "figures" ? figuresTab : emojiTab).focus();
  });

  draw();
  const popover = openPopover({
    anchor,
    content: body,
    label: liveStrings.t("page.icon.picker"),
    placement: "bottom",
    align: "start",
    className: "cm-fub-page-popover cm-fub-icon-popover",
    lifetime: life,
    onClose: () => {
      own.close();
      closed();
    },
  });
  input.focus({ preventScroll: true });
  return popover;
}
