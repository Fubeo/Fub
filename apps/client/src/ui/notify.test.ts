// @vitest-environment happy-dom
// La regola dello storico degli avvisi (§10.3), provata dove sta: in una
// funzione pura.
//
// Il resto del centro notifiche è DOM, e non è dove stanno le decisioni. Quella
// che conta è una sola — *due avvisi identici di fila sono uno* — e ha due modi
// di essere sbagliata che non si vedono guardando l'app: raggruppare anche
// quelli lontani (e raccontare una volta ciò che è successo due), e non
// raggruppare affatto (e riempire lo storico di copie).
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearHistory, failureNotice, HISTORY_LIMIT, TOAST_STACK_LIMIT, collect, lineOf, notify, recentNotices, type Notice } from "./notify";

function notice(text: string, when = 0, tone: Notice["tone"] = "info"): Notice {
  return { text, tone, when, times: 1 };
}

function historyOf(...texts: string[]): Notice[] {
  return texts.reduce<Notice[]>((acc, t, i) => collect(acc, notice(t, i)), []);
}

describe("lo storico degli avvisi", () => {
  it("tiene il più recente in testa", () => {
    const history = historyOf("primo", "secondo");
    expect(history.map((a) => a.text)).toEqual(["secondo", "primo"]);
  });

  it("raggruppa le ripetizioni **di fila** e conta quante", () => {
    const history = historyOf("salvataggio fallito", "salvataggio fallito", "salvataggio fallito");
    expect(history).toHaveLength(1);
    expect(history[0].times).toBe(3);
    expect(lineOf(history[0])).toBe("salvataggio fallito ×3");
    expect(history[0].when, "il gruppo porta l'ora dell'ultima volta").toBe(2);
  });

  it("non raggruppa due volte lontane, che sono due fatti", () => {
    const history = historyOf("disco pieno", "nota creata", "disco pieno");
    expect(history.map((a) => a.text)).toEqual(["disco pieno", "nota creata", "disco pieno"]);
    expect(history.every((a) => a.times === 1)).toBe(true);
  });

  it("non fonde due toni diversi con lo stesso testo", () => {
    // Lo stesso testo detto come informazione e come guasto sono due cose
    // diverse per chi legge, e fonderli mostrerebbe il tono sbagliato.
    const first = collect([], notice("indice non disponibile", 0, "info"));
    const second = collect(first, notice("indice non disponibile", 1, "guasto"));
    expect(second).toHaveLength(2);
  });

  it("dimentica i più vecchi invece di crescere per sempre", () => {
    let history: Notice[] = [];
    for (let n = 0; n < HISTORY_LIMIT + 10; n += 1) {
      history = collect(history, notice(`avviso ${n}`, n));
    }
    expect(history).toHaveLength(HISTORY_LIMIT);
    expect(history[0].text).toBe(`avviso ${HISTORY_LIMIT + 9}`);
    expect(
      history[history.length - 1].text,
      "il taglio è in coda: si dimentica il più vecchio, non il più recente",
    ).toBe("avviso 10");
  });

  it("una volta sola non mostra il contatore", () => {
    expect(lineOf(notice("nota salvata"))).toBe("nota salvata");
  });
});

describe("un guasto del kernel (§20.2)", () => {
  const failure = (
    severity: "warning" | "failure",
    subject: string | null,
    gate: "event" | null = null,
  ) =>
    (
      {
        type: "trouble",
        severity,
        subject,
        error: { kind: "internal", message: "disco pieno" },
        gate,
      }
    ) as const;

  it("dice prima che cosa è successo, poi la nota per nome", () => {
    expect(failureNotice(failure("warning", "Progetti/Nota.md")).text).toBe(
      "Disco pieno: Nota",
    );
  });

  it("di una nota che non c'è più dice questo, non il suo percorso", () => {
    const gone = { ...failure("warning", "Progetti/Nota.md"), error: { kind: "not_found", message: "Progetti/Nota.md" } } as const;
    expect(failureNotice(gone).text).toBe("Non esiste più: Nota");
  });

  it("non nomina nessuno quando il guasto è del vault intero", () => {
    // Il caso che vale il presidio: `subject` è opzionale, e comporre la frase
    // con un soggetto assente darebbe «null: disco pieno».
    expect(failureNotice(failure("warning", null)).text).toBe("disco pieno");
  });

  it("un derivato perduto informa, ciò che non si ricostruisce è un guasto", () => {
    expect(failureNotice(failure("warning", null)).tone).toBe("info");
    expect(failureNotice(failure("failure", null)).tone).toBe("guasto");
  });

  it("dice da quale porta è entrato il guasto, dopo la frase del documento", () => {
    // §17.3, decisione 0161: `gate` è l'unico che il kernel popola davvero
    // oggi, e sapere da che parte guardare è metà della diagnosi.
    expect(failureNotice(failure("warning", "Progetti/Nota.md", "event")).text).toBe(
      "Disco pieno: Nota · da ricevendo un evento",
    );
  });

  it("dice la porta anche quando il guasto è del vault intero", () => {
    expect(failureNotice(failure("warning", null, "event")).text).toBe(
      "disco pieno · da ricevendo un evento",
    );
  });

  it("senza porta il testo resta com'era, senza suffisso", () => {
    // Il presidio del contratto: `gate: null` non deve far comparire « · da …»
    // in coda, né cambiare la frase di prima.
    expect(failureNotice(failure("warning", "Progetti/Nota.md")).text).not.toContain(
      " · da ",
    );
    expect(failureNotice(failure("warning", null)).text).not.toContain(" · da ");
  });
});

