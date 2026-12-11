// Le sette scene oltre la finestrina (simulatore, `settings-preview.js`,
// `PV_SCENES`): `foglio`, `scrittura`, `formula`, `griglia`, `vault`, `data`,
// `firma`. L'HTML e il disegno sono quelli del simulatore; cambiano, ognuno col
// suo perché:
// - le classi corte (`on`, `mk`, `sp`, `sl`, `cv`, `we`…) prendono il prefisso
//   della scena: l'anatomia della pelle vuole hook unici in tutta la serie;
// - le chiavi sono quelle vere dell'host, dove il simulatore ne usa un'altra
//   (`editor.live-guide`, `editor.line-wrap`, `editor.soft-cursor`,
//   `files.attachment-folder`, `files.excluded-folders`,
//   `files.new-note-folder`, `files.new-note-extension`,
//   `locale.first-day-of-week`) e i valori sono i suoi (`comments.author`:
//   `nome`/`iniziali`/`niente`; il primo giorno: `monday`…`sunday`);
// - i caratteri vengono dalla serie montata (`themeSeries`), non da `setFont`.
import { themeSeries } from "../../../../theme/theme";
import type { PreviewGet } from "../anteprima/finestrina";
import { fromHtml, registerScene } from "../anteprima/scene";

const esc = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const flag = (value: unknown): "on" | "off" => (value ? "on" : "off");
const text = (get: PreviewGet, key: string): string => {
  const value = get(key);
  return typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);
};
const list = (get: PreviewGet, key: string): string[] => {
  const value = get(key);
  return Array.isArray(value) ? value.map(String) : [];
};

/// Il carattere di una voce dei caratteri: la famiglia che la serie le dà.
function fontOf(kind: "read" | "ui" | "mono", value: string): string {
  const series = themeSeries();
  const fonts = kind === "read" ? series.readingFonts : kind === "ui" ? series.uiFonts : series.monoFonts;
  return (fonts && fonts[value]) ?? "";
}

/// Come si scrive un link nuovo: la nota aperta è Progetti/Concerto/Scaletta,
/// il bersaglio Persone/Anna.
export function previewLink(style: string, format: string): string {
  if (style === "wiki") return format === "shortest" ? "[[Anna]]" : "[[Persone/Anna]]";
  return format === "absolute" ? "[Anna](Persone/Anna.md)" : "[Anna](../../Persone/Anna.md)";
}

/// La data di prova (26 novembre 2026) nel formato scelto.
export function previewDate(format: string): string {
  const known: Record<string, string> = { iso: "2026-11-26", dmy: "26/11/2026", mdy: "11/26/2026", ymd: "2026/11/26" };
  if (known[format]) return known[format]!;
  if (/[YMD]/.test(format)) {
    return format.replace(/YYYY/g, "2026").replace(/YY/g, "26").replace(/MM/g, "11").replace(/DD/g, "26").replace(/M/g, "11").replace(/D/g, "26");
  }
  return known["iso"]!;
}

