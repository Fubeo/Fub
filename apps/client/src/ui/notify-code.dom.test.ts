// @vitest-environment happy-dom
// Il codice di un avviso (`.toast code` del prototipo «Fub, la cornice
// nuova») è un pezzo tipizzato, non HTML in una stringa: un nome che arriva
// dal vault con dei segni di markup resta testo, nelle parole e nel codice.
import { afterEach, describe, expect, it } from "vitest";
import { clearHistory, noticeCode, notify, openHistory, plainText, recentNotices, withCode } from "./notify";

describe("il codice in un avviso", () => {
  afterEach(() => {
    openHistory(false);
    clearHistory();
    document.body.innerHTML = "";
  });
  const text = () => document.querySelector<HTMLElement>("#toasts > .toast .toast-text")!;

  it("il pezzo di codice è un <code>, le parole sono testo", () => {
    notify(["Scritto nel diagramma: ", noticeCode("%% stile: armonia"), ". Vale solo qui."]);
    const codes = text().querySelectorAll("code");
    expect(codes).toHaveLength(1);
    expect(codes[0]!.textContent).toBe("%% stile: armonia");
    expect(text().textContent).toBe("Scritto nel diagramma: %% stile: armonia. Vale solo qui.");
    // Lo storico (e con lui il lettore di schermo) ha il testo semplice.
    expect(recentNotices()[0]!.text).toBe("Scritto nel diagramma: %% stile: armonia. Vale solo qui.");
  });

  it("non interpreta HTML, né nel codice né nelle parole", () => {
    notify(['<img src=x onerror="alert(1)">', noticeCode("<b>stato</b>: <script>x</script>")]);
    expect(text().querySelector("img, b, script")).toBeNull();
    expect(text().querySelectorAll("code")).toHaveLength(1);
    expect(text().querySelector("code")!.textContent).toBe("<b>stato</b>: <script>x</script>");
    expect(text().textContent).toBe('<img src=x onerror="alert(1)"><b>stato</b>: <script>x</script>');
  });

  it("una stringa con dei segni di markup resta testo, senza <code>", () => {
    notify("Copiato <code>[[Nota]]</code>");
    expect(text().querySelector("code")).toBeNull();
    expect(text().textContent).toBe("Copiato <code>[[Nota]]</code>");
  });

  it("withCode mette il codice al posto del suo nome, nell'ordine della frase", () => {
    const parts = withCode((m) => `Prima ${m.b}, poi ${m.a}.`, { a: "{x}", b: "<i>y</i>" });
    expect(parts).toEqual(["Prima ", { code: "<i>y</i>" }, ", poi ", { code: "{x}" }, "."]);
    expect(plainText(parts)).toBe("Prima <i>y</i>, poi {x}.");
  });

  it("due avvisi uguali col codice: un toast col contatore, il codice resta", () => {
    notify(["Cerca ", noticeCode("tag:mostra"), " nel vault."]);
    notify(["Cerca ", noticeCode("tag:mostra"), " nel vault."]);
    expect(document.querySelectorAll("#toasts > .toast")).toHaveLength(1);
    expect(text().querySelector("code")!.textContent).toBe("tag:mostra");
    expect(text().textContent).toBe("Cerca tag:mostra nel vault. ×2");
  });

  it("riscritto, il toast prende il codice nuovo; lo storico mostra il suo <code>", () => {
    document.body.innerHTML = `<button id="notify-button"></button><div id="notify-panel" hidden><ul id="notify-list"></ul></div>`;
    const said = notify(["Scritto: ", noticeCode("icon: 🌷")]);
    said.rewrite(["Scritto: ", noticeCode("icon: <b>")]);
    expect(text().querySelector("code")!.textContent).toBe("icon: <b>");
    openHistory(true);
    const row = document.querySelector("#notify-list .notify-testo")!;
    expect(row.querySelector("code")!.textContent).toBe("icon: 🌷");
    expect(row.querySelector("b")).toBeNull();
  });
});
