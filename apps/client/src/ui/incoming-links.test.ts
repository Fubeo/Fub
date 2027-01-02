// I `fub://` del sistema: chi legge si esegue, chi scrive aspetta il sì, un
// altro vault si apre soltanto se lo si chiede, e un campanello durante un giro
// non ne avvia un secondo in parallelo.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandOutcome } from "../host/contract";
import type { IncomingLink, IncomingPorts } from "./incoming-links";

const fake = vi.hoisted(() => ({
  invoke: vi.fn(),
  ring: null as null | (() => void),
  register: null as null | Promise<void>,
}));
vi.mock("../host/ipc", () => ({
  api: {
    invokeCommand: fake.invoke,
    // La coda passa dallo stesso finto dei comandi, col suo id.
    takePendingUris: () => fake.invoke("uri.pending", {}, "apply"),
    onPendingUris: async (handler: () => void) => {
      if (fake.register) await fake.register;
      fake.ring = handler;
      return () => { fake.ring = null; };
    },
  },
}));

import { t } from "../i18n/strings";
import { mountIncomingLinks, searchQuery } from "./incoming-links";
import { openLifetime } from "./lifetime";

const outcome = (effect: CommandOutcome["effect"], notify: string | null = null): CommandOutcome =>
  ({ notify, effect, undo: null, partial: null }) as CommandOutcome;

const queue = (actions: IncomingLink[], refused = 0) =>
  outcome({ kind: "custom", ns: "fub.uri.pending", payload: { actions, refused } });

const here = { asked: "Diario", root: "/v/Diario", current: true };

type Mocked = { [K in keyof IncomingPorts]: ReturnType<typeof vi.fn<IncomingPorts[K]>> };

function ports(answer = true, allowed: readonly string[] = []): Mocked {
  return {
    confirm: vi.fn<IncomingPorts["confirm"]>(async () => answer),
    currentVault: vi.fn<IncomingPorts["currentVault"]>(() => here.root),
    notify: vi.fn<IncomingPorts["notify"]>(),
    openVault: vi.fn<IncomingPorts["openVault"]>(async () => true),
    open: vi.fn<IncomingPorts["open"]>(async () => true),
    search: vi.fn<IncomingPorts["search"]>(),
    chooseVault: vi.fn<IncomingPorts["chooseVault"]>(),
    show: vi.fn<IncomingPorts["show"]>(async () => {}),
    allowed: vi.fn<IncomingPorts["allowed"]>(async () => allowed),
  };
}

