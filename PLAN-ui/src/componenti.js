/* ——— v49: la pagina dei componenti (Impostazioni › Componenti) ———
   Le differenze dall'app, ognuna col suo perché:
   · Dove sta nell'app: panels/components-page.ts, component-profiles.ts, editors/core/component-surfaces.ts,
     theme/scrittoio/skin/settings.css:1625-2083, più i vecchi blocchi accodati in panels/settings.ts:3195-3500.
   · I blocchi sotto la pagina («Aggiungi componenti», «Catalogo verificato», «Permessi dei componenti inclusi»,
     «Installati su questa macchina») nell'app erano ancora costruiti col vecchio stile grezzo di settings.ts. Qui
     diventano una sezione unica e ordinata («Su questa macchina») con la stessa mano delle schede sopra, e «Permessi
     dei componenti inclusi» sta in un riquadro apribile pulito invece di allungare la pagina.
   · Il catalogo è rappresentativo dei 7 gruppi veri (Scrivere, Leggere, Pensare, Disegnare, Ufficio, Altro, Di
     supporto) e dei 6 profili reali (Solo note, Solo PDF, Studio consigliato, Grafica, Fotografia, Tutto), con le
     dipendenze reali (accensione automatica, conferma allo spegnimento di ciò che serve ad altri, orfani in attesa
     con barra sticky «Tienilo / Togli») e l'anteprima viva «Fub con questi componenti».
   · Le impostazioni dei singoli componenti (come Template e giornaliere) si aprono in linea dal pulsante «Impostazioni»
     sulla loro riga, così non si perde la vecchia funzionalità del simulatore. */

const CP_PROFILES = [
  { id: 'solo-note', name: 'Solo note', ids: ['note', 'ricerca', 'template', 'correttore'] },
  { id: 'solo-pdf', name: 'Solo PDF', later: 'PDF completo (PdfCraft)', ids: ['note', 'pdf'] },
  { id: 'studio', name: 'Studio', rec: true, ids: ['note', 'ricerca', 'template', 'correttore', 'pdf', 'grafo', 'lavagna', 'scrivania', 'disegni', 'obsidian'] },
  { id: 'grafica', name: 'Grafica', later: 'PhotoCraft', ids: ['note', 'disegni'] },
  { id: 'fotografia', name: 'Fotografia', later: 'LightCraft e PhotoCraft', ids: ['note'] },
  { id: 'tutto', name: 'Tutto', ids: ['note', 'ricerca', 'template', 'correttore', 'pdf', 'grafo', 'lavagna', 'scrivania', 'disegni', 'docx', 'xlsx', 'obsidian'] },
];

const CP_GROUPS = [
  ['scrivere', 'Scrivere'],
  ['leggere', 'Leggere'],
  ['pensare', 'Pensare'],
  ['disegnare', 'Disegnare'],
  ['ufficio', 'Ufficio'],
  ['altro', 'Altro'],
  ['supporto', 'Di supporto'],
];

