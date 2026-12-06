// **Il registro dei comandi della shell** (§18.2): un elenco solo, di cui la
// palette e la tastiera sono due lettori.
//
// Fino a questa voce ce n'erano due, e nessuno dei due lo sapeva. Da una parte i
// comandi del kernel, dichiarati dai provider e portati qui da `list_commands`:
// quelli avevano un id, un titolo, una descrizione e un suggerimento di
// scorciatoia. Dall'altra le azioni **della shell** — passare a Lettura, aprire
// il pannello dei file, aprire il grafo — che non essendo comandi del kernel non
// erano comandi affatto: erano bottoni, e chi non li trovava con il mouse non li
// trovava.
//
// # Perché un comando di shell non si registra nel kernel
//
// Perché il kernel non lo saprebbe eseguire. Un `CommandProvider` gira dentro
// l'host, e «mostra il pannello dei file» è un gesto che vive nella webview:
// registrarlo di là vorrebbe dire un comando che il kernel elenca e non sa
// invocare, cioè una bugia dentro il registro. Quindi la forma è la stessa
// — id, titolo, descrizione, accordo — e ciò che cambia è **chi lo esegue**:
// `run()` di qua, `invoke_command` di là. Questo modulo è il posto in cui la
// differenza smette di riguardare chiunque altro.
//
// # La sequenza
//
// L'ultima cosa che mancava alla voce, e non era un pezzo di questo registro: è
// una **sintassi** in più — `Mod-k d`, due tasti uno dopo l'altro — e uno stato
// che dura fra i due. La sintassi sta qui sotto (`leggiAccordi`, `avanza`); lo
// stato sta in `ui/keyboard.ts`, perché è una cosa che scade e che si mostra, e
// niente di ciò riguarda chi tiene l'elenco dei comandi. Costo sul contratto:
// **zero**. `CommandSpec.keybinding` è una stringa dalla 0009, e una stringa con
// uno spazio dentro ci sta senza chiedere niente a nessuno.
//
// # E la scorciatoia di un comando di shell si riconfigura
//
// Fino alla [0116](../../../docs/decisions/0185-capability-un-solo-guard.md)
// no, e la ragione stava nella [0077](../../../docs/decisions/README.md):
// la chiave che la tiene la fabbrica il kernel registrando un `CommandProvider`,
// e un comando che vive nella webview un provider non ce l'ha. La via d'uscita
// non è stata dargliene uno finto — sarebbe un comando che il registro elenca e
// non sa invocare — ma osservare che di quel provider serviva **solo** la
// chiave: `keys.shell.*` è dichiarata dal bundle di core come le altre
// impostazioni dell'app, e di **macchina**, perché un comando di shell esiste
// prima di ogni vault. Da qui in poi la tabella degli accordi arriva generata
// (`shell-keys.generated.ts`) e questo modulo non distingue più i due registri
// se non per chi esegue.
import { IMPORT_ACCEPT, sourceOf } from "../editors/core/drawing-sources";
import { COMMANDS, type CommandSpec, type SettingEntry } from "../host/contract";
import { settings } from "../host/query";
import { type Key, t } from "../i18n/strings";
import { onEvent } from "../state/kernel";
import { components } from "../state/components";
import { UI_CANVAS, UI_GRID, UI_RICH, UI_SPATIAL } from "../editors/core/component-surfaces";
import { errorText } from "../host/errors";
import { state } from "../state/store";
import { chosenFolder, newEntryPlace } from "../state/new-place";
import type { Lifetime } from "./lifetime";
import { notify } from "./notify";
import { SHELL_KEYS, type ShellCommandId } from "./shell-keys.generated";
import { readKeys } from "./key-reading";

/// La chiave d'impostazione che tiene la scorciatoia di un comando.
///
/// È il gemello di `fub_abi::settings::keybinding_key`, e la regola è quella dei
/// nomi (§7.4): il prefisso `keys.` entra **dentro** il namespace del
/// proprietario, perché davanti a tutto (`keys.com.acme:tasks.add`) sarebbe un
/// id nudo dichiarato da un plugin, che il kernel rifiuta. I due si provano
/// sugli stessi casi, di qua in `commands.test.ts` e di là in
/// `crates/fub-abi/src/settings.rs`.
export function keybindingKey(commandId: string): string {
  const i = commandId.indexOf(":");
  if (i < 0) return `keys.${commandId}`;
  return `${commandId.slice(0, i)}:keys.${commandId.slice(i + 1)}`;
}

/// Un'azione **della shell**, dichiarata da chi ce l'ha.
///
/// La dichiara il pannello al montaggio, e non un elenco in `main.ts`: è la
/// regola che tiene i moduli aciclici e che ha già smontato il monolite (§1.1) —
/// chi ha interesse dichiara, e nessuno tiene la lista di tutti.

export type CommandLayer = "surface" | "profile" | "document" | "pane" | "global";

const LAYER_ORDER: Record<CommandLayer, number> = {
  surface: 0,
  profile: 1,
  document: 2,
  pane: 3,
  global: 4,
};
export interface ShellCommand {
  /// Uno degli id in tabella, e nessun altro: è così che l'accordo di un
  /// comando di shell finisce dove il presidio dei conflitti lo può leggere
  /// (0081). Un comando nuovo non compila finché non si dichiara di là.
  id: ShellCommandId;
  title: Key;
  /// La frase sotto il titolo. Una funzione quando la frase dipende da com'è
  /// adesso (`shell.doc.conflict.theirs`: il testo resta nella Cronologia
  /// soltanto se c'è): si legge ogni volta che la palette chiede i comandi.
  description: Key | (() => Key);
  layer: CommandLayer;
  available?: () => boolean;
  run: () => void | Promise<void>;
  /// Il comando del kernel che questo **presenta** nella palette: lo stesso
  /// gesto detto dalla shell, con la sua scorciatoia e il suo contesto (la
  /// cartella scelta, lo spazio attivo). Finché questo si può dare, la palette
  /// e il lanciatore mostrano una voce sola, questa; il comando del kernel
  /// resta per la tastiera, le impostazioni delle scorciatoie e i pannelli.
  covers?: string;
  /// Il comando del kernel che questo lancia e basta (lo Scrittoio dichiara
  /// «Nuova nota da un modello» per il menu «Nuovo», e lancia
  /// `note.from_template` col suo modulo). Quando il kernel lo dichiara, titolo
  /// e frase sono i suoi, presi dalla sua spec, e negli elenchi dei comandi
  /// c'è una riga sola ([`listedCommands`]); `title` e `description` restano
  /// per il vault che non ce l'ha.
  mirrors?: string;
  /// Il comando parte anche col fuoco in un campo di testo (salvo su Mac con
  /// accordi senza ⌘ e senza Ctrl, dove Opzione compone caratteri).
  inFields?: true;
  /// Il comando parte anche con una finestra modale aperta.
  inModals?: true;
}

/// Un comando **come lo vedono la palette e la tastiera**, da qualunque parte
/// del confine venga.
export interface CommandEntry {
  id: string;
  title: string;
  description: string;
  layer: CommandLayer;
  /// L'accordo che vale adesso: l'impostazione se l'utente l'ha cambiata,
  /// altrimenti quello dichiarato. Vuoto diventa `null` — una scorciatoia
  /// azzerata è una scorciatoia che non c'è, non una che risponde a nessun
  /// tasto.
  binding: string | null;
  /// L'accordo dichiarato da chi ha scritto il comando, per dire «questo l'hai
  /// cambiato tu».
  declared: string | null;
  /// La spec del kernel, per chi deve invocarlo attraverso l'IPC (parametri,
  /// piano, raggio). `null` per un comando di shell.
  spec: CommandSpec | null;
  /// Cosa fare per eseguirlo di qua. `null` per un comando del kernel.
  run: (() => void | Promise<void>) | null;
  /// Il gruppo che la palette scrive accanto al titolo: i comandi che una
  /// superficie aggiunge (i fogli, «Foglio»).
  group?: string;
  /// Perché adesso non si può dare: la palette lo mostra e non lo esegue.
  unavailable?: string | null;
  /// Il comando del kernel che questo comando di shell lancia e basta
  /// ([`ShellCommand.mirrors`]).
  mirrors?: string;
  /// Il comando parte anche col fuoco in un campo di testo ([`ShellCommand.inFields`]).
  inFields?: true;
  /// Il comando parte anche con una finestra modale aperta ([`ShellCommand.inModals`]).
  inModals?: true;
}

/// I comandi di shell dichiarati finora. Una mappa e non un array perché
/// dichiarare due volte lo stesso id è ciò che succede a chi rimonta un
/// pannello, e la seconda dichiarazione deve **sostituire** la prima invece di
/// affiancarla — altrimenti un rimontaggio si presenterebbe da solo come un
/// conflitto di scorciatoie con sé stesso.
const shell = new Map<string, ShellCommand>();

