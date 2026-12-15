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
/// Nessuna animazione finita che giri ancora (la stessa prova di `giro.mjs`).
const S11_STILL = "return document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming?.().iterations === Infinity);";
const S11_VIEW = ".pane.focus .pdv-scroll";
const S11_CANVAS = ".pane.focus .pdv-page canvas.pdv-base";
const S11_ZOOM = ".pane.focus .pdv-bar .pdv-zoom";
const S11_FIT_WIDTH = '.pane.focus .pdv-zp .pdv-zf[data-zm="width"]';

/// Lo scenario. `deps` porta gli attrezzi di `run.mjs`: `toggleSidebar`,
/// `pause`, `waitMs` (l'attesa dopo un gesto), `gesture` e `measuredScroll`.
export async function s11(session, { toggleSidebar, pause, waitMs, gesture, measuredScroll }) {
  // Il PDF si apre dall'albero dei file, non dal selettore per nome: col
  // vault di diecimila note l'indice può non conoscerlo ancora dopo un minuto
  // (il selettore offre solo «Crea questa nota», 13 dicembre 2026), e la misura
  // comincia comunque dopo che la pagina è aperta. In una finestra stretta
  // (sotto i 960 px) la barra dell'albero è chiusa: la si apre col suo comando.
  // Il PDF non ha un testo da aspettare: si aspetta la tela della pagina.
  const row = (path) => `li[role="treeitem"][data-path="${path}"] > .tree-row`;
  const folder = BIG_PDF.file.slice(0, BIG_PDF.file.lastIndexOf("/"));
  const barHidden = "const bar = document.getElementById('sidebar'); return !bar || bar.hidden;";
  if (await session.execute(barHidden)) {
    await toggleSidebar();
    await session.waitFor("const bar = document.getElementById('sidebar'); return !!bar && !bar.hidden;", [], 15_000);
  }
  if (!(await session.execute("return !!document.querySelector(arguments[0]);", [row(BIG_PDF.file)]))) {
    await session.click(row(folder));
    await session.waitFor("return !!document.querySelector(arguments[0]);", [row(BIG_PDF.file)], 15_000);
  }
  // La cartella che si apre fa scorrere le righe sotto: un clic a metà finisce
  // sulla riga che passa sopra («element click intercepted»), come nel giro.
  await session.waitFor(S11_STILL, [], 15_000);
  await session.click(row(BIG_PDF.file));
  await session.waitFor("const canvas = document.querySelector(arguments[0]); return !!canvas && canvas.width > 0;", [S11_CANVAS], 60_000);
  // «Adatta alla larghezza» sta nella finestrella dello zoom: si apre, si preme se spenta, poi si richiude.
  await session.click(S11_ZOOM);
  await session.waitFor("return !!document.querySelector(arguments[0]);", [S11_FIT_WIDTH], 5_000);
  const fitted = "return document.querySelector(arguments[0])?.getAttribute('aria-pressed') === 'true';";
  if (!(await session.execute(fitted, [S11_FIT_WIDTH]))) {
    await session.click(S11_FIT_WIDTH);
    await session.waitFor(fitted, [S11_FIT_WIDTH], 5_000);
  }
  await session.click(S11_ZOOM);
  await pause(2_000);
  const range = await session.execute("const view = document.querySelector(arguments[0]); return view ? view.scrollHeight - view.clientHeight : 0;", [S11_VIEW]);
  // Il passo che percorre la colonna in `S11_SCROLL_STEPS` fotogrammi.
  const px = Math.max(1, Math.ceil(Math.min(range, 1600) / S11_SCROLL_STEPS));
  await session.execute(RECORDER_SCRIPT);
  const scroll = await measuredScroll(session, S11_SCROLL_STEPS, px, S11_VIEW);
  if (!scroll) throw new Error("il PDF non ha la pagina");
  // Le pagine: una avanti e una indietro con le frecce destra/sinistra fuori dalla misura,
  // poi avanti e indietro misurate.
  const pressArrow = async (key) => {
    await session.execute(
      "const el = document.querySelector(arguments[0]); if (el) { el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: arguments[1], bubbles: true, cancelable: true })); }",
      [S11_VIEW, key],
    );
  };
  await pressArrow("ArrowRight");
  await pause(waitMs);
  await pressArrow("ArrowLeft");
  await pause(waitMs);
  await session.execute(FINE_RECORDER_SCRIPT);
  const idle = await gesture(session, S11_IDLE_REPS, async () => {});
  let turned = 0;
  const pages = await gesture(session, S11_PAGE_REPS * 2, async () => {
    await pressArrow(turned < S11_PAGE_REPS ? "ArrowRight" : "ArrowLeft");
    turned += 1;
  });
  // La pagina corrente dal campo del vassoio o dalla riga di stato del foglio.
  const back = await session.execute(
    "const inp = document.querySelector('.pane.focus .pdv-pg input'); return inp ? Number(inp.value) : NaN;",
  );
  const blocked = pages.fineBlocked ?? null;
  const notes = [
    `scorrimento: ${range} px di pagina in ${S11_SCROLL_STEPS} passi da ${px} px per verso; fotogrammi ${scroll.frames?.median ?? "—"}/${scroll.frames?.p95 ?? "—"}/${scroll.frames?.max ?? "—"} ms (mediana/p95/max), persi ${scroll.frames?.lost ?? "—"}; thread occupato p95 ${scroll.busy.p95} ms, max ${scroll.busy.max} ms, in tutto ${scroll.busy.totalMs} ms; CPU web ${scroll.cpu?.webview ?? "—"} %`,
    `pagine: bloccato ${blocked?.perRep.join("/") ?? "—"} ms (registratore fine; col timer ${pages.mainBlocked.perRep.join("/")} ms), fotogrammi ${pages.frames?.median ?? "—"}/${pages.frames?.p90 ?? "—"} ms; dopo il ritorno la pagina ${Number.isFinite(back) ? back : "—"}`,
    `a vuoto: registratore fine ${idle.fineBlocked?.median ?? "—"} ms, timer ${idle.mainBlocked.median ?? "—"} ms (mediana): il fondo di ciascuno a pagina ferma`,
  ];
  // La linguetta del PDF si chiude: F3, dopo, gira le schede con Ctrl+PagGiù,
  // e il PDF in mezzo fa passare il cambio di scheda da 16 a 20 ms
  // (13 dicembre 2026), cioè misura un'altra cosa.
  const closed = await session.execute(`const tab = document.querySelector('.pane.focus .tab[role="tab"][aria-selected="true"]'); const close = tab?.closest(".tab-entry")?.querySelector(".tab-close"); close?.click(); return !!close;`);
  // La pianta dei riquadri si scrive su disco poco dopo, e l'app si chiude
  // appena lo scenario ritorna: si aspetta che la linguetta sia sparita, poi
  // il tempo della scrittura, così al riavvio F3 non ritrova il PDF.
  if (closed) {
    await session.waitFor("return ![...document.querySelectorAll('.tab-name')].some((n) => n.textContent.includes('Dispense'));", [], 10_000).catch(() => notes.push("la linguetta del PDF non è sparita dopo il clic"));
    await pause(waitMs);
  }
  if (!closed) notes.push("la linguetta del PDF non si è chiusa: F3, dopo, gira le schede anche sul PDF");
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
