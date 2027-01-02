// Il vassoio comune d'ufficio sulla pagina del kit (`?documenti`, scena
// `kit-documenti`): ogni stato in un contenitore `[data-kit-of=…]`, con le
// voci dello spec del documento del simulatore (`dxBarSpec` di
// `PLAN-ui/src/docx-bar.js` 108-230: gli stessi `data-c`, `data-sec`, nomi,
// figure e priorità). I comandi qui non fanno niente: lo stato di ogni
// vassoio è quello che il simulatore mostra nella vista che la mappa di
// conformità gli mette accanto (`conformita/documenti/ufficio.mjs`). I
// riquadri (elenco, colori, zoom) si aprono col clic vero sul loro comando:
// li apre il `prepara` della vista.
import {
  OF_INK,
  OF_MARK,
  createOfficeBar,
  createOfficeFindRow,
  ensureOfficeIcons,
  officeColors,
  officeList,
  officeZoom,
  type OfficeBarSpec,
  type OfficeControlSpec,
  type OfficeItemSpec,
} from "../../src/kit/office-bar";
import { icon } from "../../src/ui/icons";
import type { Lifetime } from "../../src/ui/lifetime";

/// Lo stato del documento che il vassoio legge (`d.st` del simulatore).
interface DocState {
  canUndo?: boolean;
  canRedo?: boolean;
  styleName?: string;
  font?: string;
  size?: number;
  lastInk?: string;
  lastHl?: string;
  al?: string;
  ls?: number;
  cell?: boolean;
  obj?: "img" | null;
  wrap?: "inline" | "square" | "topbot" | "front" | "behind";
  revs?: number;
  [k: string]: unknown;
}

const nothing = (): void => {};
const STILI = ["Normale", "Titolo", "Titolo 1", "Titolo 2", "Citazione", "Didascalia"];
const CARATTERI = ["Cambria", "Calibri", "Times New Roman", "Arial"];
const DIMENSIONI = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
const INTERLINEE = [1, 1.15, 1.5, 2, 2.5, 3];
const AVVOLGIMENTI: readonly (readonly [string, string, string])[] = [
  ["inline", "In linea col testo", "wrap-inline"],
  ["square", "Quadrato: il testo gli gira attorno", "wrap-square"],
  ["topbot", "Sopra e sotto: il testo salta l'oggetto", "wrap-topbot"],
  ["front", "Davanti al testo", "wrap-front"],
  ["behind", "Dietro il testo", "wrap-behind"],
];

