// Il selettore di icona: le figure del set, qualche emoji, un campo per
// incollarne una qualsiasi e il ritorno a «senza icona». Stava in `menu.ts`,
// che lo riesporta.

import { t } from "../i18n/strings";
import { composingKey } from "../kit/ime";
import { trapFocus } from "./a11y";
import { iconEl } from "./icons";
import { openLifetime, type Lifetime } from "./lifetime";
import { enterSurface, exitSurface } from "./motion";
import { figureLabel, figureValue, PAGE_FIGURES } from "./page-mark";

const ICON_PRESETS = [
  "📝", "📁", "🗂️", "📌", "⭐", "🔥", "💡", "📚", "🎯", "✅",
  "🧠", "🛠️", "🎨", "🎵", "🏠", "💼", "🌱", "✈️", "❤️", "🧪",
];

/// Un piccolo selettore accanto al punto del click: le figure monocrome del
/// set (`fub:<nome>`, vedi `page-mark.ts`) e qualche emoji pronta, ciascuna
/// sotto il suo titolo, un campo per incollarne una qualsiasi, e il ritorno a
/// "senza icona" (`null` al callback). `current` è il valore di oggi: il suo
/// bottone si dice premuto.
export function pickIcon(
  at: MouseEvent,
  onPick: (icon: string | null) => void,
  options: { readonly current?: string | null } = {},
): void {
  // Chiudere il precedente, non togliergli il nodo da sotto. La riga di prima
  // era `document.getElementById("icon-picker")?.remove()`: il selettore
  // spariva dallo schermo e il suo ascoltatore su `document` restava — e con
  // lui la trappola del fuoco, che è la parte che si sentiva, perché Escape
  // continuava a rispondere per un selettore che nessuno vedeva più.
  closePickIcon();
  const lifetime = openLifetime();
  iconLifetime = lifetime;
  const pop = document.createElement("div");
  pop.id = "icon-picker";
  pop.className = "icon-picker";
  pop.setAttribute("role", "dialog");
  // Modale: la trappola qui sotto tiene il fuoco dentro, ed Esc lo chiude.
  // Senza dirlo, chi ascolta crederebbe di poter uscire col Tab nella pagina.
  pop.setAttribute("aria-modal", "true");
  pop.setAttribute("aria-label", t("icons.choose"));
  pop.tabIndex = -1;
  pop.style.left = `${Math.min(at.clientX, window.innerWidth - 256)}px`;
  pop.style.top = `${at.clientY}px`;

  const close = () => {
    if (iconLifetime === lifetime) iconLifetime = null;
    lifetime.close();
  };
  const outside = (e: MouseEvent) => {
    if (!pop.contains(e.target as Node)) close();
  };
  const apply = (icon: string | null) => {
    close();
    onPick(icon);
  };
  const current = options.current?.trim() || null;

  /// Un gruppo col suo titolo: il titolo dà il nome alla griglia, per chi
  /// ascolta come per chi guarda.
  const group = (title: string, className: string): HTMLElement => {
    const heading = document.createElement("div");
    heading.className = "icon-picker-title";
    heading.id = `icon-picker-${className}`;
    heading.textContent = title;
    const grid = document.createElement("div");
    grid.className = `icon-grid ${className}`;
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-labelledby", heading.id);
    pop.append(heading, grid);
    return grid;
  };
  const choice = (grid: HTMLElement, value: string, label: string, content: Node): void => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.icon = value;
    b.append(content);
    b.setAttribute("aria-label", label);
    // Solo l'icona di oggi si dice premuta: le altre sono scelte, non
    // interruttori spenti.
    if (value === current) b.setAttribute("aria-pressed", "true");
    lifetime.listen(b, "click", () => apply(value));
    grid.appendChild(b);
  };

  const figures = group(t("icons.figures"), "icon-grid--figures");
  for (const name of PAGE_FIGURES) {
    const drawn = iconEl(name);
    if (drawn) choice(figures, figureValue(name), figureLabel(name), drawn);
  }
  const emoji = group(t("icons.emoji"), "icon-grid--emoji");
  for (const char of ICON_PRESETS) {
    // Un pulsante il cui unico contenuto è un'emoji prende il nome dal nome
    // Unicode del carattere, letto in inglese in mezzo a un'interfaccia
    // italiana. Un nome migliore vorrebbe una tabella di traduzioni che questa
    // shell non ha e che non è di questa voce; dichiarare esplicitamente
    // l'emoji come nome accessibile almeno rende l'annuncio **uno** e
    // prevedibile, invece di lasciarlo a come ciascun motore descrive i simboli.
    choice(emoji, char, char, document.createTextNode(char));
  }

  const input = document.createElement("input");
  input.placeholder = t("icons.any");
  // Il segnaposto non è un'etichetta: sparisce appena si scrive, e per chi
  // ascolta non c'è mai stato.
  input.setAttribute("aria-label", t("icons.any"));
  input.addEventListener("keydown", (e) => {
    if (composingKey(e)) return;
    if (e.key === "Enter" && input.value.trim()) apply(input.value.trim());
    else if (e.key === "Escape") close();
  });
  pop.appendChild(input);

  const remove = document.createElement("button");
  remove.className = "icon-none";
  remove.textContent = t("icons.none");
  remove.addEventListener("click", () => apply(null));
  pop.appendChild(remove);

  document.body.appendChild(pop);
  // Il selettore di icona è la stessa specie di superficie fissa effimera.
  lifetime.add(() => exitSurface(pop, () => pop.remove()));
  enterSurface(pop);
  // La trappola prima del `focus()` esplicito, e senza spostare il fuoco da
  // sé: lo metterebbe sul primo elemento — la prima emoji — mentre qui la cosa
  // giusta è il campo, che è ciò che permette di scriverne una qualsiasi senza
  // attraversare venti pulsanti.
  lifetime.add(trapFocus(pop, close, { moveFocus: false }));
  input.focus();
  lifetime.listen(document, "mousedown", outside, { capture: true });
}

/// Quanto vive il selettore di icona aperto, se ce n'è uno.
let iconLifetime: Lifetime | null = null;

/// Chiude il selettore di icona, se è aperto. Non è esportata perché nessuno
/// fuori di qui lo chiudeva prima; il posto che ne aveva bisogno era `pickIcon`
/// stessa, che è anche l'unico modo di aprirne un secondo.
function closePickIcon(): void {
  const lifetime = iconLifetime;
  iconLifetime = null;
  lifetime?.close();
}
