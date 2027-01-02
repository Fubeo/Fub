// @vitest-environment happy-dom
//
// Le anteprime dei file Craft contro l'host finto: una risposta per documento
// e misura, una domanda sola in volo, il job `craft.render` che porta
// l'immagine quando finisce, e le risposte che si dimenticano
// quando il documento, il vault o il consenso cambiano. `renderPreview`, la
// sola che chiede l'anteprima all'app: una richiesta per chiave, la risposta
// in coda tenuta, `no_consent` che fa richiedere. Ogni caso riparte da moduli nuovi,
// perché il modulo ricorda le risposte.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeCraft, FakeHost } from "../host/fake";
import type { CraftPreview, CraftPreviewImage, CraftPreviewSize, CraftRenderConsent } from "../host/craft";

const box = vi.hoisted(() => ({
  host: null as FakeHost | null,
  /// Risponde al posto del finto, che conosce soltanto i file Craft: la
  /// risposta di `craft.preview` per un PDF (T31). `undefined` lascia fare al finto.
  preview: null as ((doc: string, size: string) => unknown) | null,
}));

vi.mock("../host/ipc", () => {
  const now = () => {
    if (!box.host) throw new Error("l'host finto non è stato montato");
    return box.host.module;
  };
  return {
    api: new Proxy(
      {},
      {
        get: (_t, name: string) => (...args: unknown[]) => {
          if (name === "invokeCommand" && args[0] === "craft.preview" && box.preview) {
            const { doc, size } = args[1] as { doc: string; size: string };
            const payload = box.preview(doc, size);
            if (payload !== undefined) {
              return Promise.resolve({ notify: null, effect: { kind: "custom", ns: "fub.craft", payload }, undo: null, partial: null });
            }
          }
          return (now().api as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args);
        },
      },
    ),
    onKernelEvent: (handler: (n: unknown) => void) => now().onKernelEvent(handler as never),
  };
});

const { createFakeHost } = await import("../host/fake");

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/// Un PNG di `width`×`height` in base64: la firma e l'intestazione bastano.
function png(width: number, height: number): CraftPreviewImage {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return { media_type: "image/png", data: btoa(String.fromCharCode(...bytes)), width, height, orientation: 1 };
}

/// L'anteprima che il job `craft.render` consegna per `preview`: l'immagine
/// fatta dall'app.
function rendered(preview: CraftPreview, image: CraftPreviewImage): CraftPreview {
  return { ...preview, origin: "cli", image, missing: null, render: null };
}

const LOGO = "Disegni/logo.vectorcraft";
const SCHIZZO = "Disegni/schizzo.vectorcraft";
/// I due nomi che LightCraft dà all'XMP di `Foto/IMG_0001.CR3`.
const XMPS = ["Foto/IMG_0001.xmp", "Foto/IMG_0001.CR3.xmp"];
const BYTES = { bytes: new Uint8Array([0x7b, 0x7d, 0xff]), mime: "application/octet-stream" };

async function boot(craft: FakeCraft, craftRender?: (doc: string, size: CraftPreviewSize) => Promise<CraftPreview>) {
  const host = createFakeHost({ resources: { [LOGO]: BYTES, [SCHIZZO]: BYTES, ...Object.fromEntries(XMPS.map((doc) => [doc, BYTES])) }, craft, ...(craftRender ? { craftRender } : {}) });
  box.host = host;
  vi.resetModules();
  const store = await import("./store");
  store.state.vaultRoot = "/vault";
  const kernel = await import("./kernel");
  const { openLifetime } = await import("../ui/lifetime");
  const previews = await import("./craft-previews");
  await kernel.startKernelRouter();
  const life = openLifetime();
  previews.mountCraftPreviews(life);
  const heard: string[] = [];
  previews.watchCraftPreviews(life, (doc) => heard.push(doc));
  return { host, previews, life, heard, store };
}

function renders(host: FakeHost): unknown[] {
  return host.atGate("craftRender").map((call) => call.args);
}

/// `craft_render` del finto: la risposta di `craft.preview` in coda.
function queuing(host: () => FakeHost) {
  return async (doc: string, size: CraftPreviewSize): Promise<CraftPreview> => {
    const outcome = await host().module.api.invokeCommand("craft.preview", { doc, size });
    return { ...(outcome.effect as { payload: CraftPreview }).payload, queued: true };
  };
}

