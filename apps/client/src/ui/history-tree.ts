// L'albero delle versioni nel pannello Cronologia (`fub:history-tree`, Piano 4 T9).
// Porting tipato di `histLayout`, `rails`, `histRows` e avvisi (`PLAN-ui/history.js`).

import {
  acceptsHistoryTree,
  HISTORY_TREE_NS,
  type HistoryTreePayload,
  type HistoryTreeRow,
} from "../host/contract-history";
import { t } from "../i18n/strings";
import {
  formatVersionDay,
  formatVersionTime,
  formatVersionWhen,
  type VersionPreviewHandle,
} from "../state/version-preview";
import { focusLost } from "./a11y";
import { registerCustomRenderer, type OnAction } from "./custom";
import { registerHistoryIcons } from "./history-icons";
import { iconEl } from "./icons";
import { notify } from "./notify";
import { setTooltip } from "./tooltip";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface HistoryBranch {
  readonly lane: number;
  readonly a: number;
  readonly b: number;
  readonly fork: number | null;
}

export interface HistoryLayout {
  readonly vs: readonly HistoryTreeRow[];
  readonly row: ReadonlyMap<number, number>;
  readonly lane: ReadonlyMap<number, number>;
  readonly live: ReadonlySet<number>;
  readonly branches: readonly HistoryBranch[];
  readonly lanes: number;
  readonly headRow: number;
  readonly kids: ReadonlyMap<number, readonly HistoryTreeRow[]>;
}

/// Calcola le corsie (`lane`), la linea viva (`live`) e i rami (`branches`) di
/// un albero di versioni, identico a `histLayout` di `PLAN-ui/history.js`.
export function computeHistoryLayout(
  versions: readonly HistoryTreeRow[],
  headTs?: number,
): HistoryLayout {
  const vs = [...versions].sort((a, b) => b.ts - a.ts);
  const byTs = new Map<number, HistoryTreeRow>(vs.map((v) => [v.ts, v]));
  const row = new Map<number, number>(vs.map((v, i) => [v.ts, i]));
  const kids = new Map<number, HistoryTreeRow[]>();
  for (const v of vs) {
    if (v.parent !== undefined) {
      let list = kids.get(v.parent);
      if (!list) {
        list = [];
        kids.set(v.parent, list);
      }
      list.push(v);
    }
  }

  // Senza testa (ci sono solo copie tenute da un conflitto) nessuna versione è
  // quella di adesso: la più recente dà soltanto il tronco a cui appoggiarsi.
  const head = headTs !== undefined && byTs.has(headTs) ? headTs : undefined;
  const trunk = head ?? vs[0]?.ts;
  const lane = new Map<number, number>();
  const live = new Set<number>();
  let top = trunk;

  // Le madri arrivano da un provider, e possono girare in tondo: una versione
  // che ha già la sua corsia chiude la catena.
  if (trunk !== undefined) {
    for (let cur = byTs.get(trunk); cur && !lane.has(cur.ts); cur = cur.parent !== undefined ? byTs.get(cur.parent) : undefined) {
      lane.set(cur.ts, 0);
      if (head !== undefined) live.add(cur.ts);
    }
    if (top !== undefined) {
      for (let child = (kids.get(top) ?? [])[0]; child && !lane.has(child.ts); child = (kids.get(child.ts) ?? [])[0]) {
        lane.set(child.ts, 0);
        top = child.ts;
      }
    }
  }

  const branches: HistoryBranch[] = [];
  if (vs.length > 0) {
    branches.push({
      lane: 0,
      a: top !== undefined ? (row.get(top) ?? 0) : 0,
      b: vs.length - 1,
      fork: null,
    });
  }

  for (const v of vs) {
    if (lane.has(v.ts)) continue;
    const chain = new Set<HistoryTreeRow>();
    let x: HistoryTreeRow | undefined = v;
    while (x && !lane.has(x.ts) && !chain.has(x)) {
      chain.add(x);
      x = x.parent !== undefined ? byTs.get(x.parent) : undefined;
    }
    // Un giro non si stacca da nessun'altra versione.
    if (x && chain.has(x)) x = undefined;
    const a = row.get(v.ts) ?? 0;
    const b = x ? (row.get(x.ts) ?? vs.length - 1) : vs.length - 1;
    let l = 1;
    while (branches.some((br) => br.lane === l && !(br.b <= a || br.a >= b))) {
      l += 1;
    }
    for (const c of chain) lane.set(c.ts, l);
    branches.push({ lane: l, a, b, fork: x ? x.ts : null });
  }

  const lanes = branches.length > 0 ? Math.max(...branches.map((b) => b.lane)) + 1 : 1;
  const headRow = head !== undefined ? (row.get(head) ?? 0) : -1;
  return { vs, row, lane, live, branches, lanes, headRow, kids };
}

