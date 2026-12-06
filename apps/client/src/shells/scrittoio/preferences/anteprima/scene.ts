// Il registro delle scene dell'anteprima dal vivo (`piano/cornice-impostazioni`, T9/T12).
// Ogni scena sa costruirsi (`html`) e ridipingersi (`paint`) coi valori della pagina.

export type PreviewValues = Readonly<Record<string, unknown>>;

export interface PreviewScene {
  readonly id: string;
  render(): HTMLElement;
  paint(root: HTMLElement, values: PreviewValues): void;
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
