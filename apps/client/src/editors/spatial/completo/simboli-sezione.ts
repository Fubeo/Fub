// La sezione «Simboli» della scheda Risorse del Completo (piano K6, simboli; `docs/product/drawing-symbols.md`,
// «Nel Disegno completo»). Come il pannello Simboli di VectorCraft (`ui-egui/src/panels/symbols.rs`): la
// lista dei simboli del documento, il simbolo scelto, che è anche il simbolo corrente degli strumenti
// Spruzzo e Simbolismo, e i comandi del pannello; sotto, le librerie di VectorCraft da cui si aggiunge un
// simbolo al disegno.
//
// - **Letture e comandi.** La lista (`symbol.list`), i non usati (`symbol.unused`) e le librerie
//   (`symbol.libraries`, `symbol.library`) sono letture: nessun passo d'annulla. Ogni altro pulsante
//   manda il suo comando dal percorso unico (`eseguiPerId`), che fa il passo e lo dice.
// - **Ogni giro rilegge.** La sezione si rifà quando il disegno o la selezione cambiano: la lista si
//   rilegge, e una risposta di un giro chiuso si scarta. Fino alla risposta resta la lista di prima.
// - **Mai un comando che il motore rifiuta come sbagliato.** Il pulsante che ha bisogno di un simbolo
//   scelto, di oggetti scelti o di un nome libero è spento finché non li ha, e lo dice.

import { textButton } from "../../../kit";
import { formText } from "../../../kit/form";
import type { Lifetime, Teardown } from "../../../ui/lifetime";
import { t, type DrawKey } from "../strings";
import { registraSezione, type ContestoSezione, type Sezione, type Sezioni } from "./sezioni";
import { fuocoDi } from "../tools/kept-focus";

/// Un simbolo del documento, come lo dà `symbol.list`.
export interface Simbolo {
  readonly nome: string;
  readonly istanze: number;
}

/// Una libreria di simboli, come la dà `symbol.libraries`.
export interface LibreriaSimboli {
  readonly id: string;
  readonly nome: string;
  readonly quanti: number;
}

/// Il simbolo corrente del Completo aperto: quello scelto nella sezione, che Spruzzo e Simbolismo
/// usano. Non sta nel file (`docs/reference/scene-format-symbols.md`, §10).
/// Chi lo cambia passa da `poniSimbolo`, che lo dice agli `ascolti` (la fila degli strumenti dei
/// simboli, se è montata).
export interface SimboloCorrente {
  nome: string | null;
  readonly ascolti?: Set<(nome: string | null) => void>;
}

/// Un simbolo corrente nuovo, senza nessuno che ascolta.
export function simboloCorrente(): SimboloCorrente {
  return { nome: null, ascolti: new Set() };
}

/// Cambia il simbolo corrente e lo dice a chi ascolta; lo stesso nome non dice niente.
export function poniSimbolo(corrente: SimboloCorrente, nome: string | null): void {
  if (corrente.nome === nome) return;
  corrente.nome = nome;
  for (const ascolto of [...(corrente.ascolti ?? [])]) ascolto(nome);
}

/// Ciò che la sezione chiede al Completo.
export interface AzioniSimboli {
  /// Una lettura del motore (`disegno.<id>`): ciò che rende, o `null` se non risponde o rifiuta.
  leggi(id: string, valore: Readonly<Record<string, unknown>>): Promise<unknown>;
  /// Un comando dell'indice, senza la sua finestra, dal percorso unico: `true` se è andato.
  esegui(id: string, valori: Readonly<Record<string, unknown>>): Promise<boolean>;
}

/// I simboli di una lettura di `symbol.list`; quelli che non si leggono si saltano.
export function simboliDi(lettura: unknown): Simbolo[] {
  const righe = (lettura as { symbols?: unknown } | null)?.symbols;
  if (!Array.isArray(righe)) return [];
  const fuori: Simbolo[] = [];
  for (const riga of righe as unknown[]) {
    const { name, instances } = (riga ?? {}) as { name?: unknown; instances?: unknown };
    if (typeof name !== "string" || name === "") continue;
    fuori.push({ nome: name, istanze: typeof instances === "number" && Number.isFinite(instances) ? instances : 0 });
  }
  return fuori;
}

