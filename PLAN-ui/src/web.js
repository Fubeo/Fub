/* ——— v46: il visore web ———
   Le differenze dall'app, ognuna col suo perché:
   · Nell'app la pagina è un webview figlio di Tauri sopra il riquadro (oggi una finestra separata `fub-viewer`). Qui è
     un div con siti finti: il simulatore non va in rete e un artifact non incorpora siti veri.
   · Una pagina sta in un pannello solo (`uniq` di `panes.js` è già vero per `view: 'web'`): nell'app ogni pagina è un
     webview che non si duplica in due riquadri.
   · Il caricamento qui ha una durata fissa (420 ms × SLOW, fermabile dal banco): senza rete non c'è un tempo reale.
   · Le approvazioni «per questa volta» durano quanto la sessione (`WEB.session`); quelle permanenti stanno in
     `viewer.hosts`.
   · Cercare nella pagina (Ctrl F) non c'è: wry non espone WebKitFindController, e nel simulatore mostra l'avviso con
     «Apri nel browser». */

Object.assign(I, {
  monitor: ['M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M9 20h6M12 16v4'],
  'format-drawing': ['M4 8.5a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0-9 0', 'M12.5 11h6a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-6a1.5 1.5 0 0 1-1.5-1.5v-6a1.5 1.5 0 0 1 1.5-1.5z'],
  'web-save': ['M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', 'M14 3v4h4', 'M12 10v6M9.5 13.5 12 16l2.5-2.5'],
});
TOAST_NAV.add('Apri nel visore');

const WEB = { n: 0, session: new Set(), hold: false, refused: new Set() };
const WEBS = {};
const WEB_KIND = { video: ['Video', 'monitor'], map: ['Mappa', 'globe'], drawing: ['Disegno', 'format-drawing'] };

/* ——— URL e siti approvati ——— */
function webParse(raw) {
  const s = String(raw || '').trim();
  if (!s) return { ok: false, why: 'Scrivi un indirizzo, per esempio it.wikipedia.org.' };
  if (/\s/.test(s)) return { ok: false, why: 'Scrivi un indirizzo, per esempio it.wikipedia.org: il visore non cerca sul web.' };
  if (/^http:/i.test(s)) return { ok: false, why: `Il visore non apre ${s}: soltanto le pagine https.` };
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(s);
  if (hasScheme && !/^https:/i.test(s)) return { ok: false, why: `Il visore non apre ${s}: soltanto le pagine https.` };
  const cand = hasScheme ? s : `https://${s}`;
  try {
    const u = new URL(cand);
    if (u.protocol !== 'https:' || !u.hostname || !u.hostname.includes('.')) return { ok: false, why: 'Scrivi un indirizzo valido, per esempio it.wikipedia.org.' };
    return { ok: true, url: u.href, host: u.hostname.toLowerCase(), path: `${u.pathname === '/' && !u.search && !u.hash ? '' : u.pathname}${u.search}${u.hash}` };
  } catch {
    return { ok: false, why: 'Scrivi un indirizzo valido, per esempio it.wikipedia.org.' };
  }
}
const webHost = (url) => { try { return new URL(url).hostname.toLowerCase(); } catch { return ''; } };
const webPath = (url) => { try { const u = new URL(url); return `${u.pathname === '/' && !u.search && !u.hash ? '' : u.pathname}${u.search}${u.hash}`; } catch { return ''; } };
const webApprovedHosts = () => (setGet('viewer.hosts') || []).map((h) => String(h).trim().toLowerCase()).filter(Boolean);
const webIsSavedHost = (host) => webApprovedHosts().includes(host.toLowerCase());
const webIsAllowed = (host) => { const h = host.toLowerCase(); return webIsSavedHost(h) || WEB.session.has(h); };
function webApproveHost(host, on = true) {
  const h = host.toLowerCase(), cur = webApprovedHosts();
  const next = on ? (cur.includes(h) ? cur : [...cur, h]) : cur.filter((x) => x !== h);
  setPut('viewer.hosts', next);
  if (on) WEB.refused.delete(h);
}

