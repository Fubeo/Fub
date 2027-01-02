// Il vassoio del documento (T27): la barra a sezioni del kit (`kit/office-bar`)
// con le voci di `spec.ts`, montata come parte della superficie. Legge lo stato
// dei comandi dal motore (`state.ts`), dà i comandi alla selezione del suo
// riquadro, offre alla shell le stesse azioni (`commands.ts`), le voci del
// testo nel menu del tasto destro (`context-menu.ts`) e la voce «Registra»
// della banda di stato.
import { createOfficeBar } from "../../../kit/office-bar";
import { ensureFloatingBarIcons } from "../../../kit/floating-bar/icons";
import { iconEl } from "../../../ui/icons";
import { officePopNow } from "../../../kit/office-bar/popover";
import { onLanguage } from "../../../i18n/strings";
import { openLifetime } from "../../../ui/lifetime";
import { notify } from "../../../ui/notify";
import type { Disposer, DxPartContext } from "../context";
import { placeLost, DocWorkerCallError, skipped } from "../engine/client";
import type { DocCommandState, DocSelection, DocWrap } from "../engine/protocol";
import { holdTyping } from "../input/hold";
import { isCollapsed } from "../input/selection";
import type { DocShellPorts } from "../ports";
import { selectionRect } from "../selection-rect";
import { docEditorActions, runDocKey, selectionBoxOf, type DocActionDeps } from "./commands";
import { mountTextMenu } from "./context-menu";
import { openEquationForm } from "./insert";
import { openLinkForm } from "./link";
import { createMedia } from "./media";
import { createBarState } from "./state";
import { mountMini } from "./mini";
import { wrapsHere } from "../objects/choice";
import { objectsText } from "../objects/strings";
import { createPainter } from "./painter";
import type { Band } from "./running-form";
import { BAR_COMMANDS, docBarSpec, textColors, type BarDeps, type DocStyleEntry, type SendExtra } from "./spec";
import type { StyleSave } from "./style-form";
import { barText } from "./strings";

/** Il posto del vassoio nel giro di F6: prima del documento. */
export const BAR_ZONE_ORDER = 10;

type Params = Readonly<Record<string, unknown>>;

const isStyle = (entry: unknown): entry is DocStyleEntry => {
  const e = entry as Partial<DocStyleEntry> | null;
  return !!e && typeof e.id === "string" && typeof e.name === "string" && typeof e.kind === "string";
};

/** Un campo dove si scrive testo che non è il documento (un modulo, la ricerca). */
const ownField = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])") !== null;

/**
 * Come si dice un comando non riuscito; `null` se non c'è niente da dire. Una
 * riga o una colonna già al bordo (la scorciatoia tenuta giù corre più dello
 * stato) è una voce spenta, non un guasto.
 */
function refusal(command: string, params: Params | undefined, error: unknown): "failed" | "cells.full" | null {
  const code = error instanceof DocWorkerCallError ? error.code : null;
  if (placeLost(error) || skipped(error)) return null;
  if (code === "disabled" && (command === "table.moveRow" || command === "table.moveColumn")) return null;
  if (code === "params" && command === "table.split" && Number(params?.["columns"]) > 1) return "cells.full";
  return "failed";
}