const CP_ITEMS = [
  { id: 'note', g: 'scrivere', t: 'Note Markdown', ico: 'note', d: 'Scrivere, organizzare e cercare note in Markdown puro sul disco.', core: true, req: [], newMenu: [['Nota', 'note']], exts: [['.md', 'Note']] },
  { id: 'template', g: 'scrivere', t: 'Template e giornaliere', ico: 'calendar', d: 'La nota del giorno, i modelli e le note dal nome unico.', req: [], newMenu: [['Nota di oggi', 'calendar']] },
  { id: 'correttore', g: 'scrivere', t: 'Correttore ortografico', ico: 'check', d: 'Segna gli errori di battitura mentre scrivi, con i dizionari locali.', req: [] },
  { id: 'pdf', g: 'leggere', t: 'PDF e annotazioni', ico: 'pdf', d: 'Apre i PDF, salva segni e foglietti, esporta le note in PDF.', req: ['sup-pdf'], newMenu: [], exts: [['.pdf', 'PDF']] },
  { id: 'grafo', g: 'pensare', t: 'Grafo dei collegamenti', ico: 'graph', d: 'La mappa delle note e dei legami, con la strada più corta.', req: ['sup-index'] },
  { id: 'lavagna', g: 'pensare', t: 'Lavagna', ico: 'grid', d: 'Schede e collegamenti liberi su tela (JSON Canvas).', req: ['sup-canvas'], newMenu: [['Lavagna', 'grid']], exts: [['.canvas', 'Lavagna']] },
  { id: 'scrivania', g: 'pensare', t: 'Scrivania', ico: 'desk', d: 'La pagina iniziale a riquadri con note, agenda e compiti.', req: ['sup-index'] },
  { id: 'disegni', g: 'disegnare', t: 'Disegno vettoriale (SVG)', ico: 'layers', d: 'Apre, modifica e disegna file SVG con livelli e curve.', req: ['sup-canvas'], newMenu: [['Disegno SVG', 'layers']], exts: [['.svg', 'Disegno']] },
  { id: 'docx', g: 'ufficio', t: 'Documenti Word', ico: 'f-docx', d: 'Apre e scrive documenti .docx e .odt sulle loro pagine, con revisioni e commenti.', req: ['sup-ooxml'], newMenu: [['Documento', 'f-docx']], exts: [['.docx .odt .rtf', 'Documenti']] },
  { id: 'xlsx', g: 'ufficio', t: 'Fogli di calcolo', ico: 'f-xlsx', d: 'Tabelle con formule, filtri, grafici e formato delle celle.', req: ['sup-ooxml'], newMenu: [['Foglio di calcolo', 'f-xlsx']], exts: [['.xlsx', 'Fogli']] },
  { id: 'ricerca', g: 'altro', t: 'Ricerca veloce', ico: 'search', d: 'Trova note, titoli, etichette e proprietà in tutto il vault.', req: ['sup-index'] },
  { id: 'obsidian', g: 'altro', t: 'Compatibilità Obsidian', ico: 'owl', d: 'Legge Base, Tasks, Dataview, Templater, bacheche e disegni Excalidraw.', req: ['sup-index'] },
  /* gruppo Di supporto: si aggiungono e si tolgono da soli */
  { id: 'sup-index', g: 'supporto', t: 'Indice dei collegamenti', ico: 'route', d: 'Tiene aggiornati collegamenti, tag e ricerche in memoria.', req: [] },
  { id: 'sup-pdf', g: 'supporto', t: 'Motore PDF locale', ico: 'pdf', d: 'Disegna le pagine PDF a tessere e ne estrae il testo.', req: [] },
  { id: 'sup-canvas', g: 'supporto', t: 'Motore tela 2D', ico: 'shapes', d: 'Gestisce camera, agganci e tratto condivisi da Lavagna e Disegno.', req: [] },
  { id: 'sup-ooxml', g: 'supporto', t: 'Codec documenti e fogli', ico: 'page', d: 'Legge e scrive i formati OOXML e OpenDocument sul disco.', req: [] },
];
const CP_BY_ID = Object.fromEntries(CP_ITEMS.map((c) => [c.id, c]));

const CP = {
  on: new Set(),
  auto: new Set(),       /* accesi perché richiesti da un altro componente */
  orphans: new Set(),    /* componenti di supporto in attesa: «Non serve più» */
  supportOpen: false,
  q: '',
  notice: null,          /* { msg, error } */
  openOpts: null,        /* id del componente di cui si vedono le impostazioni */
  installed: [
    { id: 'live', t: 'Fub Live', ico: 'wave', ver: 'v1.4', by: 'Fub', trust: 'core', trustLabel: 'Parte di Fub', d: 'Scrive sul tablet e aggiorna la nota sul PC in tempo reale.' },
    { id: 'meteo', t: 'Meteo nella giornaliera', ico: 'cloud', ver: 'v0.3.1', by: 'Elia Conti', trust: 'community', trustLabel: 'Della comunità', d: 'Aggiunge il tempo del giorno in cima alla nota giornaliera.' },
  ],
};

