// Le stringhe inglesi dei campi delle impostazioni (`piano/cornice-impostazioni`, T1/T7).

import type { IT_IMPOSTAZIONI_CAMPI } from "./catalog-it-impostazioni-campi";

export const EN_IMPOSTAZIONI_CAMPI: Record<keyof typeof IT_IMPOSTAZIONI_CAMPI, string> = {
  "settings.step.decrease": "Decrease {label}",
  "settings.step.increase": "Increase {label}",
  "settings.dep.requires": "Requires “{name}”",
};
