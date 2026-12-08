// La galleria dei temi e gli strati della pagina Temi, portati dal simulatore
// (`settings-themes.js`: `thGalleryHTML`, `thLayersHTML`; la finestrina
// `pwHTML` di `settings-preview.js`).
//
// Una card per tema, Scrittoio compreso: la finestrina in ogni luce che il
// tema offre (la seconda tagliata in diagonale), il nome col cartellino di
// stato, una riga che lo descrive, la fiducia e le luci. Un clic lo prova
// nella luce in uso, se il tema la offre, altrimenti nella sua prima;
// «Applica tema» lo salva e tiene la luce scelta quando può.
import type { SettingEntry, ThemeInfo, Trust } from "../host/contract";
import { errorText } from "../host/errors";
import { t, type Key } from "../i18n/strings";
import { icon } from "../ui/icons";
import { notify } from "../ui/notify";
import { TRUST_LABELS } from "../ui/permissions";
import { setTooltip } from "../ui/tooltip";
import { loadCatalogPage } from "../dev/catalogo/carica";
import { CSS_SNIPPETS_KEY, parseCssSnippets } from "../theme/snippets";
import {
  SERIES_THEME_ID,
  cancelThemePreview,
  currentContrast,
  currentTheme,
  currentThemeId,
  currentThemeOptions,
  currentThemePreview,
  effectiveTheme,
  previewTheme,
  selectTheme,
  themeChoices,
  themeSwatch,
  type Theme,
} from "../theme/theme";
import { normalizeSearch } from "./settings-model";
import { installRadioGroup } from "./settings-radio";
import { modifiedCountsByPage, pageById } from "./settings-nav";
import {
  openedLifetime,
  render,
  revealSetting,
  selectTab,
  settingsLifetime,
  write,
  type SectionParts,
} from "./settings";
import { DEVELOPER_MODE_KEY, installFolderButton, linkFolderButton } from "./theme-folder";

/// Un tema come lo mostra la galleria: Scrittoio o uno installato.
interface GalleryTheme {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly trust: Trust;
  readonly lights: readonly Theme[];
}

const LIGHTS: readonly Theme[] = ["light", "dark"];

function seriesTheme(): GalleryTheme {
  return {
    id: SERIES_THEME_ID,
    name: t("settings.themes.series_name"),
    description: t("settings.themes.series_desc"),
    trust: "core",
    lights: LIGHTS,
  };
}

/// Scrittoio per primo, poi i temi installati nell'ordine del catalogo.
function galleryThemes(themes: readonly ThemeInfo[]): GalleryTheme[] {
  return [
    seriesTheme(),
    ...themes
      .filter((theme) => theme.manifest.id !== SERIES_THEME_ID)
      .map((theme) => ({
        id: theme.manifest.id,
        name: theme.manifest.name,
        description: t("settings.themes.version", { version: theme.manifest.version }),
        trust: theme.trust,
        lights: LIGHTS.filter((light) => theme.manifest.lights.includes(light)),
      })),
  ];
}

const lightWord = (light: Theme): string =>
  t(light === "dark" ? "settings.themes.light.dark" : "settings.themes.light.light");

/// La luce salvata, risolta col sistema: è quella che un tema deve offrire
/// perché disegni lui e non Scrittoio.
function savedLight(): Theme {
  const dark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  return effectiveTheme(themeChoices().light, dark);
}

// --- la finestrina --------------------------------------------------------

/// I token del tema che la finestrina usa, e il suo nome là. La pelle non
/// dichiara colori suoi (`theme/structure.test.ts`): li scrive sempre il
/// codice, da Scrittoio e poi dal tema installato, che copre quelli che ha.
const WINDOW_TOKENS: ReadonlyArray<readonly [string, string]> = [
  ["bg", "--p-bg"],
  ["bg-hover", "--p-bar"],
  ["sheet", "--p-sheet"],
  ["sheet-2", "--p-tray"],
  ["border", "--p-line"],
  ["border-strong", "--p-mute"],
  ["text", "--p-ink"],
  ["accent", "--p-acc"],
  ["accent-wash", "--p-wash"],
];

const RAIL_ICONS = ["folder", "search", "graph", "tag", "calendar"];

