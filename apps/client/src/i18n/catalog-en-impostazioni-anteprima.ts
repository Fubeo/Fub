// Le stringhe inglesi dell'anteprima dal vivo (`piano/cornice-impostazioni`, T1/T9).

import type { IT_IMPOSTAZIONI_ANTEPRIMA } from "./catalog-it-impostazioni-anteprima";

export const EN_IMPOSTAZIONI_ANTEPRIMA: Record<keyof typeof IT_IMPOSTAZIONI_ANTEPRIMA, string> = {
  "settings.preview.label": "Live settings preview",
  "settings.preview.tag": "Preview",
  "settings.preview.try": "Trying",
  "settings.preview.play": "Play",
  "settings.preview.fold": "Fold the preview",
  "settings.preview.unfold": "Open the preview",
  "settings.preview.idle": "Point at a setting: here you see what changes.",
  "settings.preview.write": "You write",
  "settings.preview.get": "You get",
  "settings.preview.live": "Live: it applies to this window too",
  "settings.preview.restart": "Applies from the next start",
  "settings.preview.default": "Default: {value}",
  "settings.preview.scale.real": "Actual size",
  "settings.preview.scale": "Scaled to {percent}%",
};
