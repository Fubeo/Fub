// Cestinare una nota è un gesto della shell, e le tre cose che fa **di qua dal
// confine** — disinnescare un salvataggio, chiudere il documento giusto, mettere
// qualcosa al posto di ciò che non c'è più — non le prova nessun altro presidio:
// il comando che scrive è del registro, e `trashNote` di là è già misurato.
//
// Quel che si prova qui è la sola riga che con due riquadri sbagliava bersaglio:
// `isOpen(id)` domanda «è aperta in *qualche* riquadro», e la risposta serviva a
// chiudere il documento **attivo**. Cestinare dall'esploratore una nota aperta
// nell'altro riquadro chiudeva quella su cui si stava scrivendo, col buffer
// sporco dentro, e lasciava a schermo la nota appena cestinata.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  confirm: true,
  open: true,
  system: false,
}));

vi.mock("../host/dialog", () => ({ confirm: vi.fn(async () => fake.confirm) }));

vi.mock("../state/vault", () => ({
  trashNote: vi.fn(async () => ({ label: "Ripristina", steps: [] })),
  refreshDocuments: vi.fn(),
  trashesToSystem: vi.fn(async () => fake.system),
  undoLastOperation: vi.fn(async () => {}),
}));

vi.mock("../ui/notify", () => ({ notify: vi.fn() }));

vi.mock("../state/document-controller-open", () => ({
  isOpen: vi.fn(() => fake.open),
  closeDocument: vi.fn(),
}));

vi.mock("../state/document-session", () => ({
  documentSessions: {
    flush: vi.fn(async () => false),
    isDeletionPending: vi.fn(() => false),
    beginDeletion: vi.fn(() => true),
    cancelDeletion: vi.fn(),
    delete: vi.fn(async (_id: string, run: (id: string) => Promise<void>) => {
      await run(_id);
      return { kind: "deleted", dirty: true };
    }),
  },
}));

import { trashManyWithConfirm, trashOrThrow, trashWithConfirm } from "./trash";
import { closeDocument } from "../state/document-controller-open";
import { documentSessions } from "../state/document-session";
import { confirm } from "../host/dialog";
import { declareConfirm } from "../platform/confirm";
import { notify, type NoticeAction } from "../ui/notify";
import { t } from "../i18n/strings";
import { enterVaultVisit, leaveVaultVisit, vaultVisit } from "../state/store";
import { trashNote, undoLastOperation } from "../state/vault";

