// Il catalogo dei comandi della lavagna (R2 di `lavagna.md`, «Ogni funzione è
// un comando»): ogni cosa che la tela sa fare entra qui una volta, con un id
// stabile, il nome, il posto da cui viene e i suoi tasti. Lo leggono il menu
// del tasto destro, i tasti della tela e la ricerca dei comandi (Ctrl+/); la
// colonna, la riga delle opzioni e il menu radiale lo leggeranno allo stesso
// modo.
//
// Qui stanno i **dati** (`CANVAS_COMMANDS`) e le regole dei tasti; che cosa fa
// un comando lo dice la tela, che sola ne conosce lo stato
// (`buildCanvasCommands`). Un id comincia con `canvas.` ed è un dato stabile:
// lo ricordano i recenti e lo leggeranno le Impostazioni › Tasti.
//
// I tasti sono quelli della tabella «Tasti» di `lavagna.md` dove fanno la
// stessa cosa (gli stessi del disegno, ADR 0223); quelli che la tela usava già
// in un altro modo restano com'erano, e `docs/reference/canvas-cards.md` lo
// dice. Per adesso i tasti della lavagna non si cambiano, come quelli del
// disegno.

import type { Key } from "../../../i18n/strings";
import { keyName, keyboardPlatform, modifierName, parseChords, type KeyboardPlatform } from "../../../ui/commands";
import { DIGIT_CODES, isSign } from "../../../ui/key-place";
import { CANVAS_COLOR_CHOICES, colorCommandLabel, type CanvasColorChoice } from "../colors";
import { TEXT_ALIGNS, TEXT_SIZES } from "../text-style";
import type { CanvasIntentOp } from "../wasm/core";

/// Quando un comando vale: sempre, con uno strumento, con una selezione.
export type CanvasCommandContext = "always" | "tool" | "selection";

/// Gli argomenti di un comando: dove (il punto della finestra del tasto
/// destro) e su quale collegamento. Senza, il comando vale per la selezione e
/// per il centro della vista.
export interface CanvasCommandArgs {
  readonly at?: { readonly x: number; readonly y: number };
  readonly edge?: string;
}

/// Ciò che serve alla forma in codice di un comando (T23): dove e su quale
/// collegamento, come per `run`, e `value`, ciò che il comando chiede prima
/// di scrivere (il file scelto nel selettore, il colore di «Altro…», il
/// percorso della nota appena nata, il testo letto o scritto nel campo).
export interface CanvasOpInput extends CanvasCommandArgs {
  readonly value?: string;
}

/// Le operazioni d'intento di un comando che scrive, adesso: la stessa forma
/// che scrive `canvas.apply`. `null` se adesso non scrive niente (la scelta
/// è vuota, o manca `value`).
export type CanvasCommandOp = (input?: CanvasOpInput) => readonly CanvasIntentOp[] | null;

/// Un comando della lavagna, com'è adesso.
export interface CanvasCommand {
  /// Comincia con `canvas.`; stabile finché il comando c'è.
  readonly id: string;
  readonly label: string;
  /// Da dove viene: «Lavagna › Vista».
  readonly path: string;
  /// I tasti, nella sintassi delle scorciatoie (`Mod-z`, `Shift-1`, `Delete`);
  /// il primo è quello che si mostra.
  readonly keys: readonly string[];
  readonly context: CanvasCommandContext;
  /// I tasti valgono solo col fuoco sulla lavagna o su una scheda, non su un
  /// pulsante della tela (Invio).
  readonly boardKeys: boolean;
  /// Cancella qualcosa: il menu lo scrive in rosso.
  readonly danger: boolean;
  /// Perché adesso non si può, o `null` se si può.
  disabled(): string | null;
  /// Le sue operazioni, se scrive il file: `run` le compila col nucleo e le
  /// scrive in un passo d'annulla, dopo aver chiesto `value` se serve.
  readonly op?: CanvasCommandOp;
  run(args?: CanvasCommandArgs): void;
}

