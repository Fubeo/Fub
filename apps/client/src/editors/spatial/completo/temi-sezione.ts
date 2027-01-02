// Il pannello «Temi di colore» della scheda Risorse del Completo (K6 T14, temi; riga `pannello
// color_themes`): la lista dei temi della libreria con i loro colori, Salva tema dai colori scelti e
// Togli tema. Parla con il motore dalla porta (`temi-porta.ts`): nessun salvataggio nuovo.
//
// - **Lo stato di ogni momento.** Caricamento, libreria vuota (con la frase), un tema o più temi, il
//   motore che non risponde (con «Riprova»): ognuno ha la sua frase.
// - **Salva.** Prende i colori del riempimento e del contorno della selezione. Senza nessun colore
//   scelto il pulsante è spento e lo dice; un nome vuoto o già di un tema è un errore sotto il campo,
//   e il motore non lo riceve mai (un suo errore fermerebbe la sessione).
// - **Togli.** Spento finché non c'è un tema scelto. Dopo, la lista si rifà dal motore.
// - **Una richiesta alla volta.** Mentre Salva o Togli lavorano sono spenti tutti e due.
// - **Sola lettura.** Salvare e togliere un tema non scrive il disegno: restano accesi anche su un
//   disegno di sola lettura.

import { textButton } from "../../../kit";
import { formText } from "../../../kit/form";
import { openLifetime, type Lifetime, type Teardown } from "../../../ui/lifetime";
import { t } from "../strings";
import { registraSezione, type ContestoSezione, type Sezione, type Sezioni } from "./sezioni";
import { problemaDelTema, type EsitoTema, type EsitoTemi, type PortaTemi, type Tema } from "./temi-porta";
import { fuocoDi } from "../tools/kept-focus";

/// Un colore `#rrggbb` (in minuscolo) o `null`: quello che il pannello dà al tema.
const HEX = /^#[0-9a-f]{6}$/i;

/// I colori della selezione per un tema: il riempimento e il contorno, senza doppioni e nell'ordine in cui si
/// leggono (il riempimento prima). Vuoto se la selezione non ha colori pieni.
export function coloriDellaSelezione(colori: ContestoSezione["colori"] | undefined): string[] {
  const fuori: string[] = [];
  for (const valore of [colori?.riempimento?.valore, colori?.contorno?.valore]) {
    if (typeof valore !== "string" || !HEX.test(valore)) continue;
    const minuscolo = valore.toLowerCase();
    if (!fuori.includes(minuscolo)) fuori.push(minuscolo);
  }
  return fuori.slice(0, 5);
}

/// Lo stato del pannello, che resta da un giro all'altro della sezione.
interface Stato {
  /// La lista, o `null` finché il motore non l'ha data.
  temi: readonly Tema[] | null;
  /// Il motore non ha risposto all'ultima lettura.
  assente: boolean;
  /// Il tema scelto nella lista, se c'è ancora.
  scelto: string | null;
  /// L'ultimo esito da dire sotto i pulsanti.
  messaggio: string | null;
  /// Il nome che si sta scrivendo nel campo.
  nome: string;
  /// Salva o Togli stanno lavorando.
  occupato: boolean;
}