describe("cestinare una nota", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(documentSessions.isDeletionPending).mockReturnValue(false);
    fake.confirm = true;
    fake.open = true;
    fake.system = false;
    enterVaultVisit("/a");
  });

  afterEach(() => {
    enterVaultVisit("");
  });

  it("chiude la nota cestinata, e non mette al suo posto una nota qualunque", async () => {
    await trashWithConfirm("vittima.md");
    expect(closeDocument).toHaveBeenCalledWith("vittima.md");
  });

  it("nel cestino del vault non chiede conferma e offre Annulla", async () => {
    await trashWithConfirm("vittima.md");
    expect(confirm).not.toHaveBeenCalled();
    const action = vi.mocked(notify).mock.calls[0]?.[2] as NoticeAction | undefined;
    expect(action?.label).toBe("Annulla");
    await action?.run();
    expect(undoLastOperation).toHaveBeenCalledOnce();
  });

  it("un Annulla che non riesce dice di quale nota parla", async () => {
    vi.mocked(undoLastOperation).mockRejectedValueOnce(new Error("il disco è pieno"));
    await trashWithConfirm("Casa/vittima.md");
    await (vi.mocked(notify).mock.calls[0]?.[2] as NoticeAction).run();
    expect(notify).toHaveBeenLastCalledWith("Il ripristino di «vittima» non è riuscito: il disco è pieno", "guasto");
  });

  it("col cestino di sistema chiede; se l'utente ci ripensa non tocca niente", async () => {
    fake.system = true;
    fake.confirm = false;
    await trashWithConfirm("vittima.md");
    // Il bottone dice ciò che fa: sposta, non elimina.
    expect(vi.mocked(confirm).mock.calls[0]?.[1]).toMatchObject({ okLabel: "Sposta nel cestino" });
    expect(documentSessions.cancelDeletion).toHaveBeenCalledWith("vittima.md");
    expect(documentSessions.delete).not.toHaveBeenCalled();
    expect(closeDocument).not.toHaveBeenCalled();
  });

  // Una domanda che **rifiuta** (il dialogo di sistema che non si apre) non è
  // un sì e non può nemmeno restare senza risposta: la sessione resterebbe
  // sospesa — sola lettura, niente salvataggio né bozza — per un gesto che
  // nessuno ha confermato. Vale «no», come per il presentatore in-app.
  it("se la domanda rifiuta vale no: non cestina niente e ritira la cancellazione pendente", async () => {
    fake.system = true;
    vi.mocked(confirm).mockRejectedValueOnce(new Error("il dialogo non si apre"));
    await trashWithConfirm("vittima.md");
    expect(documentSessions.delete).not.toHaveBeenCalled();
    expect(closeDocument).not.toHaveBeenCalled();
    expect(documentSessions.beginDeletion).toHaveBeenCalledWith("vittima.md");
    expect(documentSessions.cancelDeletion).toHaveBeenCalledWith("vittima.md");
  });

  // Lo stesso guasto con un presentatore dichiarato (lo Scrittoio) non arriva
  // qui come rifiuto: la porta lo traduce in «no», e il «no» ritira la
  // cancellazione pendente.
  it("se a fallire è il presentatore in-app la risposta è no, e la cancellazione si ritira", async () => {
    fake.system = true;
    const retire = declareConfirm(() => Promise.reject(new Error("la superficie non si apre")));
    try {
      await trashWithConfirm("vittima.md");
    } finally {
      retire();
    }
    expect(confirm).not.toHaveBeenCalled();
    expect(documentSessions.cancelDeletion).toHaveBeenCalledWith("vittima.md");
    expect(documentSessions.delete).not.toHaveBeenCalled();
    expect(closeDocument).not.toHaveBeenCalled();
  });

  // La sessione possiede la bozza e la scarta insieme al documento, così il
  // pannello non può dimenticare il gemello su disco di un buffer sporco.
  it("delega alla sessione la cancellazione della bozza", async () => {
    await trashWithConfirm("vittima.md");
    expect(documentSessions.delete).toHaveBeenCalledWith("vittima.md", expect.any(Function));
  });

  it("se la nota non si cestina lo dice col suo nome, e torna scrivibile", async () => {
    vi.mocked(trashNote).mockRejectedValueOnce(new Error("il disco è pieno"));
    await trashWithConfirm("Note/vittima.md");
    expect(documentSessions.cancelDeletion).toHaveBeenCalledWith("Note/vittima.md");
    expect(closeDocument).not.toHaveBeenCalled();
    expect(vi.mocked(notify).mock.calls).toEqual([
      [t("trash.failed", { doc: "vittima", reason: "il disco è pieno" }), "guasto"],
    ]);
  });

  // La lavagna dice i guasti al suo posto: riceve l'errore, col nome dentro.
  it("a chi dice i guasti da sé l'errore arriva col nome della nota", async () => {
    vi.mocked(trashNote).mockRejectedValueOnce(new Error("il disco è pieno"));
    await expect(trashOrThrow("Note/vittima.md")).rejects.toThrow(
      t("trash.failed", { doc: "vittima", reason: "il disco è pieno" }),
    );
    expect(notify).not.toHaveBeenCalled();
  });

  it("non chiude niente per una nota che non era aperta", async () => {
    fake.open = false;
    await trashWithConfirm("vittima.md");
    expect(closeDocument).not.toHaveBeenCalled();
  });

  // Nel cestino finisce il file: le parole ancora nel buffer devono arrivarci
  // prima che la sessione smetta di salvare, o «Annulla» non le riporta.
  it("salva le ultime battute prima di cominciare la cancellazione", async () => {
    const order: string[] = [];
    vi.mocked(documentSessions.flush).mockImplementationOnce(async (id) => { order.push(`salva ${id}`); return false; });
    vi.mocked(documentSessions.beginDeletion).mockImplementationOnce((id) => { order.push(`comincia ${id}`); return true; });
    vi.mocked(trashNote).mockImplementationOnce(async (id) => { order.push(`cestina ${id}`); return null; });
    await trashWithConfirm("vittima.md");
    expect(order).toEqual(["salva vittima.md", "comincia vittima.md", "cestina vittima.md"]);
  });

  it("se il testo non si salva non cestina, e lo dice", async () => {
    vi.mocked(documentSessions.flush).mockResolvedValueOnce(true);
    await trashWithConfirm("vittima.md");
    expect(documentSessions.beginDeletion).not.toHaveBeenCalled();
    expect(trashNote).not.toHaveBeenCalled();
    expect(closeDocument).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(t("document.unsaved_blocks", { doc: "vittima" }), "guasto");
  });

  it("un secondo gesto mentre la nota si salva non ne apre un altro", async () => {
    let saved!: (dirty: boolean) => void;
    vi.mocked(documentSessions.flush).mockImplementationOnce(() => new Promise((resolve) => { saved = resolve; }));
    const first = trashWithConfirm("vittima.md");
    await trashWithConfirm("vittima.md");
    saved(false);
    await first;
    expect(trashNote).toHaveBeenCalledOnce();
  });

  it("se il vault cambia mentre la nota si salva, non cestina", async () => {
    vi.mocked(documentSessions.flush).mockImplementationOnce(async () => {
      leaveVaultVisit();
      enterVaultVisit("/b");
      return false;
    });
    await trashWithConfirm("vittima.md");
    expect(documentSessions.beginDeletion).not.toHaveBeenCalled();
    expect(trashNote).not.toHaveBeenCalled();
  });

  it("ignora un secondo gesto mentre la conferma è pendente", async () => {
    vi.mocked(documentSessions.isDeletionPending).mockReturnValue(true);

    await trashWithConfirm("vittima.md");

    expect(documentSessions.beginDeletion).not.toHaveBeenCalled();
    expect(documentSessions.delete).not.toHaveBeenCalled();
    expect(closeDocument).not.toHaveBeenCalled();
  });

  it("l'azione Annulla passa la permanenza del gesto anche se il vault cambia prima del clic", async () => {
    const visit = vaultVisit();
    await trashWithConfirm("vittima.md");
    leaveVaultVisit();
    enterVaultVisit("/b");
    const action = vi.mocked(notify).mock.calls[0]?.[2] as NoticeAction | undefined;
    await action?.run();
    expect(undoLastOperation).toHaveBeenCalledTimes(1);
    expect(undoLastOperation).toHaveBeenCalledWith(visit, expect.objectContaining({ steps: expect.any(Array) }));
  });

  it("se il vault cambia durante la conferma, non cestina e ritira la cancellazione", async () => {
    fake.system = true;
    vi.mocked(confirm).mockImplementationOnce(async () => {
      leaveVaultVisit();
      enterVaultVisit("/b");
      return true;
    });
    await trashWithConfirm("vittima.md");
    expect(trashNote).not.toHaveBeenCalled();
    expect(documentSessions.delete).not.toHaveBeenCalled();
    expect(documentSessions.cancelDeletion).toHaveBeenCalledWith("vittima.md");
    expect(closeDocument).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("passa a trashNote la radice del vault catturata all'inizio del gesto", async () => {
    vi.mocked(documentSessions.delete).mockImplementationOnce(async (id, run) => {
      leaveVaultVisit();
      enterVaultVisit("/b");
      await run(id);
      return { kind: "deleted", dirty: false };
    });
    await trashWithConfirm("vittima.md");
    expect(trashNote).toHaveBeenCalledWith("vittima.md", "/a");
  });
});