/// Fub in miniatura (48 × 30 em), da `pwHTML` del simulatore.
export function themeWindow(id: string, light: Theme): HTMLElement {
  const win = document.createElement("span");
  win.className = "thw";
  win.dataset.light = light;
  const contrast = currentContrast();
  if (contrast === "high") win.dataset.contrast = "high";
  const series = themeSwatch(SERIES_THEME_ID, light, contrast);
  const own = id === SERIES_THEME_ID ? {} : themeSwatch(id, light, contrast);
  for (const [token, name] of WINDOW_TOKENS) {
    const value = own[token] ?? series[token];
    if (value) win.style.setProperty(name, value);
  }
  const rail = RAIL_ICONS.map((name, index) => `<i${index === 0 ? ' class="thw-on"' : ""}>${icon(name)}</i>`).join("");
  win.innerHTML =
    `<span class="thw-in"><span class="thw-body">` +
    `<span class="thw-rail">${rail}<span></span><i>${icon("settings")}</i></span>` +
    `<span class="thw-side"><span class="thw-tools"><i></i><i></i><span></span><i></i></span><u></u><u></u><u class="thw-on"></u><u></u><u></u><u></u></span>` +
    `<span class="thw-main"><span class="thw-tabs"><b></b><b class="thw-on"></b><b></b><span></span><span class="thw-wc"><i></i><i></i><i></i></span></span>` +
    `<span class="thw-sheet"><span class="thw-tray"><i></i><i></i><i></i><s></s><i></i><i></i></span>` +
    `<span class="thw-page"><b></b><i></i><i class="thw-lk"></i><i></i><i></i><i></i></span>` +
    `<span class="thw-status"><i></i><span></span><i></i></span></span></span>` +
    `<span class="thw-insp"><u></u><u></u><u></u><u></u></span></span></span>`;
  return win;
}

/// I tre pallini di un tema (sfondo, foglio, accento): quelli del tema che
/// disegna adesso, letti dai token vivi della pagina.
function liveSwatch(): HTMLElement {
  const sw = document.createElement("span");
  sw.className = "th-sw";
  sw.setAttribute("aria-hidden", "true");
  sw.innerHTML = '<i class="th-sw-bg"></i><i class="th-sw-sheet"></i><i class="th-sw-accent"></i>';
  return sw;
}

// --- la galleria ----------------------------------------------------------

function button(label: string, primary = false): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = primary ? "settings-btn settings-btn--primary" : "settings-btn";
  el.textContent = label;
  return el;
}

/// Il bottone che apre «Tutti i componenti» (`dev/catalogo/pagina.ts`): la
/// pagina arriva con un `import()` (`dev/catalogo/carica.ts`), così non pesa
/// su chi non scrive temi.
/// Vive quanto l'apertura del pannello: chiuse le impostazioni (anche da un
/// `vault_closed`), si chiude anche lei.
function catalogPageButton(): HTMLButtonElement {
  const el = button(t("settings.themes.catalog"));
  el.dataset.devAction = "catalog";
  el.addEventListener("click", () => {
    // L'apertura del pannello di questo clic. Quando la pagina arriva, si apre
    // solo se il pannello è ancora quello e il bottone ancora lì: chiuse (e
    // magari riaperte) le Impostazioni, o cambiata scheda, il clic è vecchio.
    const owner = openedLifetime;
    if (!owner) return;
    const current = (): boolean => owner === openedLifetime && !owner.closed && el.isConnected;
    loadCatalogPage()
      .then((page) => {
        if (current()) page.openCatalogPage(owner);
      })
      .catch((error: unknown) => {
        if (current()) {
          notify(t("commands.failed", { command: t("settings.themes.catalog"), reason: errorText(error) }), "guasto");
        }
      });
  });
  return el;
}

/// Il cartellino di una card, come in `thGalleryHTML`: «Anteprima» sul tema
/// in prova, «Ripiego» su Scrittoio quando disegna al posto del tema scelto,
/// «Scelto» sul tema che non offre la luce, «In uso» sul tema salvato.
function flagOf(id: string, saved: string, preview: string | null, wanted: string, mounted: string): Key | null {
  const fallback = mounted !== wanted;
  if (id === preview) return "settings.themes.flag.preview";
  if (fallback && id === mounted) return "settings.themes.flag.fallback";
  if (id === saved) return fallback && preview === null ? "settings.themes.flag.chosen" : "settings.themes.flag.in_use";
  return null;
}

