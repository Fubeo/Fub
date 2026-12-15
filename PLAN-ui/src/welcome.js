/* ——— il benvenuto: la scrivania senza vault ———
   Destinazione: shells/scrittoio/frame/welcome.ts (la modalità e il ventaglio dei recenti), desktop-shell.ts (refreshRecents,
   l'apertura e i suoi errori, il piede), il passo del profilo di un vault nuovo, e i pannelli diagnostica/recupero.
   I dati sono quelli che il registro dei vault già tiene (crates/fub-host/src/vaults.rs, VaultEntry): root, name, icon,
   favorite, last_opened. Niente contratto nuovo: «appunta» è set_vault_favorite, «togli» è forget_vault, «chiudi» è close_vault.
   Il banco guida tutto da window.__fub.welcome.
   Le differenze dall'app, ognuna col suo perché:
   · i recenti sono pile di fogli, non una lista: nome, icona, quando, percorso; l'appuntato ha la spilla e sta in cima.
     Riempiono due righe intere, contate dalla larghezza della colonna (4 per riga: 7 pile e «Altri N»; 3: 5 e «Altri N»),
     e si ridisegnano quando la finestra cambia, tenendo il fuoco sullo stesso vault o su «Altri». L'app ne mostra 8 e basta.
   · «quando» dice i giorni fino a due settimane («9 giorni fa»), poi settimane e mesi con l'articolo («la settimana
     scorsa», «il mese scorso»): più preciso, e in una pila stretta ci sta.
   · il vault che non si apre resta nella pila, segnato «Non trovata», e sopra c'è un avviso col perché e tre rimedi
     (Riprova, Scegli un'altra cartella, Togli dai recenti). Nell'app è una riga di stato.
   · le tre strade (Apri, Crea, Demo) sono carte con una riga che spiega; la demo si può azzerare, con una conferma.
   · un vault nuovo sceglie un profilo (Solo note, Studio consigliato, Tutto; Solo PDF, Grafica e Fotografia dicono quando
     arrivano) prima di aprirsi; se applicarlo fallisce, il vault si apre lo stesso «con i componenti di base» e lo dice.
   · la pillola del vault, senza vault, apre lo stesso menu di sempre (recenti, Apri, Crea), non il selettore diretto:
     un gesto, un comportamento. Nel menu il percorso sta sotto il nome, come in vault-chip.ts, al più LISTED.
   · in modalità benvenuto la pillola resta visibile anche stretta (frame.css la nasconde a barra chiusa).
   · aperto il vault, il fuoco va all'editor del pannello attivo, non al body.
   · «Problemi all'avvio?» apre sotto le carte un pannello con diagnostica e recupero; azzerare i recenti chiede conferma.
   Nomi: .onboarding-* come welcome.ts; niente style="…" nelle stringhe. */
const WEL_H = 3600e3, WEL_D = 24 * WEL_H;
const WEL_HOME = '/home/marta';
/* i vault che marta ha aperto su questa macchina (il registro ne tiene 20 non appuntati, gli appuntati sempre) */
const WEL_SEED = () => [
  { root: `${WEL_HOME}/Documenti/Tesi di laurea`, name: 'Tesi di laurea', icon: '🎓', favorite: true, ago: 2 * WEL_H },
  { root: `${WEL_HOME}/Appunti`, name: '', icon: null, favorite: false, ago: WEL_D + 3 * WEL_H },
  { root: `${WEL_HOME}/Dropbox/Ricette`, name: 'Ricette di casa', icon: '🍝', favorite: false, ago: 3 * WEL_D },
  { root: '/media/marta/Lavoro/Mostra 2026', name: 'Progetto mostra', icon: null, favorite: false, ago: 9 * WEL_D, gone: true },
  { root: `${WEL_HOME}/Diario`, name: '', icon: '📓', favorite: false, ago: 21 * WEL_D },
  { root: `${WEL_HOME}/Obsidian/Secondo cervello`, name: '', icon: null, favorite: false, ago: 62 * WEL_D },
  { root: `${WEL_HOME}/Documenti/Corso di tedesco`, name: 'Corso di tedesco', icon: '🇩🇪', favorite: false, ago: 80 * WEL_D },
  { root: `${WEL_HOME}/Progetti/Orto`, name: 'Orto sul balcone', icon: '🌱', favorite: false, ago: 96 * WEL_D },
  { root: `${WEL_HOME}/Documenti/Viaggio in Portogallo`, name: '', icon: null, favorite: false, ago: 130 * WEL_D },
  { root: `${WEL_HOME}/Lavoro/Riunioni`, name: 'Riunioni', icon: null, favorite: false, ago: 210 * WEL_D },
  { root: `${WEL_HOME}/Vecchio vault`, name: '', icon: null, favorite: false, ago: 400 * WEL_D },
].map((v) => ({ ...v, last_opened: Date.now() - v.ago }));
/* Sulla scrivania due righe di fogli, l'ultimo «Altri N…» quando il registro ne ha di più; l'app (refreshRecents)
   ne mostrava otto senza un modo per arrivare agli altri. */
const WEL_ROWS = 2;   /* le pile riempiono due righe intere; se i vault sono di più, l'ultima tessera è «Altri N» */
const WEL_LISTED = 8;   /* da LISTED di vault-chip.ts */

const WEL = {
  el: null, state: 'primo', vaults: [], demoUsed: false, demoOk: true, hold: false, pending: null, failed: null,
  chipName: null, trouble: false, preview: false, checked: false, recovered: new Set(), step: null, profile: 'studio',
  applying: false, profileFail: false, fanned: false, cols: 4, ro: null,
};