export function registerShellCommand(command: ShellCommand): void {
  shell.set(command.id, command);
}

/// Ritira un comando dichiarato da chi si smonta. Toglie **quella**
/// dichiarazione e non l'id: se nel frattempo un rimontaggio l'ha sostituita,
/// la nuova resta dov'è.
export function unregisterShellCommand(command: ShellCommand): void {
  if (shell.get(command.id) === command) shell.delete(command.id);
}

/// Solo per i banchi: un registro che non si svuota fra un test e l'altro
/// porterebbe dentro i comandi dichiarati dal test precedente.
export function resetShellCommands(): void {
  shell.clear();
}

// # Il modulo proprio di un comando del kernel
//
// Un comando del kernel arriva alla palette con la sua spec, e la palette ne
// disegna il modulo generico: un campo per parametro. Per quasi tutti basta. Per
// qualcuno no: «Nuovo disegno» sceglie fra dei modelli che si guardano, e un
// elenco a discesa non lo dice. Il comando non cambia — è lo stesso del kernel,
// con gli stessi parametri e lo stesso esito — cambia **chi chiede gli
// argomenti**: un modulo che chi conosce il comando registra qui.
//
// È un registro e non un `run` sulla voce del kernel, perché `run` direbbe che
// il comando è della shell: la voce comparirebbe due volte nelle impostazioni
// delle scorciatoie e la palette salterebbe il giro del kernel. Qui la voce
// resta quella di prima; si sceglie soltanto con quale modulo si compila.

/// Il modulo proprio di un comando, al posto di quello generico della palette.
/// Riceve ciò che chi lo apre sa già (la cartella dove si crea, per esempio),
/// come testo per nome di parametro.
export type CommandForm = (prefill: Readonly<Record<string, string>>) => void;

/// I moduli registrati, per id di comando. Una mappa come quella dei comandi
/// di shell: registrare due volte lo stesso id è ciò che fa un rimontaggio, e
/// la seconda registrazione sostituisce la prima.
const forms = new Map<string, CommandForm>();

/// Registra il modulo di `id`; restituisce chi lo toglie. Chi toglie un modulo
/// già sostituito da un altro non toglie quello nuovo.
export function registerCommandForm(id: string, open: CommandForm): () => void {
  forms.set(id, open);
  return () => {
    if (forms.get(id) === open) forms.delete(id);
  };
}

/// Apre il modulo di `id`, se ce n'è uno registrato: vero se l'ha aperto.
export function openCommandForm(id: string, prefill: Readonly<Record<string, string>> = {}): boolean {
  const open = forms.get(id);
  if (open === undefined) return false;
  open(prefill);
  return true;
}

/// Il comando `id` ha un modulo proprio?
export function hasCommandForm(id: string): boolean {
  return forms.has(id);
}

/// Solo per i banchi, come `resetShellCommands`.
export function resetCommandForms(): void {
  forms.clear();
}

/// Il kernel dichiara il comando `id`? È la domanda con cui una porta di
/// creazione sa se mostrarsi: la shell non sa se una feature è accesa, vede
/// soltanto i comandi che il kernel elenca.
export function hasKernelCommand(id: string): boolean {
  return state.commandSpecs.some((spec) => spec.id === id);
}

/// Come la shell fa partire un comando dalla palette: la mette chi ha la
/// palette (`startCommand`), perché i pannelli non la importano.
type CommandStarter = (entry: CommandEntry, prefill: Readonly<Record<string, string>>) => void;

let starter: CommandStarter | null = null;

/// Dice come far partire un comando dalla palette; restituisce chi lo toglie.
export function registerCommandStarter(start: CommandStarter): () => void {
  starter = start;
  return () => {
    if (starter === start) starter = null;
  };
}

/// La porta di un comando del kernel per i pannelli: il modulo proprio se
/// c'è, altrimenti la palette su quel comando, con ciò che si sa già nei campi
/// che il comando ha. Falso se il kernel non dichiara il comando — un modulo
/// registrato non lo fa esistere — o se la shell non ha detto come far partire
/// la palette.
export function launchCommand(id: string, prefill: Readonly<Record<string, string>> = {}): boolean {
  if (!hasKernelCommand(id)) return false;
  if (openCommandForm(id, prefill)) return true;
  const entry = allCommands().find((candidate) => candidate.id === id);
  if (entry === undefined || starter === null) return false;
  starter(entry, prefill);
  return true;
}

// # Le porte di «Nuovo disegno…»
//
// Il menu dell'app, il menu di una cartella, il riquadro vuoto e la shell
// mobile offrono lo stesso gesto, e lo offrono alle stesse condizioni: il
// comando del kernel c'è (la feature `draw` è accesa) e qualcuno sa farlo
// partire. Le due domande stanno qui, così le porte non si ripetono e nessuna
// ne dimentica una.

/// L'id del comando del kernel che fa nascere un disegno.
export const NEW_DRAWING = "drawing.create";

/// Le porte di «Nuovo disegno…» si mostrano? Soltanto se il kernel dichiara il
/// comando: con la feature `draw` spenta un `.svg` non è nemmeno un disegno, e
/// una voce che non può riuscire è peggio di una voce che manca. Si legge a ogni
/// apertura di un menu e a ogni cambio dell'elenco (`on("commands")`).
///
/// E i disegni sono accesi (K2): spento il loro componente, le porte spariscono
/// anche se il comando è ancora nell'elenco, e tornano quando si riaccende
/// (`onComponents`). Finché la mappa non è arrivata valgono i comandi.
export function canCreateDrawing(): boolean {
  return hasKernelCommand(NEW_DRAWING) && (components()?.uiOn(UI_SPATIAL) ?? true);
}

// # Il menu «Nuovo»
//
// Il «+» dell'albero (anche al telefono), «Nuovo ▸» di una cartella e del
// titolo dell'albero e il menu File offrono lo stesso elenco di tipi, nello
// stesso ordine: sta qui, così nessuna porta ne dimentica uno e il riquadro
// della pagina «Componenti» dice le voci che il menu mostra davvero. Ogni voce
// c'è soltanto se si può fare, come «Nuovo disegno…»: la nota e la cartella
// sempre (il testo e l'albero sono del nucleo); un documento, un foglio, un
// disegno e una lavagna se il kernel dichiara il loro comando e il loro editor
// è acceso (K2); una Base se il kernel dichiara `base.create` (UX-046: è la
// stessa Base che nasce dal «/» in una nota); «da un modello» se c'è il lanciatore dei modelli e il kernel
// sa fare una nota da un modello. Chi apre un menu rilegge l'elenco.

/// Che cosa si crea dai menu «Nuovo».
export type NewKind = "note" | "document" | "sheet" | "drawing" | "canvas" | "base" | "template" | "folder";

/// Il comando del kernel che fa una nota da un modello: senza, il lanciatore
/// dei modelli non ha niente da fare.
export const NOTE_FROM_TEMPLATE = "note.from_template";

/// Il comando di shell che apre il lanciatore sui modelli (lo Scrittoio).
const TEMPLATES_LAUNCHER = "shell.launcher.templates";

/// Il comando di shell della nota nuova: la sua scorciatoia sta accanto a «Nota».
const NOTE_NEW = "shell.note.new";

interface NewKindSpec {
  readonly kind: NewKind;
  readonly label: Key;
  /// Il comando del kernel che fa nascere il file, e l'editor che lo apre:
  /// servono tutti e due.
  readonly command?: string;
  readonly ui?: string;
  /// Una riga prima della voce: da qui non si crea un file vuoto.
  readonly separator?: boolean;
}

/// L'elenco, nell'ordine di S34.
const NEW_KINDS: readonly NewKindSpec[] = [
  { kind: "note", label: "new.kind.note" },
  { kind: "document", label: "new.kind.document", command: "document.create", ui: UI_RICH },
  { kind: "sheet", label: "new.kind.sheet", command: "sheet.create", ui: UI_GRID },
  { kind: "drawing", label: "new.kind.drawing", command: NEW_DRAWING, ui: UI_SPATIAL },
  { kind: "canvas", label: "new.kind.canvas", command: "canvas.create", ui: UI_CANVAS },
  // La Base si apre col visore delle Base, che è del nucleo: basta il comando.
  { kind: "base", label: "new.kind.base", command: "base.create" },
  { kind: "template", label: "new.kind.template", separator: true },
  { kind: "folder", label: "new.kind.folder" },
];

/// Il nome di un tipo come lo dice il menu.
export function newKindLabel(kind: NewKind): string {
  return t(NEW_KINDS.find((each) => each.kind === kind)!.label);
}

