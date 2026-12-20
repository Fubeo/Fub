// Il marchio apre il menu dell'applicazione.
//
// Il menu è quello di `ui/app-menu.ts`, costruito dal registro dei comandi:
// qui c'è solo come si presenta. A riposo non occupa la barra; aperto è una
// striscia che copre l'ala sinistra, e le sue tendine restano quelle di sempre.
// Lo stato vive in una classe sola, `open` su `#app-menu`, che anche
// `ui/titlebar.ts` sa togliere: chi la cambia, il marchio lo viene a sapere.
//
// Sul telefono in piedi il marchio non si vede (`mobile/mobile.css`): le voci
// del menu sono comandi, e la pillola apre il lanciatore che li esegue tutti.
// Il bottone resta nel DOM, ma il fuoco non ci torna mai: ripiega sulla pillola.
import { t } from "../../../i18n/strings";
import { state } from "../../../state/store";
import { currentMenuHost } from "../../../ui/app-menu";
import type { Lifetime } from "../../../ui/lifetime";
import { closeContextMenu, showContextMenu, type MenuItem } from "../../../ui/menu";
import { enterSurface, exitSurface } from "../../../ui/motion";
import { readKeys } from "../../../ui/key-reading";
import { byId, follow } from "./dom";

/** Lo spazio fra il marchio e la prima voce del menu. */
const BRAND_GAP = 4;

/** Sulla barra: la striscia aperta arriva sopra il campo centrale, che si toglie. */
export const COVERS_PILL = "data-menu-covers-pill";

/** Il telefono in piedi, dove `mobile/mobile.css` toglie il marchio dalla barra. */
export const BRAND_HIDDEN_QUERY = "(max-width: 599px)";

/// Se un nodo si vede: un fuoco dato a un nodo nascosto finisce sul `body`.
/// `checkVisibility` guarda anche gli antenati; dove manca resta il `display`.
function shown(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  if (typeof el.checkVisibility === "function") return el.checkVisibility();
  return getComputedStyle(el).display !== "none";
}

/// Costruisce le voci del menu di Fub sul computer, come `MENUS.app` del
/// simulatore (`menus.js`): un elenco piatto, ogni voce con la sua icona,
/// le azioni rapide (solo quelle disponibili adesso), poi Impostazioni e Aiuto.
/// La scorciatoia si legge solo su «Cerca o esegui…», la porta di tutti gli
/// altri comandi: niente sottomenu File/Modifica/Vista/Vai/Strumenti (scelta
/// del manutentore, 2026-12-07). Le due voci del simulatore sui piani di
/// lavoro («Il piano dell'editor», «I piani di PDF e foto») sono del
/// prototipo e non esistono nell'app.
export function brandMenuItems(): MenuItem[] {
  const host = currentMenuHost();
  const hasVault = state.vaultRoot !== "";
  const items: MenuItem[] = [];

  if (hasVault) {
    items.push({
      label: t("menu.file.new_note"),
      icon: "compose",
      run: () => host?.run("shell.note.new"),
    });
    const drawing = host?.creations?.().find((c) => /disegn|draw/i.test(c.label));
    if (drawing) {
      items.push({
        label: t("finestra.brand.new_drawing"),
        icon: "layers",
        run: () => drawing.run(),
      });
    }
  }

  const searchCmd = hasVault ? "shell.switcher" : "shell.palette";
  items.push({
    label: t("finestra.brand.search"),
    icon: "search",
    hint: readKeys(host?.shortcut?.(searchCmd) ?? "") || undefined,
    run: () => host?.run(searchCmd),
  });

  if (hasVault) {
    const views = host?.views?.() ?? [];
    const graph = views.find((v) => /grafo|graph/i.test(v.label));
    if (graph) {
      items.push({
        label: t("finestra.brand.graph"),
        icon: "graph",
        run: () => graph.run(),
      });
    }
    const desk = views.find((v) => /scrivania|desk/i.test(v.label));
    if (desk) {
      items.push({
        label: t("scrivania.sheet_empty.open_desk"),
        icon: "desk",
        run: () => desk.run(),
      });
    }
  }

  items.push({
    separator: true,
    label: t("menu.tools.settings"),
    icon: "settings",
    run: () => document.getElementById("open-settings")?.click(),
  });
  items.push({
    label: t("finestra.brand.help"),
    icon: "help",
    run: () => {
      const helpBtn = document.getElementById("open-help");
      if (helpBtn) helpBtn.click();
      else host?.run("shell.palette");
    },
  });

  return items;
}