const welName = (v) => v.name || v.root.split('/').filter(Boolean).pop();
const welPath = (root) => root.startsWith(`${WEL_HOME}/`) ? `~${root.slice(WEL_HOME.length)}` : root;
const welRtf = new Intl.RelativeTimeFormat('it', { numeric: 'auto' });
/* Intl dice «settimana scorsa», «mese scorso»: dopo «Aperto» serve l'articolo */
const welArt = (s) => s.replace(/^(settimana) /, 'la $1 ').replace(/^(mese|anno) /, (m, w) => (w === 'anno' ? "l'" : 'il ') + w + ' ');
/* «aperto ieri», «aperto 3 giorni fa»: la lingua la fa Intl, come la fa l'app per le date relative */
function welAgo(ms) {
  const d = Date.now() - ms, m = Math.round(d / 60e3), h = Math.round(d / WEL_H);
  if (m < 1) return 'adesso';
  if (m < 60) return welRtf.format(-m, 'minute');
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (ms >= today.getTime()) return welRtf.format(-h, 'hour');
  const days = Math.max(1, Math.ceil((today.getTime() - ms) / WEL_D));
  if (days < 14) return welRtf.format(-days, 'day');   /* «9 giorni fa» è più preciso e più corto di «la settimana scorsa», che in una pila stretta non ci sta */
  if (days < 30) return welArt(welRtf.format(-Math.round(days / 7), 'week'));
  if (days < 365) return welArt(welRtf.format(-Math.round(days / 30), 'month'));
  return 'più di un anno fa';
}
/* l'ordine del registro: gli appuntati in cima, poi i più recenti (listedVaults in vault-chip.ts) */
const welSorted = () => [...WEL.vaults].sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.last_opened - a.last_opened);
const welNote = (t) => toast(`<b>Nel simulatore.</b> ${t}`, { log: false });   /* nota del banco, non un avviso dell'app: fuori dalla campanella */
const welStatus = (t) => { const s = $('#onboarding-status', WEL.el); if (s) s.textContent = t || ''; };   /* vuota, tiene il suo spazio: niente salti */

/* --- la scrivania ---------------------------------------------------------------------------------------------- */
function welCards() {
  const rec = WEL.vaults.length > 0;
  const demo = WEL.demoOk
    ? `<button type="button" class="onboarding-card-go" id="onboarding-demo"><span class="onboarding-card-i">${ic('play', 18)}</span><span class="onboarding-card-t">Prova la demo</span><span class="onboarding-card-d">Note di esempio, in una cartella a parte.</span></button>`
      + (WEL.demoUsed ? `<button type="button" class="onboarding-card-corner" id="onboarding-demo-reset" aria-label="Azzera la demo" data-tip="Azzera la demo">${ic('replay', 15)}</button>` : '')
    : `<button type="button" class="onboarding-card-go" id="onboarding-demo" aria-disabled="true" aria-describedby="onboarding-demo-why"><span class="onboarding-card-i">${ic('play', 18)}</span><span class="onboarding-card-t">Prova la demo</span><span class="onboarding-card-d" id="onboarding-demo-why">Demo non disponibile senza una cartella di configurazione.</span></button>`;
  return `${rec ? '<h3 class="onboarding-label" id="onboarding-more-title">Un altro vault</h3>' : ''}
    <div class="onboarding-cards" role="group" aria-label="${rec ? 'Un altro vault' : 'Come cominciare'}">
      <div class="onboarding-card"><button type="button" class="onboarding-card-go primary" id="onboarding-open"><span class="onboarding-card-i">${ic('folder', 18)}</span><span class="onboarding-card-t">Apri una cartella…</span><span class="onboarding-card-d">Hai già delle note? Anche un vault di Obsidian.</span></button></div>
      <div class="onboarding-card"><button type="button" class="onboarding-card-go" id="onboarding-create" title="Scegli una cartella vuota, o creane una: diventa il tuo vault"><span class="onboarding-card-i">${ic('plus', 18)}</span><span class="onboarding-card-t">Crea un vault nuovo…</span><span class="onboarding-card-d">Una cartella vuota, dove vuoi tu.</span></button></div>
      <div class="onboarding-card">${demo}</div>
    </div>
    <div class="onboarding-confirm" id="onboarding-demo-ask" role="group" aria-labelledby="onboarding-demo-ask-t" hidden><p id="onboarding-demo-ask-t">Eliminare le modifiche fatte nella demo e ricreare le note di esempio? Nessun altro vault verrà modificato.</p><div class="onboarding-actions"><button type="button" data-wel="demo-reset-yes" class="danger primary">Azzera la demo</button><button type="button" data-wel="demo-reset-no">Annulla</button></div></div>`;
}

function welRecentItem(v, i) {
  const n = welName(v), id = `wel-r${i}`, failed = WEL.failed === v.root;
  const when = failed ? 'Non trovata' : v.favorite ? `${ic('pin', 12)}<b>Appuntato</b><span>· ${esc(welAgo(v.last_opened))}</span>` : `<span>Aperto ${esc(welAgo(v.last_opened))}</span>`;
  return `<li class="onboarding-recent-item" data-root="${esc(v.root)}"${failed ? ' data-failed=""' : ''}>
    <button type="button" class="link-button" aria-describedby="${id}-w ${id}-p">${v.icon ? `<span class="onboarding-recent-emo" aria-hidden="true">${v.icon}</span>` : ''}${esc(n)}</button>
    <button type="button" class="onboarding-forget" aria-label="Togli ${esc(n)} dai recenti" title="Toglie il vault dall'elenco; la cartella e le note restano dove sono">${ic('close', 14)}</button>
    <div class="onboarding-recent-when" id="${id}-w">${when}</div>
    <div class="muted" id="${id}-p"><span>${esc(welPath(v.root))}</span></div>
  </li>`;
}

