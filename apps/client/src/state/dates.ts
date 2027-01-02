// Le date di `@` (K6): dove sta la giornaliera di un giorno e quando comincia
// la settimana. La cartella e il formato sono le impostazioni di
// `fub.template` (`daily.folder`, `daily.format`; la cartella vuota segue la
// regola gemella di `fub_abi::rules::folders::daily`), il primo giorno è
// `locale.first-day-of-week` o, vuoto, quello del sistema. Si rileggono
// quando cambiano; il nome della giornaliera è il gemello di `daily_name` in
// `crates/fub-features/src/template.rs`.

import { resolvedLanguage, catalogLanguage, languageCurrent } from "../i18n/strings";
import { settings, vaultEntries } from "../host/query";
import { DAILY_FOLDERS, dailyFolderOf, trimmed } from "../rules/mirrored";
import type { Weekday } from "../host/contract";
import { Race } from "../ui/race";
import type { Lifetime } from "../ui/lifetime";
import { onEvent } from "./kernel";
import { systemFirstDayFor, systemLocale } from "./locale";
import { emit, on, openVaultRoot } from "./store";

const TEMPLATE_PLUGIN = "fub.template";
export const DAILY_FOLDER_KEY = "daily.folder";
export const DAILY_FORMAT_KEY = "daily.format";
export const FIRST_DAY_KEY = "locale.first-day-of-week";
const TIMEZONE_KEY = "locale.timezone";
const DEFAULT_FORMAT = "YYYY-MM-DD";
const WATCHED = new Set([DAILY_FOLDER_KEY, DAILY_FORMAT_KEY, FIRST_DAY_KEY, TIMEZONE_KEY]);

const WEEKDAYS: readonly Weekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

/// La cartella scritta nell'impostazione, già pulita; vuota = di serie.
let written = "";
/// La cartella di serie che ha già delle note (il diario da non spostare), se
/// c'è: la cerca `refresh`.
let diary: string | null = null;
let format = DEFAULT_FORMAT;
let firstDay: Weekday | null = null;
let timezone = "";
const race = new Race();

const MONTHS_IT = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS_IT = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"];
const WEEKDAYS_EN = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/// Il nome della giornaliera di `iso` (`YYYY-MM-DD`) nel formato dichiarato,
/// come lo scrive `note.daily`: token `YYYY`, `YY`, `MMMM`, `MMM`, `MM`, `M`,
/// `DD`, `D`, `dddd`, `ddd`, il più lungo prima; `[…]` resta com'è. I nomi in
/// italiano o, per ogni altra lingua, in inglese.
export function dailyName(pattern: string, iso: string, language: string): string {
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const weekday = ((new Date(year, month - 1, day).getDay() + 6) % 7) + 1;
  const [months, weekdays] = language === "it" ? [MONTHS_IT, WEEKDAYS_IT] : [MONTHS_EN, WEEKDAYS_EN];
  const monthName = months[Math.min(Math.max(month, 1), 12) - 1]!;
  const weekdayName = weekdays[weekday - 1]!;
  const short = (name: string) => [...name].slice(0, 3).join("");
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  const tokens: readonly (readonly [string, string])[] = [
    ["YYYY", pad(year, 4)],
    ["YY", pad(((year % 100) + 100) % 100)],
    ["MMMM", monthName],
    ["MMM", short(monthName)],
    ["MM", pad(month)],
    ["M", String(month)],
    ["DD", pad(day)],
    ["D", String(day)],
    ["dddd", weekdayName],
    ["ddd", short(weekdayName)],
  ];
  let out = "";
  let rest = pattern;
  while (rest.length > 0) {
    if (rest.startsWith("[")) {
      const end = rest.indexOf("]");
      if (end !== -1) {
        out += rest.slice(1, end);
        rest = rest.slice(end + 1);
        continue;
      }
    }
    const token = tokens.find(([name]) => rest.startsWith(name));
    if (token) {
      out += token[1];
      rest = rest.slice(token[0].length);
    } else {
      const char = String.fromCodePoint(rest.codePointAt(0)!);
      out += char;
      rest = rest.slice(char.length);
    }
  }
  return out;
}

/// La lingua dei nomi di mesi e giorni: italiano o, per ogni altra, inglese.
function namesLanguage(): string {
  return catalogLanguage(resolvedLanguage()) === "it" ? "it" : "en";
}

/// La cartella delle giornaliere adesso: quella scritta, il diario che il
/// vault ha già, o il nome nella lingua dell'interfaccia (si legge a ogni
/// domanda, così segue un cambio di lingua senza rileggere niente).
export function currentDailyFolder(): string {
  return dailyFolderOf(written, namesLanguage(), (name) => name === diary);
}