/// Lascia girare le promesse finché il giro della coda è finito.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/// Risponde a `uri.pending` con le code date, una per chiamata, poi vuota.
function pendingSequence(...queues: CommandOutcome[]) {
  fake.invoke.mockImplementation(async (id: string, _args: unknown, mode: string) => {
    if (id === "uri.pending") return queues.shift() ?? queue([]);
    if (id === "uri.apply" && mode === "dry_run") {
      return outcome({ kind: "plan", summary: "Crea Ciao.md", docs: ["Ciao.md"], edits: [] } as never);
    }
    if (id === "uri.apply") return outcome({ kind: "navigate", doc: "Ciao.md" }, "Creata Ciao.md");
    throw new Error(id);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  fake.ring = null;
  fake.register = null;
});

describe("collegamenti fub:// in arrivo", () => {
  it("apre la nota al punto e nel posto chiesti, senza conferma", async () => {
    pendingSequence(queue([
      { raw: "fub://open?note=a", action: "open", writes: false, vault: here, note: "a", heading: "Due", split: "down" },
    ]));
    const p = ports();
    mountIncomingLinks(openLifetime(), p);
    await settle();
    expect(p.open).toHaveBeenCalledWith("a", "Due", null, "col");
    expect(p.confirm).not.toHaveBeenCalled();
  });

  it("«choose-vault» apre il selettore, senza conferma e senza scrivere", async () => {
    pendingSequence(queue([{ raw: "fub://choose-vault", action: "choose-vault", writes: false }]));
    const p = ports();
    mountIncomingLinks(openLifetime(), p);
    await settle();
    expect(p.chooseVault).toHaveBeenCalledTimes(1);
    expect(p.confirm).not.toHaveBeenCalled();
    expect(fake.invoke).not.toHaveBeenCalledWith("uri.apply", expect.anything(), expect.anything());
  });

  it("una nota che non c'è si dice, e non si crea", async () => {
    pendingSequence(queue([{ raw: "fub://open?note=x", action: "open", vault: here, note: "x" }]));
    const p = ports();
    p.open.mockResolvedValue(false);
    mountIncomingLinks(openLifetime(), p);
    await settle();
    expect(p.notify).toHaveBeenCalledWith(expect.stringContaining("x"), "guasto");
    expect(fake.invoke).not.toHaveBeenCalledWith("uri.apply", expect.anything(), "apply");
  });

  it("chi scrive mostra la prova e scrive soltanto dopo il sì", async () => {
    const link: IncomingLink = { raw: "fub://new?title=Ciao", action: "new", writes: true, vault: here, title: "Ciao" };
    pendingSequence(queue([link]));
    const no = ports(false);
    mountIncomingLinks(openLifetime(), no);
    await settle();
    expect(no.confirm).toHaveBeenCalledWith(expect.stringContaining("Crea Ciao.md"), expect.anything());
    expect(fake.invoke).toHaveBeenCalledWith("uri.apply", { uri: link.raw }, "dry_run");
    expect(fake.invoke).not.toHaveBeenCalledWith("uri.apply", expect.anything(), "apply");

    pendingSequence(queue([link]));
    const yes = ports(true);
    mountIncomingLinks(openLifetime(), yes);
    await settle();
    expect(fake.invoke).toHaveBeenCalledWith("uri.apply", { uri: link.raw }, "apply");
    expect(yes.show).toHaveBeenCalledWith("Ciao.md");
    expect(yes.notify).toHaveBeenCalledWith("Creata Ciao.md", "info");
  });

  it("un'azione consentita scrive senza chiedere; le altre chiedono ancora", async () => {
    const note: IncomingLink = { raw: "fub://new?title=Ciao", action: "new", writes: true, vault: here, title: "Ciao" };
    const capture: IncomingLink = { raw: "fub://capture?title=Ciao", action: "capture", writes: true, vault: here, title: "Ciao" };
    pendingSequence(queue([note, capture]));
    const p = ports(false, ["new"]);
    mountIncomingLinks(openLifetime(), p);
    await settle();
    expect(fake.invoke).toHaveBeenCalledWith("uri.apply", { uri: note.raw }, "apply");
    expect(fake.invoke).not.toHaveBeenCalledWith("uri.apply", { uri: note.raw }, "dry_run");
    expect(p.confirm).toHaveBeenCalledTimes(1);
    expect(fake.invoke).not.toHaveBeenCalledWith("uri.apply", { uri: capture.raw }, "apply");
  });

  it("una cattura chiede sempre, anche se `uri.allowed` la nomina, e dice che la provenienza non è verificata", async () => {
    const capture: IncomingLink = {
      raw: "fub://capture?title=Ciao&markdown=testo",
      action: "capture",
      writes: true,
      vault: here,
      title: "Ciao",
      markdown: "testo del ritaglio",
      source_url: "https://example.com/a",
    };
    pendingSequence(queue([capture]));
    const no = ports(false, ["capture", "new"]);
    mountIncomingLinks(openLifetime(), no);
    await settle();
    expect(fake.invoke).toHaveBeenCalledWith("uri.apply", { uri: capture.raw }, "dry_run");
    expect(fake.invoke).not.toHaveBeenCalledWith("uri.apply", { uri: capture.raw }, "apply");
    const [message] = no.confirm.mock.calls[0]!;
    expect(message).toContain("testo del ritaglio");
    expect(message).toContain("https://example.com/a");
    expect(message).toContain(t("incoming.capture.unverified"));

    pendingSequence(queue([capture]));
    const yes = ports(true, ["capture"]);
    mountIncomingLinks(openLifetime(), yes);
    await settle();
    expect(yes.confirm).toHaveBeenCalledTimes(1);
    expect(fake.invoke).toHaveBeenCalledWith("uri.apply", { uri: capture.raw }, "apply");
  });

  it("l'inizio di una cattura lunga non taglia a metà un'emoji", async () => {
    const markdown = `${"a".repeat(399)}😀 fine`;
    pendingSequence(queue([{ raw: "fub://capture?title=A&markdown=a", action: "capture", writes: true, vault: here, title: "A", markdown }]));
    const p = ports();
    mountIncomingLinks(openLifetime(), p);
    await settle();
    const [message] = p.confirm.mock.calls[0]!;
    expect(message).toContain(`${"a".repeat(399)}…`);
  });

  it("le catture si confermano una alla volta: la seconda aspetta la risposta alla prima", async () => {
    const first: IncomingLink = { raw: "fub://capture?title=A&markdown=a", action: "capture", writes: true, vault: here, title: "A", markdown: "a" };
    const second: IncomingLink = { raw: "fub://capture?title=B&markdown=b", action: "capture", writes: true, vault: here, title: "B", markdown: "b" };
    pendingSequence(queue([first, second]));
    let answer!: (yes: boolean) => void;
    const p = ports();
    p.confirm.mockImplementationOnce(() => new Promise<boolean>((resolve) => { answer = resolve; }));
    mountIncomingLinks(openLifetime(), p);
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(1);
    answer(false);
    await settle();
    await settle();
    expect(p.confirm).toHaveBeenCalledTimes(2);
    expect(fake.invoke).not.toHaveBeenCalledWith("uri.apply", { uri: first.raw }, "apply");
    expect(fake.invoke).toHaveBeenCalledWith("uri.apply", { uri: second.raw }, "apply");
  });

  it("un altro vault si apre dopo il sì; uno sconosciuto o rifiutato ferma il collegamento", async () => {
    const other = { asked: "Lavoro", root: "/v/Lavoro", current: false };
    pendingSequence(queue([
      { raw: "fub://open?vault=Lavoro&note=a", action: "open", vault: other, note: "a" },
      { raw: "fub://open?vault=Boh&note=a", action: "open", vault: { asked: "Boh", root: null, current: false }, note: "a" },
    ]));
    const p = ports();
    mountIncomingLinks(openLifetime(), p);
    await settle();
    expect(p.openVault).toHaveBeenCalledWith("/v/Lavoro");
    expect(p.open).toHaveBeenCalledTimes(1);
    expect(p.notify).toHaveBeenCalledWith(expect.stringContaining("Boh"), "guasto");

    pendingSequence(queue([{ raw: "fub://open?vault=Lavoro&note=a", action: "open", vault: other, note: "a" }]));
    const failed = ports();
    failed.openVault.mockResolvedValue(false);
    mountIncomingLinks(openLifetime(), failed);
    await settle();
    expect(failed.open).not.toHaveBeenCalled();
  });

  it("dopo un cambio di vault nello stesso giro, il vault corrente si guarda di nuovo", async () => {
    const work = { asked: "Lavoro", root: "/v/Lavoro", current: false };
    pendingSequence(queue([
      { raw: "fub://open?vault=Lavoro&note=b", action: "open", vault: work, note: "b" },
      { raw: "fub://open?vault=Lavoro&note=c", action: "open", vault: work, note: "c" },
      { raw: "fub://open?vault=Diario&note=a", action: "open", vault: here, note: "a" },
    ]));
    const p = ports();
    let now = here.root;
    p.currentVault.mockImplementation(() => now);
    p.openVault.mockImplementation(async (root) => { now = root; return true; });
    const seen: string[] = [];
    p.open.mockImplementation(async (note) => { seen.push(`${now} ${note}`); return true; });
    mountIncomingLinks(openLifetime(), p);
    await settle();
    expect(seen).toEqual(["/v/Lavoro b", "/v/Lavoro c", "/v/Diario a"]);
    // Una domanda per cambio: il secondo link di Lavoro lo trova già aperto.
    expect(p.confirm).toHaveBeenCalledTimes(2);
  });

  it("un collegamento non valido e la coda piena si dicono", async () => {
    pendingSequence(queue([{ raw: "fub://exec", error: "azione sconosciuta" }], 2));
    const p = ports();
    mountIncomingLinks(openLifetime(), p);
    await settle();
    expect(p.notify).toHaveBeenCalledWith(expect.stringContaining("azione sconosciuta"), "guasto");
    expect(p.notify).toHaveBeenCalledWith(expect.stringContaining("2"), "guasto");
  });

  it("un campanello durante il giro ne fa un altro alla fine, mai due insieme", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let active = 0;
    let peak = 0;
    let calls = 0;
    fake.invoke.mockImplementation(async () => {
      calls += 1;
      active += 1;
      peak = Math.max(peak, active);
      if (calls === 1) await gate;
      active -= 1;
      return queue([]);
    });
    const life = openLifetime();
    mountIncomingLinks(life, ports());
    await settle();
    fake.ring?.();
    fake.ring?.();
    release();
    await settle();
    await settle();
    expect(calls).toBe(2);
    expect(peak).toBe(1);
    life.close();
    expect(fake.ring).toBeNull();
  });

  it("un host senza la coda non è un guasto", async () => {
    fake.invoke.mockRejectedValue({ kind: "unknown_command", message: "uri.pending" });
    const p = ports();
    mountIncomingLinks(openLifetime(), p);
    await settle();
    expect(p.notify).not.toHaveBeenCalled();
  });

  it("la ricerca porta i filtri nella sintassi della barra", () => {
    expect(searchQuery({ raw: "", q: "lago", tag: "#viaggi", folder: "note di viaggio" }))
      .toBe('lago tag:viaggi folder:"note di viaggio"');
    expect(searchQuery({ raw: "", folder: 'Casa "al mare"' })).toBe('folder:"Casa \\"al mare\\""');
  });

  it("non chiede la coda finché l'iscrizione non finisce, e gestisce un link arrivato nel frattempo", async () => {
    let registered!: () => void;
    fake.register = new Promise<void>((resolve) => { registered = resolve; });
    const queued: IncomingLink[] = [];
    fake.invoke.mockImplementation(async (id: string) => {
      if (id === "uri.pending") return queue(queued.splice(0));
      throw new Error(id);
    });
    const p = ports();
    mountIncomingLinks(openLifetime(), p);
    await settle();
    expect(fake.invoke).not.toHaveBeenCalledWith("uri.pending", expect.anything(), expect.anything());

    queued.push({ raw: "fub://open?note=tardi", action: "open", writes: false, vault: here, note: "tardi" });
    registered();
    await settle();
    expect(fake.invoke).toHaveBeenCalledWith("uri.pending", {}, "apply");
    expect(p.open).toHaveBeenCalledWith("tardi", null, null, "here");
  });

  it("se la prima lettura della coda fallisce mentre arriva un campanello, rilegge e gestisce il link", async () => {
    let failFirst!: (error: Error) => void;
    let calls = 0;
    const link: IncomingLink = { raw: "fub://open?note=dopo", action: "open", writes: false, vault: here, note: "dopo" };
    fake.invoke.mockImplementation((id: string) => {
      if (id !== "uri.pending") throw new Error(id);
      calls += 1;
      if (calls === 1) return new Promise((_, reject) => { failFirst = reject; });
      return Promise.resolve(queue([link]));
    });
    const p = ports();
    mountIncomingLinks(openLifetime(), p);
    await settle();
    expect(calls).toBe(1);
    fake.ring?.();
    failFirst(new Error("coda giù"));
    await settle();
    expect(calls).toBe(2);
    expect(p.open).toHaveBeenCalledWith("dopo", null, null, "here");
    expect(p.notify).toHaveBeenCalledWith(expect.stringContaining("coda giù"), "guasto");
  });

  it("se la lettura della coda fallisce senza campanelli, la chiede una volta sola", async () => {
    let calls = 0;
    fake.invoke.mockImplementation(async (id: string) => {
      if (id !== "uri.pending") throw new Error(id);
      calls += 1;
      throw new Error("coda giù");
    });
    const p = ports();
    mountIncomingLinks(openLifetime(), p);
    await settle();
    await settle();
    expect(calls).toBe(1);
    expect(p.notify).toHaveBeenCalledTimes(1);
  });

  it("se la shell si chiude durante la prova non chiede conferma", async () => {
    const link: IncomingLink = { raw: "fub://new?title=Ciao", action: "new", writes: true, vault: here, title: "Ciao" };
    let finishPlan!: (out: CommandOutcome) => void;
    fake.invoke.mockImplementation((id: string, _args: unknown, mode: string) => {
      if (id === "uri.pending") return Promise.resolve(queue([link]));
      if (id === "uri.apply" && mode === "dry_run") {
        return new Promise<CommandOutcome>((resolve) => { finishPlan = resolve; });
      }
      throw new Error(`${id}:${mode}`);
    });
    const life = openLifetime();
    const p = ports();
    mountIncomingLinks(life, p);
    await settle();
    life.close();
    finishPlan(outcome({ kind: "plan", summary: "Crea Ciao.md", docs: ["Ciao.md"], edits: [] } as never));
    await settle();
    expect(p.confirm).not.toHaveBeenCalled();
    expect(fake.invoke).not.toHaveBeenCalledWith("uri.apply", expect.anything(), "apply");
  });

  it("se la shell si chiude durante la scrittura non apre la nota", async () => {
    const link: IncomingLink = { raw: "fub://new?title=Ciao", action: "new", writes: true, vault: here, title: "Ciao" };
    let finishApply!: (out: CommandOutcome) => void;
    fake.invoke.mockImplementation((id: string, _args: unknown, mode: string) => {
      if (id === "uri.pending") return Promise.resolve(queue([link]));
      if (id === "uri.apply" && mode === "apply") {
        return new Promise<CommandOutcome>((resolve) => { finishApply = resolve; });
      }
      throw new Error(`${id}:${mode}`);
    });
    const life = openLifetime();
    const p = ports(true, ["new"]);
    mountIncomingLinks(life, p);
    await settle();
    life.close();
    finishApply(outcome({ kind: "navigate", doc: "Ciao.md" }, "Creata Ciao.md"));
    await settle();
    expect(p.show).not.toHaveBeenCalled();
    expect(p.notify).not.toHaveBeenCalled();
  });
});
