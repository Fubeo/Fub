// @vitest-environment happy-dom
// Il registratore quando qualcosa va storto: niente buchi nell'audio, e ciò che
// si è acquisito si recupera subito.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commitRecording, createAudioRecorder, recoverableRecordings, type CrashDeposit } from "./recorder";
import { createViewStateCrashDeposit } from "./recorder-store";
import { mountRecorderSurface } from "./recorder-surface";
import { formatBytes } from "./media-types";
import { t } from "../../i18n/strings";

const HEAD = [0x1a, 0x45, 0xdf, 0xa3];
let last: Recorder;
let track: { onended: (() => void) | null; stop: ReturnType<typeof vi.fn> };
let startThrows: Error | null;
let ask: () => Promise<unknown>;

class Recorder {
  static isTypeSupported(mime: string) { return mime === "audio/webm"; }
  state: "recording" | "inactive" = "inactive";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor() { last = this; }
  start() {
    if (startThrows) throw startThrows;
    this.state = "recording";
  }
  chunk(...bytes: number[]) { this.ondataavailable?.({ data: new Blob([new Uint8Array(bytes)]) }); }
  stop() {
    if (this.state === "inactive") throw new Error("already stopped");
    this.state = "inactive";
    this.chunk(9);
    queueMicrotask(() => this.onstop?.());
  }
}

/// Un deposito in memoria: `refuse` rifiuta il pezzo con quel primo byte, una chiave in `broken` non si legge.
function makeDeposit(refuse = -1) {
  const chunks = new Map<string, number[]>();
  const broken = new Set<string>();
  const deposit: CrashDeposit = {
    async append(key, chunk) {
      if (chunk[0] === refuse) throw new Error("disco pieno");
      chunks.set(key, [...(chunks.get(key) ?? []), ...chunk]);
    },
    async read(key) {
      if (broken.has(key)) throw new Error("illeggibile");
      return Uint8Array.from(chunks.get(key) ?? []);
    },
    async remove(key) { chunks.delete(key); },
    async list() { return [...chunks.keys()]; },
  };
  return { deposit, chunks, broken };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(() => {
  startThrows = null;
  track = { onended: null, stop: vi.fn() };
  ask = async () => ({ getTracks: () => [track] });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => ask() } });
  vi.stubGlobal("MediaRecorder", Recorder);
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function mount(deposit: CrashDeposit, write = async (id: string) => ({ id, revision: "r" }), finishing: (work: Promise<void>) => void = () => {}) {
  const close = mountRecorderSurface(document.body, {
    staging: deposit,
    attachment: { folder: "attachments", fromDocument: "note.md", write } as never,
    onEmbed: () => {},
    finishing,
  });
  const [start, stop] = document.body.querySelectorAll<HTMLButtonElement>("section > button");
  return { close, start: start!, stop: stop!, recovery: () => [...document.body.querySelectorAll<HTMLButtonElement>("section > div > button")] };
}

it("dopo un pezzo che non si è potuto scrivere non se ne scrive un altro", async () => {
  const { deposit, chunks } = makeDeposit(7);
  const recorder = createAudioRecorder(deposit, { onState: () => {} });
  await recorder.start();
  last.chunk(...HEAD);
  await settle();
  last.chunk(7);
  last.chunk(8);
  await settle();
  expect([...chunks.values()]).toEqual([HEAD]);
  expect(recorder.state).toBe("failed");
});

it("una registrazione illeggibile non nasconde le altre, e lo si dice", async () => {
  const { deposit, chunks, broken } = makeDeposit();
  chunks.set("media.recordings.a", HEAD).set("media.recordings.b", HEAD);
  broken.add("media.recordings.a");
  expect((await recoverableRecordings(deposit)).map((entry) => entry.id)).toEqual(["b"]);
  const surface = mount(deposit);
  await settle();
  expect(surface.recovery()).toHaveLength(1);
  expect(document.body.querySelector("[role=status]")!.textContent).toContain("illeggibile");
  surface.close();
});

it("annullare mentre si chiede il permesso lascia il microfono e non registra", async () => {
  let allow!: (media: unknown) => void;
  ask = () => new Promise((resolve) => (allow = resolve));
  const recorder = createAudioRecorder(makeDeposit().deposit, { onState: () => {} });
  const starting = recorder.start();
  await recorder.cancel();
  allow({ getTracks: () => [track] });
  await starting;
  expect(recorder.state).toBe("idle");
  expect(track.stop).toHaveBeenCalled();
});

