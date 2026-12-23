// @vitest-environment happy-dom
// Il cursore nelle caselle, nelle note e nell'intestazione, coi gesti veri e il motore vero: dove va un clic, che
// cosa sceglie Esc, che cosa succede a chi scrive dove un altro riquadro ha tolto il testo. Solo con
// `FUB_DOCX_WASM=1`, come `giro.motore.test.ts`.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHistory, recentNotices } from "../../../ui/notify";
import type { DocObject, DocPos, DocSelection, DocStory } from "../engine/protocol";
import { OBJECT_LEN } from "../object-at";
import { dxText } from "../strings";
import { desk, host, loadBench } from "./motore-test-support";

const ID = "Lettere/Lettera.docx";
const caretAt = (pos: DocPos): DocSelection => ({ anchor: pos, focus: pos });
const body = (path: number, off = 0): DocPos => ({ story: "body", path: [path], off });
const whole = (pos: DocPos): DocSelection => ({ anchor: pos, focus: { ...pos, off: pos.off + OBJECT_LEN } });
const partOf = (story: DocStory): number => (story === "body" ? -1 : story.part);

type Desk = Awaited<ReturnType<typeof desk>>;
let d: Desk;
let sessions: ReturnType<typeof host>["sessions"];

beforeAll(loadBench);
beforeEach(async () => {
  ({ sessions } = host());
  d = await desk(sessions, ID);
});
afterEach(() => {
  d.surface.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** Una casella nuova con `text`, e se si chiede al posto dato sulla prima pagina. */
async function box(text: string, at: DocPos, place: { x: number; y: number; width?: number; height?: number } | null = null): Promise<{ inside: DocPos; object: () => Promise<DocObject> }> {
  const made = await d.ctx.doc.cmd("insert.textBox", { text }, { selection: caretAt(at) });
  const inside: DocPos = { ...made.selection.focus, off: 0 };
  const object = async () => (await d.objects()).find((o) => o.parts.includes(partOf(inside.story)))!;
  if (place) await d.ctx.doc.cmd("arrange.bounds", { page: 0, ...place }, { selection: whole((await object()).pos) });
  await d.ctx.doc.cmd("caret.set", { pos: body(4) }, { selection: caretAt(body(4)) });
  await d.settled();
  return { inside, object };
}

describe("le caselle di un gruppo", () => {
  it("un clic, un doppio clic, i tasti ed Esc valgono lì, anche col gruppo ruotato", async () => {
    const one = await box("Prima", body(1), { x: 120, y: 420, width: 110, height: 50 });
    const two = await box("Seconda", body(1), { x: 300, y: 500, width: 110, height: 50 });
    const places = [(await one.object()).pos, (await two.object()).pos];
    d.ctx.pane.setSelection(whole(places[0]!), [places[1]!]);
    await d.ctx.doc.cmd("arrange.group");
    await d.settled();
    const group = async () => (await d.objects()).find((o) => o.kind === "group")!;
    expect((await group()).parts).toHaveLength(2);
    for (const degrees of [0, 40]) {
      await d.ctx.doc.cmd("arrange.rotation", { degrees }, { selection: whole((await group()).pos) });
      await d.ctx.doc.cmd("caret.set", { pos: body(4) }, { selection: caretAt(body(4)) });
      await d.settled();
      const at = { ...two.inside, off: 3 };
      await d.press(await d.spot(at));
      expect(d.ctx.state.get().selectedObject).toBeNull();
      expect(d.sel()).toEqual(caretAt(at));
      const before = await d.text(at);
      await d.write("q");
      expect(await d.text(at)).toBe(`${before.slice(0, 3)}q${before.slice(3)}`);
      await d.key("z", { ctrlKey: true });
      await d.twice(await d.spot(at));
      expect(d.sel()).toEqual({ anchor: two.inside, focus: { ...two.inside, off: 7 } });
      await d.key("Escape");
      expect(d.ctx.state.get().chosen?.kind).toBe("group");
      await d.key("Escape");
      expect(d.ctx.state.get().selectedObject).toBeNull();
    }
  }, 60_000);
});

describe("l'intestazione e le caselle", () => {
  it("un doppio clic su una casella del corpo nel margine prende la parola lì; accanto apre l'intestazione", async () => {
    const { inside } = await box("Mittente", body(1), { x: 100, y: 12, width: 120, height: 36 });
    const spot = await d.spot({ ...inside, off: 3 });
    expect(spot.y).toBeLessThan(d.ctx.pane.view().pages![0]!.body[0]);
    await d.twice(spot);
    expect(d.ctx.state.get().hf).toBe(false);
    expect(d.sel()).toEqual({ anchor: inside, focus: { ...inside, off: 8 } });
    await d.twice({ ...spot, x: 480, y: 40 });
    expect(d.ctx.state.get().hf).toBe(true);
    await d.write("Studio");
    expect(await d.text(d.ctx.pane.selection()!.focus)).toContain("Studio");
  }, 60_000);

  it("una casella dell'intestazione sotto la fascia si scrive col clic, e chiudendo il cursore torna dov'era", async () => {
    const was = body(3, 1);
    await d.press(await d.spot(was));
    await d.ctx.doc.cmd("insert.editHeader", { page: 0 }, { page: 0 });
    await d.settled();
    expect(d.ctx.state.get().hf).toBe(true);
    const made = await d.ctx.doc.cmd("insert.textBox", { text: "Timbro" }, { page: 0 });
    const inside: DocPos = { ...made.selection.focus, off: 2 };
    const stamp = (await d.objects()).find((o) => o.parts.includes(partOf(inside.story)))!;
    expect(stamp.hf).toBe(true);
    await d.ctx.doc.cmd("arrange.bounds", { page: 0, x: 380, y: 330 }, { selection: whole(stamp.pos) });
    await d.settled();
    const spot = await d.spot(inside);
    expect(spot.y).toBeGreaterThan(300);
    await d.press(spot);
    expect(d.ctx.state.get().hf).toBe(true);
    expect(d.sel()).toEqual(caretAt(inside));
    await d.write("q");
    expect(await d.text(inside)).toContain("Tiqmbro");
    await d.ctx.doc.cmd("insert.closeHeader");
    await d.settled();
    expect(d.sel()).toEqual(caretAt(was));
    expect(d.ctx.state.get().hf).toBe(false);
  }, 60_000);

  it("un clic in una casella del corpo mentre l'intestazione si apre scrive lì, fuori dall'intestazione", async () => {
    const { inside } = await box("Orario", body(1), { x: 300, y: 420, width: 120, height: 50 });
    const at = { ...inside, off: 2 };
    const spot = await d.spot(at);
    await d.pause();
    d.click({ page: 0, x: 200, y: 40 });
    d.click({ page: 0, x: 200, y: 40 });
    d.click(spot);
    d.type("q");
    await d.settled();
    expect(await d.text(inside)).toContain("Orqario");
    expect(d.ctx.pane.selection()?.focus.story).toEqual(inside.story);
    expect(d.ctx.state.get().hf).toBe(false);
  }, 60_000);
});

describe("Esc", () => {
  it("con Canc subito dopo toglie la casella, non una lettera", async () => {
    const { inside } = await box("Orario", body(1), { x: 300, y: 420, width: 120, height: 50 });
    await d.press(await d.spot({ ...inside, off: 2 }));
    const letter = await d.text(body(0));
    d.strike("Escape");
    d.strike("Delete");
    await d.settled();
    expect((await d.objects()).some((o) => o.parts.includes(partOf(inside.story)))).toBe(false);
    expect(await d.text(body(0))).toBe(letter);
  }, 60_000);

  it("con una lettera subito dopo la scrive accanto alla casella, che resta", async () => {
    const { inside } = await box("Orario", body(1), { x: 300, y: 420, width: 120, height: 50 });
    await d.press(await d.spot({ ...inside, off: 2 }));
    d.strike("Escape");
    d.type("q");
    await d.settled();
    expect((await d.objects()).some((o) => o.parts.includes(partOf(inside.story)))).toBe(true);
    expect(await d.text(inside)).toContain("Orario");
    expect(d.stories()).toEqual(["body", "body"]);
  }, 60_000);

  it("due volte in fretta in una casella dell'intestazione fa come piano: il cursore è dopo di lei, e l'intestazione resta aperta", async () => {
    await d.ctx.doc.cmd("insert.editHeader", { page: 0 }, { page: 0 });
    await d.settled();
    const made = await d.ctx.doc.cmd("insert.textBox", { text: "Timbro" }, { page: 0 });
    const inside: DocPos = { ...made.selection.focus, off: 2 };
    const ends: unknown[] = [];
    for (const quick of [false, true]) {
      await d.press(await d.spot(inside));
      expect(d.sel()).toEqual(caretAt(inside));
      d.strike("Escape");
      if (!quick) await d.settled();
      d.strike("Escape");
      await d.settled();
      expect(d.ctx.state.get().selectedObject).toBeNull();
      expect(d.ctx.state.get().hf, quick ? "in fretta" : "piano").toBe(true);
      ends.push(d.sel());
    }
    expect(ends[1]).toEqual(ends[0]);
    // Il terzo la chiude.
    await d.key("Escape");
    expect(d.ctx.state.get().hf).toBe(false);
  }, 60_000);

  it("da una nota coperta da una casella non sceglie la casella", async () => {
    const made = await d.ctx.doc.cmd("references.footnote", undefined, { selection: caretAt(body(0)) });
    const note = made.selection.focus;
    await d.write("Breve");
    const under = await d.spot({ ...note, off: note.off + 2 });
    await box("Sopra", body(1), { x: under.x - 40, y: under.y - 20, width: 120, height: 40 });
    await d.ctx.doc.cmd("caret.set", { pos: { ...note, off: note.off + 2 } });
    await d.settled();
    expect(d.ctx.keys.dispatch(new KeyboardEvent("keydown", { key: "Escape" }))).toBe(false);
    expect(d.ctx.pane.selection()?.focus.story).toEqual(note.story);
    expect(d.ctx.state.get().selectedObject).toBeNull();
  }, 60_000);
});

describe("il testo dove si scrive, tolto da un altro riquadro", () => {
  it("il cursore si vede dov'era la casella, e ciò che si batte intanto non finisce altrove", async () => {
    const { inside, object } = await box("Orario", body(2, 4));
    const other = await desk(sessions, ID, "pane:2");
    for (const quick of [true, false]) {
      await d.press(await d.spot({ ...inside, off: 2 }));
      expect(d.ctx.pane.selection()?.focus.story).toEqual(inside.story);
      clearHistory();
      const { pos } = await object();
      await other.ctx.doc.cmd("text.delete", undefined, { selection: whole(pos) });
      const letter = await other.text(body(0));
      if (!quick) {
        await vi.waitFor(() => expect(d.sel()).toEqual(caretAt(pos)), { timeout: 5000 });
        expect(d.ctx.pane.caret()?.caret).not.toBeNull();
        expect(recentNotices()).toEqual([]);
      }
      d.type("x");
      d.type("y");
      await d.settled();
      expect(await other.text(body(0))).toBe(letter);
      expect(d.sel()).toEqual(caretAt(pos));
      expect(recentNotices().map(({ text, times }) => [text, times])).toEqual([[dxText("storyLost"), 1]]);
      await d.write("z");
      expect(await other.text(body(0))).not.toBe(letter);
      await d.ctx.doc.undo(-1);
      await d.ctx.doc.undo(-1);
      await d.settled();
    }
    other.surface.destroy();
  }, 60_000);
});

describe("una casella nuova che prende il numero di quella tolta", () => {
  it("chi scriveva nella vecchia non scrive nella nuova; Annulla riporta la vecchia, e una lettera ci va", async () => {
    const { inside, object } = await box("Orario", body(2, 4));
    const other = await desk(sessions, ID, "pane:2");
    await d.press(await d.spot({ ...inside, off: 2 }));
    clearHistory();
    const { pos } = await object();
    await other.ctx.doc.cmd("text.delete", undefined, { selection: whole(pos) });
    const made = await other.ctx.doc.cmd("insert.textBox", { text: "Nuova" }, { selection: caretAt(body(3)) });
    expect(made.selection.focus.story).toEqual(inside.story);
    d.type("x");
    await d.settled();
    expect(await other.text(made.selection.focus)).toBe("Nuova");
    expect(d.sel()).toEqual(caretAt(pos));
    expect(recentNotices().map(({ text, times }) => [text, times])).toEqual([[dxText("storyLost"), 1]]);
    other.surface.destroy();
  }, 60_000);

  it("persa da fermi, dopo un Annulla la prima lettera si scrive dove si vede il cursore", async () => {
    const { inside, object } = await box("Orario", body(2, 4));
    const other = await desk(sessions, ID, "pane:2");
    await d.press(await d.spot({ ...inside, off: 2 }));
    const { pos } = await object();
    await other.ctx.doc.cmd("text.delete", undefined, { selection: whole(pos) });
    await other.ctx.doc.cmd("text.insert", { text: "k" }, { selection: caretAt(body(2)) });
    await vi.waitFor(() => expect(d.sel()).toEqual(caretAt({ ...pos, off: pos.off + 1 })), { timeout: 5000 });
    clearHistory();
    await d.ctx.doc.undo(-1);
    const at = d.sel().focus;
    const before = await d.text(at);
    await d.write("q");
    expect(await d.text(at)).not.toBe(before);
    expect(recentNotices()).toEqual([]);
    other.surface.destroy();
  }, 60_000);

  it("una nel corpo al posto di una dell'intestazione: il modo non resta quello di prima", async () => {
    await d.ctx.doc.cmd("insert.editHeader", { page: 0 }, { page: 0 });
    await d.settled();
    const stamp = await d.ctx.doc.cmd("insert.textBox", { text: "Timbro" }, { page: 0 });
    await d.press(await d.spot({ ...stamp.selection.focus, off: 2 }));
    expect(d.ctx.state.get().hf).toBe(true);
    const old = (await d.objects()).find((o) => o.parts.includes(partOf(stamp.selection.focus.story)))!;
    await d.ctx.doc.cmd("text.delete", undefined, { selection: whole(old.pos) });
    await d.ctx.doc.cmd("insert.closeHeader");
    await d.settled();
    const made = await d.ctx.doc.cmd("insert.textBox", { text: "Corpo" }, { selection: caretAt(body(2)) });
    expect(made.selection.focus.story).toEqual(stamp.selection.focus.story);
    await d.settled();
    expect(d.ctx.state.get().hf).toBe(false);
  }, 60_000);
});

describe("un link in una casella ruotata", () => {
  it("Ctrl e un clic lo seguono dove si vede", async () => {
    const { inside, object } = await box("Vedi", body(1), { x: 200, y: 420, width: 160, height: 60 });
    await d.ctx.doc.cmd("insert.link", { url: "https://fub.app/", text: "collegamento" }, { selection: caretAt({ ...inside, off: 4 }) });
    await d.ctx.doc.cmd("arrange.rotation", { degrees: 40 }, { selection: whole((await object()).pos) });
    await d.settled();
    for (const off of [6, 14]) {
      const at = { ...inside, off };
      expect((await d.ctx.doc.state([], caretAt(at))).link?.url).toBe("https://fub.app/");
      const spot = await d.spot(at);
      const { rects } = await d.ctx.doc.caret({ anchor: { ...inside, off: 4 }, focus: { ...inside, off: 16 } });
      const { inTurned } = await import("../objects/handles");
      expect(rects.some((r) => inTurned(r, 40, spot)), `lettera ${off}`).toBe(true);
    }
  }, 60_000);
});
