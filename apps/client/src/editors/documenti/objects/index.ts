// La parte «objects» del documento nuovo: immagini, forme, caselle di testo, formule e disegni (T26). Li
// si sceglie con un clic, più d'uno con Maiusc o col lazo; si ridimensionano dalle maniglie, si spostano
// con la mano e con le frecce. Un gesto è un comando solo, dato quando si lascia: intanto si muove la
// cornice, e il testo si risistema alla fine.
import { openLifetime } from "../../../ui/lifetime";
import { promptText } from "../../../ui/dialogs";
import { composingKey } from "../../../kit/ime";
import { DX_ATTR } from "../attrs";
import { DX_LASSO_TOOL, POINTER_PRIORITY, type Disposer, type DxCommandExtra, type DxDecide, type DxPartContext } from "../context";
import type { DocCaret, DocObject, DocPos, DocStory } from "../engine/protocol";
import { pointAt, revealCaret, type PagePoint } from "../geometry";
import { chosenObject, chosenObjects, OBJECT_LEN, posKey } from "../object-at";
import { keyAction } from "../input/keys";
import { isBandStory } from "../states/header-footer";
import { createChoice, floats, fromLast } from "./choice";
import { createDrawing, type DrawingDeps } from "./drawing";
import { around, bounds, createFrame } from "./frame";
import { boundsParams, HANDLES, moved, resized, type Box, type Handle } from "./handles";
import { drawLasso, taken } from "./lasso";
import { mountObjectsMenu } from "./menu";
import { createPick, grabbed, inNarrowText, inText } from "./pick";
import { objectsText } from "./strings";
import { track } from "./track";
import { placeLost, skipped } from "../engine/client";
import { isTab } from "../../../kit/sign-key";

/** L'attrezzo del lazo (`state.tool`). */
export const LASSO_TOOL = DX_LASSO_TOOL;
/** Le frecce date così vicine stanno nello stesso passo di annullamento. */
const NUDGE_JOIN_MS = 1000;
/** Un doppio clic: due clic così vicini nel tempo, sullo stesso oggetto. */
const DOUBLE_MS = 500;

const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export interface ObjectsOptions extends Pick<DrawingDeps, "notify" | "rasterize" | "openEditor"> {
  /** Chiede il testo alternativo; `null` se si annulla. */
  readonly askAlt?: (value: string) => Promise<string | null>;
}