function themeCard(theme: GalleryTheme): HTMLButtonElement {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "th-card";
  card.setAttribute("role", "radio");
  card.dataset.themeId = theme.id;

  const fig = document.createElement("span");
  fig.className = "th-fig";
  fig.setAttribute("aria-hidden", "true");
  for (const light of theme.lights) fig.append(themeWindow(theme.id, light));

  const name = document.createElement("span");
  name.className = "th-name";
  const title = document.createElement("b");
  title.textContent = theme.name;
  name.append(title);

  const description = document.createElement("small");
  description.className = "th-desc";
  description.textContent = theme.description;

  const tags = document.createElement("span");
  tags.className = "th-tags";
  const trust = document.createElement("span");
  trust.className = "th-tr";
  trust.textContent = t(TRUST_LABELS[theme.trust]);
  const lights = document.createElement("span");
  lights.className = "th-li";
  lights.setAttribute("role", "img");
  const lightsLabel = t("settings.themes.lights", { lights: theme.lights.map(lightWord).join(t("settings.themes.lights_and")) });
  lights.setAttribute("aria-label", lightsLabel);
  setTooltip(lights, lightsLabel);
  lights.innerHTML = theme.lights.map((light) => icon(light === "light" ? "sun" : "moon")).join("");
  tags.append(trust, lights);

  card.append(fig, name, description, tags);
  return card;
}

