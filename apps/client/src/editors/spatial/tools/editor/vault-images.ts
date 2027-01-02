// L'editor del disegno: le immagini del vault. Un pezzo di createDrawEditor
// (`../editor.ts`): lavora sul contesto che i pezzi condividono.

import { showContextMenu } from "../../../../ui/menu";
import { isWritingField } from "../../../../ui/field-history";
import { t } from "../../strings";
import { nextTurn } from "../../view";
import { carriesFiles, type Decoded } from "../images";
import { hrefAttributes, hrefOf, nodeOf, Plan, type Arranged } from "../arrange";
import type { NewIds } from "../edit";
import type { Unit } from "../hit";
import type { DocumentModel } from "../../scene/model";
import { toolForKey, type Feature, type ToolSpec } from "../registry";
import { ROTATE_STEP, ZOOM_STEP } from "./constants";
import type { Edge } from "../arrange";
import type { EditorContext } from "./context";
import { apostropheKey, isTab, writesSign } from "../../../../kit/sign-key";
import { tastoDelControllo } from "./tasti-del-controllo";
import { adattaTavola } from "./chrome/zoom-menu";
import { cambiaUnita } from "./chrome/unita";
import { uscitaDalFoglio } from "./chrome/pannelli-tab";
import { installCropImage } from "./ritaglio-immagine";
import { pastigliaDelMotore } from "./sposta-avviso";

const ROTATE_STEP_SHIFT = 90;

/// Fra Ctrl+Maiusc+V e l'incolla che il browser manda dietro, al più tanti
/// millisecondi.
const IN_PLACE_MS = 1000;

/// Alt con queste lettere, per posizione, allinea la selezione.
const ALIGN_KEYS: Readonly<Record<string, Edge>> = {
  KeyA: "left",
  KeyD: "right",
  KeyW: "top",
  KeyS: "bottom",
};

/// Ciò che le immagini del vault dà agli altri pezzi dell'editor.
export interface VaultImagesContext {
  insertsImages: (at: ReadonlySet<Feature>) => boolean;
  vaultImage: () => Promise<void>;
  /// «Incorpora immagine»: le immagini scelte collegate a un file entrano nel disegno.
  embedImages: () => Promise<void>;
}

