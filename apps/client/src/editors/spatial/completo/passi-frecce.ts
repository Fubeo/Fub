// I passi delle frecce (`object.nudge`), un comando del motore per volta.
//
// - **Ogni pressione conta.** Chi preme dieci volte sposta di dieci passi: una
//   pressione parte sempre, e aspetta il suo turno nella fila dei gesti.
// - **Il tasto tenuto non si accumula.** La tastiera ripete più in fretta di
//   quanto il motore risponda. Le ripetizioni che arrivano mentre un passo è in
//   volo si contano, e la prima che lo trova finito le porta tutte insieme: la
//   corsa tiene il ritmo della tastiera e si ferma quando il tasto si lascia.
// - **Una copia per volta.** Con Alt ogni passo lascia una copia: le ripetizioni
//   che arrivano mentre una è in volo non ne aggiungono.

type Valori = Readonly<Record<string, unknown>>;

/// Rende la funzione che riceve ogni freccia: `tenuto` se è una ripetizione del
/// tasto tenuto giù. `manda` fa partire il comando e finisce con lui; `scelti`
/// sono gli oggetti scelti adesso.
export function creaPassiFrecce(
  manda: (valori: Valori) => Promise<unknown>,
  scelti: () => readonly string[],
): (valori: Valori, tenuto: boolean) => void {
  let inVolo = 0;
  let corsa = "";
  let saltati = 0;
  return (valori, tenuto) => {
    const questa = JSON.stringify([valori, scelti()]);
    if (!tenuto || questa !== corsa) saltati = 0;
    corsa = questa;
    if (tenuto && inVolo > 0) {
      if (valori["copy"] !== true) saltati += 1;
      return;
    }
    const passi = 1 + saltati;
    saltati = 0;
    const lungo = (chiave: "dx" | "dy"): number => Number(valori[chiave] ?? 0) * passi;
    inVolo += 1;
    void manda({ ...valori, dx: lungo("dx"), dy: lungo("dy") }).finally(() => {
      inVolo -= 1;
    });
  };
}
