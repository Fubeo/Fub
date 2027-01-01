// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorSelection, EditorState, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { history, redo, undo, undoDepth } from "@codemirror/commands";
import { markdownGrammar } from "../grammar";
import { livePreview } from "../livepreview";
import { liveReveal, type RevealPolicy } from "../../../live-reveal";
import { renderMarkdown } from "../render";
import { forgetSigner } from "./author";
import { markdownComments, type MarkdownComments } from "./discussions";
import { readingSpot } from "./margin";
import { parsedView } from "../test-support";
import type { NoticeMessage } from "../../../../../ui/notify";
import { leaveArea } from "../../../../../state/leave-pane";
import { commitFields, fieldsHold } from "../../../../../state/open-fields";
import { declareClipboard } from "../../../../../platform/clipboard";
import { blockModel } from "../blocks/model";
import { noteCommentCount, noteFactsExtensions } from "../note-facts";

// I gesti dei commenti sulla vista vera: il primo messaggio, la risposta,
// Risolvi, Elimina, «Svuota i risolti», ciascuno un passo d'annullamento; il
// nome chiesto al primo commento; la nota cambiata da fuori; la sola lettura.

const notices = vi.hoisted(() => ({ calls: [] as { message: string; action?: { label: string; run: () => void } }[] }));
vi.mock("../../../../../ui/notify", async (actual) => {
  const real = await actual<typeof import("../../../../../ui/notify")>();
  return {
    ...real,
    // Il codice dentro un avviso si legge come testo, tra accenti gravi.
    notify: (message: NoticeMessage, _tone: string, action?: { label: string; run: () => void }) => {
      notices.calls.push({ message: typeof message === "string" ? message : message.map((part) => (typeof part === "string" ? part : `\`${part.code}\``)).join(""), action });
      return { withdraw() {} };
    },
  };
});
const store = vi.hoisted(() => ({ name: "Anna Bianchi", mode: "nome", saved: [] as [string, unknown][], fail: false }));
vi.mock("../../../../../host/query", () => ({
  settings: async () => [
    { spec: { key: "profile.name" }, value: store.name },
    { spec: { key: "comments.author" }, value: store.mode },
  ],
}));
vi.mock("../../../../../host/ipc", () => ({
  api: {
    setSetting: async (key: string, value: unknown) => {
      if (store.fail) throw new Error("disco pieno");
      store.saved.push([key, value]);
      if (key === "profile.name") store.name = String(value);
    },
  },
}));
vi.mock("mermaid", () => ({
  default: { initialize() {}, render: async () => ({ svg: "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>" }) },
}));

interface Harness {
  view: EditorView;
  comments: MarkdownComments;
  reading: HTMLElement;
  setReadOnly(value: boolean): void;
  setMode(mode: "source" | "live_preview" | "reading"): void;
}

const mounted: Harness[] = [];

/// `page`: il nome della nota per «Link»; `blocks`: il modello dei blocchi;
/// `facts`: la riga dei dati, che riceve il numero dei commenti.
interface Extra {
  readonly page?: string;
  readonly blocks?: boolean;
  readonly facts?: boolean;
  readonly reveal?: RevealPolicy;
}

function mount(doc: string, from = 0, to = from, extra: Extra = {}): Harness {
  const parent = document.createElement("div");
  const reading = document.createElement("div");
  document.body.append(parent, reading);
  let readOnly = false;
  let mode: "source" | "live_preview" | "reading" = "live_preview";
  let view: EditorView | null = null;
  const comments = markdownComments({
    forms: () => undefined,
    mode: () => mode,
    readOnly: () => readOnly,
    withView: (run) => (view ? run(view) : null),
    reading: () => reading,
    focus: () => view?.focus(),
    ...(extra.page !== undefined ? { page: () => extra.page! } : {}),
  });
  view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      selection: EditorSelection.single(from, to),
      extensions: [
        history(),
        markdown({ base: markdownGrammar }),
        extra.reveal ? Prec.highest(liveReveal.of(extra.reveal)) : [],
        livePreview({ openWikilink() {}, searchTag() {} }),
        comments.extension(),
        extra.blocks ? blockModel : [],
        extra.facts ? noteFactsExtensions({ current: () => null, actions: { openInspector() {}, searchTag() {} } }).field : [],
      ],
    }),
  });
  parsedView(view);
  const harness: Harness = {
    view,
    comments,
    reading,
    setReadOnly: (value) => { readOnly = value; },
    setMode: (next) => { mode = next; },
  };
  mounted.push(harness);
  return harness;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const popover = () => document.querySelector<HTMLElement>(".cm-fub-comment-popover");
/// L'ultimo avviso.
const last = () => notices.calls[notices.calls.length - 1]!;

/// Il testo nel campo del riquadro aperto, `undefined` se è chiuso.
const typed = () => popover()?.querySelector<HTMLTextAreaElement>(".cm-fub-comment-input")?.value;

/// Scrive nel campo del riquadro aperto e invia con Mod-Invio.
function typeAndSend(text: string): void {
  const input = popover()!.querySelector<HTMLTextAreaElement>(".cm-fub-comment-input")!;
  input.value = text;
  input.dispatchEvent(new Event("input"));
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
}

function press(label: string): void {
  const button = [...popover()!.querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent === label);
  if (!button) throw new Error(`nessun pulsante «${label}»`);
  button.click();
}

/// La data scritta nel file, al posto di quella di adesso.
const dated = (text: string) => text.replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/g, "DATA");

beforeEach(() => {
  notices.calls.length = 0;
  store.name = "Anna Bianchi";
  store.mode = "nome";
  store.saved.length = 0;
  store.fail = false;
  forgetSigner();
});
afterEach(() => {
  for (const each of mounted.splice(0)) {
    each.comments.destroy();
    each.view.destroy();
  }
  document.body.innerHTML = "";
});