export function mount(ctx: DxPartContext, ports: DocShellPorts = {}): Disposer {
  ensureFloatingBarIcons();
  const life = openLifetime();
  const source = createBarState(ctx, BAR_COMMANDS);
  const alive = (): boolean => !life.closed && !ctx.signal.aborted;
  const editable = (): boolean => {
    const { readonly, broken, mode } = ctx.state.get();
    return alive() && !readonly && !broken && mode !== "lettura" && source.read().cmd !== null;
  };
  const back = (): void => ctx.layers.ime.focus({ preventScroll: true });

  const run = async (command: string, params?: Params, extra?: SendExtra): Promise<boolean> => {
    try {
      await ctx.doc.cmd(command, params, extra);
      source.refresh();
      return true;
    } catch (error: unknown) {
      if (!alive()) return false;
      const why = refusal(command, params, error);
      if (why !== null) {
        console.warn(`documenti: il comando ${command} non è riuscito`, error);
        notify(barText(why), "guasto");
      }
      source.refresh();
      return false;
    }
  };
  const send = (command: string, params?: Params, extra?: SendExtra): void => void run(command, params, extra);
  /** «Testo intorno» della sezione Oggetto: la stessa regola e le stesse parole del menu del tasto destro. */
  const sendFromBar: BarDeps["send"] = (command, params, extra) => {
    const chosen = ctx.pane.selection();
    const inLine = command === "arrange.wrap" && chosen !== null && !wrapsHere(params?.["wrap"] as DocWrap, [chosen.focus, ...ctx.pane.also()]);
    if (inLine) notify(objectsText("wrapBodyOnly"));
    else send(command, params, extra);
  };
  const undo = (step: -1 | 1): void => {
    // Come i tasti: ciò che si legge soltanto non torna nemmeno indietro.
    if (ctx.state.get().readonly) return;
    void ctx.doc.undo(step).then(() => source.refresh(), (error: unknown) => {
      if (alive()) console.warn("documenti: annulla non è riuscito", error);
    });
  };
  const comment = (): void => ctx.bus.emit("comment:new");
  /**
   * Il modulo del link: sul testo scelto, o su tutto il link sotto il cursore.
   * Sotto il pulsante se si vede, sennò (la tastiera, la mini-barra) sul testo.
   */
  const link = async (button: HTMLElement | null, rect?: DOMRect): Promise<void> => {
    if (!editable() || linking) return;
    // Le lettere che arrivano prima del modulo sono l'indirizzo: qui sostituirebbero il testo del link.
    linking = true;
    const held = holdTyping(ctx.layers.ime);
    try {
      const cmd = await ctx.doc.state(["insert.link"]);
      if (editable() && !held.cancelled() && !cmd.disabled.includes("insert.link")) linkForm(cmd, button, rect);
    } finally {
      linking = false;
      held.end(officePopNow());
    }
  };
  let linking = false;
  const linkForm = (cmd: DocCommandState, button: HTMLElement | null, rect?: DOMRect): void => {
    const now = cmd.link;
    const chosen = ctx.pane.selection();
    const span: DocSelection | null = chosen && !isCollapsed(chosen) ? chosen : now ? { anchor: now.start, focus: now.end } : null;
    const shown = button !== null && button.isConnected && button.offsetParent !== null;
    const at = rect ?? (shown ? undefined : selectionRect(ctx));
    // Nella scheda di una nota il vassoio non è nella pagina, e il suo pulsante nemmeno.
    openLinkForm(button?.isConnected ? button : ctx.layers.root, {
      url: now?.url ?? null,
      ...(at ? { at } : {}),
      lifetime: life,
      set: (url, typed) => {
        if (span) send("insert.link", { url }, { selection: span, stay: true });
        else send("insert.link", { url, text: typed });
      },
      remove: () => {
        if (span) send("insert.removeLink", undefined, { selection: span, stay: true });
      },
      back,
    });
  };
  const openLink = (button: HTMLElement | null, rect?: DOMRect): void => {
    link(button, rect).catch((error: unknown) => {
      if (!alive()) return;
      console.warn("documenti: il modulo del link non si apre", error);
      notify(barText("failed"), "guasto");
    });
  };
  /** Il modulo dell'equazione scelta: sotto il suo pulsante, o sulla sua cornice. */
  const openEquation = (button: HTMLElement | null): void => {
    if (!editable()) return;
    void ctx.doc.cmd("equation.get", undefined, { stay: true }).then(
      ({ result }) => {
        const latex = (result as { latex?: unknown } | null)?.latex;
        if (typeof latex !== "string" || !editable()) return;
        const at = button ? undefined : (ctx.layers.root.querySelector(".dx-frame")?.getBoundingClientRect() ?? selectionRect(ctx));
        openEquationForm(button ?? ctx.layers.root, deps, latex, at ? { at } : {});
      },
      (error: unknown) => {
        if (!alive()) return;
        console.warn("documenti: l'equazione non si apre", error);
        notify(barText("failed"), "guasto");
      },
    );
  };
  /** Come il doppio clic sul margine (`states/header-footer.ts`), sulla pagina del cursore. */
  const editBand = async (which: Band): Promise<void> => {
    if (!editable() || ctx.state.get().mode !== "pagina") return;
    // In fila subito, e la pagina si chiede al turno: ciò che si scrive dopo va già nell'intestazione.
    let page = 0;
    await ctx.doc.cmd(which === "head" ? "insert.editHeader" : "insert.editFooter", undefined, {
      async decide() {
        const now = ctx.pane.selection();
        page = (now && (await ctx.doc.caret(now)).caret?.page) ?? 0;
        return { page };
      },
      page: async () => page,
    });
    if (alive()) ctx.state.set({ hf: true });
  };

  // Il modulo di uno stile: un passo solo di Annulla anche per «nuovo»
  // (`styles.create` lo crea e lo dà al testo scelto, `styles.modify` gli
  // mette l'aspetto unito a quel passo).
  const saveStyle = (v: StyleSave): void => {
    const { spaceBefore, spaceAfter, lineSpacing, color, ...letters } = v.look;
    const chr = { ...letters, ...(color !== undefined ? { color: color || "auto" } : {}) };
    const para = {
      ...(spaceBefore !== undefined ? { spaceBefore } : {}),
      ...(spaceAfter !== undefined ? { spaceAfter } : {}),
      ...(lineSpacing !== undefined ? { lineSpacing: { rule: "multiple", value: lineSpacing } } : {}),
    };
    const look = {
      ...(Object.keys(chr).length > 0 ? { chr } : {}),
      ...(Object.keys(para).length > 0 ? { para } : {}),
    };
    let created = false;
    const run = async (): Promise<string> => {
      if (v.id !== null) {
        await ctx.doc.cmd("styles.modify", { style: v.id, ...look, ...(v.next !== undefined ? { next: v.next ?? v.id } : {}), ...(v.name !== null ? { name: v.name } : {}) });
        return v.name ?? "";
      }
      const name = v.name ?? barText("stl.defaultName");
      let id: unknown;
      const made = ctx.doc.cmd("styles.create", { name }).then(({ result }) => {
        id = (result as { id?: unknown } | null)?.id;
        if (typeof id !== "string") throw new Error("styles.create senza id");
        created = true;
      });
      // Tutti e due in fila subito: una lettera in mezzo si unirebbe al passo sbagliato.
      const dressed = ctx.doc.cmd("styles.modify", undefined, {
        join: true,
        onlyIf: made.then(() => true, () => false),
        decide: () => ({ style: id, ...look, next: v.next ?? id }),
      });
      await Promise.all([made, dressed]);
      return name;
    };
    void run().then(
      (name) => {
        source.refresh();
        if (!alive()) return;
        back();
        notify(barText(v.id !== null ? "stl.changed" : "stl.created", { name: name || v.shown }), "info", {
          label: barText("stl.undo"),
          hint: barText("stl.undoHint"),
          run: () => undo(-1),
        });
      },
      (error: unknown) => {
        if (!alive()) return;
        console.warn("documenti: lo stile non si è salvato", error);
        // Creato ma senza l'aspetto: si toglie, così il documento resta com'era.
        if (created) undo(-1);
        if (!placeLost(error)) notify(barText("stl.failed"), "guasto");
        source.refresh();
      },
    );
  };

  const painter = createPainter(ctx, { editable, run, changed: () => sync() });
  life.add(painter.dispose);

  const deps: BarDeps = {
    read: () => ({ ...source.read(), painter: painter.armed() }),
    send: sendFromBar,
    act: (id) => void actions.run(id),
    undo,
    async styles() {
      const { result } = await ctx.doc.cmd("styles.list");
      return Array.isArray(result) ? result.filter(isStyle) : [];
    },
    saveStyle,
    track: (on, from) => ctx.bus.emit("track:set", { on, from }),
    comment,
    find: () => ctx.bus.emit("find:open", { replace: false }),
    paged: () => ctx.state.get().mode === "pagina",
    editBand(which) {
      editBand(which).then(
        () => source.refresh(),
        (error: unknown) => {
          if (!alive()) return;
          console.warn("documenti: l'intestazione non si apre dal vassoio", error);
          if (!placeLost(error)) notify(barText("failed"), "guasto");
        },
      );
    },
    zoom: (anchor) => ctx.bus.emit("zoom:open", { anchor }),
    hideInk: () => ctx.bus.emit("ink:hide"),
    replayInk: () => ctx.bus.emit("ink:replay"),
    inkShapes: () => ctx.bus.emit("ink:shapes"),
    // La parte «ink» dà il comando subito, quando riceve l'avviso: la lettura chiesta qui gli viene dopo, in fila.
    inkAuto: () => {
      ctx.bus.emit("ink:auto");
      source.refresh();
    },
    painter: () => painter.toggle(),
    object(action) {
      if (action === "alt") ctx.bus.emit("object:alt");
      else if (action === "remove") ctx.bus.emit("object:remove");
      else {
        const id = ctx.state.get().selectedObject;
        if (id) ctx.bus.emit("drawing:open", { id });
      }
    },
    back,
    alive,
    run,
    media: createMedia(ctx, ports, { editable, alive, back, changed: () => source.refresh() }),
    link: (button) => openLink(button),
    equation: (button) => openEquation(button),
    lifetime: life,
  };
  life.add(ctx.bus.on("equation:open", () => openEquation(null)));

  const colors = textColors(send);

  // La sezione scelta prima (un riquadro rimontato): la barra, nascendo, dice
  // la sua prima sezione a `onSection`.
  const build = () => {
    const section = ctx.state.get().tab;
    let born = section === null;
    const own = openLifetime();
    const made = createOfficeBar({
      ...docBarSpec(deps, colors),
      lifetime: own,
      onSection: (id) => {
        if (born) ctx.state.set({ tab: id });
      },
    });
    born = true;
    made.el.classList.add("dx-bar");
    own.add(() => made.el.remove());
    if (section) made.setSection(section, false);
    return { made, own };
  };
  let { made: bar, own: barLife } = build();
  life.add(() => barLife.close());
  // Nella scheda di una nota il vassoio non si mostra: resta il suo stato, che
  // le azioni, la mini-barra e il menu leggono.
  if (!ctx.compact) ctx.layers.root.prepend(bar.el);

  // In Lettura il vassoio non ha comandi: lo dice al loro posto.
  let reading: boolean | null = null;
  const sync = (): void => {
    if (!alive()) return;
    const now = ctx.state.get().mode === "lettura";
    if (now !== reading) {
      reading = now;
      if (now) {
        const owl = iconEl("owl");
        const said = document.createElement("span");
        said.textContent = barText("reading");
        bar.say(`${owl ? owl.outerHTML : ""}${said.outerHTML}`);
      } else {
        bar.say("");
      }
    }
    bar.sync();
    ctx.offer.changed();
  };
  life.add(source.subscribe(sync));
  sync();
  // Un commento si scrive nel suo pannello, che la scheda di una nota non ha.
  const comments = !ctx.compact;
  life.add(mountMini(ctx, { source, colors, editable, send, ...(comments ? { comment } : {}), link: (rect) => openLink(null, rect) }));

  // Le azioni della shell e le scorciatoie col fuoco nel documento.
  const actionDeps: DocActionDeps = {
    state: () => bar.st,
    late: () => ctx.doc.busy() || !source.fresh(),
    editable,
    send,
    undo,
    ...(comments ? { comment } : {}),
    link: () => openLink(bar.btn("link")),
    selectionBox: () => (editable() && !isCollapsed(ctx.pane.selection()) ? selectionBoxOf(ctx.layers.content) : null),
    subscribe: (listener) => source.subscribe(listener),
  };
  const actions = docEditorActions(actionDeps);
  life.add(ctx.offer.actions(actions));
  life.add(mountTextMenu(ctx, { cmd: () => source.read().cmd, editable, send, styles: deps.styles, find: deps.find, comments }));
  life.listen(ctx.layers.root, "keydown", (event) => {
    if (event.defaultPrevented || ctx.keys.depth() > 0) return;
    const target = event.target;
    if (target instanceof Node && bar.el.contains(target)) return;
    // Il campo che prende la scrittura è il documento, non un campo a parte.
    if (target !== ctx.layers.ime && ownField(target)) return;
    if (runDocKey(event, actions, actionDeps)) {
      event.preventDefault();
      event.stopPropagation();
    }
  });

  // Annulla e ripeti valgono anche col fuoco nel vassoio, come nel foglio:
  // un campo tiene il suo annulla del testo.
  const barKeys = (event: KeyboardEvent): void => {
    const key = event.key.toLowerCase();
    if (!(event.ctrlKey || event.metaKey) || event.altKey || (key !== "z" && key !== "y")) return;
    if (ownField(event.target) || !editable()) return;
    event.preventDefault();
    event.stopPropagation();
    undo(key === "y" || event.shiftKey ? 1 : -1);
  };
  const attach = (): void => {
    barLife.listen(bar.el, "keydown", barKeys);
    if (!ctx.compact) barLife.add(ctx.offer.zone(bar.el, BAR_ZONE_ORDER));
  };
  attach();
  // Le parole del vassoio si scrivono quando nasce: con un'altra lingua ne
  // nasce uno nuovo al suo posto, sulla stessa sezione.
  life.add(onLanguage(() => {
    const old = bar;
    const oldLife = barLife;
    const held = old.el.contains(document.activeElement)
      ? document.activeElement?.closest<HTMLElement>("[data-c]")?.dataset["c"] ?? null
      : null;
    ({ made: bar, own: barLife } = build());
    if (!ctx.compact) old.el.before(bar.el);
    oldLife.close();
    attach();
    reading = null;
    sync();
    if (held !== null) bar.btn(held)?.focus({ preventScroll: true });
  }));
  life.add(ctx.offer.status(() => (
    bar.st.cmd?.track === true
      ? [{ id: "tracking", text: barText("track.status"), hint: barText("track"), beat: true }]
      : []
  )));

  const close = (): void => life.close();
  ctx.signal.addEventListener("abort", close, { once: true });
  return close;
}