/* quante pile in una riga lo decide la larghezza della colonna, non un numero fisso: larga 4 (7 pile + «Altri»), stretta 3 (5 + «Altri») */
const welShownCount = (n) => { const max = WEL.cols * WEL_ROWS; return n > max ? max - 1 : n; };
function welMeasure() {
  const col = $('.onboarding-col', WEL.el); if (!col) return false;
  const list = $('#onboarding-recent', WEL.el), pile = parseFloat(getComputedStyle(WEL.el).getPropertyValue('--wel-pile')) || 168;
  const gap = list ? parseFloat(getComputedStyle(list).columnGap) || 0 : 20;
  const cols = Math.max(1, Math.floor((col.clientWidth + gap) / (pile + gap)));
  if (cols === WEL.cols) return false;
  WEL.cols = cols; return true;
}
/* la finestra cambia larghezza: si ridisegnano solo le pile, il fuoco resta sul vault che lo aveva (o passa ad «Altri» se ci è finito dentro) */
function welRedrawRecents() {
  const old = $('#onboarding-recent-wrap', WEL.el); if (!old || WEL.pending) return;
  const a = document.activeElement, li0 = a && a.closest && a.closest('.onboarding-recent-item'), root = li0 && li0.dataset.root;
  const wasMore = !!(a && a.classList && a.classList.contains('onboarding-recent-more'));
  if (old.contains(menuBtn)) closeMenu(false);
  old.outerHTML = welRecents();
  const li = root && [...$$('.onboarding-recent-item', WEL.el)].find((x) => x.dataset.root === root);
  const to = li ? $('.link-button', li) : root || wasMore ? $('.onboarding-recent-more', WEL.el) : null;
  if (to) to.focus({ preventScroll: true });
}

function welRecents() {
  if (!WEL.vaults.length) return '';
  const all = welSorted(), shown = all.slice(0, welShownCount(all.length)), over = shown.length < all.length;
  const more = over ? `<li class="onboarding-recent-more-li"><button type="button" class="onboarding-recent-more" aria-haspopup="menu" aria-expanded="false" aria-label="Altri ${all.length - shown.length} vault recenti"><b>${all.length - shown.length}</b><span>Altri vault…</span></button></li>` : '';
  return `<div id="onboarding-recent-wrap"><h3 class="onboarding-label" id="onboarding-recent-title">Vault recenti</h3>
    <ul id="onboarding-recent" class="plain-list onboarding-recent" role="list" aria-labelledby="onboarding-recent-title">${shown.map(welRecentItem).join('')}${more}</ul></div>`;
}

function welError() {
  const v = WEL.vaults.find((x) => x.root === WEL.failed);
  if (!v) return '<div id="onboarding-error" class="onboarding-error" role="alert" hidden><p id="onboarding-error-text"></p></div>';
  return `<div id="onboarding-error" class="onboarding-error" role="alert"><p id="onboarding-error-text"><span>Non si apre <b>«${esc(welName(v))}»</b>: la cartella <span class="onboarding-mono">${esc(welPath(v.root))}</span> non c'è più. Forse è stata spostata, o è su un disco che ora non è collegato.</span></p>
    <div class="onboarding-actions"><button type="button" id="onboarding-retry">Riprova</button><button type="button" id="onboarding-choose">Scegli un'altra cartella…</button><button type="button" data-wel="forget-failed">Togli dai recenti</button></div></div>`;
}

function welTrouble() {
  const t = WEL.trouble;
  const pre = WEL.preview ? `<pre tabindex="0" aria-label="Anteprima del rapporto">${esc(JSON.stringify({ app: { version: '0.2.0-prealpha.1', os: 'linux-x86_64', webkit: '2.54.1' }, config: { dir: '~/.config/fub', files: { 'settings.json': 'ok', 'vaults.json': WEL.recovered.has('vaults.json') ? 'ok' : 'unreadable', 'view-state.json': 'future_version' } }, vaults: { known: WEL.vaults.length, favorite: WEL.vaults.filter((v) => v.favorite).length, current: null }, components: { enabled: 14, disabled: 3, failed: 0 }, log: { lines: 1840, errors: 2, included: false } }, null, 2))}</pre>` : '';
  const report = (file, k, said, acts) => `<li class="onboarding-report"><code>~/.config/fub/${file}</code><span class="onboarding-chip" data-k="${k}">${{ ok: 'Leggibile', missing: 'Assente', unreadable: 'Illeggibile', future: 'Versione futura' }[k]}</span>${said ? `<p>${said}</p>` : ''}${acts || ''}</li>`;
  const vaultsOk = WEL.recovered.has('vaults.json');
  const reports = WEL.checked ? `<p class="onboarding-said" role="status">${vaultsOk ? 'I file presenti sono leggibili; i file assenti sono normali al primo avvio.' : 'Sono presenti file che richiedono attenzione.'}</p>
    <ul class="onboarding-reports" aria-label="File di configurazione">
      ${report('settings.json', 'ok', '', '')}
      ${vaultsOk ? report('vaults.json', 'ok', 'Copia in <code>vaults.json.bak-2026-11-29</code>. Riavvia Fub per applicare il recupero.', '') : report('vaults.json', 'unreadable', 'Illeggibile: JSON non valido alla riga 14, colonna 3.', '<div class="onboarding-actions"><button type="button" data-wel="rec-backup" data-file="vaults.json">Crea un backup</button><button type="button" class="danger" data-wel="rec-reset" data-file="vaults.json">Backup e ricrea vuoto</button></div>')}
      ${report('view-state.json', 'future', 'Versione 3, supportata fino alla 2: aggiorna Fub, non azzerare questo file.', '<div class="onboarding-actions"><button type="button" data-wel="rec-backup" data-file="view-state.json">Crea un backup</button></div>')}
    </ul>
    <div class="onboarding-confirm" id="onboarding-rec-ask" role="group" aria-labelledby="onboarding-rec-ask-t" hidden><p id="onboarding-rec-ask-t">Creare una copia di <code>~/.config/fub/vaults.json</code> e ricreare il file vuoto? L'elenco dei vault recenti ripartirà da zero; le cartelle dei vault non si toccano.</p><div class="onboarding-actions"><button type="button" data-wel="rec-reset-yes" class="danger primary">Backup e ricrea vuoto</button><button type="button" data-wel="rec-reset-no">Annulla</button></div></div>` : '';
  return `<div class="onboarding-foot">
      <button type="button" class="onboarding-link" id="onboarding-settings">${ic('settings', 14)}<span>Impostazioni</span></button><i aria-hidden="true"></i>
      <button type="button" class="onboarding-link" id="onboarding-trouble-toggle" aria-expanded="${t}" aria-controls="onboarding-trouble">${ic('activity', 14)}<span>Problemi all'avvio? Diagnostica e recupero</span>${ic('caret-down', 12, 'caret')}</button>
    </div>
    <div class="onboarding-trouble" id="onboarding-trouble" role="region" aria-labelledby="onboarding-trouble-toggle"${t ? '' : ' hidden'}>
      <section aria-labelledby="onboarding-support-t"><h3 id="onboarding-support-t">${ic('activity', 16)}Diagnostica e supporto</h3>
        <p>Controlla l'anteprima completa prima di esportare. Il rapporto include conteggi e percorsi, mai contenuto delle note o righe di log.</p>
        <div class="onboarding-actions"><button type="button" data-wel="sup-preview">${WEL.preview ? 'Aggiorna l\'anteprima' : 'Mostra l\'anteprima'}</button><button type="button" data-wel="sup-export"${WEL.preview ? '' : ' aria-disabled="true" aria-describedby="onboarding-export-why"'}>Esporta il rapporto…</button><button type="button" aria-disabled="true" aria-describedby="onboarding-diag-why">Diagnostica di avvio</button></div>
        ${WEL.preview ? '<p class="onboarding-said" role="status">Anteprima pronta: 14 chiavi, ' + WEL.vaults.length + ' vault.</p>' : '<p class="onboarding-why" id="onboarding-export-why">Mostra e leggi l\'anteprima prima di esportare.</p>'}
        <p class="onboarding-why" id="onboarding-diag-why">Apri un vault per vedere la sua diagnostica di avvio.</p>
        ${pre}
      </section>
      <section aria-labelledby="onboarding-recovery-t"><h3 id="onboarding-recovery-t">${ic('settings', 16)}Configurazione di macchina</h3>
        <p>Controlla i file; un recupero non parte mai da solo. Un file scritto da una versione futura richiede l'aggiornamento dell'app.</p>
        <div class="onboarding-actions"><button type="button" data-wel="rec-check">${WEL.checked ? 'Controlla di nuovo' : 'Controlla la configurazione'}</button></div>
        ${reports}
      </section>
    </div>`;
}