/// La sezione «Temi di colore» della scheda Risorse.
export function sezioneTemi(porta: PortaTemi, vita: Lifetime): Sezione {
  const stato: Stato = { temi: null, assente: false, scelto: null, messaggio: null, nome: "", occupato: false };
  /// Rifà il corpo del giro di adesso: una risposta può arrivare quando quello che l'ha chiesta è finito.
  let mostra: () => void = () => undefined;
  /// Le letture partite: conta solo l'ultima.
  let letture = 0;
  /// La lettura in corso, che un altro giro non ripete.
  let legge = false;

  /// Rilegge la lista dal motore, la porta nello stato e rifà il corpo; `letta` parte
  /// a lettura finita, prima che il corpo si rifaccia.
  const rileggi = async (letta?: () => void): Promise<void> => {
    const mia = ++letture;
    legge = true;
    const esito = await porta.elenco().catch((): EsitoTemi => ({ kind: "assente" }));
    if (vita.closed) return;
    letta?.();
    if (mia !== letture) return;
    legge = false;
    stato.assente = esito.kind === "assente";
    if (esito.kind === "pronti") {
      stato.temi = esito.temi;
      if (stato.scelto !== null && !esito.temi.some((tema) => tema.nome === stato.scelto)) stato.scelto = null;
    }
    mostra();
  };

  /// Manda Salva o Togli, uno alla volta, e poi rilegge la lista. `fatto` cambia lo stato e dà la frase.
  const manda = async (richiesta: () => Promise<EsitoTema>, fatto: (nome: string) => string): Promise<void> => {
    if (stato.occupato) return;
    stato.occupato = true;
    const esito = await richiesta().catch((): EsitoTema => ({ kind: "assente" }));
    if (vita.closed) return;
    stato.messaggio = esito.kind === "fatto" ? fatto(esito.nome) : frase(esito);
    // Occupato fino alla lista nuova: quella di adesso non ha ancora ciò che è cambiato.
    await rileggi(() => {
      stato.occupato = false;
    });
  };

  /// Perché un salvataggio o una rimozione non è riuscito.
  const frase = (esito: Exclude<EsitoTema, { kind: "fatto" }>): string => {
    if (esito.kind === "assente") return t("draw.temi.assente");
    if (esito.kind === "argomenti") return esito.frase;
    return t("draw.temi.non.salvato");
  };

  return {
    id: "temi",
    scheda: "risorse",
    titolo: t("draw.temi.titolo"),
    disegna(ctx: ContestoSezione): Teardown | void {
      const corpo = ctx.corpo;
      let giro = openLifetime();
      ctx.vita.add(() => giro.close());
      /// Il fuoco di chi ha premuto Salva o Togli, che si spengono mentre lavorano.
      let premuto: (() => void) | null = null;
      /// Rifà il corpo; chi ha premuto un pulsante dalla tastiera ci resta sopra.
      const costruisci = (): void => {
        if (ctx.vita.closed) return;
        const tieni = premuto ?? fuocoDi(corpo);
        premuto = null;
        componi();
        tieni();
      };
      const componi = (): void => {
        giro.close();
        giro = openLifetime();
        corpo.replaceChildren();
        corpo.setAttribute("aria-label", t("draw.temi.aria"));
        if (stato.assente) {
          corpo.append(testo(t("draw.temi.assente")));
          corpo.append(textButton({ label: t("draw.resources.retry"), onPress: riprova, lifetime: giro }));
        } else if (stato.temi === null) {
          corpo.append(testo(t("draw.temi.caricamento")));
        }
        if (stato.temi === null) return;
        if (stato.temi.length === 0) {
          // Senza risposta non si sa se è vuota.
          if (!stato.assente) corpo.append(testo(t("draw.temi.vuoto")));
        } else {
          const lista = document.createElement("div");
          lista.setAttribute("role", "list");
          for (const tema of stato.temi) {
            const voce = textButton({
              label: tema.nome,
              kind: "normal",
              onPress: () => {
                stato.scelto = stato.scelto === tema.nome ? null : tema.nome;
                stato.messaggio = null;
                costruisci();
              },
              lifetime: giro,
            });
            voce.setAttribute("aria-pressed", stato.scelto === tema.nome ? "true" : "false");
            const colori = document.createElement("span");
            colori.textContent = t("draw.temi.colori", { count: tema.colori.length });
            voce.append(colori);
            for (const colore of tema.colori) {
              const chip = document.createElement("span");
              chip.className = "draw-resources-themes-chip";
              chip.style.backgroundColor = colore;
              voce.append(chip);
            }
            lista.append(voce);
          }
          corpo.append(lista);
        }

        // Il nome del tema da salvare.
        const campo = formText({
          label: t("draw.temi.nome"),
          value: stato.nome,
          blank: t("draw.temi.nome.vuoto"),
          onChange: (valore) => {
            stato.nome = valore;
            campo.setError(null);
          },
          lifetime: giro,
        });
        corpo.append(campo.element);

        const colori = coloriDellaSelezione(ctx.colori);
        // Senza colori scelti Salva è spento, e la frase dice perché (sempre, non solo dopo un clic).
        if (colori.length === 0) corpo.append(testo(t("draw.temi.nessuna.scelta")));
        const lavora = (): void => {
          premuto = fuocoDi(corpo);
          salva.disabled = true;
          togli.disabled = true;
        };
        const salva = textButton({
          label: t("draw.temi.salva"),
          kind: "normal",
          onPress: () => {
            const problema = problemaDelTema(stato.nome, stato.temi ?? []);
            if (problema === "vuoto") {
              campo.setError(t("draw.temi.nome.vuoto"));
              return;
            }
            if (problema === "preso") {
              campo.setError(t("draw.temi.nome.preso"));
              return;
            }
            const nome = stato.nome.trim();
            lavora();
            void manda(
              () => porta.salva(nome, colori),
              (salvato) => {
                // Un nome scritto intanto resta.
                if (stato.nome.trim() === nome) stato.nome = "";
                stato.scelto = salvato;
                return t("draw.temi.salvato", { nome });
              },
            );
          },
          lifetime: giro,
        });
        salva.disabled = stato.occupato || colori.length === 0;
        corpo.append(salva);

        // Togli il tema scelto.
        const togli = textButton({
          label: t("draw.temi.togli"),
          kind: "normal",
          onPress: () => {
            const nome = stato.scelto;
            if (nome === null) return;
            lavora();
            void manda(
              () => porta.togli(nome),
              () => {
                stato.scelto = null;
                return t("draw.temi.tolto", { nome });
              },
            );
          },
          lifetime: giro,
        });
        togli.disabled = stato.occupato || !stato.temi.some((tema) => tema.nome === stato.scelto);
        corpo.append(togli);

        if (stato.messaggio !== null) {
          const nota = document.createElement("p");
          nota.setAttribute("role", "status");
          nota.textContent = stato.messaggio;
          corpo.append(nota);
        }
      };
      const riprova = (): void => {
        stato.assente = false;
        costruisci();
        void rileggi();
      };
      mostra = costruisci;
      costruisci();
      // Una lettura non riuscita la rifà Riprova, non ogni cambio di selezione.
      if (stato.temi === null && !stato.assente && !legge) void rileggi();
      return undefined;
    },
  };
}

/// Un paragrafo del corpo.
function testo(parola: string): HTMLParagraphElement {
  const p = document.createElement("p");
  p.textContent = parola;
  return p;
}

/// Registra il pannello dei temi nella scheda Risorse.
export function registraTemi(sezioni: Sezioni, porta: PortaTemi, vita: Lifetime): boolean {
  return registraSezione({ sezioni }, sezioneTemi(porta, vita));
}
