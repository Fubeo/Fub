// S11: il PDF di quaranta pagine adattato alla larghezza (#525). Lo
// scorrimento della pagina e le pagine sfogliate col pulsante: ogni pagina
// nuova è una resa del motore (pdf.js, nel suo worker) che non deve fermare
// il thread principale.
//
// Il thread bloccato delle pagine si legge col registratore fine
// (`FINE_RECORDER_SCRIPT`), non con quello dei timer: in WebKitGTK il timer
// gira ogni 8 ms anche a pagina ferma, e un gesto che blocca 3 ms vi
// risulta 8–9 ms. Il numero del timer resta nel referto, per confronto con
// le corse vecchie, e un giro di gesti vuoti dà il fondo dei due registratori.

import { BIG_PDF } from "./fixtures.mjs";
import { FINE_RECORDER_SCRIPT, RECORDER_SCRIPT } from "./frames.mjs";

/// Lo scorrimento percorre la pagina che si vede, giù e su in
/// `S11_SCROLL_STEPS` fotogrammi per verso (il passo lo dà l'altezza che
/// scorre: il visore mostra una pagina alla volta); poi `S11_PAGE_REPS`
/// pagine sfogliate col pulsante «Pagina successiva» e altrettante indietro,
/// ognuna una resa nuova del motore.
export const S11_SCROLL_STEPS = 60;
export const S11_PAGE_REPS = 12;
/// I gesti vuoti che misurano il fondo dei registratori a pagina ferma.
export const S11_IDLE_REPS = 8;
/// Sotto quest'altezza da scorrere, in px, la pagina adattata quasi non
/// scorre (una finestra molto alta) e il referto lo dice.
const S11_MIN_RANGE_PX = 200;
const S11_VIEW = ".pane.focus .media-pdf-page";
const S11_CANVAS = `${S11_VIEW} canvas`;
/// I pulsanti della barra del visore (`pdf-view.ts`): il primo gruppo è
/// «Pagina precedente» e «Pagina successiva»; quello con tre interruttori è
/// «Adatta alla larghezza», «Due pagine» e «Colori scuri», in quest'ordine.
/// Per posto e non per nome: il nome è nella lingua dell'interfaccia.
const S11_NEXT = ".pane.focus .media-pdf-toolbar > .media-pdf-group:first-child > button:nth-child(2)";
const S11_PREVIOUS = ".pane.focus .media-pdf-toolbar > .media-pdf-group:first-child > button:nth-child(1)";
const S11_FIT = ".pane.focus .media-pdf-toolbar > .media-pdf-group:has(> button[aria-pressed]:nth-child(3)) > button:first-child";

