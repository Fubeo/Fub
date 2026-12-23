// Registro e ciclo di vita delle linguette della shell (`piano/cornice-finestra`, T19).
//
// Permette a pagine interne della shell (es. impostazioni, grafo) di aprirsi
// come linguetta in un riquadro senza mai salvarsi su disco (`persistableLayout`).
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { closeTab, isValidShellTabId, layout, openShellIn } from "./layout";
import { leaving } from "./leave-pane";

export interface ShellTabSpec {
  label(): string;
  readonly icon: string;
  mount(host: HTMLElement, lifetime: Lifetime): void;
}

const registry = new Map<string, ShellTabSpec>();
const mounted = new Map<string, { readonly id: string; readonly host: HTMLElement; readonly life: Lifetime }>();

/// Registra una specie di linguetta della shell e restituisce il disposer.
/// Se la registrazione viene tolta mentre una linguetta di questa specie è
/// aperta, la pagina viene smontata e la linguetta chiusa.
export function registerShellTab(id: string, spec: ShellTabSpec): () => void {
  if (!isValidShellTabId(id)) {
    throw new Error(`Fub: id di linguetta della shell non valido: «${id}»`);
  }
  registry.set(id, spec);
  return () => {
    if (registry.get(id) === spec) registry.delete(id);
    for (const [paneId, entry] of [...mounted]) {
      if (entry.id === id) unmountShellTabFromPane(paneId);
    }
    for (const [paneId, p] of Object.entries(layout.panes)) {
      for (let i = p.tabs.length - 1; i >= 0; i--) {
        const tab = p.tabs[i];
        if (tab?.k === "shell" && tab.shell === id) closeTab(paneId, i);
      }
    }
  };
}

/// Restituisce la specifica registrata per `id`, se presente.
export function shellTabSpec(id: string): ShellTabSpec | undefined {
  return registry.get(id);
}

/// Apre una linguetta della shell (una sola per finestra): se è già aperta in
/// un riquadro le dà il fuoco; altrimenti la apre nel riquadro a fuoco.
export function openShellTab(id: string): boolean {
  if (!isValidShellTabId(id)) return false;
  const pane = layout.focus;
  void leaving((l) => openShellIn(pane, id, l), undefined, { command: true });
  return true;
}

/// Monta la pagina della shell `id` nel riquadro `paneId`. Restituisce `false`
/// se `id` non è registrato (il chiamante mostra il messaggio e chiude la tab).
export function mountShellTabInPane(id: string, paneId: string, host: HTMLElement): boolean {
  const existing = mounted.get(paneId);
  if (existing && existing.id === id && existing.host === host) return true;
  unmountShellTabFromPane(paneId);
  const spec = registry.get(id);
  if (!spec) return false;
  host.replaceChildren();
  const life = openLifetime();
  mounted.set(paneId, { id, host, life });
  spec.mount(host, life);
  return true;
}

/// Smonta la linguetta della shell eventualmente montata in `paneId`.
export function unmountShellTabFromPane(paneId: string): void {
  const entry = mounted.get(paneId);
  if (!entry) return;
  mounted.delete(paneId);
  entry.life.close();
  entry.host.replaceChildren();
}

/// Chiude tutte le linguette della shell con `id`, smontandole subito.
export function closeShellTab(id: string): void {
  for (const [paneId, p] of Object.entries(layout.panes)) {
    for (let i = p.tabs.length - 1; i >= 0; i--) {
      const tab = p.tabs[i];
      if (tab?.k === "shell" && tab.shell === id) {
        unmountShellTabFromPane(paneId);
        closeTab(paneId, i);
      }
    }
  }
}

/// Pulisce registro e montaggi (per i test).
export function resetShellTabs(): void {
  for (const paneId of [...mounted.keys()]) unmountShellTabFromPane(paneId);
  registry.clear();
}
