// La palette dei comandi: il primo cliente del registro (decisione 0009) nella shell.
//
// Non cabla nessun comando. Legge le spec dal kernel, disegna un campo per ogni
// parametro dichiarato e — quando il raggio dichiarato lo merita — chiede prima
// il **piano** e lo mostra, invece di executere e sperare. È la stessa sequenza
// che dovranno fare una CLI (27.1) o un centro di comando (22.4): scegliere fra
// ciò che il registro dichiara, compilare gli argomenti, simulare, approvare.
//
// # Dove sta il consenso
//
// Non c'è una capacità «chiedi conferma» nell'host, e non è una dimenticanza
// (vedi `crates/fub-abi/src/command.rs`): il consenso è il giro
// dry-run → piano → approvazione → apply, e a decidere QUANDO chiederlo è chi
// invoca — qui, con `needsPlan`, sulla base del raggio che il comando ha
// dichiarato. Un «sei sicuro?» mostra ciò che il comando sceglie di dire; un
// piano mostra le note e le modifiche.

import { api } from "../host/ipc";
import type {
  CommandEffect,
  CommandOutcome,
  CommandPlan,
  CommandSpec,
  ParamKind,
  ParamSpec,
} from "../host/contract";
import { errorText } from "../host/errors";
import { stableIdentifier, trapFocus } from "./a11y";
import type { NoticeAction, Tone } from "./notify";
import type { SelectionBox } from "../editors/core/editor-actions";
import { type Key, t } from "../i18n/strings";
import { allCommands, hasCommandForm, listedCommands, loadKeyOverrides, openCommandForm, paletteCommands, readBinding, type CommandEntry } from "./commands";
import { whenRoomFor, type RoomForNew } from "./creates-and-opens";
import { confirmLabel, needsPlan, planApplies, planList } from "./palette-plan";
export { confirmLabel, needsPlan, planApplies, planLines, planList } from "./palette-plan";
import { enterSurface, exitSurface } from "./motion";
import { placeActions } from "../kit/dialog-order";
import { readState, setCommandSpecs, vaultVisit, writeState } from "../state/store";
import { openVaultRoot, undoLastOperation, vaultArg } from "../state/vault";
import { invokeSlash, slashArgs, slashCandidates, slashContextDoc } from "../state/slash";
import { openLifetime, type Lifetime, type Teardown } from "./lifetime";
import { openSidePanelView, opensWithoutParams, primaryViews, sidePanelViews } from "./primary-views";
import { withPathPicker } from "./path-fields";
import { shapedField, type FolderNotes, type NoteInFolder, type ShapedField } from "./palette-shapes";
import { listStep } from "./list-step";
import { composingKey } from "../kit/ime";
import { staysOpen } from "../kit/held-outside";
import { bornFrom } from "../kit/layers";
import { watchTyped } from "../kit/typed";
import { fuzzyScore } from "./fuzzy";
import { proseNodes } from "./prose";

/// Ciò che la palette chiede alla shell: executere gli intenti, dire qualcosa
/// all'utente, e mettere in salvo i buffer prima di un comando che scrive. Il
/// resto (invocare, disegnare, chiedere) è suo.
export interface PaletteHost extends RoomForNew {
  /// `vault` è quello in cui il comando è partito.
  onEffect(effect: CommandEffect, vault?: string): Promise<void> | void;
  /// Dopo l'effetto: l'esito intero e il comando che l'ha dato, per chi deve
  /// fare qualcosa in più (un documento appena nato si apre per scriverci).
  /// Facoltativo: chi non lo dà non cambia.
  afterOutcome?(outcome: CommandOutcome, command: string | undefined): Promise<void> | void;
  // Il tono è **facoltativo e vuole essere passato**: un esito a metà non deve
  // avere lo stesso colore di uno riuscito, o l'unica differenza fra «dodici
  // note archiviate» e «undici su dodici, la dodicesima no» è una frase più
  // lunga che nessuno rilegge (§23.14).
  //
  // Il terzo argomento sono i gesti accanto al messaggio: l'«Annulla» di un
  // esito che il kernel sa disfare.
  notify(message: string, tone?: Tone, action?: NoticeAction | readonly NoticeAction[]): void;
  // I documenti da suggerire: a mani vuote una finestra del vault, con del
  // testo le note il cui nome combacia (la domanda del quick switcher). Mai
  // l'anagrafe intera: in un vault da migliaia di file è il ponte che si
  // riempie a ogni apertura del modulo (#237 R06).
  listDocuments(text?: string): Promise<string[]>;
  // Le note da proporre in un campo che ne nomina una di una cartella (la
  // forma `note_in_folder`, i modelli: `palette-shapes.ts`): a mani vuote le
  // prime della cartella, con del testo quelle il cui nome combacia,
  // sottocartelle comprese. Assente, il campo resta testo.
  listFolderNotes?(shape: NoteInFolder, text: string): Promise<FolderNotes>;
  // **Flush-before-patch** (M3): salva i documenti ancora sporchi e dice
  // quali non ce l'hanno fatta. È la stessa porta che l'esploratore usa per
  // `ensureSaved` — la palette la chiede alla shell invece di importare il
  // pannello, perché il pannello trascina il DOM e la palette deve restare
  // testabile come funzioni pure.
  flushPendingSave(): Promise<string[]>;
  // Chiude le finestre di documento del vault, salvandone il testo; falso se
  // una resta aperta, e lo ha già detto. Assente dove c'è una finestra sola.
  closeDocumentWindows?(): Promise<boolean>;
  // I comandi che la superficie del riquadro col fuoco aggiunge (il foglio):
  // si rileggono a ogni apertura, perché cambiano col riquadro e la selezione.
  editorCommands?(): CommandEntry[];
  // Il documento del riquadro col fuoco: lo propone il campo `doc` obbligatorio.
  activeDocument?(): string | null;
}

// --- le decisioni, separate dal DOM ----------------------------------------
//
// Sono funzioni pure apposta: la regola del consenso e la costruzione degli
// argomenti sono le due cose che devono restare vere anche quando la palette
// verrà ridisegnata, e si provano senza un browser (`palette.test.ts`).

export { fuzzyScore };

/// I comandi che corrispondono a ciò che l'utente sta scrivendo, dai più
/// pertinenti ai meno.
///
/// Cerca anche nella **descrizione**: è il campo che la decisione 0010 ha aggiunto per i
/// chiamanti non umani, e si è rivelato utile anche qui — chi cerca «sostituisci
/// in blocco» non conosce il titolo esatto.
///
/// Il filtro è a **sottosequenza** (§18.2): `nn` trova «Nuova nota» e `csd`
/// trova «Cerca e sostituisci nel documento», che è ciò che chiunque abbia usato
/// una palette si aspetta e che il prefisso non sa fare. Il rango di prima non è
/// stato buttato — è diventato lo **spareggio**: prima i titoli che cominciano
/// con la query, poi quelli che la contengono, poi l'id, poi la prosa, e dentro
/// ciascuno di questi scaglioni vince chi ha la sottosequenza più compatta. Un
/// punteggio fuzzy solo avrebbe messo una corrispondenza sparsa nel titolo
/// davanti a una esatta nella descrizione, cioè avrebbe peggiorato il caso
/// comune per far funzionare quello raro.
export function filterCommands(entries: CommandEntry[], query: string): CommandEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;
  const rank = (entry: CommandEntry): [number, number] | null => {
    const title = entry.title.toLowerCase();
    if (title.startsWith(q)) return [0, 0];
    if (title.includes(q)) return [1, title.indexOf(q)];
    if (entry.id.toLowerCase().includes(q)) return [2, 0];
    if (entry.description.toLowerCase().includes(q)) return [3, 0];
    const sparseTitle = fuzzyScore(entry.title, q);
    if (sparseTitle !== null) return [4, sparseTitle];
    const idScore = fuzzyScore(entry.id, q);
    if (idScore !== null) return [5, idScore];
    return null;
  };
  return entries
    .map((entry) => ({ entry, r: rank(entry) }))
    .filter((x): x is { entry: CommandEntry; r: [number, number] } => x.r !== null)
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1])
    .map((x) => x.entry);
}

