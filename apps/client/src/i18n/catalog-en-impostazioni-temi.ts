// Le stringhe inglesi della galleria dei temi (`piano/cornice-impostazioni`, T1/T11).

import type { IT_IMPOSTAZIONI_TEMI } from "./catalog-it-impostazioni-temi";

export const EN_IMPOSTAZIONI_TEMI: Record<keyof typeof IT_IMPOSTAZIONI_TEMI, string> = {
  "settings.themes.strip.active": "Active theme: {name}",
  "settings.themes.strip.change": "Change theme",
  "settings.themes.series_name": "Scrittoio",
  "settings.themes.series_desc": "The built-in theme: light paper, emerald green, sheets on the desk.",
  "settings.themes.version": "Version {version}.",
  "settings.themes.flag.preview": "Preview",
  "settings.themes.flag.fallback": "Fallback",
  "settings.themes.flag.chosen": "Chosen",
  "settings.themes.flag.in_use": "In use",
  "settings.themes.lights": "Lights: {lights}",
  "settings.themes.lights_and": " and ",
  "settings.themes.missing_light": "{theme} does not offer the {light} light: while the light stays this way, Fub draws {fallback}.",
  "settings.themes.switch_light": "Switch to the {light} light",
  "settings.themes.only_light": "“{theme}” only offers the {light} light: the chosen light has changed.",
  "settings.themes.developer_jump": "Development",
  "settings.themes.layers.modified": "{n} changed",
  "settings.themes.layers.snippets.title": "Your CSS snippets",
  "settings.themes.layers.snippets.text": "Hand-written touches, on top of everything. {state}",
  "settings.themes.layers.snippets.none": "None active.",
  "settings.themes.layers.snippets.one": "One active.",
  "settings.themes.layers.snippets.many": "{n} active.",
  "settings.themes.layers.snippets.chip": "CSS snippets",
  "settings.themes.layers.adjust.title": "Your adjustments",
  "settings.themes.layers.adjust.text": "Light, accent, fonts, spacing. They sit above the theme, and stay when you change it.",
  "settings.themes.layers.theme.title": "The theme: {name}",
  "settings.themes.layers.theme.text": "Colours, surfaces and shapes. It is the part you swap, above.",
  "settings.themes.layers.fub.title": "Fub",
  "settings.themes.layers.fub.text": "The structure: panels, sheets, commands. A theme does not touch it.",
};