function cpSeed(profileId = 'studio') {
  CP.on.clear(); CP.auto.clear(); CP.orphans.clear();
  CP.supportOpen = false; CP.q = ''; CP.notice = null; CP.openOpts = null;
  const prof = CP_PROFILES.find((p) => p.id === profileId) || CP_PROFILES[2];
  for (const id of prof.ids) CP.on.add(id);
  for (const c of CP_ITEMS) if (c.core) CP.on.add(c.id);
  cpSyncDeps(true);
}
cpSeed('studio');

function cpRequirers(supId) {
  return CP_ITEMS.filter((c) => CP.on.has(c.id) && c.req.includes(supId));
}
function cpSyncDeps(quiet) {
  const added = [];
  for (const c of CP_ITEMS) {
    if (!CP.on.has(c.id)) continue;
    for (const r of c.req) {
      if (!CP.on.has(r)) { CP.on.add(r); CP.auto.add(r); added.push(r); }
      CP.orphans.delete(r);
    }
  }
  for (const c of CP_ITEMS) {
    if (c.g !== 'supporto' || !CP.on.has(c.id)) continue;
    if (CP.auto.has(c.id) && cpRequirers(c.id).length === 0) CP.orphans.add(c.id);
  }
  if (!quiet && added.length) CP.supportOpen = true;
  if (!quiet && CP.orphans.size) CP.supportOpen = true;
  /* tiene allineato SET_ON per le vecchie ricerche */
  for (const k of Object.keys(SET_ON)) if (CP_BY_ID[k]) SET_ON[k] = CP.on.has(k);
  return added;
}
function cpActiveProfile() {
  const userOn = CP_ITEMS.filter((c) => c.g !== 'supporto' && CP.on.has(c.id)).map((c) => c.id).sort().join(',');
  for (const p of CP_PROFILES) {
    if (p.later) continue;
    if ([...p.ids].sort().join(',') === userOn) return p.id;
  }
  return null;
}

function cpToggle(id) {
  const c = CP_BY_ID[id]; if (!c || c.core) return;
  if (!CP.on.has(id)) {
    CP.on.add(id); CP.auto.delete(id); CP.orphans.delete(id);
    const added = cpSyncDeps(false);
    CP.notice = added.length
      ? { msg: `${added.length === 1 ? 'Attivato' : 'Attivati'} anche ${added.map((x) => `«${CP_BY_ID[x].t}»`).join(', ')}: «${c.t}» non funziona senza.` }
      : null;
    cpRefresh();
    return;
  }
  /* spegnimento: controlla se qualcuno lo richiede */
  const users = cpRequirers(id);
  if (users.length) {
    const names = users.map((u) => `«${u.t}»`).join(', ');
    const tot = users.length + 1;
    dlgOpen({
      kind: 'cp-off', ask: true, title: `Spegnere «${c.t}»?`, focus: '[data-dlg="cancel"]',
      build: (d) => {
        d.box.insertAdjacentHTML('beforeend', `<form class="palette-form" novalidate>
          <p class="palette-desc">Serve a ${esc(names)}. Senza, non possono funzionare: si spengono anche loro. I file restano dove sono. Riaccendendo, torna tutto com'era.</p>
          ${dlgActs(`Spegni ${tot} componenti`, { danger: true })}
        </form>`);
        dlgBind(d, () => {
          CP.on.delete(id); CP.auto.delete(id); CP.orphans.delete(id);
          for (const u of users) { CP.on.delete(u.id); CP.auto.delete(u.id); }
          cpSyncDeps(false);
          CP.notice = { msg: `Spenti «${c.t}» e ${names}.` };
          dlgClose(false, 'ok');
          cpRefresh();
        });
      },
    });
    return;
  }
  CP.on.delete(id); CP.auto.delete(id); CP.orphans.delete(id);
  cpSyncDeps(false);
  CP.notice = null;
  cpRefresh();
}

