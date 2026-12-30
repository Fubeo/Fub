// La riga Trova e sostituisci del documento (T27): quella comune della cornice
// (`kit/office-bar/find-row.ts`) sulla carta, da `dxFindOpen` e seguenti del
// simulatore (`PLAN-ui/src/docx-cmd.js` 573-654).
//
// I risultati li trova il motore in tutto il documento, coi loro rettangoli
// (`doc.find`), una volta ogni parola e non a ogni tasto. Quello corrente è
// anche la selezione: si chiude la riga e si scrive al suo posto. Cercare non
// cambia niente, quindi si può anche in Lettura e in sola lettura: lì manca
// solo «Sostituisci».
import { createOfficeFindRow, type OfficeFindRowHandle, type OfficeFindStatus } from "../../../kit/office-bar";
import { composingKey } from "../../../kit/ime";
import { springValue } from "../../../moto";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { notify } from "../../../ui/notify";
import type { Disposer, DxPartContext } from "../context";
import { placeLost, skipped } from "../engine/client";
import type { DocFound, DocHit, DocSelection } from "../engine/protocol";
import { boxStyle } from "../geometry";
import { isCollapsed, ordered } from "../input/selection";
import { barText as t } from "./strings";

/** Quanto la tastiera deve stare ferma prima di cercare. */
export const FIND_QUIET_MS = 120;
/** Dove il risultato corrente non è in vista: sotto la riga in alto, troppo vicino al fondo. */
const TOP_PX = 70;
const BOTTOM_PX = 40;
/** A che altezza del riquadro si porta. */
const REVEAL_AT = 0.35;

/**
 * Da dove si conta quando arrivano i risultati: `cursor` dal cursore, e ci si va; `keep` si resta al
 * numero di prima, perché è il documento che è cambiato e la persona non ha chiesto niente.
 */
type Search = "cursor" | "keep";

