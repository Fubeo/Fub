// Il corpo di una scheda viva senza la vista di una specie: il passo di un PDF
// e il formato che nessuno mostra. Una specie ascolta da sé il suo file; qui,
// e per la scheda mostrata come riga, se il file se ne va lo dice
// `watchDeparture`.

import { t } from "../../../../i18n/strings";
import type { Lifetime } from "../../../../ui/lifetime";
import { extensionOf, fileName } from "./live-card-embed";
import type { PdfPassage } from "./media";
import { liveStrings } from "./strings";

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/// Un passo di un PDF (T49), come lo scrive Obsidian: una citazione con la
/// fonte sotto («Contratto.pdf · p. 2») e «Vai alla pagina». Il testo del
/// passo lo trova il motore dei PDF, che il client non ha: la citazione lo
/// dice invece di inventarlo, e la pagina si apre col visore.
export function passageQuote(path: string, passage: PdfPassage, figure: Element | null, life: Lifetime, open: () => void): HTMLElement {
  const quote = element("blockquote", "live-card-excerpt");
  const source = element("footer", "live-card-excerpt-source");
  if (figure) source.append(figure);
  const name = element("span", "live-card-excerpt-name", liveStrings.t("live_card.passage.source", {
    name: fileName(path),
    page: String(passage.page),
  }));
  name.title = path;
  const go = element("button", "live-card-excerpt-go", liveStrings.t("live_card.passage.page"));
  go.type = "button";
  life.listen(go, "click", (event: MouseEvent) => {
    event.stopPropagation();
    open();
  });
  source.append(name, go);
  quote.append(element("p", "live-card-excerpt-wait", liveStrings.t("live_card.passage.wait")), source);
  return quote;
}

/// Il formato che nessuna specie mostra: che cos'è e dove sta.
export function unsupportedBox(path: string): HTMLElement {
  const kind = (extensionOf(path) ?? t("canvas.kind.file")).toUpperCase();
  const box = element("div", "live-card-unsupported");
  const message = element("div", "live-card-message", liveStrings.t("live_card.unsupported", { kind, path }));
  message.title = path;
  box.append(message, element("div", "live-card-hint", liveStrings.t("live_card.unsupported_hint")));
  return box;
}

/// Finché vive `life`, chiama `gone` una volta quando il nome scritto nella
/// nota non porta più a `path`. Un indice che non risponde non prova niente.
export function watchDeparture(path: string, life: Lifetime, port: {
  resolve(): Promise<string | null>;
  departures(left: () => void): () => void;
}, gone: () => void): void {
  let asked = 0;
  life.add(port.departures(() => {
    const mine = ++asked;
    void port.resolve().then((now) => {
      if (now !== path && mine === asked && !life.closed) gone();
    }, () => {});
  }));
}