it("si può annullare anche dopo un avvio fallito", async () => {
  startThrows = new Error("occupato");
  const recorder = createAudioRecorder(makeDeposit().deposit, { onState: () => {} });
  await expect(recorder.start()).rejects.toThrow("occupato");
  await recorder.cancel();
  expect(recorder.state).toBe("idle");
});

it("revocato il microfono, il recupero compare subito; mentre si registra non se ne avvia un'altra", async () => {
  const surface = mount(makeDeposit().deposit);
  surface.start.click();
  await settle();
  expect([surface.start.disabled, surface.stop.disabled]).toEqual([true, false]);
  last.chunk(...HEAD);
  track.onended!();
  await settle();
  expect(surface.recovery()).toHaveLength(1);
  expect([surface.start.disabled, surface.stop.disabled]).toEqual([false, true]);
  surface.close();
});

it("un salvataggio fallito mostra il recupero", async () => {
  const surface = mount(makeDeposit().deposit, async () => { throw new Error("disco pieno"); });
  surface.start.click();
  await settle();
  last.chunk(...HEAD);
  surface.stop.click();
  await settle();
  expect(surface.recovery()).toHaveLength(1);
  expect(surface.start.disabled).toBe(false);
  surface.close();
});

it("recuperarne una mentre se ne registra un'altra non tocca quella in corso", async () => {
  const { deposit, chunks } = makeDeposit();
  chunks.set("media.recordings.vecchia", HEAD);
  const surface = mount(deposit);
  await settle();
  surface.start.click();
  await settle();
  last.chunk(...HEAD);
  await settle();
  surface.recovery()[0]!.click();
  await settle();
  expect(chunks.size).toBe(1);
  expect(surface.recovery()).toEqual([]);
  expect([surface.start.disabled, surface.stop.disabled]).toEqual([true, false]);
  surface.close();
});

it("un altro riquadro non offre né salva la registrazione in corso; finita, la si recupera", async () => {
  const { deposit, chunks } = makeDeposit();
  const recorder = createAudioRecorder(deposit, { onState: () => {} });
  await recorder.start();
  last.chunk(...HEAD);
  await settle();
  const other = mount(deposit);
  await settle();
  expect(other.recovery()).toEqual([]);
  const write = vi.fn(async (id: string) => ({ id, revision: "r" }));
  // Nemmeno da un elenco vecchio.
  await expect(commitRecording(deposit, recorder.id, { folder: "attachments", fromDocument: "note.md", write } as never)).rejects.toThrow("ancora in corso");
  expect(write).not.toHaveBeenCalled();
  expect(chunks.size).toBe(1);
  other.close();
  await recorder.stop();
  expect((await recoverableRecordings(deposit)).map((entry) => entry.id)).toEqual([recorder.id]);
});

it("chiuso il riquadro che registrava, l'altro la recupera intera", async () => {
  const { deposit, chunks } = makeDeposit();
  const finishing: Promise<void>[] = [];
  const surface = mount(deposit, undefined, (work) => finishing.push(work));
  surface.start.click();
  await settle();
  last.chunk(...HEAD);
  surface.close();
  await Promise.all(finishing);
  // L'ultimo pezzo, che arriva dopo la chiusura, è scritto quando il lavoro finisce.
  expect(finishing).toHaveLength(1);
  expect([...chunks.values()]).toEqual([[...HEAD, 9]]);
  expect(await recoverableRecordings(deposit)).toHaveLength(1);
});

/// Lo stato dell'host, che risponde dopo un giro: chi legge e poi scrive si intreccia.
function makeState() {
  const values = new Map<string, unknown>();
  const refused = new Set<string>();
  const port = {
    async get(key: string) { await settle(); return structuredClone(values.get(key) ?? null); },
    async set(key: string, value: unknown) {
      await settle();
      if (refused.delete(key)) throw new Error("disco pieno");
      values.set(key, value);
    },
  };
  return { port, refused };
}

