// La menubar applicativa: File, Modifica, Vista, Vai, Strumenti.
//
// Una menubar è un menu orizzontale di voci, ognuna delle quali apre un menu
// verticale sotto di sé. Non è una cosa che il web sa fare nativamente bene —
// il `<menu>` non ha la semantica, e le persone che navigano da tastiera
// perdono subito la via — quindi la costruiamo a mano, con i ruoli ARIA che
// la rendono navigabile (`menubar`, `menuitem`, `menu`, `menuitem`) e le
// scorciatoie che la rendono usabile (frecce, Escape, click).
//
// # Perché non registra comandi
//
// Le voci dei menu invocano comandi **già registrati** — `shell.vault.open`,
// `shell.palette` — e non ne dichiarano di nuovi. La dieta dei comandi di
// shell è chiusa, e un menu che inventasse i propri la violerebbe. Il menu è
// un lettore del registro, non un scrittore. Le view principali — il grafo è
// una di loro — entrano nel menu Vista allo stesso modo in cui entrano nella
// palette: dall'elenco che i componenti dichiarano, e non da una voce scritta
// qui.
//
// # La iniezione, e perché
//
// Il menu non importa `allCommands` né `startCommand`: lo farebbe dipendere
// dalla palette, e la palette importa il menu? No — ma i due moduli
// condividono la stessa domanda («dammi l'entry di questo id»), e cablarla
// qui vorrebbe dire sapere cosa fa la palette quando la esegue. Quindi
// `main.ts` inietta `run(id)`: il menu chiede, `main.ts` risolve ed esegue.
import { showContextMenu, closeContextMenu, type MenuItem } from "./menu";
import { t } from "../i18n/strings";
import type { ShellCommandId } from "./shell-keys.generated";
import { openLifetime, type Teardown } from "./lifetime";
import { openMenuSearch, type SearchableEntry } from "./app-menu-search";
import { composingKey } from "../kit/ime";

/// L'unica cosa che il menu chiede alla shell: esegui questo comando.
///
/// È una funzione e non un registro perché il menu non deve sapere chi
/// esegue — la palette, la tastiera, un altro menu — ma solo che **qualcuno
/// lo fa**. `main.ts` la costruisce da `allCommands` + `startCommand`, e la
/// passa qui dentro.
export interface MenuHost {
  run(id: ShellCommandId): void;
  /// La scorciatoia del comando come la si preme, se ne ha una: la mostra la
  /// voce accanto al nome, come in ogni menu che insegna le scorciatoie.
  shortcut?(id: ShellCommandId): string;
  /// Se il comando è dichiarato adesso. Lo chiedono solo le voci `optional`:
  /// senza questa risposta non compaiono.
  has?(id: ShellCommandId): boolean;
  /// Le view principali che si aprono senza argomenti, lette a ogni apertura
  /// del menu: un componente acceso o spento cambia l'elenco.
  views?(): readonly MenuView[];
  /// Le voci di «Nuovo ▸», l'elenco dei tipi del «+» dell'albero (S34), lette
  /// a ogni apertura del menu: un componente acceso o spento ne cambia
  /// l'elenco, e senza il comando del kernel la voce non c'è.
  creations?(): readonly MenuCreation[];
  /// Le importazioni dopo «Nuovo ▸» (oggi «Importa disegno…»), alle stesse
  /// condizioni.
  imports?(): readonly MenuView[];
  /// Snapshot completo e ripristino, se il kernel ha i comandi e un vault è
  /// aperto: comandi del kernel e non di shell, per questo arrivano da qui.
  vault?(): readonly MenuView[];
  /// Se la voce del comando è una scelta, e quale stato ha adesso: la modalità
  /// del foglio a fuoco è una fra tre, e il menu la spunta. Letta a ogni
  /// apertura.
  choice?(id: ShellCommandId): { readonly choice: "radio" | "checkbox"; readonly checked: boolean } | undefined;
  /// Il nome della voce adesso, quando dice dove porta: «Passa alla luce
  /// chiara» invece di «Cambia luce». Senza, il nome della voce resta quello
  /// del menu.
  label?(id: ShellCommandId): string | undefined;
}

