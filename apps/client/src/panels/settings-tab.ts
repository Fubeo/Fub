// Montaggio delle impostazioni come linguetta della shell (`piano/cornice-impostazioni`, T14).
//
// Il pannello `#settings-panel` resta uno solo con gli stessi hook stabili:
// quando si apre su desktop si sposta dentro il riquadro attivo come linguetta
// a tutto foglio (`data-surface="tab"`, niente velo, niente modale) e alla
// chiusura torna al suo posto nascosto.
import { plural, t } from "../i18n/strings";
import type { ShellTabSpec } from "../state/shell-tabs";
import type { Lifetime } from "../ui/lifetime";
import { setReplacingBody } from "./settings-drafts";
import { sectionAnchor } from "./settings-model";
import { row } from "./settings-vault";

export interface SettingsShellTabBridge {
  register(id: string, spec: ShellTabSpec): () => void;
  open(id: string): boolean;
  close(id: string): void;
}

export interface SectionParts {
  section: HTMLElement;
  head: HTMLElement;
  body: HTMLElement;
}

export function sectionBlock(title: string, index: number, options: { card?: boolean; hint?: string } = {}): SectionParts {
  const section = document.createElement("section");
  section.className = "settings-section";
  section.id = sectionAnchor(title, index);
  const head = document.createElement("div");
  head.className = "settings-section-head";
  const heading = document.createElement("h3");
  heading.className = "settings-section-title";
  heading.id = `${section.id}-title`;
  heading.tabIndex = -1;
  heading.textContent = title;
  head.append(heading);
  section.setAttribute("aria-labelledby", heading.id);
  section.append(head);
  if (options.hint) section.append(row("muted settings-section-hint", options.hint));
  const body = document.createElement("div");
  body.className = options.card === false ? "settings-section-body" : "settings-card";
  section.append(body);
  return { section, head, body };
}

export function markModified(parts: SectionParts, count: number): void {
  if (count === 0) return;
  parts.section.dataset.modifiedCount = String(count);
  const meta = document.createElement("span");
  meta.className = "settings-section-meta";
  meta.textContent = plural(count, "settings.group.modified.one", "settings.group.modified");
  parts.head.querySelector(".settings-section-title")?.after(meta);
}

export interface SettingsShellTabCallbacks {
  onMount(tabLife: Lifetime): Promise<void>;
  onUnmount(): void;
}

export interface SettingsShellTabHandle {
  open(): Promise<void>;
  close(): void;
  isOpen(): boolean;
}

export const SETTINGS_SHELL_TAB_ID = "settings";

export function mountSettingsShellTab(
  panelEl: HTMLElement,
  lifetime: Lifetime,
  bridge: SettingsShellTabBridge,
  callbacks: SettingsShellTabCallbacks,
): SettingsShellTabHandle {
  const homeParent = panelEl.parentElement;
  const homeNext = panelEl.nextSibling;
  let mounted = false;
  let mountPromise: Promise<void> | null = null;
  /// Chi ha aperto la scheda e aspetta che il riquadro la monti: la shell la
  /// monta quando ridisegna il riquadro, non dentro `bridge.open`.
  const waiting: Array<() => void> = [];
  const wake = (): void => {
    for (const resolve of waiting.splice(0)) resolve();
  };

  const restoreHome = (): void => {
    panelEl.hidden = true;
    delete panelEl.dataset.surface;
    panelEl.setAttribute("role", "dialog");
    panelEl.setAttribute("aria-modal", "true");
    if (!homeParent || !homeParent.isConnected) return;
    if (homeNext && homeNext.parentElement === homeParent) {
      homeParent.insertBefore(panelEl, homeNext);
    } else if (panelEl.parentElement !== homeParent) {
      homeParent.append(panelEl);
    }
  };

  const unregister = bridge.register(SETTINGS_SHELL_TAB_ID, {
    label: () => t("settings.title"),
    icon: "settings",
    mount(host, tabLife) {
      mounted = true;
      panelEl.dataset.surface = "tab";
      panelEl.setAttribute("role", "region");
      panelEl.removeAttribute("aria-modal");
      host.append(panelEl);
      panelEl.hidden = false;
      mountPromise = callbacks.onMount(tabLife);
      wake();
      tabLife.add(() => {
        mounted = false;
        mountPromise = null;
        callbacks.onUnmount();
        // Il campo col fuoco esce dal riquadro: il `change` che Chromium gli
        // manda (WebKit no) scriverebbe una seconda volta.
        setReplacingBody(true);
        try {
          restoreHome();
        } finally {
          setReplacingBody(false);
        }
      });
    },
  });
  lifetime.add(unregister);
  lifetime.add(wake);

  return {
    async open(): Promise<void> {
      const opening = bridge.open(SETTINGS_SHELL_TAB_ID);
      if (opening && !mounted && !lifetime.closed) await new Promise<void>((resolve) => waiting.push(resolve));
      if (mountPromise) await mountPromise;
    },
    close(): void {
      bridge.close(SETTINGS_SHELL_TAB_ID);
    },
    isOpen: () => mounted,
  };
}