function buildRailsSvg(doc: Document, layout: HistoryLayout, index: number, v: HistoryTreeRow | null): SVGSVGElement {
  const X = (l: number) => 7 + l * 13;
  const living = layout.headRow >= 0;
  const W = layout.lanes * 13 + 2;
  const cy = 14;

  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "history-rails");
  svg.setAttribute("width", String(W));
  svg.setAttribute("viewBox", `0 0 ${W} 28`);
  svg.setAttribute("aria-hidden", "true");

  const addPath = (d: string, liveCls = false) => {
    const p = doc.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    if (liveCls) p.setAttribute("class", "live");
    svg.append(p);
  };

  for (const br of layout.branches) {
    const x = X(br.lane);
    if (br.lane === 0) {
      if (index < br.a || index > br.b || !v) continue;
      if (index > br.a) addPath(`M${x} 0V${cy}`, living && index > layout.headRow);
      if (index < br.b) addPath(`M${x} ${cy}V28`, living && index >= layout.headRow);
    } else if (index >= br.a && index < br.b) {
      if (index > br.a) addPath(`M${x} 0V${cy}`);
      addPath(`M${x} ${cy}V28`);
    } else if (index === br.b && br.fork !== null) {
      const xp = X(layout.lane.get(br.fork) ?? 0);
      addPath(`M${x} 0V${cy - 7}Q${x} ${cy} ${x - 7} ${cy}H${xp + 5}`);
    }
  }

  const addCircle = (cx: number, y: number, r: number, cls?: string) => {
    const c = doc.createElementNS(SVG_NS, "circle");
    c.setAttribute("cx", String(cx));
    c.setAttribute("cy", String(y));
    c.setAttribute("r", String(r));
    if (cls) c.setAttribute("class", cls);
    svg.append(c);
  };

  if (!v) {
    addCircle(X(0), cy - 5, 1);
    addCircle(X(0), cy, 1);
    addCircle(X(0), cy + 5, 1);
    return svg;
  }

  const x = X(layout.lane.get(v.ts) ?? 0);
  const head = index === layout.headRow;
  if (head) addCircle(x, cy, 7, "halo");
  const dotCls = head ? "head" : v.note ? "kept" : layout.live.has(v.ts) ? "live" : undefined;
  addCircle(x, cy, head ? 4 : 3.5, dotCls);
  return svg;
}

export interface HistoryTreeDeps {
  readonly previewPort?: () => VersionPreviewHandle | null;
  readonly onRevealHistory?: () => void;
  readonly now?: () => number;
  readonly notifyFn?: typeof notify;
}

const expandedDocs = new Set<string>();
const seenByDoc = new Map<string, Set<number>>();
let firstBranchTold = false;

// Ogni disegno su una `VersionPreviewHandle` incrementa il proprio turno:
// `ui/node.ts` disegna il nodo nuovo prima di smontare il vecchio (`reconcile`),
// quindi lo smontaggio del turno superato non deve chiudere l'anteprima appena
// aggiornata dal turno nuovo.
const portGeneration = new WeakMap<VersionPreviewHandle, number>();

