// Le regole che esistono **in due lingue**, e che una fixture generata tiene
// uguali.
//
// Ogni funzione di questo file ha una gemella in Rust dentro
// `crates/fub-abi/src/rules/` (o nel modello, per quelle che ci stavano da
// prima), e il legame non è un commento: `crates/fub-abi/tests/rules_mirror.rs`
// genera `__fixtures__/rules-samples.json` con la risposta di Rust caso per
// caso, e `rules-mirror.test.ts` pretende che qui esca la stessa. Cambiare la
// regola da un lato solo è rosso.
//
// Perché esistono due volte: sono tutte cose che la UI deve sapere **prima** di
// un giro IPC — che nome scrivere sotto un'icona mentre l'albero si disegna, se
// barrare una riga mentre si digita, se due nomi sono lo stesso nome per trovare
// la folder note di una cartella. Il traguardo dichiarato dal §6.2 è che questo
// file sparisca, compilando `fub-abi` a wasm32; fino ad allora la duplicazione
// resta, ma sotto lo stesso presidio dei tipi.
//
// **Non aggiungere qui una regola senza la sua gemella Rust e i suoi casi nella
// fixture**: sarebbe di nuovo una copia che nessuno confronta.
import type { DocChanges, EventMask, KernelEvent, Subject } from "../host/contract";

/// L'ultimo segmento di un path: `Progetti/Alpha.md` → `Alpha.md`.
///
/// Non ha una gemella Rust (di là è `rsplit('/')` scritto sul posto) ed è qui
/// perché [`pageName`] la usa.
export function childName(path: string): string {
  return path.split("/").pop() ?? path;
}

/// Il "nome pagina" di un `DocId`: basename senza l'ultima estensione.
///
/// Gemella di `DocId::page_name`. Si toglie ciò che segue l'ultimo punto, a
/// meno che il punto sia il primo carattere del basename — un dotfile non ha
/// estensione, il punto è parte del nome.
///
/// Non consulta le estensioni *gestite* (`VaultInfo.extensions`): un `DocId`
/// arriva dal vault, quindi un'estensione gestita ce l'ha già, e filtrarci sopra
/// era proprio ciò che faceva dissentire risoluzione e display — per
/// `note.backup` il kernel risolveva `note` e la UI mostrava `note.backup`.
export function pageName(id: string): string {
  const base = childName(id);
  const stem = stemOf(base);
  if (stem !== FOLDER_PAGE_STEM || base.length === id.length) return stem;
  // La pagina della cartella (ADR 0229): `X/_index.md` si chiama `X`.
  return childName(id.slice(0, id.length - base.length - 1));
}

/// Il nome, senza estensione, del file che fa da pagina alla sua cartella.
/// Gemello di `fub_abi::model::FOLDER_PAGE_STEM`.
export const FOLDER_PAGE_STEM = "_index";

/// È la pagina di una cartella (`X/_index.<ext>`, non nella radice)? Gemella
/// di `DocId::is_folder_page`.
export function isFolderPage(id: string): boolean {
  const base = childName(id);
  return base.length !== id.length && stemOf(base) === FOLDER_PAGE_STEM;
}

