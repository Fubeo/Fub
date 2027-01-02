// Barra superiore del grafo grande (`.gbar`, portata da `PLAN-ui/graph.js` 434–441 e 542–552, Piano 5 T18).
// Portata Tutto/Attorno a, salti, filtro al volo + ricerca a Invio (D2), colori con «Ricerca…», Nel grafo + Verso (D3), zoom.

import { useGrafoIcons } from "../grafo/icons";
import type { GraphPayload } from "../grafo/payload";
import { onLanguage, plural, t } from "../i18n/strings";
import { createSegm } from "../kit/segm";
import { composingKey } from "../kit/ime";
import { rovingToolbar } from "../kit/toolbar-keys";
import { pageName } from "../rules/mirrored";
import { promptText } from "../ui/dialogs";
import { keepFieldHistory } from "../ui/field-history";
import { iconEl } from "../ui/icons";
import { Lifetime } from "../ui/lifetime";
import { showContextMenu, type MenuItem } from "../ui/menu";
import { attachTooltip, setTooltip } from "../ui/tooltip";

// Costanti di protocollo della barra: presidiate da `graph_has_two_halves.rs`.
export const SEED = "seed";
export const DOC = "doc";
export const DEPTH = "depth";
export const DIRECTION = "direction";
export const GROUP_BY = "group_by";
export const FILTER = "filter";
export const FILTER_KEY = "key";
export const SHOW_ORPHANS = "show_orphans";
export const SHOW_ATTACHMENTS = "show_attachments";
export const SHOW_TAGS = "show_tags";
export const SHOW_MISSING = "show_missing";
export const QUERY = "query";
export const GROUP_QUERIES = "group_queries";
export const REFRESH = "refresh";

const GROUP_SEPARATOR = ";";

export interface GraphBarHost {
  readonly data: () => GraphPayload;
  readonly seedDoc: () => string | null;
  readonly onAction: (action: string, payload: Record<string, unknown>) => void;
  readonly onFilterInput: (q: string) => void;
  readonly onShuffle: () => void;
  readonly onZoom: (factor: number) => void;
  readonly onFit: () => void;
  readonly focusStage: () => void;
}

export interface GraphBar {
  readonly element: HTMLElement;
  sync(): void;
  setIndexStale(stale: boolean): void;
  dispose(): void;
}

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

function groupShortLabel(groupBy: GraphPayload["groupBy"]): string {
  switch (groupBy) {
    case "tag":
      return t("grafo.color.tag.short");
    case "query":
      return t("grafo.color.query").toLowerCase();
    case "none":
      return t("grafo.color.none.short");
    default:
      return t("grafo.color.folder.short");
  }
}