describe("il primo messaggio", () => {
  it("scrive il commento sulla selezione, firmato col nome, in un passo d'annullamento", async () => {
    const doc = "Un paragrafo da commentare.\n";
    const { view, comments } = mount(doc, 3, 12);
    expect(comments.comment()).toBe(true);
    await settle();
    expect(popover()!.querySelector(".cm-fub-comment-quote")!.textContent).toBe("paragrafo");
    // Il passo che si commenta resta acceso mentre si scrive.
    expect(view.contentDOM.querySelector(".cm-fub-comment-range-on")?.textContent).toBe("paragrafo");
    typeAndSend("Da rivedere");
    expect(dated(view.state.doc.toString())).toBe("Un {==paragrafo==}{>>@Anna Bianchi DATA: Da rivedere<<} da commentare.\n");
    expect(popover()).toBeNull();
    // L'avviso dice che cosa è entrato nel file, come il prototipo.
    expect(dated(last().message)).toBe("Commento scritto nel testo: `{==paragrafo==}{>>@Anna Bianchi DATA: Da rivedere<<}`");
    expect(undoDepth(view.state)).toBe(1);
    undo(view);
    expect(view.state.doc.toString()).toBe(doc);
  });

  it("senza nome lo chiede, avvisa che finisce nel file e lo salva nelle Impostazioni", async () => {
    store.name = "";
    const { view, comments } = mount("Un paragrafo.\n", 3, 12);
    comments.comment();
    await settle();
    expect(popover()!.textContent).toContain("Il nome finisce nel file della nota");
    const name = popover()!.querySelector<HTMLInputElement>(".kit-field-input")!;
    expect(document.activeElement).toBe(name);
    name.value = "Luca Ferri";
    typeAndSend("Ok");
    await settle();
    expect(dated(view.state.doc.toString())).toBe("Un {==paragrafo==}{>>@Luca Ferri DATA: Ok<<}.\n");
    expect(store.saved).toEqual([["profile.name", "Luca Ferri"]]);
  });

  it("un nome che non si salva lo dice, e il commento lo porta lo stesso", async () => {
    store.name = "";
    store.fail = true;
    const { view, comments } = mount("Un paragrafo.\n", 3, 12);
    comments.comment();
    await settle();
    popover()!.querySelector<HTMLInputElement>(".kit-field-input")!.value = "Luca";
    typeAndSend("Ok");
    await settle();
    expect(dated(view.state.doc.toString())).toContain("{>>@Luca DATA: Ok<<}");
    expect(last().message).toContain("disco pieno");
  });

  it("con la firma «niente» il messaggio non ha autore e il nome non si chiede", async () => {
    store.name = "";
    store.mode = "niente";
    const { view, comments } = mount("Un paragrafo.\n", 3, 12);
    comments.comment();
    await settle();
    expect(popover()!.querySelector(".kit-field-input")).toBeNull();
    typeAndSend("Anonimo");
    expect(dated(view.state.doc.toString())).toBe("Un {==paragrafo==}{>>DATA: Anonimo<<}.\n");
  });

  it("con la firma «iniziali» scrive le iniziali", async () => {
    store.mode = "iniziali";
    const { view, comments } = mount("Un paragrafo.\n", 3, 12);
    comments.comment();
    await settle();
    typeAndSend("Ok");
    expect(dated(view.state.doc.toString())).toBe("Un {==paragrafo==}{>>@AB DATA: Ok<<}.\n");
  });

  it("una selezione su più blocchi diventa un commento nel primo, e il riquadro lo dice", async () => {
    const doc = "Primo blocco.\n\nSecondo blocco.\n";
    const { view, comments } = mount(doc, 6, doc.indexOf("Secondo") + 7);
    comments.comment();
    await settle();
    expect(popover()!.querySelector(".cm-fub-comment-note")!.textContent).toContain("più blocchi");
    typeAndSend("Uno");
    expect(dated(view.state.doc.toString())).toBe("Primo {==blocco.==}{>>@Anna Bianchi DATA: Uno<<}\n\nSecondo blocco.\n");
  });

  it("nel codice il commento va su un punto dopo il blocco, e il riquadro lo dice", async () => {
    const doc = "```js\nlet a = 1;\n```\n";
    const { view, comments } = mount(doc, 8, 12);
    comments.comment();
    await settle();
    expect(popover()!.querySelector(".cm-fub-comment-note")!.textContent).toContain("Nel codice");
    typeAndSend("Perché 1?");
    expect(dated(view.state.doc.toString())).toBe("```js\nlet a = 1;\n```\n\n{>>@Anna Bianchi DATA: Perché 1?<<}\n");
  });

  it("il Tab va dal nome al commento all'invio, e il fuoco portato fuori resta dove va", async () => {
    store.name = "";
    const { view, comments } = mount("Un paragrafo.\n", 3, 12);
    const elsewhere = document.createElement("button");
    elsewhere.textContent = "Altrove";
    document.body.append(elsewhere);
    comments.comment();
    await settle();
    const surface = popover()!;
    const name = surface.querySelector<HTMLInputElement>(".kit-field-input")!;
    const input = surface.querySelector<HTMLTextAreaElement>(".cm-fub-comment-input")!;
    const send = surface.querySelector<HTMLButtonElement>(".cm-fub-comment-send")!;
    input.value = "Ok";
    input.dispatchEvent(new Event("input"));
    const stops = [...surface.querySelectorAll<HTMLElement>("input, textarea, button")]
      .filter((each) => each.tabIndex >= 0 && !(each as HTMLButtonElement).disabled);
    expect(stops).toEqual([name, input, send]);
    // Col commento scritto e non inviato il riquadro resta, e il fuoco torna.
    elsewhere.focus();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(popover()).toBe(surface);
    expect(document.activeElement).toBe(input);
    // Senza, il fuoco va su un altro controllo: il riquadro si chiude e il fuoco
    // resta lì, non torna nel testo.
    input.value = "";
    input.dispatchEvent(new Event("input"));
    name.focus();
    elsewhere.focus();
    await settle();
    expect(popover()).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
    expect(view.hasFocus).toBe(false);
  });

  it("il fuoco tolto al riquadro (sul documento) non torna nel testo", async () => {
    store.name = "";
    const { view, comments } = mount("Un paragrafo.\n", 3, 12);
    comments.comment();
    await settle();
    const name = popover()!.querySelector<HTMLInputElement>(".kit-field-input")!;
    expect(document.activeElement).toBe(name);
    // Come fa chi riparte col Tab dall'inizio della pagina: il fuoco esce
    // senza destinazione e arriva poi sul `body`.
    name.blur();
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute("tabindex");
    await settle();
    expect(popover()).toBeNull();
    expect(view.hasFocus).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  it("chiuso senza inviare non scrive niente", async () => {
    const doc = "Un paragrafo.\n";
    const { view, comments } = mount(doc, 3, 12);
    comments.comment();
    await settle();
    popover()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(view.state.doc.toString()).toBe(doc);
    expect(view.contentDOM.querySelector(".cm-fub-comment-range-on")).toBeNull();
  });

  it("il testo cambiato mentre si scrive: il commento va sul passo, dov'è adesso", async () => {
    const { view, comments } = mount("Un paragrafo.\n", 3, 12);
    comments.comment();
    await settle();
    view.dispatch({ changes: { from: 0, insert: "Prima. " } });
    typeAndSend("Ok");
    expect(dated(view.state.doc.toString())).toBe("Prima. Un {==paragrafo==}{>>@Anna Bianchi DATA: Ok<<}.\n");
  });

  it("un invio che non può scrivere lascia il riquadro aperto col testo", async () => {
    const harness = mount("Un paragrafo.\n", 3, 12);
    const { view, comments } = harness;
    comments.comment();
    await settle();
    // La nota è diventata di sola lettura mentre si scriveva.
    harness.setReadOnly(true);
    typeAndSend("Un pensiero lungo");
    expect(last().message).toContain("sola lettura");
    expect(typed()).toBe("Un pensiero lungo");
    // Il passo non c'è più.
    harness.setReadOnly(false);
    const doc = view.state.doc.toString();
    view.dispatch({ changes: { from: 3, to: 12 } });
    typeAndSend("Un pensiero lungo");
    expect(last().message).toContain("non c'è più");
    expect(typed()).toBe("Un pensiero lungo");
    expect(view.state.doc.toString()).toBe(doc.slice(0, 3) + doc.slice(12));
  });
});

describe("mentre il riquadro si sta aprendo", () => {
  const DOC = "Un paragrafo da commentare.\n";

  it("«Commenta» due volte di fila apre un solo riquadro e scrive una sola volta", async () => {
    const { view, comments } = mount(DOC, 3, 12);
    comments.comment();
    comments.comment();
    await settle();
    expect(document.querySelectorAll(".cm-fub-comment-popover")).toHaveLength(1);
    typeAndSend("Una volta");
    expect(dated(view.state.doc.toString())).toBe("Un {==paragrafo==}{>>@Anna Bianchi DATA: Una volta<<} da commentare.\n");
    expect(popover()).toBeNull();
  });

  it("la nota cambiata durante l'attesa mostra la citazione e il passo spostati", async () => {
    const { view, comments } = mount(DOC, 3, 12);
    comments.comment();
    view.dispatch({ changes: { from: 0, insert: "Ecco. " } });
    await settle();
    expect(popover()!.querySelector(".cm-fub-comment-quote")!.textContent).toBe("paragrafo");
    expect(view.contentDOM.querySelector(".cm-fub-comment-range-on")?.textContent).toBe("paragrafo");
  });

  it("il passo tolto durante l'attesa non apre il riquadro e avvisa", async () => {
    const { view, comments } = mount(DOC, 3, 12);
    comments.comment();
    view.dispatch({ changes: { from: 3, to: 12 } });
    await settle();
    expect(popover()).toBeNull();
    expect(last().message).toContain("non c'è più");
  });

  it("la nota diventata di sola lettura durante l'attesa non apre il riquadro e avvisa", async () => {
    const { comments, setReadOnly } = mount(DOC, 3, 12);
    comments.comment();
    setReadOnly(true);
    await settle();
    expect(popover()).toBeNull();
    expect(notices.calls).toHaveLength(1);
    expect(last().message).toContain("sola lettura");
  });
});

describe("la discussione", () => {
  const NOTE = "Il {==passo==}{>>@Anna Bianchi 2026-11-08 17:40: Va riscritto.<<}{>>@Luca Ferri 2026-11-09 09:12: Sì.<<} poi.\n";
  const ANCHOR = NOTE.indexOf("passo");

  it("mostra la citazione e i messaggi; la risposta si accoda, un passo d'annullamento", async () => {
    const { view, comments } = mount(NOTE, 0);
    comments.open(ANCHOR);
    await settle();
    const box = popover()!;
    expect(box.querySelector(".cm-fub-comment-quote")!.textContent).toBe("passo");
    expect([...box.querySelectorAll(".cm-fub-comment-message b")].map((b) => b.firstChild!.textContent)).toEqual(["Anna", "Luca"]);
    expect([...box.querySelectorAll(".cm-fub-comment-message .cm-fub-comment-avatar")].map((a) => a.textContent)).toEqual(["AB", "LF"]);
    typeAndSend("Fatto");
    expect(dated(view.state.doc.toString())).toBe(dated(NOTE).replace("Sì.<<}", "Sì.<<}{>>@Anna Bianchi DATA: Fatto<<}"));
    // La discussione aperta segue il testo: il messaggio nuovo è lì.
    expect(popover()!.querySelectorAll(".cm-fub-comment-message")).toHaveLength(3);
    expect(dated(last().message)).toBe("Risposta aggiunta in coda: `{>>@Anna Bianchi DATA: Fatto<<}`");
    expect(undoDepth(view.state)).toBe(1);
  });

  it("una risposta che non si può scrivere resta nel campo", async () => {
    const harness = mount(NOTE, 0);
    harness.comments.open(ANCHOR);
    await settle();
    harness.setReadOnly(true);
    typeAndSend("Una risposta lunga");
    expect(last().message).toContain("sola lettura");
    expect(typed()).toBe("Una risposta lunga");
    harness.setReadOnly(false);
    typeAndSend(typed()!);
    expect(typed()).toBe("");
    expect(harness.view.state.doc.toString()).toContain("Una risposta lunga<<}");
  });

  it("il commento tolto da fuori mentre si risponde: il riquadro resta finché c'è la risposta", async () => {
    const { view, comments } = mount(NOTE, 0);
    comments.open(ANCHOR);
    await settle();
    const input = popover()!.querySelector<HTMLTextAreaElement>(".cm-fub-comment-input")!;
    input.value = "Una risposta lunga";
    input.dispatchEvent(new Event("input"));
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "Riscritta.\n" } });
    view.dispatch({ changes: { from: 0, insert: "E ancora. " } });
    expect(notices.calls.filter((each) => each.message.includes("non c'è più"))).toHaveLength(1);
    expect(typed()).toBe("Una risposta lunga");
    typeAndSend("Una risposta lunga");
    expect(notices.calls.filter((each) => each.message.includes("non c'è più"))).toHaveLength(2);
    expect(typed()).toBe("Una risposta lunga");
    expect(view.state.doc.toString()).toBe("E ancora. Riscritta.\n");
  });

  it("una risposta non inviata si ritrova: aperta un'altra discussione, chiuso il riquadro, dopo Risolvi e Annulla", async () => {
    const other = "{==altro==}{>>@Eva Neri 2026-11-02 10:00: E qui?<<}";
    const { view, comments } = mount(`${NOTE}\n${other}\n`, 0);
    const open = async (anchor: number) => {
      comments.open(anchor);
      await settle();
    };
    const draft = (text: string) => {
      const input = popover()!.querySelector<HTMLTextAreaElement>(".cm-fub-comment-input")!;
      input.value = text;
      input.dispatchEvent(new Event("input"));
    };
    await open(ANCHOR);
    draft("Una risposta lunga");
    await open(view.state.doc.toString().indexOf("altro"));
    expect(typed()).toBe("");
    await open(ANCHOR);
    expect(typed()).toBe("Una risposta lunga");
    press("Risolvi");
    last().action!.run();
    await open(ANCHOR);
    expect(typed()).toBe("Una risposta lunga");
    // Inviata, non torna.
    typeAndSend(typed()!);
    await open(view.state.doc.toString().indexOf("altro"));
    await open(ANCHOR);
    expect(typed()).toBe("");
  });

  describe("il testo non inviato di un riquadro chiuso", () => {
    const other = "{==altro==}{>>@Eva Neri 2026-11-02 10:00: E qui?<<}";
    const TWO = `${NOTE}\n${other}\n`;
    const OTHER = TWO.indexOf("altro");
    const write = (text: string) => {
      const input = popover()!.querySelector<HTMLTextAreaElement>(".cm-fub-comment-input")!;
      input.focus();
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const escape = () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    const open = async (each: Harness, anchor: number) => {
      each.comments.open(anchor);
      await settle();
    };

    it("in sola lettura la risposta torna nel campo, e resta anche dopo", async () => {
      const each = mount(TWO);
      await open(each, ANCHOR);
      write("Una risposta lunga");
      await open(each, OTHER);
      each.setReadOnly(true);
      await open(each, ANCHOR);
      expect(typed()).toBe("Una risposta lunga");
      await open(each, OTHER);
      each.setReadOnly(false);
      await open(each, ANCHOR);
      expect(typed()).toBe("Una risposta lunga");
    });

    it("Esc nel campo lascia la risposta, come dice l'avviso", async () => {
      const each = mount(TWO);
      await open(each, ANCHOR);
      write("Una risposta lunga");
      escape();
      expect(popover()).toBeNull();
      expect(fieldsHold()).toBe(false);
      await open(each, ANCHOR);
      expect(typed()).toBe("");
    });

    it("un commento nuovo a metà resta aperto: un altro commento o una discussione non lo chiudono", async () => {
      const each = mount(TWO, 0, 2);
      each.comments.comment();
      await settle();
      write("Un pensiero lungo");
      each.view.dispatch({ selection: { anchor: TWO.indexOf("poi"), head: TWO.indexOf("poi") + 3 } });
      for (const ask of [() => each.comments.comment(), () => each.comments.open(ANCHOR)]) {
        notices.calls.length = 0;
        (document.activeElement as HTMLElement).blur();
        ask();
        await settle();
        expect(typed()).toBe("Un pensiero lungo");
        expect(document.activeElement).toBe(popover()!.querySelector(".cm-fub-comment-input"));
        expect(notices.calls.map((call) => call.message).join()).toContain("non è ancora inviato");
      }
      typeAndSend("Un pensiero lungo");
      expect(dated(each.view.state.doc.toString())).toContain("{==Il==}{>>@Anna Bianchi DATA: Un pensiero lungo<<}");
    });

    it("una discussione aperta mentre un commento nuovo si sta aprendo resta la sola", async () => {
      const { comments } = mount(TWO, 0, 2);
      comments.comment();
      comments.open(ANCHOR);
      await settle();
      expect(document.querySelectorAll(".cm-fub-comment-popover")).toHaveLength(1);
      expect(popover()!.textContent).toContain("Va riscritto.");
    });

    it("chi porta via la pagina o la scheda si ferma, e il testo torna nel suo campo", async () => {
      const each = mount(TWO);
      const pane = each.view.dom.parentElement!;
      await open(each, ANCHOR);
      write("Una risposta lunga");
      await open(each, OTHER);
      escape();
      expect(popover()).toBeNull();
      expect(fieldsHold()).toBe(true);
      expect(fieldsHold(undefined, each.reading)).toBe(false);
      expect(await leaveArea(pane)).toBe(false);
      expect(typed()).toBe("Una risposta lunga");
      expect(document.activeElement).toBe(popover()!.querySelector(".cm-fub-comment-input"));
      expect(last().message).toContain("non è ancora inviato");
      // Una seconda volta è lo stesso campo, detto una volta sola.
      expect(await commitFields(undefined, undefined, undefined, pane)).toHaveLength(1);
      escape();
      expect(await leaveArea(pane)).toBe(true);
    });

    it("la discussione eliminata con la risposta a metà: la chiusura la mostra ancora", async () => {
      const each = mount(TWO);
      await open(each, ANCHOR);
      write("Una risposta lunga");
      press("Elimina");
      expect(popover()).toBeNull();
      expect(await leaveArea(each.view.dom.parentElement!)).toBe(false);
      expect(typed()).toBe("Una risposta lunga");
      expect(popover()!.querySelector(".cm-fub-comment-quote")!.textContent).toBe("passo");
      escape();
      expect(fieldsHold()).toBe(false);
    });

    describe("la risposta conosce la sua discussione", () => {
      const first = "{>>@Eva Neri 2026-11-02 10:00: ok?<<}";
      const TWINS = `{==uno==}${first} x\n\n{==due==}${first} y\n`;
      const quote = () => popover()?.querySelector(".cm-fub-comment-quote")?.textContent;
      const at = (each: Harness, text: string) => each.view.state.doc.toString().indexOf(text);
      const leave = (each: Harness) => leaveArea(each.view.dom.parentElement!);
      /// Una risposta scritta in «due», e il riquadro chiuso senza inviarla.
      const drafted = async (doc = TWINS) => {
        const each = mount(doc);
        await open(each, at(each, "due"));
        write("Per due");
        await open(each, at(each, "uno"));
        expect(typed()).toBe("");
        escape();
        return each;
      };

      it("due discussioni con lo stesso primo messaggio: la risposta torna alla sua", async () => {
        const each = await drafted();
        each.view.dispatch({ changes: { from: 0, insert: "Prima. " } });
        await open(each, at(each, "uno"));
        expect(typed()).toBe("");
        escape();
        expect(await leave(each)).toBe(false);
        expect(quote()).toBe("due");
        typeAndSend(typed()!);
        expect(dated(each.view.state.doc.toString())).toMatch(/uno==\}\{>>[^}]*\} x\n\n\{==due==\}.*Per due<<\} y/);
        expect(fieldsHold()).toBe(false);
      });

      it("la sua tolta dal testo: la chiusura la mostra senza commento, non sull'altra", async () => {
        const each = await drafted();
        const text = each.view.state.doc.toString();
        each.view.dispatch({ changes: { from: at(each, "{==due"), to: text.length } });
        await open(each, at(each, "uno"));
        expect(typed()).toBe("");
        escape();
        expect(await leave(each)).toBe(false);
        expect([quote(), typed()]).toEqual(["due", "Per due"]);
        const before = each.view.state.doc.toString();
        typeAndSend(typed()!);
        expect(each.view.state.doc.toString()).toBe(before);
        expect(typed()).toBe("Per due");
      });

      it("due commenti su un punto uguali, il suo tolto: non va sull'altro, nemmeno dopo Annulla", async () => {
        const each = mount(`Uno ${first} x\n\nDue ${first} y\n`);
        const second = at(each, "Due ") + 4;
        await open(each, second);
        write("Per due");
        press("Elimina");
        await open(each, 4);
        expect(typed()).toBe("");
        escape();
        expect(await leave(each)).toBe(false);
        expect(typed()).toBe("Per due");
        const before = each.view.state.doc.toString();
        typeAndSend(typed()!);
        expect(each.view.state.doc.toString()).toBe(before);
      });

      it("tolta e rimessa, se è la sola ritrova la risposta", async () => {
        const each = await drafted(TWINS.replace("ok?", "sì?"));
        const from = at(each, "{==due");
        each.view.dispatch({ changes: { from, to: each.view.state.doc.length } });
        undo(each.view);
        await open(each, at(each, "due"));
        expect(typed()).toBe("Per due");
      });

      it("il primo messaggio cambiato: il riquadro aperto e la risposta messa da parte restano suoi", async () => {
        const each = mount(TWINS);
        await open(each, at(each, "due"));
        write("Per due");
        const edit = (from: string, to: string) => {
          const start = each.view.state.doc.toString().lastIndexOf(from);
          each.view.dispatch({ changes: { from: start, to: start + from.length, insert: to } });
        };
        notices.calls.length = 0;
        edit("ok?", "va bene?");
        expect(notices.calls).toHaveLength(0);
        expect(popover()!.textContent).toContain("va bene?");
        await open(each, at(each, "uno"));
        edit("va bene?", "sicuro?");
        await open(each, at(each, "due"));
        expect(typed()).toBe("Per due");
        typeAndSend(typed()!);
        expect(dated(each.view.state.doc.toString())).toContain("sicuro?<<}{>>@Anna Bianchi DATA: Per due<<}");
      });

      it("col riquadro di un commento tolto si scrive ancora nella nota", async () => {
        const each = mount(`${"Testo lungo. ".repeat(20)}\n\n${TWINS.replace("ok?", "sì?")}`);
        await open(each, at(each, "due"));
        write("Per due");
        await open(each, at(each, "uno"));
        each.view.dispatch({ changes: { from: 0, to: each.view.state.doc.length } });
        expect(await leave(each)).toBe(false);
        expect(typed()).toBe("Per due");
        const errors: unknown[] = [];
        const log = vi.spyOn(console, "error").mockImplementation((...args) => void errors.push(args));
        try {
          for (const letter of ["a", "b", "c"]) each.view.dispatch({ changes: { from: each.view.state.doc.length, insert: letter } });
        } finally {
          log.mockRestore();
        }
        expect(errors).toEqual([]);
        expect(each.view.state.doc.toString()).toBe("abc");
        expect(typed()).toBe("Per due");
      });
    });

    it("Esc fuori dal campo chiude il riquadro e tiene la risposta", async () => {
      const each = mount(TWO);
      for (const elsewhere of [() => popover()!.querySelector<HTMLElement>(".cm-fub-comment-actions button")!.focus(), () => (document.activeElement as HTMLElement).blur()]) {
        await open(each, ANCHOR);
        write("Una risposta lunga");
        elsewhere();
        escape();
        expect(popover()).toBeNull();
        expect(fieldsHold()).toBe(true);
        await open(each, ANCHOR);
        expect(typed()).toBe("Una risposta lunga");
      }
    });

    it("Esc fuori dal campo di un commento nuovo a metà riporta nel campo", async () => {
      const each = mount(TWO, 0, 2);
      each.comments.comment();
      await settle();
      write("Un pensiero lungo");
      (document.activeElement as HTMLElement).blur();
      escape();
      expect(typed()).toBe("Un pensiero lungo");
      expect(document.activeElement).toBe(popover()!.querySelector(".cm-fub-comment-input"));
      escape();
      expect(popover()).toBeNull();
    });

    it("un commento nuovo in attesa della firma non si apre sopra la risposta che si riapre", async () => {
      const each = mount(TWO, 0, 2);
      await open(each, ANCHOR);
      write("Una risposta lunga");
      each.comments.comment();
      expect(await commitFields()).toHaveLength(1);
      await settle();
      expect(document.querySelectorAll(".cm-fub-comment-popover")).toHaveLength(1);
      expect(typed()).toBe("Una risposta lunga");
    });

    it("due note con una risposta a metà: si riapre un riquadro alla volta", async () => {
      const notes = [mount(TWO), mount(TWO)];
      for (const each of notes) {
        await open(each, ANCHOR);
        write("Una risposta lunga");
        await open(each, OTHER);
        escape();
      }
      for (let left = 2; left > 0; left--) {
        expect(await commitFields()).toHaveLength(left);
        await settle();
        expect(document.querySelectorAll(".cm-fub-comment-popover")).toHaveLength(1);
        expect(typed()).toBe("Una risposta lunga");
        escape();
      }
      expect(fieldsHold()).toBe(false);
    });
  });

  it("«Link» copia il link al blocco del commento, scrive l'id in un passo suo e lo dice", async () => {
    const copied: string[] = [];
    const undeclare = declareClipboard(async (text) => void copied.push(text));
    try {
      const { view, comments } = mount(NOTE, 0, 0, { page: "Mostra", blocks: true });
      comments.open(ANCHOR);
      await settle();
      const labels = [...popover()!.querySelectorAll(".cm-fub-comment-actions button")].map((button) => button.textContent);
      // Come il prototipo: Risolvi a sinistra; Link e poi Elimina a destra.
      expect(labels).toEqual(["Risolvi", "Link", "Elimina"]);
      press("Link");
      await settle();
      const id = /\^([a-z0-9]{6})\n$/.exec(view.state.doc.toString())?.[1];
      expect(id, "l'id del blocco è scritto in coda al paragrafo").toBeDefined();
      expect(copied).toEqual([`[[Mostra#^${id}]]`]);
      expect(last().message).toBe(`Copiato il link al commento: \`[[Mostra#^${id}]]\` porta a questo punto della nota. Il blocco ha ricevuto l'id \`^${id}\`.`);
      expect(undoDepth(view.state)).toBe(1);
      // La seconda volta l'id c'è già: niente da scrivere.
      press("Link");
      await settle();
      expect(copied[1]).toBe(copied[0]);
      expect(last().message).toBe(`Copiato il link al commento: \`[[Mostra#^${id}]]\` porta a questo punto della nota.`);
      expect(undoDepth(view.state)).toBe(1);
    } finally {
      undeclare();
    }
  });

  it("senza il nome della nota o il modello dei blocchi «Link» non c'è", async () => {
    const { comments } = mount(NOTE, 0, 0, { blocks: true });
    comments.open(ANCHOR);
    await settle();
    expect([...popover()!.querySelectorAll(".cm-fub-comment-actions button")].map((button) => button.textContent)).toEqual(["Risolvi", "Elimina"]);
  });

  it("la riga dei dati riceve il numero dei commenti aperti, e lo segue quando cambia", async () => {
    vi.useFakeTimers();
    try {
      const { view } = mount(NOTE, 0, 0, { facts: true });
      vi.advanceTimersByTime(0);
      expect(noteCommentCount(view.state)).toBe(1);
      view.dispatch({ changes: { from: view.state.doc.length, insert: "Altro {==qui==}{>>@Anna: e qui<<}.\n" } });
      // Non a ogni battuta: poco dopo l'ultima.
      expect(noteCommentCount(view.state)).toBe(1);
      vi.advanceTimersByTime(400);
      expect(noteCommentCount(view.state)).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("la risposta senza nome noto lo chiede come il primo commento, lo firma e lo salva", async () => {
    store.name = "";
    const { view, comments } = mount(NOTE, 0);
    comments.open(ANCHOR);
    await settle();
    expect(popover()!.textContent).toContain("Il nome finisce nel file della nota");
    const name = popover()!.querySelector<HTMLInputElement>(".kit-field-input")!;
    name.value = "Luca Ferri";
    typeAndSend("Fatto");
    await settle();
    expect(dated(view.state.doc.toString())).toBe(dated(NOTE).replace("Sì.<<}", "Sì.<<}{>>@Luca Ferri DATA: Fatto<<}"));
    expect(store.saved).toEqual([["profile.name", "Luca Ferri"]]);
    // Il nome è noto: il campo se ne va, e la risposta dopo lo porta.
    expect(popover()!.querySelector(".cm-fub-comment-name")).toBeNull();
    typeAndSend("Ancora");
    expect(dated(view.state.doc.toString())).toContain("{>>@Luca Ferri DATA: Ancora<<}");
  });

  it("con la firma «niente» la risposta non chiede il nome e non ha autore", async () => {
    store.name = "";
    store.mode = "niente";
    const { view, comments } = mount(NOTE, 0);
    comments.open(ANCHOR);
    await settle();
    expect(popover()!.querySelector(".cm-fub-comment-name")).toBeNull();
    typeAndSend("Fatto");
    expect(dated(view.state.doc.toString())).toBe(dated(NOTE).replace("Sì.<<}", "Sì.<<}{>>DATA: Fatto<<}"));
  });

  it("il clic sul testo commentato apre la discussione; un clic che sceglie del testo no", async () => {
    const { view } = mount(NOTE, 0);
    const click = (selection: EditorSelection) => {
      view.dispatch({ selection });
      const mark = view.contentDOM.querySelector<HTMLElement>(".cm-fub-comment-range")!;
      mark.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 1 }));
    };
    click(EditorSelection.single(ANCHOR, ANCHOR + 3));
    await settle();
    expect(popover()).toBeNull();
    click(EditorSelection.single(ANCHOR + 2));
    await settle();
    expect(popover()!.querySelector(".cm-fub-comment-quote")!.textContent).toBe("passo");
    // Il cursore resta dove il clic l'ha messo.
    expect(view.state.selection.main.head).toBe(ANCHOR + 2);
  });

  it("Risolvi toglie i segni, archivia in fondo, e Annulla torna indietro di un passo", async () => {
    const { view, comments } = mount(NOTE, 0);
    comments.open(ANCHOR);
    await settle();
    press("Risolvi");
    expect(dated(view.state.doc.toString())).toBe(
      "Il passo poi.\n\n%%fub:risolto DATA: passo%%\n%%> @Anna Bianchi DATA: Va riscritto.%%\n%%> @Luca Ferri DATA: Sì.%%\n",
    );
    expect(popover()).toBeNull();
    expect(undoDepth(view.state)).toBe(1);
    const notice = last();
    expect(notice.message).toContain("Risolto");
    notice.action!.run();
    expect(view.state.doc.toString()).toBe(NOTE);
    redo(view);
    expect(view.state.doc.toString()).toContain("%%fub:risolto");
  });

  it("Annulla dopo altre modifiche toglie soltanto il gesto", async () => {
    const { view, comments } = mount(NOTE, 0);
    comments.open(ANCHOR);
    await settle();
    press("Elimina");
    expect(view.state.doc.toString()).toBe("Il passo poi.\n");
    view.dispatch({ changes: { from: 0, insert: "Ecco. " } });
    last().action!.run();
    expect(view.state.doc.toString()).toBe(`Ecco. ${NOTE}`);
  });

  it("Risolvi con la nota cambiata da fuori risolve il commento dov'è adesso", async () => {
    const { view, comments } = mount(NOTE, 0);
    comments.open(ANCHOR);
    await settle();
    // Un'altra superficie, il disco: testo nuovo prima del commento e una
    // risposta arrivata nel frattempo.
    view.dispatch({ changes: [{ from: 0, insert: "Titolo nuovo.\n\n" }, { from: NOTE.indexOf(" poi"), insert: "{>>@Bea: anche io<<}" }] });
    expect(popover()!.querySelectorAll(".cm-fub-comment-message")).toHaveLength(3);
    press("Risolvi");
    const out = dated(view.state.doc.toString());
    expect(out.startsWith("Titolo nuovo.\n\nIl passo poi.\n\n%%fub:risolto DATA: passo%%\n")).toBe(true);
    expect(out).toContain("%%> @Bea: anche io%%");
  });

  it("il commento tolto da fuori chiude la discussione e lo dice", async () => {
    const { view, comments } = mount(NOTE, 0);
    comments.open(ANCHOR);
    await settle();
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "Riscritta da un'altra parte.\n" } });
    expect(popover()).toBeNull();
    expect(last().message).toContain("non c'è più");
  });

  it("le modifiche che spostano, tagliano o raddoppiano il testo commentato", async () => {
    const { view, comments } = mount(NOTE, 0);
    // Spostato: un paragrafo nuovo prima.
    view.dispatch({ changes: { from: 0, insert: "Nuovo.\n\n" } });
    expect(comments.snapshot().open.map((each) => each.quote)).toEqual(["passo"]);
    // Raddoppiato: la stessa riga incollata sotto.
    view.dispatch({ changes: { from: view.state.doc.length, insert: `\n${NOTE}` } });
    parsedView(view);
    expect(comments.snapshot().open.map((each) => each.quote)).toEqual(["passo", "passo"]);
    // Tagliato: via tutto il secondo paragrafo, commento compreso.
    const second = view.state.doc.toString().lastIndexOf("Il {==");
    view.dispatch({ changes: { from: second, to: view.state.doc.length } });
    parsedView(view);
    expect(comments.snapshot().open).toHaveLength(1);
    // La discussione si apre ancora dal passo, dov'è adesso.
    comments.open(view.state.doc.toString().indexOf("passo"));
    await settle();
    expect(popover()!.querySelector(".cm-fub-comment-quote")!.textContent).toBe("passo");
  });

  it("in sola lettura si legge, non si scrive", async () => {
    const harness = mount(NOTE, 0);
    harness.setReadOnly(true);
    harness.comments.open(ANCHOR);
    await settle();
    const box = popover()!;
    expect(box.querySelectorAll(".cm-fub-comment-message")).toHaveLength(2);
    expect(box.querySelector(".cm-fub-comment-input")).toBeNull();
    expect(box.querySelector(".cm-fub-comment-action")).toBeNull();
    // E un commento nuovo non si scrive: lo dice.
    harness.view.dispatch({ selection: { anchor: NOTE.indexOf("poi"), head: NOTE.indexOf("poi") + 3 } });
    expect(harness.comments.canComment()).toBe(false);
    harness.comments.comment();
    expect(last().message).toContain("sola lettura");
    expect(harness.view.state.doc.toString()).toBe(NOTE);
  });
});