function asked(host: FakeHost): unknown[] {
  return host.atGate("invokeCommand").map((call) => call.args);
}

beforeEach(() => {
  box.host = null;
});

describe("le anteprime dei file Craft", () => {
  it("chiede craft.preview col vault, e la seconda volta risponde la risposta tenuta", async () => {
    const { host, previews } = await boot({ docs: { [LOGO]: { image: png(4, 3), info: { format_version: "4" } } } });
    const first = await previews.previewOf(LOGO, "large");
    expect(first?.preview.origin).toBe("file");
    expect(first?.preview.image?.width).toBe(4);
    expect(first?.preview.info.format_version).toBe("4");
    // Soltanto `doc` e `size`: la shell non chiede mai di fare l'anteprima.
    expect(asked(host)).toEqual([["craft.preview", { doc: LOGO, size: "large" }, "apply", "/vault"]]);
    expect(await previews.previewOf(LOGO, "large")).toBe(first);
    // Un'altra misura è un'altra risposta.
    await previews.previewOf(LOGO, "small");
    expect(asked(host)).toHaveLength(2);
  });

  it("tiene una domanda sola in volo per chiave", async () => {
    const { host, previews } = await boot({});
    const release = host.throttle("invokeCommand");
    const one = previews.previewOf(LOGO, "large");
    const two = previews.previewOf(LOGO, "large");
    expect(two).toBe(one);
    release();
    await one;
    expect(asked(host)).toHaveLength(1);
  });

  it("un job_done di craft.render porta l'immagine, e chi richiede la trova senza chiedere", async () => {
    const { host, previews, heard } = await boot({ docs: { [LOGO]: { render: { app: "VectorCraft", consent: "ask" } } } });
    const plain = await previews.previewOf(LOGO, "large");
    expect(plain?.preview.render).toEqual({ app: "VectorCraft", consent: "ask" });
    expect(plain?.preview.queued).toBe(false);
    expect(plain?.preview.missing).toBe("absent");
    host.emit({ type: "job_done", id: "j1", job: "craft.render", result: { Ok: rendered(plain!.preview, png(8, 8)) } });
    await settle();
    expect(heard).toContain(LOGO);
    const done = previews.peekPreview(LOGO, "large");
    expect(done?.preview.origin).toBe("cli");
    expect(done?.preview.image?.width).toBe(8);
    const calls = asked(host).length;
    expect((await previews.previewOf(LOGO, "large"))?.preview.image?.width).toBe(8);
    expect(asked(host)).toHaveLength(calls);
  });

  it("un job_done di un altro documento non tocca questo", async () => {
    const { host, previews, heard } = await boot({});
    await previews.previewOf(LOGO, "large");
    const other = await previews.previewOf(SCHIZZO, "large");
    host.emit({ type: "job_done", id: "j1", job: "craft.render", result: { Ok: rendered(other!.preview, png(2, 2)) } });
    await settle();
    expect(heard).toEqual([SCHIZZO]);
    expect(previews.peekPreview(LOGO, "large")?.preview.image).toBeNull();
    expect(asked(host)).toHaveLength(2);
  });

  it("un job finito male non tocca un'anteprima che non aspettava", async () => {
    const error = { kind: "unserved" as const, message: "Nessuna app Craft installata può fare l'anteprima." };
    const { host, previews, heard } = await boot({});
    const before = await previews.previewOf(LOGO, "large");
    host.emit({ type: "job_done", id: "j1", job: "craft.render", result: { Err: error } });
    await settle();
    expect(heard).toEqual([]);
    expect(previews.peekPreview(LOGO, "large")).toBe(before);
    expect(before?.renderError).toBeNull();
  });

  it("una risposta senza revisione vale per ogni revisione chiesta", async () => {
    const { host, previews } = await boot({ docs: { [LOGO]: { revision: null } } });
    const first = await previews.previewOf(LOGO, "large");
    expect(first?.preview.revision).toBeNull();
    expect(await previews.previewOf(LOGO, "large", { revision: "qualunque" })).toBe(first);
    expect(asked(host)).toHaveLength(1);
  });

  it("un documento che cambia perde le sue risposte e lo dice; la domanda dopo legge la revisione nuova", async () => {
    const { host, previews, heard } = await boot({});
    const before = await previews.previewOf(LOGO, "large");
    host.writeFromOutside(LOGO, "{}");
    await settle();
    expect(heard).toContain(LOGO);
    expect(previews.peekPreview(LOGO, "large")).toBeNull();
    const after = await previews.previewOf(LOGO, "large");
    expect(after?.preview.revision).not.toBe(before?.preview.revision);
  });

  it("la foto o la copia accanto a un XMP che compare, sparisce o cambia nome fa rileggere l'XMP", async () => {
    for (const xmp of XMPS) {
      const { host, previews, heard } = await boot({ docs: { [xmp]: {} } });
      const beside = [
        { type: "entry_removed", id: "Foto/IMG_0001.CR3" },
        { type: "entry_changed", id: "Foto/IMG_0001-Edit.psd" },
        { type: "entry_renamed", from: "Foto/altra.CR3", to: "Foto/IMG_0001.CR3" },
        { type: "entry_renamed", from: "Foto/IMG_0001.CR3", to: "Foto/altra.CR3" },
      ];
      for (const event of beside) {
        await previews.previewOf(xmp, "large");
        heard.length = 0;
        host.emit(event as never);
        await settle();
        expect(heard, `${xmp} ${event.type}`).toEqual([xmp]);
        expect(previews.peekPreview(xmp, "large")).toBeNull();
      }
      // Un'altra foto, o lo stesso nome in un'altra cartella, non c'entra.
      const held = await previews.previewOf(xmp, "large");
      for (const id of ["Foto/IMG_0002.CR3", "Altre/IMG_0001.CR3", "Foto/Sotto/IMG_0001.CR3", "IMG_0001.CR3"]) {
        host.emit({ type: "entry_changed", id } as never);
      }
      await settle();
      expect(previews.peekPreview(xmp, "large")).toBe(held);
    }
  });

  it("una revisione diversa da quella chiesta non basta", async () => {
    const { host, previews } = await boot({});
    const first = await previews.previewOf(LOGO, "large");
    await previews.previewOf(LOGO, "large", { revision: first!.preview.revision! });
    expect(asked(host)).toHaveLength(1);
    await previews.previewOf(LOGO, "large", { revision: "altra" });
    expect(asked(host)).toHaveLength(2);
  });

  it("il vault che si chiude fa dimenticare tutto, e una risposta in volo non entra", async () => {
    const { host, previews, heard } = await boot({});
    await previews.previewOf(LOGO, "large");
    const release = host.throttle("invokeCommand");
    const late = previews.previewOf(SCHIZZO, "large");
    host.emit({ type: "vault_closed", root: "/vault" });
    await settle();
    expect(heard).toEqual([""]);
    expect(previews.peekPreview(LOGO, "large")).toBeNull();
    release();
    expect(await late).toBeNull();
    expect(previews.peekPreview(SCHIZZO, "large")).toBeNull();
  });

  it("un guasto del comando rifiuta la domanda e non si tiene", async () => {
    const { previews } = await boot({ component: false });
    await expect(previews.previewOf(LOGO, "large")).rejects.toMatchObject({ kind: "unknown_command" });
    expect(previews.peekPreview(LOGO, "large")).toBeNull();
  });

  it("dopo un guasto il file che cambia avvisa chi guarda, che lo rilegge", async () => {
    const { host, previews, heard } = await boot({});
    box.preview = () => { throw { kind: "not_found", message: "il file non c'è" }; };
    try {
      await expect(previews.previewOf(LOGO, "large")).rejects.toMatchObject({ kind: "not_found" });
    } finally {
      box.preview = null;
    }
    host.writeFromOutside(SCHIZZO, "{}");
    await settle();
    expect(heard).toEqual([]);
    host.writeFromOutside(LOGO, "{}");
    await settle();
    expect(heard).toContain(LOGO);
    expect((await previews.previewOf(LOGO, "large"))?.preview.doc).toBe(LOGO);
    // Letto: il guasto non conta più, e un cambio si annuncia una volta.
    heard.length = 0;
    host.writeFromOutside(LOGO, "{\"x\":1}");
    await settle();
    expect(heard.filter((doc) => doc === LOGO)).toHaveLength(1);
  });

  it("un guasto di byte che intanto sono cambiati non si dice: si richiede", async () => {
    const { host, previews } = await boot({});
    let refuse: (error: unknown) => void = () => {};
    const gate = new Promise<never>((_resolve, reject) => { refuse = reject; });
    const api = host.module.api as unknown as Record<string, unknown>;
    const invoke = api.invokeCommand;
    api.invokeCommand = () => gate;
    const asking = previews.previewOf(LOGO, "large");
    api.invokeCommand = invoke;
    host.writeFromOutside(LOGO, "{}");
    await settle();
    refuse({ kind: "not_found", message: "il file non c'è" });
    expect((await asking)?.preview.doc).toBe(LOGO);
  });

  it("legge l'esito del job e l'effetto del comando solo nella forma del contratto", async () => {
    const { previews } = await boot({});
    expect(previews.readRenderDone({ Err: { kind: "unserved", message: "no" } })).toEqual({ error: { kind: "unserved", message: "no" } });
    expect(previews.readRenderDone({ Ok: { version: 2 } })).toBeNull();
    expect(previews.readRenderDone(null)).toBeNull();
    expect(previews.readPreviewOutcome({ notify: null, effect: { kind: "done" }, undo: null } as never)).toBeNull();
    expect(previews.readPreviewOutcome({ notify: null, effect: { kind: "custom", ns: "altro", payload: {} }, undo: null } as never)).toBeNull();
  });

  it("chiusa la vita del montaggio, chi guardava non sente più niente", async () => {
    const { host, previews, life, heard } = await boot({});
    await previews.previewOf(LOGO, "large");
    life.close();
    host.writeFromOutside(LOGO, "{}");
    await settle();
    expect(heard).toEqual([]);
  });
});