/// Il comando `id` fa nascere un file o una cartella? Sono quelli del menu
/// «Nuovo», la nota da un modello e i comandi di creazione dell'esploratore: il
/// loro modulo conferma con «Crea», come le altre finestre di creazione, e
/// non con «Esegui». La spec di un comando non porta il verbo del suo pulsante
/// (il record `command-spec` del contratto 0.2.0 non cresce), e chi sa che un
/// comando crea è questa tabella della shell.
export function createsSomething(id: string): boolean {
  return id === COMMANDS.create
    || id === COMMANDS.createFolder
    || id === COMMANDS.subpage
    || id === NOTE_FROM_TEMPLATE
    || NEW_KINDS.some((each) => each.command === id);
}

/// Il lanciatore dei modelli, se la cornice ne ha uno che adesso si apre.
function templatesLauncher(): (() => void | Promise<void>) | null {
  const entry = allCommands().find((candidate) => candidate.id === TEMPLATES_LAUNCHER);
  return entry?.run && !entry.unavailable ? entry.run : null;
}

/// Il comando e l'editor del tipo ci sono ancora (K2)?
function kindOn(each: NewKindSpec): boolean {
  if (each.kind === "template") return hasKernelCommand(NOTE_FROM_TEMPLATE);
  if (each.command === undefined) return true;
  return hasKernelCommand(each.command) && (each.ui === undefined || (components()?.uiOn(each.ui) ?? true));
}

function canCreate(each: NewKindSpec): boolean {
  if (each.kind === "template") return templatesLauncher() !== null && kindOn(each);
  return kindOn(each);
}

/// Che cosa si crea adesso, nell'ordine del menu.
export function newKinds(): NewKind[] {
  return NEW_KINDS.filter(canCreate).map((each) => each.kind);
}

/// Chi fa nascere una nota e una cartella: l'esploratore, che ha il campo del
/// nome della cartella e apre la cartella dove la nota nasce. `folder` è la
/// cartella scelta ("" è la radice del vault); `undefined` vuol dire «dove
/// nasce un file nuovo» (`state/new-place.ts`: la cartella scelta
/// nell'albero, poi per la nota quella della nota aperta, poi lo spazio).
export interface NewKindHost {
  note(folder: string | undefined): void;
  folder(folder: string | undefined): void;
}

let newHost: NewKindHost | null = null;

/// Dice chi fa le note e le cartelle; restituisce chi lo toglie.
export function registerNewKindHost(host: NewKindHost): () => void {
  newHost = host;
  return () => {
    if (newHost === host) newHost = null;
  };
}

/// Una voce del menu «Nuovo», con la forma di una voce di `ui/menu.ts`.
export interface NewEntry {
  readonly kind: NewKind;
  readonly label: string;
  readonly hint?: string;
  readonly separator?: boolean;
  readonly run: () => void;
}

/// Le voci del menu «Nuovo». Con `folder` il file nasce in quella cartella
/// ("" è la radice): è il menu di una cartella dell'albero. Senza, nasce dove
/// lo fa nascere il gesto diretto: la nota come Ctrl+N, il resto nello spazio
/// attivo. Sono il «+», il titolo dell'albero e il menu File.
///
/// La nota e la cartella mancano soltanto in una cornice senza albero, che non
/// le sa fare. Una voce scelta quando non si può più fare, a menu aperto, lo
/// dice con un avviso invece di non fare niente: il suo comando o il suo
/// editor si sono spenti, o questa finestra non ha più chi la fa partire.
export function newEntries(folder?: string): NewEntry[] {
  const kinds = newKinds();
  return NEW_KINDS.filter((each) => kinds.includes(each.kind))
    .filter((each) => (each.kind !== "note" && each.kind !== "folder") || newHost !== null)
    .map((each): NewEntry => {
      const label = t(each.label);
      const hint = each.kind === "note" ? displayBinding(allCommands().find((entry) => entry.id === NOTE_NEW)?.binding ?? null) : "";
      return {
        kind: each.kind,
        label,
        ...(hint ? { hint } : {}),
        ...(each.separator ? { separator: true } : {}),
        run: () => {
          const outcome = startNew(each, folder);
          if (outcome === "off") notify(t("new.kind.unavailable", { kind: label }), "guasto");
          else if (outcome === "unreachable") notify(t("new.kind.unreachable", { kind: label }), "guasto");
        },
      };
    });
}

/// Com'è andata una voce: partita; il suo comando o il suo editor si sono
/// spenti; c'è tutto, ma questa finestra non ha chi la fa partire.
type NewOutcome = "started" | "off" | "unreachable";

/// Fa partire la voce `each`.
function startNew(each: NewKindSpec, folder: string | undefined): NewOutcome {
  if (!kindOn(each)) return "off";
  if (each.kind === "note" || each.kind === "folder") {
    if (newHost === null) return "unreachable";
    newHost[each.kind](folder);
    return "started";
  }
  if (each.kind === "template") {
    // Da una cartella (detta, o scelta nell'albero), la nota nasce lì: il
    // modulo di `note.from_template` con la cartella già scritta. Altrimenti
    // il comando «Nuova nota da un modello» della cornice, come dalla palette.
    const there = folder ?? chosenFolder() ?? "";
    if (there !== "") {
      return launchCommand(NOTE_FROM_TEMPLATE, { folder: there }) ? "started" : "unreachable";
    }
    const launch = templatesLauncher();
    if (launch === null) return "unreachable";
    void Promise.resolve()
      .then(() => launch())
      .catch((error: unknown) => notify(t("new.kind.failed", { kind: t(each.label), reason: errorText(error) }), "guasto"));
    return "started";
  }
  const place = folder ?? newEntryPlace();
  return launchCommand(each.command!, place === "" ? {} : { folder: place }) ? "started" : "unreachable";
}

/// Apre «Nuovo disegno…»: il modulo proprio del comando, la galleria, o la
/// palette sul comando se nessuno ne ha registrato uno. `folder` è la cartella
/// dove nasce ("" è la radice, e non si passa: il campo resta vuoto).
export function newDrawing(folder = ""): boolean {
  return launchCommand(NEW_DRAWING, folder === "" ? {} : { folder });
}

// # Le porte di «Importa disegno…»
//
// Un file di Excalidraw o di draw.io diventa un disegno nuovo, e l'originale
// non cambia. Le porte sono quelle di «Nuovo disegno…», più il file stesso nel
// riquadro dei file, e si mostrano alle stesse condizioni, più una: la shell
// ha registrato la finestra che importa, che arriva la prima volta che serve.

/// Da dove si importa: un file del vault, per percorso, o uno scelto dal
/// disco, con la cartella dove nasce il disegno ("" è la radice).
export type DrawingSource =
  | { readonly kind: "vault"; readonly path: string }
  | { readonly kind: "file"; readonly file: File; readonly folder: string };

/// Chi apre la finestra che importa.
export type DrawingImport = (from: DrawingSource) => void;

let importer: DrawingImport | null = null;

/// Registra la finestra che importa; restituisce chi la toglie.
export function registerDrawingImport(open: DrawingImport): () => void {
  importer = open;
  return () => {
    if (importer === open) importer = null;
  };
}

/// Le porte di «Importa disegno…» si mostrano? Come quelle di «Nuovo
/// disegno…», e soltanto se c'è chi importa.
export function canImportDrawing(): boolean {
  return canCreateDrawing() && importer !== null;
}

/// Il file `path` del vault si importa? Lo dice il nome: chi lo apre legge
/// anche il contenuto.
export function canImportFile(path: string): boolean {
  return canImportDrawing() && sourceOf(path) !== null;
}

/// Apre la finestra che importa `from`; falso se non si importa.
export function importDrawing(from: DrawingSource): boolean {
  if (importer === null || !canCreateDrawing()) return false;
  importer(from);
  return true;
}

/// Sceglie un file dal disco e lo importa nella cartella `folder`. La scelta
/// si apre subito, dentro il gesto che la chiede: il browser apre la finestra
/// dei file soltanto da un clic o da un tasto, e un `await` prima la
/// perderebbe.
export function pickDrawingImport(folder = ""): boolean {
  if (!canImportDrawing()) return false;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = IMPORT_ACCEPT;
  input.addEventListener(
    "change",
    () => {
      const file = input.files?.[0];
      if (file !== undefined) importDrawing({ kind: "file", file, folder });
    },
    { once: true },
  );
  input.click();
  return true;
}

// # La porta della riga di un componente
//
// Una superficie che dice «questo si fa con un componente spento» porta
// l'utente sulla riga del componente nella pagina «Componenti», col fuoco sul
// suo interruttore: «Accendi…» del disegno. Non accende niente: accende
// l'utente. Chi apre la riga sono le impostazioni, che registrano la porta
// quando si montano e la tolgono quando si smontano.

/// Chi apre la riga di un componente.
export type ComponentRowOpener = (id: string) => void;