/// La galleria dei temi della pagina Temi: Scrittoio e i temi installati, la
/// fascia dell'anteprima, l'avviso del ripiego e i gesti di chi scrive temi.
export function renderThemeCatalog(themes: ThemeInfo[], developer: boolean): HTMLElement {
  const gallery = galleryThemes(themes);
  const byId = new Map(gallery.map((theme) => [theme.id, theme]));
  const nameOf = (id: string): string => byId.get(id)?.name ?? id;

  const panel = document.createElement("div");
  panel.className = "setting-row setting-block th-gallery";
  panel.dataset.themeCatalog = "";
  panel.dataset.search = normalizeSearch([
    t("settings.themes.title"),
    t("settings.themes.preview_hint"),
    ...gallery.map((theme) => `${theme.name} ${theme.id} ${theme.description}`),
  ].join(" "));

  const grid = document.createElement("div");
  grid.className = "th-grid";
  grid.setAttribute("role", "radiogroup");
  grid.setAttribute("aria-label", t("settings.themes.title"));
  const cards = gallery.map(themeCard);
  grid.append(...cards);

  // L'avviso quando il tema scelto non offre la luce in uso (`th-bar warn`).
  const warn = document.createElement("div");
  warn.className = "th-bar th-bar--warn";
  const warnText = document.createElement("span");
  warnText.setAttribute("role", "status");
  const warnActions = document.createElement("span");
  warnActions.className = "th-bar-b";
  const switchLight = button("");
  warnActions.append(switchLight);
  warn.innerHTML = icon("bell");
  warn.append(warnText, warnActions);

  // La fascia dell'anteprima (`th-dock` del simulatore): qui, sotto la
  // galleria, perché l'anteprima cade appena si lascia la pagina Temi.
  const dock = document.createElement("div");
  dock.className = "th-bar th-bar--preview settings-actions";
  const dockText = document.createElement("span");
  dockText.setAttribute("role", "status");
  dockText.setAttribute("aria-live", "polite");
  const dockActions = document.createElement("span");
  dockActions.className = "th-bar-b";
  const cancelButton = button(t("settings.themes.cancel_preview"));
  const applyButton = button(t("settings.themes.apply"), true);
  dockActions.append(cancelButton, applyButton);
  dock.append(liveSwatch(), dockText, dockActions);

  const paint = (): void => {
    const saved = currentThemeId();
    const preview = currentThemePreview();
    const previewId = preview?.id ?? null;
    const wanted = previewId ?? saved;
    const mounted = currentThemeOptions().themeId || wanted;
    for (const card of cards) {
      const id = card.dataset.themeId!;
      const selected = id === wanted;
      card.setAttribute("aria-checked", String(selected));
      card.tabIndex = selected ? 0 : -1;
      if (id === previewId) card.dataset.themePreview = "true";
      else delete card.dataset.themePreview;
      const name = card.querySelector<HTMLElement>(".th-name")!;
      name.querySelector(".th-flag")?.remove();
      const flag = flagOf(id, saved, previewId, wanted, mounted);
      if (flag) {
        const el = document.createElement("i");
        el.className = "th-flag";
        if (flag === "settings.themes.flag.preview") el.dataset.flag = "preview";
        if (flag === "settings.themes.flag.fallback") el.dataset.flag = "fallback";
        el.textContent = t(flag);
        name.append(el);
      }
    }
    const chosen = byId.get(wanted);
    const missing = previewId === null && mounted !== wanted && chosen !== undefined && chosen.lights.length > 0;
    warn.hidden = !missing;
    if (missing) {
      const first = chosen.lights[0]!;
      warnText.textContent = t("settings.themes.missing_light", {
        theme: chosen.name,
        light: lightWord(currentTheme()),
        fallback: nameOf(mounted),
      });
      switchLight.textContent = t("settings.themes.switch_light", { light: lightWord(first) });
      switchLight.dataset.light = first;
    }
    dock.hidden = preview === null;
    dockText.textContent = preview ? t("settings.themes.preview_active", { theme: nameOf(preview.id) }) : "";
    applyButton.disabled = preview === null;
    cancelButton.disabled = preview === null;
    for (const el of document.querySelectorAll<HTMLElement>("[data-th-layer-theme]")) {
      el.textContent = t("settings.themes.layers.theme.title", { name: nameOf(mounted) });
    }
  };

  installRadioGroup(grid, (card) => {
    const id = card.dataset.themeId!;
    const theme = byId.get(id);
    if (!theme) return;
    const preview = currentThemePreview();
    const fail = (error: unknown): void => {
      notify(t("settings.themes.preview_failed", { reason: errorText(error) }), "guasto");
      void render();
    };
    // Il tema salvato si sceglie di nuovo: l'anteprima cade.
    if (id === currentThemeId()) {
      if (preview) void cancelThemePreview().then(paint).catch(fail);
      else paint();
      return;
    }
    if (preview?.id === id) return;
    const want = savedLight();
    const light = theme.lights.includes(want) ? want : theme.lights[0]!;
    void previewTheme(id, light).then(paint).catch(fail);
  });

  applyButton.addEventListener("click", () => {
    const preview = currentThemePreview();
    if (!preview) return;
    const theme = byId.get(preview.id);
    // La luce resta quella scelta (anche «come il sistema») se il tema la
    // offre; altrimenti si salva quella in cui lo si è provato, e si dice.
    const keep = preview.light === savedLight();
    void write(async () => {
      await selectTheme(preview.id, keep ? themeChoices().light : preview.light);
      if (!keep) {
        notify(t("settings.themes.only_light", { theme: theme?.name ?? preview.id, light: lightWord(preview.light) }), "info");
      }
    });
  });
  cancelButton.addEventListener("click", () => {
    void write(() => cancelThemePreview());
  });
  switchLight.addEventListener("click", () => {
    const light = switchLight.dataset.light as Theme | undefined;
    if (light) void write(() => selectTheme(currentThemeId(), light));
  });

  paint();
  panel.append(grid, warn, dock);

  // Il gesto di chi scrive un tema; l'host lo rifiuta comunque a chiave spenta.
  const owner = settingsLifetime;
  if (developer) {
    if (owner) {
      const host = { lifetime: owner, rerender: render };
      const actions = document.createElement("div");
      actions.className = "settings-actions";
      actions.append(installFolderButton(host), linkFolderButton(host), catalogPageButton());
      panel.append(actions);
    }
  } else {
    const note = document.createElement("p");
    note.className = "th-note";
    note.textContent = `${t("settings.themes.developer_off")} `;
    const jump = document.createElement("button");
    jump.type = "button";
    jump.className = "th-from";
    jump.innerHTML = icon("chevron");
    jump.prepend(t("settings.themes.developer_jump"));
    jump.addEventListener("click", () => void revealSetting(DEVELOPER_MODE_KEY));
    note.append(jump);
    panel.append(note);
  }
  return panel;
}