/* ——— i siti finti (nomi inventati, nessuno stile in comune con Fub) ——— */
function webSiteOf(url) {
  let u; try { u = new URL(url); } catch { return null; }
  const h = u.hostname.toLowerCase(), p = u.pathname.replace(/\/+$/, '') || '/';
  if (h === 'www.lucedimuseo.it' || h === 'lucedimuseo.it') {
    if (p === '/carta-e-luce' || p === '/') {
      return {
        title: 'Quanta luce regge la carta — Luce di museo',
        html: () => `<div class="ws-luce">
          <header class="ws-luce-nav">
            <a class="ws-luce-brand" href="https://www.lucedimuseo.it/carta-e-luce">Luce di museo</a>
            <nav class="ws-luce-links" aria-label="Sezioni">
              <a href="https://www.lucedimuseo.it/teche">Teche</a>
              <a href="https://www.lucedimuseo.it/archivio">Archivio</a>
              <a href="https://www.lucedimuseo.it/conservazione">Conservazione</a>
            </nav>
          </header>
          <article class="ws-luce-art">
            <p class="ws-luce-kicker">Conservazione</p>
            <h1>Quanta luce regge la carta</h1>
            <p class="ws-luce-by">di Giulia Rinaldi · 4 novembre 2026 · 6 minuti</p>
            <p class="ws-luce-lead">Un disegno a carboncino o un acquerello non invecchiano in un giorno: sommano ogni ora di sala. Scegliere la lampada giusta vuol dire vedere il tratto senza consumare il foglio.</p>
            <h2>Il limite dei cinquanta lux</h2>
            <p>Le opere su carta, i pastelli e i tessuti storici stanno nella fascia più delicata. Sotto i cinquanta lux l'occhio, dopo qualche secondo di adattamento, legge ancora bene i mezzi toni e i segni sottili della matita.</p>
            <table class="ws-luce-tbl">
              <thead><tr><th>Materiale</th><th>Illuminamento</th><th>Dose annua</th></tr></thead>
              <tbody>
                <tr><td>Carta, acquerelli, tessuti</td><td>50 lux</td><td>150.000 lux·h</td></tr>
                <tr><td>Dipinti a olio e tempera</td><td>150–200 lux</td><td>600.000 lux·h</td></tr>
                <tr><td>Pietra, metallo, ceramica</td><td>fino a 300 lux</td><td>senza limite pratico</td></tr>
              </tbody>
            </table>
            <p class="ws-luce-cap">Valori indicativi: ogni prestatore può chiedere di meno.</p>
            <h2>La dose di un anno</h2>
            <p>Il danno della luce dipende dal prodotto fra intensità e tempo: 50 lux × 8 ore × 365 giorni = 146.000 lux·h, cioè appena sotto la soglia annua consigliata. Il calcolo completo e le eccezioni per le mostre brevi stanno nella <a href="https://www.conservazionecarta.org/schede/dose-annua">scheda sulla dose annua di luce</a>.</p>
            <blockquote class="ws-luce-q">«Abbassare la luce nella stanza prima della sala è più utile di qualsiasi vetro filtrante: l'occhio arriva già abituato.»</blockquote>
            <p>Quando il prestatore chiede una teca chiusa, la distanza fra la sorgente e il foglio conta quanto la potenza della lampada: vedi <a href="https://www.lucedimuseo.it/teche">Teche: vetro, filtri e luci a LED</a> per le prove su vetro antiriflesso.</p>
            <aside class="ws-luce-also">
              <b>Leggi anche</b>
              <ul>
                <li><a href="https://www.lucedimuseo.it/teche">Teche: vetro, filtri e luci a LED</a></li>
                <li><a href="https://www.conservazionecarta.org/schede/dose-annua">Scheda tecnica n. 12 — La dose di luce in un anno</a></li>
              </ul>
            </aside>
          </article>
          <footer class="ws-luce-foot">Luce di museo · rivista di illuminotecnica per le collezioni</footer>
        </div>`,
        clip: [
          { t: 'p', h: 'Un disegno a carboncino o un acquerello non invecchiano in un giorno: sommano ogni ora di sala. Scegliere la lampada giusta vuol dire vedere il tratto senza consumare il foglio.' },
          { t: 'h2', h: 'Il limite dei cinquanta lux' },
          { t: 'p', h: 'Carta, acquerelli e tessuti: 50 lux (150.000 lux·h l\'anno). Dipinti a olio e tempera: 150–200 lux (600.000 lux·h). Pietra, metallo e ceramica: fino a 300 lux, senza limite pratico.' },
          { t: 'h2', h: 'La dose di un anno' },
          { t: 'p', h: '50 lux × 8 ore × 365 giorni = 146.000 lux·h, appena sotto la soglia annua consigliata. Valori indicativi: ogni prestatore può chiedere di meno.' },
        ],
      };
    }
    if (p === '/teche') {
      return {
        title: 'Teche: vetro, filtri e luci a LED — Luce di museo',
        html: () => `<div class="ws-luce">
          <header class="ws-luce-nav">
            <a class="ws-luce-brand" href="https://www.lucedimuseo.it/carta-e-luce">Luce di museo</a>
            <nav class="ws-luce-links" aria-label="Sezioni">
              <a href="https://www.lucedimuseo.it/teche">Teche</a>
              <a href="https://www.lucedimuseo.it/archivio">Archivio</a>
              <a href="https://www.lucedimuseo.it/conservazione">Conservazione</a>
            </nav>
          </header>
          <article class="ws-luce-art">
            <p class="ws-luce-kicker">Allestimento</p>
            <h1>Teche: vetro, filtri e luci a LED</h1>
            <p class="ws-luce-by">di Giulia Rinaldi · 19 ottobre 2026 · 3 minuti</p>
            <p>Un vetro stratificato con trattamento antiriflesso taglia i raggi ultravioletti e permette di restare a 50 lux senza riflessi del visitatore. I LED caldi attorno ai 3000 K con indice di resa sopra 95 non scaldano l'aria dentro la teca.</p>
            <p>Torna all'articolo principale: <a href="https://www.lucedimuseo.it/carta-e-luce">Quanta luce regge la carta</a>.</p>
          </article>
          <footer class="ws-luce-foot">Luce di museo · rivista di illuminotecnica per le collezioni</footer>
        </div>`,
        clip: [
          { t: 'h2', h: 'Teche: vetro, filtri e luci a LED' },
          { t: 'p', h: 'Un vetro stratificato antiriflesso taglia gli ultravioletti e consente di restare a 50 lux. I LED caldi attorno ai 3000 K (CRI > 95) non scaldano l\'aria dentro la teca.' },
        ],
      };
    }
    if (p === '/archivio') {
      return { fail: 'www.lucedimuseo.it: il sito non risponde (tempo scaduto).' };
    }
  }
  if ((h === 'www.conservazionecarta.org' || h === 'conservazionecarta.org') && p === '/schede/dose-annua') {
    return {
      title: 'Scheda tecnica n. 12 — La dose di luce in un anno',
      html: () => `<div class="ws-carta">
        <header class="ws-carta-head">
          <div class="ws-carta-org">Istituto per la conservazione della carta</div>
          <div class="ws-carta-sub">Archivio delle schede tecniche</div>
        </header>
        <main class="ws-carta-body">
          <span class="ws-carta-num">Scheda tecnica n. 12</span>
          <h1>La dose di luce in un anno</h1>
          <p>Per misurare l'esposizione di un foglio non basta la lettura istantanea del luxmetro: conta la somma delle ore di apertura al pubblico durante l'anno solare.</p>
          <div class="ws-carta-box">
            <b>Formula di riferimento</b>
            <div class="ws-carta-formula">50 lux × 8 ore × 365 giorni = 146.000 lux·h</div>
          </div>
          <h2>Consigli operativi per le mostre</h2>
          <ul>
            <li>Spegnere le luci di sala nei giorni di chiusura e durante le operazioni di pulizia.</li>
            <li>Usare sensori di presenza nelle stanze a bassa affluenza per dimezzare la dose effettiva.</li>
            <li>Per prestiti di durata inferiore a tre mesi, non superare comunque i 50 lux sui carboncini e gli acquerelli.</li>
            <li>Annotare le letture del luxmetro nel registro della mostra all'apertura e a metà percorso.</li>
          </ul>
        </main>
      </div>`,
      clip: [
        { t: 'h2', h: 'La dose di luce in un anno (Scheda tecnica n. 12)' },
        { t: 'p', h: 'Formula di riferimento: 50 lux × 8 ore × 365 giorni = 146.000 lux·h.' },
        { t: 'p', h: 'Consigli: spegnere le luci nei giorni di chiusura, usare sensori di presenza, non superare 50 lux sui carboncini e registrare le letture del luxmetro.' },
      ],
    };
  }
  if (h === 'www.openstreetmap.org' || h === 'openstreetmap.org') {
    return {
      title: 'Via Roma, Torino — OpenStreetMap',
      html: () => `<div class="ws-map">
        <svg viewBox="0 0 720 520" role="img" aria-label="Mappa schematica del centro di Torino: via Roma, piazza Castello, piazza San Carlo, via Lagrange e via Carlo Alberto, con il segnaposto Tipografia">
          <rect width="720" height="520" fill="#ece9e0"/>
          <!-- isolati -->
          <g fill="#e1ddd2" stroke="#d0cabe" stroke-width="1">
            <rect x="40" y="100" width="175" height="90" rx="4"/>
            <rect x="40" y="210" width="175" height="82" rx="4"/>
            <rect x="40" y="346" width="175" height="110" rx="4"/>
            <rect x="268" y="100" width="112" height="90" rx="4"/>
            <rect x="268" y="346" width="112" height="110" rx="4"/>
            <rect x="410" y="100" width="116" height="90" rx="4"/>
            <rect x="410" y="210" width="116" height="116" rx="4"/>
            <rect x="410" y="346" width="116" height="110" rx="4"/>
            <rect x="556" y="100" width="124" height="90" rx="4"/>
            <rect x="556" y="210" width="124" height="116" rx="4"/>
            <rect x="556" y="346" width="124" height="110" rx="4"/>
          </g>
          <!-- giardini di piazza Castello -->
          <rect x="148" y="22" width="194" height="56" rx="8" fill="#cde0c9" stroke="#adc7a8" stroke-width="1"/>
          <!-- piazze -->
          <rect x="140" y="18" width="210" height="66" rx="6" fill="#f5f3ec" fill-opacity="0.55" stroke="#cfc8b8" stroke-width="1.5"/>
          <rect x="184" y="210" width="122" height="116" rx="5" fill="#f5f3ec" stroke="#cfc8b8" stroke-width="1.5"/>
          <!-- vie traverse senza nome -->
          <g stroke="#ffffff" stroke-width="12" stroke-linecap="square">
            <line x1="20" y1="200" x2="700" y2="200"/>
            <line x1="20" y1="336" x2="700" y2="336"/>
            <line x1="20" y1="468" x2="700" y2="468"/>
          </g>
          <!-- vie principali: via Roma, via Lagrange, via Carlo Alberto -->
          <line x1="245" y1="84" x2="245" y2="500" stroke="#f7e3a8" stroke-width="22"/>
          <line x1="245" y1="84" x2="245" y2="500" stroke="#e4c878" stroke-width="1.5" stroke-dasharray="6 6"/>
          <line x1="395" y1="20" x2="395" y2="500" stroke="#ffffff" stroke-width="14"/>
          <line x1="541" y1="20" x2="541" y2="500" stroke="#ffffff" stroke-width="14"/>
          <!-- etichette -->
          <g fill="#4c4a43" font-family="system-ui, sans-serif" font-size="12" font-weight="600">
            <text x="245" y="55" text-anchor="middle">Piazza Castello</text>
            <text x="245" y="272" text-anchor="middle">Piazza San Carlo</text>
          </g>
          <g fill="#5b574d" font-family="system-ui, sans-serif" font-size="11" font-weight="600">
            <text x="245" y="154" text-anchor="middle" transform="rotate(-90 245 154)">Via Roma</text>
            <text x="245" y="408" text-anchor="middle" transform="rotate(-90 245 408)">Via Roma</text>
            <text x="395" y="272" text-anchor="middle" transform="rotate(-90 395 272)">Via Lagrange</text>
            <text x="541" y="272" text-anchor="middle" transform="rotate(-90 541 272)">Via Carlo Alberto</text>
          </g>
          <!-- segnaposto Tipografia su via Roma -->
          <g transform="translate(245, 378)">
            <circle cx="0" cy="0" r="14" fill="#006e46" fill-opacity="0.18"/>
            <path d="M0 -24c-7.5 0-13.5 5.8-13.5 13 0 9.5 13.5 23 13.5 23S13.5 -1.5 13.5 -11C13.5 -18.2 7.5 -24 0 -24z" fill="#006e46" stroke="#ffffff" stroke-width="2"/>
            <circle cx="0" cy="-11" r="4.5" fill="#ffffff"/>
            <g transform="translate(18, -22)">
              <rect x="0" y="0" width="90" height="24" rx="6" fill="#ffffff" stroke="#c8d0ca" stroke-width="1"/>
              <text x="45" y="16" text-anchor="middle" fill="#17221b" font-family="system-ui, sans-serif" font-size="12" font-weight="600">Tipografia</text>
            </g>
          </g>
        </svg>
        <span class="ws-map-note">Mappa disegnata per il simulatore</span>
      </div>`,
      clip: [
        { t: 'h2', h: 'Via Roma, Torino' },
        { t: 'p', h: 'Coordinate: 45.0677, 7.6824 (via Roma, fra piazza Castello e piazza San Carlo, vicino a via Lagrange e via Carlo Alberto). Segnaposto: Tipografia.' },
      ],
    };
  }
  return null;
}