/// Il path della giornaliera di `iso`, senza estensione.
export function dailyPath(iso: string): string {
  return `${currentDailyFolder()}/${dailyName(format, iso, namesLanguage())}`;
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

type Role = "year" | "year2" | "month" | "monthName" | "monthShort" | "day" | "skip";

/// La regola di una cartella, un formato e una lingua, col formato già letto:
/// l'albero la chiede per ogni nota di una cartella.
interface DailyRule {
  readonly folder: string;
  readonly pattern: string;
  readonly language: string;
  readonly date: (path: string) => string | null;
}

function compileRule(folder: string, pattern: string, language: string): DailyRule {
  const [months, weekdays] = language === "it" ? [MONTHS_IT, WEEKDAYS_IT] : [MONTHS_EN, WEEKDAYS_EN];
  const short = (names: readonly string[]) => names.map((each) => [...each].slice(0, 3).join(""));
  const choice = (names: readonly string[]) => `(${names.map(escapeRegExp).join("|")})`;
  const shortMonths = short(months);
  const tokens: readonly (readonly [string, string, Role])[] = [
    ["YYYY", "(\\d{4})", "year"],
    ["YY", "(\\d{2})", "year2"],
    ["MMMM", choice(months), "monthName"],
    ["MMM", choice(shortMonths), "monthShort"],
    ["MM", "(\\d{2})", "month"],
    ["M", "(\\d{1,2})", "month"],
    ["DD", "(\\d{2})", "day"],
    ["D", "(\\d{1,2})", "day"],
    ["dddd", choice(weekdays), "skip"],
    ["ddd", choice(short(weekdays)), "skip"],
  ];
  let source = "";
  const roles: Role[] = [];
  let rest = pattern;
  while (rest.length > 0) {
    if (rest.startsWith("[")) {
      const end = rest.indexOf("]");
      if (end !== -1) {
        source += escapeRegExp(rest.slice(1, end));
        rest = rest.slice(end + 1);
        continue;
      }
    }
    const token = tokens.find(([written]) => rest.startsWith(written));
    if (token) {
      source += token[1];
      roles.push(token[2]);
      rest = rest.slice(token[0].length);
    } else {
      const char = String.fromCodePoint(rest.codePointAt(0)!);
      source += escapeRegExp(char);
      rest = rest.slice(char.length);
    }
  }
  const shape = new RegExp(`^${source}$`, "u");
  const prefix = `${folder}/`;

  const date = (path: string): string | null => {
    const slash = path.lastIndexOf("/");
    const dot = path.lastIndexOf(".");
    if (dot <= slash) return null;
    const stem = path.slice(0, dot);
    if (!stem.startsWith(prefix)) return null;
    const name = stem.slice(prefix.length);
    const found = shape.exec(name);
    if (!found) return null;
    let year: number | null = null;
    let month: number | null = null;
    let day: number | null = null;
    for (const [index, role] of roles.entries()) {
      const value = found[index + 1]!;
      if (role === "year") year = Number(value);
      else if (role === "year2") year ??= 2000 + Number(value);
      else if (role === "month") month = Number(value);
      else if (role === "monthName") month = months.indexOf(value) + 1;
      else if (role === "monthShort") month = shortMonths.indexOf(value) + 1;
      else if (role === "day") day = Number(value);
    }
    if (year === null || month === null || day === null) return null;
    const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const civil = new Date(Date.UTC(year, month - 1, day));
    if (civil.getUTCFullYear() !== year || civil.getUTCMonth() + 1 !== month || civil.getUTCDate() !== day) return null;
    return dailyName(pattern, iso, language) === name ? iso : null;
  };
  return { folder, pattern, language, date };
}

/// L'ultima regola usata: si rifà quando cambia la cartella, il formato o la
/// lingua, e chi chiede non deve dirlo.
let compiled: DailyRule | null = null;

function ruleFor(folder: string, pattern: string, language: string): DailyRule {
  if (compiled?.folder !== folder || compiled.pattern !== pattern || compiled.language !== language) {
    compiled = compileRule(folder, pattern, language);
  }
  return compiled;
}

/// Il giorno (`AAAA-MM-GG`) della giornaliera `path`, estensione compresa,
/// nella cartella `folderName` e col formato `pattern`; `null` se il nome non
/// è quello che `dailyName` scriverebbe per un giorno. Si legge il nome coi
/// token del formato e si controlla riscrivendolo: un nome ambiguo o un
/// giorno che non esiste non è una giornaliera.
export function dailyDateIn(folderName: string, pattern: string, path: string, language: string): string | null {
  return ruleFor(folderName, pattern, language).date(path);
}

/// Il giorno della giornaliera `path` con cartella e formato di adesso, o
/// `null` se non lo è. Il componente dei template lo ricontrolla
/// (`daily_of` in `crates/fub-features/src/template/view/day.rs`).
export function dailyDate(path: string): string | null {
  return dailyDateIn(currentDailyFolder(), format, path, namesLanguage());
}

/// `dailyDate` per le note che stanno proprio in `folder`, o `null` se lì una
/// giornaliera non può stare: chi disegna una cartella lo chiede una volta, e
/// fuori dal diario non chiede niente per nota. Ogni `/` del formato, anche fra
/// parentesi quadre, è una sottocartella in più.
export function dailyDatesIn(folder: string): ((path: string) => string | null) | null {
  const root = currentDailyFolder();
  if (folder !== root && !folder.startsWith(`${root}/`)) return null;
  const slashes = (text: string): number => text.split("/").length - 1;
  if (slashes(folder) - slashes(root) !== slashes(format)) return null;
  return ruleFor(root, format, namesLanguage()).date;
}

/// Il primo giorno della settimana: 1 = lunedì … 7 = domenica.
export function firstWeekday(): number {
  const chosen = firstDay ?? systemFirstDayFor(languageCurrent(), systemLocale());
  return WEEKDAYS.indexOf(chosen) + 1 || 1;
}

/// Il fuso scelto per il vault; vuoto = quello della macchina.
export function vaultTimezone(): string {
  return timezone;
}

/// La cartella scritta come `valid_folder` la legge: senza spazi e barre ai
/// bordi; vuota o assente è `""`, cioè «di serie».
export function writtenDailyFolder(value: unknown): string {
  return typeof value === "string" ? trimmed(value).replace(/^\/+|\/+$/g, "") : "";
}

/// La prima cartella di serie che contiene già una nota, a qualunque
/// profondità, nell'ordine della regola; `null` se nessuna. Una domanda che
/// fallisce vale «no», come in Rust.
async function findDiary(): Promise<string | null> {
  for (const [, name] of DAILY_FOLDERS) {
    const found = await vaultEntries({ offset: 0, limit: 1 }, "document", { path: name, descendants: true })
      .then((page) => page.items.length > 0, () => false);
    if (found) return name;
  }
  return null;
}

/// Il formato scritto, o quello di sempre se è vuoto.
export function dailyFormat(value: unknown): string {
  const written = typeof value === "string" ? value.trim() : "";
  return written || DEFAULT_FORMAT;
}

async function refresh(): Promise<void> {
  await race.last(async (expected) => {
    const [template, host] = await expected(Promise.all([settings(TEMPLATE_PLUGIN), settings()]));
    const value = (key: string) => [...template, ...host].find((entry) => entry.spec.key === key)?.value;
    const nextWritten = writtenDailyFolder(value(DAILY_FOLDER_KEY));
    const nextDiary = nextWritten === "" ? await expected(findDiary()) : null;
    const before = JSON.stringify([written, diary, format, firstDay]);
    written = nextWritten;
    diary = nextDiary;
    format = dailyFormat(value(DAILY_FORMAT_KEY));
    const day = value(FIRST_DAY_KEY);
    firstDay = WEEKDAYS.includes(day as Weekday) ? (day as Weekday) : null;
    const zone = value(TIMEZONE_KEY);
    timezone = typeof zone === "string" ? zone.trim() : "";
    if (JSON.stringify([written, diary, format, firstDay]) !== before) emit("dates");
  });
}

/// Tiene cartella, formato e primo giorno allineati alle impostazioni finché
/// `lifetime` è vivo. Un'impostazione che non si legge lascia i valori di prima.
export function mountDates(lifetime: Lifetime): void {
  const again = (): void => void refresh().catch(() => {});
  lifetime.add(onEvent("setting_changed", (event) => {
    if (WATCHED.has(event.key)) again();
  }));
  lifetime.add(onEvent("vault_opened", again));
  // Senza cartella scritta e senza diario, la prima giornaliera (o un diario
  // portato da fuori) decide dove vanno le altre: si guarda di nuovo finché
  // non lo si trova, poi più.
  lifetime.add(onEvent("index_updated", () => {
    if (written === "" && diary === null) again();
  }));
  lifetime.add(on("vault", again));
  lifetime.add(() => {
    race.cancel();
    written = "";
    diary = null;
    format = DEFAULT_FORMAT;
    firstDay = null;
    timezone = "";
  });
  if (openVaultRoot() !== undefined) again();
}