// --- gli strati -----------------------------------------------------------

function chip(label: string, iconName: string, count = 0): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "th-chip";
  el.innerHTML = icon(iconName);
  el.append(label);
  if (count > 0) {
    const n = document.createElement("i");
    n.className = "th-chip-n";
    n.textContent = String(count);
    n.setAttribute("aria-label", t("settings.themes.layers.modified", { n: count }));
    el.append(n);
  }
  return el;
}

function pageChip(id: string, counts: ReadonlyMap<string, number>): HTMLButtonElement | null {
  const page = pageById(id);
  if (!page) return null;
  const el = chip(t(page.title), page.icon, counts.get(id) ?? 0);
  el.dataset.settingsGoto = id;
  el.addEventListener("click", () => selectTab(id, false));
  return el;
}

function layerRow(num: number, title: string, text: string, extra: HTMLElement[], current = false): HTMLLIElement {
  const li = document.createElement("li");
  if (current) li.dataset.on = "";
  const n = document.createElement("span");
  n.className = "th-n";
  n.setAttribute("aria-hidden", "true");
  n.textContent = String(num);
  const body = document.createElement("span");
  body.className = "th-l-t";
  const b = document.createElement("b");
  b.textContent = title;
  const small = document.createElement("small");
  small.textContent = text;
  body.append(b, small);
  li.append(n, body);
  if (extra.length > 0) {
    const side = document.createElement("span");
    side.className = "th-l-c";
    side.append(...extra);
    li.append(side);
  }
  return li;
}

function activeSnippets(entries: readonly SettingEntry[]): number {
  const entry = entries.find((e) => e.spec.key === CSS_SNIPPETS_KEY);
  if (typeof entry?.value !== "string") return 0;
  try {
    return parseCssSnippets(entry.value).snippets.filter((snippet) => snippet.enabled).length;
  } catch {
    return 0;
  }
}

/// La sezione «Gli strati» (`custom: "layers"`): chi disegna che cosa, dal più
/// alto, e dove si regola. Da `thLayersHTML` del simulatore.
export function renderThemeLayers(
  parts: SectionParts,
  entries: readonly SettingEntry[],
  themes: readonly ThemeInfo[],
): void {
  const counts = modifiedCountsByPage(entries);
  const mounted = currentThemeOptions().themeId || currentThemeId();
  const mountedName = galleryThemes(themes).find((theme) => theme.id === mounted)?.name ?? mounted;
  const snippets = activeSnippets(entries);
  const snippetState =
    snippets === 0
      ? t("settings.themes.layers.snippets.none")
      : snippets === 1
        ? t("settings.themes.layers.snippets.one")
        : t("settings.themes.layers.snippets.many", { n: snippets });

  const snippetChip = chip(t("settings.themes.layers.snippets.chip"), "code");
  snippetChip.addEventListener("click", () => void revealSetting(CSS_SNIPPETS_KEY));
  const adjust = ["colore", "testo", "spazio"]
    .map((id) => pageChip(id, counts))
    .filter((el): el is HTMLButtonElement => el !== null);
  const frame = pageChip("finestra", counts);

  const list = document.createElement("ol");
  list.className = "th-layers";
  list.reversed = true;
  const themeRow = layerRow(
    2,
    t("settings.themes.layers.theme.title", { name: mountedName }),
    t("settings.themes.layers.theme.text"),
    [liveSwatch()],
    true,
  );
  themeRow.querySelector("b")!.dataset.thLayerTheme = "";
  list.append(
    layerRow(4, t("settings.themes.layers.snippets.title"), t("settings.themes.layers.snippets.text", { state: snippetState }), [snippetChip]),
    layerRow(3, t("settings.themes.layers.adjust.title"), t("settings.themes.layers.adjust.text"), adjust),
    themeRow,
    layerRow(1, t("settings.themes.layers.fub.title"), t("settings.themes.layers.fub.text"), frame ? [frame] : []),
  );
  parts.body.append(list);
}