describe("renderPreview", () => {
  const ON = { docs: { [LOGO]: { render: { app: "VectorCraft", consent: "on" as const } } } };

  it("previewOf non chiama mai craft_render; renderPreview una volta, e tiene la risposta in coda", async () => {
    const { host, previews, heard } = await boot(ON, queuing(() => box.host!));
    await previews.previewOf(LOGO, "large");
    await previews.previewOf(LOGO, "small");
    expect(renders(host)).toEqual([]);
    const answer = await previews.renderPreview(LOGO, "large");
    expect(answer?.preview.queued).toBe(true);
    expect(renders(host)).toEqual([[LOGO, "large"]]);
    expect(previews.peekPreview(LOGO, "large")).toBe(answer);
    expect(heard).toContain(LOGO);
    // Una risposta in coda non ne fa partire un'altra, e `previewOf` la trova.
    expect(await previews.renderPreview(LOGO, "large")).toBe(answer);
    expect(await previews.previewOf(LOGO, "large")).toBe(answer);
    expect(renders(host)).toHaveLength(1);
  });

  it("due richieste insieme (due riquadri) fanno una chiamata sola", async () => {
    const { host, previews } = await boot(ON, queuing(() => box.host!));
    const [a, b] = await Promise.all([previews.renderPreview(LOGO, "large"), previews.renderPreview(LOGO, "large")]);
    expect(a).toBe(b);
    expect(renders(host)).toHaveLength(1);
  });

  it("la risposta di craft.preview della stessa revisione non copre quella in coda; il job_done porta l'immagine", async () => {
    const { host, previews } = await boot(ON, queuing(() => box.host!));
    const queued = await previews.renderPreview(LOGO, "large");
    host.writeFromOutside(SCHIZZO, "{}");
    await settle();
    expect(previews.peekPreview(LOGO, "large")).toBe(queued);
    host.emit({ type: "job_done", id: "j1", job: "craft.render", result: { Ok: rendered(queued!.preview, png(8, 8)) } });
    await settle();
    expect(previews.peekPreview(LOGO, "large")?.preview.image?.width).toBe(8);
  });

  it("il job_done di un render partito prima che il documento cambiasse non entra", async () => {
    const { host, previews, heard } = await boot(ON, queuing(() => box.host!));
    const queued = await previews.renderPreview(LOGO, "large");
    host.writeFromOutside(LOGO, "{\"x\":1}");
    await settle();
    expect(previews.peekPreview(LOGO, "large")).toBeNull();
    heard.length = 0;
    host.emit({ type: "job_done", id: "j1", job: "craft.render", result: { Ok: rendered(queued!.preview, png(8, 8)) } });
    await settle();
    expect(previews.peekPreview(LOGO, "large")).toBeNull();
    expect(heard).toEqual([]);
    // La figura richiede: la risposta nuova è dei byte di adesso, e il
    // job_done vecchio, di un'altra revisione, non la copre.
    const fresh = await previews.previewOf(LOGO, "large");
    expect(fresh?.preview.revision).not.toBe(queued!.preview.revision);
    host.emit({ type: "job_done", id: "j2", job: "craft.render", result: { Ok: rendered(queued!.preview, png(8, 8)) } });
    await settle();
    expect(previews.peekPreview(LOGO, "large")).toBe(fresh);
    expect(previews.peekPreview(LOGO, "large")?.preview.image).toBeNull();
  });

  it("no_consent rifiuta e fa dimenticare le risposte: chi guarda richiede", async () => {
    const denied = { kind: "permission_denied", message: "Le anteprime fatte dalle app sono spente" };
    const { host, previews, heard } = await boot(ON, () => Promise.reject(denied));
    await previews.previewOf(LOGO, "large");
    heard.length = 0;
    await expect(previews.renderPreview(LOGO, "large")).rejects.toEqual(denied);
    expect(previews.peekPreview(LOGO, "large")).toBeNull();
    expect(heard).toEqual([""]);
    expect(renders(host)).toHaveLength(1);
  });

  it("un altro rifiuto (nessuna CLI) non tocca le risposte", async () => {
    const missing = { kind: "not_found", message: "nessuna CLI" };
    const { previews } = await boot(ON, () => Promise.reject(missing));
    const before = await previews.previewOf(LOGO, "large");
    await expect(previews.renderPreview(LOGO, "large")).rejects.toEqual(missing);
    expect(previews.peekPreview(LOGO, "large")).toBe(before);
  });

  it("il consenso che cambia fa dimenticare le risposte, tranne quelle in coda", async () => {
    const { host, previews, heard } = await boot(
      { docs: { [LOGO]: { render: { app: "VectorCraft", consent: "on" } }, [SCHIZZO]: { render: { app: "VectorCraft" } } } },
      queuing(() => box.host!),
    );
    const queued = await previews.renderPreview(LOGO, "large");
    await previews.previewOf(SCHIZZO, "large");
    heard.length = 0;
    host.emit({ type: "setting_changed", key: "craft.cli-previews", scope: "machine" });
    await settle();
    expect(heard).toEqual([""]);
    expect(previews.peekPreview(SCHIZZO, "large")).toBeNull();
    expect(previews.peekPreview(LOGO, "large")).toBe(queued);
    // Un'altra impostazione non tocca niente.
    await previews.previewOf(SCHIZZO, "large");
    heard.length = 0;
    host.emit({ type: "setting_changed", key: "craft.editor-paths", scope: "machine" });
    await settle();
    expect(heard).toEqual([]);
    expect(previews.peekPreview(SCHIZZO, "large")).not.toBeNull();
  });

  /// Ciò che il job consegna quando l'app è partita e non ha dato l'immagine:
  /// un'anteprima riuscita (`Ok`) che dice `failed`, non un errore.
  const failed = (preview: CraftPreview): CraftPreview => ({ ...preview, queued: false, image: null, missing: "failed" });

  it("l'app che non riesce toglie l'attesa: la scheda lo dice, e si può richiedere", async () => {
    const { host, previews, heard } = await boot(ON, queuing(() => box.host!));
    const queued = await previews.renderPreview(LOGO, "large");
    heard.length = 0;
    host.emit({ type: "job_done", id: "j1", job: "craft.render", result: { Ok: failed(queued!.preview) } });
    await settle();
    expect(heard).toEqual([LOGO]);
    expect(previews.peekPreview(LOGO, "large")?.preview).toMatchObject({ queued: false, missing: "failed" });
    await previews.renderPreview(LOGO, "large");
    expect(renders(host)).toHaveLength(2);
    expect(previews.peekPreview(LOGO, "large")?.preview.queued).toBe(true);
  });

  it("l'esito che arriva prima della risposta «in coda» vale: nessuna attesa che non finisce", async () => {
    // `hashed`: la risposta in coda non dice la revisione (un file letto a
    // pezzi), e l'esito dice quella della copia data all'app.
    for (const outcome of ["failed", "hashed", "error"] as const) {
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const queue = queuing(() => box.host!);
      const { host, previews } = await boot(ON, async (doc, size) => {
        await gate;
        const queued = await queue(doc, size);
        return outcome === "hashed" ? { ...queued, revision: null } : queued;
      });
      const plain = await previews.previewOf(LOGO, "large");
      const asking = previews.renderPreview(LOGO, "large");
      const error = { kind: "internal", message: "interrotta" };
      const result = outcome === "error" ? { Err: error } : { Ok: failed(plain!.preview) };
      host.emit({ type: "job_done", id: "j1", job: "craft.render", result } as never);
      await settle();
      release();
      const answer = await asking;
      expect(answer?.preview.queued, outcome).toBe(false);
      expect(previews.peekPreview(LOGO, "large"), outcome).toBe(answer);
      if (outcome === "error") expect(answer?.renderError).toEqual(error);
      else expect(answer?.preview.missing).toBe("failed");
    }
  });

  it("l'errore di un job è solo del documento che l'ha messo in coda", async () => {
    const jobs: Record<string, string> = { [LOGO]: "7", [SCHIZZO]: "8" };
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const queue = queuing(() => box.host!);
    const both = { docs: { [LOGO]: { render: { app: "VectorCraft", consent: "on" } }, [SCHIZZO]: { render: { app: "VectorCraft", consent: "on" } } } } as const;
    const { host, previews, heard } = await boot(both, async (doc, size) => {
      // La misura piccola di SCHIZZO ha la richiesta ancora in volo.
      if (size === "small") await gate;
      return { ...(await queue(doc, size)), job: size === "small" ? "9" : jobs[doc]! };
    });
    await previews.renderPreview(LOGO, "large");
    await previews.renderPreview(SCHIZZO, "large");
    const flying = previews.renderPreview(SCHIZZO, "small");
    heard.length = 0;
    const error = { kind: "conflict", message: "il file sta cambiando" };
    host.emit({ type: "job_done", id: "7", job: "craft.render", result: { Err: error } });
    await settle();
    expect(heard).toEqual([LOGO]);
    expect(previews.peekPreview(LOGO, "large")).toMatchObject({ preview: { queued: false }, renderError: error });
    expect(previews.peekPreview(SCHIZZO, "large")).toMatchObject({ preview: { queued: true }, renderError: null });
    release();
    expect(await flying).toMatchObject({ preview: { queued: true }, renderError: null });
    host.emit({ type: "job_done", id: "9", job: "craft.render", result: { Err: error } });
    await settle();
    expect(previews.peekPreview(SCHIZZO, "small")?.renderError).toEqual(error);
    expect(previews.peekPreview(SCHIZZO, "large")?.preview.queued).toBe(true);
  });

  it("il vault che cambia mentre la richiesta è in volo: la risposta non entra", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const queue = queuing(() => box.host!);
    const { host, previews } = await boot(ON, async (doc, size) => {
      await gate;
      return queue(doc, size);
    });
    const pending = previews.renderPreview(LOGO, "large");
    host.emit({ type: "vault_closed", root: "/vault" });
    await settle();
    release();
    expect(await pending).toBeNull();
    expect(previews.peekPreview(LOGO, "large")).toBeNull();
  });
});