/* --- il profilo di un vault appena creato ---------------------------------------------------------------------- */
const WEL_PROFILES = [
  { id: 'solo-note', n: 'Solo note', i: 'compose', d: 'Scrivere e collegare note, niente altro.', what: 'Note, collegamenti, compiti, modelli' },
  { id: 'solo-pdf', n: 'Solo PDF', i: 'pdf', d: 'Leggere e annotare PDF.', later: 'Arriva con il PDF completo' },
  { id: 'studio', n: 'Studio', i: 'book', d: 'Note, PDF, lavagna, documenti e fogli: per studiare e fare ricerca.', what: 'Note, grafo, correttore, PDF, lavagna, documenti, fogli', rec: true },
  { id: 'grafica', n: 'Grafica', i: 'shapes', d: 'Note, lavagna e disegno vettoriale.', later: 'Arriva con il ritocco delle foto' },
  { id: 'fotografia', n: 'Fotografia', i: 'image', d: 'Una libreria per le foto, con voti e sviluppo dei RAW.', later: 'Arriva con la libreria delle foto' },
  { id: 'tutto', n: 'Tutto', i: 'layers', d: 'Ogni componente di questa versione. Si spegne ciò che non serve.', what: 'Tutti i componenti, tranne quelli di supporto' },
];
function welProfile() {
  const sel = WEL.profile, busy = WEL.applying, P = WEL_PROFILES.find((p) => p.id === sel);
  const cards = WEL_PROFILES.map((p, i) => `<button type="button" class="components-profile${p.later ? ' components-profile--later' : ''}" role="radio" aria-checked="${p.id === sel}" tabindex="${p.id === sel ? 0 : -1}" data-profile="${p.id}"${p.later ? ' aria-disabled="true"' : ''} aria-labelledby="wel-p${i}-n${p.rec || p.later ? ` wel-p${i}-b` : ''}" aria-describedby="wel-p${i}-d wel-p${i}-w">
      <span class="components-profile-tick" aria-hidden="true">${ic('check', 12)}</span>
      <span class="components-profile-head"><span class="components-profile-i" aria-hidden="true">${ic(p.i, 17)}</span><span class="components-profile-n" id="wel-p${i}-n">${esc(p.n)}</span>${p.rec ? `<span class="components-profile-rec" id="wel-p${i}-b">Consigliato</span>` : ''}${p.later ? `<span class="components-profile-later" id="wel-p${i}-b">Più avanti</span>` : ''}</span>
      <span class="components-profile-d" id="wel-p${i}-d">${esc(p.d)}</span>
      <span class="components-profile-what" id="wel-p${i}-w">${p.later ? `<b>${esc(p.later)}</b>` : `Accende: <b>${esc(p.what)}</b>`}</span>
    </button>`).join('');
  const status = busy ? `Si applica «${esc(P.n)}»…` : WEL.profileFail ? `Il profilo non si è applicato: il componente «Fogli» non ha risposto in tempo.` : '';
  return `<div id="onboarding-profile" class="onboarding-profile"${busy ? ' aria-busy="true"' : ''}>
    <p class="onboarding-profile-where">${ic('check', 14)}<span>Vault creato in</span><code>~/Documenti/Ricerca</code></p>
    <h2 id="onboarding-profile-title">Come userai questo vault?</h2>
    <p class="onboarding-lede">Un profilo accende i componenti che servono a un modo di lavorare. I file non cambiano.</p>
    <div class="components-profiles" role="radiogroup" aria-labelledby="onboarding-profile-title">${cards}</div>
    <p class="onboarding-profile-status" role="status"${WEL.profileFail && !busy ? ' data-k="error"' : ''}>${status}</p>
    <div class="onboarding-actions"><button type="button" class="primary" id="onboarding-profile-continue"${busy ? ' aria-busy="true" aria-disabled="true"' : ''}>${busy ? '<span class="onboarding-spin" aria-hidden="true"></span>' : ''}${WEL.profileFail && !busy ? 'Riprova' : 'Continua'}</button>${WEL.profileFail && !busy ? '<button type="button" id="onboarding-profile-skip">Apri con i componenti di base</button>' : ''}</div>
    <p class="onboarding-profile-note">Si cambia quando vuoi, da Impostazioni › Componenti</p>
  </div>`;
}