/// Questo comando va **mostrato prima di essere fatto**?
///
/// Il raggio dichiarato, come **chiave** e non come parola.
///
/// Una tabella di stringhe a livello di modulo si sarebbe risolta all'import,
/// cioè una volta sola e nella lingua di quel momento: cambiare lingua avrebbe
/// lasciato la palette a parlare quella di prima, e non lo avrebbe detto
/// nessuno. Le chiavi non invecchiano; le parole sì.
const REACH_KEYS: Record<CommandSpec["scope"]["reach"], Key> = {
  session: "palette.reach.session",
  document: "palette.reach.document",
  documents: "palette.reach.documents",
  vault: "palette.reach.vault",
  settings: "palette.reach.settings",
};

/// Il raggio in una riga, per la palette: cosa tocca, e se si torna indietro.
export function scopeLabel(spec: CommandSpec): string {
  const where = t(REACH_KEYS[spec.scope.reach]);
  const thing = t(spec.scope.writes ? "palette.writes" : "palette.reads", { "dove": where });
  return spec.scope.reversible ? thing : t("palette.irreversible", { "cosa": thing });
}

/// Gli argomenti JSON a partire da ciò che l'utente ha compilato.
///
/// **Un parametro non obbligatorio lasciato com'era non si manda**, di
/// qualunque specie sia: assente e vuoto sono cose diverse (per `docs`, assente
/// = tutto il vault, elenco vuoto = nessuna nota), e la palette non ha modo di
/// esprimere la seconda — quindi dice la prima invece di inventare.
///
/// La regola è **questa riga**, e sta qui e non in un ramo per specie perché
/// era il ramo per specie a farla saltare: il booleano scriveva `false` anche
/// per una casella mai spuntata, cioè decideva al posto del comando. E a
/// decidere cosa succede quando un parametro facoltativo manca è il comando,
/// che è l'unico a saperlo — il contratto lo scrive accanto a
/// [`ParamSpec::required`], dove rifiuta esplicitamente di avere un default
/// («un default qui sarebbe una seconda verità accanto alla sua»).
///
/// [`ParamSpec::required`]: ../../../crates/fub-abi/src/command.rs
export function argsFromForm(
  spec: CommandSpec,
  raw: Record<string, string | boolean>,
): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  for (const param of spec.params) {
    const read = readParameter(param.kind, raw[param.name]);
    if (read === null) continue;
    if (read.empty && !param.required) continue;
    args[param.name] = read.value;
  }
  return args;
}

/// Cosa c'è nel campo di questa specie, e se è **il suo vuoto**.
///
/// Le due cose insieme, e nessuna terza: chi aggiunge una specie di parametro
/// dice come si legge e cos'è il vuoto, e la regola di quando si manda la
/// eredita senza toccarla.
///
/// `null` = non si è letto niente di sensato — un numero che non è un numero —
/// e quello non si manda **mai**, nemmeno obbligatorio: un `NaN` al posto di un
/// argomento mancante toglie al comando l'unico errore che dice cosa manca.
function readParameter(
  kind: ParamKind,
  raw: string | boolean | undefined,
): { value: unknown; empty: boolean } | null {
  switch (kind.kind) {
    case "bool": {
      // Il vuoto è la casella mai toccata (`fieldFor`): spenta da chi compila è
      // un «no», e si manda, perché per il comando assente può voler dire sì.
      const checked = raw === true || raw === "true";
      return { value: checked, empty: !checked && raw !== false };
    }
    case "number": {
      const text = String(raw ?? "").trim();
      if (text === "") return { value: 0, empty: true };
      const n = Number(text);
      return Number.isNaN(n) ? null : { value: n, empty: false };
    }
    case "documents": {
      const ids = String(raw ?? "")
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      return { value: ids, empty: ids.length === 0 };
    }
    case "numbers": {
      const parts = String(raw ?? "")
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      // Un pezzo che non è un numero bocca tutto, come il numero solo di prima:
      // un elenco quasi giusto al posto di uno mancante toglie al comando
      // l'errore che dice cosa manca (§23.4).
      if (parts.some((s) => Number.isNaN(Number(s)))) return null;
      return { value: parts.map(Number), empty: parts.length === 0 };
    }
    default: {
      // Un testo obbligatorio si manda com'è, anche vuoto: `replace: ""`
      // cancella le occorrenze, ed è una richiesta legittima. È il comando a
      // sapere se il vuoto ha senso per lui.
      const s = String(raw ?? "");
      return { value: s, empty: s === "" };
    }
  }
}

// Il riconoscimento di un accordo — `matchesBinding`, `findByChord` — sta in
// `ui/commands.ts` da quando la tastiera guarda l'unione dei due registri: era
// qui perché la palette era l'unico posto che sapesse cos'è una scorciatoia, e
// non lo è più.

// --- recenti e preferiti (P06/F16), puri e senza DOM -------------------------
//
// La palette ricorda ciò che si è lanciato — non ciò che si è digitato — e
// propone in cima i recenti, poi i preferiti che esistono ancora. Le due
// liste vivono nello stato di vista della shell (chiave `palette`), con lo
// stesso tetto di lettura della cronologia note/ricerche: dieci voci che si
// guardano in un colpo d'occhio. I preferiti li sceglie la persona, i recenti
// li sceglie l'uso: mescolarli darebbe una lista che non si sa leggere.

/// Quanti comandi si ricordano, per elenco. Dieci come le recenti note/ricerche.
export const PALETTE_HISTORY_LIMIT = 10;

/// La forma persistita: due elenchi di id di comando, dalla più recente.
export interface PaletteHistory {
  recent: string[];
  favorites: string[];
}

/// Da JSON alle due liste, scartando ciò che non regge la forma. Severa come
/// `parseLayout` e `readLists`: il file lo si apre con un editor di testo, e
/// una voce non-stringa non deve arrivare fino al registro come se fosse un id.
export function parsePaletteHistory(v: unknown): PaletteHistory {
  const empty: PaletteHistory = { recent: [], favorites: [] };
  if (!v || typeof v !== "object") return empty;
  const o = v as Record<string, unknown>;
  const list = (x: unknown): string[] =>
    Array.isArray(x)
      ? x.filter((e): e is string => typeof e === "string" && e !== "").slice(0, PALETTE_HISTORY_LIMIT)
      : [];
  return { recent: list(o.recent), favorites: list(o.favorites) };
}

/// I comandi in ordine di proposta: prima i preferiti che esistono ancora
/// (nell'ordine scelto dalla persona), poi i recenti che esistono ancora e
/// non sono già preferiti, poi tutto il resto nell'ordine del registro.
/// Pura, per il banco: l'ordine del registro non si tocca, lo si attraversa.
export function orderCommands(entries: CommandEntry[], history: PaletteHistory): CommandEntry[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const seen = new Set<string>();
  const out: CommandEntry[] = [];
  for (const id of history.favorites) {
    const entry = byId.get(id);
    if (entry && !seen.has(id)) {
      seen.add(id);
      out.push(entry);
    }
  }
  for (const id of history.recent) {
    const entry = byId.get(id);
    if (entry && !seen.has(id)) {
      seen.add(id);
      out.push(entry);
    }
  }
  for (const entry of entries) {
    if (!seen.has(entry.id)) out.push(entry);
  }
  return out;
}

// --- la palette vera e propria ---------------------------------------------

const OVERLAY_ID = "command-palette";
const LIST_ID = `${OVERLAY_ID}-list`;
const OPTION_ID_PREFIX = `${OVERLAY_ID}-option`;