function cpPickProfile(pid) {
  const p = CP_PROFILES.find((x) => x.id === pid); if (!p) return;
  if (p.later) {
    CP.notice = { msg: `«${p.name}» arriva più avanti: serve ${p.later}.` };
    cpRefresh();
    return;
  }
  const next = new Set(p.ids);
  for (const c of CP_ITEMS) if (c.core) next.add(c.id);
  const off = CP_ITEMS.filter((c) => c.g !== 'supporto' && CP.on.has(c.id) && !next.has(c.id));
  const apply = () => {
    CP.on.clear(); CP.auto.clear(); CP.orphans.clear();
    for (const id of next) CP.on.add(id);
    cpSyncDeps(true);
    CP.notice = { msg: `Profilo «${p.name}» applicato.` };
    cpRefresh();
  };
  if (off.length) {
    dlgOpen({
      kind: 'cp-profile', ask: true, title: `Passare a «${p.name}»?`, focus: '[data-dlg="ok"]',
      build: (d) => {
        d.box.insertAdjacentHTML('beforeend', `<form class="palette-form" novalidate>
          <p class="palette-desc">Si spengono: ${esc(off.map((x) => x.t).join(', '))}. I file restano dove sono. Riaccendendo, torna tutto com'era.</p>
          ${dlgActs(`Passa a ${p.name}`)}
        </form>`);
        dlgBind(d, () => { dlgClose(false, 'ok'); apply(); });
      },
    });
    return;
  }
  apply();
}

function cpReqLabel(reqs) {
  if (!reqs.length) return '';
  if (reqs.length <= 2) return `Serve a ${reqs.map((r) => r.t).join(' e ')}`;
  return `Serve a ${reqs[0].t} e altri ${reqs.length - 1}`;
}

/* ——— HTML della pagina Componenti ——— */
function cpRowHTML(c, q) {
  const on = CP.on.has(c.id), orphan = CP.orphans.has(c.id), auto = CP.auto.has(c.id);
  const reqs = on && c.g === 'supporto' ? cpRequirers(c.id) : [];
  const hay = setNorm(`${c.t} ${c.d} ${c.id}`);
  const hid = q && !hay.includes(q);
  const legacy = SET_COMPS.find((x) => x.id === c.id);
  const hasOpts = legacy && legacy.items && legacy.items.length > 0;
  const open = hasOpts && CP.openOpts === c.id;
  return `<li class="components-row components-row--${on ? 'on' : 'off'}${orphan ? ' components-row--orphan' : ''}" data-component="${esc(c.id)}"${hid ? ' hidden' : ''}>`
    + `<span class="components-icon" aria-hidden="true">${ic(c.ico, 17)}</span>`
    + `<div class="components-text">`
    + `<div class="components-name">`
    + (c.core ? `<span>${esc(c.t)}</span>` : `<label for="cp-sw-${esc(c.id)}">${esc(c.t)}</label>`)
    + (reqs.length ? `<span class="components-tag components-tag--why">${esc(cpReqLabel(reqs))}</span>` : '')
    + (orphan ? `<span class="components-tag components-tag--orphan">Non serve più</span>` : '')
    + `</div>`
    + `<div class="components-desc" id="cp-desc-${esc(c.id)}">${esc(c.d)}</div>`
    + (hasOpts && on ? `<button type="button" class="cp-gear" data-cp-opts="${esc(c.id)}" aria-expanded="${open}">${ic('settings', 13)}${legacy.items.length === 1 ? '1 impostazione' : `${legacy.items.length} impostazioni`}${ic(open ? 'caret-up' : 'caret-down', 12)}</button>` : '')
    + `</div>`
    + (c.core
      ? `<span class="components-always">sempre acceso</span>`
      : `<button type="button" id="cp-sw-${esc(c.id)}" class="tog set-sw${auto ? ' components-switch--auto' : ''}" role="switch" aria-checked="${on}" aria-describedby="cp-desc-${esc(c.id)}" data-cp-tog="${esc(c.id)}"><i></i></button>`)
    + (open ? `<div class="components-row-opts"><div class="set-items">${legacy.items.map((it) => setItemHTML(it)).join('')}</div></div>` : '')
    + `</li>`;
}

