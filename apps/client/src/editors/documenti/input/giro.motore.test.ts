// @vitest-environment happy-dom
// Il giro della parte «input» col motore vero (piano dell'editor Word, T24, «Fatto quando»): nella lettera
// del banco si va con la tastiera a fine del primo paragrafo, si compone «perché» con l'IME, si incolla un
// HTML con un grassetto e un collegamento e poi un'immagine; smontata la superficie, il file salvato si
// riapre e ha tutto. La superficie è quella vera, coi suoi eventi sul campo nascosto; il worker gira nello
// stesso processo, col modulo compilato dal plugin (`build/docx-wasm.mjs`): questo file gira solo con
// `FUB_DOCX_WASM=1`, come `../sessione.motore.test.ts`.

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readDirectory, type ZipEntry } from "../../../ui/zip-parts";
import { RICH_PROFILE } from "../../core/component-surfaces";
import type { DocumentHandle } from "../context";
import type { DocObject, DocPos } from "../engine/protocol";
import { DocEngine } from "../engine/shared";
import { createFakeCanvas, fakePath } from "../paint/fake-canvas";
import { mountDocumentiSurface } from "../surface";
import { mount as mountInput } from ".";
import { desk, event, frame, host, lettera, loadBench } from "./motore-test-support";

beforeAll(loadBench);

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** Un PNG di un pixel. */
const PIXEL = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

async function parts(bytes: Uint8Array): Promise<Map<string, ZipEntry>> {
  const entries = await readDirectory(new Blob([new Uint8Array(bytes)]));
  return new Map(entries.map((entry) => [entry.name, entry]));
}

function clipboard(entries: Record<string, string>, files: File[] = []): { clipboardData: Pick<DataTransfer, "files" | "getData"> } {
  return { clipboardData: { files: files as unknown as FileList, getData: (type: string) => entries[type] ?? "" } };
}

describe("scrivere col motore vero (T24)", () => {
  it("tastiera, IME, incolla di un HTML e di un'immagine: salvati e riaperti, ci sono tutti", async () => {
    const { sessions, file, closing } = host();
    const id = "Lettere/Lettera.docx";
    const before = await parts(lettera);
    let doc: DocumentHandle | null = null;
    const parent = document.createElement("div");
    document.body.append(parent);
    const surface = mountDocumentiSurface(RICH_PROFILE, { paneId: "pane:1", documentId: id, parent }, {
      sessions,
      paintContext: () => createFakeCanvas().ctx,
      paintPath: fakePath,
      frame,
      observeSize: () => () => {},
      parts: [
        { name: "input", mount: mountInput },
        { name: "prova", mount: (ctx) => ((doc = ctx.doc), () => {}) },
      ],
    });
    const root = parent.querySelector<HTMLElement>(".dx")!;
    await vi.waitFor(() => expect(root.hasAttribute("data-loading")).toBe(false), { timeout: 20_000 });
    const ime = root.querySelector<HTMLTextAreaElement>(".dx-ime")!;
    const sent = vi.spyOn(DocEngine.prototype, "cmd");
    const asked = (command: string): number => sent.mock.calls.filter(([, name]) => name === command).length;
    /** I comandi in coda nel riquadro finiscono in ordine: l'ultimo dice che i primi sono finiti. */
    const settled = async (): Promise<void> => void (await doc!.cmd("review.wordCount"));

    // Mod+Home e Fine: a fine del primo paragrafo, la data su una riga sola.
    ime.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", ctrlKey: true, bubbles: true, cancelable: true }));
    ime.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
    // La composizione: l'anteprima si vede mentre si compone, il testo va al motore alla fine.
    ime.dispatchEvent(event("compositionstart", { data: "" }));
    ime.dispatchEvent(event("compositionupdate", { data: "perch" }));
    expect(root.querySelector<HTMLElement>(".dx-pre")?.textContent).toBe("perch");
    ime.dispatchEvent(event("compositionend", { data: " perché" }));
    await settled();
    expect(asked("caret.docStart")).toBe(1);
    expect(asked("caret.end")).toBe(1);
    expect(asked("text.insert")).toBe(1);

    // L'HTML con un grassetto e un collegamento, poi un'immagine sola, senza testo.
    const html = '<b>grassetto</b> <a href="https://example.org">collegamento</a>';
    ime.dispatchEvent(event("paste", clipboard({ "text/plain": "grassetto collegamento", "text/html": html })));
    await settled();
    expect(asked("edit.paste")).toBe(1);
    ime.dispatchEvent(event("paste", clipboard({}, [new File([PIXEL], "pixel.png", { type: "image/png" })])));
    // `FileReader` risponde dopo: l'immagine parte quando ha letto il file.
    await vi.waitFor(() => expect(asked("insert.picture")).toBe(1));
    await settled();

    // Smontata, la superficie salva e la sessione chiude.
    const gone = closing();
    surface.destroy();
    await gone;
    expect(file.writes).toBe(1);
    expect(sessions.has(id)).toBe(false);

    // Riaperta dai byte salvati, con un motore nuovo: la copia di tutto ha il testo e il suo vestito.
    const again = sessions.acquire(id);
    await again.ready;
    const all = await again.engine.cmd(null, "select.all");
    const copied = (await again.engine.cmd(all.outcome.selection, "edit.copy")).outcome.result as { text?: string; html?: string };
    expect(copied.text).toContain("perché");
    expect(copied.html).toContain("perché");
    expect(copied.html).toMatch(/<(b|strong)\b[^>]*>grassetto|font-weight:\s*(bold|700)[^>]*>grassetto/);
    expect(copied.html).toContain("example.org");
    const goneAgain = closing();
    again.release();
    await goneAgain;
    expect(file.writes).toBe(1);

    // Nessuna parte si perde, e c'è l'immagine nuova. Le parti che le modifiche non toccano non sono
    // uguali byte per byte: le rimette com'erano l'innesto dell'host alla scrittura (ADR 0255), che qui
    // l'host finto non fa (vedi `../sessione.motore.test.ts`).
    const after = await parts(file.bytes);
    expect([...before.keys()].filter((name) => !after.has(name))).toEqual([]);
    expect([...after.keys()].filter((name) => name.startsWith("word/media/") && !before.has(name))).toHaveLength(1);
    expect(after.get("word/media/barche.png")?.crc).toBe(before.get("word/media/barche.png")?.crc);
  }, 60_000);
});

