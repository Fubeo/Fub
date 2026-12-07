// Le stringhe inglesi della galleria dei temi (`piano/cornice-impostazioni`, T1/T11).

import type { IT_IMPOSTAZIONI_TEMI } from "./catalog-it-impostazioni-temi";

export const EN_IMPOSTAZIONI_TEMI: Record<keyof typeof IT_IMPOSTAZIONI_TEMI, string> = {
  "settings.themes.strip.active": "Active theme: {name}",
  "settings.themes.strip.change": "Change theme",
  "settings.themes.series_name": "Scrittoio",
};