/* ——— il segnaposto «Carica» nelle note (web-embed.ts) ——— */
function webEmbedHTML(w) {
  const [kind, ico] = WEB_KIND[w.kind] || WEB_KIND.map;
  const host = webHost(w.url), refused = WEB.refused.has(w.url);
  const state = refused ? 'refused' : 'rest';
  const detail = refused ? `Non caricata: hai scelto di non aprire ${host}.` : `${kind} · ${host}`;
  const btn = refused ? 'Chiedi di nuovo' : 'Carica';
  const blabel = refused ? `Chiedi di nuovo se aprire la pagina di ${w.name}` : `Carica la pagina di ${w.name}`;
  return `<span class="web-embed" data-web-embed-site="${esc(w.site)}" data-web-embed-name="${esc(w.name)}" data-web-embed-kind="${esc(w.kind)}" data-web-embed-url="${esc(w.url)}" data-state="${state}" role="group" aria-label="${esc(`${kind} da ${w.name}, da caricare`)}">`
    + `<span class="web-embed-icon" aria-hidden="true">${ic(ico, 18)}</span>`
    + `<span class="web-embed-text"><span class="web-embed-name">${esc(w.name)}</span><span class="web-embed-detail" title="${esc(w.url)}">${esc(detail)}</span></span>`
    + `<button type="button" class="web-embed-load" aria-label="${esc(blabel)}" title="${esc(`Apre la pagina di ${w.name} nel visore web, separato dalla nota. Prima di allora non arriva niente dalla rete.`)}">${esc(btn)}</button>`
    + `</span>`;
}
const webEmbedBlk = (w) => blk('p', webEmbedHTML(w));
function webEmbedPaint(el, state) {
  const url = el.dataset.webEmbedUrl, name = el.dataset.webEmbedName || webHost(url), host = webHost(url);
  const [kind] = WEB_KIND[el.dataset.webEmbedKind] || WEB_KIND.map;
  el.dataset.state = state;
  const det = $('.web-embed-detail', el), btn = $('.web-embed-load', el);
  if (state === 'refused') {
    det.textContent = `Non caricata: hai scelto di non aprire ${host}.`;
    btn.textContent = 'Chiedi di nuovo'; btn.disabled = false;
    btn.setAttribute('aria-label', `Chiedi di nuovo se aprire la pagina di ${name}`);
  } else if (state === 'unavailable') {
    det.textContent = 'Il visore web non è disponibile in questa finestra.';
    btn.textContent = 'Carica'; btn.disabled = true;
  } else if (state === 'pending') {
    det.textContent = `${kind} · ${host}`;
    btn.textContent = 'Carica'; btn.disabled = true;
  } else {
    det.textContent = `${kind} · ${host}`;
    btn.textContent = 'Carica'; btn.disabled = false;
    btn.setAttribute('aria-label', `Carica la pagina di ${name}`);
  }
}