/// Il gruppo di un comando, come nella tabella «Tasti».
type Group = "tools" | "create" | "selection" | "color" | "text" | "arrange" | "view" | "find" | "always";

/// I dati di un comando: tutto tranne lo stato.
export interface CanvasCommandSpec {
  readonly id: string;
  readonly label: Key;
  readonly group: Group;
  readonly keys: readonly string[];
  readonly context: CanvasCommandContext;
  readonly boardKeys?: boolean;
  readonly danger?: boolean;
}

/// Il nome del gruppo, che fa da posto.
export const CANVAS_COMMAND_GROUPS: Readonly<Record<Group, Key>> = {
  tools: "canvas.commands.group.tools",
  create: "canvas.commands.group.create",
  selection: "canvas.commands.group.selection",
  color: "canvas_menu.color",
  text: "canvas.commands.group.text",
  arrange: "canvas.commands.group.arrange",
  view: "canvas.commands.group.view",
  find: "canvas.commands.group.find",
  always: "canvas.commands.group.always",
};

/// I colori delle schede e dei fili, nell'ordine del menu: la lista di
/// `colors.ts` (nessuno, i sei di JSON Canvas, i nove delle note, «Altro…»).
export const CANVAS_COLORS = CANVAS_COLOR_CHOICES;
export type CanvasColorId = CanvasColorChoice;

/// I lati e i modi di allineare, nell'ordine del menu.
export const CANVAS_ALIGN = ["left", "center", "right", "top", "middle", "bottom"] as const;
export type CanvasAlign = (typeof CANVAS_ALIGN)[number];

/// Le disposizioni di «Disponi», nell'ordine del menu: i `kind` di `layout`.
export const CANVAS_LAYOUTS = ["grid", "row", "column", "tree"] as const;
export type CanvasLayout = (typeof CANVAS_LAYOUTS)[number];

/// Le quattro direzioni delle frecce.
export const CANVAS_NUDGE = ["left", "right", "up", "down"] as const;
export type CanvasNudge = (typeof CANVAS_NUDGE)[number];

/// Le punte dei fili che lo strumento Collega tira (T50): nessuna, una
/// all'inizio, una alla fine (quella di serie, come JSON Canvas).
export const CANVAS_TIPS = ["none", "start", "end"] as const;
export type CanvasTip = (typeof CANVAS_TIPS)[number];

/// Gli strumenti della colonna (T49), nell'ordine della colonna di serie; il
/// lazo (Q, T86) sta nella tendina della Selezione.
export const CANVAS_TOOL_IDS = ["select", "lasso", "hand", "pen", "highlighter", "eraser", "text", "connect"] as const;
export type CanvasToolId = (typeof CANVAS_TOOL_IDS)[number];

/// Il tasto di ogni strumento, come nella tabella «Tasti» (gli stessi del
/// disegno). D tenuto non è uno strumento: presta la penna (N4).
export const CANVAS_TOOL_KEYS: Readonly<Record<CanvasToolId, string>> = {
  select: "v",
  lasso: "q",
  hand: "h",
  pen: "p",
  highlighter: "Shift-p",
  eraser: "e",
  text: "t",
  connect: "c",
};

/// L'id del comando che sceglie lo strumento `tool`.
export function toolCommandId(tool: CanvasToolId): string {
  return `canvas.tool.${tool}`;
}

/// Lo strumento che il comando `id` sceglie, o `null` se non ne sceglie uno.
export function toolOfCommand(id: string): CanvasToolId | null {
  const tool = id.startsWith("canvas.tool.") ? id.slice("canvas.tool.".length) : "";
  return (CANVAS_TOOL_IDS as readonly string[]).includes(tool) ? (tool as CanvasToolId) : null;
}

