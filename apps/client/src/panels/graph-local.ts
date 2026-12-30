// Pannello del grafo locale nella barra destra (`fub:graph-local`, Piano 5 T16).
// Porting tipato di `PLAN-ui/vicini.js`: anelli SVG, planata fluida con parcheggio a microtask,
// etichette senza sovrapposizioni, tastiera e linea di metro della strada più corta.

import { useGrafoIcons } from "../grafo/icons";
import { GROUP_TOKENS } from "../grafo/paint/styles";
import { askPath, clearPath, currentPath, onPathChange, selectPath, setPath, type GraphPath, type PathDir } from "../grafo/path";
import { lgvAnim, lgvPaint, type LocalAnimHandle, type LocalEdgeSprite, type LocalNodeSprite } from "../grafo/vicini/anim";
import { layoutRings } from "../grafo/vicini/layout";
import { readWalk, type Walk, type WalkDir } from "../grafo/vicini/walk";
import { onLanguage, plural, resolvedLanguage, t } from "../i18n/strings";
import { createSegm, type SegmHandle } from "../kit/segm";
import { pageName } from "../rules/mirrored";
import { openDocumentBeside } from "../state/document-controller-open";
import { reducedMotion } from "../theme/reduced-motion";
import { registerCustomRenderer, type OnAction } from "../ui/custom";
import { iconEl } from "../ui/icons";
import { Lifetime } from "../ui/lifetime";
import { attachTooltip, setTooltip } from "../ui/tooltip";
import { lgvLabApply, lgvLabels, lgvLabelTight, lgvText, type LabelStageMetrics } from "./graph-local-labels";
import { showGraph } from "./graph-show";

export const GRAPH_LOCAL_NS = "fub:graph-local";

const OPEN = "open";
const DOC = "doc";
const DEPTH = "depth";
const DIRECTION = "direction";

const SVG_NS = "http://www.w3.org/2000/svg";
const fmt = (n: number): string => n.toFixed(1);
const fmtInt = (n: number): string => new Intl.NumberFormat(resolvedLanguage(), { maximumFractionDigits: 0 }).format(n);

const DIR_TO_WIRE: Record<WalkDir, "outbound" | "inbound" | "both"> = {
  out: "outbound",
  in: "inbound",
  both: "both",
};

const ARROW_DIRS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowDown: [0, 1],
  ArrowUp: [0, -1],
};

function makeIcon(name: string, size?: number): SVGElement | null {
  const svg = iconEl(name);
  if (!svg) return null;
  svg.classList.add("ico");
  if (size !== undefined) {
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
  }
  return svg;
}

function folderRank(groups: ReadonlyMap<string, string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const folder of groups.values()) {
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  const ordered = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8);
  const rank = new Map<string, number>();
  ordered.forEach(([folder], idx) => rank.set(folder, idx));
  return rank;
}

function folderTint(id: string, groups: ReadonlyMap<string, string>, rank: ReadonlyMap<string, number>): string {
  const folder = groups.get(id);
  if (folder === undefined) return "var(--graph-node)";
  const idx = rank.get(folder);
  if (idx === undefined) return "var(--graph-node)";
  const fallback = GROUP_TOKENS[idx] ?? "--accent";
  return `var(--g${idx + 1}, var(${fallback}, var(--accent)))`;
}

function createNodeElements(doc: Document, id: string): Pick<LocalNodeSprite, "g" | "c" | "h" | "t"> {
  const g = doc.createElementNS(SVG_NS, "g");
  g.setAttribute("class", "lgv-n");
  g.setAttribute("role", "button");
  g.setAttribute("tabindex", "-1");
  g.dataset.lgvId = id;

  const h = doc.createElementNS(SVG_NS, "circle");
  h.setAttribute("class", "lgv-h");
  h.setAttribute("r", "9");

  const c = doc.createElementNS(SVG_NS, "circle");
  c.setAttribute("class", "lgv-d");
  c.setAttribute("r", "5");

  g.append(h, c);

  const label = doc.createElementNS(SVG_NS, "text");
  label.setAttribute("class", "lgv-l");

  return { g, c, h, t: label };
}