/* ——— aprire un indirizzo: consenso, scelta del pannello, voce in N ——— */
function webConsent(url, o = {}) {
  const host = webHost(url);
  let decided = false;
  dlgOpen({
    kind: 'web-consent', ask: true, title: 'Aprire un sito nel visore?', focus: '[data-dlg="ok"]',
    onClose: () => { if (!decided && o.onRefuse) o.onRefuse(); },
    build: (d) => {
      d.box.insertAdjacentHTML('beforeend', `<form class="palette-form" novalidate>
        <div class="dlg-who"><i>${ic('globe', 18)}</i><span><b>${esc(host)}</b><small class="wv-dlg-url">${esc(url)}</small></span></div>
        <p class="palette-desc">Si apre in un riquadro isolato: la pagina non vede il vault, gli appunti né le altre note.</p>
        <div class="dlg-field">
          <label class="vault-export-option wv-opt"><input type="checkbox" name="remember" checked><span>Ricorda il sito fra quelli approvati di questa macchina</span></label>
          <span class="palette-help">Si toglie in Impostazioni › Visore web.</span>
        </div>
        ${dlgActs('Apri e approva')}
      </form>`);
      const f = dlgBind(d, () => {
        decided = true;
        const rem = !!f.remember.checked;
        if (rem) webApproveHost(host, true); else WEB.session.add(host);
        WEB.refused.delete(url);
        dlgClose(false, 'ok');
        if (o.onAllow) o.onAllow();
        webOpenNow(url, o);
      });
      const pri = $('[data-dlg="ok"]', f);
      f.remember.addEventListener('change', () => { pri.textContent = f.remember.checked ? 'Apri e approva' : 'Apri solo questa volta'; });
    },
  });
}
function webOpen(url, o = {}) {
  const p = webParse(url);
  if (!p.ok) { toast(esc(p.why)); return null; }
  const host = p.host;
  if (o.typed || o.force) {
    WEB.session.add(host);
    return webOpenNow(p.url, o);
  }
  if (!webIsAllowed(host)) {
    webConsent(p.url, o);
    return null;
  }
  return webOpenNow(p.url, o);
}
function webFindByUrl(url) {
  return Object.keys(WEBS).find((id) => N[id] && !N[id].gone && WEBS[id].hist[WEBS[id].at] === url && (BUF.includes(id) || visIn(id))) || null;
}
function webOpenNow(url, o = {}) {
  const already = !o.fresh && webFindByUrl(url);
  if (already) {
    const owner = visIn(already);
    if (owner) { focusPane(owner); return already; }
    show(already);
    return already;
  }
  const id = `web${++WEB.n}`, host = webHost(url);
  N[id] = { t: host, view: 'web', ico: 'globe', url };
  const w = WEBS[id] = { id, hist: [url], at: 0, status: 'loading', why: '', scroll: {}, timer: 0, v: null, ask: null, loadedOnce: false, pane: null };
  w.v = webMakeView(w);
  const where = o.where || setGet('viewer.where') || 'beside';
  const cur = FOCUS;
  if (where === 'here' || (cur && (cur.kind === 'web' || cur.kind === 'empty'))) show(id);
  else openBeside(id, cur);
  webLoad(w, url, true);
  return id;
}

