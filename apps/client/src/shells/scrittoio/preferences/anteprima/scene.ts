// Il registro delle scene dell'anteprima dal vivo (simulatore, `PV_SCENES`).
// Ogni scena si disegna una volta (`render`) e si riallinea ai valori (`paint`),
// dove `get(k)` dà il valore in prova, se il puntatore ne sta provando uno, o
// quello scelto (comprese le bozze).
import type { LayoutItem } from "../../../../panels/settings-layout";
import type { PreviewGet } from "./finestrina";

export type PreviewValues = Readonly<Record<string, unknown>>;

export interface SceneContext {
  readonly get: PreviewGet;
  /// La voce sotto mano (puntatore o fuoco), se c'è.
  readonly focus: string | null;
  readonly item: LayoutItem | undefined;
  /// I battiti dell'orologio dell'anteprima, per le scene che si muovono da sé.
  readonly tick: number;
  /// La scala del foglio rimpicciolito (la scena `foglio`): il pannello la
  /// scrive accanto a «Anteprima».
  setScale(scale: number): void;
}

export interface PreviewScene {
  readonly id: string;
  render(): HTMLElement;
  paint(root: HTMLElement, context: SceneContext): void;
}

const REGISTRY = new Map<string, PreviewScene>();

export function registerScene(scene: PreviewScene): void {
  REGISTRY.set(scene.id, scene);
}

export function getScene(id: string): PreviewScene | undefined {
  return REGISTRY.get(id);
}

export function registeredSceneIds(): string[] {
  return [...REGISTRY.keys()];
}

/// Un elemento da una stringa di HTML scritta qui (mai da dati della persona).
export function fromHtml(html: string): HTMLElement {
  const box = document.createElement("template");
  box.innerHTML = html;
  const root = box.content.firstElementChild as HTMLElement;
  root.setAttribute("aria-hidden", "true");
  return root;
}