const ARROW: Readonly<Record<CanvasNudge, string>> = { left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown" };

/// Il catalogo: tutti i comandi della lavagna, nell'ordine in cui la ricerca
/// li mostra senza una parola.
export const CANVAS_COMMANDS: readonly CanvasCommandSpec[] = [
  { id: "canvas.undo", label: "canvas.commands.undo", group: "always", keys: ["Mod-z"], context: "always" },
  { id: "canvas.redo", label: "canvas.commands.redo", group: "always", keys: ["Mod-Shift-z", "Mod-y"], context: "always" },
  { id: "canvas.commands", label: "canvas.commands.open", group: "find", keys: ["Mod-/"], context: "always" },
  ...CANVAS_TOOL_IDS.map((tool): CanvasCommandSpec => ({
    id: toolCommandId(tool), label: `canvas.tool.${tool}`, group: "tools", keys: [CANVAS_TOOL_KEYS[tool]], context: "always",
  })),
  // Esc toglie la scelta; senza scelta torna alla Selezione (la tabella «Tasti»).
  { id: "canvas.escape", label: "canvas.commands.escape", group: "selection", keys: ["Escape"], context: "always" },
  { id: "canvas.add.text", label: "canvas.add_text", group: "create", keys: [], context: "always" },
  { id: "canvas.add.file", label: "canvas.add_file", group: "create", keys: [], context: "always" },
  { id: "canvas.add.link", label: "canvas.add_link", group: "create", keys: [], context: "always" },
  { id: "canvas.add.group", label: "canvas.add_group", group: "create", keys: [], context: "always" },
  { id: "canvas.duplicate", label: "canvas.duplicate", group: "create", keys: ["Mod-d"], context: "selection" },
  { id: "canvas.select_all", label: "canvas.commands.select_all", group: "selection", keys: ["Mod-a"], context: "always" },
  { id: "canvas.enter", label: "canvas.commands.enter", group: "selection", keys: ["Enter"], context: "selection", boardKeys: true },
  // F2 scrive nella scheda scelta: il testo, o il nome di un gruppo (UX-716),
  // come F2 rinomina nell'albero delle note.
  { id: "canvas.edit", label: "canvas_menu.edit", group: "selection", keys: ["F2"], context: "selection", boardKeys: true },
  // Ctrl+Invio apre il file della scheda scelta nel suo editor (UX-718), come
  // Ctrl+clic su «Apri» lo apre a lato.
  { id: "canvas.open", label: "canvas_menu.open", group: "selection", keys: ["Mod-Enter"], context: "selection", boardKeys: true },
  { id: "canvas.open_url", label: "canvas.open_url", group: "selection", keys: [], context: "selection" },
  // Il menu della scheda (T17): Apri a lato, il visore delle immagini,
  // l'anteprima di una pagina web, Collega… da una scheda. Collega… non ha un
  // tasto suo: C con una scheda scelta lo fa dallo strumento (un tasto solo).
  { id: "canvas.open_beside", label: "canvas_menu.open_beside", group: "selection", keys: [], context: "selection" },
  // «Apri a lato per questo» (T45): il file della scheda attiva accanto, allo
  // stesso punto (la cella, la sezione, la pagina); il nome dice il punto.
  { id: "canvas.open_beside_here", label: "canvas.open_beside_here", group: "selection", keys: [], context: "selection" },
  { id: "canvas.open_viewer", label: "canvas_menu.open_viewer", group: "selection", keys: [], context: "selection" },
  { id: "canvas.web_preview", label: "canvas.card.show_preview", group: "selection", keys: [], context: "selection" },
  { id: "canvas.connect", label: "canvas_menu.connect", group: "selection", keys: [], context: "selection" },
  // Una scheda per pagina di un PDF (T72): nasce qualcosa, quindi «Creare».
  { id: "canvas.spread_pages", label: "canvas_menu.spread_pages", group: "create", keys: [], context: "selection" },
  // «Parti…» (T74): il selettore delle sezioni di una scheda di nota, da
  // riaprire quando si vuole; si apre da sé al rilascio.
  { id: "canvas.parts", label: "canvas.parts", group: "selection", keys: [], context: "selection" },
  // «Mostra tutto il file» (T75): la scheda-estratto torna il file intero,
  // in un commit; nel menu della scheda sotto «Parti…».
  { id: "canvas.whole_file", label: "canvas.excerpt.whole", group: "selection", keys: [], context: "selection" },
  // «Ritaglia e ruota» (T78): la zona di una scheda d'immagine, scritta in
  // `fub:parts`; il file dell'immagine non si tocca.
  { id: "canvas.crop", label: "canvas.crop", group: "selection", keys: [], context: "selection" },
  // Convertire (T70): il testo di una scheda in una nota nuova, il testo di
  // una nota in una scheda accanto, un altro file al posto di quello di una
  // scheda. La scheda convertita tiene id, posto, fili e inchiostro.
  { id: "canvas.extract_note", label: "canvas.extract_note", group: "create", keys: [], context: "selection" },
  { id: "canvas.copy_note_text", label: "canvas.copy_note_text", group: "create", keys: [], context: "selection" },
  { id: "canvas.replace_file", label: "canvas.replace_file", group: "selection", keys: [], context: "selection" },
  ...CANVAS_NUDGE.map((way): CanvasCommandSpec => ({
    id: `canvas.nudge.${way}`, label: `canvas.commands.nudge.${way}`, group: "selection", keys: [ARROW[way]], context: "selection",
  })),
  ...CANVAS_NUDGE.map((way): CanvasCommandSpec => ({
    id: `canvas.nudge.${way}.far`, label: `canvas.commands.nudge.${way}.far`, group: "selection", keys: [`Shift-${ARROW[way]}`], context: "selection",
  })),
  // Di 1 con Alt+Maiusc (A-23, T61); Alt da solo va alla scheda vicina. Solo
  // sulla lavagna: in un campo Alt+Maiusc+frecce sceglie il testo.
  ...CANVAS_NUDGE.map((way): CanvasCommandSpec => ({
    id: `canvas.nudge.${way}.fine`, label: `canvas.commands.nudge.${way}.fine`, group: "selection", keys: [`Alt-Shift-${ARROW[way]}`], context: "selection",
    boardKeys: true,
  })),
  { id: "canvas.edge.reverse", label: "canvas_menu.reverse", group: "selection", keys: [], context: "selection" },
  // Toglie le schede dalla lavagna, mai i loro file (T17).
  { id: "canvas.delete", label: "canvas.card.remove", group: "selection", keys: ["Delete", "Backspace"], context: "selection", danger: true },
  // Manda nel cestino anche il file: mai da un tasto (`lavagna.md`).
  { id: "canvas.trash_file", label: "canvas_menu.trash_file", group: "selection", keys: [], context: "selection", danger: true },
  ...CANVAS_COLORS.map((color): CanvasCommandSpec => ({
    id: `canvas.color.${color}`, label: colorCommandLabel(color), group: "color", keys: [], context: "selection",
  })),
  // Raggruppa (T51): un gruppo attorno alle schede scelte, come Ctrl+G del disegno.
  { id: "canvas.group", label: "canvas.commands.make_group", group: "arrange", keys: ["Mod-g"], context: "selection" },
  { id: "canvas.bring_front", label: "canvas.bring_front", group: "arrange", keys: ["Mod-]"], context: "selection" },
  { id: "canvas.send_back", label: "canvas.send_back", group: "arrange", keys: ["Mod-["], context: "selection" },
  ...CANVAS_ALIGN.map((axis): CanvasCommandSpec => ({
    id: `canvas.align.${axis}`, label: `canvas.align_${axis}`, group: "arrange", keys: [], context: "selection",
  })),
  { id: "canvas.distribute_x", label: "canvas.distribute_x", group: "arrange", keys: [], context: "selection" },
  { id: "canvas.distribute_y", label: "canvas.distribute_y", group: "arrange", keys: [], context: "selection" },
  // «Disponi» (LIC T25): l'operazione `layout` sulle schede scelte o, senza
  // scelta, su tutte quelle fuori dai gruppi.
  ...CANVAS_LAYOUTS.map((kind): CanvasCommandSpec => ({
    id: `canvas.layout.${kind}`, label: `canvas.layout.${kind}`, group: "arrange", keys: [], context: "always",
  })),
  // La lavagna come codice (LIC T25): la scelta, o tutta la lavagna, negli
  // appunti come lista di operazioni; e una lista dagli appunti, controllata
  // e confermata, in un passo d'annulla.
  { id: "canvas.copy_code", label: "canvas.copy_code", group: "always", keys: [], context: "always" },
  { id: "canvas.paste_code", label: "canvas.paste_code", group: "always", keys: [], context: "always" },
  { id: "canvas.fit", label: "canvas.fit", group: "view", keys: ["Shift-1", "Mod-0"], context: "always" },
  { id: "canvas.fit_selection", label: "canvas.fit_selection", group: "view", keys: ["Shift-2"], context: "selection" },
  { id: "canvas.zoom_in", label: "canvas.zoom_in", group: "view", keys: ["+", "Mod-=", "Mod-+"], context: "always" },
  { id: "canvas.zoom_out", label: "canvas.zoom_out", group: "view", keys: ["-", "Mod--"], context: "always" },
  { id: "canvas.zoom_reset", label: "canvas.zoom_reset", group: "view", keys: ["0"], context: "always" },
  // La griglia di questa lavagna (T71): Ctrl+' la mostra o la nasconde, come nel disegno.
  { id: "canvas.grid_toggle", label: "canvas.grid_toggle", group: "view", keys: ["Mod-'"], context: "always" },
  // Il navigatore (T55): la tela dà solo la voce che serve adesso.
  { id: "canvas.navigator.hide", label: "canvas.navigator.hide", group: "view", keys: [], context: "always" },
  { id: "canvas.navigator.show", label: "canvas.navigator.show", group: "view", keys: [], context: "always" },
  // Senza interfaccia (T65): Ctrl+. nasconde la testata, la colonna, la barra
  // della selezione e il navigatore, e li riporta; come nel disegno.
  { id: "canvas.bare", label: "canvas.bare", group: "view", keys: ["Mod-."], context: "always" },
  // Il menu radiale (T63): dal menu del tasto destro (Maiusc+F10) e dalla
  // ricerca; il tasto laterale della penna e il tocco lungo lo aprono dove sono.
  { id: "canvas.radial", label: "canvas.radial", group: "tools", keys: [], context: "always" },
  // «Il dito scrive» (T64): l'interruttore in fondo alla colonna, anche da
  // Ctrl+/. È di questo computer, e vale anche in sola lettura.
  { id: "canvas.finger_writes", label: "canvas.finger", group: "tools", keys: [], context: "always" },
  // «Righello» (T87), l'altro interruttore in fondo alla colonna.
  { id: "canvas.ruler", label: "canvas.ruler", group: "tools", keys: [], context: "always" },
  // «Cerca nella lavagna» (T60): il suo tasto, Ctrl+F, è dello Scrittoio.
  { id: "canvas.find", label: "canvas.find", group: "view", keys: [], context: "always" },
  // La riga delle opzioni (T50): i menu che apre e le punte di Collega.
  { id: "canvas.pen_menu", label: "canvas.options.pen_menu", group: "tools", keys: [], context: "always" },
  { id: "canvas.color_menu", label: "canvas.options.color_menu", group: "color", keys: [], context: "selection" },
  { id: "canvas.align_menu", label: "canvas.options.align_menu", group: "arrange", keys: [], context: "selection" },
  ...CANVAS_TIPS.map((tip): CanvasCommandSpec => ({
    id: `canvas.tips.${tip}`, label: `canvas.options.tips.${tip}`, group: "tools", keys: [], context: "tool",
  })),
  // La misura e l'allineamento del testo (T92, `fub:text`): sulle schede di
  // testo scelte e sulle prossime dello strumento Testo.
  ...TEXT_SIZES.map((size): CanvasCommandSpec => ({
    id: `canvas.text_size.${size}`, label: `canvas.options.text_size.${size}`, group: "text", keys: [], context: "selection",
  })),
  ...TEXT_ALIGNS.map((align): CanvasCommandSpec => ({
    id: `canvas.text_align.${align}`, label: `canvas.options.text_align.${align}`, group: "text", keys: [], context: "selection",
  })),
];

/// I tasti dello Scrittoio che la lavagna prende, col fuoco su di sé, per
/// dichiarazione (ADR 0223): lo zoom della tela al posto di quello della
/// finestra, com'era già prima del catalogo.
export const CANVAS_DECLARED_SHELL_KEYS: readonly string[] = ["Mod-=", "Mod--", "Mod-0"];

/// Che cosa fa un comando: lo dà la tela.
export interface CanvasCommandBehaviour {
  /// Il nome di adesso, quando dice qualcosa che il catalogo non sa («Apri a
  /// lato su B3», T45); `null` o assente: il nome del catalogo.
  label?(): string | null;
  disabled(): string | null;
  /// Le operazioni d'intento, per un comando che scrive il file (T23).
  op?: CanvasCommandOp;
  run(args?: CanvasCommandArgs): void;
}

/// I comandi di adesso: i dati del catalogo col comportamento della tela e i
/// nomi nella lingua di adesso. Un comando senza comportamento non c'è.
export function buildCanvasCommands(
  behaviour: (id: string) => CanvasCommandBehaviour | null,
  text: (key: Key) => string,
): CanvasCommand[] {
  const root = text("canvas.surface");
  const found: CanvasCommand[] = [];
  for (const spec of CANVAS_COMMANDS) {
    const does = behaviour(spec.id);
    if (does === null) continue;
    found.push({
      id: spec.id,
      label: does.label?.() ?? text(spec.label),
      path: `${root} › ${text(CANVAS_COMMAND_GROUPS[spec.group])}`,
      keys: spec.keys,
      context: spec.context,
      boardKeys: spec.boardKeys === true,
      danger: spec.danger === true,
      disabled: () => does.disabled(),
      ...(does.op ? { op: does.op } : {}),
      run: (args) => does.run(args),
    });
  }
  return found;
}

// --- i tasti ---------------------------------------------------------------

/// Un tasto della lavagna, scomposto. Diversamente dalle scorciatoie della
/// shell un tasto può essere nudo (`Delete`, `+`): vale solo fuori dalla
/// scrittura.
export interface CanvasKey {
  /// Il tasto, minuscolo, come lo scrive `KeyboardEvent.key`.
  readonly key: string;
  /// Ctrl, o Cmd sul Mac.
  readonly mod: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
}

/// Il tasto `binding`, o `null` se non si legge. `Mod--` è Ctrl col meno, `-`
/// il meno da solo.
export function parseCanvasKey(binding: string): CanvasKey | null {
  const text = binding.trim();
  if (text === "" || /\s/.test(text)) return null;
  const minus = text === "-" || text.endsWith("--");
  const parts = minus ? text.slice(0, -2).split("-").filter(Boolean) : text.split("-");
  const key = minus ? "-" : parts.pop();
  if (!key) return null;
  const mods = parts.map((part) => part.toLowerCase());
  if (mods.some((mod) => mod !== "mod" && mod !== "shift" && mod !== "alt")) return null;
  if (new Set(mods).size !== mods.length) return null;
  return { key: key.toLowerCase(), mod: mods.includes("mod"), shift: mods.includes("shift"), alt: mods.includes("alt") };
}

/// Un tasto senza Ctrl né Alt: scrive, e mentre si scrive non vale.
export function writesText(key: CanvasKey): boolean {
  return !key.mod && !key.alt;
}

/// I tasti dove la tastiera li ha, per chi non li scrive con quel tasto: sulla
/// tastiera italiana le quadre sono «è» e «+», la barra è Maiusc+7, e con
/// Maiusc le cifre scrivono un segno.
const KEY_CODES: Readonly<Record<string, string>> = {
  "[": "BracketLeft",
  "]": "BracketRight",
  "/": "Slash",
  ...DIGIT_CODES,
};

/// I tasti premuti, come li dice un evento della tastiera.
export interface CanvasKeyPress {
  readonly key: string;
  readonly code?: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/// Il tasto premuto è `binding`? Ctrl e Cmd valgono tutti e due per `Mod`.
/// Un segno che non è una lettera né una cifra (`+`, `/`) si scrive con o
/// senza Maiusc secondo la tastiera, e allora Maiusc non conta. Con `byPlace`
/// una cifra o un segno si riconosce anche dal posto del tasto (`code`):
/// serve dove il tasto scrive altro (Maiusc+1 scrive «!»).
export function matchesCanvasKey(press: CanvasKeyPress, binding: string, byPlace = true): boolean {
  const want = parseCanvasKey(binding);
  if (want === null) return false;
  if ((press.ctrlKey || press.metaKey) !== want.mod || press.altKey !== want.alt) return false;
  const pressed = press.key.toLowerCase();
  if (pressed === want.key && (isSign(want.key) || press.shiftKey === want.shift)) return true;
  if (!byPlace) return false;
  const code = KEY_CODES[want.key];
  return code !== undefined && press.code === code && press.shiftKey === want.shift;
}

/// Dove arriva il tasto: in un campo dove si scrive, sulla lavagna o su una
/// scheda col fuoco.
export interface CanvasKeyTarget {
  readonly writing: boolean;
  readonly onBoard: boolean;
}

/// Il comando del tasto premuto, o `null`. Mentre si scrive un tasto senza
/// Ctrl né Alt non vale (una lettera, Canc, le frecce sono del testo).
export function commandForKey(
  commands: readonly CanvasCommand[],
  press: CanvasKeyPress,
  where: CanvasKeyTarget,
): CanvasCommand | null {
  // Prima il tasto che si legge, poi il posto: sulla tastiera italiana il
  // «+» sta dove l'americana ha «]», e Ctrl++ resta lo zoom.
  for (const byPlace of [false, true]) {
    for (const command of commands) {
      if (command.boardKeys && !where.onBoard) continue;
      for (const binding of command.keys) {
        const key = parseCanvasKey(binding);
        if (key === null || (where.writing && writesText(key))) continue;
        if (matchesCanvasKey(press, binding, byPlace)) return command;
      }
    }
  }
  return null;
}

/// Il tasto come si legge: `Ctrl+Z`, `Shift+1`, `Del`, `+`; `⌘Z` sul Mac.
export function displayCanvasKey(
  binding: string,
  platform: KeyboardPlatform = keyboardPlatform(globalThis.navigator?.platform ?? ""),
): string {
  const key = parseCanvasKey(binding);
  if (key === null) return binding;
  const parts: string[] = [];
  if (key.mod) parts.push(modifierName("mod", platform)!);
  if (key.alt) parts.push(modifierName("alt", platform)!);
  if (key.shift) parts.push(modifierName("shift", platform)!);
  parts.push(keyName(key.key, platform));
  return parts.join(platform === "mac" ? "" : "+");
}

/// Il tasto da mostrare di un comando, o `""` se non ne ha.
export function commandHint(command: Pick<CanvasCommand, "keys">): string {
  const first = command.keys[0];
  return first === undefined ? "" : displayCanvasKey(first);
}

/// Il tasto da scrivere accanto a una voce del menu del tasto destro
/// (`SurfaceMenuItem.chord`), o `undefined`. Il menu legge le scorciatoie della
/// shell, che non conoscono i tasti nudi (Canc, C): per quelli passa il nome
/// già scritto (`Canc`, `C`), che il menu mostra com'è.
export function menuChord(keys: readonly string[]): string | undefined {
  const chord = keys.find((key) => parseChords(key) !== null);
  if (chord !== undefined) return chord;
  const first = keys[0];
  return first === undefined ? undefined : displayCanvasKey(first);
}

/// Il tasto premuto apre la ricerca dei comandi?
export function isCommandSearchKey(press: CanvasKeyPress): boolean {
  return matchesCanvasKey(press, "Mod-/");
}