/// Lo spec del vassoio del documento, con `host` dove nascono i riquadri.
function documentSpec(state: () => DocState, host: HTMLElement): OfficeBarSpec<DocState> {
  const list = (b: HTMLElement, items: Parameters<typeof officeList>[1], o: Parameters<typeof officeList>[2] = {}): void =>
    void officeList(b, items, { host, ...o });
  const colors = (b: HTMLElement, o: Omit<Parameters<typeof officeColors>[1], "host">): void => void officeColors(b, { host, ...o });
  const fmt = (id: string, name: string, key: string, glyph: string, gcls: string, pri: number): OfficeControlSpec<DocState> => ({
    id, name, key, glyph, gcls, pri, on: (s) => !!s[id], run: nothing,
  });
  const al = (id: string, a: string, name: string, key: string, ic: string, pri: number): OfficeControlSpec<DocState> => ({
    id, name, key, icon: ic, pri, on: (s) => s.al === a, run: nothing,
  });
  const tb = (id: string, name: string, text: string, ic: string, pri = 6): OfficeControlSpec<DocState> => ({ id, name, text, icon: ic, pri, run: nothing });
  const none = (why: string) => (s: DocState): string | false => (!s.revs ? why : false);
  const home: OfficeItemSpec<DocState>[] = [
    {
      id: "style", name: "Stile", val: (s) => s.styleName || "Normale", w: 124, pri: 8,
      open: (b) => list(b, STILI.map((t) => ({ t, check: t === (state().styleName || "Normale"), run: nothing })), { label: "Stili", w: 260, cls: "dx-stl" }),
    },
    { id: "font", name: "Tipo di carattere", val: (s) => s.font || "Calibri", w: 120, pri: 3, open: (b) => list(b, CARATTERI.map((t) => ({ t, check: t === state().font })), { label: "Tipo di carattere", w: 240 }) },
    { id: "size", name: "Dimensione carattere", val: (s) => String(s.size ?? 11), w: 50, pri: 6, open: (b) => list(b, DIMENSIONI.map((n) => ({ t: String(n), check: n === state().size })), { label: "Dimensione carattere", w: 84 }) },
    "|",
    fmt("b", "Grassetto", "Ctrl B", "G", "", 9), fmt("i", "Corsivo", "Ctrl I", "C", "i", 9), fmt("u", "Sottolineato", "Ctrl U", "S", "u", 8), fmt("s", "Barrato", "Ctrl Maiusc X", "ab", "s", 3),
    { id: "sub", name: "Pedice", key: "Ctrl =", icon: "x-sub", pri: 1, on: (s) => !!s.sub, run: nothing },
    { id: "sup", name: "Apice", key: "Ctrl Maiusc =", icon: "x-sup", pri: 1, on: (s) => !!s.sup, run: nothing },
    "|",
    { id: "ink", name: "Colore del testo", glyph: "A", pri: 6, color: (s) => s.lastInk, run: nothing, arrow: (b) => colors(b, { label: "Colore del testo", colors: OF_INK, none: "Automatico", cur: state().lastInk, pick: nothing }) },
    { id: "hl", name: "Colore dell'evidenziatore", icon: "highlighter", pri: 7, color: (s) => s.lastHl, run: nothing, arrow: (b) => colors(b, { label: "Colore dell'evidenziatore", colors: OF_MARK, none: "Nessun colore", cur: state().lastHl, pick: nothing }) },
    { id: "clear", name: "Cancella formattazione", icon: "clear-format", pri: 2, run: nothing },
    "|",
    { id: "ul", name: "Elenco puntato", key: "Ctrl Maiusc 8", icon: "list-b", pri: 7, on: (s) => !!s.ul, run: nothing },
    { id: "ol", name: "Elenco numerato", key: "Ctrl Maiusc 7", icon: "list-n", pri: 6, on: (s) => !!s.ol, run: nothing },
    { id: "ind-", name: "Riduci rientro", key: "Ctrl Maiusc M", icon: "indent-less", pri: 2, off: (s) => !s.ind && "il paragrafo è già al margine", run: nothing },
    { id: "ind+", name: "Aumenta rientro", key: "Ctrl M", icon: "indent-more", pri: 2, run: nothing },
    "|",
    al("al-l", "left", "Allinea a sinistra", "Ctrl L", "al-left", 5), al("al-c", "center", "Centra", "Ctrl E", "al-center", 5),
    al("al-r", "right", "Allinea a destra", "Ctrl R", "al-right", 4), al("al-j", "justify", "Giustifica", "Ctrl J", "al-just", 4),
    { id: "ls", name: "Interlinea", icon: "spacing", pri: 3, menu: (s) => INTERLINEE.map((v) => ({ label: String(v).replace(".", ","), checked: s.ls === v, run: nothing })) },
  ];
  return {
    label: "Strumenti del documento",
    state,
    left: [
      { id: "undo", name: "Annulla", key: "Ctrl Z", icon: "undo", off: (s) => !s.canUndo && "niente da annullare", run: nothing },
      { id: "redo", name: "Ripeti", key: "Ctrl Maiusc Z", icon: "redo", off: (s) => !s.canRedo && "niente da ripetere", run: nothing },
    ],
    sections: [
      { id: "home", name: "Home", icon: "o-home", items: home },
      {
        id: "insert", name: "Inserisci", icon: "o-insert", items: [
          { id: "table", name: "Tabella", text: "Tabella", icon: "table", pri: 9, open: nothing },
          { id: "img", name: "Immagine", text: "Immagine", icon: "image", pri: 8, run: nothing },
          { id: "draw", name: "Disegno", text: "Disegno", icon: "layers", pri: 7, menu: () => [{ label: "Nuovo disegno", icon: "pencil", run: nothing }] },
          { id: "shape", name: "Forme", text: "Forme", icon: "shapes", pri: 6, menu: () => [{ label: "Rettangolo", run: nothing }] },
          { id: "box", name: "Casella di testo", text: "Casella", icon: "box", pri: 4, run: nothing },
          { id: "eq", name: "Equazione", text: "Equazione", icon: "equation", pri: 3, run: nothing },
          { id: "link", name: "Link", key: "Ctrl K", text: "Link", icon: "link", pri: 8, on: (s) => !!s.link, open: nothing },
          "|",
          { id: "fn", name: "Nota a piè di pagina", key: "Ctrl Alt F", text: "Nota", icon: "footnote", pri: 5, run: nothing },
          { id: "en", name: "Nota di chiusura", key: "Ctrl Alt D", icon: "footnote", pri: 2, run: nothing },
          { id: "pb", name: "Interruzione di pagina", key: "Ctrl ↵", text: "Interruzione", icon: "page-break", pri: 6, run: nothing },
          { id: "toc", name: "Sommario", text: "Sommario", icon: "toc", pri: 4, run: nothing },
          { id: "pfield", name: "Numero di pagina qui", icon: "page-num", pri: 1, run: nothing },
        ],
      },
      {
        id: "draw", name: "Disegna", icon: "nib", items: [
          { id: "k-play", name: "Riproduci i segni", text: "Riproduci", icon: "replay", pri: 7, off: () => "non ci sono segni", run: nothing },
          { id: "k-shape", name: "Trasforma in forma", text: "Trasforma in forma", icon: "shapes", pri: 6, off: () => "non ci sono segni", run: nothing },
          "|",
          { id: "k-auto", name: "Forma automatica: tieni ferma la penna alla fine del segno", text: "Forma automatica", icon: "shape-auto", pri: 5, on: () => false, run: nothing },
          { id: "k-hide", name: "Nascondi l'inchiostro", text: "Nascondi", icon: "eyeoff", pri: 4, off: () => "non ci sono segni", run: nothing },
        ],
      },
      {
        id: "layout", name: "Layout", icon: "o-layout", items: [
          { id: "marg", name: "Margini", text: "Margini", icon: "margins", pri: 9, menu: () => [{ label: "Normali", checked: true, run: nothing }] },
          { id: "orient", name: "Orientamento", text: "Orientamento", icon: "orient", pri: 7, menu: () => [{ label: "Verticale", checked: true, run: nothing }, { label: "Orizzontale", run: nothing }] },
          { id: "paper", name: "Dimensione", text: "Dimensione", icon: "paper", pri: 6, menu: () => [{ label: "A4", checked: true, run: nothing }] },
          "|",
          { id: "head", name: "Intestazione", text: "Intestazione", icon: "page-head", pri: 5, on: () => false, open: nothing },
          { id: "foot", name: "Piè di pagina", text: "Piè di pagina", icon: "page-foot", pri: 4, on: () => false, open: nothing },
          { id: "pnum", name: "Numero di pagina", text: "Numero", icon: "page-num", pri: 3, menu: () => [{ label: "Nessuno", checked: true, run: nothing }] },
        ],
      },
      {
        id: "review", name: "Revisione", icon: "o-review", items: [
          { id: "track", name: "Registra modifiche", text: "Registra", icon: "track", pri: 9, on: () => false, run: nothing },
          "|",
          { id: "rv-p", name: "Revisione precedente", icon: "caret-up", pri: 5, off: none("non ci sono revisioni"), run: nothing },
          { id: "rv-n", name: "Revisione successiva", icon: "caret-down", pri: 6, off: none("non ci sono revisioni"), run: nothing },
          { id: "rv-a", name: "Accetta", text: "Accetta", icon: "check", pri: 8, off: () => "porta il cursore su una revisione", run: nothing },
          { id: "rv-r", name: "Rifiuta", text: "Rifiuta", icon: "close", pri: 8, off: () => "porta il cursore su una revisione", run: nothing },
          { id: "rv-all", name: "Tutte le revisioni", icon: "more", pri: 4, plain: true, off: none("non ci sono revisioni"), menu: () => [{ label: "Accetta tutte le revisioni", icon: "check", run: nothing }] },
          "|",
          { id: "cm", name: "Nuovo commento", key: "Ctrl Alt M", text: "Commento", icon: "comment-add", pri: 7, off: () => "seleziona prima il testo", run: nothing },
        ],
      },
      {
        id: "table", name: "Tabella", icon: "table", ctx: true, when: (s) => !!s.cell, items: [
          tb("tr-a", "Inserisci riga sopra", "Riga sopra", "caret-up"), tb("tr-b", "Inserisci riga sotto", "Riga sotto", "caret-down"),
          tb("tc-l", "Inserisci colonna a sinistra", "Colonna a sinistra", "caret-left", 3), tb("tc-r", "Inserisci colonna a destra", "Colonna a destra", "caret-right", 3),
          "|",
          { id: "td-x", name: "Elimina", text: "Elimina", icon: "trash", pri: 5, menu: () => [{ label: "Elimina riga", run: nothing }] },
        ],
      },
      {
        id: "obj", name: "Oggetto", icon: "image", ctx: true, when: (s) => !!s.obj, items: [
          ...AVVOLGIMENTI.map(([mode, name, ic]): OfficeControlSpec<DocState> => ({
            id: `ow-${mode}`, name, text: name.split(":")[0], icon: ic, pri: mode === "inline" || mode === "square" ? 8 : 6, on: (s) => (s.wrap ?? "inline") === mode, run: nothing,
          })),
          "|",
          { id: "o-alt", name: "Testo alternativo", text: "Testo alternativo", icon: "text", pri: 4, open: nothing },
          "|",
          { id: "o-x", name: "Elimina", icon: "trash", pri: 4, run: nothing },
        ],
      },
    ],
    right: [
      { id: "find", name: "Trova e sostituisci", key: "Ctrl F", icon: "search", run: nothing },
      { id: "zoom", name: "Zoom e carta", label: true, cls: "of-zb", open: (b) => openZoom(b, host) },
    ],
  };
}