/* ——— il dialogo «Apri una pagina web…» (dalla palette) ——— */
function webAsk() {
  dlgOpen({
    kind: 'web-open', ask: true, title: 'Apri una pagina web', focus: 'input', build: (d) => {
      const fid = `wv-open-${DLG.n}`;
      d.box.insertAdjacentHTML('beforeend', `<form class="palette-form" novalidate>
        <div class="dlg-field">
          <label class="palette-label" for="${fid}">Indirizzo</label>
          <input type="text" id="${fid}" name="url" placeholder="www.lucedimuseo.it/carta-e-luce" spellcheck="false" autocomplete="off">
          <span class="palette-help">Soltanto pagine https. Si apre nel visore isolato: la pagina non vede il vault.</span>
        </div>
        ${dlgErr()}
        ${dlgActs('Apri')}
      </form>`);
      const f = dlgBind(d, () => {
        const res = webParse(f.url.value);
        if (!res.ok) { dlgSay(d, esc(res.why)); f.url.focus(); return; }
        dlgClose(false, 'ok');
        webOpen(res.url, { typed: true });
      });
      f.url.addEventListener('input', () => dlgSay(d, ''));
    },
  });
}

/* ——— la vista del pannello ——— */
const wvGb = (k, icon, label, key = '', o = {}) => `<button type="button" class="gb${o.cls ? ' ' + o.cls : ''}" data-wv="${k}"${o.pop ? ` aria-haspopup="${o.pop}" aria-expanded="false"` : ''} aria-label="${esc(label)}"${o.tipSolo ? ' data-tip-solo=""' : ''} data-tip="${esc(label)}${key ? `|${key}` : ''}">${ic(icon)}${o.text ? `<span>${esc(o.text)}</span>` : ''}</button>`;
function webMakeView(w) {
  const el = document.createElement('div');
  el.className = 'wv'; el.dataset.state = 'loading';
  el.innerHTML = `<div class="gbar wv-bar" role="toolbar" aria-label="Visore web">`
    + wvGb('back', 'arrow-left', 'Indietro nella pagina', 'Alt ←')
    + wvGb('fwd', 'arrow-right', 'Avanti nella pagina', 'Alt →')
    + wvGb('reload', 'rotate', 'Ricarica', 'F5')
    + `<label class="wv-addr">${ic('lock', 14)}<input type="text" class="wv-in" aria-label="Indirizzo della pagina web" spellcheck="false" autocomplete="off"><span class="wv-show" aria-hidden="true"><span class="wv-host"></span><span class="wv-path"></span></span></label>`
    + `<i class="gsep"></i>`
    + wvGb('save', 'web-save', 'Salva come nota', '', { cls: 'wv-save', text: 'Salva come nota', tipSolo: true })
    + wvGb('more', 'more', 'Altro', '', { pop: 'menu' })
    + `</div>`
    + `<div class="wv-ask" role="region" aria-label="Cambio di sito" tabindex="-1" hidden></div>`
    + `<div class="wv-frame">`
    + `<div class="wv-load" aria-hidden="true"></div>`
    + `<div class="wv-stage" tabindex="0" aria-busy="true"><div class="wv-page"></div></div>`
    + `<div class="pdv-state wv-state" hidden></div>`
    + `<span class="sr wv-sr" role="status" aria-live="polite"></span>`
    + `</div>`;
  const v = {
    el, w,
    bar: $('.wv-bar', el),
    addr: $('.wv-addr', el),
    input: $('.wv-in', el),
    showHost: $('.wv-host', el),
    showPath: $('.wv-path', el),
    ask: $('.wv-ask', el),
    stage: $('.wv-stage', el),
    page: $('.wv-page', el),
    state: $('.wv-state', el),
    sr: $('.wv-sr', el),
  };
  webWireView(v);
  return v;
}
function webWireView(v) {
  const { w, el, bar, input, ask, stage, state } = v;
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-wv]'); if (!b || b.disabled) return;
    const k = b.dataset.wv;
    if (k === 'back') webGoHist(w, -1);
    else if (k === 'fwd') webGoHist(w, 1);
    else if (k === 'reload') { if (w.status === 'loading') webStop(w); else webLoad(w, w.hist[w.at], false); }
    else if (k === 'save') webSave(w);
    else if (k === 'more') webMenu(w, b, e.detail === 0);
  });
  input.addEventListener('focus', () => {
    input.value = w.hist[w.at] || '';
    requestAnimationFrame(() => { if (document.activeElement === input) input.select(); });
  });
  input.addEventListener('blur', () => { input.value = w.hist[w.at] || ''; });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault(); e.stopPropagation();
      const res = webParse(input.value);
      if (!res.ok) { toast(esc(res.why)); return; }
      WEB.session.add(res.host);
      webNavigate(w, res.url);
      stage.focus({ preventScroll: true });
    } else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      input.value = w.hist[w.at] || '';
      stage.focus({ preventScroll: true });
    }
  });
  /* i clic sui link dentro la pagina finta */
  v.page.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]'); if (!a) return;
    e.preventDefault();
    const raw = a.getAttribute('href') || '';
    let url; try { url = new URL(raw, w.hist[w.at]).href; } catch { return; }
    const fromHost = webHost(w.hist[w.at]), toHost = webHost(url);
    if (toHost === fromHost || webIsAllowed(toHost)) { webNavigate(w, url); return; }
    webAskLeave(w, url);
  });
  /* i bottoni dei pannelli di errore/fermata */
  state.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-wv-do]'); if (!b) return;
    const k = b.dataset.wvDo;
    if (k === 'retry' || k === 'reload') webLoad(w, w.hist[w.at], false);
    else if (k === 'browser') webOpenBrowser(w.hist[w.at]);
    else if (k === 'back') webGoHist(w, -1);
  });
  /* la barra «la pagina vuole portarti su…» */
  ask.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-wv-ask]'); if (!b || !w.ask) return;
    const url = w.ask, host = webHost(url), k = b.dataset.wvAsk;
    webAskHide(w);
    if (k === 'approve') { webApproveHost(host, true); webNavigate(w, url); }
    else if (k === 'once') { WEB.session.add(host); webNavigate(w, url); }
    else stage.focus({ preventScroll: true });
  });
  ask.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); webAskHide(w); stage.focus({ preventScroll: true }); }
  });
  stage.addEventListener('scroll', () => { w.scroll[w.at] = stage.scrollTop; }, { passive: true });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && w.status === 'loading' && !e.target.closest('input, .wv-ask')) { e.preventDefault(); e.stopPropagation(); webStop(w); }
  });
}