/// Come si scioglie la trappola del fuoco della palette aperta.
let releasePalette: (() => void) | null = null;
let slashOwner: HTMLElement | null = null;
let slashLife: Lifetime | null = null;
let paletteGeneration = 0;
/// Quanto si aspetta dopo l'ultima battuta di un campo documento prima di
/// chiedere le note per nome (ms): la stessa attesa del lanciatore di
/// Scrittoio (`ASK_DELAY_MS`), che fa la stessa domanda.
export const DOCUMENT_ASK_DELAY_MS = 120;
/// Spegne la domanda per nome in attesa del modulo aperto: la chiamano la
/// chiusura della palette e il modulo che ne prende il posto.
let stopDocumentAsk: (() => void) | null = null;
/// I recenti e i preferiti di questa macchina, come letti l'ultima volta.
/// Partono vuoti: `loadPaletteHistory` li rilegge all'apertura del vault.
let paletteHistory: PaletteHistory = { recent: [], favorites: [] };

/// Rilegge recenti e preferiti dal disco. Assente non è un errore: è il primo
/// avvio. Un valore che non regge la forma vale come nessun valore.
export async function loadPaletteHistory(): Promise<void> {
  paletteHistory = parsePaletteHistory(await readState<unknown>(PALETTE_KEY));
}

/// La memoria com'era all'ultimo lancio riuscito, per i banchi.
export function paletteHistoryForTest(): PaletteHistory {
  return paletteHistory;
}

/// I comandi lanciati di recente, dal più recente: il menu «/» nel testo li
/// mette in cima.
export function recentCommands(): readonly string[] {
  return paletteHistory.recent;
}

/// I comandi preferiti, nell'ordine scelto.
export function favoriteCommands(): readonly string[] {
  return paletteHistory.favorites;
}

/// Ricorda un lancio riuscito: la cosa in cima, senza doppioni, al tetto.
/// Pura la regola, impura la scrittura — come `rememberSearch`.
export function rememberCommand(id: string): void {
  paletteHistory = {
    recent: [id, ...paletteHistory.recent.filter((c) => c !== id)].slice(0, PALETTE_HISTORY_LIMIT),
    favorites: paletteHistory.favorites,
  };
  persistPaletteHistory();
}

/// Preferito o non più: la scelta della persona, non dell'uso. Torna il nuovo stato.
export function toggleFavorite(id: string): boolean {
  const favored = !paletteHistory.favorites.includes(id);
  paletteHistory = {
    recent: paletteHistory.recent,
    favorites: favored
      ? [...paletteHistory.favorites, id].slice(-PALETTE_HISTORY_LIMIT)
      : paletteHistory.favorites.filter((c) => c !== id),
  };
  persistPaletteHistory();
  return favored;
}

/// Solo per i banchi: rilegge la memoria senza toccare il disco.
export function setPaletteHistoryForTest(history: PaletteHistory): void {
  paletteHistory = parsePaletteHistory(history);
}

/// Mette via le due liste. Best effort come `writeState`: una memoria di
/// comandi non deve fermare un lancio.
function persistPaletteHistory(): void {
  writeState(
    PALETTE_KEY,
    paletteHistory.recent.length === 0 && paletteHistory.favorites.length === 0
      ? null
      : paletteHistory,
  );
}

/// La chiave dello stato di vista in cui la palette ricorda recenti e
/// preferiti. Il vault non entra nella chiave: lo mette lo store da sé.
/// Macchina e non vault: i comandi di shell esistono prima di ogni vault, e
/// la memoria è di chi guarda, non di ciò che si guarda.
export const PALETTE_KEY = "palette";

/// Il conto di ciò che si è scritto nel modulo di un comando (`kit/typed.ts`):
/// vale anche davanti al piano, finché la palette è aperta.
let stopTyped: Teardown | null = null;

export function closeCommandPalette() {
  slashLife?.close();
  slashLife = null;
  slashOwner = null;
  paletteGeneration += 1;
  stopDocumentAsk?.();
  stopDocumentAsk = null;
  const overlay = document.getElementById(OVERLAY_ID);
  releasePalette?.();
  releasePalette = null;
  stopTyped?.();
  stopTyped = null;
  if (overlay) exitSurface(overlay, () => overlay.remove());
}

/// Le view principali come voci della palette. Aprirne una è lo stesso intento
/// che consegnerebbe un comando (`open_view`), e la palette lo consegna alla
/// shell allo stesso modo: nessuna view ha un posto riservato, e una che chiede
/// argomenti obbligatori la apre chi glieli dà. Dopo di loro le view della
/// barra sinistra, che non si aprono in un riquadro ma si mostrano al loro
/// posto: la sincronizzazione, il cestino, le collezioni.
export function viewEntries(host: Pick<PaletteHost, "onEffect" | "editorCommands">): CommandEntry[] {
  const mains = primaryViews().filter(opensWithoutParams).map((spec): CommandEntry => ({
    id: `view:${spec.id}`,
    title: t("palette.open_view", { title: spec.title }),
    description: t("palette.open_view.desc"),
    layer: "global",
    binding: null,
    declared: null,
    spec: null,
    run: () => host.onEffect({ kind: "open_view", view: spec.id, params: null }),
  }));
  const panels = sidePanelViews().map((spec): CommandEntry => ({
    id: `panel:${spec.id}`,
    title: t("palette.show_panel", { title: spec.title }),
    description: t("palette.show_panel.desc"),
    layer: "global",
    binding: null,
    declared: null,
    spec: null,
    run: () => openSidePanelView(spec.id),
  }));
  return [...mains, ...panels, ...(host.editorCommands?.() ?? [])];
}

/// Apre la palette. Tre passi al più: scegli, compila, approva.
///
/// Le spec del kernel si rileggono **qui**: è il momento in cui costa nulla ed
/// è l'unico in cui devono essere fresche — un componente acceso mezzo minuto fa
/// ha comandi che nessuno ha ancora chiesto. Con loro si rileggono gli accordi
/// riconfigurati, perché sono la stessa domanda fatta all'altro canale.
/// Quanto la palette aspetta il kernel prima di aprirsi con ciò che sa già.
const PALETTE_WAIT_MS = 400;

export async function openCommandPalette(host: PaletteHost) {
  const generation = ++paletteGeneration;
  // `null` se l'elenco è arrivato, l'errore altrimenti: un valore, così
  // l'attesa sotto non ha un rifiuto da perdere.
  const loaded: Promise<unknown> = Promise.resolve()
    .then(() => api.listCommands(...vaultArg(openVaultRoot())))
    .then(async (specs) => {
      setCommandSpecs(specs);
      await loadKeyOverrides();
      return null;
    })
    .catch((error: unknown) => error ?? new Error("listCommands"));
  // Un kernel lento o fermo non tiene chiusa la palette: i comandi della shell
  // sono locali, e quelli del kernel si aggiungono quando arrivano.
  let waitTimer: number | undefined;
  const waited = new Promise<"late">((resolve) => {
    waitTimer = window.setTimeout(() => resolve("late"), PALETTE_WAIT_MS);
  });
  const first = await Promise.race([loaded, waited]);
  window.clearTimeout(waitTimer);
  if (generation !== paletteGeneration) return;
  const entries = (): CommandEntry[] => listedCommands([...paletteCommands(), ...viewEntries(host)]);
  const refresh = chooseSpecs(orderCommands(entries(), paletteHistory), openOverlay(), host);
  // `openOverlay` chiude la palette di prima, e chiudere fa avanzare la
  // generazione: quella che vale adesso è quella di questa palette aperta.
  const opened = paletteGeneration;
  const failure = first === "late" ? await loaded : first;
  if (opened !== paletteGeneration) return;
  if (failure) {
    // L'ultimo elenco del kernel che si conosceva resta, e si dice cosa manca.
    host.notify(t("palette.unavailable", { reason: errorText(failure) }), "guasto");
    return;
  }
  if (first === "late") refresh(orderCommands(entries(), paletteHistory));
}