describe("il clic nel testo che si vede, col motore vero", () => {
  it("in una casella e in una nota si scrive lì: anche salvato e riaperto, e Annulla lo toglie", async () => {
    const { sessions, file, closing } = host();
    const id = "Lettere/Lettera.docx";
    const { ctx, surface, press, write, key, spot, sel, stories, text } = await desk(sessions, id);

    let box: DocObject | null = null;
    for (let page = 0; page < ctx.doc.pageCount() && !box; page++) box = (await ctx.doc.objects({ page })).objects.find((o) => o?.textBox) ?? null;
    expect(box).not.toBeNull();
    const { page, x, y, w, h } = box!;
    await press({ page, x: x + 12, y: y + h / 2 });
    const story = ctx.pane.selection()!.focus.story;
    expect(story).not.toBe("body");
    const third: DocPos = { story, path: [0], off: 3 };
    await press(await spot(third));
    expect(sel()).toEqual({ anchor: third, focus: third });
    const before = await text(third);
    const body: DocPos = { story: "body", path: [0], off: 0 };
    const letter = await text(body);
    await press(await spot(third));
    await write("q");
    expect(await text(third)).toBe(`${before.slice(0, 3)}q${before.slice(3)}`);
    expect(await text(body)).toBe(letter);
    await press(await spot(third));
    await key("z", { ctrlKey: true });
    expect(await text(third)).toBe(before);

    // Trascinando fuori la scelta resta nella casella; dal testo, passando sopra la casella, resta nel testo.
    const inside = await spot(third);
    await press(inside, { page, x: x + w + 40, y: y + h + 30 });
    expect(stories()).toEqual([story, story]);
    expect(ctx.pane.selection()!.anchor).not.toEqual(ctx.pane.selection()!.focus);
    const under = (await ctx.doc.hit(page, x + 5, y + h / 2, false, "body"))!;
    const start = await spot({ ...under, off: 0 });
    await press({ ...start, y: start.y + 60 });
    expect(stories()).toEqual(["body", "body"]);
    await press({ page, x: 80, y: y + h + 60 }, inside);
    expect(stories()).toEqual(["body", "body"]);
    // Maiusc e un clic nella casella, dal testo: il cursore va lì, senza una scelta fra due testi.
    await press(inside, null, { shiftKey: true });
    expect(sel()).toEqual({ anchor: third, focus: third });

    // Esc sceglie la casella, un altro Esc la lascia nel testo.
    expect(ctx.state.get().selectedObject).toBeNull();
    await key("Escape");
    expect(ctx.state.get().chosen?.kind).toBe("text");
    expect(stories()).toEqual([box!.pos.story, box!.pos.story]);
    await key("Escape");
    expect(ctx.state.get().selectedObject).toBeNull();
    expect(stories()).toEqual([box!.pos.story, box!.pos.story]);

    await press(await spot(third));
    await write("q");
    // La nota: una nuova in cima, scritta e poi ritrovata col clic, anche a destra della sua riga corta.
    const made = await ctx.doc.cmd("references.footnote", undefined, { selection: { anchor: body, focus: body } });
    await write("Breve");
    const note = made.selection.focus;
    await press(await spot(body));
    expect(stories()).toEqual(["body", "body"]);
    const end = await spot({ ...note, off: note.off + 5 });
    await press({ ...end, x: end.x + 150 });
    await write("!");
    expect(await text(note)).toContain("Breve!");

    const gone = closing();
    surface.destroy();
    await gone;
    expect(file.writes).toBeGreaterThan(0);
    const again = sessions.acquire(id);
    await again.ready;
    const found = async (what: string) => (await again.engine.client.find(again.engine.docId!, what, null)).hits.map((one) => one.start.story);
    const typed = `${before.slice(0, 3)}q${before.slice(3, 6)}`;
    expect(await found(typed)).toHaveLength(1);
    expect((await found(typed))[0]).not.toBe("body");
    expect((await found("Breve!"))[0]).not.toBe("body");
    const goneAgain = closing();
    again.release();
    await goneAgain;
  }, 60_000);
});