/// Monta le immagini del vault.
export function installVaultImages(ctx: EditorContext): void {
  const {
    life, folio, has, root, surface, selectionButton, tree, historyPanel, accessPanel, panel,
    titleInput, opacityInput, describeBar, editable, currentIndex, announce,
    announceSelection, sceneAt, zoomBy, turnView, fit, renameSelection, undo, redo, deleteSelection, select, leaveIsolation, isolateSelection, pickTool, cancelGesture, drawInk, drawShape,
    rotateSelection, selectUpdate, editSelectedNote, keyboardAdd, drawHeld, radialHere, press, release, showRadial, duplicateSelection, orderSelection,
    groupSelection, ungroupSelection, linkSelection, unlinkSelection, openSelectedLink, menuPoint, flagSelection, changeGrid, focusArrange, arrows, visit, walk, walkList, properties, keys, codec,
    placeImages, carriedBy, pasteCarried, copyStyle, pasteStyle, options
  } = ctx;
  // --- Le immagini del vault --------------------------------------------------

  /// Con le parti `at` l'editor inserisce immagini del vault: se le offrono,
  /// e chi lo monta le sa scegliere.
  function insertsImages(at: ReadonlySet<Feature>): boolean {
    return at.has("images") && options.images?.choose !== undefined;
  }
  ctx.insertsImages = insertsImages;

  /// Ctrl+I, o «Immagine dal vault…»: l'immagine che sceglie chi monta
  /// l'editor entra per riferimento, dove entrerebbe incollata e con la sua
  /// misura in pixel, scelta e con lo strumento della selezione. I byte si
  /// leggono soltanto per misurarla.
  async function vaultImage(): Promise<void> {
    const port = options.images;
    const choose = port?.choose;
    if (port === undefined || choose === undefined || ctx.asking || ctx.disposed) return;
    if (!insertsImages(ctx.features) || !editable()) return;
    if (codec === null) {
      announce(t("draw.image.unreadable"));
      return;
    }
    ctx.asking = true;
    cancelGesture();
    const loaded = ctx.loads;
    // Il posto è quello del cursore di adesso: la finestra prende il fuoco.
    const at = ctx.cursor;
    let decoded: Decoded | null = null;
    try {
      let href: string | null;
      try {
        href = await choose();
      } catch {
        // Chi sceglie dice da sé perché non ha potuto.
        href = null;
      }
      const gone = (): boolean => ctx.disposed || ctx.loads !== loaded || !editable();
      if (href === null || gone()) return;
      const blob = await port.read(href).catch(() => null);
      if (gone()) return;
      if (blob === null) {
        announce(t("draw.image.gone"));
        return;
      }
      decoded = await codec.decode(blob).catch(() => null);
      if (gone()) return;
      if (decoded === null) {
        announce(t("draw.image.unreadable"));
        return;
      }
      placeImages([{ width: decoded.width, height: decoded.height, href }], at);
    } finally {
      decoded?.close();
      ctx.asking = false;
    }
  }
  ctx.vaultImage = vaultImage;

  /// «Incorpora immagine» (VectorCraft: `links.embed`): ogni immagine scelta che porta
  /// a un file del vault riceve i byte di quel file nel suo `href`, dentro il peso
  /// che il disegno ha ancora e, se serve, ridotti dopo averlo chiesto, come
  /// un'immagine incollata. La misura sul foglio non cambia. Un passo di annulla.
  async function embedImages(): Promise<void> {
    const port = options.images;
    if (ctx.asking || ctx.disposed || !editable()) return;
    const model = ctx.engine.model;
    if (model === null) return;
    const linked = linkedImages(model, ctx.selectedUnits());
    if (linked.length === 0) {
      ctx.refuse(t("draw.embed.none"));
      return;
    }
    if (port === undefined) {
      announce(t("draw.image.gone"));
      return;
    }
    ctx.asking = true;
    cancelGesture();
    const loaded = ctx.loads;
    const before = ctx.engine.text;
    try {
      const gone = (): boolean => ctx.disposed || ctx.loads !== loaded || !editable();
      const blobs: Blob[] = [];
      for (const { href } of linked) {
        const blob = await port.read(href).catch(() => null);
        if (gone()) return;
        if (blob === null) {
          announce(t("draw.embed.gone", { href }));
          return;
        }
        blobs.push(blob);
      }
      const placed = await ctx.encodeImages(blobs, gone);
      if (placed === null || gone()) return;
      const now = ctx.engine.model;
      if (now === null) return;
      // Mentre i file si leggevano il disegno può essere cambiato: si incorporano solo le immagini ancora uguali.
      const same = stillLinked(now, linked, (key) => ctx.currentIndex().get(key), ctx.engine.text !== before);
      // Un file che non è un'immagine non ha byte da dare: la sua resta collegata.
      const hrefs = new Map(placed.map(({ of, href }) => [of, href]));
      const kept = same.filter(({ at }) => hrefs.has(at));
      const left = [
        ...(same.length < linked.length ? [t("draw.embed.changed")] : []),
        ...(kept.length < same.length
          ? [t("draw.embed.unreadable", { files: [...new Set(same.filter(({ at }) => !hrefs.has(at)).map(({ image }) => image.href))].join(", ") })]
          : []),
      ];
      if (kept.length === 0) {
        announce(left.join(" "));
        return;
      }
      const arranged = embedOps(
        now,
        kept.map(({ image }) => image),
        kept.map(({ at }) => hrefs.get(at)!),
        ctx.newIds(),
      );
      if (ctx.arrange("draw.action.embed", arranged) !== null) {
        if (left.length > 0) announce(left.join(" "));
        else announce(t(linked.length === 1 ? "draw.embed.one" : "draw.embed.other", { count: linked.length }));
      }
    } finally {
      ctx.asking = false;
    }
  }
  ctx.embedImages = embedImages;

  // Ritaglia immagine, del Disegno completo.
  installCropImage(ctx);

  const onDragOver = (event: DragEvent): void => {
    if (!editable() || !carriesFiles(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = "copy";
  };
  const onDrop = (event: DragEvent): void => {
    if (!carriesFiles(event.dataTransfer)) return;
    // Un file lasciato qui non apre una pagina al posto della shell.
    event.preventDefault();
    if (!editable()) return;
    const carried = carriedBy(event.dataTransfer);
    if (carried === null) {
      announce(t("draw.drop.unreadable"));
      return;
    }
    void pasteCarried(carried, sceneAt(event.clientX, event.clientY), false);
  };
  life.listen(surface, "dragover", onDragOver);
  life.listen(surface, "drop", onDrop);

  /// Un tasto con Ctrl o ⌘ che col Completo e il motore resta all'editor, come in
  /// VectorCraft: annulla (`Ctrl+Z`) e ripeti (`Ctrl+Maiusc+Z`) sulla cronologia del
  /// disegno, la vista (`Ctrl+Y` contorni, `Ctrl+'` griglia, `Ctrl+Maiusc+'` aggancio,
  /// `Ctrl+0` adatta la tavola e `Ctrl+Alt+0` tutto, `Ctrl+1` 100%, `Ctrl+=` e `Ctrl+-`
  /// zoom, `Ctrl+Maiusc+H` nasconde le tavole), l'unità del documento (`Ctrl+Alt+Maiusc+U` passa
  /// alla successiva) e la
  /// ricerca dei comandi (`Ctrl+Maiusc+/`). `true` se l'ha preso. Copia, taglia e
  /// incolla restano al browser, che manda gli appunti al Completo.
  function vistaComeVectorCraft(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase();
    const alt = event.altKey;
    if (key === "v" && !alt) ctx.inPlaceUntil = event.shiftKey ? event.timeStamp + IN_PLACE_MS : -Infinity;
    if (key === "z" && !alt) {
      if (event.shiftKey) redo();
      else undo();
      return true;
    }
    if (key === "y" && !alt && !event.shiftKey) {
      ctx.setOutline(!ctx.outline);
      return true;
    }
    if (apostropheKey(event) && !alt && has("grid")) {
      if (event.shiftKey) changeGrid({ ...ctx.grid, snap: !ctx.grid.snap });
      else changeGrid({ ...ctx.grid, shown: !ctx.grid.shown });
      return true;
    }
    if (event.code === "Digit0" && !event.shiftKey) {
      if (alt) ctx.fit();
      else adattaTavola(ctx);
      return true;
    }
    if (event.code === "KeyH" && event.shiftKey && !alt) {
      changeGrid({ ...ctx.grid, hideArtboards: ctx.grid.hideArtboards !== true });
      return true;
    }
    if (event.code === "KeyU" && event.shiftKey && alt) {
      cambiaUnita(ctx);
      return true;
    }
    if (event.code === "Digit1" && !alt && !event.shiftKey) {
      zoomBy(1 / ctx.camera.scale);
      return true;
    }
    if ((event.key === "+" || writesSign(event, "=", "Equal")) && !alt) {
      zoomBy(ZOOM_STEP);
      return true;
    }
    if (writesSign(event, "-", "Minus") && !alt && !event.shiftKey) {
      zoomBy(1 / ZOOM_STEP);
      return true;
    }
    if (event.code === "Slash" && event.shiftKey && !alt) {
      ctx.searchCommands();
      return true;
    }
    return false;
  }

  /// Maiusc, Ctrl o ⌘, o Alt premuti o lasciati a metà gesto: la forma, lo
  /// spostamento e la cornice si ridisegnano subito.
  const onModifiers = (event: KeyboardEvent): void => {
    if (event.key === "Shift") ctx.shift = event.type === "keydown";
    else if (event.key === "Control" || event.key === "Meta") ctx.free = event.ctrlKey || event.metaKey;
    else if (event.key === "Alt") ctx.alt = event.type === "keydown";
    else return;
    if (ctx.current?.kind === "shape") drawShape(ctx.current);
    else if (ctx.current?.kind === "ink" && ctx.current.held !== null && event.key === "Shift") drawHeld(ctx.current);
    else if (ctx.current?.kind === "ink" && ctx.current.tool === "highlighter" && event.key === "Shift") drawInk(ctx.current);
    else if (ctx.current?.kind === "select" && (ctx.current.mode === "move" || ctx.current.mode === "resize" || ctx.current.mode === "rotate")) selectUpdate(ctx.current);
    // Uno spostamento del motore nel Semplice: Alt cambia subito il
    // suggerimento, senza aspettare che il puntatore si muova.
    else if (ctx.current?.kind === "motore" && event.key === "Alt") pastigliaDelMotore(ctx, ctx.current);
  };

  // Col motore Tab nasconde i pannelli e non esce dal foglio: Fine e poi Tab ne
  // esce (`draw.surface.hint.completo`).
  const uscita = uscitaDalFoglio();
  life.listen(root, "keyup", onModifiers);
  life.listen(root, "keydown", (event) => {
    onModifiers(event);
    const eTab = isTab(event);
    const tabOFine = uscita(eTab ? "Tab" : event.key);
    if (event.defaultPrevented || event.target === titleInput || event.target === opacityInput) return;
    // I campi del foglio, come il numero della pagina, tengono i loro tasti.
    if (event.target instanceof HTMLInputElement && folio?.controls?.contains(event.target) === true) return;
    // Esc ferma l'incolla in corso, da ogni parte dell'editor.
    if (event.key === "Escape" && ctx.pasting !== null) {
      ctx.pasting.stopped = true;
      event.preventDefault();
      return;
    }
    // I pannelli delle proprietà e dell'accessibilità, e i campi
    // dell'albero (la ricerca, il tipo e il nome), tengono i loro tasti: un
    // `?` o un Canc scritti in un valore restano lì, e le frecce cambiano un
    // numero. Passano, fuori da un campo di testo, annulla e ripeti,
    // raggruppa e separa.
    const treeField =
      (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) &&
      (tree.element.contains(event.target) || historyPanel.element.contains(event.target));
    const inAccess = event.target instanceof Node && (accessPanel.element.contains(event.target) || describeBar.contains(event.target));
    if (event.target instanceof Node && (panel.element.contains(event.target) || treeField || inAccess)) {
      const key = event.key.toLowerCase();
      const mod = (event.ctrlKey || event.metaKey) && !event.altKey;
      const field = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
      if (!(mod && !field && (key === "z" || key === "g" || (key === "y" && !event.shiftKey)))) return;
    }
    // Ogni altro campo in cui si scrive (le opzioni dello strumento, la ricerca,
    // «Altro») tiene i suoi tasti: passano solo Esc, Alt+F10 e i tasti che
    // cercano fra i comandi (`searchKeys`). La casella che scrive sul foglio si chiude da sé
    // su una scorciatoia dell'app, e quel tasto passa.
    if (isWritingField(event.target) && event.target instanceof Node && root.contains(event.target)) {
      const escape = event.key === "Escape";
      const arrange = event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key === "F10";
      if (!escape && !arrange && !searchKeys(event, ctx.completoMotore?.()?.conMotore?.() === true)) return;
    }
    // Un elenco a discesa e un cursore a scorrimento tengono i tasti che li cambiano.
    if (tastoDelControllo(event)) return;
    const onSurface = event.target === surface;
    const inTree = event.target instanceof Node && tree.element.contains(event.target);
    const completo = ctx.completoMotore?.() ?? null;
    const comeVectorCraft = completo?.conMotore?.() === true;
    // Lo strumento del motore che scrive (il Testo) prende i tasti, come in VectorCraft.
    const scriveTesto = comeVectorCraft && ctx.motoreTool !== null && ctx.statoStrumento(ctx.motoreTool)?.wants_text === true;
    // Nel Completo col motore le frecce spostano come VectorCraft (`nudge_and_clear`):
    // `object.nudge` del motore, Maiusc per il passo grande, Alt per spostare una copia.
    // Durante il trascinamento di uno strumento del motore vanno a lui, come in
    // VectorCraft (la Forma parametrica ne cambia i numeri).
    const freccia = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (freccia !== undefined && ctx.current?.kind === "motore" && !scriveTesto) {
      event.preventDefault();
      ctx.motoreFreccia?.({ kind: "key", key: event.key, code: event.code, mods: { shift: event.shiftKey, alt: event.altKey, cmd: event.ctrlKey || event.metaKey }, pressed: true });
      return;
    }
    // Le guide scelte prendono Canc e le frecce, come in VectorCraft.
    if (comeVectorCraft && !scriveTesto && ctx.current === null && ctx.guideKey(event)) {
      event.preventDefault();
      return;
    }
    if (comeVectorCraft && !scriveTesto && freccia !== undefined) {
      event.preventDefault();
      if (ctx.current === null && ctx.selection.length > 0 && editable()) {
        completo?.eseguiComando?.("object.nudge", { dx: freccia[0], dy: freccia[1], big: event.shiftKey, copy: event.altKey }, event.repeat);
      }
      return;
    }
    if (onSurface && !event.altKey && arrows(event)) {
      event.preventDefault();
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    // «#» e «%» valgono come si scrivono, anche con AltGr, che su Windows
    // arriva come Ctrl e Alt insieme.
    const altGraph = typeof event.getModifierState === "function" && event.getModifierState("AltGraph");
    // Col Completo aperto e il motore presente i tasti sono quelli di VectorCraft
    // (`completo/tasti.ts`): con Ctrl o Alt l'editor tiene solo annulla e ripeti, gli
    // appunti (che il browser manda al Completo) e i tasti della vista di VectorCraft;
    // gli altri vanno ai comandi del motore (`completo/montaggio-tasti.ts`).
    if (comeVectorCraft && (mod || event.altKey)) {
      if (mod && vistaComeVectorCraft(event)) event.preventDefault();
      return;
    }
    // `[` e `]` ruotano la selezione, `{` e `}` di un angolo retto: come si
    // scrivono, anche con AltGr; con Ctrl o ⌘ cambiano l'ordine.
    // Con la Penna e l'Evidenziatore `[` e `]` cambiano la punta (P4).
    if (!comeVectorCraft && (event.key === "[" || event.key === "]") && onSurface && (altGraph || !mod) && ctx.stepNib(event.key === "[" ? -1 : 1)) {
      event.preventDefault();
      return;
    }
    const turn = { "[": -ROTATE_STEP, "]": ROTATE_STEP, "{": -ROTATE_STEP_SHIFT, "}": ROTATE_STEP_SHIFT }[event.key];
    if (!comeVectorCraft && turn !== undefined && onSurface && (altGraph || !mod)) {
      if (ctx.current !== null || ctx.pressed !== null || ctx.selection.length === 0 || !editable()) return;
      rotateSelection(turn);
      event.preventDefault();
      return;
    }
    if (!comeVectorCraft && (event.key === "#" || event.key === "%") && (altGraph || !mod) && has("grid")) {
      if (event.key === "#") changeGrid({ ...ctx.grid, shown: !ctx.grid.shown });
      else changeGrid({ ...ctx.grid, snap: !ctx.grid.snap });
      event.preventDefault();
      return;
    }
    // I comandi della selezione prendono i loro tasti solo quando c'è una
    // selezione e il livello offre la loro parte: senza, Ctrl+D e gli altri
    // restano a chi li aveva. Raggruppa e separa li prendono anche senza
    // selezione, e dicono che non c'è niente di scelto: fuori dal disegno
    // `Ctrl+Maiusc+G` apre il grafo, e chi voleva separare un gruppo non
    // scelto si troverebbe altrove.
    const arranges = (feature: Feature): boolean => has(feature) && ctx.selection.length > 0 && editable();
    if (mod) {
      // Lo stile si copia e si incolla con Alt, la lettera per la sua
      // posizione dove Alt ne scrive un'altra (⌥C è «ç»).
      const letter = /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() : event.code === "KeyC" ? "c" : event.code === "KeyV" ? "v" : "";
      if (event.altKey && !event.shiftKey && (letter === "c" || letter === "v") && has("style")) {
        if (letter === "c") copyStyle();
        else pasteStyle();
        event.preventDefault();
        return;
      }
      if (event.altKey) return;
      // Ctrl+/ cerca fra i comandi del disegno; sulla tastiera italiana la
      // barra si scrive con Maiusc.
      if (event.key === "/" || (event.code === "Slash" && !event.shiftKey)) {
        ctx.searchCommands();
        event.preventDefault();
        return;
      }
      const key = event.key.toLowerCase();
      // Ctrl+C, Ctrl+X e Ctrl+V sono del browser, che manda gli eventi degli
      // appunti; Ctrl+Maiusc+V chiede che l'incolla vada nello stesso punto.
      if (key === "v") ctx.inPlaceUntil = event.shiftKey ? event.timeStamp + IN_PLACE_MS : -Infinity;
      // Le parentesi quadre per posizione, dove le ha una tastiera americana:
      // su quella italiana sono «è» e «+», che si premono senza AltGr.
      const bracket = event.code === "BracketRight" || key === "]" || key === "}" ? 1 : event.code === "BracketLeft" || key === "[" || key === "{" ? -1 : 0;
      if (key === "z") {
        if (event.shiftKey) redo();
        else undo();
      } else if (key === "y" && !event.shiftKey && onSurface) {
        // Col foglio a fuoco Ctrl+Y è la vista dei contorni, come in
        // Illustrator; Ripeti resta Ctrl+Maiusc+Z.
        ctx.setOutline(!ctx.outline);
      } else if (key === "y" && !event.shiftKey) {
        redo();
      } else if (key === "a" && !event.shiftKey) {
        select(currentIndex().units.map((unit) => unit.key));
        announceSelection();
      } else if (
        key === "d" &&
        !event.shiftKey &&
        (arranges("arrange") ||
          (ctx.workspace === "simple" && folio === undefined && ctx.selection.length > 0 && editable()))
      ) {
        duplicateSelection(true);
      } else if (key === "g" && has("arrange") && editable()) {
        if (event.shiftKey) ungroupSelection();
        else groupSelection();
      } else if (key === "i" && !event.shiftKey && insertsImages(ctx.features) && editable()) {
        void vaultImage();
      } else if (key === "k" && (event.shiftKey || options.links !== undefined) && arranges("links")) {
        if (event.shiftKey) unlinkSelection();
        else void linkSelection();
      } else if (bracket !== 0 && arranges("arrange")) {
        if (bracket > 0) orderSelection(event.shiftKey ? "front" : "forward");
        else orderSelection(event.shiftKey ? "back" : "backward");
      } else if (key === "enter" && !event.shiftKey && has("selection") && ctx.selection.length > 0) {
        if (ctx.pressed !== null || ctx.current !== null) return;
        isolateSelection();
      } else if ((key === "l" || key === "h") && event.shiftKey && arranges("flags") && !inTree) {
        flagSelection(key === "l" ? "locked" : "hidden");
      } else if ((key === "l" || key === "h") && event.shiftKey && onSurface && ctx.selection.length === 0 && ctx.flaggedCounts()[key === "l" ? "locked" : "hidden"] > 0) {
        // Senza niente di scelto lo stesso tasto torna indietro, come dice il
        // menu del foglio accanto a «Sblocca tutto» e «Mostra tutto».
        ctx.unflagAll(key === "l" ? "locked" : "hidden");
      } else if (key === "0" && !event.shiftKey && onSurface) {
        // Col foglio a fuoco Ctrl+0 è il 100% del disegno, come «0»; col
        // fuoco altrove resta lo zoom dello Scrittoio.
        zoomBy(1 / ctx.camera.scale);
      } else if (event.key === "'" && has("grid")) {
        changeGrid({ ...ctx.grid, shown: !ctx.grid.shown });
      } else if (event.key === "." && !event.shiftKey) {
        ctx.setBare(!ctx.bare);
      } else {
        return;
      }
      event.preventDefault();
      return;
    }
    if (event.altKey) {
      if (onSurface && event.key === "Enter" && !event.shiftKey && options.links !== undefined) {
        if (ctx.pressed !== null) return;
        if (!openSelectedLink()) ctx.refuse(t("draw.link.open.none"));
      } else if (onSurface && !event.shiftKey && ALIGN_KEYS[event.code] !== undefined && arranges("arrange")) {
        // Alt con A, D, W e S allinea, per posizione come le frecce di un
        // gioco; Alt con H e V centra, e con Maiusc distribuisce.
        if (ctx.pressed !== null || ctx.current !== null) return;
        ctx.alignSelection(ALIGN_KEYS[event.code]!);
      } else if (onSurface && (event.code === "KeyH" || event.code === "KeyV") && arranges("arrange")) {
        if (ctx.pressed !== null || ctx.current !== null) return;
        if (event.shiftKey) ctx.distributeSelection(event.code === "KeyH" ? "x" : "y");
        else ctx.alignSelection(event.code === "KeyH" ? "center" : "middle");
      } else if (event.key !== "F10" || event.shiftKey || !focusArrange()) {
        return;
      }
      event.preventDefault();
      return;
    }
    // Maiusc+F10, o il tasto del menu: il menu del clic destro, sotto la
    // selezione o al cursore, che con gli strumenti che disegnano offre in
    // fondo il menu radiale. Senza il menu della selezione, il radiale.
    const menuKey = event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
    if (onSurface && menuKey && radialHere() && !has("selection")) {
      if (ctx.current !== null || ctx.pressed !== null) return;
      event.preventDefault();
      ctx.keyedMenu = event.timeStamp;
      const at = menuPoint();
      showRadial(at.clientX, at.clientY, null, true);
      return;
    }
    if (onSurface && menuKey && has("selection")) {
      if (ctx.current !== null || ctx.pressed !== null) return;
      event.preventDefault();
      ctx.keyedMenu = event.timeStamp;
      const at = menuPoint();
      const menu = ctx.canvasMenu(at);
      showContextMenu(at, menu.items, { labelledBy: selectionButton.id, clipboard: menu.clipboard, searchable: menu.searchable });
      return;
    }
    // Col Completo aperto e il motore presente i tasti di una lettera sono quelli di
    // VectorCraft: le lettere, le cifre e i riflessi degli strumenti di Fub non valgono.
    const strumentoDelMotore = completo?.strumentoDelTasto?.(event) ?? null;
    if (comeVectorCraft) {
      // Come `shortcuts.rs` di VectorCraft: Esc e Invio vanno prima allo strumento,
      // Canc toglie i punti scelti, la lettera di uno strumento lo sceglie. Ogni altro
      // tasto va ai comandi del motore (`montaggio-tasti.ts`: D, X, Maiusc+X, /, la
      // virgola, il punto, Maiusc+D, Canc e Backspace). I tasti che solo Fub aveva
      // (Tab fra gli oggetti, Pag Su/Giù, Home e Fine, Spazio, F2, ?, le cifre,
      // Maiusc+1 e Maiusc+2) non valgono.
      if (event.key === "Escape") {
        if (ctx.current !== null) cancelGesture();
        else if (ctx.motoreTasto?.("Escape") === true) {
          // Il tracciato aperto si chiude; senza, lo strumento torna alla Selezione.
        } else if (scriveTesto) {
          return;
        } else if (leaveIsolation(false)) {
          // Fuori di un gruppo o di un simbolo, scelto quello da cui si è usciti:
          // l'isolamento è di Fub anche col motore.
        } else if (ctx.selection.length > 0) {
          select([]);
          announceSelection();
        } else return;
      } else if (scriveTesto) {
        // Le lettere, Invio e Canc sono del testo che si scrive.
        return;
      } else if (onSurface && tabOFine === "fine" && ctx.current === null && !mod && !event.altKey) {
        // Il Tab che segue esce dal foglio.
      } else if (onSurface && tabOFine === "esce") {
        // Esce dal foglio: il Tab è del browser.
        return;
      } else if (onSurface && eTab) {
        // Dal foglio Tab nasconde e rimostra barra, colonna e pannelli, Maiusc+Tab i
        // pannelli (`window.dock`, `window.panels`). Fuori dal foglio Tab va avanti fra i comandi.
        ctx.pannelliTab(event.shiftKey);
      } else if (onSurface && event.key === "Enter" && ctx.current === null && ctx.motoreTasto?.("Enter") === true) {
        // Chiuso dal motore.
      } else if ((event.key === "Delete" || event.key === "Backspace") && ctx.current === null && ctx.motoreTasto?.(event.key) === true) {
        // Preso dallo strumento del motore (la Larghezza toglie i suoi punti scelti).
      } else if ((event.key === "Delete" || event.key === "Backspace") && ctx.current === null && completo?.cancellaPunti?.() === true) {
        // Tolti i punti scelti dalla Selezione diretta.
      } else if (strumentoDelMotore !== null && editable()) {
        ctx.sceltaMotore(strumentoDelMotore);
      } else return;
      event.preventDefault();
      return;
    }
    if (onSurface && eTab) {
      if (!walk(event.shiftKey ? -1 : 1)) return;
    } else if (onSurface && (event.key === "PageUp" || event.key === "PageDown") && !event.shiftKey && folio !== undefined) {
      if (ctx.pressed !== null || ctx.current !== null) return;
      folio.turn(event.key === "PageDown" ? 1 : -1);
    } else if (onSurface && (event.key === "PageUp" || event.key === "PageDown") && arranges("arrange")) {
      if (ctx.pressed !== null) return;
      if (event.key === "PageUp") orderSelection(event.shiftKey ? "front" : "forward");
      else orderSelection(event.shiftKey ? "back" : "backward");
    } else if (onSurface && (event.key === "Home" || event.key === "End")) {
      const units = walkList(ctx.selection.length === 0 ? null : currentIndex().get(ctx.selection[0]!));
      if (ctx.pressed !== null || !visit(units, event.key === "Home" ? 0 : units.length - 1)) return;
    } else if (onSurface && event.key === " ") {
      if (event.repeat) {
        // Tenuto giù: un tasto, un passo.
      } else if (ctx.pressed === null) press(event.timeStamp);
      else release();
    } else if (onSurface && event.key === "F2" && folio !== undefined) {
      if (ctx.pressed !== null || !editSelectedNote()) return;
    } else if (onSurface && event.key === "F2" && has("layers")) {
      // Coi livelli, l'oggetto scelto si rinomina; un testo non si scrive
      // più sul posto (ADR 0231).
      if (ctx.pressed !== null || !editable()) return;
      renameSelection();
    } else if (onSurface && event.key === "Enter") {
      if (ctx.pressed !== null) release();
      // Il tracciato aperto della penna del motore si chiude.
      else if (ctx.current === null && ctx.motoreTasto?.("Enter") === true) {
        // Chiuso dal motore.
      } else if (folio === undefined) {
        void properties();
      } else if (ctx.selection.length > 0) {
        // Sul foglio una nota scelta si cambia, e il resto mostra le sue
        // proprietà; senza niente di scelto, Invio aggiunge: il foglio non
        // ha le proprietà di un disegno.
        if (!editSelectedNote()) void properties();
      } else if (ctx.current === null) {
        keyboardAdd();
      }
    } else if (event.key === "?") {
      void keys();
    } else if (event.key === "Delete" || event.key === "Backspace") {
      // Coi punti scelti dalla Selezione diretta Canc toglie quei punti, non
      // l'oggetto (il Completo, K6 T12).
      if (ctx.current === null && ctx.motoreTasto?.(event.key) === true) {
        // Preso dallo strumento del motore (la Larghezza toglie i suoi punti scelti).
        event.preventDefault();
        return;
      }
      if (ctx.current === null && ctx.completoMotore?.()?.cancellaPunti?.() === true) {
        event.preventDefault();
        return;
      }
      if (ctx.selection.length === 0) return;
      deleteSelection();
    } else if (event.shiftKey && onSurface && (event.code === "KeyH" || event.code === "KeyV") && ctx.selection.length > 0 && editable()) {
      // Maiusc+H e Maiusc+V riflettono la selezione, come in Illustrator e Figma.
      if (ctx.current !== null || ctx.pressed !== null) return;
      ctx.flipSelection(event.code === "KeyH" ? "x" : "y");
    } else if (event.key === "Escape") {
      if (ctx.current !== null) cancelGesture();
      else if (ctx.motoreTasto?.("Escape") === true) {
        // Il tracciato aperto si chiude; senza, uno strumento dei tracciati
        // torna alla Selezione.
      } else if (leaveIsolation(false)) {
        // Fuori di un gruppo, scelto quello da cui si è usciti.
      } else if (ctx.selection.length > 0) {
        select([]);
        announceSelection();
      } else return;
    } else if (event.shiftKey && event.code === "Digit1") {
      fit();
    } else if (event.shiftKey && event.code === "Digit2") {
      // Maiusc+2 inquadra la selezione.
      ctx.fitSelection();
    } else if (event.key === "+" || event.key === "=") {
      zoomBy(ZOOM_STEP);
    } else if (event.key === "-") {
      zoomBy(1 / ZOOM_STEP);
    } else if (event.key === "0") {
      zoomBy(1 / ctx.camera.scale);
    } else if ((event.key === "4" || event.key === "6") && has("gestures")) {
      turnView(nextTurn(ctx.camera.angle, event.key === "6" ? 1 : -1));
    } else if (event.key === "5" && has("gestures")) {
      turnView(0);
    } else {
      const spec: ToolSpec | null = toolForKey(ctx.tools, event.key, event.shiftKey);
      if (spec === null || !editable()) return;
      pickTool(spec.id);
    }
    event.preventDefault();
  });
}

/// Un'immagine collegata a un file, e il file.
export interface LinkedImage {
  readonly unit: Unit;
  readonly href: string;
}

/// Le immagini di `units` che portano a un file (non a un `data:` già dentro il disegno).
/// Come in SVG 2, `href` prevale su `xlink:href`.
export function linkedImages(model: DocumentModel, units: readonly Unit[]): LinkedImage[] {
  return units.flatMap((unit) => {
    if (unit.role !== "image") return [];
    const href = hrefOf(nodeOf(model, unit))?.trim() ?? "";
    return href === "" || href.startsWith("data:") ? [] : [{ unit, href }];
  });
}

/// I tasti che cercano fra i comandi, validi anche da un campo in cui si scrive:
/// Ctrl+/, e col motore del Disegno completo Ctrl+Maiusc+/ per posizione, come in
/// VectorCraft.
export function searchKeys(event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">, conMotore: boolean): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
  if (conMotore) return event.code === "Slash" && event.shiftKey;
  return event.key === "/" || (event.code === "Slash" && !event.shiftKey);
}

/// Le immagini di `linked` che nel modello di adesso portano ancora allo stesso file, ognuna col suo posto in `linked`.
/// Un'immagine senza id si riconosce dal suo posto nel disegno: se il disegno è cambiato
/// (`moved`) lì può esserci una sua gemella, quindi non si tiene.
export function stillLinked(model: DocumentModel, linked: readonly LinkedImage[], unitOf: (key: string) => Unit | null, moved: boolean): { readonly at: number; readonly image: LinkedImage }[] {
  const kept: { readonly at: number; readonly image: LinkedImage }[] = [];
  linked.forEach((image, at) => {
    if (moved && image.unit.key.startsWith("@")) return;
    const unit = unitOf(image.unit.key);
    if (unit === null || unit.role !== "image") return;
    if (hrefOf(nodeOf(model, unit))?.trim() !== image.href) return;
    kept.push({ at, image: { unit, href: image.href } });
  });
  return kept;
}

/// Le operazioni di Incorpora: ogni immagine di `linked` riceve il suo `data:` di `hrefs`
/// negli attributi che la collegavano (`href`, `xlink:href` per i lettori di SVG 1.1, o tutti
/// e due, come `relinkOps`); la misura e il resto non cambiano. Le chiavi sono quelle delle
/// immagini dopo, anche quando ricevono un id.
export function embedOps(model: DocumentModel, linked: readonly LinkedImage[], hrefs: readonly string[], ids: NewIds): Arranged {
  const plan = new Plan(model, ids);
  linked.forEach(({ unit }, i) => {
    const node = nodeOf(model, unit);
    const now = hrefAttributes(node);
    const attrs: Record<string, string> = {};
    if (now.plain !== null || now.xlink === null) attrs.href = hrefs[i]!;
    if (now.xlink !== null) attrs["xlink:href"] = hrefs[i]!;
    plan.ops.push({ op: "set", id: plan.idOf(node), attrs });
  });
  return plan.finish(linked.map(({ unit }) => plan.keyOf(nodeOf(model, unit), unit.key)));
}