describe("«Svuota i risolti»", () => {
  it("toglie l'archivio con un passo d'annullamento", () => {
    const doc = "Testo.\n\n%%fub:risolto 2026-11-16 14:02: q%%\n%%> @A: m%%\n";
    const { view, comments } = mount(doc, 0);
    expect(comments.snapshot().resolved).toHaveLength(1);
    comments.clearResolved();
    expect(view.state.doc.toString()).toBe("Testo.\n");
    expect(comments.snapshot().resolved).toHaveLength(0);
    last().action!.run();
    expect(view.state.doc.toString()).toBe(doc);
  });
});

describe("il margine", () => {
  const NOTE = "Il {==passo==}{>>@Anna Bianchi 2026-11-08 17:40: Va riscritto.<<}{>>@Luca: Sì.<<} poi.\n\nAltro {>>senza nome<<}.\n";

  it("quando non ha posto il segno sta nel testo: iniziali di chi ha cominciato e numero dei messaggi", async () => {
    const { view } = mount(NOTE, NOTE.length);
    view.contentDOM.style.paddingRight = "20px";
    view.requestMeasure();
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await settle();
    const signs = [...view.contentDOM.querySelectorAll<HTMLElement>(".cm-fub-comment-sign")];
    expect(signs.map((sign) => sign.textContent)).toEqual(["AB2", "?1"]);
    expect(signs[0]!.getAttribute("aria-label")).toBe("Commento di Anna Bianchi: 2 messaggi");
    expect(signs[1]!.getAttribute("aria-label")).toBe("Commento di Senza nome: 1 messaggio");
    signs[0]!.click();
    await settle();
    expect(popover()!.querySelector(".cm-fub-comment-quote")!.textContent).toBe("passo");
  });

  it("col margine il segno è un pulsante accanto alla pagina, acceso con la discussione aperta", async () => {
    const { view, comments } = mount(NOTE, NOTE.length);
    view.contentDOM.style.paddingRight = "96px";
    view.requestMeasure();
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const margin = view.scrollDOM.querySelector<HTMLElement>(".cm-fub-comment-margin")!;
    const bubbles = [...margin.querySelectorAll<HTMLElement>(".cm-fub-comment-bubble")];
    expect(bubbles.map((bubble) => bubble.textContent)).toEqual(["AB2", "?1"]);
    expect(view.contentDOM.querySelector(".cm-fub-comment-sign")).toBeNull();
    comments.open(Number(bubbles[0]!.dataset.anchor));
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(margin.querySelector("[data-active]")?.textContent).toBe("AB2");
  });

  it("l'archivio in fondo non si vede in Scrittura; col cursore dentro torna", () => {
    const doc = "Testo.\n\n%%fub:risolto 2026-11-16 14:02: q%%\n%%> @A: m%%\n";
    const { view } = mount(doc, 0);
    const shown = () => view.contentDOM.textContent ?? "";
    expect(shown()).not.toContain("fub:risolto");
    expect(view.contentDOM.querySelectorAll(".cm-line").length).toBeLessThan(4);
    view.dispatch({ selection: { anchor: doc.indexOf("%%fub") + 3 } });
    expect(view.state.doc.toString()).toBe(doc);
    expect(view.contentDOM.querySelectorAll(".cm-line").length).toBeGreaterThanOrEqual(4);
  });
});