function mountDesktopBrandMenu(lifetime: Lifetime, brand: HTMLButtonElement): void {
  let open = false;
  let altSole = false;

  const toggle = (fromKeyboard = false): void => {
    if (open && document.getElementById("context-menu")) {
      closeContextMenu();
      return;
    }
    open = true;
    brand.setAttribute("aria-expanded", "true");
    // Una tendina sotto il marchio, come `.context-menu` del simulatore: non
    // il menu del posto (`menu-at-point`, largo 316 e con la ricerca).
    showContextMenu(brand, brandMenuItems(), {
      labelledBy: brand.id,
      pointer: !fromKeyboard,
      onClose: () => {
        open = false;
        brand.setAttribute("aria-expanded", "false");
      },
    });
  };

  lifetime.listen(brand, "click", (event) => {
    event.stopPropagation();
    toggle(event.detail === 0);
  });

  // Alt premuto e rilasciato da solo apre il menu di Fub da tastiera (D10).
  // In cattura, così qualunque accordo (es. Alt+↓ in una formula) che ferma la
  // propagazione azzera comunque `altSole` prima del rilascio di Alt.
  lifetime.listen(
    document,
    "keydown",
    (event) => {
      if (event.key === "Alt" && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.repeat) {
        altSole = true;
      } else {
        altSole = false;
      }
    },
    { capture: true },
  );
  const notSole = (): void => {
    altSole = false;
  };
  lifetime.listen(window, "blur", notSole);
  // Alt tenuto durante un clic, un trascinamento o la rotella fa parte di quel
  // gesto (il lazo dei documenti): lasciarlo non apre il menu.
  lifetime.listen(document, "pointerdown", notSole, { capture: true });
  lifetime.listen(document, "wheel", notSole, { capture: true, passive: true });
  lifetime.listen(document, "keyup", (event) => {
    if (event.key === "Alt" && altSole) {
      altSole = false;
      if (document.querySelector('[aria-modal="true"]:not([hidden])')) return;
      event.preventDefault();
      toggle(true);
    }
  });
  lifetime.add(() => {
    if (open) closeContextMenu();
  });
}