export const previewHour = (cycle: string): string => (/12/.test(cycle) ? "6:30 PM" : "18:30");
const PV_DAYS = ["D", "L", "M", "M", "G", "V", "S"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/// Il primo giorno della settimana come indice (0 = domenica); vuoto vuol
/// dire «come la lingua», che qui resta il lunedì del simulatore.
export function firstDay(value: string): number {
  const short: Record<string, number> = { mon: 1, sat: 6, sun: 0 };
  if (value in short) return short[value]!;
  const at = WEEKDAYS.indexOf(value);
  return at < 0 ? 1 : at;
}

const PE_DOC =
  `<div class="pe-ln pe-t"><i class="pe-h"></i><span class="pe-mk pe-mk-r"># </span>Scaletta del concerto</div>` +
  `<div class="pe-ln pe-cur"><i class="pe-h"></i>Le <span class="pe-mk pe-mk-e">**</span><b>lu<i class="pe-a1"></i>ci</b><span class="pe-mk pe-mk-e">**</span> arrivano da <a><span class="pe-mk pe-mk-r">[[</span>Prestiti<span class="pe-mk pe-mk-r">]]</span></a> giovedì<i class="pe-a2"></i>.<i class="pe-caret"></i></div>` +
  `<div class="pe-ln pe-long"><i class="pe-h"></i>Il palco si monta venerdì mattina, <mark>prima che arrivi</mark> il furgone degli strumenti.</div>` +
  `<div class="pe-ln"><i class="pe-h"></i>Prove con l'<span class="pe-sp">orchesta</span> alle nove, <span class="pe-mk pe-mk-o">**</span><b class="pe-open">puntuali</b><span class="pe-ghost">**</span></div>`;

const PE_SRC_LINES: ReadonlyArray<readonly [string, number?, number?]> = [
  ["---"],
  ["stato: in corso"],
  ["---"],
  ["# Scaletta del concerto", 0, 1],
  [""],
  ["- Le **luci** arrivano da [[Prestiti]]", 0, 1],
  ["- giovedì, col furgone", 1],
  ["- Il palco si monta venerdì"],
];
const PE_SRC = PE_SRC_LINES.map(
  ([content, level, fold], i) =>
    `<div class="pe-sl"><i class="pe-sl-n">${i + 1}</i><i class="pe-sl-fd${fold ? " pe-sl-y" : ""}"></i>${level ? '<i class="pe-sl-in"><i class="pe-sl-ig"></i></i>' : ""}<span>${esc(content)}</span></div>`,
).join("");

const PX_PATH: ReadonlyArray<readonly [number, number]> = [[1, 1], [2, 1], [2, 2], [3, 2], [3, 1], [1, 2]];
const SPEEDS: Record<string, number> = { quick: 90, normal: 160, soft: 300, none: 0 };

/// Un foglio vero, in scala: carattere, corpo, interlinea e misura sono quelli scelti.
registerScene({
  id: "foglio",
  render: () =>
    fromHtml(
      `<div class="pv-sc sc-foglio"><div class="pf-ui"><span class="pf-on">Scaletta</span><span>Prestiti</span><i></i><b>Azione</b></div><div class="pf-clip"><div class="pf-paper"><div class="pf-ruler"><i></i><span></span></div><h4>Il foglio, così com'è</h4><p>Carattere, corpo, interlinea e giustezza sono quelli scelti qui sotto. Un <a>collegamento</a> prende il colore dell'accento, e una riga piena dice quanto è lunga la misura: l'occhio deve tornare a capo senza perdersi.</p><pre>fub apri "Scaletta del concerto"</pre><p>Le luci arrivano giovedì, col furgone dei prestiti; il palco si monta venerdì mattina, prima delle prove.</p></div></div></div>`,
    ),
  paint: (el, { get, setScale }) => {
    const paper = el.querySelector<HTMLElement>(".pf-paper")!;
    const clip = el.querySelector<HTMLElement>(".pf-clip")!;
    const put = (name: string, value: string): void => {
      if (value) el.style.setProperty(name, value);
      else el.style.removeProperty(name);
    };
    put("--ff", fontOf("read", text(get, "appearance.font")));
    put("--fu", fontOf("ui", text(get, "appearance.font-ui")));
    put("--fm", fontOf("mono", text(get, "appearance.font-mono")));
    const body = get("appearance.body");
    paper.style.fontSize = typeof body === "number" ? `${body}px` : "";
    paper.style.lineHeight = text(get, "appearance.line-height");
    const measure = text(get, "appearance.measure");
    paper.style.setProperty("--ms", measure || "66");
    el.querySelector(".pf-ruler span")!.textContent = `${measure} caratteri`;
    paper.style.transform = "none";
    const scale = paper.offsetWidth ? Math.min(1, clip.clientWidth / paper.offsetWidth) : 1;
    paper.style.transform = `scale(${scale.toFixed(4)})`;
    setScale(scale);
  },
});

/// Il foglio mentre si scrive: barra, proprietà, segni, cursore, menu; le voci
/// del Sorgente lo voltano in Sorgente.
registerScene({
  id: "scrittura",
  render: () =>
    fromHtml(
      `<div class="pv-sc sc-pe"><div class="pe-bar">${"<i></i>".repeat(4)}<s></s>${'<i class="pe-x"></i>'.repeat(9)}<span></span><i></i></div>` +
        `<div class="pe-paper"><div class="pe-props"><span>stato</span><b>in corso</b><span>data</span><b>26 nov 2026</b></div><pre class="pe-yaml">---\nstato: in corso\ndata: 2026-11-26\n---</pre>` +
        `<div class="pe-doc">${PE_DOC}</div><div class="pe-src">${PE_SRC}</div><div class="pe-vim">-- NORMAL --</div>` +
        `<div class="pe-mini pe-mini-s" data-for="editor.minibar"><b>G</b><i>C</i><u>S</u><s></s><span></span><span></span></div>` +
        `<div class="pe-menu" data-for="editor.minibar"><div class="pe-mini pe-mini-c"><b>G</b><i>C</i><u>S</u><s></s><span></span></div><span>Taglia</span><span>Copia</span><span>Incolla</span><span>Commenta</span></div>` +
        `<div class="pe-slash" data-for="editor.slash editor.slash.sections editor.slash.hidden"><div class="pe-sl-l">/<i></i></div><div class="pe-sl-m"></div></div>` +
        `<div class="pe-peek" data-for="editor.link-click"><small></small><b>Prestiti</b><p></p><p></p><p></p></div>` +
        `<div class="pe-card" data-for="editor.preview-modifier"><kbd>Ctrl</kbd><b>Prestiti</b><p></p><p></p></div></div>` +
        `<div class="pe-hint"><kbd>Esc</kbd> seleziona il blocco <kbd>/</kbd> un blocco <kbd>@</kbd> una persona</div></div>`,
    ),
  paint: (el, { get, focus, item, tick }) => {
    const d = el.dataset;
    const minibar = text(get, "editor.minibar");
    const modes: Record<string, string> = { live_preview: "live", source: "src", reading: "read" };
    d["mode"] = item?.src ? "src" : focus === "editor.default-mode" ? modes[text(get, "editor.default-mode")] ?? "live" : "live";
    d["rev"] = text(get, "editor.live-reveal");
    d["props"] = text(get, "editor.properties");
    d["bar"] = text(get, "editor.toolbar");
    d["click"] = text(get, "editor.link-click");
    el.querySelector(".pe-peek small")!.textContent = d["click"] === "apri" ? "Si apre al posto di questa nota" : "Sbirciata · Esc la chiude";
    d["in"] = text(get, "editor.indent");
    const flags: ReadonlyArray<readonly [string, string]> = [
      ["editor.hints", "hints"],
      ["editor.blocks", "blocks"],
      ["editor.live-guide", "guide"],
      ["editor.spellcheck", "spell"],
      ["editor.line-wrap", "wrap"],
      ["editor.rtl", "rtl"],
      ["editor.typewriter", "tw"],
      ["editor.cursor-blink", "blink"],
      ["editor.soft-cursor", "smooth"],
      ["editor.line-numbers", "ln"],
      ["editor.indent-guides", "ig"],
      ["editor.fold-gutter", "fd"],
      ["editor.vim", "vim"],
      ["editor.slash", "slash"],
      ["editor.preview-modifier", "ctrl"],
    ];
    for (const [key, name] of flags) d[name] = flag(get(key));
    d["sel"] = focus === "editor.minibar" ? "on" : "off";
    d["minisel"] = minibar === "always" || (minibar === "auto" && d["bar"] !== "completa") ? "on" : "off";
    d["minictx"] = minibar === "off" ? "off" : "on";
    const hidden = list(get, "editor.slash.hidden");
    const sections = list(get, "editor.slash.sections").slice(0, 5);
    el.querySelector(".pe-sl-m")!.innerHTML =
      `<small>Suggeriti</small>${sections.map((s, i) => `<span${i ? "" : ' class="pe-on"'}>${esc(s)}</span>`).join("")}` +
      (hidden.length ? `<small>${hidden.length === 1 ? "1 voce nascosta" : `${hidden.length} voci nascoste`}</small>` : "");
    const line = el.querySelector<HTMLElement>(".pe-cur")!;
    const at = el.querySelector<HTMLElement>(focus === "editor.soft-cursor" && tick % 2 ? ".pe-a2" : ".pe-a1")!;
    if (line.offsetWidth) el.querySelector<HTMLElement>(".pe-caret")!.style.left = `${((at.offsetLeft / line.offsetWidth) * 100).toFixed(2)}%`;
  },
});

/// Una formula: disegnata, o col suo LaTeX sotto e gli aiuti che si scelgono.
registerScene({
  id: "formula",
  render: () =>
    fromHtml(
      `<div class="pv-sc sc-fx"><div class="fx-paper"><p>L'intensità cala col quadrato della distanza:</p><div class="fx-math"><i>I</i> = <span class="fx-frac"><b><i>P</i></b><b class="fx-den">4π<i>r</i><sup>2</sup></b></span><u></u></div><div class="fx-src"><code>I = \\frac{P}{4\\pi r^2} \\a<u></u></code><div class="fx-pop"><span class="fx-on">\\alpha</span><span>\\approx</span><span>\\angle</span></div><div class="fx-pal"><i>α</i><i>β</i><i>π</i><i>∑</i><i>∫</i><i>√</i><i>≤</i><i>→</i></div></div></div></div>`,
    ),
  paint: (el, { get }) => {
    el.dataset["src"] = flag(get("editor.math.source"));
    el.dataset["help"] = text(get, "editor.math.help");
  },
});

/// Un foglio di calcolo: il segno sulle celle copiate e la selezione che va
/// alla cella nuova.
registerScene({
  id: "griglia",
  render: () => {
    const head = ["", "A", "B", "C", "D"].map((c) => `<b>${c}</b>`).join("");
    const rows = [["Voce", "Ore", "Costo", "Chi"], ["Luci", "6", "240", "Anna"], ["Palco", "9", "410", "Leo"], ["Furgone", "3", "95", "Ida"]]
      .map((r, i) => `<b>${i + 1}</b>${r.map((c) => `<span>${c}</span>`).join("")}`)
      .join("");
    return fromHtml(`<div class="pv-sc sc-gx"><div class="gx-grid">${head}${rows}<i class="gx-copy"></i><i class="gx-sel"></i></div></div>`);
  },
  paint: (el, { get, tick }) => {
    const [x, y] = PX_PATH[tick % PX_PATH.length]!;
    const sel = el.querySelector<HTMLElement>(".gx-sel")!;
    el.dataset["mark"] = text(get, "editor.grid.copy-mark");
    sel.style.setProperty("--x", String(x));
    sel.style.setProperty("--y", String(y));
    sel.style.setProperty("--ms", `${SPEEDS[text(get, "editor.grid.selection-speed")] ?? 160}ms`);
  },
});

/// Il vault nell'esplora: dove nascono le note, che cosa si vede, come si
/// scrive un link.
registerScene({
  id: "vault",
  render: () =>
    fromHtml(
      `<div class="pv-sc sc-pt"><div class="pt-tree">` +
        `<div class="pt-r"><i class="pt-cv pt-o"></i><span>Progetti</span></div><div class="pt-r pt-d1"><i class="pt-cv pt-o"></i><span>Concerto</span></div>` +
        `<div class="pt-r pt-d2 pt-idx"><i class="pt-nt"></i><span>Concerto.md</span><em>pagina della cartella</em></div><div class="pt-r pt-d2 pt-open"><i class="pt-nt"></i><span>Scaletta</span></div>` +
        `<div class="pt-r pt-d2 pt-thumb"><i class="pt-th"></i><span>Palco.raw</span></div><div class="pt-r pt-d2 pt-xmp"><i class="pt-nt"></i><span>Palco.xmp</span></div>` +
        `<div class="pt-r pt-att"><i class="pt-cv"></i><span></span><em>allegati</em></div><div class="pt-r pt-ppl"><i class="pt-cv"></i><span></span><em>@ persone</em></div><div class="pt-r pt-typ"><i class="pt-cv"></i><span></span><em>tipi</em></div>` +
        `<div class="pt-r pt-exc"><i class="pt-cv"></i><span></span><em>esclusa</em></div><div class="pt-r pt-dot"><i class="pt-cv"></i><span>.obsidian</span></div>` +
        `<div class="pt-r pt-new"><i class="pt-nt"></i><span></span><em>nota nuova</em></div><div class="pt-r pt-trash"><i class="pt-tr"></i><span>Cestino</span><em></em></div></div>` +
        `<div class="pt-link"><small>Trascini Anna nella Scaletta</small><code></code></div></div>`,
    ),
  paint: (el, { get }) => {
    const d = el.dataset;
    const name = (selector: string, value: string): void => {
      const row = el.querySelector<HTMLElement>(selector)!;
      row.hidden = !value;
      row.querySelector("span")!.textContent = value;
    };
    const excluded = list(get, "files.excluded-folders");
    const folder = text(get, "files.new-note-folder");
    d["reveal"] = flag(get("files.auto-reveal"));
    d["dot"] = flag(get("files.show-hidden"));
    d["idx"] = flag(get("files.legacy-folder-pages"));
    d["thumb"] = flag(get("craft.tree-thumbnails"));
    d["xmp"] = flag(get("craft.tree-show-xmp"));
    name(".pt-att", text(get, "files.attachment-folder"));
    name(".pt-ppl", text(get, "files.people-folder"));
    name(".pt-typ", text(get, "files.types-folder"));
    name(".pt-exc", excluded[excluded.length - 1] ?? "");
    name(".pt-new", `${folder ? `${folder.replace(/\/+$/, "")}/` : ""}Senza titolo.${text(get, "files.new-note-extension") || "md"}`);
    d["trash"] = text(get, "files.trash");
    el.querySelector(".pt-trash em")!.textContent = d["trash"] === "system" ? "del sistema" : "del vault";
    el.querySelector(".pt-link code")!.textContent = previewLink(text(get, "files.link-style"), text(get, "files.link-format"));
  },
});

/// Il calendario, l'orologio e una data scritta nelle proprietà.
registerScene({
  id: "data",
  render: () =>
    fromHtml(
      `<div class="pv-sc sc-pd"><div class="pd-cal"><b>novembre 2026</b><div class="pd-w"></div><div class="pd-g"></div></div><div class="pd-side"><div class="pd-clock"><b></b><small>sabato 21 novembre</small></div><div class="pd-prop"><span>data</span><b></b></div></div></div>`,
    ),
  paint: (el, { get }) => {
    const d0 = firstDay(text(get, "locale.first-day-of-week"));
    // Il primo novembre 2026 è domenica.
    const lead = (7 - d0) % 7;
    el.querySelector(".pd-w")!.innerHTML = Array.from({ length: 7 }, (_, i) => `<i>${PV_DAYS[(d0 + i) % 7]}</i>`).join("");
    el.querySelector(".pd-g")!.innerHTML =
      "<i></i>".repeat(lead) +
      Array.from({ length: 30 }, (_, i) => `<i${i === 20 ? ' class="pd-on"' : i % 7 === 0 || i % 7 === 6 ? ' class="pd-we"' : ""}>${i + 1}</i>`).join("");
    el.querySelector(".pd-clock b")!.textContent = previewHour(text(get, "locale.hour-cycle"));
    el.querySelector(".pd-prop b")!.textContent = previewDate(text(get, "properties.date-format"));
  },
});

/// Un commento, con la firma che Fub ci scrive accanto.
registerScene({
  id: "firma",
  render: () =>
    fromHtml(
      `<div class="pv-sc sc-fm"><div class="fm-paper"><p>Le <mark>luci arrivano giovedì</mark>, col furgone dei prestiti.</p><p>Il palco si monta venerdì mattina.</p></div><div class="fm-note"><b></b><small>oggi, 18:30</small><p>Confermato con chi presta il furgone?</p></div></div>`,
    ),
  paint: (el, { get }) => {
    const name = text(get, "profile.name").trim();
    const how = text(get, "comments.author");
    const who = !name || how === "niente" ? "Senza nome" : how === "iniziali" ? name.split(/\s+/).map((w) => w[0]!.toUpperCase()).join("") : name;
    el.querySelector(".fm-note b")!.textContent = who;
    el.dataset["anon"] = who === "Senza nome" ? "on" : "off";
  },
});
