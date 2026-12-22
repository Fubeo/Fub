// Il bottone catena nella testata dei riquadri (`piano/cornice-margine`, T14):
// compare quando lo stesso file è aperto in più riquadri (o il riquadro è
// collegato) e con un clic li lega o separa nello scorrimento. In un riquadro
// strettissimo sta nel menu «…» (`panels/pane-chain.ts`), e «…» dice se è accesa.
import { on } from "../../../state/store";
import { pane as paneState } from "../../../state/layout";
import {
  paneCanShowLinkButton,
  scrollMates,
  toggleScrollLink,
} from "../../../state/document-controller-commands";
import { chainFolded } from "../../../panels/pane-chain";
import { onLanguage, t } from "../../../i18n/strings";
import { iconEl } from "../../../ui/icons";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { setTooltip } from "../../../ui/tooltip";
import { watchParts } from "./panes";

interface MountedChain {
  readonly btn: HTMLButtonElement;
  readonly life: Lifetime;
}

export function mountLinkButton(lifetime: Lifetime): void {
  const mounted = new Map<HTMLElement, MountedChain>();

  const unmountPane = (paneEl: HTMLElement): void => {
    const entry = mounted.get(paneEl);
    if (!entry) return;
    mounted.delete(paneEl);
    entry.life.close();
  };

  /// Con la catena nel menu, «…» porta il segno del comando acceso lì dentro
  /// (`data-has-active`, lo stesso delle barre) e lo dice a chi non lo vede.
  const markMenu = (paneEl: HTMLElement, state: string | null): void => {
    const menu = paneEl.querySelector<HTMLElement>(".pane-head [data-pane-menu]");
    if (!menu) return;
    if (state) {
      menu.dataset.hasActive = "true";
      menu.setAttribute("aria-description", state);
    } else {
      delete menu.dataset.hasActive;
      menu.removeAttribute("aria-description");
    }
  };

  const updateOne = (paneEl: HTMLElement): void => {
    if (!paneEl.isConnected) {
      unmountPane(paneEl);
      return;
    }
    const entry = mounted.get(paneEl);
    if (!entry) return;
    const paneId = paneEl.dataset.pane;
    // Su una versione di prima la catena non serve (prototipo, `sheet.js` 216–218).
    const visible = !!paneId && paneCanShowLinkButton(paneId) && !paneEl.classList.contains("is-version-preview");
    const folded = visible && chainFolded(paneEl);
    entry.btn.hidden = !visible || folded;

    // Nome e stato ci sono sempre, anche da nascosta: un pulsante senza nome
    // non deve esistere nemmeno per il momento in cui ricompare.
    const together = !!paneId && scrollMates(paneId).length > 0;
    const pressed = together || (!!paneId && !!paneState(paneId)?.link);
    entry.btn.setAttribute("aria-pressed", pressed ? "true" : "false");
    const label = together
      ? t("legato.chain.linked")
      : pressed
        ? t("legato.chain.pane_linked")
        : t("legato.chain.unlinked");
    entry.btn.setAttribute("aria-label", label);
    setTooltip(entry.btn, label);

    markMenu(paneEl, !folded || !pressed
      ? null
      : t(together ? "legato.chain.linked_state" : "legato.chain.pane_linked_state"));
  };

  const mountPane = (paneEl: HTMLElement): void => {
    if (mounted.get(paneEl)?.btn.isConnected) {
      updateOne(paneEl);
      return;
    }
    // Una testata rifatta da capo ha portato via il pulsante di prima.
    unmountPane(paneEl);
    const host =
      paneEl.querySelector<HTMLElement>(".ph-r") ??
      paneEl.querySelector<HTMLElement>(".pane-tabs");
    if (!host) return;

    const life = openLifetime();
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "titlebar-btn titlebar-btn--m lk-btn";
    btn.hidden = true;
    const chain = iconEl("link");
    if (chain) btn.append(chain);

    life.listen(btn, "click", () => {
      const paneId = paneEl.dataset.pane;
      if (paneId) toggleScrollLink(paneId);
    });
    life.add(() => btn.remove());

    // La catena sta prima della figura della modalità, che chiude la testata
    // come nel prototipo (`sheet.js`, `.ph-r`).
    const mode = host.querySelector<HTMLElement>(":scope > .mode-btn");
    if (mode) mode.before(btn);
    else host.append(btn);
    mounted.set(paneEl, { btn, life });
    updateOne(paneEl);
  };

  // La soglia di larghezza passa la catena fra la testata e il menu.
  const watch = watchParts(lifetime, ".pane", { attributes: true, attributeFilter: ["data-sotto"] }, mountPane);

  // Un riquadro nuovo compare in `#panes` prima della sua testata, e uno
  // annidato in una divisione non è nemmeno figlio diretto: a ogni giro si
  // ripassano tutti, non solo quelli che la catena ce l'hanno già.
  const updateAll = (): void => {
    for (const paneEl of [...mounted.keys()]) if (!paneEl.isConnected) unmountPane(paneEl);
    watch?.refresh();
  };

  lifetime.add(on("scroll-links", updateAll));
  lifetime.add(on("layout", updateAll));
  lifetime.add(on("version-preview", updateAll));
  lifetime.add(onLanguage(updateAll));
  lifetime.add(() => {
    for (const entry of mounted.values()) entry.life.close();
    mounted.clear();
  });
}