/// Il riquadro dello zoom con la «Carta adattata» del documento
/// (`dxZoomBox` di `docx-view.js` 108-118).
function openZoom(anchor: HTMLElement, host: HTMLElement): void {
  let z = 1;
  let adapt = true;
  officeZoom(
    anchor,
    {
      min: 0.25,
      max: 3,
      ticks: [50, 100, 150, 200, 300],
      fits: [
        { mode: "auto", icon: "fit-auto", label: "Automatico" },
        { mode: "width", icon: "fit-width", label: "Adatta larghezza" },
        { mode: "page", icon: "fit-page", label: "Pagina intera" },
      ],
      get: () => ({ z, mode: "auto" }),
      onZoom: (v) => (z = v),
      onMode: nothing,
      buildExtra: (box) => {
        const t = document.createElement("button");
        t.type = "button";
        t.className = "tog";
        t.setAttribute("role", "switch");
        t.dataset.adapt = "";
        t.append("Carta adattata", document.createElement("i"));
        t.addEventListener("click", () => {
          adapt = !adapt;
          t.setAttribute("aria-checked", String(adapt));
        });
        box.append(t);
      },
      syncExtra: (box) => box.querySelector("[data-adapt]")?.setAttribute("aria-checked", String(adapt)),
      lifetime: pageLife!,
    },
    host,
  );
}

