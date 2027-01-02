// La vista grafo del vault (`fub:graph`, Piano 5 T19): orchestra barra, legenda,
// tela, gesti, plancia «Modifica», elenco accessibile e stati caricamento/vuoto/errore.

import { openHintSource } from "../editors/core/hints";
import type { GrafoChart, GraphLayout } from "../grafo/chart";
import { loadConf } from "../grafo/config";
import { attachGraphGestures } from "../grafo/gestures";
import type { NodeMeta } from "../grafo/paint/types";
import { pathNoteRemoved, pathNoteRenamed } from "../grafo/path";
import { createPathView, type PathView } from "../grafo/path-view";
import { readGraphPayload } from "../grafo/payload";
import { errorText } from "../host/errors";
import { onLanguage, plural, t } from "../i18n/strings";
import { pageName } from "../rules/mirrored";
import { openWikilink } from "../state/document-controller";
import { openDocumentBeside } from "../state/document-controller-open";
import { onEvent } from "../state/kernel";
import { pane, panes } from "../state/layout";
import { on, openVaultRoot } from "../state/store";
import { registerCustomRenderer, type OnAction } from "../ui/custom";
import { Lifetime } from "../ui/lifetime";
import { notify } from "../ui/notify";
import { Race } from "../ui/race";
import { warmups } from "../ui/warmup";
import { createGraphBar, SEED } from "./graph-bar";
import { createBenchLive, type BenchLive } from "./graph-bench-live";
import { mountGraphCommands } from "./graph-commands";
import { createGraphLegend } from "./graph-legend";
import { mountLocalGraph } from "./graph-local";
import { focusedGraphPane, registerGraphPane, type GraphPaneEntry } from "./graph-pane";

type GraphEngine = typeof import("../grafo/lazy");

export const GRAPH_NS = "fub:graph";
const OPEN = "open";
const DOC = "doc";
const TAG = "tag";

const PAGE_SIZE = 50;

let lastDocument: string | null = null;
/// I semi dei grafi locali disegnati, e come si chiamano adesso: il provider
/// salva il percorso scelto, e una nota rinominata col grafo aperto o chiuso lo
/// lascia indietro.
const seeds = new Map<string, string>();
/// Il vault di `lastDocument` e di `seeds`: in un altro lo stesso percorso è
/// un'altra nota. Si guarda la radice e non il segnale `vault`, che arriva dopo
/// la prima nota della finestra ritrovata.
let memoryVault: string | undefined;
/// Le barre montate: «Attorno a» dice la nota di `lastDocument`.
const scopeBars = new Set<() => void>();
/// Il grafo com'era quando la sua linguetta si è chiusa, col vault a cui
/// appartiene: in un altro vault una nota con lo stesso percorso è un'altra.
let remembered: { vault: string | undefined; layout: GraphLayout } | undefined;
const chartsByPane = new WeakMap<GraphPaneEntry, GrafoChart>();

export function activeGraphChart(): GrafoChart | null {
  const entry = focusedGraphPane();
  return entry ? (chartsByPane.get(entry) ?? null) : null;
}

function rememberVault(): void {
  const vault = openVaultRoot();
  if (vault === memoryVault) return;
  memoryVault = vault;
  lastDocument = null;
  seeds.clear();
}

function recentDocument(): string | null {
  rememberVault();
  return lastDocument;
}

function activated(doc: string | null): void {
  rememberVault();
  if (doc) lastDocument = doc;
}

function documentRenamed({ from, to }: { from: string; to: string }): void {
  for (const [saved, current] of seeds) if (current === from) seeds.set(saved, to);
  pathNoteRenamed(from, to);
  if (lastDocument !== from) return;
  lastDocument = to;
  for (const sync of scopeBars) sync();
}

function documentRemoved({ id }: { id: string }): void {
  pathNoteRemoved(id);
  if (lastDocument !== id) return;
  lastDocument = null;
  for (const sync of scopeBars) sync();
}