let activeUndoKey: string | null = null;
let activeUndoNotice: { dismiss?: () => void } | null = null;
let undoRenderGen = 0;

export function resetHistoryTreeStateForTests(): void {
  expandedDocs.clear();
  seenByDoc.clear();
  firstBranchTold = false;
  activeUndoNotice?.dismiss?.();
  activeUndoNotice = null;
  activeUndoKey = null;
  undoRenderGen = 0;
}

function syncBoxCount(host: HTMLElement, count: number): void {
  const badge = host.closest(".box")?.querySelector<HTMLElement>(":scope > header.box-h > .box-n");
  if (badge) badge.textContent = String(count);
}

export function renderHistoryTree(
  host: HTMLElement,
  payload: HistoryTreePayload,
  onAction: OnAction,
  deps: HistoryTreeDeps = {},
): () => void {
  const docObj = host.ownerDocument;
  const nowMs = deps.now?.() ?? Date.now();
  const notifyUser = deps.notifyFn ?? notify;
  const layout = computeHistoryLayout(payload.versions, payload.head);
  const previewTs = payload.preview?.ts ?? null;

  // Rilevazione del primo ramo della sessione (solo quando un nuovo ts si attacca a un genitore già biforcato)
  const seen = seenByDoc.get(payload.doc);
  if (!seen) {
    seenByDoc.set(payload.doc, new Set(payload.versions.map((v) => v.ts)));
  } else {
    let forked = false;
    for (const v of payload.versions) {
      if (!seen.has(v.ts)) {
        seen.add(v.ts);
        if (v.parent !== undefined && (layout.kids.get(v.parent)?.length ?? 0) >= 2) {
          forked = true;
        }
      }
    }
    if (forked && !firstBranchTold) {
      firstBranchTold = true;
      notifyUser(t("history.firstBranchToast"), "info", {
        label: t("history.show"),
        run: () => deps.onRevealHistory?.(),
      });
    }
  }

  // Avviso «Annulla» dopo un ripristino (deduplicato tra ridisegni con lo stesso undo)
  const myUndoGen = ++undoRenderGen;
  if (payload.undo) {
    const undo = payload.undo;
    const key = `${payload.doc}:${undo.ts}`;
    if (activeUndoKey !== key) {
      activeUndoNotice?.dismiss?.();
      activeUndoKey = key;
      const when = formatVersionWhen(undo.ts, nowMs);
      const maybe = notifyUser(t("history.restoredToast", { when }), "info", {
        label: t("history.undo"),
        run: () => onAction(undo.action, []),
      }) as unknown;
      activeUndoNotice =
        maybe && typeof maybe === "object" && "dismiss" in maybe
          ? (maybe as { dismiss?: () => void })
          : null;
    }
  } else if (activeUndoKey !== null) {
    activeUndoNotice?.dismiss?.();
    activeUndoNotice = null;
    activeUndoKey = null;
  }

  // Anteprima nella pagina (T7)
  const port = deps.previewPort?.() ?? null;
  const myPortGen = port ? (portGeneration.get(port) ?? 0) + 1 : 0;
  if (port) {
    portGeneration.set(port, myPortGen);
    if (payload.preview) {
      port.show(payload.preview, payload.doc, onAction);
    } else if (port.isOpen()) {
      port.hide();
    }
  }

  // Preserva il fuoco sulla stessa versione per `ts` se il pannello si ridisegna.
  // La riga piegata vale per la più vecchia delle sue versioni: le nuove si
  // aggiungono dall'altro capo, e la piega che cresce resta la stessa.
  const activeBefore = docObj.activeElement instanceof HTMLElement ? docObj.activeElement : null;
  const focusedRow = activeBefore?.closest<HTMLElement>("[data-hv], [data-hfold]") ?? null;
  const focusedTs = focusedRow?.dataset.hv ?? focusedRow?.dataset.hfold ?? null;

  const list = docObj.createElement("div");
  list.className = "history-tree";

  const isQuiet = (v: HistoryTreeRow, i: number): boolean =>
    layout.lane.get(v.ts) === 0 &&
    i > layout.headRow + 1 &&
    !v.note &&
    !(layout.kids.get(v.ts) ?? []).some((c) => layout.lane.get(c.ts) !== 0) &&
    v.parent !== undefined &&
    v.ts !== previewTs;

  // La riga che mostra ogni versione: la sua, o quella piegata che la contiene.
  const rowOf = new Map<string, HTMLElement>();

  const renderRows = () => {
    list.replaceChildren();
    rowOf.clear();
    let lastDay = "";
    const openAll = expandedDocs.has(payload.doc);

    for (let i = 0; i < layout.vs.length; i++) {
      const v = layout.vs[i]!;
      if (!openAll && isQuiet(v, i)) {
        let j = i;
        while (j < layout.vs.length && isQuiet(layout.vs[j]!, j)) j += 1;
        if (j - i >= 3) {
          const oldest = layout.vs[j - 1]!;
          const sameDay = formatVersionDay(oldest.ts, nowMs) === formatVersionDay(v.ts, nowMs);
          const from = sameDay ? formatVersionTime(oldest.ts) : formatVersionDay(oldest.ts, nowMs);
          const to = sameDay ? formatVersionTime(v.ts) : formatVersionDay(v.ts, nowMs);

          const foldRow = docObj.createElement("div");
          foldRow.className = "history-row is-folded";
          foldRow.setAttribute("role", "button");
          foldRow.tabIndex = 0;
          foldRow.dataset.hmore = "1";
          foldRow.dataset.hfold = String(oldest.ts);
          for (const folded of layout.vs.slice(i, j)) rowOf.set(String(folded.ts), foldRow);
          foldRow.append(buildRailsSvg(docObj, layout, i, null));
          const lbl = docObj.createElement("span");
          lbl.className = "lbl";
          lbl.textContent = t("history.foldedRange", { n: String(j - i), from, to });
          foldRow.append(lbl);

          const expand = () => {
            const hadFocus = foldRow.contains(docObj.activeElement);
            expandedDocs.add(payload.doc);
            renderRows();
            // La riga premuta non c'è più: il fuoco va alla prima che ha aperto.
            if (hadFocus) rowOf.get(String(v.ts))?.focus();
          };
          foldRow.addEventListener("click", expand);
          pressAsClick(foldRow);

          list.append(foldRow);
          lastDay = formatVersionDay(oldest.ts, nowMs);
          i = j - 1;
          continue;
        }
      }

      const day = formatVersionDay(v.ts, nowMs);
      const head = i === layout.headRow;
      const viewing = previewTs === v.ts;
      const when = formatVersionWhen(v.ts, nowMs);

      const rowEl = docObj.createElement("div");
      rowEl.className = "history-row";
      rowEl.setAttribute("role", "button");
      rowEl.tabIndex = 0;
      rowEl.dataset.hv = String(v.ts);
      rowOf.set(String(v.ts), rowEl);
      if (head) {
        rowEl.dataset.head = "";
        rowEl.setAttribute("aria-current", "true");
      }
      if (viewing) {
        rowEl.dataset.view = "";
      }
      rowEl.setAttribute(
        "aria-label",
        `${t("history.versionOf", { when })}${head ? t("history.currentSuffix") : ""}${v.note ? `, ${v.note}` : ""}`,
      );

      rowEl.append(buildRailsSvg(docObj, layout, i, v));

      const timeEl = docObj.createElement("time");
      timeEl.textContent = formatVersionTime(v.ts);
      rowEl.append(timeEl);

      if (day !== lastDay) {
        const dayEl = docObj.createElement("span");
        dayEl.className = "day";
        dayEl.textContent = day;
        rowEl.append(dayEl);
      }

      const lblEl = docObj.createElement("span");
      lblEl.className = "lbl";
      if (v.note) {
        const b = docObj.createElement("b");
        b.textContent = v.note;
        lblEl.append(b);
      } else if (head) {
        lblEl.textContent = t("history.youAreHere");
      }
      rowEl.append(lblEl);

      if ((v.add ?? 0) > 0 || (v.del ?? 0) > 0) {
        const deltaEl = docObj.createElement("span");
        deltaEl.className = "history-delta";
        if ((v.add ?? 0) > 0) {
          const p = docObj.createElement("span");
          p.className = "p";
          p.textContent = `+${v.add}`;
          deltaEl.append(p);
        }
        if ((v.del ?? 0) > 0) {
          const m = docObj.createElement("span");
          m.className = "m";
          m.textContent = `−${v.del}`;
          deltaEl.append(m);
        }
        rowEl.append(deltaEl);
      }

      if (!head && v.restore) {
        const actions = docObj.createElement("span");
        actions.className = "history-actions";
        // Il simulatore (`history.js` 116) mette qui un `<button>`, ma la riga
        // è già un pulsante e un controllo dentro un controllo i lettori di
        // schermo non lo sanno dire. Resta la scorciatoia del mouse; da
        // tastiera e a voce si ripristina dalla versione aperta (Invio sulla
        // riga), che ha il suo «Ripristina».
        const btn = docObj.createElement("span");
        btn.className = "titlebar-btn";
        btn.dataset.hrestore = String(v.ts);
        btn.setAttribute("aria-hidden", "true");
        setTooltip(btn, t("history.restore"));
        const ico = iconEl("version-restore");
        if (ico) btn.append(ico);
        const restoreRef = v.restore;
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onAction(restoreRef, []);
        });
        actions.append(btn);
        rowEl.append(actions);
      }

      const activate = () => {
        if (head || viewing) {
          if (payload.preview) onAction(payload.preview.close, []);
          else port?.hide();
          return;
        }
        onAction(v.open, []);
      };
      rowEl.addEventListener("click", activate);
      pressAsClick(rowEl);

      list.append(rowEl);
      lastDay = day;
    }
  };

  renderRows();
  host.replaceChildren(list);
  syncBoxCount(host, payload.versions.length);

  // `ui/node.ts` monta il nuovo `.ui-custom` prima di inserirlo nel DOM con
  // `replaceWith`: contatore nel riquadro e fuoco si riallineano al microtask.
  let disposed = false;
  queueMicrotask(() => {
    if (disposed || !list.isConnected) return;
    syncBoxCount(host, payload.versions.length);
    // Solo se il ridisegno l'ha perso davvero: chi è altrove ci resta.
    if (focusedTs && focusLost()) rowOf.get(focusedTs)?.focus();
  });

  return () => {
    disposed = true;
    if (undoRenderGen === myUndoGen) {
      activeUndoNotice?.dismiss?.();
      activeUndoNotice = null;
      activeUndoKey = null;
    }
    if (port && portGeneration.get(port) === myPortGen && port.isOpen()) {
      port.dispose();
    }
    list.remove();
  };
}

/// Invio e Spazio su una riga-pulsante fanno ciò che fa un pulsante vero: un
/// click, che chi ascolta la riga (o una prova di accessibilità) vede come
/// quello del mouse. Solo sulla riga stessa: il tasto premuto sul pulsante
/// «Ripristina» dentro di lei resta suo e non apre la versione.
function pressAsClick(row: HTMLElement): void {
  row.addEventListener("keydown", (ev) => {
    if (ev.target !== row || (ev.key !== "Enter" && ev.key !== " ")) return;
    ev.preventDefault();
    row.click();
  });
}

let registered = false;

export function registerHistoryTreeRenderer(deps: HistoryTreeDeps = {}): void {
  if (registered) return;
  registered = true;
  registerHistoryIcons();
  registerCustomRenderer(
    HISTORY_TREE_NS,
    (host, payload, onAction) => renderHistoryTree(host, payload as HistoryTreePayload, onAction, deps),
    acceptsHistoryTree,
  );
}