/// Lo scenario. `deps` porta gli attrezzi di `run.mjs`: `openByName`,
/// `pause`, `waitMs` (l'attesa dopo un gesto), `gesture` e `measuredScroll`.
export async function s11(session, { openByName, pause, waitMs, gesture, measuredScroll }) {
  // Il PDF non ha un testo da aspettare: si aspetta la tela della pagina.
  await openByName(session, BIG_PDF.name, "");
  await session.waitFor("const canvas = document.querySelector(arguments[0]); return !!canvas && canvas.width > 0;", [S11_CANVAS], 60_000);
  // «Adatta alla larghezza» è un interruttore: si preme solo se è spento, e
  // un clic perso (la macchina carica, la barra ancora in arrivo) si ripete.
  const fitted = "return document.querySelector(arguments[0])?.getAttribute('aria-pressed') === 'true';";
  for (let attempt = 1; !(await session.execute(fitted, [S11_FIT])); attempt++) {
    await session.click(S11_FIT);
    try {
      await session.waitFor(fitted, [S11_FIT], 5_000);
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
  await pause(2_000);
  const range = await session.execute("const view = document.querySelector(arguments[0]); return view ? view.scrollHeight - view.clientHeight : 0;", [S11_VIEW]);
  // Il passo che porta in fondo alla pagina in `S11_SCROLL_STEPS` fotogrammi.
  const px = Math.max(1, Math.ceil(range / S11_SCROLL_STEPS));
  await session.execute(RECORDER_SCRIPT);
  const scroll = await measuredScroll(session, S11_SCROLL_STEPS, px, S11_VIEW);
  if (!scroll) throw new Error("il PDF non ha la pagina");
  // Le pagine: una avanti e una indietro fuori dalla misura (il motore
  // carica i caratteri alla prima resa), poi avanti e indietro misurate.
  await session.click(S11_NEXT);
  await pause(waitMs);
  await session.click(S11_PREVIOUS);
  await pause(waitMs);
  await session.execute(FINE_RECORDER_SCRIPT);
  const idle = await gesture(session, S11_IDLE_REPS, async () => {});
  let turned = 0;
  const pages = await gesture(session, S11_PAGE_REPS * 2, async () => {
    await session.click(turned < S11_PAGE_REPS ? S11_NEXT : S11_PREVIOUS);
    turned += 1;
  });
  // La riga di stato dice «Pagina n di N» nella lingua dell'interfaccia:
  // se ne legge solo il primo numero, che dopo il ritorno è di nuovo 1.
  const back = await session.execute("const status = document.querySelector('.pane.focus .media-pdf [role=status]'); return Number(/\\d+/.exec(status?.textContent ?? '')?.[0] ?? NaN);");
  const blocked = pages.fineBlocked ?? null;
  const notes = [
    `scorrimento: ${range} px di pagina in ${S11_SCROLL_STEPS} passi da ${px} px per verso; fotogrammi ${scroll.frames?.median ?? "—"}/${scroll.frames?.p95 ?? "—"}/${scroll.frames?.max ?? "—"} ms (mediana/p95/max), persi ${scroll.frames?.lost ?? "—"}; thread occupato p95 ${scroll.busy.p95} ms, max ${scroll.busy.max} ms, in tutto ${scroll.busy.totalMs} ms; CPU web ${scroll.cpu?.webview ?? "—"} %`,
    `pagine: bloccato ${blocked?.perRep.join("/") ?? "—"} ms (registratore fine; col timer ${pages.mainBlocked.perRep.join("/")} ms), fotogrammi ${pages.frames?.median ?? "—"}/${pages.frames?.p90 ?? "—"} ms; dopo il ritorno la pagina ${Number.isFinite(back) ? back : "—"}`,
    `a vuoto: registratore fine ${idle.fineBlocked?.median ?? "—"} ms, timer ${idle.mainBlocked.median ?? "—"} ms (mediana): il fondo di ciascuno a pagina ferma`,
  ];
  if (range < S11_MIN_RANGE_PX) notes.push(`la pagina adattata scorre solo ${range} px: la finestra è più alta della pagina, lo scorrimento misura poco`);
  if (back !== 1) notes.push("le pagine sfogliate non sono tornate alla prima: i clic su «Pagina successiva» e «Pagina precedente» non hanno girato tutte le pagine");
  return {
    report: { scroll, pages, idle, range, steps: S11_SCROLL_STEPS * 2, px, back },
    values: {
      "S11.scroll.frameGap.p95": scroll.frames?.p95 ?? null,
      "S11.scroll.frameGap.max": scroll.frames?.max ?? null,
      "S11.scroll.busy.p95": scroll.busy.p95,
      "S11.pagina.mainBlocked": blocked?.median ?? null,
      "S11.pagina.mainBlockedMax": blocked?.max ?? null,
      "S11.pagina.mainBlockedTimer": pages.mainBlocked.median,
      "S11.vuoto.mainBlocked": idle.fineBlocked?.median ?? null,
    },
    samples: (scroll.frames?.count ?? 0) + S11_PAGE_REPS * 2,
    notes,
  };
}