/* --- disegno e ingresso ---------------------------------------------------------------------------------------- */
function welRender() {
  const o = WEL.el, rec = WEL.vaults.length > 0;
  if (rec) o.dataset.recents = ''; else delete o.dataset.recents;
  if (WEL.step) o.dataset.step = WEL.step; else delete o.dataset.step;
  const hint = WEL.state === 'guasto' && !WEL.recovered.has('vaults.json')
    ? '<p class="onboarding-hint" id="onboarding-hint"><span>Non trovo i vault recenti: il loro elenco non si legge.</span><button type="button" class="onboarding-link" data-wel="hint-open">Diagnostica e recupero</button></p>' : '';
  o.innerHTML = `<div class="onboarding-col">
    <div class="onboarding-mark" aria-hidden="true"></div>
    <h2 id="onboarding-title">Apri il tuo spazio di lavoro</h2>
    <p class="onboarding-lede" id="onboarding-detail">Un vault è una cartella di note sul tuo computer. Fub la apre così com'è: anche un vault di Obsidian, senza convertirlo.</p>
    ${hint}${welError()}
    ${welRecents()}
    ${welCards()}
    <p id="onboarding-status" class="onboarding-status" role="status"></p>
    ${welTrouble()}
    ${WEL.step === 'profile' ? welProfile() : ''}
  </div>`;
  const mark = $('.brand-mark .marcuzzo');
  if (mark) $('.onboarding-mark', o).append(mark.cloneNode(true));
  o.setAttribute('aria-labelledby', WEL.step === 'profile' ? 'onboarding-profile-title' : 'onboarding-title');
}

function welFan() {
  const list = $('#onboarding-recent', WEL.el);
  if (!list || reduced()) return;
  const sheets = [...list.children], pile = list.getBoundingClientRect();
  const c = { x: pile.left + pile.width / 2, y: pile.top + pile.height / 2 }, mid = (sheets.length - 1) / 2;
  sheets.forEach((s, i) => {   /* welcome.ts: dalla pila al centro, appena sotto e storta, a ventaglio verso il suo posto */
    const b = s.getBoundingClientRect();
    const x = c.x - (b.left + b.width / 2), y = c.y - (b.top + b.height / 2) + 14, r = clamp((i - mid) * 5, -14, 14);
    spring(s, 'wide', (v) => ({ transform: `translate(${x * (1 - v)}px, ${y * (1 - v)}px) rotate(${r * (1 - v)}deg) scale(${0.94 + 0.06 * v})` }), { delay: 160 + i * 30, fill: 'backwards' });
  });
}
function welEnter() {
  const o = WEL.el;
  if (WEL.step === 'profile') { const p = $('#onboarding-profile', o); [...p.children].forEach((c, i) => enter(c, 6, i * 35)); return; }
  const parts = [$('.onboarding-mark', o), $('#onboarding-title', o), $('#onboarding-detail', o), $('#onboarding-hint', o)].filter(Boolean);
  parts.forEach((c, i) => enter(c, 6, i * 40));
  $$('.onboarding-card', o).forEach((c, i) => enter(c, 8, 120 + i * 40));
  [$('#onboarding-more-title', o), $('#onboarding-recent-title', o), $('.onboarding-foot', o)].filter(Boolean).forEach((c) => enter(c, 0, 200));
  welFan();
}
function welFocus() {
  const o = WEL.el;
  const t = WEL.step === 'profile' ? $('.components-profile[aria-checked="true"]', o)
    : WEL.failed ? $('#onboarding-retry', o) : $('#onboarding-recent .link-button', o) || $('#onboarding-open', o);
  if (t) t.focus({ preventScroll: true });
}