/// La vita della pagina: i vassoi e i loro riquadri durano quanto lei.
let pageLife: Lifetime | null = null;

/// L'altezza dei contenitori dove si apre un riquadro: il riquadro si misura
/// e si posa dentro il contenitore (`popover.ts`), che senza spazio lo
/// schiaccerebbe sopra la barra.
const ROOM: Record<string, string> = { normale: "340px", elenco: "460px", colori: "340px", zoom: "320px" };

/// Uno stato del vassoio, nel suo contenitore.
function sample(stato: string, width: string | null, st: DocState, after?: (bar: ReturnType<typeof createOfficeBar<DocState>>, box: HTMLElement) => void): HTMLElement {
  const box = document.createElement("div");
  box.className = "kit-of";
  box.dataset.kitOf = stato;
  box.style.position = "relative";
  if (ROOM[stato]) box.style.minHeight = ROOM[stato];
  if (width) box.style.width = width;
  const bar = createOfficeBar<DocState>({ ...documentSpec(() => st, box), lifetime: pageLife! });
  box.append(bar.el);
  bar.sync();
  // Il valore dello zoom lo scrive chi zooma (`dxZoomSay` del simulatore).
  const z = bar.btn("zoom")?.querySelector("span");
  if (z) z.textContent = "100%";
  after?.(bar, box);
  return box;
}