interface LocalSkeleton {
  readonly el: HTMLDivElement;
  readonly life: Lifetime;
  readonly ctl: HTMLDivElement;
  readonly depthLabel: HTMLSpanElement;
  readonly depthSegm: SegmHandle;
  readonly dirSegm: SegmHandle;
  readonly stage: HTMLDivElement;
  readonly svg: SVGSVGElement;
  readonly ringsG: SVGGElement;
  readonly edgesG: SVGGElement;
  readonly nodesG: SVGGElement;
  readonly labelsG: SVGGElement;
  readonly foot: HTMLDivElement;
  readonly sayEl: HTMLSpanElement;
  readonly goBtn: HTMLButtonElement;
  readonly pathEl: HTMLDivElement;
  readonly nodes: Map<string, LocalNodeSprite>;
  readonly edges: Map<string, LocalEdgeSprite>;
  readonly ro: ResizeObserver | null;
  owner: HTMLElement | null;
  parent: HTMLElement | null;
  onAction: OnAction;
  walk: Walk | null;
  rank: Map<string, number>;
  W: number;
  H: number;
  font: string;
  sig: string;
  msig: string;
  focus: string | null;
  tmp: string | null;
  anim: LocalAnimHandle | null;
  metroLife: Lifetime | null;
  destroyed: boolean;
  update(walk: Walk, onAction: OnAction, animate: boolean): void;
  destroy(): void;
}

const parked: LocalSkeleton[] = [];
let depthIdSeq = 0;