/* --- i gesti ------------------------------------------------------------------------------------------------- */
function welBusy(on, li) {
  const o = WEL.el;
  if (on) o.setAttribute('aria-busy', 'true'); else o.removeAttribute('aria-busy');
  $$('.onboarding-cards, .onboarding-foot, .onboarding-recent-more', o).forEach((x) => { x.inert = on; });
  $$('.onboarding-recent-item', o).forEach((x) => { if (x !== li) x.inert = on; });
  if (li) {
    if (on) { li.setAttribute('aria-busy', 'true'); li.insertAdjacentHTML('beforeend', '<span class="onboarding-recent-bar" aria-hidden="true"></span>'); }
    else { li.removeAttribute('aria-busy'); $('.onboarding-recent-bar', li)?.remove(); }
  }
}
/* aprire: il banco può tenere l'esito (hold) e lasciarlo con release(ok) */
function welOpen(root, label, held) {
  if (WEL.pending) return;
  const li = root && [...$$('.onboarding-recent-item', WEL.el)].find((x) => x.dataset.root === root);
  const v = WEL.vaults.find((x) => x.root === root);
  const ok = !(v && v.gone);
  WEL.failed = null; $('#onboarding-error', WEL.el)?.setAttribute('hidden', '');
  $$('.onboarding-recent-item[data-failed]', WEL.el).forEach((x) => { x.removeAttribute('data-failed'); });
  welBusy(true, li);
  welStatus(label || `Apertura di ${welPath(root)}…`);
  WEL.pending = { root, li, ok };
  if (!WEL.hold && !held) setTimeout(() => welSettle(), 900);
}
function welSettle(force) {
  const p = WEL.pending; if (!p) return;
  WEL.pending = null;
  const ok = force === undefined ? p.ok : force;
  welBusy(false, p.li);
  if (!ok) {
    WEL.failed = p.root;
    welStatus('');
    const keep = WEL.el.scrollTop; welRender(); WEL.el.scrollTop = keep;
    const box = $('#onboarding-error', WEL.el); enter(box, -4);
    $('#onboarding-retry', WEL.el).focus({ preventScroll: true });
    return;
  }
  const v = WEL.vaults.find((x) => x.root === p.root);
  if (v) v.last_opened = Date.now();
  welStatus('');
  welLeave(v ? welName(v) : null);
}
/* il vault si apre: la colonna si ritira, le parti della cornice tornano al loro posto */
function welLeave(name) {
  const col = $('.onboarding-col', WEL.el);
  done(tween(col, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px)' }], 160, 'cubic-bezier(0.4,0,1,1)', { fill: 'forwards' }), () => {
    welHide();
    /* i cassetti hanno le loro trasformazioni (stretta, sono fuori schermo): per loro solo la dissolvenza */
    enter($('#lay'), 8);
    ['#left', '#right-pane', '#views-ribbon'].forEach((s, i) => { const e = $(s); if (e && e.offsetParent !== null) tween(e, [{ opacity: 0 }, { opacity: 1 }], 200, undefined, { delay: 40 + i * 40, fill: 'backwards' }); });
    /* il fuoco va dove si lavora: l'editor del pannello attivo, o la sua scheda */
    const to = $('.pane[data-focus] [contenteditable="true"]') || $('.pane[data-focus] [role="tab"][aria-selected="true"]');
    if (to) to.focus({ preventScroll: true });
    if (name && name !== 'Vault del banco') welNote(`c'è un vault solo: al posto di «${esc(name)}» si apre il vault del banco.`);
  });
}

function welForget(root) {
  const o = WEL.el, li = [...$$('.onboarding-recent-item', o)].find((x) => x.dataset.root === root);
  const v = WEL.vaults.find((x) => x.root === root); if (!v) return;
  const order = [...$$('#onboarding-recent .link-button', o)], at = li ? order.indexOf($('.link-button', li)) : -1;
  const go = () => {
    const before = welRects();
    WEL.vaults = WEL.vaults.filter((x) => x !== v);
    if (WEL.failed === root) WEL.failed = null;
    welRender(); welFlip(before);
    const links = [...$$('#onboarding-recent .link-button', o)];
    (links[Math.min(Math.max(at, 0), links.length - 1)] || $('#onboarding-open', o)).focus({ preventScroll: true });
    welStatus(`Tolto «${welName(v)}» dai recenti. La cartella e le note restano dove sono.`);
  };
  if (li) done(spring(li, 'snap', (t) => ({ opacity: 1 - t, transform: `scale(${1 - 0.08 * t})` }), { fill: 'forwards' }), go); else go();
}
function welFavorite(root) {
  const v = WEL.vaults.find((x) => x.root === root); if (!v) return;
  const before = welRects();
  v.favorite = !v.favorite;
  welRender(); welFlip(before);
  const li = [...$$('.onboarding-recent-item', WEL.el)].find((x) => x.dataset.root === root);
  if (li) $('.link-button', li).focus({ preventScroll: true });
  welStatus(v.favorite ? `«${welName(v)}» resta in cima ai recenti.` : `«${welName(v)}» non è più appuntato.`);
}
/* FLIP: chi cambia posto ci scivola, invece di saltare */
const welRects = () => new Map([...$$('.onboarding-recent-item', WEL.el)].map((x) => [x.dataset.root, x.getBoundingClientRect()]));
function welFlip(before) {
  $$('.onboarding-recent-item', WEL.el).forEach((x) => {
    const a = before.get(x.dataset.root), b = x.getBoundingClientRect();
    if (!a) { enter(x, 6); return; }
    const dx = a.left - b.left, dy = a.top - b.top;
    if (dx || dy) spring(x, 'soft', (v) => ({ transform: `translate(${dx * (1 - v)}px, ${dy * (1 - v)}px)` }));
  });
}

function welItemMenu(li, at, kb) {
  const root = li.dataset.root, v = WEL.vaults.find((x) => x.root === root); if (!v) return;
  const link = $('.link-button', li);
  openMenu(link, () => [
    { t: 'Apri', i: 'folder', run: () => welOpen(root) },
    { t: v.favorite ? 'Togli dall\'appuntato' : 'Appunta in cima', i: 'pin', run: () => welFavorite(root) },
    { t: 'Rinomina…', i: 'pencil', run: () => dlgRename({ root, v }) },
    '-',
    { t: 'Togli dai recenti', i: 'close', d: 'La cartella e le note restano dove sono', run: () => welForget(root) },
  ], { keyboard: kb, label: `Vault «${welName(v)}»`, at });
}
function welMoreMenu(btn, kb) {
  const rest = welSorted().slice(welShownCount(WEL.vaults.length));
  openMenu(btn, () => [{ h: 'Altri vault recenti' }, ...rest.map((v) => ({ t: welName(v), emo: v.icon || undefined, i: v.icon ? undefined : 'vault', d: `${welPath(v.root)} · ${welAgo(v.last_opened)}`, run: () => welOpen(v.root) }))], { keyboard: kb, label: 'Altri vault recenti' });
}
/* la pillola del vault, senza vault: i recenti e le due strade per un vault nuovo (menus.js la chiama) */
function welVaultMenu() {
  /* come il menu dell'app (vault-chip.ts): il percorso sotto il nome, così il nome non si taglia; stesso ordine, stesso tetto */
  return [...welSorted().slice(0, WEL_LISTED).map((v) => ({ t: welName(v), emo: v.icon || undefined, i: v.icon ? undefined : 'vault', d: welPath(v.root), run: () => welOpen(v.root) })),
    ...(WEL.vaults.length ? ['-'] : []),
    { t: 'Apri una cartella…', i: 'folder', run: () => $('#onboarding-open', WEL.el).click() },
    { t: 'Crea un vault nuovo…', i: 'plus', run: () => $('#onboarding-create', WEL.el).click() }];
}