/* ——— barra di cambio sito ——— */
function webAskLeave(w, url) {
  const host = webHost(url), ask = w.v.ask;
  w.ask = url;
  ask.innerHTML = `<div class="wv-ask-t">`
    + `<div class="wv-ask-h"><span>La pagina vuole portarti su <b>${esc(host)}</b></span><span class="wv-ask-url" title="${esc(url)}">${esc(url)}</span></div>`
    + `<span class="wv-ask-d">Se lo approvi, si apre qui e resta fra i siti approvati di questa macchina.</span>`
    + `</div>`
    + `<div class="wv-ask-a">`
    + `<button type="button" class="pbtn primary" data-wv-ask="approve">Apri e approva</button>`
    + `<button type="button" class="pbtn" data-wv-ask="once">Solo questa volta</button>`
    + `<button type="button" class="pbtn" data-wv-ask="stay">Resta qui</button>`
    + `</div>`;
  ask.hidden = false;
  enter(ask, -4);
  ask.focus({ preventScroll: true });
}
function webAskHide(w) {
  w.ask = null;
  w.v.ask.hidden = true;
  w.v.ask.replaceChildren();
}

/* ——— caricamento, stati, cronologia ——— */
function webNavigate(w, url) {
  webAskHide(w);
  w.scroll[w.at] = w.v.stage.scrollTop;
  if (w.hist[w.at] === url && w.status === 'ready') return;
  w.hist = w.hist.slice(0, w.at + 1);
  w.hist.push(url);
  w.at = w.hist.length - 1;
  delete w.scroll[w.at];
  N[w.id].url = url;
  webLoad(w, url, false);
}
function webGoHist(w, dir) {
  const next = w.at + dir;
  if (next < 0 || next >= w.hist.length) return false;
  webAskHide(w);
  w.scroll[w.at] = w.v.stage.scrollTop;
  w.at = next;
  N[w.id].url = w.hist[w.at];
  webLoad(w, w.hist[w.at], true);
  return true;
}
function webLoad(w, url, restoreScroll) {
  clearTimeout(w.timer);
  const host = webHost(url);
  w.status = 'loading'; w.why = ''; w._restore = !!restoreScroll;
  N[w.id].t = host; N[w.id].url = url;
  webPaint(w);
  drawHeads();
  if (FOCUS && FOCUS.active === w.id) drawStatus(false);
  if (WEB.hold) return;
  w.timer = setTimeout(() => webFinish(w), 420 * SLOW);
}
function webFinish(w) {
  if (!w || w.status !== 'loading') return;
  clearTimeout(w.timer); w.timer = 0;
  const url = w.hist[w.at], host = webHost(url), site = webSiteOf(url);
  if (!site) {
    w.status = 'missing'; w.why = url;
    N[w.id].t = host;
    w.v.sr.textContent = 'La pagina non si è aperta';
  } else if (site.fail) {
    w.status = 'failed'; w.why = site.fail;
    N[w.id].t = host;
    w.v.sr.textContent = 'La pagina non si è aperta';
  } else {
    w.status = 'ready'; w.why = ''; w.loadedOnce = true;
    w.v.page.innerHTML = site.html();
    N[w.id].t = site.title;
    w.v.sr.textContent = `Pagina caricata: ${site.title}`;
    const top = w._restore ? (w.scroll[w.at] || 0) : 0;
    requestAnimationFrame(() => {
      w.v.stage.scrollTop = top;
      if (w.pane) w.pane.bar.ask();
    });
  }
  webPaint(w);
  drawHeads();
  if (FOCUS && FOCUS.active === w.id) drawStatus(false);
}
function webStop(w) {
  if (w.status !== 'loading') return;
  clearTimeout(w.timer); w.timer = 0;
  w.status = 'stopped';
  w.v.sr.textContent = 'Caricamento fermato';
  webPaint(w);
}
function webPaint(w) {
  const v = w.v, url = w.hist[w.at] || '', host = webHost(url), path = webPath(url);
  v.el.dataset.state = w.status;
  v.stage.setAttribute('aria-busy', String(w.status === 'loading'));
  if (document.activeElement !== v.input) v.input.value = url;
  v.showHost.textContent = host;
  v.showPath.textContent = path;
  $('[data-wv="back"]', v.bar).disabled = w.at <= 0;
  $('[data-wv="fwd"]', v.bar).disabled = w.at >= w.hist.length - 1;
  const rel = $('[data-wv="reload"]', v.bar), load = w.status === 'loading';
  rel.innerHTML = ic(load ? 'stop' : 'rotate');
  rel.setAttribute('aria-label', load ? 'Ferma' : 'Ricarica');
  rel.dataset.tip = load ? 'Ferma|Esc' : 'Ricarica|F5';
  const site = w.status === 'ready' ? webSiteOf(url) : null;
  $('[data-wv="save"]', v.bar).disabled = !(site && site.clip);

  const box = v.state;
  if (w.status === 'ready') {
    box.hidden = true; box.replaceChildren();
  } else if (w.status === 'loading') {
    if (!w.loadedOnce) {
      box.hidden = false;
      box.innerHTML = `<span class="imv-wait-t"><i></i><span>${esc(host)}</span></span>`;
    } else {
      box.hidden = true; box.replaceChildren();
    }
  } else if (w.status === 'failed') {
    box.hidden = false;
    box.innerHTML = `<div class="pdv-fail imv-fail" data-kind="failed">${ic('warn', 22)}`
      + `<b>La pagina non si è aperta</b>`
      + `<p class="imv-why">${esc(w.why)}</p>`
      + `<div class="imv-acts"><button type="button" class="pbtn primary" data-wv-do="retry">${ic('rotate')}Riprova</button>`
      + `<button type="button" class="pbtn" data-wv-do="browser">${ic('open-with')}Apri nel browser</button></div></div>`;
  } else if (w.status === 'missing') {
    box.hidden = false;
    box.innerHTML = `<div class="pdv-fail imv-fail" data-kind="missing">${ic('globe', 22)}`
      + `<b>Nel simulatore questa pagina non c'è</b>`
      + `<p class="imv-why">Il simulatore non va in rete: mostra solo le pagine d'esempio.</p>`
      + `<span>${esc(url)}</span>`
      + `<div class="imv-acts">${w.at > 0 ? `<button type="button" class="pbtn primary" data-wv-do="back">${ic('arrow-left')}Torna indietro</button>` : ''}`
      + `<button type="button" class="pbtn${w.at > 0 ? '' : ' primary'}" data-wv-do="browser">${ic('open-with')}Apri nel browser</button></div></div>`;
  } else if (w.status === 'stopped') {
    box.hidden = false;
    box.innerHTML = `<div class="pdv-fail imv-fail" data-kind="stopped">${ic('stop', 22)}`
      + `<b>Caricamento fermato</b>`
      + `<p class="imv-why">${esc(host)}</p>`
      + `<div class="imv-acts"><button type="button" class="pbtn primary" data-wv-do="reload">${ic('rotate')}Ricarica</button></div></div>`;
  }
}