describe("la Lettura", () => {
  it("il segno sta accanto al passo, l'archivio non occupa posto, e la discussione si legge", async () => {
    const doc = "Il {==passo==}{>>@Anna Bianchi 2026-11-08 17:40: Va riscritto.<<} poi.\n\n%%fub:risolto 2026-11-16 14:02: q%%\n%%> @A: m%%\n";
    const harness = mount(doc, 0);
    harness.setMode("reading");
    harness.reading.innerHTML = renderMarkdown(doc).html;
    const unmount = harness.comments.readingRendered();
    // Senza margine (la resa del banco non ha padding) il segno è nel testo.
    const sign = harness.reading.querySelector<HTMLElement>("mark.comment-range + .cm-fub-comment-sign")!;
    expect(sign.textContent).toBe("AB1");
    expect(harness.reading.querySelector<HTMLElement>(`p[data-md-from="${doc.indexOf("%%fub")}"]`)!.hidden).toBe(true);
    sign.click();
    await settle();
    expect(popover()!.querySelector(".cm-fub-comment-quote")!.textContent).toBe("passo");
    unmount();
    expect(harness.reading.querySelector(".cm-fub-comment-sign")).toBeNull();
  });

  it("un commento dopo un codice si trova dal pannello: si scorre al suo blocco", async () => {
    const doc = "Prima.\n\n```js\nlet a = 1;\n```\n{>>@Anna Bianchi 2026-11-08 17:40: Perché?<<}\n\nUltima.\n";
    const harness = mount(doc, 0);
    harness.setMode("reading");
    harness.reading.innerHTML = renderMarkdown(doc).html;
    const unmount = harness.comments.readingRendered();
    const spot = readingSpot(harness.reading, doc.indexOf("{>>"))!;
    const from = Number(spot.dataset.mdFrom);
    expect(from).toBeGreaterThanOrEqual(doc.indexOf("```js"));
    expect(from).toBeLessThanOrEqual(doc.indexOf("{>>"));
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); };
    try {
      const host = document.createElement("div");
      document.body.append(host);
      harness.comments.panels.list()[0]!.mount(host);
      host.querySelector<HTMLElement>("[data-anchor]")!.click();
      await settle();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
    expect(scrolled[0]).toBe(spot);
    expect(popover()!.textContent).toContain("Perché?");
    unmount();
  });
});