let componentRowOpener: ComponentRowOpener | null = null;

/// Registra chi apre la riga di un componente; restituisce chi la toglie.
/// Vince l'ultima registrazione.
export function registerComponentRow(open: ComponentRowOpener): () => void {
  componentRowOpener = open;
  return () => {
    if (componentRowOpener === open) componentRowOpener = null;
  };
}

/// Apre la pagina «Componenti» sulla riga `id`; falso se nessuno sa aprirla.
/// Un `id` che la mappa non ha apre la pagina e basta.
export function showComponent(id: string): boolean {
  if (componentRowOpener === null) return false;
  componentRowOpener(id);
  return true;
}

/// Se qualcuno sa aprire le righe dei componenti e delle impostazioni: senza
/// il pannello (una finestra che non lo monta) i comandi che ci portano non
/// stanno nella palette.
export function settingRowsReachable(): boolean {
  return componentRowOpener !== null && settingRowOpener !== null;
}

/// Chi apre le impostazioni sulla sezione di una riga.
export type SettingRowOpener = (key: string) => void;

let settingRowOpener: SettingRowOpener | null = null;

/// Registra chi apre le impostazioni sulla riga di una chiave; restituisce chi
/// la toglie. Vince l'ultima registrazione, come per i componenti.
export function registerSettingRow(open: SettingRowOpener): () => void {
  settingRowOpener = open;
  return () => {
    if (settingRowOpener === open) settingRowOpener = null;
  };
}

/// Apre le impostazioni sulla sezione della chiave `key`; falso se nessuno sa
/// aprirle. Una chiave che non c'è (il suo componente spento) apre le
/// impostazioni e basta.
export function showSetting(key: string): boolean {
  if (settingRowOpener === null) return false;
  settingRowOpener(key);
  return true;
}

/// Gli accordi riconfigurati, letti dalle impostazioni.
///
/// La mappa è chiave d'impostazione → valore, e non id di comando → accordo:
/// così chi la riempie non deve conoscere i comandi, e chi la legge fa una
/// domanda sola. Che il *default* di quella chiave sia il suggerimento
/// dichiarato è ciò che rende superflua ogni fusione — il valore che arriva **è**
/// l'accordo, sempre.
let overrides = new Map<string, string>();

/// Rilegge gli accordi **quando una scorciatoia cambia**, da qualunque finestra.
///
/// Senza questa riga la mappa si rinfrescava in due soli momenti — l'apertura di
/// un vault e l'apertura della palette — e ne seguiva una cosa che nessuno aveva
/// scritto e che si scopre solo provandola: si rimappa un comando dal pannello,
/// si preme la combinazione nuova, e non succede niente. La scorciatoia era
/// scritta, letta e mostrata giusta; a non saperlo era la tastiera, che l'elenco
/// ce l'aveva vecchio.
///
/// Vale doppio da quando un vault può proporre i propri tasti (§23.13): adottare
/// una scorciatoia è precisamente il gesto dopo il quale ci si aspetta che
/// premerla funzioni.
///
/// Il filtro sulla chiave non è un'ottimizzazione: `setting_changed` arriva per
/// ogni interruttore di questo pannello, e rileggere l'elenco dei comandi a ogni
/// spunta sarebbe una chiamata al backend per una cosa che non c'entra.
export function mountKeyOverrides(lifetime: Lifetime): void {
  if (lifetime.closed) return;
  lifetime.add(onEvent("setting_changed", (e) => {
    if (commandOfKeybindingKey(e.key) === null) return;
    void loadKeyOverrides();
  }));
}

/// Il comando che una chiave di scorciatoia nomina, o `null`. Gemello di
/// `fub_abi::settings::command_of_keybinding_key`, e i due si provano sugli
/// stessi casi.
export function commandOfKeybindingKey(key: string): string | null {
  const i = key.indexOf(":");
  if (i < 0) {
    const name = key.startsWith("keys.") ? key.slice("keys.".length) : "";
    return name === "" ? null : name;
  }
  const ns = key.slice(0, i);
  const rest = key.slice(i + 1);
  if (ns === "" || !rest.startsWith("keys.")) return null;
  const name = rest.slice("keys.".length);
  return name === "" ? null : `${ns}:${name}`;
}

/// Le letture partite, per sapere quale è l'ultima: una lettura vecchia che
/// risponde tardi non rimette gli accordi di prima sopra quelli nuovi.
let overrideReads = 0;

/// Chi vuole sapere quando la mappa degli accordi è stata riletta (la riga dei
/// suggerimenti, che scrive i tasti della persona).
const overrideListeners = new Set<() => void>();

/// Avvisa dopo ogni lettura degli accordi che è arrivata in tempo, cioè quando
/// `allCommands()` dice già i tasti nuovi. Restituisce il disabbonamento.
export function onKeyOverridesLoaded(listener: () => void): () => void {
  overrideListeners.add(listener);
  return () => {
    overrideListeners.delete(listener);
  };
}

export async function loadKeyOverrides(): Promise<void> {
  const read = ++overrideReads;
  let next: Map<string, string>;
  try {
    next = chordMap(await settings());
  } catch {
    // Un vault che non sa dire come è configurato non è un motivo per lasciare
    // la tastiera muta: restano gli accordi dichiarati, che sono quelli con cui
    // la shell è nata.
    next = new Map();
  }
  if (read !== overrideReads) return;
  overrides = next;
  for (const listener of [...overrideListeners]) listener();
}

/// Le righe di impostazione che sono accordi, come mappa. Pura, per il banco.
export function chordMap(entries: SettingEntry[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const entry of entries) {
    if (typeof entry.value === "string") m.set(entry.spec.key, entry.value);
  }
  return m;
}

/// Tutti i comandi disponibili, ordinati secondo l'arbitrato della tastiera:
/// superficie, profilo, documento, riquadro, globale. L'ordine entro uno
/// strato resta quello dichiarato.
export function allCommands(): CommandEntry[] {
  return commandEntries(false);
}

/// Tutti i comandi che hanno una scorciatoia da configurare, anche quelli della
/// shell che adesso non vanno (la lettura senza un documento aperto, UX-026):
/// la scheda «Scorciatoie» li elenca col loro titolo, e la configurazione non
/// li mostra più come chiavi nude. La tastiera e la palette restano su
/// `allCommands`, che premere un comando spento non deve far niente.
export function shortcutCommands(): CommandEntry[] {
  return commandEntries(true);
}

function commandEntries(withUnavailable: boolean): CommandEntry[] {
  const fromKernel: CommandEntry[] = state.commandSpecs.map((spec) => ({
    id: spec.id,
    title: spec.title,
    description: spec.description,
    layer: spec.scope.reach === "document" ? "document" : "global",
    binding: emptyToNull(overrides.get(keybindingKey(spec.id)) ?? spec.keybinding),
    declared: spec.keybinding,
    spec,
    run: null,
  }));
  const fromShell: CommandEntry[] = [...shell.values()]
    .filter((command) => withUnavailable || (command.available?.() ?? true))
    .map((command) => {
      // Chi lancia un comando del kernel ne dice il titolo e la frase: una
      // fonte sola, e il lanciatore non descrive in un modo ciò che la palette
      // descrive in un altro.
      const twin = command.mirrors ? state.commandSpecs.find((spec) => spec.id === command.mirrors) : undefined;
      return {
        id: command.id,
        title: twin?.title ?? t(command.title),
        description: twin?.description ?? t(typeof command.description === "function" ? command.description() : command.description),
        layer: command.layer,
        // La stessa riga dei comandi del kernel, e da questa voce lo è per davvero
        // (§16.3): l'accordo riconfigurato se c'è, il dichiarato se no.
        binding: emptyToNull(overrides.get(keybindingKey(command.id)) ?? SHELL_KEYS[command.id]),
        declared: SHELL_KEYS[command.id] ?? null,
        spec: null,
        run: command.run,
        ...(command.mirrors ? { mirrors: command.mirrors } : {}),
        ...(command.inFields ? { inFields: true as const } : {}),
        ...(command.inModals ? { inModals: true as const } : {}),
      };
    });
  return [...fromKernel, ...fromShell].sort(
    (left, right) => LAYER_ORDER[left.layer] - LAYER_ORDER[right.layer],
  );
}

/// I comandi come li elenca la palette: quelli di `allCommands`, meno i
/// comandi del kernel che un comando di shell disponibile presenta (`covers`).
/// Due «Nuova nota» nello stesso elenco sono due nomi per un gesto solo.
export function paletteCommands(): CommandEntry[] {
  const covered = new Set(
    [...shell.values()]
      .filter((command) => command.covers !== undefined && (command.available?.() ?? true))
      .map((command) => command.covers!),
  );
  return allCommands().filter((entry) => entry.spec === null || !covered.has(entry.id));
}