function stemOf(base: string): string {
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

/// Il testo senza spazi ai bordi, con gli spazi di Unicode come `str::trim` di
/// Rust. Il `trim()` di JavaScript toglie anche U+FEFF e lascia U+0085: lo
/// stesso nome avrebbe due chiavi, una per parte.
export function trimmed(s: string): string {
  let from = 0;
  let to = s.length;
  while (from < to && SPACE.test(s[from]!)) from += 1;
  while (to > from && SPACE.test(s[to - 1]!)) to -= 1;
  return s.slice(from, to);
}

const SPACE = /\p{White_Space}/u;

/// La chiave con cui due nomi si scoprono lo stesso nome: trim, NFC, minuscolo.
///
/// Gemella di `fub_abi::rules::path::resolution_key`, ed è **l'unico** modo in
/// cui questa parte del codice ha il diritto di confrontare due nomi di
/// documento. Il `toLowerCase()` da solo non basta: un vault sincronizzato con
/// macOS ha i nomi file in NFD (`e` + accento combinante) mentre il legame
/// digitato è NFC, e senza `normalize` la folder note di `Città/` non si trova e
/// il nome ambiguo non si riconosce — su un vault Linux tutto sembra a posto,
/// che è il modo peggiore di sbagliare.
export function resolutionKey(s: string): string {
  return trimmed(s).normalize("NFC").toLowerCase();
}

/// Il testo senza accenti, come lo confronta chi **cerca**: chi digita `perche`
/// vuole anche «perché». Non è una regola di identità: due note che
/// differiscono per un accento restano due note.
///
/// Gemella di `fub_abi::rules::composition::unaccented`, la regola dell'indice.
/// Solo i segni U+0300-U+036F: in altre scritture un segno combinante fa
/// un'altra lettera (`か` e `が`).
export function unaccented(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");
}

/// La chiave con cui la ricerca confronta due testi: senza accenti né maiuscole.
export function searchKey(s: string): string {
  return trimmed(unaccented(s)).toLowerCase();
}

/// I caratteri ASCII che restano nudi in un riferimento: il set «path» di RFC
/// 3986 meno le parentesi tonde. Il non-ASCII resta com'è, leggibile.
const PATH_SAFE = /^[A-Za-z0-9\-._~/:@!$&+,;='*]$/;

/// Il riferimento relativo con cui `from` punta `to`, due `DocId`: dalla
/// cartella di `from`, coi `../` che servono, e coi caratteri che un path non
/// può tenere nudi scritti come `%XX`.
///
/// Gemella di `fub_abi::rules::path::relative_ref`: è il testo che il kernel
/// scrive quando riscrive un link dopo un rename, e la shell scrive lo stesso
/// quando un link nasce, o il primo rename lo riscriverebbe in un diff che
/// nessuno ha chiesto.
export function relativeRef(from: string, to: string): string {
  const cut = from.lastIndexOf("/");
  const fromDir = from.slice(0, Math.max(cut, 0)).split("/").filter((part) => part !== "");
  const toParts = to.split("/").filter((part) => part !== "");
  let common = 0;
  // L'ultimo segmento di `to` è il file: non conta come cartella in comune
  // nemmeno se si chiama come una.
  while (common < fromDir.length && common < toParts.length - 1 && fromDir[common] === toParts[common]) common++;
  const path = `${"../".repeat(fromDir.length - common)}${toParts.slice(common).join("/")}`;
  let out = "";
  for (const char of path) {
    const code = char.codePointAt(0)!;
    out += code > 0x7f || PATH_SAFE.test(char) ? char : `%${code.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  // Un primo segmento che si leggerebbe come lo schema di un indirizzo
  // (`nota:1.png`) resta un path con `./` davanti.
  return /^[A-Za-z][A-Za-z0-9+.-]+:/.test(out) ? `./${out}` : out;
}

/// Gli spazi che Rust toglie da un `str::trim`: la proprietà Unicode
/// `White_Space`, che non è quella di `String.prototype.trim` (NEL sì, BOM
/// no).
const EDGE_SPACE = /^\p{White_Space}+|\p{White_Space}+$/gu;

function hexValue(byte: number): number | null {
  if (byte >= 0x30 && byte <= 0x39) return byte - 0x30;
  if (byte >= 0x61 && byte <= 0x66) return byte - 0x61 + 10;
  if (byte >= 0x41 && byte <= 0x46) return byte - 0x41 + 10;
  return null;
}

/// Le sequenze `%XX` decodificate. Una sequenza che non è esadecimale o è
/// troncata resta com'era; se i byte che escono non sono UTF-8, torna `s`.
///
/// Gemella di `fub_abi::rules::path::percent_decode`.
function percentDecode(s: string): string {
  if (!s.includes("%")) return s;
  const bytes = new TextEncoder().encode(s);
  const out: number[] = [];
  for (let at = 0; at < bytes.length; ) {
    if (bytes[at] === 0x25 && at + 2 < bytes.length) {
      const high = hexValue(bytes[at + 1]!);
      const low = hexValue(bytes[at + 2]!);
      if (high !== null && low !== null) {
        out.push(high * 16 + low);
        at += 3;
        continue;
      }
    }
    out.push(bytes[at]!);
    at++;
  }
  try {
    // Il BOM in testa resta, come in Rust.
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(new Uint8Array(out));
  } catch {
    return s;
  }
}

/// Il path del vault a cui porta `raw` scritto dentro `src`, letterale come
/// l'ha scritto chi l'ha scritto; `null` se non porta a una risorsa del
/// vault: un frammento solo, un path vuoto, un `..` che esce dalla radice.
/// Un path che comincia con `/` parte dalla radice del vault.
///
/// Gemella di `fub_abi::rules::path::resolve_against`: la shell la usa per
/// riscrivere le immagini e i collegamenti di un disegno incollati in un
/// disegno di un'altra cartella.
export function resolveAgainst(src: string, raw: string): string | null {
  const hash = raw.indexOf("#");
  const path = percentDecode((hash < 0 ? raw : raw.slice(0, hash)).replace(EDGE_SPACE, ""));
  if (path === "") return null;
  const absolute = path.startsWith("/");
  const cut = src.lastIndexOf("/");
  const segments = absolute ? [] : src.slice(0, Math.max(cut, 0)).split("/").filter((part) => part !== "");
  for (const segment of (absolute ? path.slice(1) : path).split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      // Fuori dal vault non c'è niente.
      if (segments.pop() === undefined) return null;
      continue;
    }
    segments.push(segment);
  }
  return segments.length === 0 ? null : segments.join("/");
}

// --- la politica dei nomi (§15.5) -------------------------------------------

/// Quale domanda si sta ponendo su un nome. Gemella di
/// `fub_abi::rules::path_policy::Naming`.
///
/// `existing` = un nome che c'è già (aprirlo, elencarlo, rinominarlo *via*):
/// passa tutto ciò che un filesystem può contenere. `new` = un nome che nasce:
/// vale la regola più stretta di tutti i filesystem su cui il vault potrebbe
/// finire, non quella di chi lo sta scrivendo adesso.
export type Naming = "existing" | "new";

/// L'etichetta di ciò che non va in un nome. Gemella di `NameFault::tag()`.
///
/// È un'etichetta e non un messaggio di proposito: la frase che l'utente legge
/// sta nel catalogo (`i18n/`), come ogni altra frase della shell.
export type NameFault =
  | "empty"
  | "traversal"
  | "machine"
  | "control"
  | "reserved"
  | "device"
  | "trailing-dot"
  | "hidden"
  | "too-long";

/// I caratteri che un filesystem si riserva, uniti fra i tre sistemi.
const RESERVED_CHARS = new Set(["<", ">", ":", '"', "|", "?", "*", "\\", "/"]);

/// I device DOS, che su Windows non sono nomi di file a nessuna estensione.
const DOS_DEVICES = new Set([
  "CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$",
  "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "COM¹", "COM²", "COM³",
  "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9", "LPT¹", "LPT²", "LPT³",
]);

/// Le cartelle che sono lo **spazio macchina** del vault e non il suo
/// contenuto. Gemella di `MACHINE_DIRS`: di là la politica di esclusione dice
/// che la scansione non le guarda, qui che nessun nome le nomina. In maiuscolo:
/// su un disco che non distingue le maiuscole `.Fub` è `.fub`.
const MACHINE_DIRS = new Set([".FUB", ".TRASH"]);

/// Il massimo per **segmento**, in byte. Gemella di `MAX_SEGMENT_BYTES`.
const MAX_SEGMENT_BYTES = 255;

/// Quanti byte occupa questa stringa in UTF-8.
///
/// **Non** `s.length`, che conta code unit UTF-16: 64 emoji sono 128 code unit e
/// 256 byte, quindi contando `length` si lascerebbe creare un nome che il
/// filesystem rifiuta. È lo stesso inganno che `offsets.ts` esiste per
/// disinnescare, applicato ai nomi.
const utf8Bytes = (s: string): number => new TextEncoder().encode(s).length;

/// Il nome è un device DOS? Si guarda il pezzo fino al primo punto, senza
/// distinzione di caso. Non è uno `startsWith`: `CONtratto` e `COM10` cominciano
/// come un device e non lo sono. Gli spazi in coda al pezzo Windows li toglie, e
/// si piegano solo le lettere ASCII: una `ı` non è una `I`.
function isDosDevice(segment: string): boolean {
  const stem = (segment.split(".")[0] ?? segment).replace(/ +$/, "");
  return DOS_DEVICES.has(stem.replace(/[a-z]/g, (letter) => letter.toUpperCase()));
}

/// Perché questo path non si può usare, o `null` se si può.
///
/// Gemella di `fub_abi::rules::path_policy::check`. **L'ordine dei controlli è
/// contratto**, non un dettaglio: un nome sbagliato in più modi risponde col
/// primo dell'elenco, e la fixture confronta *quella* risposta — due ordini
/// diversi darebbero due guasti diversi sullo stesso nome.
///
/// Un nome **nuovo** si giudica nella forma in cui verrebbe scritto, cioè su
/// `normalizedName` e non su ciò che è stato digitato: senza, le due funzioni si
/// contraddicono nei due versi — `" .nota.md"` passava e nasceva `".nota.md"`,
/// un file che la scansione salta; `"nota.md "` veniva rifiutato per un nome che
/// sarebbe nato `"nota.md"`. Comporle qui invece che a ogni chiamata è tutto il
/// punto: la disciplina che si ripete a ogni sito è quella che il sito nuovo non
/// eredita.
export function nameFault(path: string, naming: Naming): NameFault | null {
  const judgedPath = naming === "new" ? normalizedName(path) : path;
  if (trimmed(judgedPath) === "") return "empty";
  const segments = judgedPath.split("/");
  for (const [i, segment] of segments.entries()) {
    if (segment === "" || segment === "." || segment === "..") return "traversal";
    // Il recinto interno, e vale per entrambe le domande: `.fub/` e `.trash/`
    // stanno dentro il vault e non sono il vault. Arriva prima di `hidden`
    // perché a chi legge serve la frase giusta — quella cartella non è «un nome
    // che la scansione salterebbe», è la cartella di Fub.
    if (MACHINE_DIRS.has(segment.toUpperCase())) return "machine";
    if (naming === "existing") {
      // L'altra metà del recinto: un primo segmento che comincia con una
      // lettera di drive non nomina un posto **dentro** il vault, lo nomina al
      // posto del vault — su Windows `Path::join` butta via la base davanti a
      // `C:/…`. Sta qui e non fuori dal ramo perché per un nome che **nasce** la
      // porta è già chiusa dai caratteri riservati, e con la frase giusta: chi
      // digita `a:b.md` va avvisato del due punti, non di essere uscito dal
      // vault. La falla era tutta di qua — i riservati non si guardano su un
      // nome che si dichiara esistente.
      if (i === 0 && /^[A-Za-z]:/.test(segment)) return "traversal";
      // La stessa fuga col separatore di Windows: `..\\..\\x` è un segmento
      // per `split("/")` e tre per `Path::join`.
      if (segment.includes("\\")) return "reserved";
      continue;
    }
    for (const ch of segment) {
      // `\p{Cc}` è la categoria Unicode dei controlli, la stessa che Rust legge
      // con `char::is_control`.
      if (/\p{Cc}/u.test(ch)) return "control";
    }
    for (const ch of segment) {
      if (RESERVED_CHARS.has(ch)) return "reserved";
    }
    if (isDosDevice(segment)) return "device";
    // Solo il punto: uno spazio in coda qui non arriva più — `normalizedName`
    // l'ha già tolto, ed è la stessa da cui `segment` viene.
    if (segment.endsWith(".")) return "trailing-dot";
    if (segment.startsWith(".")) return "hidden";
    if (utf8Bytes(segment) > MAX_SEGMENT_BYTES) return "too-long";
  }
  return null;
}

/// La forma con cui un nome **nuovo** si scrive sul disco: ogni segmento senza
/// spazi ai bordi, tutto in NFC.
///
/// Gemella di `path_policy::normalized`. La NFC non è cosmetica: `resolutionKey`
/// fa collassare NFC e NFD sulla stessa chiave, quindi per Fub sono lo stesso
/// nome, e per il filesystem di Linux sono due file — crearne uno in NFD accanto
/// a uno in NFC vorrebbe dire un vault con due documenti che il grafo conta come
/// uno.
export function normalizedName(path: string): string {
  return path
    .split("/")
    .map((segment) => trimmed(segment).normalize("NFC"))
    .join("/");
}

/// Dove comincia e finisce un `#tag`.
export interface FoundTag {
  /// Il nome senza il `#`.
  name: string;
  /// In **code unit**, `#` compreso: è la valuta di CodeMirror, e la gemella
  /// Rust risponde in byte perché è la valuta del modello. La conversione la fa
  /// la fixture, componendo `byte_to_utf16` — che è già rispecchiata qui sopra.
  from: number;
  to: number;
}

/// «Alfanumerico» nel senso di `char::is_alphanumeric()` di Rust: Alphabetic
/// più le tre categorie di numero. **Non** include i segni combinanti, ed è la
/// riga da cui dipende che `#Café` scritto decomposto sia lo stesso tag di qua
/// e di là — cioè uno solo per il vault (0107, `568874c`).
export const ALPHANUMERIC = /[\p{Alphabetic}\p{Nd}\p{Nl}\p{No}]/u;
/// I caratteri che stanno **dentro** il nome di un tag. Esportata perché il
/// completamento deve conoscere la stessa classe mentre il tag è a metà: due
/// classi vorrebbero dire un popup che si apre su un token che, finito di
/// scrivere, non è un tag.
export const TAG_CHARACTER = /[\p{Alphabetic}\p{Nd}\p{Nl}\p{No}_/-]/u;

/// I `#tag` di un frammento di **testo semplice** (chi chiama deve già aver
/// escluso codice inline, blocchi di codice e frontmatter).
///
/// Gemella di `fub_abi::rules::tag::scan_tags`, ed è la regola che la §4.4 ha
/// trovato scritto **tre** volte nella shell e diversa in tutte e tre — nessuna
/// delle quali era questa. Le differenze non erano di stile: la vivi preview
/// pretendeva spazio o parentesi prima del `#` (quindi `vedi.#tag` non era un
/// tag mentre lo era per il modello), accettava i segni combinanti dentro il
/// nome (quindi `#Café` decomposto ne dava uno più lungo), e scartava come
/// «tutte cifre» anche le cifre non ASCII.
///
/// Non è una regex: la condizione sul carattere **precedente** guarda un punto
/// di codice e non una code unit, e una regex con lookbehind su `.` avrebbe
/// riguardato mezza coppia surrogata.
export function scanTags(text: string): FoundTag[] {
  const out: FoundTag[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "#") {
      i += 1;
      continue;
    }
    // Il `#` non deve seguire un carattere alfanumerico. `codePointAt` sul
    // carattere prima: se è un low surrogate, si torna indietro di due.
    if (i > 0) {
      const beforeLowSurrogate = text.charCodeAt(i - 1);
      const previousIndex =
        beforeLowSurrogate >= 0xdc00 && beforeLowSurrogate <= 0xdfff && i >= 2 ? i - 2 : i - 1;
      if (ALPHANUMERIC.test(text.slice(previousIndex, i))) {
        i += 1;
        continue;
      }
    }
    let j = i + 1;
    while (j < text.length) {
      const cp = text.codePointAt(j)!;
      const c = String.fromCodePoint(cp);
      if (!TAG_CHARACTER.test(c)) break;
      j += c.length;
    }
    const name = text.slice(i + 1, j);
    if (name !== "" && !/^[0-9]+$/.test(name)) {
      out.push({ name, from: i, to: j });
    }
    i = Math.max(j, i + 1);
  }
  return out;
}

/// Una casella è spuntata?
///
/// Gemella di `TaskMarker::checked()`: `x`/`X` è fatta, ogni altro simbolo — gli
/// stati personalizzati `[/]`, `[-]`, `[>]` — è uno stato **non** completato.
/// `null` è la casella vuota.
export function taskChecked(symbol: string | null): boolean {
  return symbol === "x" || symbol === "X";
}

/// Il segno che introduce la scadenza di un compito. Gemello di
/// `fub_abi::rules::tasks::DUE_MARK`.
export const DUE_MARK = "📅";

/// La scadenza trovata nel testo di un compito: il tratto che occupa (segno
/// compreso, in unità UTF-16 della stringa) e la data, `null` se non si legge.
export interface TaskDue {
  from: number;
  to: number;
  date: string | null;
}

/// La scadenza di un testo, se ha una `📅`.
///
/// Gemella di `fub_abi::rules::tasks::task_due`: l'ultima `📅`; dopo, spazi e
/// tabulazioni saltati; dieci caratteri `AAAA-MM-GG` non seguiti da un'altra
/// cifra. Se esistono come giorno sono la data; altrimenti la scadenza c'è e non
/// si legge, e il tratto arriva alla fine della parola che doveva esserlo.
export function taskDue(text: string): TaskDue | null {
  const from = text.lastIndexOf(DUE_MARK);
  if (from < 0) return null;
  const markEnd = from + DUE_MARK.length;
  let start = markEnd;
  while (text[start] === " " || text[start] === "\t") start++;
  const after = text.slice(start);
  const date = after.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && !/^\d/.test(after.slice(10))) {
    return { from, to: start + 10, date: civilDate(date) ? date : null };
  }
  const word = after.search(/[ \t]/);
  const length = word < 0 ? after.length : word;
  return { from, to: length === 0 ? markEnd : start + length, date: null };
}

/// Quanti giorni da oggi una scadenza resta vicina. Gemello di
/// `fub_abi::rules::tasks::NEAR_DAYS`.
export const NEAR_DAYS = 7;

/// Quanto preme una scadenza leggibile. Gemello di
/// `fub_abi::rules::tasks::DueUrgency`.
export type DueUrgency = "overdue" | "near" | "later";

/// Quanto preme la scadenza `date` rispetto a `today` (tutte e due
/// `AAAA-MM-GG`): scaduta prima di oggi, vicina oggi o entro [`NEAR_DAYS`]
/// giorni, lontana dopo. Gemella di `fub_abi::rules::tasks::due_urgency`, che
/// conta in giorni dall'epoca: le date `AAAA-MM-GG` si confrontano come
/// stringhe.
export function dueUrgency(date: string, today: string): DueUrgency {
  if (date < today) return "overdue";
  const [year, month, day] = today.split("-").map(Number) as [number, number, number];
  const limit = new Date(Date.UTC(year, month - 1, day + NEAR_DAYS));
  const iso = `${String(limit.getUTCFullYear()).padStart(4, "0")}-${String(limit.getUTCMonth() + 1).padStart(2, "0")}-${String(limit.getUTCDate()).padStart(2, "0")}`;
  return date < iso ? "near" : "later";
}

/// Il segno che introduce il promemoria di un compito. Gemello di
/// `fub_abi::rules::tasks::REMINDER_MARK`.
export const REMINDER_MARK = "⏰";

/// L'ora di un promemoria scritto senza ora. Gemella di
/// `fub_abi::rules::tasks::DEFAULT_REMINDER_MINUTE` (le nove).
export const DEFAULT_REMINDER_TIME = "09:00";

/// Il promemoria trovato nel testo di un compito: il tratto che occupa (segno
/// compreso, in unità UTF-16), l'ora del muro `AAAA-MM-GG HH:MM` a cui suona,
/// `null` se non si legge, e se l'ora era scritta.
export interface TaskReminder {
  from: number;
  to: number;
  when: string | null;
  timed: boolean;
}

/// Il promemoria di un testo, se ha un `⏰`.
///
/// Gemella di `fub_abi::rules::tasks::task_reminder`: l'ultimo `⏰`; dopo,
/// spazi e tabulazioni saltati; la data `AAAA-MM-GG` non seguita da un'altra
/// cifra, poi un'ora `HH:MM` facoltativa. Senza ora suona alle nove; ciò che
/// dopo la data comincia con una cifra è un'ora o un refuso (`25:00` non
/// suona alle nove). Un promemoria che non si legge ha il tratto fino alla
/// fine della parola che doveva esserlo.
export function taskReminder(text: string): TaskReminder | null {
  const from = text.lastIndexOf(REMINDER_MARK);
  if (from < 0) return null;
  const markEnd = from + REMINDER_MARK.length;
  const blanks = (at: number) => {
    while (text[at] === " " || text[at] === "\t") at++;
    return at;
  };
  const digitAt = (at: number) => /^[0-9]$/.test(text[at] ?? "");
  const unreadable = (at: number): TaskReminder => {
    const rest = text.slice(at);
    const word = rest.search(/[ \t]/);
    const length = word < 0 ? rest.length : word;
    return { from, to: length === 0 ? markEnd : at + length, when: null, timed: false };
  };
  const start = blanks(markEnd);
  const date = text.slice(start, start + 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || digitAt(start + 10) || !civilDate(date)) return unreadable(start);
  const dateEnd = start + 10;
  const timeStart = blanks(dateEnd);
  if (timeStart === dateEnd || !digitAt(timeStart)) {
    return { from, to: dateEnd, when: `${date} ${DEFAULT_REMINDER_TIME}`, timed: false };
  }
  const clock = text.slice(timeStart, timeStart + 5);
  const shaped = /^(\d{2}):(\d{2})$/.exec(clock);
  if (shaped && Number(shaped[1]) < 24 && Number(shaped[2]) < 60 && !digitAt(timeStart + 5)) {
    return { from, to: timeStart + 5, when: `${date} ${clock}`, timed: true };
  }
  return unreadable(timeStart);
}

/// `AAAA-MM-GG` è un giorno che esiste? Gemella di
/// `fub_abi::rules::tasks::civil_day` (che risponde coi giorni dall'epoca).
function civilDate(text: string): boolean {
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(5, 7));
  const day = Number(text.slice(8, 10));
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
  return day <= days;
}

/// Questo topic sta sotto questo prefisso?
///
/// Gemella di `fub_abi::rules::events::topic_matches` (§10.1). I separatori
/// sono i due della regola dei nomi (§7.4): `:` fra namespace e nome, `.` dentro
/// l'uno e dentro l'altro. Non è `startsWith` per una ragione sola: `com.acme`
/// è un prefisso di caratteri di `com.acmecorp:x`, e un filtro che lo accettasse
/// non toglierebbe il difetto — un abbonato che si sveglia per roba altrui —
/// cambierebbe solo di chi è la roba.
export function topicMatches(prefix: string, topic: string): boolean {
  if (prefix === "") return true;
  if (!topic.startsWith(prefix)) return false;
  const next = topic[prefix.length];
  return next === undefined || next === ":" || next === ".";
}

/// Una cartella dichiarata (allegati, nuove note) letta per una nota. Gemella di
/// `fub_abi::rules::folders::for_note`: `./` comincia dalla cartella
/// della nota, ogni altra cartella è del vault. `""` è la radice.
export function folderForNote(declared: string, source: string): string {
  const folder = trimmed(declared);
  const rest = folder === "." ? "" : folder.startsWith("./") ? folder.slice(2) : null;
  if (rest === null) return folder.replace(/^\/+|\/+$/g, "");
  const own = source.includes("/") ? source.slice(0, source.lastIndexOf("/")) : "";
  const inner = rest.replace(/^\/+|\/+$/g, "");
  if (!own) return inner;
  return inner ? `${own}/${inner}` : own;
}

/// Le cartelle delle giornaliere di serie, una per lingua: la prima è quella
/// di sempre e vale per ogni lingua senza un nome suo.
///
/// Gemella di `fub_abi::rules::folders::DAILY_FOLDERS`.
export const DAILY_FOLDERS: readonly (readonly [string, string])[] = [["en", "Daily"], ["it", "Giornaliere"]];

/// La cartella delle giornaliere (`daily.folder`): lo scritto vince; vuoto,
/// la prima cartella di serie che ha già delle note (il diario non si sposta
/// mai), se no il nome nella lingua `language`.
///
/// Gemella di `fub_abi::rules::folders::daily`.
export function dailyFolderOf(written: string, language: string, hasNotes: (folder: string) => boolean): string {
  const chosen = trimmed(written).replace(/^\/+|\/+$/g, "");
  if (chosen) return chosen;
  const existing = DAILY_FOLDERS.find(([, name]) => hasNotes(name));
  if (existing) return existing[1];
  return (DAILY_FOLDERS.find(([lang]) => lang === language) ?? DAILY_FOLDERS[0]!)[1];
}

/// Questo documento sta dentro questa cartella, a qualunque profondità?
///
/// Gemella di `fub_abi::rules::cartelle::contiene`, che di là è la stessa riga
/// per la maschera degli eventi, per i predicati d'indice e per la selezione di
/// un'esportazione (difetto 0141). La cartella è un prefisso di path perché nel
/// kernel una cartella non esiste ancora (§14.3); la stringa vuota è la radice,
/// e gli slash ai due capi sono cortesia e non componenti — `Progetti`,
/// `Progetti/` e `/Progetti/` sono la stessa cartella.
export function folderContains(folder: string, id: string): boolean {
  const f = folder.replace(/^\/+|\/+$/g, "");
  if (f === "") return true;
  return id.length > f.length && id.startsWith(f) && id[f.length] === "/";
}

/// I documenti che un evento **nomina**, per decidere se riguarda un soggetto.
///
/// Gemella di `Event::names`. Un rename ne nomina due — chi guarda una cartella
/// deve sapere che una nota se n'è andata — e un lotto li nomina tutti. Vuoto =
/// l'evento non parla di documenti, e chi filtra per soggetto lo lascia passare.
export function eventNames(event: KernelEvent): string[] {
  switch (event.type) {
    case "document_changed":
    case "document_removed":
      return [event.id];
    case "document_renamed":
      return [event.from, event.to];
    case "batch_ended":
      return event.changed;
    default:
      return [];
  }
}

/// Questo evento va consegnato a chi ha dichiarato questa maschera?
///
/// Gemella di `fub_abi::rules::events::mask_wants` (§10.1), ed è la regola che
/// la shell applica per decidere quando ridisegnare un pannello. Che sia la
/// stessa del kernel non è un commento: è la fixture generata di
/// `crates/fub-abi/tests/rules_mirror.rs`.
///
/// I quattro filtri sono in and, e ognuno vuoto vuol dire *non filtro*. Il
/// soggetto vale per i soli eventi che un documento lo nominano: `overflow`,
/// `vault_closed` e `job_done` passano comunque, perché nessuno dei tre si
/// riscopre riguardando il vault. Il quarto — *cosa* è cambiato (§22.2) — vale
/// per i soli eventi che un cambiamento lo raccontano: `changes` assente è
/// *non lo so* e passa, `changes` presente e vuoto è *niente è cambiato* e non
/// passa.
export function maskWants(mask: EventMask, event: KernelEvent): boolean {
  if (!mask.kinds.includes(event.type)) return false;
  if (event.type === "custom" && mask.topics.length > 0) {
    if (!mask.topics.some((p) => topicMatches(p, event.topic))) return false;
  }
  if (mask.subjects.length > 0) {
    const named = eventNames(event);
    if (named.length > 0 && !named.some((doc) => mask.subjects.some((s) => subjectHolds(s, doc)))) {
      return false;
    }
  }
  if (mask.changes && mask.changes.length > 0) {
    const changes = eventChanges(event);
    if (changes && !changes.aspects.some((a) => mask.changes.includes(a))) {
      return false;
    }
  }
  return true;
}

/// Cosa è cambiato, per gli eventi che lo raccontano. Gemella di
/// `Event::changes` (§22.2).
export function eventChanges(event: KernelEvent): DocChanges | undefined {
  return event.type === "document_changed" ? (event.changes ?? undefined) : undefined;
}

/// Questo documento sta nel soggetto? Gemella di `Subject::holds`.
export function subjectHolds(subject: Subject, doc: string): boolean {
  return subject.kind === "document"
    ? subject.id === doc
    : folderContains(subject.path, doc);
}

/// Perché una voce di `fonts` di un tema non regge: la prima cosa che non va,
/// nell'ordine famiglia, file, peso, stile. Gemella di
/// `fub_abi::rules::theme_font::ThemeFontFault` (l'etichetta, non la frase).
export type ThemeFontFault =
  | "family"
  | "series_family"
  | "reserved_family"
  | "file"
  | "weight"
  | "style";

/// I limiti e gli elenchi di nomi della regola dei caratteri. La fixture porta
/// i valori di Rust (`theme_font_limit`), e il mirror pretende che siano questi.
export const THEME_FONT_LIMITS = {
  fonts: 8,
  font_bytes: 2 * 1024 * 1024,
  font_total_bytes: 6 * 1024 * 1024,
  family_chars: 64,
  file_name_chars: 64,
  weights: [100, 900] as readonly [number, number],
  series_families: [
    "Newsreader Variable",
    "Hanken Grotesk Variable",
    "IBM Plex Mono",
    "Inter Variable",
    "Literata Variable",
    "JetBrains Mono Variable",
  ] as readonly string[],
  reserved_families: [
    "serif",
    "sans-serif",
    "monospace",
    "cursive",
    "fantasy",
    "system-ui",
    "ui-serif",
    "ui-sans-serif",
    "ui-monospace",
    "ui-rounded",
    "math",
    "emoji",
    "fangsong",
    "inherit",
    "initial",
    "unset",
    "revert",
    "revert-layer",
    "default",
  ] as readonly string[],
} as const;

const FONT_FAMILY = /^[A-Za-z0-9-]+(?: [A-Za-z0-9-]+)*$/;
const FONT_FILE_NAME = /^[A-Za-z0-9_-]+$/;

/// Una voce di `fonts` regge? `null` se sì, altrimenti la prima cosa che non
/// va. Gemella di `fub_abi::rules::theme_font::theme_font_fault`: gli argomenti
/// arrivano da un fascio non fidato, quindi possono essere qualunque valore.
export function themeFontFault(
  family: unknown,
  file: unknown,
  weight: unknown,
  style: unknown,
): ThemeFontFault | null {
  const limits = THEME_FONT_LIMITS;
  if (typeof family !== "string" || family.length > limits.family_chars || !FONT_FAMILY.test(family)) {
    return "family";
  }
  const folded = family.toLowerCase();
  if (limits.series_families.some((series) => series.toLowerCase() === folded)) return "series_family";
  if (limits.reserved_families.includes(folded)) return "reserved_family";
  const name = typeof file === "string" && file.startsWith("fonts/") && file.endsWith(".woff2")
    ? file.slice("fonts/".length, -".woff2".length)
    : null;
  if (name === null || name.length === 0 || name.length > limits.file_name_chars || !FONT_FILE_NAME.test(name)) {
    return "file";
  }
  const [lightest, heaviest] = limits.weights;
  if (typeof weight !== "number" || !Number.isInteger(weight) || weight < lightest || weight > heaviest) {
    return "weight";
  }
  if (style !== "normal" && style !== "italic") return "style";
  return null;
}

/// Perché una voce del set di icone di un tema non regge: la prima cosa che non
/// va, nell'ordine nome, numero di tracciati, forma di un tracciato, peso.
/// Gemella di `fub_abi::rules::theme_icons::ThemeIconFault`.
export type ThemeIconFault = "name" | "paths" | "path_data" | "bytes";

/// I limiti della regola delle icone. La fixture porta i valori di Rust
/// (`theme_icon_limit`), e il mirror pretende che siano questi.
export const THEME_ICON_LIMITS = {
  icons: 1024,
  paths: 8,
  icon_bytes: 4 * 1024,
  set_bytes: 256 * 1024,
  name_chars: 64,
  file_name_chars: 64,
} as const;

/// Solo i comandi e i numeri di un tracciato SVG, e gli spazi ASCII: niente
/// markup, virgolette, attributi o riferimenti. È ciò che può stare fra le
/// virgolette di `d="…"` senza fughe. Gemella di
/// `fub_abi::rules::theme_icons::is_path_data`.
const PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\- \t\n\r\f]+$/;
const ICON_NAME = /^[a-z0-9][a-z0-9-]*$/;
const ICONS_FILE_NAME = /^[a-z0-9_-]+$/;