function createSkeleton(doc: Document, initialOnAction: OnAction): LocalSkeleton {
  const life = new Lifetime();
  const el = doc.createElement("div");
  el.className = "lgv";

  const ctl = doc.createElement("div");
  ctl.className = "lgv-ctl";

  const row = doc.createElement("div");
  row.className = "lgv-r";
  const depthLabelId = `lgv-dl-${++depthIdSeq}`;
  const depthLabel = doc.createElement("span");
  depthLabel.id = depthLabelId;
  depthLabel.textContent = t("grafo.local.depth");

  const skelRef: { current: LocalSkeleton | null } = { current: null };

  const depthSegm = createSegm({
    label: t("grafo.local.depth"),
    choices: [1, 2, 3].map((v) => ({ value: String(v), label: String(v) })),
    value: "1",
    onChange: (v) => {
      const n = Number(v);
      if (n === 1 || n === 2 || n === 3) {
        skelRef.current?.onAction({ action: DEPTH, payload: { [DEPTH]: n } }, []);
      }
    },
    lifetime: life,
  });
  depthSegm.element.classList.add("lgv-depth");
  depthSegm.element.removeAttribute("aria-label");
  depthSegm.element.setAttribute("aria-labelledby", depthLabelId);
  const syncDepthAria = () => {
    depthLabel.textContent = t("grafo.local.depth");
    depthSegm.element.querySelectorAll<HTMLButtonElement>("button[data-v]").forEach((btn) => {
      const n = Number(btn.dataset.v);
      btn.setAttribute("aria-label", plural(n, "grafo.local.hops.one", "grafo.local.hops.other"));
    });
  };
  syncDepthAria();
  row.append(depthLabel, depthSegm.element);

  const dirSegm = createSegm({
    label: t("grafo.dir.label"),
    choices: [
      { value: "outbound", label: t("grafo.dir.outbound") },
      { value: "inbound", label: t("grafo.dir.inbound") },
      { value: "both", label: t("grafo.dir.both") },
    ],
    value: "both",
    onChange: (v) => {
      if (v === "outbound" || v === "inbound" || v === "both") {
        skelRef.current?.onAction({ action: DIRECTION, payload: { [DIRECTION]: v } }, []);
      }
    },
    lifetime: life,
  });
  dirSegm.element.classList.add("lgv-dir");
  const syncDirLabels = () => {
    dirSegm.element.setAttribute("aria-label", t("grafo.dir.label"));
    const map: Record<string, string> = {
      outbound: t("grafo.dir.outbound"),
      inbound: t("grafo.dir.inbound"),
      both: t("grafo.dir.both"),
    };
    dirSegm.element.querySelectorAll<HTMLButtonElement>("button[data-v]").forEach((btn) => {
      const v = btn.dataset.v;
      if (v && map[v]) btn.textContent = map[v]!;
    });
  };

  ctl.append(row, dirSegm.element);

  const stage = doc.createElement("div");
  stage.className = "lgv-stage";
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "lgv-svg");
  svg.setAttribute("role", "group");

  const ringsG = doc.createElementNS(SVG_NS, "g");
  ringsG.setAttribute("class", "lgv-rings");
  ringsG.setAttribute("aria-hidden", "true");
  const edgesG = doc.createElementNS(SVG_NS, "g");
  edgesG.setAttribute("class", "lgv-es");
  edgesG.setAttribute("aria-hidden", "true");
  const nodesG = doc.createElementNS(SVG_NS, "g");
  nodesG.setAttribute("class", "lgv-ns");
  const labelsG = doc.createElementNS(SVG_NS, "g");
  labelsG.setAttribute("class", "lgv-ls");
  labelsG.setAttribute("aria-hidden", "true");

  svg.append(ringsG, edgesG, nodesG, labelsG);
  stage.append(svg);

  const foot = doc.createElement("div");
  foot.className = "lgv-foot";
  const sayEl = doc.createElement("span");
  sayEl.className = "lgv-say";
  sayEl.setAttribute("aria-live", "polite");

  const goBtn = doc.createElement("button");
  goBtn.type = "button";
  goBtn.className = "lgv-go";
  goBtn.dataset.lgv = "path";
  const routeIco = makeIcon("grafo-route", 14);
  const goSpan = doc.createElement("span");
  goSpan.textContent = t("grafo.local.path_btn");
  if (routeIco) goBtn.append(routeIco);
  goBtn.append(goSpan);
  life.add(attachTooltip(goBtn, t("grafo.local.path_tip")));

  foot.append(sayEl, goBtn);

  const pathEl = doc.createElement("div");
  pathEl.className = "lgv-path";
  pathEl.hidden = true;

  el.append(ctl, stage, foot, pathEl);

  const nodes = new Map<string, LocalNodeSprite>();
  const edges = new Map<string, LocalEdgeSprite>();

  const stageMetrics = (): LabelStageMetrics => ({
    width: skel.W,
    height: skel.H,
    fontFamily: skel.font || "sans-serif",
  });

  const nodeSays = (id: string): string => {
    const wk = skel.walk;
    if (!wk) return pageName(id);
    const d = wk.d.get(id);
    const title = pageName(id);
    if (!d) return title;
    const hops = plural(d, "grafo.local.hops.one", "grafo.local.hops.other");
    const parent = wk.via.get(id);
    if (d === 1 && parent) {
      const edge = wk.edges.find((e) => e.a === parent && e.b === id);
      const how = edge
        ? edge.fw && edge.bw
          ? t("grafo.dir.both")
          : edge.fw
            ? t("grafo.dir.outbound")
            : t("grafo.dir.inbound")
        : t("grafo.dir.both");
      return `${title} · ${hops} · ${how}`;
    }
    return parent ? `${title} · ${hops} · ${pageName(parent)}` : `${title} · ${hops}`;
  };

  const renderSay = (): void => {
    const wk = skel.walk;
    if (!wk) return;
    const hovered = skel.tmp ? nodes.get(skel.tmp) : undefined;
    const shown = Math.max(0, wk.d.size - 1);
    let text: string;
    if (hovered && hovered.to === 1 && skel.tmp !== wk.seed) {
      text = nodeSays(skel.tmp!);
    } else if (wk.total > shown) {
      text = t("grafo.local.more", { shown: fmtInt(shown), total: fmtInt(wk.total) });
    } else if (shown > 0) {
      text =
        wk.depth > 1
          ? plural(shown, "grafo.local.within.one", "grafo.local.within.other", {
              hops: plural(wk.depth, "grafo.local.hops.one", "grafo.local.hops.other"),
            })
          : plural(shown, "grafo.local.near.one", "grafo.local.near.other");
    } else {
      text =
        wk.dir === "out"
          ? t("grafo.local.empty_out")
          : wk.dir === "in"
            ? t("grafo.local.empty_in")
            : t("grafo.local.empty_both");
    }

    const pieces = text.split(" · ");
    const frag = doc.createDocumentFragment();
    pieces.forEach((piece, i) => {
      if (i > 0) frag.append(doc.createTextNode(" "));
      const span = doc.createElement("span");
      if (i > 0) span.className = "lgv-nw";
      span.textContent = i > 0 ? `· ${piece}` : piece;
      frag.append(span);
    });
    sayEl.replaceChildren(frag);
  };

  const rove = (): void => {
    for (const s of nodes.values()) {
      s.g.setAttribute("tabindex", s.id === skel.focus ? "0" : "-1");
    }
  };

  const setTmp = (id: string | null, again = false): void => {
    if (skel.tmp === id && !again) return;
    if (skel.tmp) {
      const prev = nodes.get(skel.tmp);
      if (prev && prev.tmpLab) {
        prev.tmpLab = null;
        prev.t.classList.remove("lgv-lt");
        lgvLabApply(prev, prev.lab);
      }
    }
    skel.tmp = id;
    const s = id ? nodes.get(id) : undefined;
    if (s && s.to === 1 && skel.W > 0 && skel.H > 0) {
      const placed = lgvLabelTight(s, pageName(s.id), stageMetrics());
      s.tmpLab = placed;
      lgvText(s, placed);
      s.t.classList.add("on", "lgv-lt");
      s.t.parentNode?.append(s.t);
    }
    lgvPaint(nodes, edges);
    renderSay();
  };

  const place = (animate: boolean, first: boolean): void => {
    const wk = skel.walk;
    if (!wk || skel.W <= 0 || skel.H <= 0) return;
    const L = layoutRings(wk, skel.W, skel.H, pageName);

    for (const s of nodes.values()) s.to = 0;
    for (const [id, [x, y]] of L.pos) {
      const d = wk.d.get(id) ?? 0;
      let s = nodes.get(id);
      if (!s) {
        const parentId = wk.via.get(id);
        const par = (parentId ? nodes.get(parentId) : undefined) ?? nodes.get(wk.seed);
        const sx = animate && par ? par.x : x;
        const sy = animate && par ? par.y : y;
        const els = createNodeElements(doc, id);
        s = {
          id,
          d,
          x: sx,
          y: sy,
          o: 0,
          r: 2,
          tx: x,
          ty: y,
          to: 1,
          tr: d === 0 ? 7.5 : d === 1 ? 5.5 : d === 2 ? 4.25 : 3.5,
          fx: sx,
          fy: sy,
          fo: 0,
          fr: 2,
          lab: { on: false },
          ...els,
        };
        nodes.set(id, s);
        nodesG.append(s.g);
        labelsG.append(s.t);
      }
      s.tx = x;
      s.ty = y;
      s.to = 1;
      s.d = d;
      s.tr = d === 0 ? 7.5 : d === 1 ? 5.5 : d === 2 ? 4.25 : 3.5;
      s.g.classList.toggle("lgv-c", d === 0);
      s.t.classList.toggle("lgv-lc", d === 0);
      s.g.style.setProperty("--lgv-f", d === 0 ? "var(--accent)" : folderTint(id, wk.groups, skel.rank));
      s.g.setAttribute("aria-label", nodeSays(id));
    }

    for (const e of edges.values()) e.to = 0;
    for (const edge of wk.edges) {
      let sprite = edges.get(edge.k);
      if (!sprite) {
        const path = doc.createElementNS(SVG_NS, "path");
        path.setAttribute("class", "lgv-e");
        sprite = { a: edge.a, b: edge.b, fw: edge.fw, bw: edge.bw, o: 0, to: 1, fo: 0, el: path };
        edges.set(edge.k, sprite);
        edgesG.append(path);
      }
      sprite.fw = edge.fw;
      sprite.bw = edge.bw;
      sprite.to = 1;
    }

    const ringNodes = L.radii.map(([rx, ry]) => {
      const ell = doc.createElementNS(SVG_NS, "ellipse");
      ell.setAttribute("cx", fmt(L.cx));
      ell.setAttribute("cy", fmt(L.cy));
      ell.setAttribute("rx", fmt(rx));
      ell.setAttribute("ry", fmt(ry));
      return ell;
    });
    ringsG.replaceChildren(...ringNodes);

    lgvLabels(nodes, pageName, stageMetrics());
    if (!skel.focus || !nodes.has(skel.focus) || nodes.get(skel.focus)!.to < 1) {
      skel.focus = wk.seed;
    }
    rove();
    renderSay();

    skel.anim?.cancel();
    const dur = animate && !first && !reducedMotion() ? 260 : 0;
    skel.anim = lgvAnim(
      {
        nodes,
        edges,
        applyLabel: lgvLabApply,
        onEnd: () => {
          if (skel.tmp) setTmp(skel.tmp, true);
        },
      },
      dur,
    );
  };

  const renderMetro = (path: GraphPath): void => {
    const seed = skel.walk?.seed ?? "";
    const sig = `${path.ids.join("|")}#${seed}#${resolvedLanguage()}`;
    if (sig === skel.msig) return;
    skel.msig = sig;

    const activeEl = doc.activeElement instanceof HTMLElement && pathEl.contains(doc.activeElement) ? doc.activeElement : null;
    const prevKey = activeEl?.dataset.lgvGo ?? activeEl?.dataset.lgv ?? null;

    skel.metroLife?.close();
    const mLife = new Lifetime();
    skel.metroLife = mLife;

    const L = path.ids.length - 1;
    const hopMeta: Record<PathDir, readonly [string, string]> = {
      "→": ["↓", t("grafo.path.hop_out")],
      "←": ["↑", t("grafo.path.hop_in")],
      "↔": ["↕", t("grafo.path.hop_both")],
    };

    const head = doc.createElement("div");
    head.className = "lgv-ph";
    const headText = doc.createElement("span");
    const bold = doc.createElement("b");
    bold.textContent = t("grafo.path.title");
    const stepsSmall = doc.createElement("small");
    stepsSmall.textContent = plural(L, "grafo.path.steps.one", "grafo.path.steps.other");
    headText.append(bold, doc.createTextNode(" "), stepsSmall);

    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "lgv-x";
    closeBtn.dataset.lgv = "x";
    closeBtn.setAttribute("aria-label", t("grafo.path.remove"));
    mLife.add(attachTooltip(closeBtn, t("grafo.path.remove.tip")));
    const closeIco = makeIcon("close", 14);
    if (closeIco) closeBtn.append(closeIco);
    head.append(headText, closeBtn);

    const ol = doc.createElement("ol");
    ol.className = "lgv-metro";

    const groups = skel.walk?.groups ?? new Map<string, string>();
    path.ids.forEach((id, j) => {
      const li = doc.createElement("li");
      li.className = "lgv-st";
      const isHere = id === seed;
      const isEnd = j === 0 || j === L;
      if (isHere) li.classList.add("here");
      if (isEnd) li.classList.add("end");

      const btn = doc.createElement("button");
      btn.type = "button";
      btn.dataset.lgvGo = id;
      if (isHere) btn.setAttribute("aria-current", "location");
      btn.style.setProperty("--lgv-f", isHere ? "var(--accent)" : folderTint(id, groups, skel.rank));

      const dot = doc.createElement("i");
      dot.className = "lgv-dot";
      dot.setAttribute("aria-hidden", "true");

      const label = doc.createElement("span");
      label.className = "lgv-t";
      label.textContent = pageName(id);

      btn.append(dot, label);
      if (isHere) {
        const hereTag = doc.createElement("small");
        hereTag.textContent = t("grafo.local.here");
        btn.append(hereTag);
      }
      li.append(btn);

      if (j < L) {
        const dir = path.dirs[j] ?? "↔";
        const [arrow, labelText] = hopMeta[dir];
        const hop = doc.createElement("span");
        hop.className = "lgv-hop";
        const ico = doc.createElement("i");
        ico.setAttribute("aria-hidden", "true");
        ico.textContent = arrow;
        hop.append(ico, doc.createTextNode(labelText));
        li.append(hop);
      }

      ol.append(li);
    });

    const showBtn = doc.createElement("button");
    showBtn.type = "button";
    showBtn.className = "lgv-show";
    showBtn.dataset.lgv = "show";
    const graphIco = makeIcon("graph", 14);
    const showSpan = doc.createElement("span");
    showSpan.textContent = t("grafo.local.show_in_graph");
    if (graphIco) showBtn.append(graphIco);
    showBtn.append(showSpan);

    pathEl.replaceChildren(head, ol, showBtn);

    if (prevKey) {
      const target = pathEl.querySelector<HTMLElement>(
        `[data-lgv-go="${CSS.escape(prevKey)}"], [data-lgv="${CSS.escape(prevKey)}"]`,
      );
      target?.focus({ preventScroll: true });
    }
  };

  /// La nota accanto al nome del riquadro (`lgvCount` del prototipo): le note
  /// intorno, anche quelle oltre il taglio, o i passi della strada accesa.
  const syncBoxCount = (): void => {
    const path = currentPath();
    writeBoxCount(skel.owner, path ? path.ids.length - 1 : (skel.walk?.total ?? 0));
  };

  const syncPathMode = (): void => {
    const path = currentPath();
    syncBoxCount();
    const hasPath = path !== null;
    ctl.hidden = hasPath;
    stage.hidden = hasPath;
    foot.hidden = hasPath;
    pathEl.hidden = !hasPath;
    if (path) {
      renderMetro(path);
    } else {
      skel.msig = "";
      skel.metroLife?.close();
      skel.metroLife = null;
      pathEl.replaceChildren();
    }
  };

  const measureAndPlace = (animate: boolean): void => {
    const r = stage.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && (Math.abs(r.width - skel.W) >= 1 || Math.abs(r.height - skel.H) >= 1)) {
      const first = skel.W === 0;
      skel.W = r.width;
      skel.H = r.height;
      svg.setAttribute("viewBox", `0 0 ${fmt(skel.W)} ${fmt(skel.H)}`);
      place(animate, first);
    } else if (skel.W > 0 && skel.H > 0) {
      place(animate, false);
    }
  };

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver === "function") {
    ro = new ResizeObserver(() => {
      if (skel.destroyed) return;
      const r = stage.getBoundingClientRect();
      if (!r.width || !r.height || (Math.abs(r.width - skel.W) < 1 && Math.abs(r.height - skel.H) < 1)) return;
      const first = skel.W === 0;
      skel.W = r.width;
      skel.H = r.height;
      svg.setAttribute("viewBox", `0 0 ${fmt(skel.W)} ${fmt(skel.H)}`);
      place(false, first);
    });
    ro.observe(stage);
  }
  life.add(() => ro?.disconnect());

  const openNote = (id: string, beside: boolean): void => {
    if (beside) void openDocumentBeside(id, "row");
    else skel.onAction({ action: OPEN, payload: { [DOC]: id } }, []);
  };

  life.listen(svg, "click", (ev: MouseEvent) => {
    const g = ev.target instanceof Element ? ev.target.closest<SVGGElement>(".lgv-n") : null;
    const id = g?.dataset.lgvId;
    if (!id || !skel.walk) return;
    if (ev.shiftKey) {
      if (id !== skel.walk.seed) void selectPath(skel.walk.seed, id);
      return;
    }
    openNote(id, ev.ctrlKey || ev.metaKey);
  });

  life.listen(svg, "pointerover", (ev: PointerEvent) => {
    const g = ev.target instanceof Element ? ev.target.closest<SVGGElement>(".lgv-n") : null;
    if (g?.dataset.lgvId) setTmp(g.dataset.lgvId);
  });

  life.listen(svg, "pointerleave", () => {
    const focused = doc.activeElement instanceof Element ? doc.activeElement.closest<SVGGElement>(".lgv-n") : null;
    setTmp(focused?.dataset.lgvId ?? null);
  });

  // focusin/focusout sul riquadro HTML, non sull'elemento SVG: Chromium rende
  // raggiungibile col Tab un elemento SVG che ha ascoltatori di fuoco, e il
  // Tab si fermava sul disegno vuoto prima del nodo (banco accessibilità).
  life.listen(stage, "focusin", (ev: FocusEvent) => {
    const g = ev.target instanceof Element ? ev.target.closest<SVGGElement>(".lgv-n") : null;
    if (g?.dataset.lgvId) {
      skel.focus = g.dataset.lgvId;
      rove();
      setTmp(skel.focus);
    }
  });

  let focusOutTimer: ReturnType<typeof setTimeout> | undefined;
  life.add(() => {
    if (focusOutTimer !== undefined) clearTimeout(focusOutTimer);
  });
  life.listen(stage, "focusout", () => {
    if (focusOutTimer !== undefined) clearTimeout(focusOutTimer);
    focusOutTimer = setTimeout(() => {
      focusOutTimer = undefined;
      if (!skel.destroyed && !svg.contains(doc.activeElement)) setTmp(null);
    }, 0);
  });

  life.listen(svg, "keydown", (ev: KeyboardEvent) => {
    const cur = skel.focus ? nodes.get(skel.focus) : undefined;
    if (!cur || !skel.walk) return;
    const dir = ARROW_DIRS[ev.key];
    if (dir) {
      const [ux, uy] = dir;
      let best: LocalNodeSprite | null = null;
      let bestScore = Infinity;
      for (const other of nodes.values()) {
        if (other === cur || other.to < 1) continue;
        const dx = other.tx - cur.tx;
        const dy = other.ty - cur.ty;
        const along = dx * ux + dy * uy;
        const off = Math.abs(dx * uy - dy * ux);
        if (along > 2) {
          const score = along + off * 2.2;
          if (score < bestScore) {
            bestScore = score;
            best = other;
          }
        }
      }
      if (best) best.g.focus();
    } else if (ev.key === "Home") {
      nodes.get(skel.walk.seed)?.g.focus();
    } else if (ev.key === "Enter" || ev.key === " ") {
      // Un nodo è un `role="button"`: Invio e Spazio producono il suo clic, e
      // il clic fa il resto (apre la nota, con Maiusc la strada), come per un
      // pulsante vero. Così chi ascolta i clic li vede anche da tastiera.
      cur.g.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          shiftKey: ev.shiftKey,
          ctrlKey: ev.ctrlKey,
          metaKey: ev.metaKey,
          altKey: ev.altKey,
        }),
      );
    } else {
      return;
    }
    ev.preventDefault();
    ev.stopPropagation();
  });

  life.listen(el, "click", (ev) => {
    const btn = ev.target instanceof Element ? ev.target.closest<HTMLElement>("[data-lgv], [data-lgv-go]") : null;
    if (!btn || !el.contains(btn)) return;
    if (btn.dataset.lgvGo) {
      openNote(btn.dataset.lgvGo, ev.ctrlKey || ev.metaKey);
      return;
    }
    const act = btn.dataset.lgv;
    if (act === "path") {
      void askPath(skel.walk?.seed ?? null).then((found) => {
        if (found && !skel.destroyed) {
          const focusFrame = requestAnimationFrame(() => {
            if (!skel.destroyed && !pathEl.hidden) {
              pathEl.querySelector<HTMLElement>("[data-lgv-go]")?.focus({ preventScroll: true });
            }
          });
          life.add(() => cancelAnimationFrame(focusFrame));
        }
      });
    } else if (act === "x") {
      clearPath();
      goBtn.focus({ preventScroll: true });
    } else if (act === "show") {
      // Chiesta di nuovo, la strada torna nuova per il grafo grande: se lì è
      // fuori da «Attorno a», il grafo passa a «Tutto» invece di tacerla.
      const path = currentPath();
      if (path) setPath({ ...path });
      showGraph();
    }
  });

  life.listen(el, "keydown", (ev) => {
    if (ev.key === "Escape" && currentPath()) {
      ev.preventDefault();
      ev.stopPropagation();
      clearPath();
      goBtn.focus({ preventScroll: true });
    }
  });

  life.add(
    onPathChange(() => {
      if (skel.destroyed) return;
      syncPathMode();
      if (!currentPath() && skel.walk) measureAndPlace(false);
    }),
  );

  life.add(
    onLanguage(() => {
      if (skel.destroyed) return;
      syncDepthAria();
      syncDirLabels();
      goSpan.textContent = t("grafo.local.path_btn");
      setTooltip(goBtn, t("grafo.local.path_tip"));
      if (skel.walk) {
        svg.setAttribute("aria-label", pageName(skel.walk.seed));
        for (const s of nodes.values()) s.g.setAttribute("aria-label", nodeSays(s.id));
        renderSay();
      }
      if (currentPath()) {
        skel.msig = "";
        renderMetro(currentPath()!);
      }
    }),
  );

  const skel: LocalSkeleton = {
    el,
    life,
    ctl,
    depthLabel,
    depthSegm,
    dirSegm,
    stage,
    svg,
    ringsG,
    edgesG,
    nodesG,
    labelsG,
    foot,
    sayEl,
    goBtn,
    pathEl,
    nodes,
    edges,
    ro,
    owner: null,
    parent: null,
    onAction: initialOnAction,
    walk: null,
    rank: new Map(),
    W: 0,
    H: 0,
    font: "",
    sig: "",
    msig: "",
    focus: null,
    tmp: null,
    anim: null,
    metroLife: null,
    destroyed: false,
    update(walk, nextOnAction, animate) {
      skel.onAction = nextOnAction;
      depthSegm.set(String(walk.depth), false);
      dirSegm.set(DIR_TO_WIRE[walk.dir], false);
      skel.rank = folderRank(walk.groups);
      if (el.isConnected) skel.font = getComputedStyle(el).fontFamily || "sans-serif";
      const prevSeed = skel.walk?.seed ?? null;
      const sig = `${walk.seed}|${walk.depth}|${walk.dir}|${walk.total}|${walk.edges.map((e) => `${e.k}:${e.fw ? 1 : 0}${e.bw ? 1 : 0}`).join(",")}`;
      skel.walk = walk;
      syncPathMode();
      if (sig === skel.sig) return;
      if (prevSeed !== walk.seed) skel.focus = walk.seed;
      skel.sig = sig;
      svg.setAttribute("aria-label", pageName(walk.seed));
      measureAndPlace(animate && !currentPath());
    },
    destroy() {
      if (skel.destroyed) return;
      skel.destroyed = true;
      skel.anim?.cancel();
      skel.anim = null;
      skel.ro?.disconnect();
      skel.metroLife?.close();
      skel.metroLife = null;
      skel.life.close();
      skel.el.remove();
    },
  };

  skelRef.current = skel;
  return skel;
}