/// Slash shares the command registry, ordering, save queue and outcome delivery
/// with the palette. The editor supplies only its current buffer context; the
/// popup never stores a DOM offset or edits the buffer itself.
export async function openSlashPalette(
  owner: HTMLElement,
  selection: string,
  isCurrent: () => boolean,
  host: Pick<PaletteHost, "onEffect" | "notify" | "flushPendingSave"> & {
    publishContext(): Promise<void>;
  },
  onDismiss?: () => void,
  anchor: SelectionBox | null = null,
  command: string | null = null,
  query = "",
): Promise<void> {
  closeCommandPalette();
  slashOwner = owner;
  const generation = paletteGeneration;
  const life = openLifetime();
  slashLife = life;
  // Chiusa senza una scelta, per qualunque via (Esc, clic fuori), la palette
  // restituisce ciò che l'ha aperta.
  let chosen = false;
  if (onDismiss) life.add(() => { if (!chosen) onDismiss(); });
  life.listen(document, "focusin", (event) => {
    const target = event.target;
    const overlay = document.getElementById(OVERLAY_ID);
    if (target instanceof Node && (owner.contains(target) || overlay?.contains(target))) return;
    closeSlashPalette(owner);
  });
  let specs: CommandSpec[];
  try {
    specs = await api.listCommands(...vaultArg(openVaultRoot()));
    await loadKeyOverrides();
  } catch (error) {
    if (generation === paletteGeneration) {
      host.notify(t("palette.unavailable", { reason: errorText(error) }), "guasto");
      closeSlashPalette(owner);
    }
    return;
  }
  if (generation !== paletteGeneration || !isCurrent()) {
    closeSlashPalette(owner);
    return;
  }
  setCommandSpecs(specs);
  const doc = slashContextDoc();
  const allowed = new Set(slashCandidates(specs, selection).map((spec) => spec.id));
  const entries = orderCommands(allCommands(), paletteHistory).filter((entry) => allowed.has(entry.id));
  const box = openOverlay(false);
  box.innerHTML = "";
  // Il menu «/» sta **dove si scrive**: sotto il cursore, o sopra se sotto non
  // c'è posto. Senza un punto da cui partire resta la scatola in alto.
  if (anchor) {
    box.parentElement?.setAttribute("data-anchor", "caret");
    placeAtCaret(box, anchor);
  }
  const input = document.createElement("input");
  input.className = "palette-input";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-label", t("palette.title"));
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "true");
  input.setAttribute("aria-haspopup", "listbox");
  const list = document.createElement("ul");
  list.id = LIST_ID;
  list.className = "plain-list palette-list";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", t("palette.title"));
  input.setAttribute("aria-controls", LIST_ID);
  input.value = query;
  box.append(input, list);
  let visible = entries;
  let selected = 0;
  let busy = false;
  const render = () => {
    visible = filterCommands(entries, input.value);
    selected = Math.min(selected, Math.max(visible.length - 1, 0));
    list.replaceChildren();
    for (const [index, entry] of visible.entries()) {
      const item = document.createElement("li");
      item.id = stableIdentifier(OPTION_ID_PREFIX, entry.id);
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(index === selected));
      item.textContent = entry.title;
      item.dataset.commandId = entry.id;
      list.append(item);
    }
    if (visible.length) {
      input.setAttribute("aria-activedescendant", stableIdentifier(OPTION_ID_PREFIX, visible[selected]!.id));
    } else {
      input.removeAttribute("aria-activedescendant");
      const empty = document.createElement("li");
      empty.id = `${OPTION_ID_PREFIX}-empty`;
      empty.setAttribute("role", "option");
      empty.setAttribute("aria-disabled", "true");
      empty.setAttribute("aria-selected", "false");
      empty.className = "palette-empty";
      empty.textContent = t("palette.empty");
      list.append(empty);
    }
  };
  const current = () => isCurrent() && generation === paletteGeneration && slashOwner === owner;
  const returnToList = () => {
    if (!current()) return;
    box.replaceChildren(input, list);
    render();
    input.focus();
  };
  const run = async (entry: CommandEntry, args: Record<string, unknown>, approved = false) => {
    const spec = entry.spec;
    if (busy || !current() || !spec) return;
    busy = true;
    const vault = openVaultRoot();
    const visit = vaultVisit();
    try {
      const result = await invokeSlash(
        spec, args, host.flushPendingSave, current, host.publishContext,
        needsPlan(spec) && !approved ? "dry_run" : "apply",
      );
      if (!current() || "cancelled" in result) return;
      if ("blocked" in result) {
        host.notify(t("document.unsaved_blocks", { doc: result.blocked.join(", ") }), "guasto");
        return;
      }
      if (!approved && needsPlan(spec) && result.outcome.effect.kind === "plan") {
        const plan = result.outcome.effect;
        const heading = document.createElement("div");
        heading.className = "palette-heading";
        heading.textContent = entry.title;
        const summary = document.createElement("div");
        summary.className = "palette-summary";
        summary.textContent = plan.summary;
        const actions = document.createElement("div");
        actions.className = "palette-actions";
        const apply = document.createElement("button");
        apply.className = spec.scope.reversible ? "primary" : "danger";
        apply.textContent = t("palette.apply");
        apply.disabled = !planApplies(spec, plan);
        const cancel = document.createElement("button");
        cancel.textContent = t("app.cancel");
        cancel.addEventListener("click", returnToList);
        apply.addEventListener("click", () => void run(entry, args, true));
        placeActions(actions, [apply, cancel]);
        box.replaceChildren(heading, summary, ...planList(plan), actions);
        box.hidden = false;
        // Il piano si legge dall'inizio: «Applica» sta in fondo, e il fuoco
        // non deve portarcelo né lasciare la scatola scorsa dall'elenco.
        apply.focus({ preventScroll: true });
        box.scrollTop = 0;
        return;
      }
      closeSlashPalette(owner);
      await deliverOutcome(result.outcome, host, entry.id, vault, visit);
    } catch (error) {
      if (current()) host.notify(errorText(error), "guasto");
    } finally {
      busy = false;
    }
  };
  const launch = (entry: CommandEntry) => {
    const spec = entry.spec;
    if (busy || !current() || !spec) return;
    chosen = true;
    const seed = slashArgs(spec, selection, doc);
    // Offer every unfilled parameter, including optional format/date/template.
    // An editor selection never implies a UTF-8 byte offset.
    const missing = spec.params.filter((param) => !(param.name in seed));
    if (missing.length === 0) {
      void run(entry, seed);
      return;
    }
    const heading = document.createElement("div");
    heading.className = "palette-heading";
    heading.textContent = entry.title;
    const form = document.createElement("form");
    form.className = "palette-form";
    const fields = new Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>();
    for (const param of missing) {
      const label = document.createElement("label");
      const name = document.createElement("span");
      name.className = "palette-label";
      name.textContent = param.required ? t("palette.required", { title: param.title }) : param.title;
      const field = fieldFor(param, "palette-docs");
      if (param.required) field.required = true;
      fields.set(param.name, field);
      label.append(name, withPathPicker(spec.id, param.name, param.title, field));
      form.append(label);
    }
    const actions = document.createElement("div");
    actions.className = "palette-actions";
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "primary";
    submit.textContent = confirmLabel(spec);
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = t("app.cancel");
    cancel.addEventListener("click", returnToList);
    placeActions(actions, [submit, cancel]);
    form.append(actions);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!current()) return;
      const raw: Record<string, string | boolean> = {};
      for (const [name, field] of fields) {
        raw[name] = fieldValue(field);
      }
      void run(entry, { ...seed, ...argsFromForm({ ...spec, params: missing }, raw) });
    });
    box.replaceChildren(heading, form);
    fields.values().next().value?.focus();
  };
  life.listen(list, "click", (event) => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-command-id]") : null;
    const entry = visible.find((candidate) => candidate.id === target?.dataset.commandId);
    if (entry) void launch(entry);
  });
  life.listen(input, "input", render);
  life.listen(input, "keydown", (event) => {
    if (composingKey(event)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeSlashPalette(owner);
    } else if (listStep(event)) {
      event.preventDefault();
      if (!visible.length) return;
      selected = (selected + listStep(event) + visible.length) % visible.length;
      render();
    } else if (event.key === "Enter") {
      event.preventDefault();
      const entry = visible[selected];
      if (entry) void launch(entry);
    }
  });
  // Un comando già scelto altrove (il «/» nel testo, «Comandi ▸» del tasto
  // destro) parte da qui: il modulo e il piano accanto al cursore, poi la
  // stessa invocazione. Senza niente da chiedere, la scatola non si vede.
  const preselected = command === null ? null : entries.find((entry) => entry.id === command);
  if (command !== null) {
    if (!preselected) {
      closeSlashPalette(owner);
      return;
    }
    box.hidden = true;
    launch(preselected);
    if (box.childElementCount > 0) box.hidden = false;
    return;
  }
  render();
  input.focus();
}

