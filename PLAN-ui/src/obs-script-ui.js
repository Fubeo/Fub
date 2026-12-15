/* ——— v25: gli script, la parte che si tocca: i pulsanti delle schede, Impostazioni › Script, il registro ——— */

/* il gradino di adesso, detto per esteso (sopra le voci di Impostazioni › Script) */
const SC_LVTEXT = {
  off: 'Il codice resta nelle note, così com\'è: i blocchi DataviewJS mostrano una scheda, i modelli che ne hanno bisogno lasciano i pezzi di codice com\'erano, i comandi non partono.',
  vault: 'Leggono e cambiano le note di questo vault, nient\'altro: niente internet, niente file fuori dal vault, niente programmi. Ciò che uno script cambia si annulla con un clic.',
  net: 'Come «Solo il vault», e in più leggono pagine e dati dai siti. Ciò che uno script manda a un sito, il sito lo vede: il registro qui sotto dice quali siti.',
  all: 'Gli script possono avviare programmi e leggere o cambiare file in tutto il computer. Un programma avviato non sta nella scatola: può fare ciò che puoi fare tu. Scegli questo gradino solo per vault di cui ti fidi.',
};
function scLvHTML() {
  const lv = scLevel();
  return `<div class="sc-lvbox${lv === 'all' ? ' is-all' : ''}" id="sc-lvbox" role="status">${ic(lv === 'all' ? 'warn' : 'lock', 15)}<div><b>Adesso: ${SC_LVNAME[lv]}</b><p>${esc(SC_LVTEXT[lv])}</p></div></div>`;
}

/* il registro: quando, quale script, che cosa ha cambiato, dove è andato, che cosa ha avviato */
const SC_KIND = { dv: 'DataviewJS', inline: 'DataviewJS in riga', tpl: 'Modello', cmd: 'Comando' };
function scLogRow(e) {
  const bits = [];
  if (e.notes.length) bits.push(`<span class="sc-lg-k">note</span>${e.notes.map((t) => esc(t)).join(', ')}`);
  if (e.outside.length) bits.push(`<span class="sc-lg-k">fuori dal vault</span><code>${e.outside.map(esc).join('</code>, <code>')}</code> <i class="sc-lg-no">non si annulla</i>`);
  if (e.sites.length) bits.push(`<span class="sc-lg-k">internet</span>${e.sites.map((u) => `<code>${esc(u.replace(/^https?:\/\//, '').split(/[/?#]/)[0])}</code>`).join(', ')}`);
  if (e.progs.length) bits.push(`<span class="sc-lg-k">programmi</span>${e.progs.map((p) => `<code>${esc(p)}</code>`).join(', ')}`);
  if (e.fs.length) bits.push(`<span class="sc-lg-k">file</span>${e.fs.map((p) => esc(p)).join('; ')}`);
  if (!e.ok) bits.push(`<span class="sc-lg-k is-bad">si è fermato</span>${esc(e.msg)}`);
  /* l'etichetta a sinistra, il resto in una colonna sua: se va a capo resta allineato */
  const row = (b) => { const k = b.indexOf('</span>') + 7; return `<div class="sc-lg-l">${b.slice(0, k)}<span class="sc-lg-v">${b.slice(k)}</span></div>`; };
  return `<li class="sc-lg${e.ok ? '' : ' is-bad'}${e.undone ? ' is-undone' : ''}"><span class="sc-lg-at">${e.at}</span><div class="sc-lg-b"><div class="sc-lg-h"><b>${esc(e.who)}</b><span>${SC_KIND[e.kind] || ''}${e.undone ? ' · annullato' : ''}</span></div>${bits.map(row).join('')}</div></li>`;
}
function scLogHTML() {
  return `<section class="set-sec" id="sc-log"><h3>Registro</h3><p class="set-sd">Gli script che hanno cambiato qualcosa, usato internet o avviato un programma, e quelli che si sono fermati con un errore. Quelli che mostrano soltanto qualcosa non finiscono qui.</p>${SC.log.length ? `<ol class="sc-log">${SC.log.map(scLogRow).join('')}</ol>` : '<p class="sc-log-none">Ancora niente.</p>'}</section>`;
}

/* le voci di Impostazioni › Script: si butta via ciò che era calcolato e le note aperte si ridisegnano */
SET_FX['script.level'] = () => { SC.asked = true; SC.cache.clear(); const b = $('#sc-lvbox'); if (b) b.outerHTML = scLvHTML(); obRefresh(); };
SET_FX['script.dv-force'] = () => { SC.cache.clear(); obRefresh(); };
OB_FOCUS_ATTRS.push('data-sc-again', 'data-sc-run', 'data-sc-show', 'data-sc-allow', 'data-sc-on', 'data-sc-force', 'data-sc-goset');

/* «Esegui di nuovo»: il risultato di prima resta in vista finché arriva il nuovo */
function scAgain(key) { const c = SC.cache.get(key); if (c) c.stale = true; obRefresh(); }

document.addEventListener('click', (e) => {
  const t = e.target; let el;
  if (!t.closest) return;
  if ((el = t.closest('[data-sc-allow]'))) { scSetAllowed(el.dataset.scAllow === 'yes'); return; }
  if ((el = t.closest('[data-sc-on]'))) { setPut('script.level', 'vault'); return; }
  if ((el = t.closest('[data-sc-force]'))) {
    setPut('script.dv-force', true);
    toast('DataviewJS acceso in Fub: le impostazioni di Dataview restano come sono.', { action: 'Impostazioni', run: () => { show('impostazioni'); requestAnimationFrame(() => setJump('script.dv-force')); } });
    return;
  }
  if ((el = t.closest('[data-sc-show]'))) {
    const box = el.closest('[data-sc-key]'), pre = box && $('.sc-src', box); if (!pre) return;
    pre.hidden = !pre.hidden; el.setAttribute('aria-expanded', String(!pre.hidden));
    if (el.classList.contains('sc-btn')) el.textContent = pre.hidden ? 'Mostra il codice' : 'Nascondi il codice';
    else el.dataset.tip = el.ariaLabel = pre.hidden ? 'Mostra il codice' : 'Nascondi il codice';
    return;
  }
  if ((el = t.closest('[data-sc-again]'))) { scAgain(el.dataset.scAgain); return; }
  if ((el = t.closest('[data-sc-goset]'))) { scOpenSettings(); return; }
  if ((el = t.closest('[data-sc-run]'))) { if (!el.disabled) scRunCmd(el.dataset.scRun); }
});