const REST: DocState = { styleName: "Normale", font: "Calibri", size: 11, lastInk: "#d93a2b", lastHl: "#ffe66b", al: "left", ls: 1.15 };

export function renderOfficeTray(lifetime: Lifetime, section: (title: string, column: "left" | "right", ...content: Node[]) => void): void {
  pageLife = lifetime;
  ensureOfficeIcons();
  const label = (t: string): HTMLElement => {
    const p = document.createElement("p");
    p.className = "nota";
    p.textContent = t;
    return p;
  };
  section(
    "Il vassoio d'ufficio",
    "left",
    label("Normale, sezione Home"),
    sample("normale", null, REST),
    label("Un elenco: la dimensione, si apre dal suo campo"),
    sample("elenco", null, REST),
    label("Colori del testo: si aprono dalla freccia"),
    sample("colori", null, REST),
    label("Zoom e carta"),
    sample("zoom", null, REST),
  );
  section(
    "Il vassoio d'ufficio: strettezze e riposo",
    "right",
    label("Stretto (sotto 520 px)"),
    sample("stretto", "460px", REST),
    label("Sottile (sotto 380 px)"),
    sample("sottile", "340px", REST),
    label("A riposo (Lettura)"),
    sample("quieto", null, REST, (bar) =>
      bar.say(`${icon("owl")}<span>Lettura: il documento com'è, senza segni di revisione. Si guarda e si cerca.</span>`),
    ),
    label("Sezione contestuale: un'immagine presa"),
    sample("contesto", null, { ...REST, obj: "img", wrap: "square" }, (bar) => bar.setSection("obj", false)),
    label("Trova e sostituisci"),
    findSample(lifetime),
  );
}

/// La riga «Trova» con «Sostituisci» aperto e un testo cercato (Ctrl+H e
/// «marzo» nella lettera del simulatore).
function findSample(lifetime: Lifetime): HTMLElement {
  const box = document.createElement("div");
  box.className = "kit-of";
  box.dataset.kitOf = "trova";
  // La riga sta in alto a destra del suo riquadro, come nel foglio.
  box.style.position = "relative";
  box.style.minHeight = "96px";
  const status = { current: 1, total: 2 };
  const row = createOfficeFindRow({
    placeholder: () => "Trova nel documento",
    canReplace: true,
    onSearch: () => status,
    onNext: () => status,
    onPrev: () => status,
    onReplaceOne: () => status,
    onReplaceAll: () => status,
    onClose: nothing,
    lifetime,
  });
  box.append(row.element);
  row.open("marzo", true);
  row.setStatus(status);
  return box;
}