/// Posa il menu «/» accanto al cursore: sotto la riga, allineato al suo inizio,
/// e mai fuori dalla finestra. Sotto non c'è posto → sopra la riga.
const SLASH_WIDTH = 320;
const SLASH_HEIGHT = 288;
const SLASH_GAP = 6;
export function slashPlace(
  anchor: SelectionBox,
  view: { width: number; height: number },
): { left: number; top: number; above: boolean } {
  const left = Math.min(Math.max(SLASH_GAP, anchor.left), Math.max(SLASH_GAP, view.width - SLASH_WIDTH - SLASH_GAP));
  const below = anchor.bottom + SLASH_GAP;
  const above = below + SLASH_HEIGHT > view.height && anchor.top - SLASH_GAP - SLASH_HEIGHT >= SLASH_GAP;
  return { left: Math.round(left), top: Math.round(above ? anchor.top - SLASH_GAP : below), above };
}
function placeAtCaret(box: HTMLElement, anchor: SelectionBox): void {
  const at = slashPlace(anchor, { width: window.innerWidth, height: window.innerHeight });
  box.style.left = `${at.left}px`;
  // Il posto che c'è davvero da quel lato: un modulo, più alto dell'elenco, lo
  // usa per non tagliare i suoi pulsanti.
  const room = at.above ? at.top - SLASH_GAP : window.innerHeight - at.top - SLASH_GAP;
  box.style.setProperty("--caret-room", `${Math.max(0, Math.round(room))}px`);
  // Sopra la riga la scatola cresce verso l'alto: il suo bordo basso sta al
  // cursore, qualunque sia l'altezza dell'elenco. Si ancora con `bottom` e non
  // con una traslazione, che l'animazione d'ingresso sovrascriverebbe.
  if (at.above) {
    box.style.top = "auto";
    box.style.bottom = `${Math.round(window.innerHeight - at.top)}px`;
  } else {
    box.style.top = `${at.top}px`;
    box.style.bottom = "auto";
  }
}

/// Il menu «/» aperto da `owner` contiene `node`: il fuoco lì è ancora di
/// chi l'ha aperto.
export function slashPaletteHolds(owner: HTMLElement, node: Node): boolean {
  return slashOwner === owner && (document.getElementById(OVERLAY_ID)?.contains(node) ?? false);
}

export function closeSlashPalette(owner: HTMLElement): void {
  if (slashOwner === owner) closeCommandPalette();
}

/// Fa partire **un** comando, saltando la scelta: è la via della scorciatoia.
///
/// Per un comando di shell è tutto qui — `run()` e basta, che è la ragione per
/// cui non si apre nessun overlay prima di sapere di chi è. Per uno del kernel i
/// passi dopo sono gli stessi della palette — parametri se ce ne sono, piano se
/// il raggio lo merita: una scorciatoia non è un permesso di saltare il
/// consenso.
///
/// `prefill` è ciò che chi lo lancia sa già, come testo per nome di parametro
/// (la cartella dove si crea, per esempio): lo riceve il modulo proprio del
/// comando, se ne ha uno, e altrimenti riempie i campi del modulo generico.
export function startCommand(entry: CommandEntry, host: PaletteHost, prefill: Readonly<Record<string, string>> = {}) {
  if (entry.unavailable) {
    host.notify(entry.unavailable, "info");
    return;
  }
  if (entry.run) {
    runShellCommand(entry, host);
    return;
  }
  whenRoomFor(entry.id, host, () => {
    if (!openOwnForm(entry, prefill)) start(entry, openOverlay(), host, prefill);
  });
}

/// Il comando ha un modulo proprio? Allora la palette si chiude, se era
/// aperta, e il modulo si apre al posto del suo: vero se è andata così. La
/// palette si chiude **prima**, perché il fuoco torna a chi l'aveva e il modulo
/// lo prende da lì; l'esito lo consegna il modulo, con `deliverOutcome`, che
/// ricorda anche il comando fra i recenti.
function openOwnForm(entry: CommandEntry, prefill: Readonly<Record<string, string>>): boolean {
  if (entry.spec === null || !hasCommandForm(entry.spec.id)) return false;
  closeCommandPalette();
  return openCommandForm(entry.spec.id, prefill);
}

/// Un comando di shell che fallisce lo dice: il suo `run` è spesso asincrono,
/// e un `void` lascerebbe cadere il rifiuto dove nessuno lo guarda.
function runShellCommand(entry: CommandEntry, host: Pick<PaletteHost, "notify">): void {
  try {
    const running = entry.run?.();
    if (running instanceof Promise) {
      running.catch((error: unknown) => host.notify(t("commands.failed", { command: entry.title, reason: errorText(error) }), "guasto"));
    }
  } catch (error) {
    host.notify(t("commands.failed", { command: entry.title, reason: errorText(error) }), "guasto");
  }
}

function openOverlay(closePrevious = true): HTMLElement {
  if (closePrevious) closeCommandPalette();
  let overlay = document.getElementById(OVERLAY_ID);
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;
    // La forma sta in `.modale` e non più sull'id: da quando le modali sono due
    // (§21.4) l'aspetto di una modale è un fatto della shell, non una proprietà
    // della palette.
    overlay.className = "modale";
    // La palette è una modale a tutti gli effetti: copre lo schermo, chiede
    // qualcosa e se ne va. Dirlo è ciò che fa annunciare «finestra di dialogo» a
    // chi entra, invece di lasciarlo dentro un `div` sopra la pagina di prima.
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.tabIndex = -1;
    const box = document.createElement("div");
    box.className = "palette-box";
    overlay.appendChild(box);
    overlay.addEventListener("mousedown", (e) => {
      // Il modulo di un comando in cui si è scritto resta (`kit/held-outside.ts`).
      if (overlay && e.target === overlay && !staysOpen(overlay, e)) closeCommandPalette();
    });
    document.body.appendChild(overlay);
  }
  overlay.setAttribute("aria-label", t("palette.title"));
  // Un'apertura riusa il velo ancora in uscita: ciò che l'apertura di prima
  // aveva ancorato al cursore non deve restargli addosso.
  overlay.removeAttribute("data-anchor");
  const stale = overlay.querySelector<HTMLElement>(".palette-box");
  for (const property of ["left", "top", "bottom", "--caret-room"]) stale?.style.removeProperty(property);
  enterSurface(overlay);
  // Dopo l'inserimento nel documento: `intrappolaFuoco` mette a fuoco il primo
  // elemento, e un elemento fuori dal documento non lo può prendere.
  bornFrom(overlay, document.activeElement);
  releasePalette = trapFocus(overlay, closeCommandPalette);
  return overlay.querySelector<HTMLElement>(".palette-box")!;
}