describe("un documento che non si legge (IMP-117)", () => {
  // Il kernel dice «parse failed: rich codec…» in inglese per ogni documento
  // rotto: il gate di formato dice già che cosa è successo, e la prosa non
  // deve arrivare a chi legge.
  const unreadable = (subject: string | null) =>
    ({
      type: "trouble",
      severity: "failure",
      subject,
      error: { kind: "internal", message: "parse failed: rich codec: rich document is encrypted" },
      gate: "format_parse",
    }) as const;

  it("dice che il documento non si apre, col suo nome, senza la prosa del codec", () => {
    const notice = failureNotice(unreadable("Progetti/cifrato.docx"));
    expect(notice.text).toBe("Questo documento non si apre: cifrato");
    expect(notice.text).not.toContain("parse failed");
    expect(notice.text).not.toContain("da parsando");
    expect(notice.tone).toBe("guasto");
  });

  it("senza un documento dice la stessa cosa, senza nominare nessuno", () => {
    expect(failureNotice(unreadable(null)).text).toBe("Questo documento non si apre");
  });
});

describe("gli avvisi volanti e la campanella (T13)", () => {
  afterEach(() => {
    vi.useRealTimers();
    clearHistory();
    document.body.innerHTML = "";
  });

  it("tiene al massimo tre avvisi in vista, lasciando gli altri nello storico", () => {
    for (let i = 1; i <= 5; i += 1) notify(`Avviso ${i}`);
    const toasts = document.querySelectorAll("#toasts .toast-f");
    expect(toasts).toHaveLength(TOAST_STACK_LIMIT);
    expect(document.querySelector("#toasts .toast-more")).not.toBeNull();
  });

  it("un avviso che aspetta una scelta resta oltre il timer, esce dopo i volatili ed esegue l'azione", () => {
    vi.useFakeTimers();
    const run = vi.fn();
    notify("Nota spostata nel cestino", "info", { label: "Annulla", run });
    const card = document.querySelector<HTMLElement>("#toasts .toast-f.is-card")!;
    expect(card).not.toBeNull();
    vi.advanceTimersByTime(10_000);
    expect(card.isConnected).toBe(true);
    // Tre avvisi informativi in fila: escono prima i volatili, la scheda con scelta resta.
    notify("Uno");
    notify("Due");
    notify("Tre");
    expect(card.isConnected).toBe(true);
    card.querySelector<HTMLButtonElement>(".toast-action")!.click();
    expect(run).toHaveBeenCalledTimes(1);
    expect(card.isConnected).toBe(false);
  });

  it("due gesti stanno sotto il testo, uno solo accanto, anche quando il posto si riscrive", () => {
    const run = vi.fn();
    const two = [{ label: "Ricrea", run }, { label: "Butta", run }];
    const shape = () => [...document.querySelector("#toasts .toast")!.children].map((each) => each.className);
    notify("Un documento sparito", "guasto", two, { slot: "prova" });
    expect(shape()).toEqual(["tf-b", "toast-close"]);
    expect([...document.querySelectorAll("#toasts .tf-b > .tf-a > .toast-action")].map((each) => each.textContent)).toEqual(["Ricrea", "Butta"]);
    const close = document.querySelector<HTMLElement>("#toasts .toast-close")!;
    close.focus();
    notify("Un gesto solo", "guasto", two.slice(0, 1), { slot: "prova" });
    expect(shape()).toEqual(["toast-text", "toast-action", "toast-close"]);
    expect(document.activeElement, "la crocetta tiene il fuoco").toBe(close);
    notify("Ancora due", "guasto", two, { slot: "prova" });
    expect(shape()).toEqual(["tf-b", "toast-close"]);
    expect(document.querySelector("#toasts .toast-text")!.textContent).toBe("Ancora due");
    document.querySelectorAll<HTMLButtonElement>("#toasts .toast-action")[1]!.click();
    expect(run).toHaveBeenCalledTimes(1);
    expect(document.querySelector("#toasts .toast")).toBeNull();
  });

  it("un fatto di casa va solo nello storico: niente toast, annuncio né numero sulla campanella", () => {
    notify("Indice aggiornato: 22 file", "info", undefined, { quiet: true });
    expect(recentNotices()[0]?.text).toBe("Indice aggiornato: 22 file");
    expect(document.querySelector("#toasts .toast-f")).toBeNull();
    expect(document.getElementById("notify-live")?.textContent ?? "").toBe("");
    const bell = document.querySelector<HTMLElement>("[data-n]");
    expect(bell?.dataset.n ?? "0").toBe("0");
  });

  it("usa aria-live gentile per info e assertivo solo per i guasti", () => {
    notify("Salvato");
    expect(document.getElementById("notify-live")?.getAttribute("aria-live")).toBe("polite");
    notify("Disco pieno", "guasto");
    expect(document.getElementById("notify-live")?.getAttribute("aria-live")).toBe("assertive");
  });
});
