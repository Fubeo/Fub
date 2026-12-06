// La galleria dei temi e la striscia del tema attivo (`piano/cornice-impostazioni`, T11).
import { t } from "../i18n/strings";
import { SERIES_THEME_ID, currentThemeId, themeCatalog } from "../theme/theme";

/// La striscia in testa alle pagine `colore`, `testo` e `spazio` (`strip: true`):
/// dice quale tema si sta regolando e offre un pulsante per aprire la pagina Temi.
export async function renderThemeStrip(onOpenThemes?: () => void): Promise<HTMLElement> {
  const activeId = currentThemeId();
  let activeName = t("settings.themes.series_name");
  if (activeId && activeId !== SERIES_THEME_ID) {
    const catalog = await themeCatalog().catch(() => []);
    const found = catalog.find((item) => item.manifest.id === activeId);
    if (found) activeName = found.manifest.name;
  }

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