function writeBoxCount(host: HTMLElement | null, count: number): void {
  const badge = host?.closest(".box")?.querySelector<HTMLElement>(":scope > header.box-h > .box-n");
  if (badge) badge.textContent = count > 0 ? String(count) : "";
}

function sweepParked(): void {
  while (parked.length > 0) {
    const skel = parked.shift()!;
    if (skel.owner === null) skel.destroy();
  }
}

function claimParked(parent: HTMLElement | null): LocalSkeleton | null {
  if (parked.length === 0) return null;
  let idx = parent ? parked.findIndex((s) => s.parent === parent) : -1;
  if (idx < 0) idx = 0;
  const [skel] = parked.splice(idx, 1);
  return skel ?? null;
}

function renderLocalError(host: HTMLElement, onAction: OnAction): void {
  const doc = host.ownerDocument;
  const wrap = doc.createElement("div");
  wrap.className = "lgv";
  const box = doc.createElement("div");
  box.className = "graph-state";
  const p = doc.createElement("p");
  p.textContent = t("grafo.state.error");
  const retry = doc.createElement("button");
  retry.type = "button";
  retry.className = "gbtn";
  retry.textContent = t("grafo.state.retry");
  retry.addEventListener("click", () => {
    onAction({ action: DEPTH, payload: { [DEPTH]: 1 } }, []);
  });
  box.append(p, retry);
  wrap.append(box);
  host.replaceChildren(wrap);
}