/// Passo 1: l'elenco filtrabile.
/// Disegna la palette e torna come **rimpiazzarne l'elenco** senza toccare
/// ciò che si è scritto: i comandi del kernel possono arrivare dopo.
function chooseSpecs(
  initial: CommandEntry[],
  box: HTMLElement,
  host: PaletteHost,
): (next: CommandEntry[]) => void {
  let specs = initial;
  box.innerHTML = "";
  // Etichetta di scope esplicita (U13): "Comandi" — non un generico "Cerca…":
  // qui si eseguono azioni, con disponibilità e consenso del comando (U19).
  const scope = document.createElement("p");
  scope.className = "palette-desc";
  scope.textContent = t("palette.title");
  const input = document.createElement("input");
  input.className = "palette-input";
  input.placeholder = t("palette.placeholder");
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-label", t("palette.title"));
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "true");
  input.setAttribute("aria-haspopup", "listbox");
  const list = document.createElement("ul");
  list.id = LIST_ID;
  list.className = "plain-list palette-list";
  // Una lista in cui una riga è «quella scelta» e le frecce la spostano è una
  // **listbox**, e finché non lo diceva la scelta esisteva solo come colore di
  // sfondo: chi non lo vede premeva Invio senza sapere su cosa.
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", t("palette.title"));
  // La selezione resta sull'input; il popup non è una fermata del tab.
  list.tabIndex = -1;
  input.setAttribute("aria-controls", list.id);
  box.append(scope, input, list);

  let visibleItems = specs;
  let selected = 0;

  const render = () => {
    visibleItems = filterCommands(specs, input.value);
    selected = Math.min(selected, Math.max(visibleItems.length - 1, 0));
    list.replaceChildren();
    for (const [i, spec] of visibleItems.entries()) {
      const li = document.createElement("li");
      li.id = stableIdentifier(OPTION_ID_PREFIX, spec.id);
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(i === selected));

      const row = document.createElement("div");
      row.className = "palette-row";
      const title = document.createElement("span");
      title.className = "palette-title";
      title.textContent = spec.title;
      row.append(title);
      // Il raggio lo dichiara chi sta dall'altra parte del confine: un comando
      // di shell non tocca il vault, e una riga «legge la sessione» sotto
      // «Mostra il grafo» sarebbe una promessa fatta a nome di nessuno.
      if (spec.spec) {
        const radius = document.createElement("span");
        radius.className = "palette-scope";
        radius.textContent = scopeLabel(spec.spec);
        row.append(radius);
      } else if (spec.group) {
        const group = document.createElement("span");
        group.className = "palette-scope";
        group.textContent = spec.group;
        row.append(group);
      }
      // L'accordo **efficace**, non quello dichiarato: se l'utente l'ha
      // cambiato, la palette è il posto in cui lo scopre.
      if (spec.binding) {
        const kb = document.createElement("kbd");
        kb.textContent = readBinding(spec.binding);
        row.appendChild(kb);
      }
      // Il preferito si vede e si toglie da qui: una stella che resta
      // dov'è, senza una seconda superficie che deve restare d'accordo.
      const favored = paletteHistory.favorites.includes(spec.id);
      if (favored) {
        const star = document.createElement("span");
        star.className = "palette-favorite";
        star.textContent = "★";
        row.appendChild(star);
      }

      const desc = document.createElement("div");
      desc.className = "palette-desc";
      desc.replaceChildren(...proseNodes(spec.description));
      // Un comando spento resta nell'elenco col suo motivo al posto della
      // descrizione: si trova, e si sa perché adesso non va.
      if (spec.unavailable) {
        li.setAttribute("aria-disabled", "true");
        li.classList.add("palette-off");
        desc.textContent = spec.unavailable;
      }

      li.append(row, desc);
      li.addEventListener("click", (click) => {
        // Alt+click = preferito, click = lanciare: due gesti su due oggetti
        // diversi — la memoria e il comando — e il modificatore li separa senza
        // una seconda riga che diverge alla prima voce aggiunta.
        if (click.altKey) {
          click.preventDefault();
          click.stopPropagation();
          toggleFavorite(spec.id);
          render();
          return;
        }
        start(spec, box, host);
      });
      list.appendChild(li);
    }
    if (visibleItems.length === 0) {
      const empty = document.createElement("li");
      empty.id = `${OPTION_ID_PREFIX}-empty`;
      empty.className = "palette-empty";
      empty.setAttribute("role", "option");
      empty.setAttribute("aria-disabled", "true");
      empty.setAttribute("aria-selected", "false");
      empty.textContent = t("palette.empty");
      list.appendChild(empty);
      input.removeAttribute("aria-activedescendant");
    } else {
      input.setAttribute(
        "aria-activedescendant",
        stableIdentifier(OPTION_ID_PREFIX, visibleItems[selected]!.id),
      );
    }
  };

  const handleKey = (e: KeyboardEvent) => {
    // Frecce, Invio ed Esc della composizione sono del metodo d'immissione.
    if (composingKey(e)) return;
    const step = listStep(e);
    if (step) {
      e.preventDefault();
      if (visibleItems.length === 0) return;
      // Le frecce spostano la scelta, non cambiano la lista: si ritoccano le
      // due righe, senza rifiltrare e ricostruire tutti i comandi.
      list.children[selected]?.setAttribute("aria-selected", "false");
      selected = (selected + step + visibleItems.length) % visibleItems.length;
      list.children[selected]?.setAttribute("aria-selected", "true");
      input.setAttribute(
        "aria-activedescendant",
        stableIdentifier(OPTION_ID_PREFIX, visibleItems[selected]!.id),
      );
      list.children[selected]?.scrollIntoView?.({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      const spec = visibleItems[selected];
      // Alt+Invio = preferito, Invio = lanciare: stesso gesto del click,
      // stessa separazione — la memoria non passa dal piano né dai parametri.
      if (spec && e.altKey) {
        toggleFavorite(spec.id);
        render();
        return;
      }
      if (spec) start(spec, box, host);
    } else if (e.key === "Escape") {
      closeCommandPalette();
    }
  };
  input.addEventListener("keydown", handleKey);
  input.addEventListener("input", render);
  list.addEventListener("keydown", handleKey);

  render();
  input.focus();
  return (next) => {
    if (!box.isConnected) return;
    specs = next;
    render();
  };
}

/// Passo 2: i parametri, se il comando ne dichiara. Se non ne dichiara, si va
/// dritti all'esecuzione — la palette non inventa domande che nessuno ha fatto.
function start(entry: CommandEntry, box: HTMLElement, host: PaletteHost, prefill: Readonly<Record<string, string>> = {}) {
  // Un comando di shell si fa e basta: non ha parametri da chiedere né un piano
  // da mostrare, perché non tocca il vault.
  // Uno spento si dice e non si fa: la palette si chiude col suo motivo.
  if (entry.unavailable) {
    closeCommandPalette();
    host.notify(entry.unavailable, "info");
    return;
  }
  if (entry.run) {
    closeCommandPalette();
    rememberCommand(entry.id);
    runShellCommand(entry, host);
    return;
  }
  const spec = entry.spec!;
  whenRoomFor(spec.id, host, () => {
    // Chiusa mentre la scheda registrava il suo testo: non si fa più niente.
    if (!box.isConnected || openOwnForm(entry, prefill)) return;
    if (spec.params.length === 0) void execute(spec, {}, box, host);
    else renderForm(spec, box, host, prefill);
  }, closeCommandPalette);
}

function renderForm(spec: CommandSpec, box: HTMLElement, host: PaletteHost, prefill: Readonly<Record<string, string>> = {}) {
  box.innerHTML = "";
  const title = document.createElement("div");
  title.className = "palette-heading";
  title.textContent = spec.title;
  const desc = document.createElement("div");
  desc.className = "palette-desc";
  desc.replaceChildren(...proseNodes(spec.description));
  const form = document.createElement("form");
  form.className = "palette-form";
  box.append(title, desc, form);
  stopTyped?.();
  stopTyped = watchTyped(box, () => spec.title).stop;

  // I documenti del vault come suggerimenti dei campi che ne chiedono: la lista
  // ce l'ha già la shell, e un campo `document` senza di essa costringerebbe a
  // ricordarsi un path a memoria.
  //
  // R06: a campo vuoto una finestra del vault, non l'anagrafe intera; mentre si
  // scrive la domanda diventa «le note il cui nome combacia», la stessa del
  // quick switcher, che trova anche la nota fuori finestra. Vince l'ultima
  // battuta: una risposta vecchia non riscrive i suggerimenti di una nuova.
  // La domanda per nome parte `DOCUMENT_ASK_DELAY_MS` dopo l'ultima battuta,
  // come nel lanciatore: chi scrive un nome non manda una domanda per lettera.
  //
  // I parametri con una forma (`palette-shapes.ts`: un modello, delle
  // proprietà) hanno il loro campo; gli altri quello della loro specie.
  const opened = paletteGeneration;
  stopDocumentAsk?.();
  const docs = suggester("palette-docs", opened, (text) => host.listDocuments(text));
  const shaped = new Map<string, ShapedField>();
  stopDocumentAsk = () => {
    docs.stop();
    for (const field of shaped.values()) field.stop();
  };
  const shapeHost = {
    listFolderNotes: host.listFolderNotes?.bind(host),
    current: () => opened === paletteGeneration,
    delayMs: DOCUMENT_ASK_DELAY_MS,
  };
  if (spec.params.some((p) => p.kind.kind === "document" || p.kind.kind === "documents")) {
    form.appendChild(docs.datalist);
    void docs.suggest("").then((count) => {
      if (count === null) return;
      const hint = document.createElement("p");
      hint.className = "palette-desc";
      hint.textContent = t("palette.docs_limited", { count });
      form.appendChild(hint);
    });
  }
  const fields = new Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>();
  for (const param of spec.params) {
    const title = param.required ? t("palette.required", { title: param.title }) : param.title;
    const special = shapedField(param, title, shapeHost);
    if (special) {
      shaped.set(param.name, special);
      const known = prefill[param.name];
      if (known !== undefined) special.fill(known);
      form.appendChild(special.element);
      continue;
    }
    const label = document.createElement("label");
    const name = document.createElement("span");
    name.className = "palette-label";
    name.textContent = title;
    label.appendChild(name);
    const field = fieldFor(param, docs.datalist.id);
    // Il listener vive col campo, che se ne va con la palette.
    if (param.kind.kind === "document") field.addEventListener("input", () => docs.suggestLater(field.value));
    // Ciò che chi ha aperto il modulo sa già: i campi di testo e le scelte lo
    // prendono se è un loro valore. «Quale documento?» parte da quello aperto.
    const open = param.required && param.name === "doc" && param.kind.kind === "document";
    const known = prefill[param.name] ?? (open ? host.activeDocument?.() ?? undefined : undefined);
    if (known !== undefined && !(field instanceof HTMLInputElement && field.type === "checkbox")) field.value = known;
    fields.set(param.name, field);
    label.appendChild(withPathPicker(spec.id, param.name, param.title, field));
    if (param.description) {
      const help = document.createElement("span");
      help.className = "palette-help";
      help.replaceChildren(...proseNodes(param.description));
      label.appendChild(help);
    }
    form.appendChild(label);
  }

  const actions = document.createElement("div");
  actions.className = "palette-actions";
  const confirm = document.createElement("button");
  confirm.type = "submit";
  confirm.className = "primary";
  confirm.textContent = confirmLabel(spec);
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = t("app.cancel");
  cancel.addEventListener("click", closeCommandPalette);
  placeActions(actions, [confirm, cancel]);
  form.appendChild(actions);

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const raw: Record<string, string | boolean> = {};
    for (const [name, field] of fields) {
      raw[name] = fieldValue(field);
    }
    for (const [name, field] of shaped) {
      const read = field.read();
      if ("error" in read) return failed(new Error(read.error), box, host);
      raw[name] = read.value;
    }
    void execute(spec, argsFromForm(spec, raw), box, host);
  });
  form.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !composingKey(e)) closeCommandPalette();
  });

  const first = form.querySelector<HTMLElement>("input, select, textarea");
  first?.focus();
  if (first instanceof HTMLInputElement) first.select(); // scrivere sostituisce la proposta
}