/* ——— il menu ⋯ del visore ——— */
function webOpenBrowser(url) {
  toast(`Aperta nel browser di sistema: ${esc(webHost(url))}.`, { log: false });
}
function webCopyText(text, msg) {
  try { navigator.clipboard?.writeText(text)?.catch?.(() => {}); } catch { /* in un contesto senza appunti resta l'avviso */ }
  toast(msg);
}
function webMenu(w, btn, kb) {
  const url = w.hist[w.at], host = webHost(url), title = N[w.id].t || host, saved = webIsSavedHost(host);
  openMenu(btn, () => [
    { t: 'Apri nel browser', i: 'open-with', run: () => webOpenBrowser(url) },
    { t: 'Copia l\'indirizzo', i: 'copy', run: () => webCopyText(url, 'Indirizzo copiato.') },
    { t: 'Copia come link Markdown', i: 'link', run: () => webCopyText(`[${title}](${url})`, `Copiato: <code>[${esc(title)}](${esc(url)})</code>`) },
    '-',
    saved
      ? { t: 'Dimentica questo sito', i: 'shield', run: () => { webApproveHost(host, false); toast(`Sito tolto da quelli approvati: <b>${esc(host)}</b>.`, { action: 'Annulla', run: () => webApproveHost(host, true), valid: () => !webIsSavedHost(host) }); } }
      : { t: 'Approva questo sito', i: 'shield', run: () => { webApproveHost(host, true); toast(`Sito approvato: <b>${esc(host)}</b>.`); } },
    { t: 'Siti approvati…', i: 'settings', run: () => { show('impostazioni'); requestAnimationFrame(() => setJump('viewer.hosts')); } },
  ], { label: 'Visore web', keyboard: kb, mark: true });
}

/* ——— salva come nota ——— */
function webEnsureDir(folder) {
  const parts = String(folder || '').split('/').map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return { path: [], dir: '', list: ROOT };
  let list = TREE;
  for (const seg of parts) {
    let found = list.find((x) => isDir(x) && x[0] === seg);
    if (!found) {
      found = [seg, 'folder', []];
      const idx = list.findIndex((x) => !isDir(x) || x[0].localeCompare(seg, 'it') > 0);
      if (idx < 0) list.push(found); else list.splice(idx, 0, found);
    }
    list = found[2];
  }
  return { path: parts, dir: parts[0], list };
}
function webFormatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const mesi = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  return `${d} ${mesi[(m || 1) - 1]} ${y}`;
}
function webSave(w) {
  const url = w.hist[w.at], host = webHost(url), site = webSiteOf(url);
  if (!site || !site.clip) return;
  if (!webIsSavedHost(host)) {
    dlgOpen({
      kind: 'web-save-approve', ask: true, title: 'Approvare il sito per salvarlo?', focus: '[data-dlg="ok"]',
      build: (d) => {
        d.box.insertAdjacentHTML('beforeend', `<form class="palette-form" novalidate>
          <div class="dlg-who"><i>${ic('globe', 18)}</i><span><b>${esc(host)}</b><small class="wv-dlg-url">${esc(url)}</small></span></div>
          <p class="palette-desc">Per salvare la pagina come nota, Fub chiede di nuovo il testo al sito fuori dal riquadro isolato: il sito entra fra quelli approvati di questa macchina.</p>
          ${dlgActs('Approva e salva')}
        </form>`);
        dlgBind(d, () => {
          webApproveHost(host, true);
          dlgClose(false, 'ok');
          webDoSave(w, url, site);
        });
      },
    });
    return;
  }
  webDoSave(w, url, site);
}
function webDoSave(w, url, site) {
  const host = webHost(url);
  const clipFolder = String(setGet('viewer.clip-folder') || '').trim();
  const defFolder = String(setGet('files.new-folder') || '').trim();
  const dest = webEnsureDir(clipFolder || defFolder);
  const cleanTitle = site.title.split(' — ')[0].trim();
  const id = `ritaglio-${++WEB.n}`;
  const blocks = [
    ...site.clip.map((b) => ({ ...b })),
    { t: 'p', h: `Fonte: <a class="lnk web-ext" href="${esc(url)}">${esc(host)}</a>, salvata il ${webFormatDate(TODAY)}.` },
  ];
  N[id] = {
    t: cleanTitle, e: '🌐', s: ['Da leggere', 'gray'], tags: ['ritagli'],
    path: dest.path, dir: dest.dir, h: cleanTitle, src: url, w: 180,
    hv: { blocks },
  };
  dest.list.push(id);
  for (let i = 1; i <= dest.path.length; i++) S.open[dirKey(dest.path.slice(0, i))] = true;
  renderSide(true);
  const rel = `${dest.path.length ? `${dest.path.join('/')}/` : ''}${cleanTitle}.md`;
  toast(`Pagina salvata in <b>${esc(rel)}</b>.`, { action: 'Apri', run: () => show(id) });
  return id;
}