export function renderLocalGraph(host: HTMLElement, payload: unknown, onAction: OnAction): () => void {
  const walk = readWalk(payload);
  if (!walk) {
    writeBoxCount(host, 0);
    renderLocalError(host, onAction);
    return () => {
      host.replaceChildren();
    };
  }

  let disposed = false;
  let attached: LocalSkeleton | null = null;

  queueMicrotask(() => {
    if (disposed) return;
    const parent = host.parentElement;
    const reused = claimParked(parent);
    const skel = reused ?? createSkeleton(host.ownerDocument, onAction);
    attached = skel;
    skel.owner = host;
    skel.parent = parent;
    if (skel.el.parentElement !== host) {
      host.replaceChildren(skel.el);
    }
    skel.update(walk, onAction, reused !== null);
  });

  return () => {
    if (disposed) return;
    disposed = true;
    const skel = attached;
    attached = null;
    if (!skel || skel.owner !== host) return;
    writeBoxCount(host, 0);
    skel.owner = null;
    skel.parent = host.parentElement;
    if (skel.el.parentElement === host) skel.el.remove();
    parked.push(skel);
    queueMicrotask(() => queueMicrotask(sweepParked));
  };
}

export function mountLocalGraph(lifetime: Lifetime): void {
  lifetime.add(useGrafoIcons());
  registerCustomRenderer(GRAPH_LOCAL_NS, renderLocalGraph);
}