export function createGraphBar(host: GraphBarHost, lifetime: Lifetime): GraphBar {
  const ownLife = new Lifetime();
  lifetime.add(() => ownLife.close());
  ownLife.add(useGrafoIcons());

  const doc = document;
  const bar = doc.createElement("div");
  bar.className = "gbar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", t("grafo.bar.label"));

  const seedForLocal = (): string | null => host.data().local?.seed ?? host.seedDoc();

  const localText = (): string => {
    const seed = seedForLocal();
    return seed ? t("grafo.bar.around", { note: pageName(seed) }) : t("grafo.local.none");
  };

  // ── Portata: Tutto / Attorno a ──
  const scopeSegm = createSegm({
    label: t("grafo.bar.scope"),
    choices: [
      { value: "all", label: t("grafo.bar.all") },
      { value: "local", label: localText(), icon: "target" },
    ],
    value: host.data().local ? "local" : "all",
    onChange: (value) => {
      if (value === "all") {
        host.onAction(SEED, { [DOC]: "" });
      } else {
        const seed = seedForLocal();
        if (seed) host.onAction(SEED, { [DOC]: seed });
      }
    },
    lifetime: ownLife,
  });
  scopeSegm.element.id = "g-scope";
  const allBtn = scopeSegm.element.querySelector<HTMLButtonElement>('button[data-v="all"]')!;
  const localBtn = scopeSegm.element.querySelector<HTMLButtonElement>('button[data-v="local"]')!;
  const localSpan = localBtn.querySelector<HTMLSpanElement>("span")!;
  ownLife.add(attachTooltip(allBtn, t("grafo.bar.all.tip")));
  ownLife.add(attachTooltip(localBtn, t("grafo.bar.around.tip")));

  // ── Salti (solo in portata locale) ──
  const depthWrap = doc.createElement("span");
  depthWrap.className = "gdepth";
  depthWrap.id = "g-depth";
  depthWrap.hidden = host.data().local === null;

  const lessBtn = doc.createElement("button");
  lessBtn.type = "button";
  lessBtn.className = "gb";
  lessBtn.dataset.g = "less";
  lessBtn.setAttribute("aria-label", t("grafo.bar.depth.less"));
  const lessIco = makeIcon("grafo-min");
  if (lessIco) lessBtn.append(lessIco);
  ownLife.add(attachTooltip(lessBtn, t("grafo.bar.depth.less.tip")));

  const depthOut = doc.createElement("output");
  depthOut.setAttribute("aria-live", "polite");

  const moreBtn = doc.createElement("button");
  moreBtn.type = "button";
  moreBtn.className = "gb";
  moreBtn.dataset.g = "more";
  moreBtn.setAttribute("aria-label", t("grafo.bar.depth.more"));
  const moreIco = makeIcon("plus");
  if (moreIco) moreBtn.append(moreIco);
  ownLife.add(attachTooltip(moreBtn, t("grafo.bar.depth.more.tip")));

  depthWrap.append(lessBtn, depthOut, moreBtn);

  const sep = doc.createElement("i");
  sep.className = "gsep";
  sep.setAttribute("aria-hidden", "true");

  // ── Filtro al volo + ricerca a Invio (D2) ──
  const filterLabel = doc.createElement("label");
  filterLabel.className = "gfilter";
  const searchIco = makeIcon("search");
  if (searchIco) filterLabel.append(searchIco);

  const filterInput = doc.createElement("input");
  filterInput.id = "g-filter";
  filterInput.type = "text";
  filterInput.autocomplete = "off";
  filterInput.spellcheck = false;
  filterInput.placeholder = t("grafo.bar.filter");
  filterInput.setAttribute("aria-label", t("grafo.bar.filter"));
  filterInput.value = host.data().query;
  filterLabel.append(filterInput);

  // ── Colora i nodi per ──
  const colorBtn = doc.createElement("button");
  colorBtn.type = "button";
  colorBtn.className = "gb";
  colorBtn.dataset.g = "color";
  colorBtn.setAttribute("aria-haspopup", "menu");
  colorBtn.setAttribute("aria-expanded", "false");
  colorBtn.setAttribute("aria-label", t("grafo.bar.color"));
  ownLife.add(attachTooltip(colorBtn, t("grafo.bar.color")));
  const dropIco = makeIcon("grafo-drop");
  const colorBold = doc.createElement("b");
  const colorCaret = makeIcon("caret-down", 12);
  if (dropIco) colorBtn.append(dropIco);
  colorBtn.append(colorBold);
  if (colorCaret) colorBtn.append(colorCaret);

  // ── Nel grafo (+ Verso in locale, D3) ──
  const showBtn = doc.createElement("button");
  showBtn.type = "button";
  showBtn.className = "gb";
  showBtn.dataset.g = "show";
  showBtn.setAttribute("aria-haspopup", "menu");
  showBtn.setAttribute("aria-expanded", "false");
  showBtn.setAttribute("aria-label", t("grafo.bar.show"));
  ownLife.add(attachTooltip(showBtn, t("grafo.bar.show")));
  const eyeIco = makeIcon("eye");
  const showCaret = makeIcon("caret-down", 12);
  if (eyeIco) showBtn.append(eyeIco);
  if (showCaret) showBtn.append(showCaret);

  // ── Aggiorna quando l'indice è cambiato ──
  const refreshBtn = doc.createElement("button");
  refreshBtn.type = "button";
  refreshBtn.className = "gb";
  refreshBtn.dataset.g = "refresh";
  refreshBtn.hidden = true;
  refreshBtn.setAttribute("aria-label", t("grafo.bar.refresh"));
  ownLife.add(attachTooltip(refreshBtn, t("grafo.bar.refresh")));
  const refreshIco = makeIcon("sync");
  if (refreshIco) refreshBtn.append(refreshIco);

  // ── Zoom & Inquadra ──
  const grow = doc.createElement("span");
  grow.className = "grow";

  const zoomOutBtn = doc.createElement("button");
  zoomOutBtn.type = "button";
  zoomOutBtn.className = "gb";
  zoomOutBtn.dataset.g = "out";
  zoomOutBtn.setAttribute("aria-label", t("grafo.bar.zoom_out"));
  ownLife.add(attachTooltip(zoomOutBtn, `${t("grafo.bar.zoom_out")} · −`));
  const outIco = makeIcon("grafo-min");
  if (outIco) zoomOutBtn.append(outIco);

  const zoomInBtn = doc.createElement("button");
  zoomInBtn.type = "button";
  zoomInBtn.className = "gb";
  zoomInBtn.dataset.g = "in";
  zoomInBtn.setAttribute("aria-label", t("grafo.bar.zoom_in"));
  ownLife.add(attachTooltip(zoomInBtn, `${t("grafo.bar.zoom_in")} · +`));
  const inIco = makeIcon("plus");
  if (inIco) zoomInBtn.append(inIco);

  const fitBtn = doc.createElement("button");
  fitBtn.type = "button";
  fitBtn.className = "gb";
  fitBtn.dataset.g = "fit";
  fitBtn.setAttribute("aria-label", t("grafo.bar.fit"));
  ownLife.add(attachTooltip(fitBtn, `${t("grafo.bar.fit")} · F`));
  const fitIco = makeIcon("grafo-fit");
  if (fitIco) fitBtn.append(fitIco);

  bar.append(
    scopeSegm.element,
    depthWrap,
    sep,
    filterLabel,
    colorBtn,
    showBtn,
    refreshBtn,
    grow,
    zoomOutBtn,
    zoomInBtn,
    fitBtn,
  );

  const roving = rovingToolbar(
    bar,
    {
      controls: () => [
        ...bar.querySelectorAll<HTMLElement>('.gb:not([hidden]), .segm > button[aria-checked="true"]'),
      ],
    },
    ownLife,
  );

  let lastPayloadQuery = host.data().query;

  const sync = (): void => {
    const d = host.data();
    const isLocal = d.local !== null;
    const hasSeed = isLocal || host.seedDoc() !== null;

    bar.setAttribute("aria-label", t("grafo.bar.label"));
    scopeSegm.element.setAttribute("aria-label", t("grafo.bar.scope"));
    allBtn.textContent = t("grafo.bar.all");
    localSpan.textContent = localText();
    localBtn.disabled = !hasSeed;
    setTooltip(allBtn, t("grafo.bar.all.tip"));
    setTooltip(localBtn, hasSeed ? t("grafo.bar.around.tip") : t("grafo.local.none"));
    scopeSegm.set(isLocal ? "local" : "all", false);

    depthWrap.hidden = !isLocal;
    const depth = Math.min(3, Math.max(1, d.local?.depth ?? 1));
    depthOut.textContent = plural(depth, "grafo.bar.depth.one", "grafo.bar.depth.other");
    lessBtn.setAttribute("aria-label", t("grafo.bar.depth.less"));
    moreBtn.setAttribute("aria-label", t("grafo.bar.depth.more"));
    setTooltip(lessBtn, t("grafo.bar.depth.less.tip"));
    setTooltip(moreBtn, t("grafo.bar.depth.more.tip"));

    filterInput.placeholder = t("grafo.bar.filter");
    filterInput.setAttribute("aria-label", t("grafo.bar.filter"));
    if (d.query !== lastPayloadQuery) {
      lastPayloadQuery = d.query;
      filterInput.value = d.query;
    }
    if (d.queryInvalid) {
      filterInput.setAttribute("aria-invalid", "true");
      setTooltip(filterInput, t("grafo.query.invalid"));
    } else {
      filterInput.removeAttribute("aria-invalid");
      setTooltip(filterInput, "");
    }

    colorBtn.setAttribute("aria-label", t("grafo.bar.color"));
    setTooltip(colorBtn, t("grafo.bar.color"));
    colorBold.textContent = groupShortLabel(d.groupBy);

    showBtn.setAttribute("aria-label", t("grafo.bar.show"));
    setTooltip(showBtn, t("grafo.bar.show"));

    zoomOutBtn.setAttribute("aria-label", t("grafo.bar.zoom_out"));
    zoomInBtn.setAttribute("aria-label", t("grafo.bar.zoom_in"));
    fitBtn.setAttribute("aria-label", t("grafo.bar.fit"));
    setTooltip(zoomOutBtn, `${t("grafo.bar.zoom_out")} · −`);
    setTooltip(zoomInBtn, `${t("grafo.bar.zoom_in")} · +`);
    setTooltip(fitBtn, `${t("grafo.bar.fit")} · F`);
    refreshBtn.setAttribute("aria-label", t("grafo.bar.refresh"));
    setTooltip(refreshBtn, t("grafo.bar.refresh"));

    roving.refresh();
  };

  const openColorMenu = (): void => {
    const d = host.data();
    const group = t("grafo.color.heading");
    const items: MenuItem[] = [
      {
        label: t("grafo.color.folder"),
        group,
        heading: true,
        choice: "radio",
        checked: d.groupBy === "folder",
        selected: d.groupBy === "folder",
        run: () => host.onAction(GROUP_BY, { [GROUP_BY]: "folder" }),
      },
      {
        label: t("grafo.color.tag"),
        group,
        choice: "radio",
        checked: d.groupBy === "tag",
        selected: d.groupBy === "tag",
        run: () => host.onAction(GROUP_BY, { [GROUP_BY]: "tag" }),
      },
      {
        label: `${t("grafo.color.query")}…`,
        group,
        choice: "radio",
        checked: d.groupBy === "query",
        selected: d.groupBy === "query",
        run: () => {
          void promptText({
            title: t("grafo.color.heading"),
            label: t("grafo.color.query"),
            value: d.groupQueries.join(`${GROUP_SEPARATOR} `),
            placeholder: t("grafo.color.queries_placeholder"),
          }).then((raw) => {
            if (raw === null) return;
            const queries = raw
              .split(GROUP_SEPARATOR)
              .map((s) => s.trim())
              .filter(Boolean);
            host.onAction(GROUP_QUERIES, { [GROUP_QUERIES]: queries });
            host.onAction(GROUP_BY, { [GROUP_BY]: "query" });
          });
        },
      },
      {
        label: t("grafo.color.none"),
        group,
        choice: "radio",
        checked: d.groupBy === "none",
        selected: d.groupBy === "none",
        run: () => host.onAction(GROUP_BY, { [GROUP_BY]: "none" }),
      },
    ];
    colorBtn.setAttribute("aria-expanded", "true");
    showContextMenu(colorBtn, items, {
      label: t("grafo.bar.color"),
      onClose: () => colorBtn.setAttribute("aria-expanded", "false"),
    });
  };

  const openShowMenu = (): void => {
    const d = host.data();
    const showGroup = t("grafo.show.heading");
    const items: MenuItem[] = [
      {
        label: t("grafo.show.orphans"),
        group: showGroup,
        heading: true,
        choice: "checkbox",
        checked: d.filter.showOrphans,
        keep: true,
        run: () => host.onAction(FILTER, { [FILTER_KEY]: SHOW_ORPHANS }),
      },
      {
        label: t("grafo.show.attach"),
        group: showGroup,
        choice: "checkbox",
        checked: d.filter.showAttachments,
        keep: true,
        run: () => host.onAction(FILTER, { [FILTER_KEY]: SHOW_ATTACHMENTS }),
      },
      {
        label: t("grafo.show.tags"),
        group: showGroup,
        choice: "checkbox",
        checked: d.filter.showTags,
        keep: true,
        run: () => host.onAction(FILTER, { [FILTER_KEY]: SHOW_TAGS }),
      },
      {
        label: t("grafo.show.missing"),
        group: showGroup,
        choice: "checkbox",
        checked: d.filter.showMissing,
        keep: true,
        run: () => host.onAction(FILTER, { [FILTER_KEY]: SHOW_MISSING }),
      },
    ];

    if (d.local !== null) {
      const dirGroup = t("grafo.dir.label");
      const curDir = d.local.direction;
      items.push(
        {
          label: t("grafo.dir.outbound"),
          group: dirGroup,
          heading: true,
          separator: true,
          choice: "radio",
          checked: curDir === "outbound",
          run: () => host.onAction(DIRECTION, { [DIRECTION]: "outbound" }),
        },
        {
          label: t("grafo.dir.inbound"),
          group: dirGroup,
          choice: "radio",
          checked: curDir === "inbound",
          run: () => host.onAction(DIRECTION, { [DIRECTION]: "inbound" }),
        },
        {
          label: t("grafo.dir.both"),
          group: dirGroup,
          choice: "radio",
          checked: curDir !== "outbound" && curDir !== "inbound",
          run: () => host.onAction(DIRECTION, { [DIRECTION]: "both" }),
        },
      );
    }

    items.push({
      label: t("grafo.show.shuffle"),
      icon: "grafo-restore",
      separator: true,
      run: () => host.onShuffle(),
    });

    showBtn.setAttribute("aria-expanded", "true");
    showContextMenu(showBtn, items, {
      label: t("grafo.bar.show"),
      onClose: () => showBtn.setAttribute("aria-expanded", "false"),
    });
  };

  ownLife.listen(filterInput, "input", () => {
    host.onFilterInput(filterInput.value);
  });

  ownLife.listen(filterInput, "keydown", (ev) => {
    ev.stopPropagation();
    // Invio ed Esc di una composizione (giapponese, cinese) sono suoi: non
    // cercano una parola a metà e non svuotano il campo.
    if (composingKey(ev)) return;
    if (keepFieldHistory(ev)) return;
    if (ev.key === "Enter") {
      ev.preventDefault();
      host.onAction(QUERY, { [QUERY]: filterInput.value });
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      filterInput.value = "";
      host.onFilterInput("");
      if (host.data().query !== "") {
        host.onAction(QUERY, { [QUERY]: "" });
      }
      host.focusStage();
    }
  });

  ownLife.listen(bar, "click", (ev) => {
    const btn = ev.target instanceof Element ? ev.target.closest<HTMLButtonElement>("[data-g]") : null;
    if (!btn) return;
    const act = btn.dataset.g;
    if (act === "in") {
      host.onZoom(1.3);
    } else if (act === "out") {
      host.onZoom(1 / 1.3);
    } else if (act === "fit") {
      host.onFit();
    } else if (act === "less" || act === "more") {
      const cur = host.data().local?.depth ?? 1;
      const next = Math.min(3, Math.max(1, cur + (act === "more" ? 1 : -1)));
      host.onAction(DEPTH, { [DEPTH]: next });
    } else if (act === "color") {
      openColorMenu();
    } else if (act === "show") {
      openShowMenu();
    } else if (act === "refresh") {
      refreshBtn.hidden = true;
      host.onAction(REFRESH, {});
    }
  });

  ownLife.add(onLanguage(() => sync()));

  sync();

  return {
    element: bar,
    sync,
    setIndexStale(stale) {
      refreshBtn.hidden = !stale;
      roving.refresh();
    },
    dispose: () => ownLife.close(),
  };
}