export function mount(ctx: DxPartContext, options: ObjectsOptions): Disposer {
  const { stage, ime } = ctx.layers;
  const root = stage.closest<HTMLElement>(".dx");
  const life = openLifetime();
  const frame = createFrame(ctx);
  /** Il puntatore fermo o di passaggio sulla carta, in pixel della finestra; `null` altrove o durante un gesto. */
  let pointed: { readonly x: number; readonly y: number } | null = null;
  let hover = 0;
  // Dopo il testo, che nel suo giro scrive «text»: sull'oggetto la mano è quella che sposta. Vale anche
  // quando il motore risponde dopo che il puntatore si è fermato.
  const showHand = (): void => {
    if (pointed === null) return;
    cancelAnimationFrame(hover);
    hover = requestAnimationFrame(() => {
      const { mode, tool } = ctx.state.get();
      if (pointed === null || mode === "lettura" || tool !== null) return;
      const object = pick.at(pagePoint({ clientX: pointed.x, clientY: pointed.y }));
      if (object) stage.dataset[DX_ATTR.cur] = floats(object) && editable() ? "move" : "pointer";
    });
  };
  const pick = createPick(ctx, () => {
    showHand();
    watchBox();
  });
  let settle = false;
  let layer: Disposer | null = null;
  let toolLayer: Disposer | null = null;
  let nudged = 0;
  let last: { readonly key: string; readonly time: number } | null = null;

  const choice = createChoice(ctx, frame, pick, () => {
    if (choice.objects().length === 0) {
      layer?.();
      layer = null;
      nudged = 0;
      return;
    }
    layer ??= ctx.keys.push({
      key: onKey,
      close() {
        layer = null;
        choice.release();
      },
    });
    if (settle) frame.settle();
    settle = false;
  });

  // Mentre si scrive in una casella, Esc la sceglie come oggetto (come in Word); un altro Esc la lascia, col
  // cursore nel testo dopo di lei.
  let boxLayer: Disposer | null = null;
  /**
   * Fra gli oggetti `objects` della pagina del cursore, quello che mostra la sua storia: `null` se è una nota,
   * anche coperta da una casella. Di più caselle collegate, che mostrano la stessa, quella che lo contiene.
   */
  const boxOf = (objects: readonly DocObject[], story: DocStory, c: DocCaret): DocObject | null => {
    if (story === "body") return null;
    const showing = objects.filter((object) => object.page === c.page && object.parts.includes(story.part));
    return showing.find((object) => inText(object, { x: c.x + c.width / 2, y: c.top + c.height / 2 })) ?? showing[0] ?? null;
  };
  const inPart = (): boolean => {
    const story = ctx.pane.selection()?.focus.story;
    return story !== undefined && story !== "body" && ctx.state.get().mode !== "lettura" && !isBandStory(story, ctx.pane.view().pages ?? []);
  };
  /** Dopo Esc, finché la casella non è scelta: un altro Esc la lascia, come se lo fosse già. */
  let waitLayer: Disposer | null = null;
  /** Prende il suo posto in fila: un Canc premuto subito dopo Esc toglie la casella, non una lettera. */
  const chooseBox = (): void => {
    waitLayer?.();
    const mine = (waitLayer = ctx.keys.push({
      place: true,
      close() {
        waitLayer = null;
        choice.release();
      },
    }));
    void findBox().finally(() => {
      if (waitLayer !== mine) return;
      mine();
      waitLayer = null;
      watchBox();
    });
  };
  const findBox = (): Promise<void> => choice.chooseAtTurn(async () => {
    const selection = ctx.pane.selection();
    if (!selection || !inPart()) return [];
    const caret = ctx.pane.caret()?.caret ?? (await ctx.doc.caret(selection)).caret;
    const box = caret && boxOf((await pick.read(caret.page)).objects, selection.focus.story, caret);
    return box ? [box] : [];
  });
  const watchBox = (): void => {
    // La casella si sta già scegliendo: si guarda quando lo è.
    if (waitLayer !== null || choice.pending()) return;
    const inside = inPart();
    // Il cursore nuovo non è ancora arrivato: si guarda quando arriva.
    if (inside && ctx.pane.caret() === null) return;
    const caret = inside ? ctx.pane.caret()?.caret : undefined;
    const story = ctx.pane.selection()?.focus.story;
    const page = caret?.page;
    const known = page === undefined ? undefined : pick.known(page);
    // Le caselle di quella pagina non si sanno ancora: `learned` richiama quando il motore risponde.
    if (page !== undefined && !known) void pick.page(page).catch(() => {});
    if (known && caret && story && boxOf(known.objects, story, caret)) {
      boxLayer ??= ctx.keys.push({
        place: true,
        close() {
          boxLayer = null;
          chooseBox();
        },
      });
    } else if (page === undefined || known) {
      boxLayer?.();
      boxLayer = null;
    }
  };
  const drawing = createDrawing(ctx, { ...options, placed: () => choice.refresh(true) });

  const editable = (): boolean => !ctx.state.get().readonly && ctx.state.get().mode !== "lettura";
  /** Se si può cambiare; in sola lettura lo si dice. */
  const allowed = (): boolean => {
    if (ctx.state.get().readonly) options.notify(objectsText("readonly"));
    return editable();
  };
  const run = async (command: string, params?: unknown, extra?: DxCommandExtra): Promise<boolean> => {
    try {
      await ctx.doc.cmd(command, params, extra);
      return true;
    } catch (error) {
      console.warn("documenti: l'oggetto non è cambiato", error);
      frame.preview(null);
      if (!placeLost(error) && !skipped(error)) options.notify(objectsText("failed"), "guasto");
      return false;
    }
  };
  /** Al turno del comando la scelta è ancora un oggetto: un tasto dato prima può averla portata sul testo. */
  const ifChosen = (params: unknown): DxDecide => async () => ((await chosenObject(ctx)) ? params : null);

  /**
   * Toglie gli oggetti scelti, dal fondo, in un passo di annullamento: tutti in fila subito, perché niente
   * passi in mezzo. Quali sono lo dice il motore al turno del primo; se intanto è scelto del testo, il primo
   * fa ciò che farebbe il tasto (`key`) sulla selezione com'è, e senza un tasto niente.
   */
  const remove = (key?: "text.delete" | "text.backspace"): void => {
    if (!allowed()) return;
    let places: readonly DocPos[] = [];
    let before: Promise<boolean> | undefined;
    choice.objects().forEach((_, i) => {
      const selection = async () => {
        if (i === 0) {
          places = fromLast((await chosenObjects(ctx)).map((object) => object.pos));
          if (places.length === 0) return key ? undefined : null;
        }
        const pos = places[i];
        return pos ? { anchor: pos, focus: { ...pos, off: pos.off + OBJECT_LEN } } : null;
      };
      before = run((i === 0 && key) || "text.delete", {}, { selection, ...(before ? { join: true, onlyIf: before } : {}) });
    });
  };
  const openDrawing = (object: DocObject): void => {
    if (object.svg !== null && allowed()) void drawing.open(object);
  };
  const askAlt = options.askAlt ?? ((value: string) => promptText({ title: objectsText("altTitle"), label: objectsText("altLabel"), value }));
  const altText = async (object: DocObject): Promise<void> => {
    const text = await askAlt(object.alt);
    if (ctx.signal.aborted) return;
    ime.focus({ preventScroll: true });
    if (text !== null && text !== object.alt) await run("object.altText", { text });
  };

  const editsInPlace = (object: DocObject): boolean => object.svg !== null || object.kind === "equation";
  /** Invio o il doppio clic su un oggetto che si modifica: il disegno, o la formula nel modulo del vassoio. */
  const edit = (object: DocObject): void => {
    if (object.kind !== "equation") openDrawing(object);
    else if (allowed()) ctx.bus.emit("equation:open");
  };

  function onKey(event: KeyboardEvent): boolean {
    // Solo i tasti premuti nella pagina: nel vassoio, nei pannelli e nell'editor del disegno valgono per chi ha il fuoco.
    if (event.target !== ime || composingKey(event) || event.ctrlKey || event.metaKey || event.altKey) return false;
    const objects = choice.objects();
    const arrow = ARROWS[event.key];
    if (arrow) {
      if (!editable() || !objects.some(floats) || (event.shiftKey && choice.extending())) return false;
      const step = event.shiftKey ? 10 : 1;
      const now = performance.now();
      const by = { dx: arrow[0] * step, dy: arrow[1] * step };
      const join = nudged > 0 && now - nudged < NUDGE_JOIN_MS;
      nudged = now;
      if (!ctx.doc.busy()) {
        void run("arrange.nudge", by, { join, decide: ifChosen(by) });
        return true;
      }
      // Con dei comandi non finiti lo dice il turno: un oggetto si sposta, dal testo il tasto muove il cursore.
      let taken = false;
      void run("arrange.nudge", by, {
        join,
        async decide() {
          const object = await chosenObject(ctx);
          taken = object !== null && (floats(object) || ctx.pane.also().length > 0);
          return taken ? by : null;
        },
      });
      const move = keyAction(event, false, 0);
      if (move?.kind !== "cmd") return true;
      ctx.doc.cmd(move.command, undefined, { decide: () => (taken ? null : move.params) }).then(
        ({ caret }) => caret && !ctx.signal.aborted && revealCaret(ctx, caret),
        (error: unknown) => skipped(error) || console.warn("documenti: il cursore non si è mosso", error),
      );
      return true;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      // Con dei comandi non finiti l'oggetto può non essere più scelto: il testo cancella ciò che lo è al suo turno.
      if (objects.length === 1 && ctx.doc.busy()) return false;
      remove(event.key === "Delete" ? "text.delete" : "text.backspace");
      return true;
    }
    if (event.key === "Enter") {
      // Come sopra: chi scrive guarda al turno, e se è ancora un oggetto lo dice qui (`object:open`).
      if (ctx.doc.busy()) return false;
      // Invio sopra un oggetto non lo sostituisce con un a capo.
      if (objects.length === 1 && objects[0]) edit(objects[0]);
      return true;
    }
    if (isTab(event)) choice.release();
    return false;
  }
  // Ciò che si scrive va dopo l'oggetto, non al suo posto: una lettera non lo cancella.
  const beforeTyping = (): void => {
    if ((choice.objects().length > 0 || choice.pending()) && editable()) choice.release();
  };
  life.listen(ime, "beforeinput", (event) => {
    if (/^insert(Text|ReplacementText|FromDictation)$/.test(event.inputType)) beforeTyping();
  }, { capture: true });
  life.listen(ime, "compositionstart", beforeTyping, { capture: true });
  // Esc più svelto della scelta: l'oggetto preso dai tasti di prima si lascia al suo turno.
  life.listen(ime, "keydown", (event) => {
    if (event.key === "Escape" && !composingKey(event) && ctx.doc.busy() && choice.objects().length === 0 && ctx.keys.depth() === 0 && boxLayer === null && waitLayer === null && !ctx.state.get().hf) choice.release();
  }, { capture: true });

  const pagePoint = (event: { readonly clientX: number; readonly clientY: number }): PagePoint => {
    const rect = stage.getBoundingClientRect();
    const view = ctx.pane.view();
    return pointAt(view, (event.clientX - rect.left) / view.u, (event.clientY - rect.top) / view.u);
  };
  const sheet = (page: number): { readonly w: number; readonly h: number } => {
    const view = ctx.pane.view();
    return { w: stage.clientWidth / view.u, h: view.heights[page] ?? 0 };
  };

  const resize = (event: PointerEvent, object: DocObject, handle: Handle): void => {
    let box: Box = object;
    track(ctx, event, {
      move(dx, dy) {
        box = resized(object, handle, dx, dy, sheet(object.page).w);
        frame.preview(box);
      },
      end() {
        const params = boundsParams(object, box);
        if (Object.keys(params).length > 0) void run("arrange.bounds", params, { decide: ifChosen(params) });
        else frame.preview(null);
      },
      cancel: () => frame.preview(null),
    });
  };
  /** Trascina gli oggetti scelti; senza muoversi era un clic. */
  const drag = (event: PointerEvent, clicked: () => void): void => {
    const objects = choice.objects();
    const free = editable() ? objects.filter(floats) : [];
    const first = objects[0];
    if (free.length === 0 || !first) return clicked();
    const { w, h } = sheet(first.page);
    const boxes = free.map(bounds);
    const start: Box = objects.length > 1 ? around(objects, ctx.pane.view().tops) : first;
    let by = { x: 0, y: 0 };
    track(ctx, event, {
      move(dx, dy) {
        by = moved(boxes, dx, dy, w, h);
        frame.preview({ ...start, x: start.x + by.x, y: start.y + by.y });
      },
      end(far) {
        if (!far) return clicked();
        if (by.x === 0 && by.y === 0) frame.preview(null);
        else {
          // Se l'oggetto non si è ritrovato la selezione è rimasta sul testo: non c'è niente da spostare.
          const several = objects.length > 1;
          const params = several ? { dx: by.x, dy: by.y } : boundsParams(first, { ...first, x: first.x + by.x, y: first.y + by.y });
          void run(several ? "arrange.nudge" : "arrange.bounds", params, { decide: ifChosen(params) });
        }
      },
      cancel: () => frame.preview(null),
    });
  };
  const lasso = (event: PointerEvent, from: PagePoint): void => {
    const add = event.shiftKey ? choice.objects() : [];
    drawLasso(ctx, event, from, (step) => {
      const p = pagePoint(step);
      const view = ctx.pane.view();
      // Il giro resta della pagina dove è cominciato, anche se la mano esce.
      return { x: p.x, y: p.y + (view.tops[p.page] ?? 0) - (view.tops[from.page] ?? 0) };
    }, (ring) => {
      if (ctx.state.get().tool === LASSO_TOOL) ctx.state.set({ tool: null });
      if (ctx.signal.aborted) return;
      if (!ring) {
        const object = pick.at(from);
        if (object) choice.choose([object]);
        return;
      }
      void pick.page(from.page).then((all) => {
        if (ctx.signal.aborted) return;
        const { hf } = ctx.state.get();
        const inside = all.filter((object) => object.kind !== "equation" && object.hf === hf && taken(object, ring));
        const kept = add.filter((one) => one.kind !== "equation" && !inside.some((object) => posKey(object.pos) === posKey(one.pos)));
        if (inside.length > 0) choice.choose([...kept, ...inside]);
        else if (kept.length === 0) choice.release();
      }, () => {});
    });
  };

  const onDown = (event: PointerEvent): boolean => {
    const { mode, tool } = ctx.state.get();
    if (event.pointerType === "touch" || mode === "lettura" || (tool !== null && tool !== LASSO_TOOL)) return false;
    if (drawing.isOpen()) {
      // Un clic fuori vale «Fine». Se c'è da scrivere, il clic non sposta il cursore mentre entra.
      void drawing.finish();
      if (drawing.isOpen()) return true;
    }
    const target = event.target instanceof Element ? event.target : null;
    const p = pagePoint(event);
    const chosen = choice.objects();
    const group = target?.closest(".dx-lsel") ?? null;
    if (event.button === 2) {
      const object = pick.at(p);
      const own = group !== null || chosen.some((one) => one.page === p.page && grabbed(one, p));
      if (!own && !object) return false;
      if (!own && object) choice.choose([object]);
      ime.focus({ preventScroll: true });
      return true;
    }
    if (event.button !== 0) return false;
    const handle = HANDLES.find((name) => name === target?.closest<HTMLElement>(`[data-${DX_ATTR.h}]`)?.dataset[DX_ATTR.h]);
    const first = chosen[0];
    if (handle && first) {
      if (allowed()) resize(event, first, handle);
      return true;
    }
    if (tool === LASSO_TOOL || event.altKey) {
      if (group && !event.altKey) drag(event, () => {});
      else lasso(event, p);
      return true;
    }
    const object = pick.at(p) ?? chosen.find((one) => one.page === p.page && grabbed(one, p)) ?? null;
    if (!object) {
      if (!group) return false;
      drag(event, () => {});
      return true;
    }
    ime.focus({ preventScroll: true });
    if (event.shiftKey) {
      choice.toggle(object);
      return true;
    }
    const key = posKey(object.pos);
    const twice = last !== null && last.key === key && event.timeStamp - last.time < DOUBLE_MS;
    last = twice ? null : { key, time: event.timeStamp };
    if (twice && editsInPlace(object)) {
      edit(object);
      return true;
    }
    // In una casella stretta un clic prende l'oggetto, due ci scrivono.
    if (twice && inNarrowText(object, p)) return false;
    if (!choice.has(object)) choice.choose([object]);
    drag(event, () => {
      if (choice.objects().length > 1) choice.choose([object]);
    });
    return true;
  };
  life.add(ctx.pointer.claim(POINTER_PRIORITY.objects, onDown));

  life.listen(stage, "pointermove", (event) => {
    pointed = null;
    if (event.pointerType === "touch" || event.buttons !== 0) return;
    const { mode, tool } = ctx.state.get();
    if (mode === "lettura" || tool !== null) return;
    pointed = { x: event.clientX, y: event.clientY };
    pick.hover(pagePoint(event));
    showHand();
  });
  life.listen(stage, "pointerleave", () => {
    pointed = null;
  });
  life.add(() => cancelAnimationFrame(hover));

  life.add(mountObjectsMenu(ctx, {
    under(at) {
      const objects = choice.objects();
      if (!at) return objects;
      const p = pagePoint({ clientX: at.x, clientY: at.y });
      if (objects.some((one) => one.page === p.page && grabbed(one, p))) return objects;
      if (objects.length < 2) return [];
      const { tops } = ctx.pane.view();
      const box = around(objects, tops);
      const y = p.y + (tops[p.page] ?? 0) - (tops[objects[0]?.page ?? 0] ?? 0);
      const within = p.x >= box.x && p.x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
      return within ? objects : [];
    },
    frame: frame.el,
    run(command, params) {
      settle = command === "arrange.wrap";
      void run(command, params).then((ok) => {
        if (!ok) settle = false;
      });
    },
    remove,
    openDrawing,
    altText: (object) => void altText(object),
    lasso: () => ctx.state.set({ tool: LASSO_TOOL }),
    refuse: (message) => options.notify(message),
  }));

  life.add(ctx.doc.subscribe(() => choice.refresh(true)));
  life.add(ctx.pane.subscribe(() => {
    choice.refresh();
    watchBox();
  }));
  life.add(ctx.state.subscribe((state, before) => {
    if (state.tool === LASSO_TOOL && before.tool !== LASSO_TOOL) {
      root?.setAttribute(`data-${DX_ATTR.tool}`, LASSO_TOOL);
      // Esc posa il lazo e lascia scelto ciò che lo era.
      toolLayer = ctx.keys.push({ close: () => ctx.state.set({ tool: null }) });
    } else if (before.tool === LASSO_TOOL && state.tool !== LASSO_TOOL) {
      if (root?.getAttribute(`data-${DX_ATTR.tool}`) === LASSO_TOOL) root.removeAttribute(`data-${DX_ATTR.tool}`);
      toolLayer?.();
      toolLayer = null;
    }
    const reading = state.mode === "lettura" && before.mode !== "lettura";
    const other = state.tool !== before.tool && state.tool !== null && state.tool !== LASSO_TOOL;
    if (reading) void drawing.finish();
    if (reading || other) choice.release();
    if (state.mode !== before.mode) watchBox();
  }));
  // Le voci della sezione «Oggetto» del vassoio (`bar/spec.ts`): le stesse del menu.
  // Una descrizione sola per oggetti diversi sbaglierebbe per chi non li vede: con più d'uno si dice, non si prende il primo.
  const only = (): DocObject | undefined => {
    const objects = choice.objects();
    if (objects.length < 2) return objects[0];
    options.notify(objectsText("onlyOne"));
    return undefined;
  };
  life.add(ctx.bus.on("object:alt", () => {
    if (!allowed()) return;
    const object = only();
    if (object) void altText(object);
  }));
  life.add(ctx.bus.on("object:remove", () => remove()));
  life.add(ctx.bus.on("object:open", ({ object }) => {
    if (choice.objects().length < 2 && editsInPlace(object)) edit(object);
  }));
  life.add(ctx.bus.on("drawing:new", () => {
    if (allowed()) void drawing.create();
  }));
  life.add(ctx.bus.on("drawing:open", ({ id }) => {
    const object = only();
    if (object && posKey(object.pos) === id) openDrawing(object);
  }));

  return () => {
    drawing.dispose();
    choice.dispose();
    layer?.();
    boxLayer?.();
    toolLayer?.();
    life.close();
    pick.dispose();
    frame.dispose();
  };
}
