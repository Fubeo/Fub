// Il bottone catena nella testata dei riquadri (`piano/cornice-margine`, T14):
// compare quando lo stesso file è aperto in più riquadri (o il riquadro è
// collegato) e con un clic li lega o separa nello scorrimento.
import { on } from "../../../state/store";
import { pane as paneState } from "../../../state/layout";
import {
  paneCanShowLinkButton,
  scrollMates,
  toggleScrollLink,
} from "../../../state/document-controller-commands";
import { onLanguage, t } from "../../../i18n/strings";
import { icon } from "../../../ui/icons";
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

  const updateOne = (paneEl: HTMLElement): void => {
    if (!paneEl.isConnected) {
      unmountPane(paneEl);
      return;
    }
    const entry = mounted.get(paneEl);
    if (!entry) return;
    const paneId = paneEl.dataset.pane;
    if (!paneId) {
      entry.btn.hidden = true;
      return;
    }
    // Su una versione di prima la catena non serve (prototipo, `sheet.js` 216–218).
    const visible = paneCanShowLinkButton(paneId) && !paneEl.classList.contains("is-version-preview");
    entry.btn.hidden = !visible;
    if (!visible) return;

    const mates = scrollMates(paneId);
    const linked = !!paneState(paneId)?.link;
    const pressed = mates.length > 0 || linked;
    entry.btn.setAttribute("aria-pressed", pressed ? "true" : "false");

    const label = mates.length > 0
      ? t("legato.chain.linked")
      : linked
        ? t("legato.chain.pane_linked")
        : t("legato.chain.unlinked");
    entry.btn.setAttribute("aria-label", label);
    setTooltip(entry.btn, label);
  };

  const updateAll = (): void => {
    for (const paneEl of [...mounted.keys()]) {
      updateOne(paneEl);
    }
  };

  const mountPane = (paneEl: HTMLElement): void => {
    if (mounted.has(paneEl)) {
      updateOne(paneEl);
      return;
    }
    const host =
      paneEl.querySelector<HTMLElement>(".ph-r") ??
      paneEl.querySelector<HTMLElement>(".pane-tabs");
    if (!host) return;

    const life = openLifetime();
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "titlebar-btn titlebar-btn--m lk-btn";
    btn.hidden = true;
    btn.append(icon("link"));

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

  watchParts(lifetime, ".pane", null, mountPane);

  lifetime.add(on("scroll-links", updateAll));
  lifetime.add(on("layout", updateAll));
  lifetime.add(on("version-preview", updateAll));
  lifetime.add(onLanguage(updateAll));
  lifetime.add(() => {
    for (const entry of mounted.values()) entry.life.close();
    mounted.clear();
  });
}