/// I nomi di una lettura di `symbol.unused`, o della lista dei simboli di una libreria.
export function nomiDi(lettura: unknown, chiave: "names" | "symbols"): string[] {
  const righe = (lettura as Record<string, unknown> | null)?.[chiave];
  if (!Array.isArray(righe)) return [];
  return (righe as unknown[])
    .map((riga) => (typeof riga === "string" ? riga : (riga as { name?: unknown } | null)?.name))
    .filter((nome): nome is string => typeof nome === "string" && nome !== "");
}

/// Le librerie di una lettura di `symbol.libraries`.
export function librerieDi(lettura: unknown): LibreriaSimboli[] {
  const righe = (lettura as { libraries?: unknown } | null)?.libraries;
  if (!Array.isArray(righe)) return [];
  const fuori: LibreriaSimboli[] = [];
  for (const riga of righe as unknown[]) {
    const { id, name, count } = (riga ?? {}) as { id?: unknown; name?: unknown; count?: unknown };
    if (typeof id !== "string" || typeof name !== "string") continue;
    fuori.push({ id, nome: name, quanti: typeof count === "number" ? count : 0 });
  }
  return fuori;
}

/// Che cosa non va nel nome per rinominare `vecchio`: vuoto, o già di un altro simbolo. `null` se va.
export function problemaDelNome(nome: string, vecchio: string | null, simboli: readonly Simbolo[]): "vuoto" | "preso" | null {
  const pulito = nome.trim();
  if (pulito === "") return "vuoto";
  return simboli.some((s) => s.nome === pulito && s.nome !== vecchio) ? "preso" : null;
}

interface Stato {
  /// La lista, o `null` finché non arriva la prima.
  simboli: readonly Simbolo[] | null;
  /// Il motore non ha risposto all'ultima lettura.
  assente: boolean;
  /// I simboli scelti nella lista (più d'uno solo con Ctrl o «Seleziona non usati»).
  scelti: readonly string[];
  /// Il nome scritto nel campo.
  nome: string;
  messaggio: string | null;
  /// Le librerie, se la parte delle librerie è aperta.
  librerie: readonly LibreriaSimboli[] | null;
  /// La libreria aperta, coi suoi simboli.
  libreria: { readonly id: string; readonly nome: string; readonly simboli: readonly string[] } | null;
}

function paragrafo(testo: string): HTMLParagraphElement {
  const p = document.createElement("p");
  p.textContent = testo;
  return p;
}