/// Una view principale come voce del menu Vista: il nome già tradotto e il
/// gesto che la apre.
export interface MenuView {
  readonly label: string;
  run(): void;
}

/// Una creazione come voce di «Nuovo ▸»: il nome già tradotto, il gesto che
/// la fa partire e, se ne ha una, la scorciatoia («Nota», Ctrl+N); con
/// `separator` una riga prima della voce.
export interface MenuCreation extends MenuView {
  readonly hint?: string;
  readonly separator?: boolean;
  /// `true` se un'altra voce del menu fa già lo stesso gesto («Nuovo › Nota»
  /// è «Nuova nota»): la tendina la mostra, la ricerca una volta sola.
  readonly echoes?: boolean;
}


/// I cinque menu, nell'ordine canonico. Le voci sono i comandi di shell già
/// registrati — niente di nuovo, niente di cablato che il registro non sappia.
/// Le chiavi `titolo` sono i nomi dei menu stessi («File», «Vista») e
/// devono apparire come stringhe letterali nel sorgente, o il presidio
/// delle chiavi morte le dichiara morte.
/// Una voce è un comando di shell, o un click su un bottone che già c'è.
/// Impostazioni non è un comando di shell (la dieta è chiusa): è il bottone
/// `#open-settings`, e il menu lo preme invece di inventarsi un id.
/// `separator` mette una riga prima della voce, per raggruppare i gesti affini.
/// `optional` è una voce il cui comando non tutte le cornici dichiarano: c'è
/// solo dove il comando c'è, invece di restare una riga che non fa niente.
type MenuEntry = (
  | { label: string; command: ShellCommandId; optional?: boolean }
  | { label: string; click: string }
  /// Il posto delle view principali dichiarate: zero, una o più voci.
  | { views: true }
  /// Il posto di «Nuovo ▸», se ha almeno una voce.
  | { creations: true }
  /// Il posto delle importazioni: zero, una o più voci.
  | { imports: true }
  /// Il posto dei gesti sul vault intero (snapshot, ripristino).
  | { vault: true }
) & { separator?: boolean };

