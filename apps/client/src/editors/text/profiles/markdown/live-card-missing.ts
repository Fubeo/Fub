// «File mancante» dentro una scheda viva: il nome, «Ritrova…» e «Togli dalla
// nota». Finché la si vede ascolta i file che arrivano nel vault: quando il
// nome scritto nella nota si risolve, la scheda si rimonta da sé.

import type { Lifetime } from "../../../../ui/lifetime";
import { liveStrings } from "./strings";

export interface MissingCard {
  /// Il nome scritto nell'embed.
  readonly page: string;
  /// La vita del corpo della scheda.
  readonly life: Lifetime;
  /// Il file che quel nome nomina adesso, o `null`.
  resolve(): Promise<string | null>;
  /// Avvisa quando nel vault può essere comparso un file.
  arrivals(arrived: () => void): () => void;
  /// Il file c'è di nuovo.
  back(): void;
  /// I gesti di chi può scrivere la nota; senza, la scheda dice e basta.
  readonly actions: {
    /// Sceglie un altro file; senza, «Ritrova…» non c'è.
    pick?(): Promise<string | null>;
    relink(path: string): void;
    remove(): void;
  } | null;
}

function div(className: string, text?: string): HTMLDivElement {
  const node = document.createElement("div");
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function action(name: string, label: string, life: Lifetime, run: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.className = "kit-button";
  button.type = "button";
  button.textContent = label;
  button.dataset.liveCardAction = name;
  life.listen(button, "click", (event: MouseEvent) => {
    event.stopPropagation();
    run();
  });
  return button;
}

export function missingCard(card: MissingCard): HTMLElement {
  const { life, actions } = card;
  // Mentre la persona sceglie un file la scheda resta com'è: rimontata sotto
  // il dialogo, la scelta andrebbe persa.
  let picking = false;
  let asked = 0;
  const look = (): void => {
    if (life.closed || picking) return;
    const mine = ++asked;
    void card.resolve().catch(() => null).then((path) => {
      if (path !== null && mine === asked && !life.closed && !picking) card.back();
    });
  };
  life.add(card.arrivals(look));
  const box = div("live-card-missing");
  const message = div("live-card-message", liveStrings.t("live_card.missing", { name: card.page }));
  message.title = message.textContent ?? "";
  box.append(message, div("live-card-hint", liveStrings.t("live_card.missing_hint")));
  if (!actions) return box;
  const row = div("live-card-actions");
  const pick = actions.pick;
  if (pick) {
    const relink = action("relink", liveStrings.t("live_card.relink"), life, () => {
      picking = true;
      void pick().catch(() => null).then((chosen) => {
        picking = false;
        if (life.closed) return;
        if (chosen !== null) actions.relink(chosen);
        else look();
      });
    });
    relink.dataset.kind = "primary";
    row.append(relink);
  }
  row.append(action("remove", liveStrings.t("live_card.remove"), life, () => actions.remove()));
  box.append(row);
  return box;
}