/// Un `d` di un tracciato SVG regge? La regola con cui la shell accetta le
/// icone registrate dai moduli e quelle di un tema.
export function isPathData(d: unknown): d is string {
  return typeof d === "string" && PATH_DATA.test(d);
}

/// Una voce del set di icone regge? `null` se sì, altrimenti la prima cosa che
/// non va. Gemella di `fub_abi::rules::theme_icons::theme_icon_fault`: i
/// tracciati arrivano da un fascio non fidato, quindi possono essere qualunque
/// valore (un elenco che non è un elenco di testi è `paths` o `path_data`).
export function themeIconFault(name: unknown, paths: unknown): ThemeIconFault | null {
  const limits = THEME_ICON_LIMITS;
  if (typeof name !== "string" || name.length > limits.name_chars || !ICON_NAME.test(name)) return "name";
  if (!Array.isArray(paths) || paths.length === 0 || paths.length > limits.paths) return "paths";
  if (!paths.every(isPathData)) return "path_data";
  // I tracciati sono ASCII: la lunghezza in unità UTF-16 è quella in byte.
  const bytes = (paths as string[]).reduce((sum, d) => sum + d.length, 0);
  if (bytes > limits.icon_bytes) return "bytes";
  return null;
}

/// Il file del set regge? `<nome>.json` accanto al manifest, minuscolo, e mai
/// `manifest`. Gemella di `fub_abi::rules::theme_icons::theme_icons_file_holds`.
export function themeIconsFileHolds(file: unknown): boolean {
  if (typeof file !== "string" || !file.endsWith(".json")) return false;
  const name = file.slice(0, -".json".length);
  return name.length > 0 &&
    name.length <= THEME_ICON_LIMITS.file_name_chars &&
    name !== "manifest" &&
    ICONS_FILE_NAME.test(name);
}