function welPickProfile(id, focus) {
  const p = WEL_PROFILES.find((x) => x.id === id); if (!p || p.later || WEL.applying) return;
  WEL.profile = id;
  $$('.components-profile', WEL.el).forEach((b) => { const on = b.dataset.profile === id; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
  if (focus) $(`.components-profile[data-profile="${id}"]`, WEL.el).focus();
}
function welApply() {
  if (WEL.applying) return;
  WEL.applying = true; WEL.profileFail = false; welRender();
  $('#onboarding-profile-continue', WEL.el).focus({ preventScroll: true });
  WEL.pending = { profile: true };
  if (!WEL.hold) setTimeout(() => welApplied(true), 900);
}
function welApplied(ok) {
  WEL.pending = null; WEL.applying = false;
  if (!ok) { WEL.profileFail = true; welRender(); $('#onboarding-profile-continue', WEL.el).focus({ preventScroll: true }); return; }
  welLeave('Ricerca');
}

function welClick(e) {
  const o = WEL.el, b = e.target.closest('button'); if (!b || !o.contains(b)) return;
  if (b.getAttribute('aria-disabled') === 'true') return;
  const li = b.closest('.onboarding-recent-item'), w = b.dataset.wel;
  if (li && b.classList.contains('link-button')) return welOpen(li.dataset.root);
  if (li && b.classList.contains('onboarding-forget')) return welForget(li.dataset.root);
  if (b.classList.contains('onboarding-recent-more')) return welMoreMenu(b, e.detail === 0);
  if (b.dataset.profile) return welPickProfile(b.dataset.profile, false);
  switch (b.id || w) {
    case 'onboarding-open': welNote('qui si apre la finestra del sistema per scegliere la cartella; il banco sceglie «Vault del banco».'); return welOpen(`${WEL_HOME}/Vault del banco`, 'Apertura di ~/Vault del banco…');
    case 'onboarding-create': welNote('qui la finestra del sistema sceglie o crea una cartella vuota; il banco usa ~/Documenti/Ricerca.'); WEL.step = 'profile'; WEL.profile = 'studio'; WEL.profileFail = false; welRender(); welEnter(); welFocus(); return;
    case 'onboarding-demo': return welOpen(null, 'Apertura della demo…');
    case 'onboarding-demo-reset': { const a = $('#onboarding-demo-ask', o); a.hidden = false; enter(a, -4); $('[data-wel="demo-reset-no"]', a).focus(); return; }
    case 'demo-reset-no': $('#onboarding-demo-ask', o).hidden = true; $('#onboarding-demo-reset', o)?.focus(); return;
    case 'demo-reset-yes': $('#onboarding-demo-ask', o).hidden = true; $('#onboarding-demo', o).focus(); welStatus('Demo ricreata.'); return;
    case 'onboarding-retry': return welOpen(WEL.failed);
    case 'onboarding-choose': welNote('qui si apre la finestra del sistema per scegliere un\'altra cartella.'); return;
    case 'forget-failed': return welForget(WEL.failed);
    case 'onboarding-settings': welNote('si aprono le impostazioni della macchina: tema, lingua, scorciatoie. Sono le stesse della rotella nel binario.'); return;
    case 'onboarding-trouble-toggle': case 'hint-open': return welTroubleToggle(w === 'hint-open' ? true : !WEL.trouble);
    case 'sup-preview': WEL.preview = true; welRerender('[data-wel="sup-preview"]'); return;
    case 'sup-export': welNote('qui la finestra del sistema sceglie dove salvare; poi Fub chiede di confermare quel rapporto esatto.'); return;
    case 'rec-check': WEL.checked = true; welRerender('[data-wel="rec-check"]'); return;
    case 'rec-backup': welStatus(`Copia di ${b.dataset.file} creata accanto al file.`); return;
    case 'rec-reset': { const a = $('#onboarding-rec-ask', o); a.hidden = false; enter(a, -4); $('[data-wel="rec-reset-no"]', a).focus(); return; }
    case 'rec-reset-no': $('#onboarding-rec-ask', o).hidden = true; $('[data-wel="rec-reset"]', o)?.focus(); return;
    case 'rec-reset-yes': WEL.recovered.add('vaults.json'); welRerender('[data-wel="rec-check"]'); return;
    case 'onboarding-profile-continue': return welApply();
    case 'onboarding-profile-skip': WEL.profileFail = false; return welLeave('Ricerca');
  }
}
function welRerender(focusSel) { const keep = WEL.el.scrollTop; welRender(); WEL.el.scrollTop = keep; const f = $(focusSel, WEL.el); if (f) f.focus({ preventScroll: true }); }
function welTroubleToggle(open) {
  WEL.trouble = open;
  const t = $('#onboarding-trouble', WEL.el), b = $('#onboarding-trouble-toggle', WEL.el);
  b.setAttribute('aria-expanded', String(open)); t.hidden = !open;
  if (open) { enter(t, -6); t.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); }
  b.focus({ preventScroll: true });
}
function welKey(e) {
  const o = WEL.el, t = e.target;
  const li = t.closest && t.closest('.onboarding-recent-item');
  if (li && t.classList.contains('link-button') && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) { e.preventDefault(); return welItemMenu(li, null, true); }
  if (t.matches && t.matches('#onboarding-recent .link-button, #onboarding-recent .onboarding-recent-more') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
    const l = [...$$('#onboarding-recent .link-button, #onboarding-recent .onboarding-recent-more', o)], i = l.indexOf(t);
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? l.length - 1 : clamp(i + (e.key === 'ArrowLeft' ? -1 : 1), 0, l.length - 1);
    e.preventDefault(); l[n].focus(); return;
  }
  if (t.getAttribute && t.getAttribute('role') === 'radio') {
    const l = [...$$('.components-profile:not([aria-disabled="true"])', o)], i = l.indexOf(t);
    const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (k) { e.preventDefault(); welPickProfile(l[(i + k + l.length) % l.length].dataset.profile, true); return; }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); welPickProfile(l[e.key === 'Home' ? 0 : l.length - 1].dataset.profile, true); return; }
    if (e.key === ' ') { e.preventDefault(); welPickProfile(t.dataset.profile, false); return; }
    if (e.key === 'Enter') { e.preventDefault(); welApply(); return; }
  }
  if (e.key === 'Escape') {
    const ask = $$('.onboarding-confirm:not([hidden])', o)[0];
    if (ask) { e.preventDefault(); $('button:not(.danger)', ask).click(); }
  }
}