/// I suggerimenti di un campo, da una fonte: un `<datalist>` che si riempie
/// con le risposte di `ask`. A campo vuoto la domanda parte subito; mentre si
/// scrive parte `DOCUMENT_ASK_DELAY_MS` dopo l'ultima battuta, e vince
/// l'ultima: una risposta vecchia non riscrive i suggerimenti di una nuova.
/// `label` dà a ogni proposta il nome che si legge accanto al valore.
interface Suggester {
  readonly datalist: HTMLDataListElement;
  /// Chiede subito; risponde quante proposte ha messo, `null` se la risposta
  /// è arrivata tardi (la palette è cambiata o c'è una domanda più nuova).
  suggest(text: string): Promise<number | null>;
  suggestLater(text: string): void;
  /// Ferma la domanda in attesa; una già in volo non trova più il suo giro.
  stop(): void;
}

function suggester(
  id: string,
  opened: number,
  ask: (text: string) => Promise<string[]>,
  label?: (value: string) => string,
): Suggester {
  const datalist = document.createElement("datalist");
  datalist.id = id;
  let asked = 0;
  let timer: number | undefined;
  const suggest = (text: string): Promise<number | null> => {
    const mine = ++asked;
    return ask(text).then((values) => {
      if (mine !== asked || opened !== paletteGeneration || !datalist.isConnected) return null;
      datalist.replaceChildren(...values.map((value) => {
        const option = document.createElement("option");
        option.value = value;
        if (label) option.label = label(value);
        return option;
      }));
      return values.length;
    }, () => null);
  };
  return {
    datalist,
    suggest,
    suggestLater(text) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        if (opened !== paletteGeneration || !datalist.isConnected) return;
        void suggest(text);
      }, DOCUMENT_ASK_DELAY_MS);
    },
    stop() {
      window.clearTimeout(timer);
      timer = undefined;
      asked += 1;
    },
  };
}

function fieldValue(field: ReturnType<typeof fieldFor>): string | boolean {
  if (!(field instanceof HTMLInputElement) || field.type !== "checkbox") return field.value;
  return field.indeterminate ? "" : field.checked;
}

function fieldFor(
  param: ParamSpec,
  datalistId: string,
): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  switch (param.kind.kind) {
    case "bool": {
      const input = document.createElement("input");
      input.type = "checkbox";
      // Né sì né no finché non la si tocca: che cosa succede lo decide il comando.
      input.indeterminate = !param.required;
      return input;
    }
    case "number": {
      const input = document.createElement("input");
      input.type = "number";
      return input;
    }
    case "choice": {
      const select = document.createElement("select");
      if (!param.required) select.appendChild(new Option("—", ""));
      for (const c of param.kind.value) select.appendChild(new Option(c.title, c.value));
      return select;
    }
    case "document": {
      const input = document.createElement("input");
      input.type = "text";
      input.setAttribute("list", datalistId);
      return input;
    }
    case "documents": {
      const area = document.createElement("textarea");
      area.rows = 3;
      area.placeholder = t(param.required ? "palette.docs_required_placeholder" : "palette.docs_placeholder");
      return area;
    }
    case "numbers": {
      // Come i documenti, un elenco: la specie che chiede *queste* posizioni
      // (§23.4) non è un numero solo, e un campo solo lo scriverebbe male.
      const area = document.createElement("textarea");
      area.rows = 3;
      area.placeholder = t("palette.numbers_placeholder");
      return area;
    }
    default: {
      const input = document.createElement("input");
      input.type = "text";
      return input;
    }
  }
}