describe("cestinare più note insieme", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(documentSessions.isDeletionPending).mockReturnValue(false);
    fake.confirm = true;
    fake.open = true;
    fake.system = false;
    enterVaultVisit("/a");
  });

  afterEach(() => {
    enterVaultVisit("");
  });

  it("le cestina tutte in fila e lo dice una volta sola", async () => {
    expect(await trashManyWithConfirm(["a.md", "b.md", "a.md"])).toBe(2);
    expect(documentSessions.delete).toHaveBeenCalledTimes(2);
    expect(closeDocument).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("col cestino di sistema fa una sola domanda; se si rifiuta non tocca niente", async () => {
    fake.system = true;
    fake.confirm = false;
    expect(await trashManyWithConfirm(["a.md", "b.md"])).toBe(0);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(vi.mocked(confirm).mock.calls[0]?.[1]).toMatchObject({ okLabel: "Sposta nel cestino" });
    expect(documentSessions.delete).not.toHaveBeenCalled();
    expect(documentSessions.cancelDeletion).toHaveBeenCalledTimes(2);
  });

  it("un guasto su una nota non ferma le altre", async () => {
    vi.mocked(documentSessions.delete).mockImplementationOnce(async () => {
      throw new Error("no");
    });
    expect(await trashManyWithConfirm(["a.md", "b.md"])).toBe(1);
    expect(documentSessions.cancelDeletion).toHaveBeenCalledWith("a.md");
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("salva prima tutte le note; quella che non si salva resta, e la nomina", async () => {
    vi.mocked(documentSessions.flush).mockImplementation(async (id) => id === "b.md");
    try {
      expect(await trashManyWithConfirm(["a.md", "b.md", "c.md"])).toBe(2);
    } finally {
      vi.mocked(documentSessions.flush).mockResolvedValue(false);
    }
    expect(vi.mocked(trashNote).mock.calls.map(([id]) => id)).toEqual(["a.md", "c.md"]);
    expect(notify).toHaveBeenCalledWith(t("document.unsaved_blocks", { doc: "b" }), "guasto");
  });

  it("salta le note già in cancellazione", async () => {
    vi.mocked(documentSessions.isDeletionPending).mockReturnValue(true);
    expect(await trashManyWithConfirm(["a.md"])).toBe(0);
    expect(documentSessions.beginDeletion).not.toHaveBeenCalled();
  });

  it("se il vault cambia durante la conferma, non cestina niente e ritira tutte le note", async () => {
    fake.system = true;
    vi.mocked(confirm).mockImplementationOnce(async () => {
      leaveVaultVisit();
      enterVaultVisit("/b");
      return true;
    });
    expect(await trashManyWithConfirm(["a.md", "b.md"])).toBe(0);
    expect(trashNote).not.toHaveBeenCalled();
    expect(documentSessions.delete).not.toHaveBeenCalled();
    expect(documentSessions.cancelDeletion).toHaveBeenCalledTimes(2);
    expect(documentSessions.cancelDeletion).toHaveBeenCalledWith("a.md");
    expect(documentSessions.cancelDeletion).toHaveBeenCalledWith("b.md");
    expect(notify).not.toHaveBeenCalled();
  });

  it("se il vault cambia dopo la prima di tre, cestina solo quella e nomina le altre nell'avviso finale", async () => {
    vi.mocked(trashNote).mockImplementationOnce(async () => {
      leaveVaultVisit();
      enterVaultVisit("/b");
      return null;
    });
    expect(await trashManyWithConfirm(["a.md", "b.md", "c.md"])).toBe(1);
    expect(trashNote).toHaveBeenCalledTimes(1);
    expect(trashNote).toHaveBeenCalledWith("a.md", "/a");
    expect(documentSessions.cancelDeletion).toHaveBeenCalledTimes(2);
    expect(documentSessions.cancelDeletion).toHaveBeenCalledWith("b.md");
    expect(documentSessions.cancelDeletion).toHaveBeenCalledWith("c.md");
    const calls = vi.mocked(notify).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual([t("trash.failed_many", { n: "2", docs: "b, c" }), "guasto"]);
  });
});