export function mountBrandMenu(lifetime: Lifetime): void {
  const brand = byId<HTMLButtonElement>("brand-menu");
  if (!brand) return;
  const menu = byId("app-menu");
  if (!menu) {
    mountDesktopBrandMenu(lifetime, brand);
    return;
  }
  const topbar = byId("topbar");
  const isOpen = (): boolean => menu.classList.contains("open");
  /// Chiude con l'uscita di tutte le superfici (`ui/motion.ts`). L'immagine
  /// resta nella barra, accanto alla striscia: il suo aspetto (`structure/
  /// window.css`) dipende dalla barra e dalla misura del marchio.
  const close = (): void => {
    if (!isOpen()) return;
    exitSurface(menu, () => {
      menu.classList.remove("open");
      topbar?.removeAttribute(COVERS_PILL);
    }, menu.parentElement ?? undefined);
  };
  /// Apre la striscia subito dopo il marchio. Dove finisce il marchio lo sa il
  /// layout, non un numero scritto qui: la striscia comincia subito dopo, a
  /// ogni passo dello spazio dell'interfaccia. Il marchio sta nel binario,
  /// a sinistra della barra (`structure/window.css`): la misura parte dal
  /// bordo della barra e non scende sotto lo spazio di una voce.
  const open = (): void => {
    const from = topbar?.getBoundingClientRect().left ?? 0;
    const end = Math.max(BRAND_GAP, Math.round(brand.getBoundingClientRect().right - from) + BRAND_GAP);
    topbar?.style.setProperty("--brand-end", `${end}px`);
    menu.classList.add("open");
    coverPill();
    enterSurface(menu);
  };
  /// Dove la striscia arriva sopra il campo centrale, il campo si toglie
  /// finché lei è aperta: una striscia che ne copre solo l'inizio lo lasciava
  /// leggere «erca o esegui…» (UX-100). La ricerca resta fra le voci («Cerca»),
  /// e la striscia chiusa lo rimette dov'era.
  const coverPill = (): void => {
    const pill = byId("pill");
    if (!topbar || !pill) return;
    const reach = menu.getBoundingClientRect().right + BRAND_GAP;
    const start = pill.getBoundingClientRect().left;
    topbar.toggleAttribute(COVERS_PILL, shown(pill) && reach > start);
  };
  /// Dove il fuoco torna dal menu: il marchio, o la pillola dove lui non si vede.
  const home = (): HTMLElement => {
    if (shown(brand)) return brand;
    const pill = byId("pill");
    return pill && shown(pill) ? pill : brand;
  };
  // Dove il fuoco torna quando la striscia si richiude: dov'era prima che un
  // puntatore premesse il marchio. Da tastiera il fuoco era già sul marchio, e
  // lì torna.
  let returnTo: HTMLElement | null = null;
  /// La striscia chiusa nasconde le sue voci, e una voce nascosta non tiene il
  /// fuoco: finirebbe sul `body`, da dove la tastiera non arriva a niente. Se
  /// il comando scelto l'ha già portato altrove, lo si lascia dov'è.
  const settleFocus = (): void => {
    const active = document.activeElement;
    if (active && active !== document.body && !menu.contains(active)) return;
    const target = returnTo?.isConnected ? returnTo : home();
    returnTo = null;
    target.focus();
  };
  let wasOpen = isOpen();
  const sync = (): void => {
    const open = isOpen();
    brand.setAttribute("aria-expanded", String(open));
    if (wasOpen && !open) settleFocus();
    wasOpen = open;
  };
  sync();
  follow(lifetime, menu, sync, { attributes: ["class"] });

  lifetime.listen(
    brand,
    "pointerdown",
    () => {
      if (isOpen()) return;
      const active = document.activeElement;
      returnTo = active instanceof HTMLElement && active !== document.body && !brand.contains(active) ? active : null;
    },
    { capture: true },
  );
  lifetime.listen(brand, "click", (event) => {
    event.stopPropagation();
    if (isOpen()) {
      close();
      return;
    }
    open();
    // L'osservatore lo verrebbe a sapere a fine giro: chi apre e richiude
    // nello stesso giro non deve trovarlo ancora convinto che fosse chiusa.
    wasOpen = true;
    menu.querySelector<HTMLElement>("button")?.focus();
  });
  // Esc chiude la striscia ovunque sia il fuoco, non solo dentro di lei
  // (UX-201): chi ha aperto il menu e poi ha cliccato nella nota lo toglie
  // come ogni altro menu. Prima, però, la tendina aperta da una voce e la
  // finestra modale: Esc chiude una cosa alla volta, la più vicina. In cattura,
  // perché chi ha il fuoco non lo spenda per sé.
  lifetime.listen(
    document,
    "keydown",
    (event) => {
      if (event.key !== "Escape" || !isOpen() || event.defaultPrevented) return;
      if (document.getElementById("context-menu") || document.querySelector('[aria-modal="true"]:not([hidden])')) return;
      event.preventDefault();
      event.stopPropagation();
      const active = document.activeElement;
      const held = !active || active === document.body || menu.contains(active);
      close();
      if (held) home().focus();
    },
    { capture: true },
  );
  // Il telefono che si raddrizza col menu aperto: il marchio se ne va, e con
  // lui la porta del menu. Il menu si chiude, e il fuoco va alla pillola, che
  // apre le stesse voci; non resta su una voce nascosta né cade sul `body`.
  if (typeof window.matchMedia === "function") {
    const portrait = window.matchMedia(BRAND_HIDDEN_QUERY);
    lifetime.listen(portrait, "change", () => {
      if (!portrait.matches || !isOpen() || shown(brand)) return;
      const active = document.activeElement;
      const lost = !active || active === document.body || menu.contains(active) || brand.contains(active);
      returnTo = null;
      close();
      if (lost) home().focus();
    });
  }
  // Un clic altrove richiude la striscia, anche dove chi lo riceve lo ferma
  // (la pillola, che apre il lanciatore: UX-201). Per questo si ascolta in
  // cattura, prima di lui. Il clic dentro una tendina della striscia, invece,
  // la chiude solo dopo che la voce ha agito: una voce scelta ha finito il
  // lavoro del menu.
  const outside = (event: MouseEvent, fromDropdown: boolean): void => {
    if (!isOpen()) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target && (menu.contains(target) || brand.contains(target))) return;
    if ((target?.closest(".context-menu") != null) !== fromDropdown) return;
    close();
  };
  lifetime.listen(document, "click", (event) => outside(event, false), { capture: true });
  lifetime.listen(document, "click", (event) => outside(event, true));
  // La finestra che cambia larghezza sposta il campo: la copertura si rifà.
  lifetime.listen(window, "resize", () => {
    if (isOpen()) coverPill();
  });
}
