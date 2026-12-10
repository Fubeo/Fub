// La galleria dei temi e la striscia del tema attivo (`piano/cornice-impostazioni`, T11).
import { t } from "../i18n/strings";
import { SERIES_THEME_ID, currentThemeId, themeCatalog } from "../theme/theme";

/// Il nome del tema scelto: quello della serie, o quello del suo manifesto.
/// Un catalogo che non si legge lascia il nome della serie.
export async function activeThemeName(): Promise<string> {
  const activeId = currentThemeId();
  if (!activeId || activeId === SERIES_THEME_ID) return t("settings.themes.series_name");
  const catalog = await themeCatalog().catch(() => []);
  const found = catalog.find((item) => item.manifest.id === activeId);
  return found ? found.manifest.name : t("settings.themes.series_name");
}

/// La striscia in testa alle pagine `colore`, `testo` e `spazio` (`strip: true`):
/// dice quale tema si sta regolando e offre un pulsante per aprire la pagina Temi.
export async function renderThemeStrip(onOpenThemes?: () => void): Promise<HTMLElement> {
  const activeId = currentThemeId();
  const activeName = await activeThemeName();

  const strip = document.createElement("div");
  strip.className = "prefs-theme-strip";
  strip.dataset.themeId = activeId || SERIES_THEME_ID;

  const text = document.createElement("span");
  text.className = "prefs-theme-strip-name";
  text.textContent = t("settings.themes.strip.active", { name: activeName });
  strip.append(text);

  if (onOpenThemes) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "link-button";
    btn.textContent = t("settings.themes.strip.change");
    btn.addEventListener("click", onOpenThemes);
    strip.append(btn);
  }
  return strip;
}