describe("il segno apre la discussione con ogni modo di vedere i segni", () => {
  it.each(["elemento", "riga", "mai"] as const)("%s, col cursore fuori e dentro il commento", async (reveal) => {
    const doc = "Il {==passo==}{>>@Anna: uno<<} resta.\n\nSotto.\n";
    for (const head of [doc.length, doc.indexOf("passo") + 2]) {
      const { view } = mount(doc, head, head, { reveal });
      view.dispatch({});
      await new Promise((resolve) => setTimeout(resolve, 60));
      view.contentDOM.querySelector<HTMLElement>(".cm-fub-comment-sign")!.click();
      await settle();
      expect(popover()!.querySelectorAll(".cm-fub-comment-message")).toHaveLength(1);
      typeAndSend("due");
      expect(dated(view.state.doc.toString())).toBe("Il {==passo==}{>>@Anna: uno<<}{>>@Anna Bianchi DATA: due<<} resta.\n\nSotto.\n");
      expect(popover()!.querySelectorAll(".cm-fub-comment-message")).toHaveLength(2);
      popover()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      view.dom.parentElement!.remove();
    }
  });
});

describe("il pannello", () => {
  it("una scheda apre la sua discussione, e la risposta si scrive", async () => {
    const { view, comments } = mount("Il {==passo==}{>>@Anna: uno<<} resta.\n", 0);
    const host = document.createElement("div");
    document.body.append(host);
    const unmount = comments.panels.list()[0]!.mount(host);
    host.querySelector<HTMLElement>(".cm-fub-comments-card")!.click();
    await new Promise((resolve) => setTimeout(resolve, 60));
    typeAndSend("due");
    expect(dated(view.state.doc.toString())).toBe("Il {==passo==}{>>@Anna: uno<<}{>>@Anna Bianchi DATA: due<<} resta.\n");
    expect(comments.snapshot().active).toBe(6);
    unmount();
  });

  it("aperta dal segno nel testo, Esc rende il fuoco al segno anche dopo una risposta", async () => {
    const { view } = mount("Il {==a==}{>>@Anna: uno<<} resta.\n", 0);
    await vi.waitFor(() => expect(view.contentDOM.querySelector(".cm-fub-comment-sign")).not.toBeNull());
    const sign = () => view.contentDOM.querySelector<HTMLElement>(".cm-fub-comment-sign")!;
    const escape = () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    for (const reply of [false, true]) {
      sign().focus();
      sign().click();
      await settle();
      const input = popover()!.querySelector<HTMLTextAreaElement>(".cm-fub-comment-input")!;
      if (reply) {
        input.value = "due";
        input.dispatchEvent(new Event("input"));
        popover()!.querySelector<HTMLButtonElement>(".cm-fub-comment-send")!.click();
      }
      input.focus();
      escape();
      expect(popover()).toBeNull();
      expect(document.activeElement).toBe(sign());
    }
  });

  it("una risposta inviata col pulsante lascia il fuoco nel campo", async () => {
    const { comments } = mount("Il {==a==}{>>@Anna: uno<<} resta.\n", 0);
    comments.open(6);
    await settle();
    const input = popover()!.querySelector<HTMLTextAreaElement>(".cm-fub-comment-input")!;
    const send = popover()!.querySelector<HTMLButtonElement>(".cm-fub-comment-send")!;
    input.value = "due";
    input.dispatchEvent(new Event("input"));
    send.focus();
    send.click();
    expect(popover()!.querySelectorAll(".cm-fub-comment-message")).toHaveLength(2);
    expect(send.disabled).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  it("aperta con Invio da una scheda, Esc rende il fuoco alla scheda", async () => {
    const { comments } = mount("Il {==a==}{>>@Anna: uno<<} e {==b==}{>>@Bea: due<<}.\n", 0);
    const host = document.createElement("div");
    document.body.append(host);
    const unmount = comments.panels.list()[0]!.mount(host);
    const card = () => host.querySelectorAll<HTMLElement>(".cm-fub-comments-card")[1]!;
    card().focus();
    card().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(popover()!.contains(document.activeElement)).toBe(true);
    expect(card().dataset.active).toBe("");
    popover()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(popover()).toBeNull();
    expect(document.activeElement).toBe(card());
    expect(card().dataset.active).toBeUndefined();
    unmount();
  });

  it("una scheda col fuoco lo tiene quando il pannello si rifà", async () => {
    const { view, comments } = mount("Il {==a==}{>>@Anna: uno<<} resta.\n", 0);
    const host = document.createElement("div");
    document.body.append(host);
    const unmount = comments.panels.list()[0]!.mount(host);
    const card = () => host.querySelector<HTMLElement>(".cm-fub-comments-card")!;
    card().focus();
    const end = view.state.doc.toString().indexOf("<<}") + 3;
    view.dispatch({ changes: { from: end, insert: "{>>@Bea: due<<}" } });
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(card().querySelector(".cm-fub-comments-replies")!.textContent).toBe("1 risposta");
    expect(document.activeElement).toBe(card());
    unmount();
  });

  it("«Svuota i risolti» porta il fuoco nel testo: il pulsante non c'è più", () => {
    const { view, comments } = mount("Testo.\n\n%%fub:risolto 2026-11-16 14:02: c%%\n%%> @A: m%%\n", 0);
    const host = document.createElement("div");
    document.body.append(host);
    const unmount = comments.panels.list()[0]!.mount(host);
    const clear = host.querySelector<HTMLButtonElement>("[data-action=clear]")!;
    clear.focus();
    clear.click();
    expect(view.state.doc.toString()).toBe("Testo.\n");
    expect(document.activeElement).toBe(view.contentDOM);
    unmount();
  });

  it("le discussioni aperte in ordine, poi i risolti, e il vuoto che dice come si comincia", async () => {
    const doc = "Il {==a==}{>>@Anna: uno<<}{>>@Luca: due<<} e {==b==}{>>@Bea: tre<<}.\n\n%%fub:risolto 2026-11-16 14:02: c%%\n%%> @A: m%%\n%%> @B: n%%\n";
    const { comments } = mount(doc, 0);
    const panel = comments.panels.list()[0]!;
    expect(panel.title()).toBe("Commenti");
    const host = document.createElement("div");
    document.body.append(host);
    const unmount = panel.mount(host);
    expect([...host.querySelectorAll(".cm-fub-comments-head")].map((h) => h.textContent)).toEqual(["Aperti2", "Risolti1"]);
    const cards = [...host.querySelectorAll<HTMLElement>(".cm-fub-comments-card[data-anchor]")];
    expect(cards.map((card) => card.querySelector(".cm-fub-comments-quote")!.textContent)).toEqual(["a", "b"]);
    expect(cards[0]!.querySelector(".cm-fub-comments-replies")!.textContent).toBe("1 risposta");
    expect(host.querySelector(".cm-fub-comments-archived")!.textContent).toBe("2 messaggi, archiviati in fondo alla nota in un commento %%");
    host.querySelector<HTMLButtonElement>("[data-action=clear]")!.click();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(host.querySelector(".cm-fub-comments-archived")).toBeNull();
    unmount();
    expect(host.childElementCount).toBe(0);

    const empty = mount("Senza commenti.\n", 0);
    const other = document.createElement("div");
    empty.comments.panels.list()[0]!.mount(other);
    expect(other.querySelector(".cm-fub-comments-empty")!.textContent).toMatch(/^Nessun commento aperto\. Seleziona del testo e premi .+M\.$/);
  });
});