const MENU: { title: string; entries: MenuEntry[] }[] = [
  {
    title: "menu.file",
    entries: [
      { label: "menu.file.new_note", command: "shell.note.new" },
      { creations: true },
      { imports: true },
      { label: "menu.file.save", command: "shell.doc.save" },
      { label: "menu.file.open_vault", command: "shell.vault.open", separator: true },
      { vault: true },
      { label: "menu.file.reopen_tab", command: "shell.tab.reopen", separator: true },
      { label: "menu.file.close_tab", command: "shell.tab.close" },
      { label: "menu.tools.settings", command: "shell.settings", separator: true },
    ],
  },
  {
    title: "menu.edit",
    entries: [
      { label: "menu.edit.palette", command: "shell.palette" },
      { label: "menu.edit.doc_search", command: "shell.doc.search" },
    ],
  },
  {
    title: "menu.view",
    entries: [
      { label: "menu.view.files", command: "shell.panel.files" },
      { label: "menu.view.search", command: "shell.panel.search" },
      { views: true },
      { label: "menu.view.sidebar", command: "shell.sidebar.toggle", separator: true },
      { label: "menu.view.inspector", command: "shell.inspector.toggle" },
      { label: "menu.view.focus", command: "shell.focus.toggle" },
      { label: "menu.view.toolbar", command: "shell.toolbar.toggle" },
      { label: "menu.view.mode_live", command: "shell.mode.live", separator: true },
      { label: "menu.view.mode_source", command: "shell.mode.source" },
      { label: "menu.view.mode_reading", command: "shell.mode.reading" },
      { label: "menu.view.zoom_in", command: "shell.zoom.in", separator: true },
      { label: "menu.view.zoom_out", command: "shell.zoom.out" },
      { label: "menu.view.zoom_reset", command: "shell.zoom.reset" },
      { label: "menu.view.compact_more", command: "shell.chrome.compact.more", optional: true, separator: true },
      { label: "menu.view.compact_less", command: "shell.chrome.compact.less", optional: true },
      { label: "menu.view.compact_reset", command: "shell.chrome.compact.reset", optional: true },
      { label: "menu.view.light", command: "shell.light.toggle", optional: true, separator: true },
    ],
  },
  {
    title: "menu.go",
    entries: [
      { label: "menu.go.switcher", command: "shell.switcher" },
      // I modi del lanciatore, dove una cornice li dichiara: ogni strada che
      // ha un prefisso da scrivere ha anche una voce da leggere.
      { label: "launcher.command.search", command: "shell.launcher.search", optional: true },
      { label: "launcher.command.headings", command: "shell.launcher.headings", optional: true },
      { label: "launcher.command.line", command: "shell.launcher.line", optional: true },
      { label: "launcher.command.tags", command: "shell.launcher.tags", optional: true },
      { label: "menu.go.back", command: "shell.pane.back", separator: true },
      { label: "menu.go.forward", command: "shell.pane.forward" },
      { label: "menu.go.next_tab", command: "shell.tab.next", separator: true },
      { label: "menu.go.previous_tab", command: "shell.tab.previous" },
      { label: "menu.go.pane_left", command: "shell.pane.focus.left", optional: true, separator: true },
      { label: "menu.go.pane_right", command: "shell.pane.focus.right", optional: true },
      { label: "menu.go.pane_up", command: "shell.pane.focus.up", optional: true },
      { label: "menu.go.pane_down", command: "shell.pane.focus.down", optional: true },
    ],
  },
  { title: "menu.tools", entries: [{ label: "menu.tools.settings", command: "shell.settings" }] },
];
/// Il sesto posto della striscia non è un menu: è la ricerca fra le voci degli
/// altri cinque. Ha il suo pulsante, e per tastiera si raggiunge come gli altri.
const SEARCH_MENU = { title: "menu.search", entries: [] as MenuEntry[] };
const TOP_LEVEL = [...MENU, SEARCH_MENU];
const mountedMenus = new WeakMap<HTMLElement, Teardown>();
let activeMenuHost: MenuHost | null = null;

/// Costruisce le voci di un menu (usato sia dalla menubar sia da `appSubmenus`).
function buildMenuItems(
  entries: MenuEntry[],
  host: MenuHost,
  onAfterRun?: () => void,
  echoes?: WeakSet<MenuItem>,
): MenuItem[] {
  return entries.flatMap((v): MenuItem[] => {
    if ("creations" in v) {
      const creations = host.creations?.() ?? [];
      if (creations.length === 0) return [];
      return [{
        label: t("menu.file.new"),
        separator: v.separator,
        items: creations.map((creation) => {
          const item: MenuItem = {
            label: creation.label,
            hint: creation.hint,
            separator: creation.separator,
            run: () => {
              onAfterRun?.();
              creation.run();
            },
          };
          if (creation.echoes) echoes?.add(item);
          return item;
        }),
      }];
    }
    if ("views" in v || "imports" in v || "vault" in v) {
      const extra = "views" in v ? host.views?.() : "imports" in v ? host.imports?.() : host.vault?.();
      return (extra ?? []).map((view, i) => ({
        label: view.label,
        separator: i === 0 ? v.separator : undefined,
        run: () => {
          onAfterRun?.();
          view.run();
        },
      }));
    }
    if ("command" in v && v.optional && !host.has?.(v.command)) return [];
    const state = "command" in v ? host.choice?.(v.command) : undefined;
    return [{
      label: ("command" in v ? host.label?.(v.command) : undefined) ?? t(v.label as never),
      separator: v.separator,
      ...(state ? { choice: state.choice, checked: state.checked } : {}),
      hint: "command" in v ? host.shortcut?.(v.command) || undefined : undefined,
      run: () => {
        onAfterRun?.();
        if ("click" in v) {
          document.querySelector<HTMLElement>(v.click)?.click();
          return;
        }
        host.run(v.command);
      },
    }];
  });
}