/* ——— agganci al ciclo di vita del pannello (sheet.js, panes.js) ——— */
function webMount(p, id) {
  const w = WEBS[id]; if (!w) return document.createElement('div');
  w.pane = p; p.web = w.v;
  const top = w.scroll[w.at] || 0;
  requestAnimationFrame(() => {
    if (p.web === w.v && w.v.stage.isConnected) {
      w.v.stage.scrollTop = top;
      p.bar.ask();
    }
  });
  return w.v.el;
}
function webLeave(p) {
  if (!p || !p.web) return;
  const w = p.web.w;
  if (w && w.v.stage.isConnected) w.scroll[w.at] = w.v.stage.scrollTop;
  if (w && w.pane === p) w.pane = null;
  p.web = null;
}
function webClose(id) {
  const w = WEBS[id]; if (!w) return;
  clearTimeout(w.timer); w.timer = 0;
  if (w.status === 'loading') { w.status = 'stopped'; webPaint(w); }
}
const webHints = () => '<kbd>Ctrl L</kbd> indirizzo · <kbd>F5</kbd> ricarica · <kbd>Alt ←</kbd> indietro · la pagina non vede il vault';

/* ——— i tasti nel visore (chiamato da menus.js prima dei comandi della cornice) ——— */
function webKey(p, cmd, e) {
  const w = p && p.web && p.web.w; if (!w) return false;
  if (cmd === 'shell.web.address') {
    e.preventDefault(); e.stopPropagation();
    w.v.input.focus({ preventScroll: true });
    w.v.input.select();
    return true;
  }
  if (cmd === 'shell.web.reload' || cmd === 'shell.doc.present' || cmd === 'shell.doc.present.here') {
    e.preventDefault(); e.stopPropagation();
    webLoad(w, w.hist[w.at], false);
    return true;
  }
  if (cmd === 'shell.pane.back') {
    if (w.at > 0) { e.preventDefault(); e.stopPropagation(); webGoHist(w, -1); return true; }
    return false;
  }
  if (cmd === 'shell.pane.forward') {
    if (w.at < w.hist.length - 1) { e.preventDefault(); e.stopPropagation(); webGoHist(w, 1); return true; }
    return false;
  }
  if (cmd === 'shell.doc.search') {
    e.preventDefault(); e.stopPropagation();
    toast('Cercare nel testo di una pagina web arriverà più avanti.', { action: 'Apri nel browser', run: () => webOpenBrowser(w.hist[w.at]) });
    return true;
  }
  return false;
}

/* ——— i clic sui link web nelle note e sul segnaposto «Carica» ——— */
function webClickLink(e) {
  const a = e.target.closest && e.target.closest('a.web-ext[href^="https:"], a.ob-ext[href^="https:"]');
  if (!a || a.closest('.wv-page')) return;
  if (e.type === 'auxclick' && e.button !== 1) return;
  e.preventDefault(); e.stopPropagation();
  const url = a.getAttribute('href'), host = webHost(url);
  const forceViewer = e.altKey || e.ctrlKey || e.metaKey || e.button === 1;
  if (forceViewer || setGet('viewer.links')) {
    webOpen(url);
  } else {
    toast(`Si apre nel browser di sistema: ${esc(host)}.`, { action: 'Apri nel visore', run: () => webOpen(url) });
  }
}
window.addEventListener('click', webClickLink, true);
window.addEventListener('auxclick', webClickLink, true);

document.addEventListener('click', (e) => {
  const btn = e.target.closest && e.target.closest('.web-embed-load');
  if (!btn || btn.disabled) return;
  const wrap = btn.closest('.web-embed'); if (!wrap) return;
  e.preventDefault(); e.stopPropagation();
  const url = wrap.dataset.webEmbedUrl;
  if (webIsAllowed(webHost(url))) { webOpen(url); return; }
  webEmbedPaint(wrap, 'pending');
  webOpen(url, {
    onAllow: () => { WEB.refused.delete(url); webEmbedPaint(wrap, 'rest'); },
    onRefuse: () => { WEB.refused.add(url); webEmbedPaint(wrap, 'refused'); },
  });
});

/* ——— API per le scene del banco ——— */
function webApi() {
  return {
    open: (url, o) => webOpen(url, o),
    approve: (host, on = true) => webApproveHost(host, on),
    hold: (x = true) => { WEB.hold = !!x; },
    finish: (id) => {
      const list = id ? [WEBS[id]] : Object.values(WEBS);
      for (const w of list) if (w && w.status === 'loading') webFinish(w);
    },
    state: (id) => {
      const w = id ? WEBS[id] : (FOCUS && FOCUS.web && FOCUS.web.w);
      if (!w) return null;
      return {
        id: w.id, status: w.status, url: w.hist[w.at], at: w.at, hist: w.hist.slice(),
        title: N[w.id]?.t, ask: w.ask, scroll: Math.round(w.v.stage.scrollTop),
        approved: webApprovedHosts(), session: [...WEB.session],
      };
    },
    ask: () => webAsk(),
    leave: (url) => { const w = FOCUS && FOCUS.web && FOCUS.web.w; if (w) webAskLeave(w, url); },
    save: () => { const w = FOCUS && FOCUS.web && FOCUS.web.w; if (w) webSave(w); },
    reset: () => {
      WEB.hold = false; WEB.session.clear(); WEB.refused.clear();
      setPut('viewer.links', false); setPut('viewer.where', 'beside'); setPut('viewer.hosts', []); setPut('viewer.clip-folder', 'Ritagli');
      for (const id of Object.keys(WEBS)) { clearTimeout(WEBS[id].timer); if (BUF.includes(id)) closeBuf(id); delete WEBS[id]; delete N[id]; }
      while (PANES.length > 1) closePane(PANES[PANES.length - 1]);
      for (const el of $$('.web-embed')) webEmbedPaint(el, 'rest');
    },
  };
}