/* --- la modalità: entrare e uscire ---------------------------------------------------------------------------- */
function welHide() {
  if (!WEL.el) return;
  WEL.el.hidden = true; WEL.el.innerHTML = ''; delete app.dataset.welcome;
  const chip = $('.vault-chip'), n = $('.vault-chip-name', chip);
  chip.removeAttribute('data-empty'); chip.setAttribute('data-tip', 'Cambia vault'); chip.removeAttribute('aria-label');
  if (WEL.chipName !== null) n.textContent = WEL.chipName;
  WEL.step = null; WEL.pending = null;
}
/* stati del banco: primo (nessun vault), recenti, errore, apertura, profilo, guasto (file di macchina rotti), demo-assente */
function welShow(state = 'recenti') {
  closeMenu?.();
  if (!WEL.el) {
    WEL.el = document.createElement('section');
    WEL.el.id = 'onboarding'; WEL.el.className = 'onboarding'; WEL.el.tabIndex = -1;
    $('#panes').prepend(WEL.el);
    WEL.el.addEventListener('click', welClick);
    WEL.el.addEventListener('keydown', welKey);
    WEL.ro = new ResizeObserver(() => { if (app.dataset.welcome !== undefined && welMeasure()) welRedrawRecents(); });
    WEL.ro.observe(WEL.el);
    WEL.el.addEventListener('contextmenu', (e) => { const li = e.target.closest('.onboarding-recent-item'); if (!li || li.inert) return; e.preventDefault(); welItemMenu(li, { x: e.clientX, y: e.clientY }, false); });
  }
  Object.assign(WEL, { state, failed: null, pending: null, step: null, trouble: false, preview: false, checked: false, applying: false, profileFail: false, profile: 'studio', demoOk: true });
  WEL.recovered = new Set();
  WEL.vaults = state === 'primo' || state === 'guasto' || state === 'demo-assente' ? [] : WEL_SEED();
  WEL.demoUsed = state !== 'primo' && state !== 'demo-assente' && state !== 'guasto';
  if (state === 'demo-assente') WEL.demoOk = false;
  if (state === 'guasto') { WEL.trouble = true; WEL.preview = true; WEL.checked = true; }
  if (state === 'profilo') WEL.step = 'profile';
  app.dataset.welcome = '';
  const chip = $('.vault-chip'), n = $('.vault-chip-name', chip);
  if (WEL.chipName === null || !chip.hasAttribute('data-empty')) WEL.chipName = n.textContent;
  chip.setAttribute('data-empty', ''); n.textContent = 'Apri vault…'; chip.setAttribute('aria-label', 'Apri un vault'); chip.setAttribute('data-tip', 'Apri un vault');
  WEL.el.hidden = false;
  welRender(); if (welMeasure()) welRender();
  WEL.el.scrollTop = 0;
  if (state === 'errore') { const v = WEL.vaults.find((x) => x.gone); WEL.failed = v.root; welRender(); }
  welEnter(); welFocus();
  if (state === 'apertura') welOpen(welSorted()[0].root, null, true);
}

/* senza vault la rotella e le scorciatoie dei pannelli non hanno dove andare */
app.addEventListener('click', (e) => {
  if (app.dataset.welcome === undefined) return;
  const b = e.target.closest('[data-act="settings"]'); if (!b) return;
  e.stopPropagation(); e.preventDefault();
  welNote('si aprono le impostazioni della macchina: tema, lingua, scorciatoie.');
}, true);
window.addEventListener('keydown', (e) => {
  if (app.dataset.welcome === undefined || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (/^[nopwtkebj,\\]$/i.test(e.key)) { e.preventDefault(); e.stopPropagation(); }
}, true);

const WELCOME = {
  show: welShow, hide: welHide,
  hold: (on) => { WEL.hold = !!on; },
  release: (ok) => { const p = WEL.pending; if (!p) return; if (p.profile) welApplied(ok !== false); else welSettle(ok); },
  open: (root) => welOpen(root),
  state: () => ({ shown: !!WEL.el && !WEL.el.hidden, step: WEL.step || 'home', vaults: welSorted().map((v) => welName(v) + (v.favorite ? ' ★' : '')), failed: WEL.failed, pending: !!WEL.pending, busy: WEL.el?.getAttribute('aria-busy') === 'true', profile: WEL.profile, trouble: WEL.trouble, focus: document.activeElement && (document.activeElement.id || document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim().slice(0, 40)) }),
};