export function mountGraph(lifetime: Lifetime): void {
  lifetime.add(on("active-doc", activated));
  // Col fuoco sul grafo nessuna nota è attiva, e `active-doc` tace: la nota
  // rinominata o eliminata restava quella di «Attorno a».
  lifetime.add(onEvent("document_renamed", documentRenamed));
  lifetime.add(onEvent("entry_renamed", documentRenamed));
  lifetime.add(onEvent("document_removed", documentRemoved));
  lifetime.add(onEvent("entry_removed", documentRemoved));
  lifetime.add(
    on("vault", () => {
      for (const sync of scopeBars) sync();
    }),
  );
  registerCustomRenderer(GRAPH_NS, renderGraph);
  mountLocalGraph(lifetime);
  mountGraphCommands(lifetime);
  lifetime.add(
    warmups.register(async (next) => {
      await next();
      const engine: GraphEngine = await import("../grafo/lazy");
      await engine.warmGraph(next);
    }),
  );
}

function openDocuments(): Set<string> {
  const out = new Set<string>();
  for (const id of panes()) {
    const p = pane(id);
    if (!p) continue;
    for (const tab of p.tabs) {
      if (tab.k === "doc") out.add(tab.doc);
    }
  }
  return out;
}

function renderGraph(host: HTMLElement, payload: unknown, onAction: OnAction): () => void {
  const data = readGraphPayload(payload);
  const conf = loadConf();
  const life = new Lifetime();
  const doc = host.ownerDocument;

  const prevHost = {
    position: host.style.position,
    display: host.style.display,
    flexDirection: host.style.flexDirection,
    flex: host.style.flex,
    minHeight: host.style.minHeight,
  };
  host.style.position = "relative";
  host.style.display = "flex";
  host.style.flexDirection = "column";
  host.style.flex = "1 1 auto";
  host.style.minHeight = "0";

  const root = doc.createElement("div");
  // Classe CSS `.graph`: derivata da `GRAPH_NS` così il file non scrive il letterale dell'id della view (`graph_has_two_halves.rs`).
  root.className = GRAPH_NS.split(":")[1]!;
  root.dataset.mode = "esplora";
  root.dataset.cur = "hand";

  const body = doc.createElement("div");
  body.className = "gbody";

  const stage = doc.createElement("div");
  stage.className = "gstage";
  stage.tabIndex = 0;
  stage.setAttribute("role", "application");
  stage.setAttribute("aria-label", t("grafo.stage.label"));
  stage.setAttribute("aria-busy", "true");

  const meterEl = doc.createElement("div");
  meterEl.className = "gmeter";
  meterEl.setAttribute("aria-hidden", "true");
  meterEl.hidden = true;

  const stateBox = doc.createElement("div");
  stateBox.className = "graph-state";
  stateBox.hidden = true;

  const statusEl = doc.createElement("div");
  statusEl.className = "graph-status";
  statusEl.setAttribute("role", "status");
  statusEl.setAttribute("aria-live", "polite");

  // Elenco accessibile paginato a 50 nodi (D3), fuori dal hit-testing della tela.
  const listDetails = doc.createElement("details");
  listDetails.className = "graph-list";
  const listSummary = doc.createElement("summary");
  listSummary.className = "graph-list-summary";
  listSummary.textContent = t("grafo.list.label");
  const listItems = doc.createElement("ul");
  listItems.className = "graph-list-items";
  listItems.setAttribute("aria-label", t("grafo.list.label"));
  const listPager = doc.createElement("div");
  listPager.className = "graph-list-page";
  listPager.hidden = true;
  listDetails.append(listSummary, listItems, listPager);

  let chart: GrafoChart | null = null;
  let live: BenchLive | null = null;
  let pathView: PathView | null = null;
  let currentSay = "";
  let lastGroupNames: readonly string[] = [];
  let listPage = 0;
  const vault = openVaultRoot();
  let disposed = false;

  const act = (action: string, p: Record<string, unknown>): void => {
    // Il seme scelto adesso è quello, anche se un altro di quel nome se n'è andato.
    const chosen = p[DOC];
    if (action === SEED && typeof chosen === "string") seeds.set(chosen, chosen);
    onAction({ action, payload: p }, []);
  };

  const renderLegend = (): void => {
    if (!chart || lastGroupNames.length === 0) {
      legend.render([], [], null);
      return;
    }
    const st = chart.state();
    const counts = new Array<number>(lastGroupNames.length).fill(0);
    for (const m of st.meta) {
      if (m.g >= 0 && m.g < counts.length) counts[m.g]! += 1;
    }
    legend.render(lastGroupNames, counts, st.only);
  };

  const bar = createGraphBar(
    {
      data: () => data,
      seedDoc: () => data.local?.seed ?? recentDocument(),
      onAction: act,
      onFilterInput: (q) => chart?.setFilter(q),
      onShuffle: () => chart?.shuffle(),
      onZoom: (factor) => chart?.zoomBy(factor, undefined, undefined, true),
      onFit: () => {
        if (pathView) pathView.layer.frame = false;
        chart?.fitAll(true);
      },
      focusStage: () => stage.focus({ preventScroll: true }),
    },
    life,
  );

  const legend = createGraphLegend((idx) => {
    if (!chart) return;
    const next = chart.state().only === idx ? null : idx;
    chart.isolateGroup(next);
    renderLegend();
  }, life);

  stage.append(legend.element, meterEl, stateBox);
  body.append(stage);
  root.append(bar.element, body, statusEl, listDetails);
  host.replaceChildren(root);

  let retranslateState = (): void => {};
  const setCenterState = (kind: "loading" | "empty" | "error" | "none", onRetry?: () => void): void => {
    retranslateState = () => setCenterState(kind, onRetry);
    if (kind === "none") {
      stateBox.hidden = true;
      stateBox.replaceChildren();
      return;
    }
    const p = doc.createElement("p");
    p.textContent =
      kind === "loading"
        ? t("grafo.state.loading")
        : kind === "empty"
          ? t("grafo.empty")
          : t("grafo.state.error");
    if (kind === "error" && onRetry) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "gbtn";
      btn.textContent = t("grafo.state.retry");
      btn.addEventListener("click", onRetry);
      stateBox.replaceChildren(p, btn);
    } else {
      stateBox.replaceChildren(p);
    }
    stateBox.hidden = false;
  };

  // Il disegno resta quello letto finché non si chiede di rifarlo: una nota
  // rinominata intanto si apre, e si segna aperta, col nome di adesso.
  const renamed = new Map<string, string>();
  const pathOf = (node: string): string => renamed.get(node) ?? node;
  const nodeOf = (doc: string | null): string | null => {
    for (const [node, path] of renamed) if (path === doc) return node;
    return doc;
  };
  const openNodes = (): Set<string> => {
    const open = openDocuments();
    const out = new Set(open);
    for (const node of renamed.keys()) out.delete(node);
    for (const [node, path] of renamed) if (open.has(path)) out.add(node);
    return out;
  };
  const followRename = ({ from, to }: { from: string; to: string }): void => {
    // Un nome può cambiare più volte, e lo stesso cambio arriva da due eventi.
    const moved = [...renamed].find(([, path]) => path === from)?.[0];
    if (moved !== undefined) renamed.set(moved, to);
    else if (!renamed.has(from) && ![...renamed.values()].includes(to)) renamed.set(from, to);
    chart?.setOpen(openNodes());
  };
  life.add(onEvent("document_renamed", followRename));
  life.add(onEvent("entry_renamed", followRename));

  const openNoteById = (id: string, beside: boolean): void => {
    if (beside) void openDocumentBeside(pathOf(id), "row");
    else act(OPEN, { [DOC]: pathOf(id) });
  };

  const openNode = (node: NodeMeta, beside: boolean): void => {
    if (node.fake) {
      notify(t("grafo.say.fake.toast"));
      return;
    }
    if (node.kind === "tag") {
      act(OPEN, { [TAG]: node.id.slice(1) });
      return;
    }
    if (node.kind === "ghost") {
      void openWikilink(node.id).catch((err) => notify(errorText(err), "guasto"));
      return;
    }
    if (node.kind === "file") {
      notify(t("grafo.say.file.toast", { title: node.t || pageName(node.id) }));
      return;
    }
    openNoteById(node.id, beside);
  };

  // Il segno si sposta sui bottoni che ci sono: rifarli a un clic cominciato su
  // uno di loro (il fuoco lascia il grafo) perderebbe il clic.
  const markFocused = (): void => {
    const focused = chart?.focusedNode() ?? null;
    for (const btn of listItems.querySelectorAll<HTMLElement>(".graph-list-open")) {
      if (focused !== null && btn.dataset.node === focused) btn.setAttribute("aria-current", "true");
      else btn.removeAttribute("aria-current");
    }
  };

  const drawList = (): void => {
    const nodes = data.nodes;
    const pages = Math.max(1, Math.ceil(nodes.length / PAGE_SIZE));
    if (listPage >= pages) listPage = pages - 1;
    const start = listPage * PAGE_SIZE;
    const slice = nodes.slice(start, start + PAGE_SIZE);

    if (slice.length === 0) {
      const li = doc.createElement("li");
      li.className = "graph-list-empty";
      li.textContent = t("grafo.list.empty");
      listItems.replaceChildren(li);
      listPager.hidden = true;
      return;
    }

    const frag = doc.createDocumentFragment();
    for (const id of slice) {
      const li = doc.createElement("li");
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "graph-list-open";
      const label = data.tags.has(id) ? id : pageName(id);
      btn.textContent = label;
      btn.dataset.node = id;
      btn.setAttribute("aria-label", t("grafo.list.open", { doc: label }));
      btn.addEventListener("click", (ev) => {
        if (data.tags.has(id)) {
          act(OPEN, { [TAG]: id.slice(1) });
        } else if (data.missing.has(id)) {
          void openWikilink(id).catch((err) => notify(errorText(err), "guasto"));
        } else if (data.assets.has(id)) {
          notify(t("grafo.say.file.toast", { title: label }));
        } else {
          openNoteById(id, ev.ctrlKey || ev.metaKey);
        }
      });
      li.append(btn);
      frag.append(li);
    }
    listItems.replaceChildren(frag);
    markFocused();

    if (pages > 1) {
      const prevBtn = doc.createElement("button");
      prevBtn.type = "button";
      prevBtn.textContent = t("grafo.list.previous");
      prevBtn.disabled = listPage === 0;
      prevBtn.addEventListener("click", () => {
        listPage = Math.max(0, listPage - 1);
        drawList();
      });

      const info = doc.createElement("span");
      info.className = "graph-list-info";
      info.textContent = t("grafo.list.page", { page: listPage + 1, pages });

      const nextBtn = doc.createElement("button");
      nextBtn.type = "button";
      nextBtn.textContent = t("grafo.list.next");
      nextBtn.disabled = listPage >= pages - 1;
      nextBtn.addEventListener("click", () => {
        listPage = Math.min(pages - 1, listPage + 1);
        drawList();
      });

      const remaining = nodes.length - (start + slice.length);
      if (remaining > 0) {
        const more = doc.createElement("span");
        more.className = "graph-list-more";
        more.textContent = plural(remaining, "grafo.list.more.one", "grafo.list.more");
        listPager.replaceChildren(prevBtn, info, nextBtn, more);
      } else {
        listPager.replaceChildren(prevBtn, info, nextBtn);
      }
      listPager.hidden = false;
    } else {
      listPager.hidden = true;
      listPager.replaceChildren();
    }
  };
  drawList();

  const paneEntry = registerGraphPane(root, {
    setMode: (m) => live?.setMode(m),
    note: () => {
      if (chart) {
        const st = chart.state();
        const sel = st.sel >= 0 ? st.meta[st.sel] : undefined;
        if (sel && sel.kind === "note" && !sel.fake) return pathOf(sel.id);
        const foc = st.focus >= 0 ? st.meta[st.focus] : undefined;
        if (foc && foc.kind === "note" && !foc.fake) return pathOf(foc.id);
      }
      return data.local?.seed ?? recentDocument();
    },
  });
  life.add(() => paneEntry.dispose());
  life.listen(root, "pointerdown", () => paneEntry.touch());
  life.listen(root, "focusin", () => paneEntry.touch());

  const hints = openHintSource(() =>
    currentSay ? { id: "grafo", items: [{ keys: [], say: currentSay }] } : null,
  );
  life.add(() => hints.close());

  const loadRace = new Race();
  life.add(() => loadRace.cancel());

  const startEngine = (): void => {
    stage.setAttribute("aria-busy", "true");
    setCenterState("loading");
    void loadRace.last(async (expected) => {
      const loaded = await expected(
        import("../grafo/lazy").catch((err: unknown) => ({ failed: err })),
      );
      if (disposed) return;
      if ("failed" in loaded) {
        stage.removeAttribute("aria-busy");
        setCenterState("error", startEngine);
        notify(errorText(loaded.failed), "guasto");
        return;
      }
      try {
        const engine: GraphEngine = loaded;

        engine.noteGraphOpened();
        const created = engine.createGrafoChart({
          conf,
          layout: remembered?.vault === vault ? remembered?.layout : undefined,
          events: {
            say: (text) => {
              currentSay = text;
              statusEl.textContent = text;
              paneEntry.update({ say: text });
              hints.changed(true);
            },
            count: (c) => paneEntry.update({ count: c }),
            groups: (names) => {
              lastGroupNames = names;
              renderLegend();
            },
            phase: (p) => live?.phase(p),
            meter: (m) => live?.meter(m),
            select: () => live?.sync(),
            pins: () => live?.sync(),
            pick: (node, beside) => openNode(node, beside),
            focus: (id) => {
              const at = id === null ? -1 : data.nodes.indexOf(id);
              const page = Math.floor(at / PAGE_SIZE);
              if (at < 0 || page === listPage) markFocused();
              else {
                listPage = page;
                drawList();
              }
            },
          },
        });
        chart = created;
        chartsByPane.set(paneEntry, created);

        created.mount(stage);
        created.setData(data);
        created.setSeed(data.local?.seed ?? nodeOf(recentDocument()));
        created.setOpen(openNodes());

        pathView = createPathView({
          stage,
          chart: created,
          isLocalScope: () => data.local !== null,
          switchToAllScope: () => act(SEED, { [DOC]: "" }),
          seedNote: () => data.local?.seed ?? recentDocument(),
          lifetime: life,
        });
        created.setPath(pathView.layer);
        pathView.onRebuild();

        stage.removeAttribute("aria-busy");
        setCenterState(data.nodes.length === 0 ? "empty" : "none");

        live = createBenchLive({
          root,
          stage,
          meter: meterEl,
          chart: created,
          pane: paneEntry,
          conf,
          open: openNoteById,
          lifetime: life,
        });
        body.append(live.element);

        attachGraphGestures(
          {
            stage,
            chart: created,
            onPathTo: (index) => pathView?.pathTo(index),
            onClearPath: () => pathView?.clear() ?? false,
          },
          life,
        );
      } catch (err) {
        if (disposed) return;
        stage.removeAttribute("aria-busy");
        setCenterState("error", startEngine);
        notify(errorText(err), "guasto");
      }
    });
  };

  startEngine();

  life.add(
    on("layout", () => {
      chart?.setOpen(openNodes());
    }),
  );

  life.add(
    on("active-doc", (activeId) => {
      activated(activeId);
      chart?.setSeed(data.local?.seed ?? nodeOf(recentDocument()));
      bar.sync();
    }),
  );

  // Il grafo intero non si ridisegna da solo (la nota in testa a
  // `crates/fub-features/src/graph.rs`): dice che il vault è cambiato e
  // aspetta il gesto. Dentro un lotto (decisione 0011) `index_updated` non
  // arriva, arriva `batch_ended` una volta sola: tanti file creati fuori da
  // Fub sono un lotto, e senza la seconda riga il bottone non compariva.
  const stale = () => {
    bar.setIndexStale(true);
    followSeed();
  };
  // La nota di mezzo rinominata si porta dietro il suo grafo: il seme nuovo si
  // dice al provider, ma a indice fatto, o il grafo tornerebbe vuoto.
  const followSeed = (): void => {
    const seed = data.local?.seed;
    const current = seed === undefined ? undefined : seeds.get(seed);
    if (!disposed && current !== undefined && current !== seed) act(SEED, { [DOC]: current });
  };
  rememberVault();
  if (data.local && !seeds.has(data.local.seed)) seeds.set(data.local.seed, data.local.seed);
  queueMicrotask(followSeed);
  scopeBars.add(bar.sync);
  life.add(() => scopeBars.delete(bar.sync));
  life.add(onEvent("index_updated", stale));
  life.add(onEvent("batch_ended", stale));

  life.add(
    onLanguage(() => {
      stage.setAttribute("aria-label", t("grafo.stage.label"));
      listSummary.textContent = t("grafo.list.label");
      listItems.setAttribute("aria-label", t("grafo.list.label"));
      bar.sync();
      drawList();
      chart?.refreshSay();
      retranslateState();
    }),
  );

  return () => {
    if (disposed) return;
    disposed = true;
    if (chart) {
      remembered = { vault, layout: chart.snapshot() };
      chartsByPane.delete(paneEntry);
      chart.unmount();
      chart = null;
    }
    live = null;
    life.close();
    root.remove();
    host.style.position = prevHost.position;
    host.style.display = prevHost.display;
    host.style.flexDirection = prevHost.flexDirection;
    host.style.flex = prevHost.flex;
    host.style.minHeight = prevHost.minHeight;
  };
}