function cpPageHTML() {
  const q = setNorm(CP.q.trim()), activeProf = cpActiveProfile();
  const supActive = CP_ITEMS.filter((c) => c.g === 'supporto' && CP.on.has(c.id)).length;
  const supShow = CP.supportOpen || !!q || CP.orphans.size > 0;
  let visibleRows = 0;
  const groupsHTML = CP_GROUPS.map(([gid, gtitle]) => {
    const list = CP_ITEMS.filter((c) => c.g === gid);
    const vis = list.filter((c) => !q || setNorm(`${c.t} ${c.d} ${c.id}`).includes(q));
    visibleRows += vis.length;
    const isSup = gid === 'supporto';
    return `<section class="components-group" data-group="${gid}"${isSup ? ' data-support="true"' : ''} aria-labelledby="cp-g-${gid}"${q && !vis.length ? ' hidden' : ''}>`
      + `<div class="components-group-head">`
      + `<h4 class="components-group-title" id="cp-g-${gid}">${esc(gtitle)}</h4>`
      + (isSup ? `<span class="components-group-sub">· si aggiungono e si tolgono da soli · ${supActive} ${supActive === 1 ? 'attivo' : 'attivi'}</span>`
        + `<button type="button" class="components-group-toggle" data-cp-sup aria-expanded="${supShow}" aria-controls="cp-rows-${gid}">${supShow ? 'Nascondi' : 'Mostra'}</button>` : '')
      + `</div>`
      + `<ul class="components-rows" id="cp-rows-${gid}"${isSup && !supShow ? ' hidden' : ''}>${list.map((c) => cpRowHTML(c, q)).join('')}</ul>`
      + `</section>`;
  }).join('');

  /* riquadro laterale: Fub con questi componenti */
  const newItems = CP_ITEMS.filter((c) => CP.on.has(c.id) && c.newMenu).flatMap((c) => c.newMenu);
  const extItems = CP_ITEMS.filter((c) => c.exts).flatMap((c) => c.exts.map(([ext, label]) => [ext, label, CP.on.has(c.id)]));
  const onCount = CP_ITEMS.filter((c) => CP.on.has(c.id)).length;
  const offCount = CP_ITEMS.length - onCount;

  /* barra sticky avvisi e orfani */
  const orphans = [...CP.orphans].map((id) => CP_BY_ID[id]).filter(Boolean);
  const hasNotice = !!CP.notice || orphans.length > 0;
  const noticeHTML = `<div class="components-notice"${hasNotice ? '' : ' hidden'}>`
    + (CP.notice ? `<div class="components-notice-line${CP.notice.error ? ' components-notice-line--error' : ''}"><p class="components-notice-msg" role="${CP.notice.error ? 'alert' : 'status'}">${esc(CP.notice.msg)}</p><button type="button" class="pbtn" data-cp-notice="ok">Va bene</button></div>` : '')
    + (orphans.length ? `<div class="components-notice-line components-notice-line--orphans"><p class="components-notice-msg" role="status">Non serve più a nessun componente: ${esc(orphans.map((o) => o.t).join(', '))}.</p><button type="button" class="pbtn" data-cp-notice="keep">${orphans.length === 1 ? 'Tienilo' : 'Tienili'}</button><button type="button" class="pbtn primary" data-cp-notice="drop">Togli</button></div>` : '')
    + `</div>`;

  /* blocco ripulito «Su questa macchina» */
  const extraHTML = `<section class="cp-extra" aria-label="Componenti aggiuntivi su questa macchina">`
    + `<div class="cp-extra-head"><div><h3>Su questa macchina</h3><p class="set-sd">Componenti aggiuntivi installati fuori dal nucleo, con i loro permessi e il consenso.</p></div>`
    + `<div class="set-acts"><button type="button" class="pbtn" data-set-say="Nel simulatore non si installa nulla: ci sono i componenti di serie e i due d'esempio.">${ic('box-add', 14)}Installa da file…</button></div></div>`
    + `<div class="cp-extra-list">${CP.installed.map((x) => {
      const consent = SET_CONSENT[x.id] || 'Da decidere';
      return `<div class="cp-inst" data-cp-inst="${esc(x.id)}"><div class="cp-inst-top"><span class="components-icon">${ic(x.ico, 17)}</span><div class="cp-inst-info"><b>${esc(x.t)}</b><div class="cp-inst-meta"><span class="cp-badge is-${x.trust}">${esc(x.trustLabel)}</span><span>${esc(x.ver)} · ${esc(x.by)}</span></div><span class="components-desc">${esc(x.d)}</span></div></div>`
        + `<div class="cp-inst-foot"><span>Consenso: <b>${esc(consent)}</b></span><span class="grow"></span>`
        + `<button type="button" class="pbtn" data-cp-consent="${esc(x.id)}">${consent === 'Concesso' ? 'Permessi…' : 'Decidi…'}</button></div></div>`;
    }).join('')}</div>`
    + `<details class="cp-details"><summary>Permessi dei componenti inclusi</summary><ul>`
    + `<li><b>PDF e annotazioni</b>: legge e scrive i file PDF e le annotazioni del vault. Nessun accesso alla rete.</li>`
    + `<li><b>Documenti Word e Fogli di calcolo</b>: leggono e scrivono solo i documenti aperti nel vault.</li>`
    + `<li><b>Compatibilità Obsidian</b>: legge configurazioni e note del vault; gli script restano regolati in Impostazioni › Script.</li>`
    + `</ul></details></section>`;

  return `<div class="cp-wrap"><section class="components-page" aria-label="Componenti">`
    + `<div class="components-main">`
    + `<div class="components-head"><label class="components-find-wrap">${ic('search', 14)}<input type="search" class="components-find" value="${esc(CP.q)}" placeholder="Cerca un componente" aria-label="Cerca un componente"><button type="button" class="components-find-clear" data-cp-clear aria-label="Pulisci la ricerca"${CP.q ? '' : ' hidden'}>${ic('close', 12)}</button></label></div>`
    + `<div class="components-profiles" role="group" aria-labelledby="cp-prof-l"><span class="components-profiles-label" id="cp-prof-l">Profilo</span>`
    + CP_PROFILES.map((p) => `<button type="button" class="components-profile${p.later ? ' components-profile--later' : ''}" data-cp-prof="${p.id}" aria-pressed="${activeProf === p.id}"${p.later ? ' aria-disabled="true"' : ''}><span>${esc(p.name)}</span>${p.rec ? '<span class="components-profile-rec">consigliato</span>' : ''}${p.later ? '<span class="components-profile-later">più avanti</span>' : ''}</button>`).join('')
    + (activeProf === null ? '<span class="components-custom">personalizzato</span>' : '')
    + `</div>`
    + `<div class="components-list">${groupsHTML}</div>`
    + `<p class="components-empty"${visibleRows ? ' hidden' : ''}>Nessun componente con queste parole.</p>`
    + noticeHTML
    + `</div>`
    + `<aside class="components-preview" aria-labelledby="cp-prev-t">`
    + `<h4 class="components-preview-title" id="cp-prev-t">Fub con questi componenti</h4>`
    + `<section class="components-preview-section"><h5 class="components-preview-head">Il menu «Nuovo»</h5><ul class="components-new">${newItems.map(([t, i]) => `<li class="components-new-item"><span class="components-new-icon" aria-hidden="true">${ic(i, 14)}</span><span>${esc(t)}</span></li>`).join('')}</ul></section>`
    + `<section class="components-preview-section"><h5 class="components-preview-head">Che cosa si apre dentro Fub</h5><ul class="components-opens">${extItems.map(([ext, lbl, ok]) => `<li class="components-opens-item"><code class="components-opens-ext">${esc(ext)}</code><span class="${ok ? 'components-opens-in' : 'components-opens-out'}">${ok ? `in «${esc(lbl)}»` : 'solo come file'}</span></li>`).join('')}</ul></section>`
    + `<section class="components-preview-section"><h5 class="components-preview-head">Che cosa pesa</h5><p class="components-weight"><b class="components-weight-count">${onCount}</b><span>componenti attivi, ${supActive} di supporto</span></p><p class="components-weight"><b class="components-weight-count">${offCount}</b><span>spenti: Fub non li avvia e non ne carica il codice</span></p><p class="components-weight-note">Un editor acceso carica il suo codice solo quando apri un suo file.</p></section>`
    + `</aside>`
    + extraHTML
    + `</section></div>`;
}