/// I comandi da mostrare in un elenco (la palette, il modo «Comandi» del
/// lanciatore): senza il comando di shell che lancia soltanto un comando del
/// kernel già in elenco, che sarebbe la stessa riga due volte. Senza il suo
/// gemello resta, ed è lui a dire che cosa manca.
export function listedCommands(entries: readonly CommandEntry[]): CommandEntry[] {
  const ids = new Set(entries.map((entry) => entry.id));
  return entries.filter((entry) => !entry.mirrors || !ids.has(entry.mirrors));
}

function emptyToNull(binding: string | null | undefined): string | null {
  const s = (binding ?? "").trim();
  return s === "" ? null : s;
}

/// I tasti premuti, come li descrive un evento della tastiera.
export interface KeyChord {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  /// Il tasto fisico (`KeyboardEvent.code`): serve solo a dare un nome ai
  /// tasti che la WebView passa come `Unidentified` (`namedKey`).
  code?: string;
}

// ---------------------------------------------------------------------------
// La sintassi di una scorciatoia
// ---------------------------------------------------------------------------
//
// **Un accordo, o più d'uno in sequenza** (§18.2), separati da uno spazio:
// `Mod-Shift-f` è un gesto solo, `Mod-k d` sono due tasti premuti uno dopo
// l'altro. `Mod` è Ctrl o Cmd, e i modificatori riconosciuti sono quattro —
// `Mod`, `Ctrl`, `Shift`, `Alt` — e nessun altro: un `Meta-k` scritto a mano
// nelle impostazioni non è un accordo che questa shell onora, e viene **detto**
// invece che ignorato (`rejectedChords`).
//
// `Ctrl` è Control anche sul Mac, dove `Mod` è Cmd: serve agli accordi che lì
// non possono stare su Cmd (`Cmd-Tab` è del sistema). Fuori dal Mac è lo stesso
// tasto di `Mod`, e i conflitti si cercano sulla forma **piegata**
// (`foldedChord`), dove `ctrl` diventa `mod`. La regola è
// `fub_abi::rules::keys`, e il mirror delle regole la tiene uguale.
//
// # Perché il primo tasto porta un modificatore e il secondo no
//
// È la regola che rende la sequenza eseguibile senza inventare una modalità, e
// le due metà si tengono. Il **primo** accordo deve portare un modificatore per
// la ragione di sempre: un comando che dichiarasse `f` ruberebbe una lettera a
// chi sta scrivendo una nota, e questa shell non ha modi, quindi un tasto nudo
// non ha un momento in cui è libero. Il **secondo** può essere nudo proprio
// perché il primo non lo era: `Mod-k` apre una modalità che dura quanto
// l'attesa, dichiarata (la barra di stato dice che è aperta) e con una via
// d'uscita (`Escape`, un tasto che non continua niente, o il tempo che scade).
// Dentro quella finestra la `d` non appartiene a nessuno, e nessuno gliela ruba.
//
// È il modello di VS Code, e la ragione per cui non è quello di vim (`g` poi
// `d`) è la stessa: `g` nudo è libero solo dove esiste una modalità normale, e
// qui non esiste. Accettare `g d` senza onorarlo sarebbe peggio che non
// accettarlo.

/// I modificatori che questa shell riconosce, e nessun altro.
const MODIFIERS = ["mod", "ctrl", "shift", "alt"] as const;

/// Un accordo solo: i modificatori e il tasto, già in forma confrontabile.
export interface Chord {
  /// Il tasto, minuscolo — come lo scrive `KeyboardEvent.key`.
  key: string;
  /// Ctrl o Cmd. Sono lo stesso modificatore per chi scrive un accordo, e due
  /// tasti diversi solo per chi ha comprato il computer.
  mod: boolean;
  /// Control anche sul Mac; fuori dal Mac è lo stesso tasto di `mod`.
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
}

/// `f1`…`f24`: i tasti che non scrivono, e che possono aprire una scorciatoia
/// anche nudi (F6 fra le zone della finestra).
const FUNCTION_KEY = /^f([1-9]|1\d|2[0-4])$/;

/// Una scorciatoia scomposta negli accordi che la compongono, o `null` se non è
/// una scorciatoia che questa shell sa premere.
///
/// `null` e non un accordo vuoto: chi la scrive deve poterlo **sapere**, e un
/// valore che si confonde con «nessuna scorciatoia» è esattamente il modo in cui
/// non lo saprebbe.
export function parseChords(binding: string | null | undefined): Chord[] | null {
  const text = (binding ?? "").trim();
  if (text === "") return null;
  const chords: Chord[] = [];
  for (const piece of text.split(/\s+/)) {
    // `Mod--` è il tasto meno: il separatore non può essere anche il tasto.
    const minus = piece === "-" || piece.endsWith("--");
    const parts = minus ? piece.slice(0, -2).split("-").filter(Boolean) : piece.split("-");
    const key = minus ? "-" : parts.pop();
    if (!key) return null;
    const mods = parts.map((p) => p.toLowerCase());
    // Un modificatore che non esiste non si ignora: `Meta-k` sarebbe letto come
    // `k` nudo — cioè un tasto che risponde mentre si scrive — e chi l'ha
    // scritto crederebbe di aver configurato Meta.
    if (mods.some((m) => !(MODIFIERS as readonly string[]).includes(m))) return null;
    if (new Set(mods).size !== mods.length) return null;
    // `Mod-Ctrl-k`: fuori dal Mac è Ctrl tenuto due volte, cioè `Mod-k`.
    if (mods.includes("mod") && mods.includes("ctrl")) return null;
    chords.push(sameKeyOnEveryLayout({
      key: key.toLowerCase(),
      mod: mods.includes("mod"),
      ctrl: mods.includes("ctrl"),
      shift: mods.includes("shift"),
      alt: mods.includes("alt"),
    }));
  }
  const first = chords[0]!;
  if (!first.mod && !first.ctrl && !first.shift && !first.alt && !FUNCTION_KEY.test(first.key)) return null;
  return chords;
}
/// Quante alternative può portare una scorciatoia.
///
/// Otto: abbastanza per coprire layout/tastiere diverse senza trasformare una
/// riga di impostazione in una lista. Oltre è un rifiuto esplicito, non un
/// troncamento silenzioso.
export const MAX_ALTERNATIVES = 8;

/// Il separatore fra alternative: `Mod-o || Mod-k o`.
///
/// Due barre verticali con spazi attorno nella forma che si legge; in lettura
/// gli spazi attorno sono tollerati (`Mod-o||Mod-k o` vale lo stesso). La barra
/// singola non esiste nella grammatica degli accordi, quindi non può apparire
/// dentro un'alternativa e lo split non è ambiguo.
export const ALTERNATIVE_SEP = " || ";