/// L'host attualmente montato dal menu applicazione (usato dal menu di Fub sul computer).
export function currentMenuHost(): MenuHost | null {
  return activeMenuHost;
}

/// I cinque menu (File, Modifica, Vista, Vai, Strumenti) come voci con
/// sottomenu, costruiti con lo stesso costruttore della menubar (D10).
export function appSubmenus(host: MenuHost | null = activeMenuHost): MenuItem[] {
  if (!host) return [];
  return MENU.map((menu) => ({
    label: t(menu.title as never),
    items: buildMenuItems(menu.entries, host),
  }));
}

/// Monta la menubar. Torna gli smontaggi, perché gli ascoltatori che attacca
/// sul `document` (chiusura con click/Escape) vivono quanto la menubar, non
/// quanto la finestra: se un domani la menubar si smontasse, non restano.
///
/// La menubar apre una **`Lifetime` sua** invece di ricevere quella della finestra,
/// ed è la riga precedente detta in un tipo: una vita ricevuta durerebbe quanto
/// chi la presta, e questi due ascoltatori devono morire prima. La coppia
/// `addEventListener`/`removeEventListener` scritto a mano diceva la stessa
/// cosa e la diceva **a memoria** — la seconda metà si può dimenticare, e
/// `check-ascoltatori.mjs` esiste perché è già successo (0133).
export function mountAppMenu(host: MenuHost): Teardown {
  activeMenuHost = host;
  const menubar = document.getElementById("app-menu");
  if (!menubar) {
    return () => {
      if (activeMenuHost === host) activeMenuHost = null;
    };
  }
  mountedMenus.get(menubar)?.();
  // La vita degli ascoltatori globali di questa menubar: si chiude nello
  // smontaggio qui sotto, ed è l'unica cosa che li tiene.
  const lifetime = openLifetime();
  const buttons: HTMLButtonElement[] = [];
  let menuOpen: number | null = null;
  let menuGeneration = 0;
  let disposed = false;

  menubar.setAttribute("role", "menubar");
  menubar.setAttribute("aria-orientation", "horizontal");

  function setExpanded(index: number, open: boolean): void {
    buttons[index]?.setAttribute("aria-expanded", String(open));
  }

  function setTabStop(index: number): void {
    buttons.forEach((button, i) => {
      button.tabIndex = i === index ? 0 : -1;
    });
  }

  // La chiusura è la stessa qualunque sia il gesto che la provoca. Azzerare lo
  // stato prima della superficie evita che il callback di chiusura rientri qui.
  function close(): void {
    const index = menuOpen;
    if (index === null) {
      buttons.forEach((button) => {
        if (button.getAttribute("aria-expanded") === "true") {
          button.setAttribute("aria-expanded", "false");
        }
      });
      return;
    }
    menuOpen = null;
    menuGeneration += 1;
    setExpanded(index, false);
    closeContextMenu();
  }

  function focusTopLevel(index: number): void {
    const button = buttons[index];
    if (!button) return;
    const keepMenuOpen = menuOpen !== null;
    if (keepMenuOpen) close();
    setTabStop(index);
    button.focus();
    if (keepMenuOpen) openMenu(index, button);
  }

  function moveTopLevel(index: number, delta: number): void {
    const next = (index + delta + buttons.length) % buttons.length;
    focusTopLevel(next);
  }

  function onDocClick(e: MouseEvent): void {
    // Un clic dentro il menu aperto non è «fuori»: una voce che apre un
    // sottomenu («Nuovo ▸») non deve chiudere tutto, e una voce che esegue
    // chiude da sé.
    const target = e.target as Node;
    if (menubar?.contains(target)) return;
    if (target instanceof Element && target.closest(".context-menu")) return;
    close();
  }

  function onKey(e: KeyboardEvent): void {
    if (composingKey(e)) return;
    if (e.key === "Escape") {
      if (menuOpen !== null) {
        e.preventDefault();
        close();
      }
      return;
    }
    // Mentre una voce del sottomenu è focalizzata, Left/Right cambia il
    // sottomenu aperto; le frecce verticali sono gestite da menu.ts.
    if (menuOpen === null) return;
    // Una freccia che il menu ha già usato (→ su «Nuovo ▸» apre il sottomenu,
    // ← nel sottomenu torna alla voce) non cambia anche il menu della barra.
    if (e.defaultPrevented) return;
    const context = document.getElementById("context-menu");
    if (!context?.contains(e.target as Node)) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const current = menuOpen;
    const next = (current + (e.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
    const button = buttons[next];
    if (!button) return;
    close();
    setTabStop(next);
    button.focus();
    openMenu(next, button);
  }

  lifetime.listen(document, "click", onDocClick);
  lifetime.listen(document, "keydown", onKey);

  TOP_LEVEL.forEach((menu, i) => {
    const button = document.createElement("button");
    button.id = `app-menu-${i}`;
    button.setAttribute("role", "menuitem");
    button.setAttribute("aria-haspopup", menu === SEARCH_MENU ? "dialog" : "menu");
    button.setAttribute("aria-expanded", "false");
    button.type = "button";
    button.tabIndex = i === 0 ? 0 : -1;
    button.dataset.i18n = menu.title;
    button.textContent = t(menu.title as never);

    lifetime.listen(button, "focus", () => setTabStop(i));
    lifetime.listen(button, "click", (e) => {
      e.stopPropagation();
      button.focus();
      toggleMenu(i, button);
    });
    // Hover su un'altra voce mentre un menu è aperto: passa a quella, come
    // ogni menubar che l'utente abbia mai usato. È il gesto che chi cerca
    // «Vista» fa dopo aver aperto «File» senza chiuderlo.
    lifetime.listen(button, "mouseenter", () => {
      if (menuOpen !== null && menuOpen !== i && menu !== SEARCH_MENU) toggleMenu(i, button);
    });
    lifetime.listen(button, "keydown", (e) => {
      switch (e.key) {
        case "ArrowLeft":
          e.preventDefault();
          moveTopLevel(i, -1);
          break;
        case "ArrowRight":
          e.preventDefault();
          moveTopLevel(i, 1);
          break;
        case "Home":
          e.preventDefault();
          focusTopLevel(0);
          break;
        case "End":
          e.preventDefault();
          focusTopLevel(buttons.length - 1);
          break;
        case "ArrowDown":
          e.preventDefault();
          openMenu(i, button);
          break;
        case "ArrowUp":
          e.preventDefault();
          openMenu(i, button, true);
          break;
      }
    });

    buttons.push(button);
    menubar.append(button);
  });

  /// Le voci di un menu come le vede chi le sceglie: lo stesso costruttore per
  /// la tendina e per la ricerca, perché scegliere da una o dall'altra è lo
  /// stesso gesto.
  /// Le voci di «Nuovo ▸» che ripetono un'altra voce: la ricerca le salta.
  const echoes = new WeakSet<MenuItem>();

  function itemsOf(entries: MenuEntry[]): MenuItem[] {
    return buildMenuItems(entries, host, close, echoes);
  }

  /// Tutte le voci di tutti i menu, una volta sola ciascuna (Impostazioni sta
  /// in due), col nome del menu davanti.
  function searchable(): SearchableEntry[] {
    const seen = new Set<string>();
    // Le voci di un sottomenu («Nuovo ▸») si trovano col nome del sottomenu
    // davanti: «Nuovo › Cartella». Quelle che ripetono un'altra voce no.
    const flat = (item: MenuItem): MenuItem[] =>
      Array.isArray(item.items)
        ? (item.items as readonly MenuItem[]).filter((child) => !echoes.has(child)).map((child) => ({ ...child, label: `${item.label} › ${child.label}` }))
        : [item];
    return MENU.flatMap((menu) =>
      itemsOf(menu.entries)
        .flatMap(flat)
        .filter((item) => !seen.has(item.label) && seen.add(item.label))
        .map((item) => ({ group: t(menu.title as never), item })),
    );
  }

  let stopSearch: (() => void) | null = null;
  function toggleSearch(button: HTMLButtonElement): void {
    if (stopSearch) {
      stopSearch();
      return;
    }
    if (menuOpen !== null) close();
    button.setAttribute("aria-expanded", "true");
    stopSearch = openMenuSearch({
      anchor: button,
      entries: searchable(),
      onClose: () => {
        stopSearch = null;
        button.setAttribute("aria-expanded", "false");
      },
    });
  }

  function toggleMenu(index: number, button: HTMLButtonElement): void {
    button.focus();
    setTabStop(index);
    if (index >= MENU.length) {
      toggleSearch(button);
      return;
    }
    stopSearch?.();
    if (menuOpen === index && document.getElementById("context-menu")) {
      close();
      return;
    }
    if (menuOpen !== null) close();
    openMenu(index, button);
  }

  function openMenu(index: number, button: HTMLButtonElement, last = false): void {
    if (index >= MENU.length) {
      setTabStop(index);
      button.focus();
      if (!stopSearch) toggleSearch(button);
      return;
    }
    stopSearch?.();
    const existing = document.getElementById("context-menu");
    if (menuOpen === index && existing) {
      const entries = existing.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
      (last ? entries[entries.length - 1] : entries[0])?.focus();
      return;
    }
    if (menuOpen !== null) close();
    setTabStop(index);
    button.focus();
    menuOpen = index;
    setExpanded(index, true);
    const generation = ++menuGeneration;

    const items = itemsOf(MENU[index]!.entries);
    // Il menu si apre sotto la voce, e non nel punto del click: una menubar
    // ha i menu allineati ai bottoni, e aprirli dove capita sarebbe un menu
    // che salta. `showContextMenu` usa `clientX/clientY`, quindi costruiamo
    // un evento finto dalla posizione del bottone.
    const rect = button.getBoundingClientRect();
    const fake = new MouseEvent("click", {
      clientX: rect.left,
      clientY: rect.bottom,
    });
    showContextMenu(fake, items, {
      labelledBy: button.id,
      onClose: () => {
        // Escape, click fuori e una seconda superficie chiudono il menu senza
        // passare da `close`: il callback impedisce che aria-expanded resti
        // appesa a true e che il click successivo richieda due tentativi.
        if (menuOpen !== index || menuGeneration !== generation) return;
        menuOpen = null;
        menuGeneration += 1;
        setExpanded(index, false);
      },
    });
    const opened = document.getElementById("context-menu");
    if (last) {
      const menuItems = opened?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
      (menuItems?.[menuItems.length - 1])?.focus();
    }
  }

  let teardown: Teardown;
  teardown = () => {
    if (disposed) return;
    disposed = true;
    stopSearch?.();
    close();
    lifetime.close();
    buttons.forEach((button) => button.setAttribute("aria-expanded", "false"));
    buttons.forEach((button) => button.remove());
    if (mountedMenus.get(menubar) === teardown) mountedMenus.delete(menubar);
    if (activeMenuHost === host) activeMenuHost = null;
  };
  mountedMenus.set(menubar, teardown);
  return teardown;
}