/// La sezione «Simboli» della scheda Risorse.
export function sezioneSimboli(azioni: AzioniSimboli, corrente: SimboloCorrente): Sezione {
  const stato: Stato = { simboli: null, assente: false, scelti: [], nome: "", messaggio: null, librerie: null, libreria: null };

  return {
    id: "simboli",
    scheda: "risorse",
    titolo: t("draw.simboli.titolo"),
    disegna(ctx: ContestoSezione): Teardown | void {
      const corpo = ctx.corpo;
      const vita: Lifetime = ctx.vita;
      const conOggetti = ctx.sel.numero > 0;

      const scegli = (nomi: readonly string[]): void => {
        stato.scelti = nomi;
        poniSimbolo(corrente, nomi.length === 1 ? nomi[0]! : nomi.length === 0 ? null : corrente.nome);
        stato.messaggio = null;
      };

      /// L'ultima lettura della lista chiesta: una più vecchia che arriva dopo non vale.
      let lettura = 0;
      /// Una lista nuova arrivata mentre si scriveva il nome.
      let daRifare = false;
      vita.listen(corpo, "focusout", (evento) => {
        const verso = (evento as FocusEvent).relatedTarget;
        if (daRifare && !vita.closed && !(verso instanceof Node && corpo.contains(verso))) costruisci();
      });
      // Dal campo a un pulsante della sezione: si rifà dopo il clic, che se no cadrebbe nel vuoto.
      vita.listen(corpo, "click", () => {
        if (daRifare && !vita.closed && !(document.activeElement instanceof HTMLInputElement)) costruisci();
      });
      const rileggi = (): void => {
        const questa = ++lettura;
        void azioni.leggi("symbol.list", {}).then((letto) => {
          if (vita.closed || questa !== lettura) return;
          stato.assente = letto === null;
          if (letto !== null) {
            stato.simboli = simboliDi(letto);
            const nomi = new Set(stato.simboli.map((s) => s.nome));
            const rimasti = stato.scelti.filter((n) => nomi.has(n));
            if (rimasti.length !== stato.scelti.length) scegli(rimasti);
            if (corrente.nome !== null && !nomi.has(corrente.nome)) poniSimbolo(corrente, null);
          } else stato.simboli ??= [];
          // Chi sta scrivendo il nome non perde il campo: la sezione si rifà quando ne esce.
          if (corpo.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement) daRifare = true;
          else costruisci();
        });
      };

      /// Un pulsante del pannello: spento con la sua frase quando `perche` non è `null`.
      const pulsante = (chiave: DrawKey, perche: DrawKey | null, fai: () => void): HTMLButtonElement => {
        const b = textButton({ label: t(chiave), kind: "normal", onPress: () => perche === null && fai(), lifetime: vita });
        b.disabled = perche !== null;
        if (perche !== null) b.title = t(perche);
        return b;
      };

      /// `fatto` cambia il nome scritto e la scelta solo se il comando è andato: un rifiuto li
      /// lascia, per riprovare. Vale anche se intanto la sezione si è ridisegnata.
      const manda = (id: string, valori: Readonly<Record<string, unknown>>, fatto?: () => void): void => {
        void azioni.esegui(id, valori).then((andato) => {
          if (andato) fatto?.();
          if (!vita.closed) rileggi();
        });
      };

      /// Svuota il campo del nome, se intanto non se ne è scritto un altro.
      const nomeUsato = (nome: string): void => {
        if (stato.nome.trim() === nome) stato.nome = "";
      };

      /// Modifica simbolo: le istanze scelte, o con `nome` le istanze di quel simbolo, nella modalità
      /// di modifica dell'app; si entra dalla prima.
      const modifica = (nome: string | null): void => {
        if (nome === null) {
          void azioni.esegui("symbol.edit", {});
          return;
        }
        void azioni.esegui("symbol.selectInstances", { name: nome }).then((andato) => {
          if (andato && !vita.closed) void azioni.esegui("symbol.edit", {});
        });
      };

      /// Rifà il corpo; chi ha premuto un pulsante dalla tastiera ci resta sopra.
      const costruisci = (): void => {
        const tieni = fuocoDi(corpo);
        componi();
        tieni();
      };
      const componi = (): void => {
        daRifare = false;
        corpo.replaceChildren();
        corpo.setAttribute("aria-label", t("draw.simboli.titolo"));
        const simboli = stato.simboli;
        if (simboli === null) {
          corpo.append(paragrafo(t("draw.simboli.caricamento")));
          return;
        }
        if (stato.assente && simboli.length === 0) corpo.append(paragrafo(t("draw.simboli.assente")));
        else if (simboli.length === 0) corpo.append(paragrafo(t("draw.simboli.vuoto")));
        else {
          const lista = document.createElement("div");
          lista.setAttribute("role", "list");
          lista.className = "draw-symbols-list";
          for (const simbolo of simboli) {
            const voce = textButton({
              label: simbolo.nome,
              kind: "normal",
              onPress: () => undefined,
              lifetime: vita,
            });
            voce.addEventListener("click", (evento) => {
              // Due clic aprono il simbolo nella modalità di modifica, come il pannello di
              // VectorCraft. Il primo ha rifatto la lista e il secondo cade su un pulsante
              // nuovo: li conta il browser (`detail`), e il secondo non toglie la scelta.
              if (evento.detail > 1 && !evento.ctrlKey && !evento.metaKey) {
                if (evento.detail > 2) return;
                scegli([simbolo.nome]);
                costruisci();
                if (simbolo.istanze > 0) modifica(simbolo.nome);
                return;
              }
              const gia = stato.scelti.includes(simbolo.nome);
              if (evento.ctrlKey || evento.metaKey) scegli(gia ? stato.scelti.filter((n) => n !== simbolo.nome) : [...stato.scelti, simbolo.nome]);
              else scegli(gia && stato.scelti.length === 1 ? [] : [simbolo.nome]);
              costruisci();
            });
            voce.setAttribute("aria-pressed", stato.scelti.includes(simbolo.nome) ? "true" : "false");
            const quante = document.createElement("span");
            quante.textContent = ` · ${t("draw.simboli.istanze", { count: simbolo.istanze })}`;
            voce.append(quante);
            lista.append(voce);
          }
          corpo.append(lista);
        }

        const uno = stato.scelti.length === 1 ? stato.scelti[0]! : null;
        const senzaUno: DrawKey | null = uno === null ? "draw.simboli.perche.uno" : null;
        const senzaOggetti: DrawKey | null = conOggetti ? null : "draw.simboli.perche.oggetti";

        const campo = formText({
          label: t("draw.simboli.nome"),
          blank: t("draw.simboli.nome.vuoto"),
          value: stato.nome,
          onChange: (valore) => {
            stato.nome = valore;
            campo.setError(null);
          },
          lifetime: vita,
        });
        corpo.append(campo.element);

        const fila = (...pulsanti: HTMLButtonElement[]): HTMLDivElement => {
          const riga = document.createElement("div");
          riga.className = "draw-symbols-actions";
          riga.append(...pulsanti);
          return riga;
        };

        corpo.append(
          fila(
            pulsante("draw.simboli.nuovo", senzaOggetti, () => {
              const nome = stato.nome.trim();
              if (nome !== "" && simboli.some((s) => s.nome === nome)) {
                campo.setError(t("draw.simboli.nome.preso"));
                return;
              }
              manda("symbol.new", nome === "" ? {} : { name: nome }, () => nomeUsato(nome));
            }),
            pulsante("draw.simboli.inserisci", senzaUno, () => manda("symbol.place", { name: uno })),
            pulsante("draw.simboli.rinomina", senzaUno, () => {
              const problema = problemaDelNome(stato.nome, uno, simboli);
              if (problema !== null) {
                campo.setError(t(problema === "vuoto" ? "draw.simboli.nome.vuoto" : "draw.simboli.nome.preso"));
                return;
              }
              const nuovo = stato.nome.trim();
              manda("symbol.options", { name: uno, newName: nuovo }, () => {
                nomeUsato(nuovo);
                if (stato.scelti.length === 1 && stato.scelti[0] === uno) scegli([nuovo]);
              });
            }),
            pulsante("draw.simboli.duplica", senzaUno, () => manda("symbol.duplicate", { name: uno })),
          ),
          fila(
            pulsante("draw.simboli.ridefinisci", senzaUno ?? senzaOggetti, () => manda("symbol.update", { name: uno })),
            pulsante("draw.simboli.sostituisci", senzaUno ?? senzaOggetti, () => manda("symbol.replace", { name: uno })),
            pulsante("draw.simboli.scollega", senzaOggetti, () => manda("symbol.breakLink", {})),
          ),
          fila(
            pulsante("draw.simboli.istanze.scegli", senzaUno, () => manda("symbol.selectInstances", { name: uno })),
            // Il simbolo scelto nella lista, se ha istanze; senza scelta, le istanze scelte nel disegno.
            pulsante(
              "draw.simboli.modifica",
              (uno === null ? conOggetti : (simboli.find((s) => s.nome === uno)?.istanze ?? 0) > 0) ? null : "draw.simboli.perche.modifica",
              () => modifica(uno),
            ),
            pulsante("draw.simboli.nonUsati", simboli.length === 0 ? "draw.simboli.perche.vuoto" : null, () => {
              void azioni.leggi("symbol.unused", {}).then((letto) => {
                if (vita.closed) return;
                if (letto === null) {
                  stato.messaggio = t("draw.simboli.assente");
                  costruisci();
                  return;
                }
                const nomi = nomiDi(letto, "names");
                scegli(nomi);
                stato.messaggio = nomi.length === 0 ? t("draw.simboli.nonUsati.nessuno") : null;
                costruisci();
              });
            }),
            pulsante("draw.simboli.elimina", stato.scelti.length === 0 ? "draw.simboli.perche.scelti" : null, () => {
              const nomi = stato.scelti;
              manda("symbol.delete", nomi.length === 1 ? { name: nomi[0] } : { names: [...nomi] }, () =>
                scegli(stato.scelti.filter((n) => !nomi.includes(n))),
              );
            }),
          ),
        );

        if (stato.messaggio !== null) {
          const nota = paragrafo(stato.messaggio);
          nota.setAttribute("role", "status");
          corpo.append(nota);
        }

        corpo.append(librerie());
      };

      /// La parte delle librerie: chiusa, la lista delle librerie, o i simboli di una libreria.
      const librerie = (): HTMLElement => {
        const parte = document.createElement("div");
        parte.className = "draw-symbols-libraries";
        if (stato.librerie === null) {
          parte.append(
            pulsante("draw.simboli.librerie", null, () => {
              void azioni.leggi("symbol.libraries", {}).then((letto) => {
                if (vita.closed) return;
                stato.messaggio = letto === null ? t("draw.simboli.assente") : null;
                if (letto !== null) stato.librerie = librerieDi(letto);
                costruisci();
              });
            }),
          );
          return parte;
        }
        const aperta = stato.libreria;
        if (aperta === null) {
          parte.append(paragrafo(stato.librerie.length === 0 ? t("draw.simboli.librerie.vuote") : t("draw.simboli.librerie.scegli")));
          for (const libreria of stato.librerie) {
            const voce = textButton({
              label: `${libreria.nome} · ${t("draw.simboli.quanti", { count: libreria.quanti })}`,
              kind: "normal",
              onPress: () => {
                void azioni.leggi("symbol.library", { library: libreria.id }).then((letto) => {
                  if (vita.closed) return;
                  // Una libreria che non si è letta non è una libreria vuota.
                  stato.messaggio = letto === null ? t("draw.simboli.assente") : null;
                  if (letto !== null) stato.libreria = { id: libreria.id, nome: libreria.nome, simboli: nomiDi(letto, "symbols") };
                  costruisci();
                });
              },
              lifetime: vita,
            });
            parte.append(voce);
          }
          parte.append(
            pulsante("draw.simboli.librerie.chiudi", null, () => {
              stato.librerie = null;
              costruisci();
            }),
          );
          return parte;
        }
        parte.append(paragrafo(t("draw.simboli.libreria.aggiungi", { nome: aperta.nome })));
        for (const nome of aperta.simboli) {
          const voce = textButton({
            label: nome,
            kind: "normal",
            onPress: () => manda("symbol.addFromLibrary", { library: aperta.id, name: nome }),
            lifetime: vita,
          });
          parte.append(voce);
        }
        parte.append(
          pulsante("draw.simboli.libreria.indietro", null, () => {
            stato.libreria = null;
            costruisci();
          }),
        );
        return parte;
      };

      costruisci();
      rileggi();
      return () => corpo.replaceChildren();
    },
  };
}

/// Registra la sezione «Simboli» nella scheda Risorse.
export function registraSimboli(sezioni: Sezioni, azioni: AzioniSimboli, corrente: SimboloCorrente): boolean {
  return registraSezione({ sezioni }, sezioneSimboli(azioni, corrente));
}