/// Le alternative di una scorciatoia, come testo, per chi le mostra.
///
/// Forma per la resa soltanto (chip multipli nella palette, conteggio nella
/// scheda scorciatoie): vuoti e spazi sono tollerati e le parti vuote si
/// scartano. La validità sta in `parseAlternatives`/`normalizeAlternatives`,
/// che invece rifiutano esplicitamente una parte vuota o troppe alternative.
export function splitAlternatives(binding: string | null | undefined): string[] {
  const text = (binding ?? "").trim();
  if (text === "") return [];
  return text
    .split(/\|\|/)
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

/// Una scorciatoia scomposta nelle sue alternative, o `null` se non è una
/// scorciatoia che questa shell sa premere.
///
/// Ogni alternativa usa esattamente `parseChords`: accordi, sequenze e la regola
/// del primo tasto con modificatore restano quelli. `null` copre tutti i modi
/// di non saperla premere — alternativa vuota, troppe alternative, alternativa
/// malformata — e chi la scrive lo sa da `rejectedChords` invece di scoprirlo
/// premendo. La stringa vuota (comando disabilitato) torna `null` come
/// `parseChords`: a distinguerla dall'errore è `binding === null` a valle.
export function parseAlternatives(binding: string | null | undefined): Chord[][] | null {
  const text = (binding ?? "").trim();
  if (text === "") return null;
  const raw = text.split(/\|\|/);
  if (raw.length > MAX_ALTERNATIVES) return null;
  const out: Chord[][] = [];
  for (const part of raw) {
    const trimmed = part.trim();
    if (trimmed === "") return null;
    const chords = parseChords(trimmed);
    if (!chords) return null;
    out.push(chords);
  }
  return out;
}

/// Tutta la scorciatoia in forma canonica, alternative comprese, o `null` se
/// non è una scorciatoia che questa shell onora.
///
/// La forma canonica di ogni alternativa è quella di `normalize` per un accordo
/// solo; i doppioni normalizzati si contraggono tenendo il primo, nell'ordine
/// in cui l'utente li ha scritti. Una stringa sola resta quella di prima, così
/// le righe esistenti non cambiano significato.
export function normalizeAlternatives(binding: string | null | undefined): string | null {
  const parsed = parseAlternatives(binding);
  if (!parsed) return null;
  const seen = new Set<string>();
  const canonical: string[] = [];
  for (const chords of parsed) {
    const key = chords.map(canonicalChord).join(" ");
    if (seen.has(key)) continue;
    seen.add(key);
    canonical.push(key);
  }
  return canonical.join(ALTERNATIVE_SEP);
}

function equalChords(a: Chord, b: Chord): boolean {
  return a.key === b.key && a.mod === b.mod && a.ctrl === b.ctrl && a.shift === b.shift && a.alt === b.alt;
}

/// L'accordo con `ctrl` letto come `mod`: com'è premuto fuori dal Mac.
function fold(a: Chord): Chord {
  return a.ctrl ? { ...a, mod: true, ctrl: false } : a;
}

/// L'accordo scritto com'è premuto su questa piattaforma: sul Mac `Ctrl` resta
/// Control, altrove è il tasto di `Mod`.
function onPlatform(a: Chord, platform: KeyboardPlatform): Chord {
  return platform === "mac" ? a : fold(a);
}

/** "Mod" is Command on macOS, Control elsewhere; never silently treat Super
 * as Control on Linux/Windows. "any" retains pure matcher compatibility. */
export type KeyboardPlatform = "mac" | "other" | "any";

export function keyboardPlatform(platform: string): KeyboardPlatform {
  return /Mac|iPhone|iPad|iPod/i.test(platform) ? "mac" : "other";
}

/// I tasti con nome che WebKitGTK può passare come `Unidentified`: Maiusc+Tab
/// arriva da GTK come `ISO_Left_Tab`, e la WebView lo dà con
/// `key === "Unidentified"` e `code === "Tab"`, Ctrl compreso — così
/// `Ctrl-Shift-Tab` non arrivava mai al suo comando (IMP-050; per la griglia
/// IMP-029, `editors/grid/shortcuts.ts`). Per questi il tasto fisico dice
/// quale è.
const NAMED_BY_CODE: Readonly<Record<string, string>> = {
  Tab: "tab",
  Enter: "enter",
  NumpadEnter: "enter",
  Escape: "escape",
};

/// Il nome del tasto premuto, minuscolo, con `Unidentified` riletto dal tasto
/// fisico quando è uno di quelli con nome.
function namedKey(e: KeyChord): string {
  if (e.key === "Unidentified" && e.code !== undefined) return NAMED_BY_CODE[e.code] ?? "unidentified";
  return e.key.toLowerCase();
}

function pressedChord(e: KeyChord, platform: KeyboardPlatform = "any"): Chord {
  return sameKeyOnEveryLayout({
    key: namedKey(e),
    mod: platform === "mac" ? e.metaKey : platform === "other" ? e.ctrlKey : e.ctrlKey || e.metaKey,
    ctrl: platform === "mac" && e.ctrlKey,
    shift: e.shiftKey,
    alt: e.altKey,
  });
}

/// `+` e `=` sono lo stesso tasto dello zoom: sulla tastiera americana `+` è
/// `Shift-=`, su quella italiana `=` è `Shift-0` e `+` ha un tasto suo.
function sameKeyOnEveryLayout(chord: Chord): Chord {
  return chord.key === "+" ? { ...chord, key: "=", shift: false } : chord;
}

/// Un accordo in forma canonica: modificatori in ordine alfabetico, minuscolo.
/// Serve a **confrontare**, e per questo non è la forma che si legge.
function canonicalChord(a: Chord): string {
  const mods: string[] = [];
  if (a.alt) mods.push("alt");
  if (a.ctrl) mods.push("ctrl");
  if (a.mod) mods.push("mod");
  if (a.shift) mods.push("shift");
  return [...mods, a.key].join("-");
}

/// Le chiavi dei conflitti: la forma canonica di ogni accordo piegato.
function foldedKey(chords: Chord[]): string {
  return chords.map((a) => canonicalChord(fold(a))).join(" ");
}

/// Un accordo com'è scritto da chi lo dichiara: modificatori nell'ordine in cui
/// si pronunciano, tasto in maiuscolo. Serve a **leggere**, e per questo non è
/// la forma che si confronta — la barra di stato dice `Mod-K`, non `mod-k`.
function write(a: Chord): string {
  const mods: string[] = [];
  if (a.mod) mods.push("Mod");
  if (a.ctrl) mods.push("Ctrl");
  if (a.shift) mods.push("Shift");
  if (a.alt) mods.push("Alt");
  return [...mods, a.key.length === 1 ? a.key.toUpperCase() : a.key].join("-");
}

/// Come si leggono i tasti con un nome: `pagedown` non è un tasto che si trova.
const KEY_NAMES: Record<string, string> = {
  arrowleft: "←",
  arrowright: "→",
  arrowup: "↑",
  arrowdown: "↓",
  pagedown: "PgDn",
  pageup: "PgUp",
  enter: "Enter",
  escape: "Esc",
  tab: "Tab",
  delete: "Del",
  backspace: "⌫",
  " ": "Space",
  space: "Space",
};

/// I tasti che una tastiera da Mac non ha: si premono con Fn e una freccia, e
/// si leggono così, o chi cerca PgDn non lo trova.
const MAC_KEY_NAMES: Record<string, string> = {
  pagedown: "Fn↓",
  pageup: "Fn↑",
  home: "Fn←",
  end: "Fn→",
};

/// Il nome che si legge di un tasto di `KeyboardEvent.key`, da solo: `←`,
/// `Esc`, `Enter`, `P`. Un tasto funzione si legge come è stampato, `F10`,
/// anche quando l'accordo lo scrive minuscolo.
export function keyName(key: string, platform: KeyboardPlatform = "any"): string {
  const lower = key.toLowerCase();
  if (platform === "mac" && MAC_KEY_NAMES[lower]) return MAC_KEY_NAMES[lower];
  return KEY_NAMES[lower] ?? (key.length === 1 || /^f\d{1,2}$/i.test(key) ? key.toUpperCase() : key);
}

/// Il nome che si legge di un modificatore da solo, tenuto mentre si fa
/// altro: `Mod` è Ctrl, o ⌘ su macOS, e `Ctrl` è ⌃ su macOS. `null` se `name`
/// non è un modificatore.
export function modifierName(
  name: string,
  platform: KeyboardPlatform = keyboardPlatform(globalThis.navigator?.platform ?? ""),
): string | null {
  const mac = platform === "mac";
  switch (name.trim().toLowerCase()) {
    case "mod":
      return mac ? "⌘" : "Ctrl";
    case "ctrl":
      return mac ? "⌃" : "Ctrl";
    case "alt":
      return mac ? "⌥" : "Alt";
    case "shift":
      return mac ? "⇧" : "Shift";
    default:
      return null;
  }
}

/// Una scorciatoia **come si preme**: `Mod-Shift-f` diventa `Ctrl+Shift+F`, o
/// `⌘⇧F` su macOS. È la forma da confrontare a vista con ciò che si scrive
/// (impostazioni, `aria-keyshortcuts` dei menu), mai la chiave di un
/// confronto; con più alternative si mostra la prima, e una scorciatoia che
/// non si sa leggere resta com'è scritta invece di sparire. Per mostrarla a
/// chi legge si passa da `readBinding`.
export function displayBinding(
  binding: string | null | undefined,
  platform: KeyboardPlatform = keyboardPlatform(globalThis.navigator?.platform ?? ""),
): string {
  const first = splitAlternatives(binding)[0];
  if (!first) return "";
  const held = modifierName(first, platform);
  if (held !== null) return held;
  const chords = parseChords(first);
  if (!chords) return first;
  const mac = platform === "mac";
  return chords
    .map((chord) => {
      const parts: string[] = [];
      if (chord.ctrl) parts.push(mac ? "⌃" : "Ctrl");
      if (chord.mod) parts.push(mac ? "⌘" : "Ctrl");
      if (chord.alt) parts.push(mac ? "⌥" : "Alt");
      if (chord.shift) parts.push(mac ? "⇧" : "Shift");
      parts.push(keyName(chord.key, platform));
      return parts.join(mac ? "" : "+");
    })
    .join(" ");
}

/// `displayBinding` nella forma che si legge, uguale in ogni posto che mostra
/// la scorciatoia (`ui/key-reading.ts`): «Ctrl O», «Ctrl Maiusc ↑».
export function readBinding(
  binding: string | null | undefined,
  platform: KeyboardPlatform = keyboardPlatform(globalThis.navigator?.platform ?? ""),
): string {
  return readKeys(displayBinding(binding, platform));
}

/// I nomi di `KeyboardEvent.key` che l'accordo scrive minuscoli.
const ARIA_KEYS: Record<string, string> = {
  arrowleft: "ArrowLeft",
  arrowright: "ArrowRight",
  arrowup: "ArrowUp",
  arrowdown: "ArrowDown",
  pagedown: "PageDown",
  pageup: "PageUp",
  " ": "Space",
};

/// La stessa scorciatoia nella forma di `aria-keyshortcuts`: modificatori e
/// tasti coi nomi di `KeyboardEvent`, non coi simboli che si leggono. Una
/// sequenza non ha una forma là dentro (lo spazio separa le alternative), e
/// allora non si dichiara.
export function ariaBinding(
  binding: string | null | undefined,
  platform: KeyboardPlatform = keyboardPlatform(globalThis.navigator?.platform ?? ""),
): string {
  const chords = parseChords(splitAlternatives(binding)[0]);
  if (!chords || chords.length !== 1) return "";
  const chord = chords[0]!;
  const parts: string[] = [];
  if (chord.ctrl || (chord.mod && platform !== "mac")) parts.push("Control");
  else if (chord.mod) parts.push("Meta");
  if (chord.alt) parts.push("Alt");
  if (chord.shift) parts.push("Shift");
  parts.push(ARIA_KEYS[chord.key] ?? chord.key.charAt(0).toUpperCase() + chord.key.slice(1));
  return parts.join("+");
}

/// Gli accordi che il sistema si prende prima che arrivino alla finestra, per
/// piattaforma. Una scorciatoia su uno di questi si salva lo stesso — su un
/// altro sistema può servire — ma si dice che qui non arriverà mai.
const RESERVED: Record<"mac" | "other", readonly string[]> = {
  mac: [
    "Mod-Tab", "Mod-Shift-Tab", "Mod-`", "Mod-Space", "Mod-h", "Mod-Alt-h", "Mod-m",
    "Mod-Alt-d", "Mod-Alt-Escape", "Mod-Shift-3", "Mod-Shift-4", "Mod-Shift-5",
    "Ctrl-Space", "Ctrl-ArrowLeft", "Ctrl-ArrowRight", "Ctrl-ArrowUp", "Ctrl-ArrowDown",
  ],
  other: [
    "Alt-Tab", "Alt-Shift-Tab", "Alt-F4", "Alt-Space", "Ctrl-Alt-Delete",
    "Ctrl-Alt-ArrowLeft", "Ctrl-Alt-ArrowRight", "Ctrl-Alt-t", "Ctrl-Alt-l",
  ],
};

/// Il primo accordo di `binding` che il sistema si prende su `platform`, come
/// è scritto nella tabella, o `null`. Con `any` guarda tutti e due i sistemi:
/// è la domanda di chi dichiara un tasto senza sapere dove lo premeranno.
export function reservedChord(binding: string | null | undefined, platform: KeyboardPlatform): string | null {
  const platforms = platform === "any" ? (["mac", "other"] as const) : [platform];
  for (const chords of parseAlternatives(binding) ?? []) {
    for (const where of platforms) {
      const first = onPlatform(chords[0]!, where);
      const hit = RESERVED[where].find((reserved) => {
        const taken = parseChords(reserved)?.[0];
        return taken !== undefined && equalChords(onPlatform(taken, where), first);
      });
      if (hit) return hit;
    }
  }
  return null;
}

/// Questa combinazione è l'accordo scritto?
///
/// Vale per una scorciatoia di **un accordo solo**: una sequenza non corrisponde
/// mai a un tasto premuto, perché per definizione ne vuole due, e chi la deve
/// riconoscere è `advance`.
export function matchesBinding(
  e: KeyChord, binding: string | null, platform: KeyboardPlatform = "any",
): boolean {
  if (platform === "other" && e.metaKey) return false;
  const alternatives = parseAlternatives(binding);
  return alternatives?.some((chords) =>
    chords.length === 1 && equalChords(onPlatform(chords[0]!, platform), pressedChord(e, platform))) ?? false;
}

/// Il comando il cui accordo efficace corrisponde, se ce n'è uno.
///
/// **Il primo**, e l'ordine è quello di `allCommands`: con un conflitto in piedi
/// qualcuno deve vincere, e vincere in modo prevedibile è meglio che non fare
/// niente — chi preme quei tasti vuole che succeda qualcosa. Che ci sia un
/// conflitto lo dice `conflicts`, una volta sola, invece che ogni volta che si
/// preme.
///
/// Guarda le sole scorciatoie di un accordo: la tastiera dell'app passa da
/// `advance`, che le comprende tutte. Questo resta perché è la domanda che fa chi
/// ha in mano un tasto e nessuno stato — la palette, un banco.
export function findByChord(entries: CommandEntry[], e: KeyChord): CommandEntry | undefined {
  return entries.find((entry) => matchesBinding(e, entry.binding));
}

// ---------------------------------------------------------------------------
// La sequenza, che è uno stato
// ---------------------------------------------------------------------------

/// Quanto dura l'attesa del tasto successivo, in millisecondi.
///
/// Due secondi. Deve stare **sopra** un gesto deliberato di due tasti (tre-
/// quattro decimi per chi ha le dita sulla tastiera) e **sotto** il tempo in cui
/// si distoglie lo sguardo: la cosa da evitare non è l'attesa breve, è
/// l'attesa che sopravvive al motivo per cui era cominciata, e che fa rispondere
/// il tasto dopo a un gesto che nessuno ricorda di aver iniziato.
///
/// VS Code aspetta per sempre, e se lo può permettere perché tiene un avviso
/// fisso in fondo alla finestra. Qui sotto c'è un **editor**: il tasto dopo è
/// testo di qualcuno, e fallire per scadenza è l'unico modo di fallire che non
/// tocca la nota.
export const WAIT_MS = 2000;

/// I tasti che da soli non sono un tasto premuto: `Shift` tenuto per fare una
/// maiuscola non deve annullare una sequenza in corso.
const MODIFIER_KEYS = new Set([
  "shift",
  "control",
  "alt",
  "meta",
  "altgraph",
  "capslock",
  "os",
  "dead",
]);

/// «Sto aspettando il tasto successivo»: gli accordi già premuti, e come si
/// scrivono per chi guarda la barra di stato.
export interface Waiting {
  pressed: Chord[];
  label: string;
}

/// Cosa fa la tastiera con questo tasto.
///
/// `passa` è l'unico esito che **non** consuma il tasto: tutti gli altri sono
/// gesti dell'app, e un gesto dell'app non finisce anche nella nota.
export type ResultKeys =
  | { type: "passa" }
  | { type: "esegue"; entry: CommandEntry }
  | { type: "attende"; waiting: Waiting }
  | { type: "annulla" };

/// Un tasto, dato ciò che si stava aspettando.
///
/// Pura, e l'attesa entra ed esce invece di stare qui dentro: lo stato di una
/// sequenza è una variabile di **chi guida la tastiera**, non un secondo
/// registro dei comandi — di registro ce n'è uno solo dalla 0077, e questa è una
/// funzione che lo legge.
///
/// # Chi vince fra un accordo e il prefisso di una sequenza
///
/// **L'accordo completo**, sempre, e in qualunque ordine stiano nel registro. Se
/// esistono `Mod-k` e `Mod-k d`, premere `Mod-k` esegue il primo e il secondo
/// diventa irraggiungibile. Le tre ragioni, in ordine di peso: un tasto che
/// funziona oggi non deve diventare più lento domani (la regola opposta —
/// aspettare per vedere se arriva la `d` — mette un ritardo di due secondi su
/// ogni pressione di `Mod-k`); la sequenza è l'ultima arrivata, e chi arriva
/// paga; e soprattutto la cosa si decide **guardando il registro fermo**, quindi
/// `shadowedPrefixes` la può dire all'avvio invece di lasciarla scoprire a chi
/// preme. Un conflitto che si annuncia è un conflitto che si va a sistemare
/// nelle impostazioni.
export function advance(
  entries: CommandEntry[],
  waiting: Waiting | null,
  e: KeyChord,
  platform: KeyboardPlatform = "any",
): ResultKeys {
  const key = namedKey(e);
  if (MODIFIER_KEYS.has(key)) return { type: "passa" };
  if (waiting && key === "escape") return { type: "annulla" };
  if (platform === "other" && e.metaKey) {
    return waiting ? { type: "annulla" } : { type: "passa" };
  }

  const pressedKey = pressedChord(e, platform);
  const step = waiting ? waiting.pressed.length : 0;
  let longest: Chord[] | null = null;

  for (const entry of entries) {
    for (const written of parseAlternatives(entry.binding) ?? []) {
      const chords = written.map((a) => onPlatform(a, platform));
      if (chords.length <= step) continue;
      if (waiting && !waiting.pressed.every((a, i) => equalChords(a, chords[i]!))) continue;
      if (!equalChords(chords[step]!, pressedKey)) continue;
      if (chords.length === step + 1) return { type: "esegue", entry };
      longest ??= chords;
    }
  }

  if (longest) {
    const pressed = [...(waiting?.pressed ?? []), pressedKey];
    return { type: "attende", waiting: { pressed, label: pressed.map(write).join(" ") } };
  }
  return waiting ? { type: "annulla" } : { type: "passa" };
}

/// Due o più comandi sullo stesso accordo, raggruppati.
///
/// È l'unica cosa di questa voce che senza pensarci non verrebbe gratis: la
/// palette mostra l'accordo di ognuno, ma nessuno guarda venti righe per
/// scoprire che due dicono `Mod-g`. Il confronto è sull'accordo **normalizzato**
/// — i modificatori ordinati e minuscoli — o `Shift-Mod-g` e `Mod-Shift-g`
/// sarebbero due accordi diversi per la tastiera e uguali per le dita. Ed è
/// sulla forma piegata: `Ctrl-Tab` e `Mod-Tab` sono lo stesso gesto fuori dal
/// Mac.
export function conflicts(entries: CommandEntry[]): CommandEntry[][] {
  const byChord = new Map<string, Map<string, CommandEntry>>();
  for (const entry of entries) {
    for (const chords of parseAlternatives(entry.binding) ?? []) {
      const key = foldedKey(chords);
      const group = byChord.get(key) ?? new Map<string, CommandEntry>();
      group.set(entry.id, entry);
      byChord.set(key, group);
    }
  }
  return [...byChord.values()].map((group) => [...group.values()]).filter((group) => group.length > 1);
}

/// Una scorciatoia in forma canonica: gli accordi in ordine, i modificatori in
/// ordine, tutto minuscolo. `null` se non è una scorciatoia che questa shell
/// onora — nessun modificatore sul primo tasto, un modificatore che non esiste,
/// un accordo senza tasto.
export function normalize(binding: string): string | null {
  const chords = parseChords(binding);
  return chords ? chords.map(canonicalChord).join(" ") : null;
}

/// La stessa forma canonica con `ctrl` letto come `mod`: la chiave con cui si
/// cercano i conflitti. È `fub_abi::rules::keys::folded`.
export function foldedChord(binding: string): string | null {
  const chords = parseChords(binding);
  return chords ? foldedKey(chords) : null;
}

/// Le scorciatoie rese **irraggiungibili** perché un'altra è un loro prefisso.
///
/// È il conflitto che nasce con le sequenze e che `conflicts` non può vedere:
/// `Mod-k` e `Mod-k d` non sono lo stesso accordo, sono uno l'inizio dell'altro,
/// e per la regola di `advance` il short vince e il lungo non si preme mai. Detto
/// all'avvio insieme agli altri, è una riga da sistemare nelle impostazioni;
/// scoperto premendo, sarebbe una tastiera che qualche volta non risponde.
export function shadowedPrefixes(
  entries: CommandEntry[],
): { short: CommandEntry; long: CommandEntry[] }[] {
  const read = entries.flatMap((entry) =>
    (parseAlternatives(entry.binding) ?? []).map((chords) => ({ entry, chords })));
  const result: { short: CommandEntry; long: CommandEntry[] }[] = [];
  for (const short of read) {
    const long = read
      .filter((candidate) =>
        candidate.entry.id !== short.entry.id &&
        candidate.chords.length > short.chords.length &&
        short.chords.every((a, i) => equalChords(fold(a), fold(candidate.chords[i]!))))
      .map((candidate) => candidate.entry);
    if (long.length > 0) result.push({ short: short.entry, long });
  }
  return result;
}

/// Gli accordi che questa shell **non sa premere**, con chi li ha scritti.
///
/// Esistono perché una scorciatoia è un'impostazione, cioè una stringa che
/// l'utente scrive a mano, e `Meta-k` o `d` sono i due modi più facili di
/// sbagliarla. Prima di questa voce finivano in un `continue` dentro il conteggio
/// dei conflitti: non erano un conflitto — vero — ma non erano nemmeno una
/// scorciatoia, e nessuno lo diceva. Un valore scritto e ignorato in silenzio è
/// peggio di un valore rifiutato.
export type KeybindingValidation =
  | { readonly valid: true; readonly normalized: string | null }
  | { readonly valid: false; readonly reason: "empty-alternative" | "too-many" | "invalid-chord" | "duplicate" };

export function validateKeybinding(binding: string): KeybindingValidation {
  if (binding.trim() === "") return { valid: true, normalized: null };
  const parts = binding.split(/\|\|/).map((part) => part.trim());
  if (parts.length > MAX_ALTERNATIVES) return { valid: false, reason: "too-many" };
  if (parts.some((part) => part.length === 0)) return { valid: false, reason: "empty-alternative" };
  const normalized: string[] = [];
  for (const part of parts) {
    const chord = normalize(part);
    if (chord === null) return { valid: false, reason: "invalid-chord" };
    if (normalized.includes(chord)) return { valid: false, reason: "duplicate" };
    normalized.push(chord);
  }
  return { valid: true, normalized: normalized.join(ALTERNATIVE_SEP) };
}

export function rejectedChords(entries: CommandEntry[]): CommandEntry[] {
  // Un testo vuoto non è un accordo scritto male ma nessun accordo, come dice
  // `validateKeybinding`: rifiutarlo diceva «non valida» a ogni comando senza
  // scorciatoia (IMP-140).
  return entries.filter((e) =>
    e.binding !== null && e.binding.trim() !== "" && normalizeAlternatives(e.binding) === null);
}

export type KeybindingIssue =
  | { readonly type: "collision"; readonly chord: string; readonly commands: readonly CommandEntry[] }
  | { readonly type: "shadowed"; readonly chord: string; readonly short: CommandEntry; readonly long: readonly CommandEntry[] }
  | { readonly type: "invalid"; readonly binding: string; readonly command: CommandEntry };

/** Typed data for the shortcuts panel: filter without parsing localized prose. */
export function keybindingIssues(entries: CommandEntry[], filter = ""): KeybindingIssue[] {
  const visible = entries.filter((entry) =>
    `${entry.id} ${entry.title} ${entry.binding ?? ""}`.toLocaleLowerCase()
      .includes(filter.toLocaleLowerCase()));
  const byChord = new Map<string, CommandEntry[]>();
  for (const entry of entries) {
    for (const chords of parseAlternatives(entry.binding) ?? []) {
      const chord = foldedKey(chords);
      const group = byChord.get(chord) ?? [];
      if (!group.some((item) => item.id === entry.id)) group.push(entry);
      byChord.set(chord, group);
    }
  }
  const shown = new Set(visible.map((entry) => entry.id));
  return [
    ...[...byChord].filter(([, group]) => group.length > 1 &&
      group.some((entry) => shown.has(entry.id)))
      .map(([chord, commands]): KeybindingIssue => ({ type: "collision", chord, commands })),
    ...shadowedPrefixes(entries).filter(({ short, long }) =>
      shown.has(short.id) || long.some((entry) => shown.has(entry.id)))
      .map(({ short, long }): KeybindingIssue => ({
        type: "shadowed", chord: short.binding ?? "", short, long,
      })),
    ...rejectedChords(visible).map((command): KeybindingIssue => ({
      type: "invalid", binding: command.binding ?? "", command,
    })),
  ];
}
/// Tutto ciò che non torna negli accordi, in una frase, o `null` se torna tutto.
///
/// Le tre cose si dicono insieme perché chiedono la stessa cosa a chi legge —
/// aprire le impostazioni e cambiare una riga — e perché sono tre modi di avere
/// un comando che non risponde: due che se lo contendono, uno coperto dal
/// proprio prefisso, uno scritto in un modo che non si può premere. Ognuna
/// **nomina i comandi**: «hai due comandi sullo stesso tasto» manda a cercare
/// quali.
export function conflictMessage(entries: CommandEntry[]): string | null {
  const phrases: string[] = [];
  for (const g of conflicts(entries)) {
    phrases.push(
      t("commands.conflict", {
        chord: g[0]!.binding ?? "",
        commands: g.map((e) => e.title).join(", "),
      }),
    );
  }
  for (const { short, long } of shadowedPrefixes(entries)) {
    phrases.push(
      t("commands.shadowed", {
        chord: short.binding ?? "",
        command: short.title,
        commands: long.map((e) => `${e.title} («${e.binding}»)`).join(", "),
      }),
    );
  }
  for (const entry of rejectedChords(entries)) {
    phrases.push(t("commands.rejected", { chord: entry.binding ?? "", command: entry.title }));
  }
  return phrases.length === 0 ? null : phrases.join(" ");
}