function cpRefresh() {
  if (!settingsRoot) return;
  const host = $('.cp-wrap', settingsRoot);
  if (!host) return;
  const focus = document.activeElement;
  const wasFind = focus && focus.classList.contains('components-find');
  const pos = wasFind ? focus.selectionStart : 0;
  const tmp = document.createElement('div');
  tmp.innerHTML = cpPageHTML();
  const next = tmp.firstElementChild;
  host.replaceWith(next);
  if (wasFind) {
    const inp = $('.components-find', next);
    if (inp) { inp.focus({ preventScroll: true }); inp.setSelectionRange(pos, pos); }
  }
}

/* ascoltatori delegati sulla pagina dei componenti */
document.addEventListener('click', (e) => {
  if (!settingsRoot || !settingsRoot.contains(e.target)) return;
  let b;
  if ((b = e.target.closest('[data-cp-tog]'))) { cpToggle(b.dataset.cpTog); return; }
  if ((b = e.target.closest('[data-cp-prof]'))) { cpPickProfile(b.dataset.cpProf); return; }
  if ((b = e.target.closest('[data-cp-sup]'))) { CP.supportOpen = !CP.supportOpen; cpRefresh(); return; }
  if ((b = e.target.closest('[data-cp-clear]'))) { CP.q = ''; cpRefresh(); $('.components-find', settingsRoot)?.focus(); return; }
  if ((b = e.target.closest('[data-cp-opts]'))) { CP.openOpts = CP.openOpts === b.dataset.cpOpts ? null : b.dataset.cpOpts; cpRefresh(); return; }
  if ((b = e.target.closest('[data-cp-consent]'))) {
    const id = b.dataset.cpConsent;
    dlgConsent(id, () => { SET_CONSENT[id] = 'Concesso'; cpRefresh(); });
    return;
  }
  if ((b = e.target.closest('[data-cp-notice]'))) {
    const k = b.dataset.cpNotice;
    if (k === 'ok') CP.notice = null;
    else if (k === 'keep') { for (const id of CP.orphans) CP.auto.delete(id); CP.orphans.clear(); CP.notice = null; }
    else if (k === 'drop') { for (const id of CP.orphans) { CP.on.delete(id); CP.auto.delete(id); } CP.orphans.clear(); CP.notice = null; }
    cpRefresh();
  }
});
document.addEventListener('input', (e) => {
  if (!settingsRoot || !e.target.classList?.contains('components-find')) return;
  CP.q = e.target.value;
  cpRefresh();
});

function cpApi() {
  return {
    profile: (id) => cpPickProfile(id),
    toggle: (id) => cpToggle(id),
    search: (q) => { CP.q = q; cpRefresh(); },
    support: (on) => { CP.supportOpen = !!on; cpRefresh(); },
    reset: () => { cpSeed('studio'); cpRefresh(); },
    state: () => ({
      profile: cpActiveProfile(),
      on: [...CP.on].sort(),
      auto: [...CP.auto].sort(),
      orphans: [...CP.orphans].sort(),
      supportOpen: CP.supportOpen,
      notice: CP.notice ? CP.notice.msg : null,
    }),
  };
}