const NOTHING: Pick<DocFound, "hits" | "total"> = { hits: [], total: 0 };
const reduced = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function mount(ctx: DxPartContext): Disposer {
  const life = openLifetime();
  const host = ctx.layers.content.querySelector<HTMLElement>(".dx-hits");
  let row: OfficeFindRowHandle | null = null;
  let rowLife: Lifetime | null = null;
  let canReplace = false;
  let found = NOTHING;
  let index = -1;
  /** Il documento è cambiato dopo che i risultati sono arrivati: le loro posizioni possono non valere. */
  let stale = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** Cambia a ogni ricerca: la risposta di una ricerca vecchia si scarta. */
  let turn = 0;
  let asking = false;
  let again = false;
  let replacing = false;
  let painted = "";

  const writable = (): boolean => {
    const s = ctx.state.get();
    return !s.readonly && !s.broken && s.mode !== "lettura";
  };
  const blank = (): boolean => !row || row.input.value.trim() === "";
  const status = (): OfficeFindStatus => ({ current: index + 1, total: found.total });
  const back = (): void => ctx.layers.ime.focus({ preventScroll: true });
  const hush = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const paint = (): void => {
    if (!host) return;
    const view = ctx.pane.view();
    const boxes = found.hits.flatMap((hit, i) => hit.rects.map((rect) => ({ style: boxStyle(view, rect), current: i === index })));
    const key = boxes.map(({ style, current }) => `${current ? "!" : ""}${style}`).join("|");
    if (key === painted) return;
    painted = key;
    host.replaceChildren(...boxes.map(({ style, current }) => {
      const box = document.createElement("i");
      box.className = "dx-r";
      box.toggleAttribute("data-cur", current);
      // Dal CSSOM: la CSP dell'app rifiuta l'attributo `style`.
      box.style.cssText = style;
      return box;
    }));
  };

  const show = (next: Pick<DocFound, "hits" | "total">, at: number): void => {
    found = next;
    index = at;
    row?.setStatus(status());
    paint();
  };

  /**
   * Il risultato corrente al turno di chi chiede: se le lettere in fila hanno cambiato il documento lo si
   * cerca di nuovo, e vale se i risultati sono ancora tanti quanti prima; altrimenti `null`.
   */
  const current = (hit: DocHit, word: string): (() => Promise<DocSelection | null>) => {
    const at = index;
    const { total } = found;
    const sure = !ctx.doc.busy();
    return async () => {
      if (sure && !stale) return { anchor: hit.start, focus: hit.end };
      const now = await ctx.doc.find(word, null);
      const same = now.total === total ? now.hits[at] : undefined;
      return same ? { anchor: same.start, focus: same.end } : null;
    };
  };

  /** Il risultato corrente in vista e scelto: `Esc` e si scrive al suo posto. */
  const go = (): void => {
    const hit = found.hits[index];
    if (!hit) return;
    const rect = hit.rects[0];
    if (rect) {
      const view = ctx.pane.view();
      const sc = ctx.pane.scroller;
      const y = ((view.tops[rect.page] ?? 0) + rect.y) * view.u + ctx.layers.stage.offsetTop;
      if (y < sc.scrollTop + TOP_PX || y > sc.scrollTop + sc.clientHeight - BOTTOM_PX) {
        sc.scrollTo({ top: y - sc.clientHeight * REVEAL_AT, behavior: reduced() ? "auto" : "smooth" });
      }
    }
    if (!stale && !ctx.doc.busy()) ctx.pane.setSelection({ anchor: hit.start, focus: hit.end });
    else {
      const find = current(hit, row?.input.value ?? "");
      void ctx.pane.seek(async () => {
        const selection = await find();
        return selection && { selection };
      });
    }
    ctx.doc.caret().catch((error: unknown) => {
      if (!life.closed) console.warn("documenti: il risultato non si è potuto scegliere", error);
    });
  };

  const search = async (how: Search): Promise<void> => {
    hush();
    const mine = ++turn;
    again = false;
    asking = false;
    if (!row || blank()) {
      show(NOTHING, -1);
      return;
    }
    asking = true;
    const sel = ctx.pane.selection();
    try {
      const answer = await ctx.doc.find(row.input.value, sel ? ordered(sel)[0] : null);
      if (mine !== turn) return;
      const last = answer.hits.length - 1;
      stale = false;
      show(answer, how === "keep" ? Math.min(Math.max(index, 0), last) : answer.next ?? Math.min(0, last));
      if (how === "cursor") go();
    } catch (error) {
      if (mine !== turn) return;
      console.warn("documenti: la ricerca non è riuscita", error);
      show(NOTHING, -1);
      notify(t("find.failed"), "guasto", undefined, { slot: "doc-find" });
    } finally {
      if (mine === turn) {
        asking = false;
        if (again) refresh();
      }
    }
  };

  /** Il documento è cambiato: la stessa parola, una ricerca alla volta anche col tasto tenuto giù. */
  const refresh = (): void => {
    again = false;
    if (blank() || replacing || timer !== null) return;
    if (asking) again = true;
    else void search("keep");
  };

  const step = (by: number): OfficeFindStatus => {
    const n = found.hits.length;
    // Invio prima che la ricerca sia partita: si cerca subito.
    if (timer !== null) void search("cursor");
    else if (n > 0) {
      index = (index + by + n) % n;
      paint();
      go();
    }
    return status();
  };

  /** «Annulla» dell'avviso: solo finché la sostituzione è l'ultima modifica, dopo annullerebbe un'altra. */
  const undo = async (revision: number): Promise<void> => {
    if (life.closed || !writable() || (await ctx.doc.state([])).revision !== revision) return;
    await ctx.doc.undo(-1);
  };

  /** Senza più risultati «Sostituisci» e «Tutte» si spengono, e il pulsante spento perde il fuoco: resta nella riga. */
  const keepFocus = (): void => {
    const at = document.activeElement;
    if (row && (at === null || at === document.body || (at instanceof HTMLButtonElement && at.disabled))) row.input.focus({ preventScroll: true });
  };

  const replace = async (to: string, all: boolean): Promise<void> => {
    const hit: DocHit | undefined = found.hits[index];
    if (!row || !hit || replacing || !writable()) return;
    replacing = true;
    hush();
    try {
      // Si sostituisce il risultato che il conto indica, anche se intanto il cursore è andato altrove.
      const outcome = await ctx.doc.cmd(
        all ? "edit.replaceAll" : "edit.replace",
        { text: row.input.value, with: to, special: false },
        { selection: all ? { anchor: hit.start, focus: hit.end } : current(hit, row.input.value) },
      );
      if (!all || life.closed) return;
      const replaced = (outcome.result as { replaced?: unknown } | null)?.replaced;
      const n = typeof replaced === "number" ? replaced : 0;
      notify(
        n === 1 ? t("find.replaced.one") : t("find.replaced", { n: String(n) }),
        "info",
        n === 0 ? undefined : {
          label: t("find.undo"),
          run: () => void undo(outcome.revision).catch((error: unknown) => console.warn("documenti: annulla non è riuscito", error)),
        },
      );
    } catch (error) {
      if (life.closed || skipped(error) || placeLost(error)) return;
      console.warn("documenti: la sostituzione non è riuscita", error);
      notify(t("find.replace_failed"), "guasto");
    } finally {
      replacing = false;
      // Dopo «Sostituisci» il motore è già sul risultato seguente: si riparte da lì.
      if (row) void search(all ? "keep" : "cursor").then(keepFocus);
    }
  };

  const drop = (): void => {
    hush();
    turn += 1;
    asking = false;
    again = false;
    row = null;
    rowLife?.close();
    rowLife = null;
    show(NOTHING, -1);
  };
  life.add(drop);

  const build = (): OfficeFindRowHandle => {
    const own = openLifetime();
    canReplace = writable();
    const made = createOfficeFindRow({
      placeholder: () => t("find.row"),
      canReplace,
      onSearch: status,
      onNext: () => step(1),
      onPrev: () => step(-1),
      onReplaceOne: (to) => {
        void replace(to, false);
        return status();
      },
      onReplaceAll: (to) => {
        void replace(to, true);
        return status();
      },
      onClose: () => {
        drop();
        back();
      },
      lifetime: own,
    });
    // La riga del kit cerca a ogni tasto e direbbe «Nessun risultato» prima della risposta: qui si
    // aspetta la quiete, e il conto cambia con lei.
    own.listen(made.element, "input", (event) => {
      if (event.target !== made.input) return;
      event.stopPropagation();
      hush();
      if (blank()) void search("cursor");
      else timer = setTimeout(() => void search("cursor"), FIND_QUIET_MS);
    }, { capture: true });
    // In cattura: Esc chiuderebbe la riga e andrebbe avanti fino alla shell.
    own.listen(made.element, "keydown", (event) => {
      if (composingKey(event)) return;
      const key = event.key.toLowerCase();
      const ours = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && (key === "f" || key === "h");
      if (key !== "escape" && !ours) return;
      event.preventDefault();
      event.stopPropagation();
      if (ours) void open(key === "h");
      else made.close();
    }, { capture: true });
    ctx.layers.chrome.append(made.element);
    own.add(() => made.element.remove());
    const { style } = made.element;
    springValue({
      spring: "snap",
      initial: 0,
      onUpdate: (v) => {
        style.opacity = v === 1 ? "" : String(Math.min(1, Math.max(0, v * 1.5)));
        style.transform = v === 1 ? "" : `translateY(${-8 * (1 - v)}px)`;
      },
      lifetime: own,
    }).set(1);
    rowLife = own;
    return made;
  };

  /** Ctrl H con la parola già scritta porta a ciò che la sostituisce; senza, prima si scrive cosa cercare. */
  const toReplace = (): void => {
    if (!row || blank()) return;
    row.replaceInput.focus({ preventScroll: true });
    row.replaceInput.select();
  };

  async function open(replaceToo: boolean): Promise<void> {
    if (life.closed || ctx.state.get().broken) return;
    const inRow = row?.element.contains(document.activeElement) === true;
    row ??= build();
    const mine = row;
    const second = mine.element.querySelector<HTMLElement>(".of-fr2");
    mine.open(undefined, replaceToo || second?.hidden === false);
    const before = mine.input.value;
    if (replaceToo && canReplace) toReplace();
    // Una parola scelta nel testo è quella che si vuole cercare; dalla riga vale ciò che c'è scritto.
    if (inRow || isCollapsed(ctx.pane.selection())) return;
    const chosen = await ctx.doc.state([]).then((s) => s.selected, () => null);
    if (row !== mine || chosen === null || chosen.trim() === "" || mine.input.value !== before || chosen === before) return;
    const typing = document.activeElement === mine.input;
    mine.input.value = chosen;
    if (typing) mine.input.select();
    if (replaceToo && canReplace) toReplace();
    void search("cursor");
  }

  /** Si può scrivere adesso e prima no, o il contrario: la riga si rifà con o senza «Sostituisci». */
  const remake = (): void => {
    if (!row || writable() === canReplace) return;
    const word = row.input.value;
    const before = document.activeElement;
    const focused = row.element.contains(before);
    const kept = { found, index };
    drop();
    row = build();
    row.open(word);
    show(kept.found, kept.index);
    if (!focused && before instanceof HTMLElement) before.focus({ preventScroll: true });
    void search("keep");
  };

  life.add(ctx.offer.find(() => {
    if (ctx.state.get().broken) return false;
    void open(false);
    return true;
  }));
  life.add(ctx.bus.on("find:open", ({ replace: too }) => void open(too)));
  // Ctrl F è un comando della shell, che chiama `find` qui sopra; Ctrl H vale solo in un documento.
  life.listen(ctx.layers.root, "keydown", (event) => {
    if (event.defaultPrevented || composingKey(event) || ctx.keys.depth() > 0) return;
    if (event.key.toLowerCase() !== "h" || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    void open(true);
  });
  life.add(ctx.doc.subscribe(() => {
    stale = true;
    refresh();
  }));
  life.add(ctx.pane.subscribe(paint));
  life.add(ctx.state.subscribe((now) => {
    if (now.broken) drop();
    else remake();
  }));

  const close = (): void => life.close();
  ctx.signal.addEventListener("abort", close, { once: true });
  return close;
}