/// I comandi che chiudono e riaprono il vault nell'host (il ripristino ricarica
/// anche questa pagina): una finestra di documento aperta resterebbe sul vault
/// di prima. L'host li rifiuta finché ce n'è una; qui si chiudono prima, col
/// testo salvato, così è un gesto solo.
const REOPENS_VAULT: ReadonlySet<string> = new Set(["vault.snapshot.create", "vault.snapshot.apply"]);

/// Applica il comando; `null` se non è partito perché una finestra è rimasta.
async function applyCommand(
  spec: CommandSpec,
  args: Record<string, unknown>,
  host: PaletteHost,
  vault: string | undefined,
): Promise<CommandOutcome | null> {
  if (REOPENS_VAULT.has(spec.id) && host.closeDocumentWindows && !await host.closeDocumentWindows()) return null;
  return api.invokeCommand(spec.id, args, "apply", ...vaultArg(vault));
}

/// Passo 3: simula se serve, mostra il piano, e applica solo dopo un sì.
async function execute(
  spec: CommandSpec,
  args: Record<string, unknown>,
  box: HTMLElement,
  host: PaletteHost,
) {
  // Il vault del gesto (FUB-001): il piano si calcola e si applica nello stesso
  // vault, anche se fra la simulazione e il «Applica» ne viene aperto un altro.
  const vault = openVaultRoot();
  const visit = vaultVisit();
  // **Flush-before-patch** (M3): un comando che scrive documenti riscrive
  // file — il kernel muove i wikilink entranti, la rinomina sposta la nota — e
  // un buffer rimasto sporco li ricoprirebbe col testo di prima al salvataggio
  // successivo. È la stessa guardia di `ensureSaved` dell'esploratore: si salva
  // prima di calcolare le patch, e se qualcosa non ce l'ha fatta l'operazione
  // si ferma qui, con la palette ancora aperta. I comandi di sola lettura non
  // toccano il disco e non devono pagare il giro.
  if (spec.scope.writes) {
    const pending = await host.flushPendingSave();
    if (pending.length > 0) {
      host.notify(t("document.unsaved_blocks", { doc: pending.join(", ") }), "guasto");
      return;
    }
  }
  if (needsPlan(spec)) {
    try {
      const outcome = await api.invokeCommand(spec.id, args, "dry_run", ...vaultArg(vault));
      if (outcome.effect.kind === "plan") {
        showLayer(spec, args, outcome.effect, box, host, vault, visit);
        return;
      }
      // Un comando che avrebbe dovuto dire cosa farebbe e ha fatto altro: si
      // consegna il suo esito e non si applica niente di nascosto. Prima si
      // chiude, come dopo un «apply»: il fuoco torna a chi l'aveva, e una nota
      // che l'esito apre lo prende da lì (chiudendo dopo, la palette glielo
      // riporterebbe via).
      closeCommandPalette();
      await deliverOutcome(outcome, host, spec.id, vault, visit);
      return;
    } catch (e) {
      failed(e, box, host);
      return;
    }
  }
  try {
    const outcome = await applyCommand(spec, args, host, vault);
    if (!outcome) return;
    closeCommandPalette();
    await deliverOutcome(outcome, host, spec.id, vault, visit);
  } catch (e) {
    failed(e, box, host);
  }
}

function showLayer(
  spec: CommandSpec,
  args: Record<string, unknown>,
  plan: CommandPlan,
  box: HTMLElement,
  host: PaletteHost,
  vault: string | undefined,
  visit: number | null,
) {
  box.innerHTML = "";
  const title = document.createElement("div");
  title.className = "palette-heading";
  title.textContent = spec.title;
  const summary = document.createElement("div");
  summary.className = "palette-summary";
  summary.textContent = plan.summary;
  box.append(title, summary);

  box.append(...planList(plan));

  const actions = document.createElement("div");
  actions.className = "palette-actions";
  const apply = document.createElement("button");
  apply.className = spec.scope.reversible ? "primary" : "danger";
  apply.textContent = t("palette.apply");
  apply.disabled = !planApplies(spec, plan);
  apply.addEventListener("click", async () => {
    apply.disabled = true;
    try {
      const outcome = await applyCommand(spec, args, host, vault);
      if (!outcome) {
        apply.disabled = !planApplies(spec, plan);
        return;
      }
      closeCommandPalette();
      await deliverOutcome(outcome, host, spec.id, vault, visit);
    } catch (e) {
      failed(e, box, host);
      // Il rifiuto lascia la palette aperta con la frase che dice cosa fare
      // (il modello che non c'è più, UX-6204): rimesso a posto il vault,
      // «Applica» si ripreme da qui, senza rifare il modulo.
      apply.disabled = !planApplies(spec, plan);
    }
  });
  const cancel = document.createElement("button");
  cancel.textContent = t("app.cancel");
  cancel.addEventListener("click", closeCommandPalette);
  placeActions(actions, [apply, cancel]);
  box.appendChild(actions);
  // Dall'inizio, come il dialogo del kit: il fuoco va su «Applica», in fondo,
  // senza far scorrere il piano; e la scatola non resta scorsa dall'elenco.
  apply.focus({ preventScroll: true });
  box.scrollTop = 0;
}

/// Consegna l'esito di un comando come lo fa la palette: l'avviso (di un colore
/// che dice se è andato a metà), il comando fra i recenti, l'effetto alla shell.
/// Lo usa anche un modulo proprio di un comando (`registerCommandForm`), così il
/// risultato si tratta ovunque nello stesso modo.
export async function deliverOutcome(
  outcome: CommandOutcome,
  host: Pick<PaletteHost, "onEffect" | "notify" | "afterOutcome">,
  id?: string,
  vault = openVaultRoot(),
  visit = vaultVisit(),
) {
  // Un'operazione a metà si **vede** a metà (§23.14). Il `notify` lo dice già a
  // parole — «Note archiviate: 11 · Non spostate: …» — ma con lo stesso colore
  // di un successo pieno, e il colore è la cosa che si legge per prima: chi
  // scorre via un avviso verde non torna indietro a contare.
  //
  // Il tono lo decide il campo e non la frase, ed è tutta la differenza: prima
  // della §23.14 questa riga avrebbe dovuto cercare una parola dentro un
  // messaggio già tradotto per sapere com'era andata.
  //
  // **«Annulla» viene dall'esito** (`outcome.undo`), per ogni comando che il
  // kernel sa disfare: nessun comando lo dichiara da sé. Senza una frase da
  // dire il gesto non ha dove stare: un'operazione annullabile e muta resta
  // annullabile da `vault.undo`, non da un toast che non c'è.
  const undo = outcome.undo;
  if (outcome.notify) {
    host.notify(
      outcome.notify,
      outcome.partial ? "guasto" : "info",
      undo
        ? {
          label: t("app.undo"),
          hint: undo.label,
          run: () => undoLastOperation(visit, undo).catch((error: unknown) =>
            host.notify(t("commands.undo_failed", { reason: errorText(error) }), "guasto")),
        }
        : undefined,
    );
  }
  if (id) rememberCommand(id);
  await host.onEffect(outcome.effect, ...vaultArg(vault));
  await host.afterOutcome?.(outcome, id);
}

/// Un comando che fallisce lo dice **dentro la palette**, dove l'utente guarda,
/// e una volta sola; chiusa la palette prima della risposta, resta l'avviso.
function failed(e: unknown, box: HTMLElement, host: PaletteHost) {
  if (!box.isConnected) return host.notify(errorText(e), "guasto");
  box.querySelector(".palette-error")?.remove();
  const error = document.createElement("div");
  error.className = "palette-error";
  error.setAttribute("role", "alert");
  error.textContent = errorText(e);
  box.appendChild(error);
  error.scrollIntoView?.({ block: "nearest" });
}