describe("i PDF e i documenti, di cui l'anteprima la fa un'app (T31)", () => {
  const GUIDA = "Manuali/guida.pdf";

  /// L'anteprima di un PDF che manca, con l'app installata e il consenso
  /// `consent`; `image` la dà già fatta.
  function pdfPreview(doc: string, size: CraftPreviewSize, consent: CraftRenderConsent, image: CraftPreviewImage | null = null): CraftPreview {
    return {
      version: 2,
      doc,
      revision: "r1",
      size,
      origin: image ? "file" : "none",
      queued: false,
      image,
      missing: image ? null : "absent",
      limit_bytes: null,
      info: { app: "pdf", editor: "PdfCraft", format_version: null, bytes: 4, photo: null, edits: [], xmp: null },
      render: image ? null : { app: "PdfCraft", consent },
    };
  }

  beforeEach(() => {
    box.preview = null;
  });

  async function bootPdf(answer: (doc: string, size: CraftPreviewSize) => CraftPreview | undefined) {
    const asks: string[] = [];
    box.preview = (doc, size) => {
      const preview = answer(doc, size as CraftPreviewSize);
      if (preview) asks.push(`${doc}:${size}`);
      return preview;
    };
    const booted = await boot({ docs: {} }, async (doc, size) => ({ ...answer(doc, size)!, queued: true }));
    // Ciò che il montaggio della shell copia dal kernel: il componente acceso.
    booted.store.state.commandSpecs = await booted.host.module.api.listCommands();
    return { ...booted, asks };
  }

  it("un PDF che cambia sul disco perde le sue risposte, anche se per il kernel è una risorsa", async () => {
    const { host, previews, heard, asks } = await bootPdf((doc, size) => pdfPreview(doc, size, "off", png(8, 8)));
    await previews.previewOf(GUIDA, "small");
    host.emit({ type: "entry_changed", id: GUIDA, kind: "asset" });
    await settle();
    expect(heard).toContain(GUIDA);
    expect(previews.peekPreview(GUIDA, "small")).toBeNull();
    await previews.previewOf(GUIDA, "small");
    expect(asks).toEqual([`${GUIDA}:small`, `${GUIDA}:small`]);
    host.emit({ type: "entry_renamed", from: GUIDA, to: "Manuali/nuova.pdf", kind: "asset" });
    await settle();
    expect(previews.peekPreview(GUIDA, "small")).toBeNull();
  });

  it("renderOnOpen col consenso acceso e l'anteprima che manca: craft_render una volta, piccola", async () => {
    const { host, previews, asks } = await bootPdf((doc, size) => pdfPreview(doc, size, "on"));
    await previews.renderOnOpen(GUIDA);
    await previews.renderOnOpen(GUIDA);
    expect(asks).toEqual([`${GUIDA}:small`]);
    expect(renders(host)).toEqual([[GUIDA, "small"]]);
  });

  it("renderOnOpen non chiede niente all'app col consenso da chiedere o spento, con l'immagine, o per un altro file", async () => {
    for (const consent of ["ask", "off"] as const) {
      const { host, previews } = await bootPdf((doc, size) => pdfPreview(doc, size, consent));
      await previews.renderOnOpen(GUIDA);
      expect(renders(host), consent).toEqual([]);
    }
    const withImage = await bootPdf((doc, size) => pdfPreview(doc, size, "on", png(181, 256)));
    await withImage.previews.renderOnOpen(GUIDA);
    expect(renders(withImage.host)).toEqual([]);
    const other = await bootPdf((doc, size) => pdfPreview(doc, size, "on"));
    await other.previews.renderOnOpen(LOGO);
    expect(other.asks).toEqual([]);
    expect(renders(other.host)).toEqual([]);
  });

  it("renderOnOpen col componente fub.craft spento non chiede niente, nemmeno l'anteprima", async () => {
    const { host, previews, asks, store } = await bootPdf((doc, size) => pdfPreview(doc, size, "on"));
    store.state.commandSpecs = [];
    await previews.renderOnOpen(GUIDA);
    expect(asks).toEqual([]);
    expect(renders(host)).toEqual([]);
  });

  it("lo stesso PDF dieci volte in una nota: una domanda sola", async () => {
    const { previews, asks } = await bootPdf((doc, size) => pdfPreview(doc, size, "ask"));
    const answers = await Promise.all(Array.from({ length: 10 }, () => previews.previewOf(GUIDA, "small")));
    expect(asks).toEqual([`${GUIDA}:small`]);
    expect(new Set(answers).size).toBe(1);
  });

  it("renderOnOpen tiene per sé un guasto di craft.preview o di craft_render", async () => {
    const failing = await bootPdf(() => undefined);
    box.preview = () => {
      throw new Error("craft.preview è caduto");
    };
    await expect(failing.previews.renderOnOpen(GUIDA)).resolves.toBeUndefined();
    expect(renders(failing.host)).toEqual([]);
  });
});
