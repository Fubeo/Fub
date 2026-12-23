// La finestrina: Fub in miniatura, tutta in em (simulatore, `settings-preview.js`,
// `pwHTML`/`pwPaint`). Fa da scena `win` nell'anteprima delle impostazioni. La
// galleria dei temi ha ancora la sua copia (`themeWindow`, classi `thw-*`):
// passarla a questa è un lavoro a parte, perché cambia le foto della galleria.
//
// Differenze forzate dall'app, ognuna col suo perché:
// - le classi corte del simulatore (`on`, `lk`) prendono il prefisso `pw-`:
//   l'anatomia della pelle vuole hook unici in tutta la serie;
// - la famiglia dell'accento non la ricalcola `tintOf`: la dà la ricetta vera
//   della serie (`palette`), la stessa che colora l'app;
// - i colori del tema vengono da `themeSwatch` (il foglio già validato), non
//   dalla tabella `thPw` del simulatore;
// - niente filo, trama e raggio di «Notte»: nell'app quel tema non ha opzioni.
import { DEFAULT_ACCENT_HUE, palette } from "../../../../theme/scrittoio/recipe";
import { SERIES_THEME_ID, themeSwatch, type Theme } from "../../../../theme/theme";
import { icon } from "../../../../ui/icons";

export type PreviewGet = (key: string) => unknown;

/// I token colore del foglio di un tema e il nome che prendono nella finestrina.
const WINDOW_TOKENS: ReadonlyArray<readonly [string, string]> = [
  ["bg", "--p-bg"],
  ["bg-hover", "--p-bar"],
  ["sheet", "--p-sheet"],
  ["sheet-2", "--p-tray"],
  ["border", "--p-line"],
  ["border-strong", "--p-mute"],
  ["text", "--p-ink"],
];

const PW_RAIL: ReadonlyArray<readonly [string, string]> = [
  ["files", "folder"],
  ["search", "search"],
  ["graph", "graph"],
  ["tags", "tag"],
  ["calendar", "calendar"],
];

/// Le parti che si possono spegnere, con la voce che le accende.
const PW_PARTS: ReadonlyArray<readonly [string, string]> = [
  ["chrome.rail.visible", "rail"],
  ["chrome.sidebar.visible", "side"],
  ["chrome.inspector.visible", "insp"],
  ["chrome.toolbar.visible", "tools"],
  ["chrome.formatbar.visible", "tray"],
  ["chrome.status.visible", "status"],
];

export function pwHTML(): string {
  const rail = PW_RAIL.map(([id, name]) => `<i data-r="${id}">${icon(name)}</i>`).join("");
  return (
    `<div class="pw"><div class="pw-in"><div class="pw-sys"><b></b><span></span><i></i><i></i><i></i></div><div class="pw-body">` +
    `<div class="pw-rail">${rail}<span></span><i class="pw-cfg">${icon("settings")}</i></div>` +
    `<div class="pw-side"><div class="pw-tools"><i></i><i></i><span></span><i></i></div><u></u><u></u><u class="pw-on"></u><u></u><u></u><u></u></div>` +
    `<div class="pw-main"><div class="pw-tabs"><b></b><b class="pw-on"></b><b></b><b class="pw-st"></b><span></span><span class="pw-wc"><i></i><i></i><i></i></span></div>` +
    `<div class="pw-sheet"><div class="pw-tray"><i></i><i></i><i></i><s></s><i></i><i></i></div><div class="pw-page"><h6></h6><p></p><p class="pw-lk"></p><p></p><p></p><p></p></div><div class="pw-status"><i></i><span></span><i></i></div></div></div>` +
    `<div class="pw-insp"><u></u><u></u><u></u><u></u></div></div></div></div>`
  );
}

/// I colori di un tema in una luce: quelli del suo foglio sopra quelli della
/// serie, poi l'accento (della tinta scelta, o del tema se la tinta è quella
/// di serie e il tema ne porta una sua).
export function pwColors(win: HTMLElement, themeId: string, light: Theme, high: boolean, hue: number = DEFAULT_ACCENT_HUE): void {
  const contrast = high ? "high" : "normal";
  const series = themeSwatch(SERIES_THEME_ID, light, contrast);
  const own = themeId === SERIES_THEME_ID ? {} : themeSwatch(themeId, light, contrast);
  for (const [token, name] of WINDOW_TOKENS) {
    const value = own[token] ?? series[token];
    if (value) win.style.setProperty(name, value);
    else win.style.removeProperty(name);
  }
  const recipe = palette(light, contrast, hue);
  const ownAccent = hue === DEFAULT_ACCENT_HUE ? own["accent"] : undefined;
  const accent = ownAccent ?? recipe["accent"] ?? series["accent"] ?? "";
  const wash = (hue === DEFAULT_ACCENT_HUE ? own["accent-wash"] : undefined) ?? recipe["accent-wash"] ?? "";
  win.style.setProperty("--p-acc", accent);
  win.style.setProperty("--p-sel", `color-mix(in srgb, ${accent} ${light === "dark" ? 22 : 14}%, transparent)`);
  win.style.setProperty("--p-wash", wash);
  win.dataset.l = light;
  win.dataset.c = contrast;
}

const flag = (value: unknown): "on" | "off" => (value ? "on" : "off");
const media = (query: string): boolean => typeof matchMedia === "function" && matchMedia(query).matches;
/// «Come il sistema»: la luce e il contrasto che il sistema chiede adesso.
const systemDark = (): boolean => media("(prefers-color-scheme: dark)");
const systemHigh = (): boolean => media("(prefers-contrast: more)");

/// Riallinea la finestrina ai valori: luce, contrasto, tinta, barre, spazio,
/// cornice, avvio, zoom, parti accese e ordine della barra di sinistra.
export function pwPaint(win: HTMLElement, get: PreviewGet): void {
  const theme = get("appearance.theme");
  const contrast = get("appearance.contrast");
  // Ogni altro valore è «come il sistema»: l'host lo scrive vuoto.
  const light: Theme = theme === "dark" || theme === "light" ? theme : systemDark() ? "dark" : "light";
  const high = contrast === "high" || (contrast !== "normal" && systemHigh());
  const hue = typeof get("appearance.accent") === "number" ? (get("appearance.accent") as number) : DEFAULT_ACCENT_HUE;
  const themeId = typeof get("appearance.theme-id") === "string" && get("appearance.theme-id") !== "" ? String(get("appearance.theme-id")) : SERIES_THEME_ID;
  pwColors(win, themeId, light, high, hue);
  const d = win.dataset;
  d.bars = String(get("appearance.bars") ?? "");
  d.dens = String(get("appearance.density") ?? "");
  d.frame = String(get("chrome.frame") ?? "");
  d.start = String(get("files.startup") || "prev");
  const put = (name: string, value: unknown): void => {
    if (value === undefined || value === null || value === "") win.style.removeProperty(name);
    else win.style.setProperty(name, String(value));
  };
  put("--k", get("chrome.compactness"));
  put("--z", get("appearance.zoom"));
  for (const [key, name] of PW_PARTS) d[name] = flag(get(key) ?? true);
  const order = Array.isArray(get("chrome.rail.order")) ? (get("chrome.rail.order") as string[]) : [];
  const hidden = Array.isArray(get("chrome.rail.hidden")) ? (get("chrome.rail.hidden") as string[]) : [];
  for (const el of win.querySelectorAll<HTMLElement>(".pw-rail [data-r]")) {
    const at = order.indexOf(el.dataset.r ?? "");
    el.style.order = String(at < 0 ? 9 : at);
    el.hidden = hidden.includes(el.dataset.r ?? "");
  }
}