it("due riquadri che registrano insieme si recuperano tutti e due", async () => {
  const { port } = makeState();
  const panes: { close: () => void; recorder: Recorder; done: Promise<void> }[] = [];
  for (let n = 0; n < 2; n++) {
    const host = document.body.appendChild(document.createElement("div"));
    let finished!: (work: Promise<void>) => void;
    const done = new Promise<void>((resolve) => { finished = resolve; });
    const close = mountRecorderSurface(host, {
      staging: createViewStateCrashDeposit(port, "/vault"),
      attachment: { folder: "attachments", fromDocument: "note.md", write: async (id: string) => ({ id, revision: "r" }) } as never,
      onEmbed: () => {},
      finishing: finished,
    });
    host.querySelector<HTMLButtonElement>("section > button")!.click();
    await settle();
    panes.push({ close, recorder: last, done });
  }
  expect(panes[0]!.recorder).not.toBe(panes[1]!.recorder);
  // Un pezzo solo a testa, l'ultimo: un altro rimetterebbe la voce persa.
  for (const { close } of panes) close();
  await Promise.all(panes.map(({ done }) => done));
  expect(await recoverableRecordings(createViewStateCrashDeposit(port, "/vault"))).toHaveLength(2);
});

it("una scrittura rifiutata in un riquadro non ferma quelle dell'altro", async () => {
  const { port, refused } = makeState();
  const [one, two] = [createViewStateCrashDeposit(port, "/vault"), createViewStateCrashDeposit(port, "/vault")];
  refused.add("media.recordings.a");
  const failed = expect(one.append("media.recordings.a", new Uint8Array(HEAD))).rejects.toThrow("disco pieno");
  await two.append("media.recordings.b", new Uint8Array(HEAD));
  await failed;
  await one.append("media.recordings.a", new Uint8Array(HEAD));
  expect(await two.list("media.recordings.")).toEqual(["media.recordings.a", "media.recordings.b"]);
  expect(await two.read("media.recordings.a")).toEqual(new Uint8Array(HEAD));
});

it("i pezzi arrivati mentre il deposito scrive vanno insieme nella scrittura dopo, in ordine", async () => {
  const written: number[][] = [];
  const free: (() => void)[] = [];
  const { deposit } = makeDeposit();
  const recorder = createAudioRecorder({
    ...deposit,
    async append(_key, chunk) {
      written.push([...chunk]);
      await new Promise<void>((resolve) => { free.push(resolve); });
    },
  }, { onState: () => {} });
  await recorder.start();
  last.chunk(1);
  await settle();
  last.chunk(2);
  last.chunk(3, 4);
  last.chunk(5);
  await settle();
  expect(written).toEqual([[1]]);
  free.shift()!();
  await settle();
  expect(written).toEqual([[1], [2, 3, 4, 5]]);
  const done = recorder.stop();
  free.shift()!();
  // L'ultimo pezzo di chi si ferma arriva con la fermata.
  await settle();
  free.shift()?.();
  expect((await done).bytes).toBe(written.flat().length);
});

it("il deposito non rilegge la registrazione a ogni pezzo", async () => {
  const values = new Map<string, unknown>();
  const reads: string[] = [];
  const staging = createViewStateCrashDeposit({
    async get(key) { reads.push(key); return values.get(key) ?? null; },
    async set(key, value) { values.set(key, value); },
  }, "/vault-riletto");
  const key = "media.recordings.lunga";
  for (const n of [1, 2, 3]) await staging.append(key, Uint8Array.of(n));
  expect(reads.filter((read) => read === key)).toHaveLength(1);
  expect([...(await staging.read(key))!]).toEqual([1, 2, 3]);
});

it("lo stato si legge nella lingua di chi usa Fub, non col nome interno", async () => {
  const surface = mount(makeDeposit().deposit);
  const said = () => document.body.querySelector("[role=status]")!.textContent;
  surface.start.click();
  await settle();
  expect(said()).toBe(t("media.recorder.state.recording"));
  last.chunk(...HEAD);
  track.onended!();
  await settle();
  expect(said()).toBe(t("errors.recorder.revoked"));
  // Con il pezzo che arriva alla fermata.
  expect(surface.recovery()[0]!.textContent).toBe(t("media.recorder.recover", { size: formatBytes(HEAD.length + 1) }));
  surface.close();
});
