// Le scene del banco: ognuna fa un giro di gesti e lascia le foto in shots/.
export default ({ p, app, shot, clip, w, S, scheme, A }) => {
  const ev = (f, a) => p.evaluate(f, a);
  const rowOf = (t) => p.locator('#rows .tree-row', { hasText: t }).first();
  return {
  async dbg() { console.log(JSON.stringify(await ev(() => ({ n: document.querySelectorAll('.pane').length })))); },
  /* l'albero: cartelle, riquadro al passaggio, una nota ferma, le sue modalità */
  async albero() {
    await rowOf('Opere').click(); await w(500);
    await rowOf('Le barche').hover(); await w(400); await clip(`albero-riquadro-${scheme}`, 0, 0, 300, 700);
    await rowOf('Mostra').first().hover(); await w(400); await clip(`albero-riquadro2-${scheme}`, 0, 0, 300, 700);
    await rowOf('Le barche').click(); await w(700); await shot(`nota-ferma-${scheme}`);
    await p.click('.pane .mode-btn'); await w(250); await shot(`modo-menu-${scheme}`);
    await p.locator('.context-menu button', { hasText: 'Lettura' }).click(); await w(400); await shot(`nota-lettura-${scheme}`);
    await p.click('.pane .mode-btn'); await p.locator('.context-menu button', { hasText: 'Sorgente' }).click(); await w(400); await shot(`nota-sorgente-${scheme}`);
    await p.locator('.tablist .tab', { hasText: 'Mostra di primavera' }).click(); await w(600);
    await p.click('.pane .mode-btn'); await w(250); await shot(`modo-menu-viva-${scheme}`);
    await p.locator('.context-menu button', { hasText: 'Lettura' }).click(); await w(500); await shot(`viva-lettura-${scheme}`);
    console.log('modo vivo:', await ev(() => document.querySelector('#win').dataset.mode));
    await p.click('.pane .mode-btn'); await p.locator('.context-menu button', { hasText: 'Scrittura' }).click(); await w(300);
    console.log('modo vivo:', await ev(() => document.querySelector('#win').dataset.mode));
  },
  /* due fogli: nasce, si ridimensiona, si chiude */
  async fogli() {
    await rowOf('Allestimento').click({ button: 'right' }); await w(200);
    await p.locator('.context-menu button', { hasText: 'Apri accanto' }).click(); await w(900); await shot(`fogli-due-${scheme}`);
    console.log('fogli:', await ev(() => [...document.querySelectorAll('.pane')].map((e) => [e.dataset.kind, Math.round(e.getBoundingClientRect().width), !!e.dataset.focus || e.hasAttribute('data-focus')])));
    const d = await p.locator('.pane-divider').boundingBox();
    await p.mouse.move(d.x + 2, d.y + 300); await p.mouse.down(); await p.mouse.move(d.x - 160, d.y + 300, { steps: 6 }); await w(120); await shot(`fogli-stretto-${scheme}`); await p.mouse.up(); await w(300);
    { const q = await p.evaluate(() => { const r = document.querySelector('.pane-divider').getBoundingClientRect(); return [r.left + 3, r.top + 300]; }); await p.mouse.dblclick(q[0], q[1]); await w(900); console.log('metà:', await p.evaluate(() => document.querySelector('.pane-divider').getAttribute('aria-valuenow'))); }
    /* la stessa nota viva nei due fogli: a destra lo specchio */
    await p.locator('.pane').nth(1).locator('.tabs-void').dblclick(); await w(300);
    await ev(() => window.__fub.show('mostra', { pane: window.__fub.PANES[1] })); await w(700); await shot(`fogli-specchio-${scheme}`);
    console.log('specchio:', await ev(() => window.__fub.PANES.map((x) => x.kind)));
    await p.locator('.pane').nth(1).locator('[data-act="pane-menu"]').click(); await w(200); await shot(`fogli-menu-${scheme}`);
    await p.locator('.context-menu button', { hasText: 'Chiudi questo foglio' }).click(); await w(900); await shot(`fogli-uno-${scheme}`);
    console.log('dopo:', await ev(() => window.__fub.PANES.map((x) => [x.kind, x.active])));
  },
  /* a metà corsa, rallentato: il foglio nuovo che esce, quello chiuso che si dissolve */
  async fogliMoto() {
    await p.click('#passo [data-v="5"]');
    await p.keyboard.press('Control+\\'); await w(500); await shot(`moto-nasce-1-${scheme}`); await w(700); await shot(`moto-nasce-2-${scheme}`); await w(2600);
    await p.keyboard.press('Control+\\'); await w(450); await shot(`moto-chiude-1-${scheme}`); await w(3000); await shot(`moto-chiude-2-${scheme}`);
  },
  async finestra() {
    await p.click('#finestra [data-v="1100"]'); await w(900); await shot(`finestra-media-${scheme}`);
    console.log('media:', await ev(() => [document.querySelector('#app').offsetWidth, document.querySelector('#app').dataset.sidebar, document.querySelector('#app').dataset.inspector]));
    await p.click('#finestra [data-v="760"]'); await w(1400); await shot(`finestra-stretta-${scheme}`);
    console.log('stretta:', await ev(() => [document.querySelector('#app').offsetWidth, document.querySelector('#app').dataset.sidebar, document.querySelector('#app').dataset.inspector]));
    await p.keyboard.press('Control+\\'); await w(1500); await shot(`finestra-stretta-due-${scheme}`);
    console.log('stretta, due fogli:', await ev(() => [document.querySelector('#app').dataset.sidebar, document.querySelector('#app').dataset.inspector, ...[...document.querySelectorAll('.pane')].map((e) => Math.round(e.getBoundingClientRect().width))]));
    await p.click('#finestra [data-v="piena"]'); await w(1800); await shot(`finestra-piena-due-${scheme}`);
    console.log('piena:', await ev(() => [document.querySelector('#app').offsetWidth, document.querySelector('#app').dataset.sidebar, document.querySelector('#app').dataset.inspector]));
  },
  async calendario() {
    await p.locator('#mtabs .mtab').nth(2).click(); await w(700); await clip(`cal-${scheme}`, 1124, 30, 284, 720);
    await p.locator('#stack .cal-day[data-day="2026-11-18"]').click(); await w(900); await shot(`cal-giorno-${scheme}`);
    await p.locator('#stack [data-cal-nav="1"]').click(); await w(600); await clip(`cal-dicembre-${scheme}`, 1124, 30, 284, 720);
    await p.locator('#stack .cal-day[data-day="2026-12-02"]').click(); await w(500); await p.locator('#stack [data-day-new]').click(); await w(900); await clip(`cal-nuova-${scheme}`, 1124, 30, 284, 720);
    console.log('giornaliera:', await ev(() => [window.__fub.focus().active, window.__fub.N.d20261202?.t]));
  },
  /* le impostazioni: una foto per pagina (la variabile PAG ne sceglie alcune) */
  async impostazioni() {
    await p.click('#rail-foot [data-act="settings"]'); await w(1100);
    const all = ['temi', 'colore', 'testo', 'spazio', 'editor', 'scrivi', 'scorciatoie', 'file', 'copie', 'componenti', 'generali', 'finestra', 'avanzate', 'info'];
    const pages = (process.env.PAG || all.join(',')).split(',');
    for (const id of pages) { await p.click(`.set-nav [data-set-page="${id}"]`); await w(600); await shot(`imp-${id}-${scheme}`); }
    console.log('foglio:', await ev(() => Math.round(document.querySelector('.settings').getBoundingClientRect().width)));
  },
  /* i temi: anteprima, annulla, applica; Notte con le sue voci; il ripiego su Scrittoio quando manca la luce */
  async imptemi() {
    await p.click('#rail-foot [data-act="settings"]'); await w(1000);
    const st = () => ev(() => { const f = window.__fub, cs = getComputedStyle(document.documentElement), ws = getComputedStyle(document.querySelector('#win')); return { pre: f.SET.pre && f.SET.pre.id, on: f.SET.on, theme: document.documentElement.dataset.theme || null, luce: f.setGet('appearance.theme'), bg: cs.getPropertyValue('--bg').trim(), acc: cs.getPropertyValue('--accent').trim(), desk: ws.getPropertyValue('--desk').trim(), win: document.querySelector('#win').dataset.light, mod: Object.keys(f.SETV), head: document.querySelector('[data-th-head]').textContent }; });
    const top = (y) => ev((y) => { document.querySelector('.set-body').scrollTop = y; }, y);
    console.log('serie  :', JSON.stringify(await st())); await shot(`tm-0-serie-${scheme}`);
    await p.click('[data-th="com.acme.seppia"]'); await w(900); console.log('seppia :', JSON.stringify(await st())); await shot(`tm-1-seppia-${scheme}`);
    await p.click('.set-nav [data-set-page="colore"]'); await w(600); await shot(`tm-2-seppia-colore-${scheme}`);
    await p.click('.th-strip [data-set-page="temi"]'); await w(600);
    await p.click('[data-th-cancel]'); await w(900); console.log('annulla:', JSON.stringify(await st()));
    await p.click('[data-th="com.acme.notte"]'); await w(1400); console.log('notte  :', JSON.stringify(await st())); await shot(`tm-3-notte-${scheme}`);
    await top(360); await w(300); await shot(`tm-4-notte-voci-${scheme}`);
    await ev(() => { const f = window.__fub; f.setPut('com.acme.notte:raggio', 2); f.setPut('com.acme.notte:trama', 'grossa'); }); await w(500); await shot(`tm-5-notte-mosse-${scheme}`);
    await top(0); await p.click('[data-th-apply]'); await w(900); console.log('applica:', JSON.stringify(await st())); await shot(`tm-6-notte-applicato-${scheme}`);
    await p.click('.tab:has-text("Mostra di prima")').catch(() => {}); await w(900); await shot(`tm-7-notte-nota-${scheme}`);
    await p.click('#rail-foot [data-act="settings"]'); await w(900);
    await p.click('.set-nav [data-set-page="colore"]'); await w(500); await p.click('.set-card[data-opt="light"]'); await w(1200); console.log('chiaro :', JSON.stringify(await st())); await shot(`tm-8-ripiego-colore-${scheme}`);
    await p.click('.set-nav [data-set-page="temi"]'); await w(600); await shot(`tm-9-ripiego-temi-${scheme}`);
    await p.click('.set-nav [data-set-page="~mod"]'); await w(600); await shot(`tm-10-modificate-${scheme}`);
    await p.click('.set-nav [data-set-page="temi"]'); await w(500); await p.click('[data-th="fub.serie"]'); await w(700); await p.click('[data-th-apply]'); await w(800); console.log('serie  :', JSON.stringify(await st()));
    await top(9999); await w(300); await p.click('[data-snip="example"]'); await w(300); await p.click('[data-snip="preview"]'); await w(300); await top(9999); await w(200); await shot(`tm-11-frammenti-${scheme}`);
    await p.click('[data-snip="save"]'); await w(300); await p.fill('[data-snip-text]', '{ rotto'); await p.click('[data-snip="preview"]'); await w(300); await top(9999); await w(200); await shot(`tm-12-frammenti-rifiuto-${scheme}`);
    console.log('fine   :', JSON.stringify(await st()));
  },
  /* la stessa pagina scorsa fino in fondo, a pezzi */
  async impscorri() {
    await p.click('#rail-foot [data-act="settings"]'); await w(1000);
    const id = process.env.PAG || 'temi'; await p.click(`.set-nav [data-set-page="${id}"]`); await w(500);
    const H = await ev(() => { const b = document.querySelector('.set-body'); return [b.scrollHeight, b.clientHeight]; });
    console.log('altezze:', H);
    for (let i = 0, y = 0; y < H[0] - 40 && i < 9; i++, y += H[1] - 200) { await ev((y) => { document.querySelector('.set-body').scrollTop = y; }, y); await w(350); await shot(`imp-${id}-${i}-${scheme}`); }
  },
  /* dal vivo: passaggio, prova, scelta; poi ricerca e modificate */
  async impvivo() {
    await p.click('#rail-foot [data-act="settings"]'); await w(1000);
    const st = () => ev(() => ({ theme: document.documentElement.dataset.theme || null, acc: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), light: document.querySelector('#win').dataset.light, mod: Object.keys(window.__fub.SETV) }));
    await p.click('.set-nav [data-set-page="colore"]'); await w(600);
    await p.hover('.set-card[data-opt="dark"]'); await w(500); await shot(`viv-1-prova-${scheme}`);
    await p.click('.set-card[data-opt="dark"]'); await w(700); await shot(`viv-2-scuro-${scheme}`); console.log('scuro:', JSON.stringify(await st()));
    await p.click('.set-hue[data-opt="265"]'); await w(600); await shot(`viv-3-tinta-${scheme}`); console.log('tinta:', JSON.stringify(await st()));
    await p.click('.set-card[data-opt="light"]'); await w(500);
    await p.click('.set-hue.any'); await w(500); await ev(() => { document.querySelector('.set-body').scrollTop = 330; }); await w(300); await shot(`viv-4-sumisura-${scheme}`);
    await p.fill('[data-set-find]', 'carattere'); await w(600); await shot(`viv-5-cerca-${scheme}`);
    await p.fill('[data-set-find]', ''); await w(300);
    await p.click('.set-nav [data-set-page="~mod"]'); await w(600); await shot(`viv-6-modificate-${scheme}`);
    console.log('fine:', JSON.stringify(await st()));
  },
  async impmis() {
    await p.click('#rail-foot [data-act="settings"]'); await w(900);
    await ev(() => { document.querySelector('.set-body').scrollTop = 400; }); await w(300);
    console.log(JSON.stringify(await ev(() => { const r = (q) => { const b = document.querySelector(q).getBoundingClientRect(); return [Math.round(b.top), Math.round(b.height)]; }; return { body: r('.set-body'), pv: r('.set-pv'), stage: r('.pv-stage'), cap: r('.pv-cap') }; })));
    await shot(`mis-${scheme}`);
  },
  /* stretto: il foglio diviso in due */
  async impstretto() {
    await p.click('#rail-foot [data-act="settings"]'); await w(900);
    await p.keyboard.press('Control+\\'); await w(900);
    console.log('fogli:', JSON.stringify(await ev(() => [...document.querySelectorAll('.settings')].map((e) => Math.round(e.getBoundingClientRect().width)))));
    const pages = (process.env.PAG || 'temi,colore,editor').split(',');
    for (const id of pages) { await p.click(`.set-nav [data-set-page="${id}"]`); await w(600); await shot(`impS-${id}-${scheme}`); }
    await ev(() => { document.querySelector('.set-body').scrollTop = 420; }); await w(300); await shot(`impS-scorso-${scheme}`);
    await p.click('.set-nav [data-set-page="temi"]'); await w(500); await p.click('.th-card[data-th="com.acme.seppia"]'); await w(900); await shot(`impS-prova-${scheme}`);
    await p.click('[data-th-cancel]'); await w(700);
  },
  /* gli effetti dal vivo sulla nota viva: prima i valori di serie, poi quelli cambiati */
  async impfx() {
    const rd = () => ev(() => { const win = document.querySelector('#win'), page = win.querySelector('.page'), cs = getComputedStyle(win), pr = win.querySelector('.page p, .page .cm-line, .page [contenteditable] p') || page;
      return { live: (document.querySelector('#set-live') || {}).textContent?.length || 0, read: cs.getPropertyValue('--read').trim(), lh: cs.getPropertyValue('--read-lh').trim(), fread: cs.getPropertyValue('--f-read').trim().slice(0, 24), pageMax: page && getComputedStyle(page).maxWidth, pFont: getComputedStyle(pr).fontFamily.slice(0, 24), pSize: getComputedStyle(pr).fontSize, toolbar: win.dataset.toolbar, hints: win.dataset.hints, motion: window.__fub.PREF.motion, text: getComputedStyle(document.documentElement).getPropertyValue('--text').trim() }; });
    await p.click('.tab:has-text("Mostra di prima")'); await w(900);
    console.log('serie :', JSON.stringify(await rd())); await shot(`fx-0-${scheme}`);
    await ev(() => { const f = window.__fub; f.setPut('appearance.font', 'literata'); f.setPut('appearance.body', 21); f.setPut('appearance.line-height', 1.9); f.setPut('appearance.measure', 46); f.setPut('appearance.contrast', 'high'); f.setPut('editor.toolbar', 'completa'); f.setPut('editor.hints', true); f.setPut('appearance.motion', 'reduced'); f.setPut('appearance.accent', 25); });
    await w(900); console.log('mutati:', JSON.stringify(await rd())); await shot(`fx-1-${scheme}`);
    await ev(() => { const f = window.__fub; const D = { 'appearance.font': 'newsreader', 'appearance.body': 18, 'appearance.line-height': 1.65, 'appearance.measure': 58, 'appearance.contrast': 'system', 'editor.toolbar': 'compatta', 'editor.hints': false, 'appearance.motion': 'system', 'appearance.accent': 160 }; for (const k in D) f.setPut(k, D[k]); });
    await w(700); console.log('azzera:', JSON.stringify(await rd()), JSON.stringify(await ev(() => Object.keys(window.__fub.SETV)))); await shot(`fx-2-${scheme}`);
  },
  async impmisura() {
    await p.click('.tab:has-text("Mostra di prima")'); await w(900);
    const rd = () => ev(() => { const page = document.querySelector('#win .page'), cs = getComputedStyle(page); const t = document.createElement('span'); t.style.cssText = 'position:absolute;visibility:hidden;width:1ch'; page.append(t); const ch = t.getBoundingClientRect().width; t.remove();
      const blk = page.querySelector('p, h1, .blk, [data-block]'); return { max: cs.maxWidth, w: Math.round(page.getBoundingClientRect().width), pad: cs.paddingLeft + ' ' + cs.paddingRight, font: cs.fontFamily.slice(0, 20), size: cs.fontSize, ch: +ch.toFixed(2), blk: blk && [blk.tagName, blk.className.slice(0, 30), Math.round(blk.getBoundingClientRect().width), getComputedStyle(blk).fontSize] }; });
    console.log(JSON.stringify(await rd()));
    for (const m of [57, 59, 70]) { await ev((m) => window.__fub.setPut('appearance.measure', m), m); await w(300); console.log(m, JSON.stringify(await rd())); }
  },
  /* uscire dalle impostazioni fa cadere l'anteprima del tema: cambiando scheda e chiudendola */
  async impesci() {
    const st = () => ev(() => { const f = window.__fub; return { pre: f.SET.pre && f.SET.pre.id, on: f.SET.on, theme: document.documentElement.dataset.theme || null, bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(), salvato: f.SETV['appearance.theme-id'] || null }; });
    await p.click('#rail-foot [data-act="settings"]'); await w(900);
    await p.click('.th-card[data-th="com.acme.seppia"]'); await w(900); console.log('prova  :', JSON.stringify(await st()));
    await p.click('.tab:has-text("Mostra di prima")'); await w(1200); console.log('altra  :', JSON.stringify(await st())); await shot(`esci-0-${scheme}`);
    await p.click('.tab:has-text("Impostazioni")'); await w(900); console.log('torna  :', JSON.stringify(await st()));
    await p.click('.th-card[data-th="com.acme.notte"]'); await w(1500); console.log('notte  :', JSON.stringify(await st()));
    await p.click('.tab:has-text("Impostazioni") .tab-x, .tab:has-text("Impostazioni") [data-close], .tab:has-text("Impostazioni") button'); await w(1800); console.log('chiusa :', JSON.stringify(await st())); await shot(`esci-1-${scheme}`);
  },
  /* largo: cassetto e margine chiusi, l'anteprima sta accanto */
  async implargo() {
    await p.click('#rail-foot [data-act="settings"]'); await w(900);
    await p.click('[data-act="inspector"]'); await w(500);
    if (process.env.SOLO !== 'margine') { await p.click('#rail [data-panel="note"]'); await w(500); }
    console.log('foglio:', await ev(() => Math.round(document.querySelector('.settings').getBoundingClientRect().width)));
    const pages = (process.env.PAG || 'temi,colore,testo,spazio').split(',');
    for (const id of pages) { await p.click(`.set-nav [data-set-page="${id}"]`); await w(600); await shot(`impL-${id}-${scheme}`); }
  },
  async comandi() {
    await p.keyboard.press('Control+o'); await w(500); await shot(`cmd-${scheme}`);
    await p.keyboard.type('bib'); await w(300); await shot(`cmd-bib-${scheme}`);
    await p.keyboard.press('Tab'); await w(250); await shot(`cmd-azioni-${scheme}`); await p.keyboard.press('Escape');
    for (const q of ['>esp', '@anna', '/tab', '?', '#']) { await p.fill('#fk-q', q); await w(250); await shot(`cmd-${q.replace(/[^a-z]/g, '') || (q === '?' ? 'aiuto' : 'tag')}-${scheme}`); }
    await p.fill('#fk-q', 'bib'); await w(200); await p.keyboard.press('Control+Enter'); await w(1100); await shot(`cmd-accanto-${scheme}`);
    console.log('accanto:', await ev(() => window.__fub.PANES.map((x) => x.active)));
  },
  /* il giro dell'editor, dentro la cornice: trenta passi, una foto per passo */
  async giro() {
    await p.click('.testa [data-act="tour"]'); await w(700);
    await p.screenshot({ path: `${S}/shots/giro-pagina-${scheme}.png`, clip: { x: 0, y: 0, width: 1440, height: 900 } });
    for (let i = 0; i < 30; i++) {
      await p.locator(`#tour-steps [data-step="${i}"]`).click(); await w(1000);
      const t = await ev(() => document.querySelector('#caption h3')?.textContent);
      await app.screenshot({ path: `${S}/shots/giro-${String(i + 1).padStart(2, '0')}.png` });
      console.log(i + 1, t, await ev(() => [document.querySelector('#win').dataset.mode, document.querySelector('#app').dataset.export !== undefined ? 'export' : '', document.querySelector('#app').dataset.focusMode !== undefined ? 'conc' : '', !!window.__fub && window.__fub.PANES.map((x) => x.kind).join('+')].filter(Boolean).join(' ')));
    }
    await p.locator('#tour-steps [data-step="0"]').click(); await w(600);
  },
  async piano() {
    await p.click('.testa [data-act="plan"]'); await w(3200);
    await p.screenshot({ path: `${S}/shots/piano-${scheme}.png` });
    const f = p.frameLocator('#piano-frame');
    console.log('piano:', await ev(() => { const d = document.querySelector('#piano-frame').contentDocument; return [location.hash, !!d, d && d.title, d && d.querySelectorAll('main > [data-view]').length, d && d.documentElement.dataset.theme, d && d.querySelector('#win').dataset.light]; }));
    await f.locator('.schede a[href="#specifiche"]').click(); await w(900);
    await p.screenshot({ path: `${S}/shots/piano-specifiche-${scheme}.png` });
    console.log('parte:', await ev(() => { const d = document.querySelector('#piano-frame').contentDocument; return [...d.querySelectorAll('main > [data-view]')].filter((x) => !x.hidden).map((x) => x.dataset.view); }));
    await p.click('#piano-back'); await w(500);
    console.log('chiuso:', await ev(() => [document.querySelector('#piano').hidden, location.hash]));
  },
  /* il ponte con l'editor: collegamenti, sbirciata, blocco trascinato fuori dal foglio, PDF a tutta finestra */
  async ponte() {
    const lnk = () => p.locator('#blocks .lnk[data-note="Biblioteca civica"]').first();
    await lnk().click(); await w(900);
    console.log('clic su un collegamento:', await ev(() => [window.__fub.focus().active, document.querySelector('#toast').hidden]));
    await p.locator('.tablist .tab', { hasText: 'Mostra di primavera' }).click(); await w(600);
    await lnk().click({ modifiers: ['Control'] }); await w(1100);
    console.log('ctrl clic:', await ev(() => window.__fub.PANES.map((x) => x.active)));
    await p.keyboard.press('Control+\\'); await w(1000);
    await p.locator('.tablist .tab', { hasText: 'Mostra di primavera' }).click(); await w(500);
    await lnk().click({ modifiers: ['Alt'] }); await w(700); await shot(`ponte-sbirciata-${scheme}`);
    await p.locator('#peek [data-peek="side"]').click(); await w(1100);
    console.log('sbirciata, a lato:', await ev(() => window.__fub.PANES.map((x) => x.active)));
    await p.keyboard.press('Control+\\'); await w(1000);
    await p.locator('.tablist .tab', { hasText: 'Mostra di primavera' }).click(); await w(500);
    /* un blocco preso per la maniglia e lasciato su un titolo della Struttura */
    const blk = p.locator('#blocks > .blk[data-id="intro"]'); await blk.hover(); await w(250);
    const g = await p.locator('#g-grip').boundingBox(), to = await p.locator('#stack [data-goto]', { hasText: 'I materiali' }).boundingBox();
    const n0 = await ev(() => [...document.querySelectorAll('#blocks > .blk')].findIndex((b) => b.dataset.id === 'intro'));
    await p.mouse.move(g.x + 8, g.y + 8); await p.mouse.down(); await p.mouse.move(g.x + 60, g.y + 40, { steps: 4 }); await p.mouse.move(to.x + 60, to.y + 12, { steps: 12 }); await w(250); await shot(`ponte-blocco-${scheme}`);
    console.log('bersaglio acceso:', await ev(() => document.querySelector('#stack .row.drop')?.textContent));
    await p.mouse.up(); await w(900);
    console.log('blocco spostato:', n0, '→', await ev(() => [...document.querySelectorAll('#blocks > .blk')].findIndex((b) => b.dataset.id === 'intro')));
    /* e su una nota dell'albero */
    await blk.scrollIntoViewIfNeeded(); await blk.hover(); await w(250);
    const g2 = await p.locator('#g-grip').boundingBox(), row = await p.locator('#rows .tree-row.drop-ok', { hasText: 'Allestimento' }).boundingBox();
    await p.mouse.move(g2.x + 8, g2.y + 8); await p.mouse.down(); await p.mouse.move(g2.x - 40, g2.y + 20, { steps: 4 }); await p.mouse.move(row.x + 80, row.y + 14, { steps: 12 }); await w(250); await shot(`ponte-blocco-albero-${scheme}`);
    await p.mouse.up(); await w(700);
    console.log('nell\'albero:', await ev(() => [document.querySelector('#toast span')?.textContent.slice(0, 60), !!document.querySelector('#blocks > .blk[data-id="intro"]')]));
    await p.locator('#toast button').click(); await w(400);
    /* Esporta in PDF: a tutta finestra */
    await p.locator('.pane [data-act="pane-menu"]').click(); await w(300); await shot(`ponte-menu-pagina-${scheme}`);
    await p.locator('#pop .m-i', { hasText: 'Esporta in PDF' }).click(); await w(1500); await shot(`ponte-pdf-${scheme}`);
    console.log('pdf:', await ev(() => [document.querySelector('#app').dataset.export !== undefined, Math.round(document.querySelector('#px').getBoundingClientRect().width), document.querySelector('#app').offsetWidth]));
    await p.locator('#px-back').click(); await w(1100); await shot(`ponte-dopo-pdf-${scheme}`);
    console.log('dopo:', await ev(() => [document.querySelector('#app').dataset.export !== undefined, document.querySelector('#app').dataset.sidebar, document.querySelector('#app').dataset.inspector]));
  },
  /* da vicino: si lancia con dsf 2 */
  async vicino() {
    await rowOf('Opere').click(); await w(500); await rowOf('Ritratto di S.').hover(); await w(450);
    await clip(`z-albero-${scheme}`, 40, 220, 250, 330);
    await clip(`z-modo-${scheme}`, 900, 30, 230, 60);
    await p.locator('#mtabs .mtab').nth(2).click(); await w(700); await p.locator('#stack .cal-day[data-day="2026-11-13"]').hover(); await w(300);   /* il calendario sta nel margine, scheda «Agenda» */
    await clip(`z-cal-${scheme}`, 1130, 60, 290, 330);
    await p.click('#views-ribbon [data-panel="grafo"]'); await w(1500);
    await p.click('.pane .mode-btn'); await p.locator('.context-menu button', { hasText: 'Modifica' }).click(); await w(1300);
    await clip(`z-banco-${scheme}`, 800, 72, 330, 640);
    await p.click('[data-gact="adv"]'); await w(400); await p.locator('.gsec[data-gsec="archi"] .gsec-h').click(); await w(300); await clip(`z-banco2-${scheme}`, 800, 72, 330, 640);
  },
  /* la cronologia: scrivere fa una versione, tornare indietro e riscrivere fa un ramo, anche con due fogli */
  async storia() {
    const info = () => ev(() => { const H = window.__fub.HIST.mostra; return [H.v.size, H.head, [...H.v.values()].filter((v) => [...H.v.values()].some((c) => c.parent === v.id)).length]; });
    console.log('all\'inizio:', await info());
    const bc = p.locator('#blocks > .blk[data-id="intro"] .bc'); await bc.click(); await p.keyboard.press('End'); await p.keyboard.type(' Una riga in più.'); await w(1300);
    console.log('dopo aver scritto:', await info());
    await p.keyboard.type(' E un\'altra.'); await w(1300); console.log('ancora:', await info());
    for (let i = 0; i < 12; i++) await p.keyboard.press('Control+z'); await w(1300); console.log('dopo annulla:', await info());
    await p.keyboard.type(' Strada diversa.'); await w(1500); console.log('ramo:', await info()); await clip(`storia-ramo-${scheme}`, 1120, 300, 290, 420);
    /* guardare una versione e ripristinarla, col foglio diviso */
    await p.keyboard.press('Control+\\'); await w(1000);
    console.log('fogli:', await ev(() => window.__fub.PANES.map((x) => x.kind)));
    await p.locator('#stack .hrow[data-hv]').nth(3).click(); await w(700); await shot(`storia-anteprima-${scheme}`);
    console.log('anteprima:', await ev(() => window.__fub.PANES.map((x) => [x.kind, !!x.view])));
    await p.locator('.sheet-banner [data-hcmp]').click(); await w(400);
    await p.locator('.sheet-banner [data-hrestore]').click(); await w(900);
    console.log('ripristinata:', await info(), await ev(() => window.__fub.PANES.map((x) => [x.kind, !!x.view])));
    await p.locator('.toast-f button', { hasText: 'Annulla' }).click(); await w(600); console.log('annullato:', await info());
    await p.keyboard.press('Control+\\'); await w(900);
  },
  /* casi limite: cestino con due fogli, concentrazione, tastiera, pagine strette */
  async tenuta() {
    await ev(() => window.__fub.openBeside('allestimento')); await w(900);
    await ev(() => window.__fub.show('allestimento', { pane: window.__fub.PANES[0] })); await w(600);
    console.log('stessa nota in due fogli:', await ev(() => window.__fub.PANES.map((x) => [x.active, x.kind])));
    await p.locator('#rows .tree-row', { hasText: 'Allestimento' }).first().click({ button: 'right' }); await p.locator('.context-menu button', { hasText: 'Sposta nel cestino' }).click(); await w(900);
    console.log('nel cestino:', await ev(() => window.__fub.PANES.map((x) => [x.active, x.tabs.length])));
    await p.locator('.toast-f button', { hasText: 'Annulla' }).click(); await w(500);
    /* la concentrazione con due fogli: resta quello che si scrive */
    await ev(() => window.__fub.show('mostra', { pane: window.__fub.PANES[0] })); await w(600);
    console.log('fogli:', await ev(() => window.__fub.PANES.map((x) => [x.active, x.kind])));
    await p.locator('.pane').first().locator('[data-act="pane-menu"]').click(); await w(250); await p.locator('#pop .m-i', { hasText: 'Concentrazione' }).click(); await w(1300); await shot(`tenuta-concentrazione-${scheme}`);
    console.log('concentrazione:', await ev(() => [document.querySelector('#app').dataset.focusMode !== undefined, [...document.querySelectorAll('.pane')].map((e) => Math.round(e.getBoundingClientRect().width))]));
    await p.keyboard.press('Escape'); await w(1300);
    console.log('uscita:', await ev(() => [document.querySelector('#app').dataset.focusMode !== undefined, document.querySelector('#app').dataset.sidebar, document.querySelector('#app').dataset.inspector, window.__fub.PANES.length]));
    /* tastiera: Alt ← nel foglio a fuoco, Ctrl E su una pagina ferma, Esc sulla sbirciata */
    await ev(() => window.__fub.openBeside('benvenuto')); await w(1000);
    await ev(() => { const f = window.__fub; f.show('idee', { pane: f.PANES[1] }); f.show('benvenuto', { pane: f.PANES[1] }); }); await w(600);
    await p.locator('.pane').nth(1).locator('.scroll').click({ position: { x: 200, y: 300 } }); await p.keyboard.press('Alt+ArrowLeft'); await w(500);
    console.log('indietro:', await ev(() => window.__fub.PANES[1].active)); await p.keyboard.press('Alt+ArrowRight'); await w(500);
    await p.keyboard.press('Control+e'); await w(300); console.log('Ctrl E:', await ev(() => window.__fub.PANES[1].winB.dataset.mode));
    await p.keyboard.press('Control+e'); await w(200);
    await p.locator('.pane').nth(1).locator('a.lnk[data-go]').first().click({ modifiers: ['Alt'] }); await w(500); await shot(`tenuta-sbirciata-ferma-${scheme}`);
    console.log('sbirciata:', await ev(() => !window.__fub.PANES[1].peek.hidden)); await p.keyboard.press('Escape'); await w(200); console.log('chiusa:', await ev(() => window.__fub.PANES[1].peek.hidden));
    await p.keyboard.press('Control+\\'); await w(900);
    console.log('riuniti:', await ev(() => [window.__fub.PANES.length, window.__fub.PANES[0].tabs]));
    /* il bordo della finestra, trascinato */
    const a = await app.boundingBox(); await p.mouse.move(a.x + a.width - 2, a.y + 300); await p.mouse.down(); await p.mouse.move(a.x + a.width - 420, a.y + 300, { steps: 10 }); await w(300); await shot(`tenuta-bordo-${scheme}`); await p.mouse.up(); await w(900);
    console.log('trascinata:', await ev(() => [document.querySelector('#app').offsetWidth, document.querySelector('#app').dataset.sidebar, document.querySelector('#app').dataset.inspector]));
    await p.click('#window-controls [data-act="win-max"]'); await w(1300);
    console.log('piena:', await ev(() => [document.querySelector('#app').offsetWidth, document.querySelector('#app').dataset.inspector]));
  },
  /* le linguette da vicino: una sola, la prima attiva, due fogli; e le misure di linguetta e carta */
  async linguette() {
    const geo = () => ev(() => [...document.querySelectorAll('.pane')].map((el) => { const r = el.getBoundingClientRect(), a = document.querySelector('#app').getBoundingClientRect(), t = el.querySelector('.tab[aria-selected="true"]').getBoundingClientRect(), f = el.querySelector('.tab[data-nid]').getBoundingClientRect(); return { foglio: [Math.round((r.left - a.left) * 10) / 10, Math.round((r.right - a.left) * 10) / 10], attiva: [Math.round((t.left - a.left) * 10) / 10, Math.round((t.right - a.left) * 10) / 10], prima: Math.round((f.left - a.left) * 10) / 10 }; }));
    console.log('uno:', JSON.stringify(await geo()));
    await clip(`ling-uno-${scheme}`, 280, 0, 700, 64);
    await p.locator('.tablist .tab', { hasText: 'Benvenuto' }).click(); await w(700);
    console.log('prima attiva:', JSON.stringify(await geo()));
    await clip(`ling-prima-${scheme}`, 280, 0, 700, 64);
    await rowOf('Allestimento').click({ button: 'right' }); await w(200);
    await p.locator('.context-menu button', { hasText: 'Apri accanto' }).click(); await w(1200);
    console.log('due:', JSON.stringify(await geo()));
    await clip(`ling-due-${scheme}`, 280, 0, 860, 64);
    await p.locator('.pane').first().locator('.tab').first().click(); await w(700);
    console.log('due, prima attiva a sinistra:', JSON.stringify(await geo()));
    await clip(`ling-due-b-${scheme}`, 280, 0, 860, 64);
  },
  /* la maniglia dei blocchi: dove sta rispetto al blocco, in un foglio largo e in due fogli; poi un blocco trascinato con due fogli */
  async maniglia() {
    const probe = async (tag) => {
      const out = [];
      for (const id of ['intro', 'h-fare', 'task1']) {
        const b = p.locator(`#win .blk[data-id="${id}"]`).first(); if (!(await b.count())) continue;
        await b.scrollIntoViewIfNeeded(); const r = await b.boundingBox(); await p.mouse.move(r.x + Math.min(120, r.width / 2), r.y + Math.min(14, r.height / 2)); await w(260);
        out.push(await ev((id) => { const b = document.querySelector(`#win .blk[data-id="${id}"]`), g = document.querySelector('#gutter'), br = b.getBoundingClientRect(), gr = g.getBoundingClientRect(), kid = b.firstElementChild.getBoundingClientRect(), sh = document.querySelector('#win .sheet').getBoundingClientRect(); return { id, on: g.classList.contains('on'), testo: Math.round(kid.left - sh.left), maniglia: [Math.round(gr.left - sh.left), Math.round(gr.right - sh.left)], sopra: Math.round(gr.right - Math.min(br.left, kid.left)), dy: Math.round(gr.top - br.top) }; }, id));
      }
      console.log(tag, JSON.stringify(out));
    };
    console.log('blocchi:', await ev(() => [...document.querySelectorAll('#win .blocks > .blk')].slice(0, 8).map((b) => b.dataset.id + ':' + b.dataset.t).join(' ')));
    await probe('largo');
    await clip(`maniglia-largo-${scheme}`, 288, 520, 500, 220);
    await rowOf('Allestimento').click({ button: 'right' }); await w(200);
    await p.locator('.context-menu button', { hasText: 'Apri accanto' }).click(); await w(1300);
    await probe('due fogli');
    await shot(`maniglia-due-${scheme}`);
    /* un blocco trascinato a sinistra, con il foglio di destra aperto: che cosa cambia a destra? */
    const snap = () => ev(() => { const q = document.querySelectorAll('.pane')[1], a = document.querySelector('#app').getBoundingClientRect(), r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left - a.left), Math.round(b.top - a.top), Math.round(b.width), Math.round(b.height)]; }; return { foglio: r(q), linguetta: r(q.querySelector('.tab[aria-selected="true"]')), carta: r(q.querySelector('.tab-paper')), z: getComputedStyle(q).zIndex, zl: getComputedStyle(document.querySelectorAll('.pane')[0]).zIndex, versioni: Object.keys((window.__fub.HIST.mostra || {}).v || (window.__fub.HIST.mostra || {}).all || {}).length, head: (window.__fub.HIST.mostra || {}).head }; });
    console.log('prima:', JSON.stringify(await snap()));
    const b = p.locator('#win .blk[data-id="intro"]').first(); await b.scrollIntoViewIfNeeded(); const r = await b.boundingBox();
    await p.mouse.move(r.x + 80, r.y + 12); await w(300);
    const g = await p.locator('#g-grip').boundingBox(); console.log('presa:', JSON.stringify(g));
    await p.mouse.move(g.x + 10, g.y + 10); await p.mouse.down(); await p.mouse.move(g.x + 14, g.y + 40, { steps: 3 }); await p.mouse.move(g.x + 20, g.y + 160, { steps: 6 }); await w(300);
    await shot(`trascina-dentro-${scheme}`); console.log('durante (dentro):', JSON.stringify(await snap()));
    await p.mouse.move(g.x + 520, g.y + 60, { steps: 8 }); await w(350);
    await shot(`trascina-fuori-${scheme}`); console.log('durante (sul foglio di destra):', JSON.stringify(await snap()));
    { const a0 = await app.boundingBox(); await p.mouse.move(a0.x + 800, a0.y + 16, { steps: 5 }); await w(400); await shot(`trascina-linguetta-${scheme}`); console.log('sulla linguetta di destra: tip', await ev(() => !document.querySelector('#tip').hidden), 'hover', await ev(() => [...document.querySelectorAll(':hover')].slice(-2).map((e) => e.className || e.tagName).join(' < '))); }
    await p.mouse.up(); await w(900);
    await shot(`trascina-dopo-${scheme}`); console.log('dopo:', JSON.stringify(await snap()));
    console.log('fuoco:', await ev(() => [...document.querySelectorAll('.pane')].map((e) => e.hasAttribute('data-focus'))));
  },
  /* il cambio di linguetta al rallentatore, fotogramma per fotogramma: levitazione e dissolvenza */
  async levita() {
    await p.click('#passo [data-v="5"]'); await w(200);
    const strip = async (tag, go, times) => { await go(); let t = 0; for (const ms of times) { await w(ms - t); t = ms; await clip(`lev-${tag}-${String(ms).padStart(4, '0')}-${scheme}`, 280, 0, 860, 420); } await w(1600); };
    await strip('a', () => p.locator('.tablist .tab', { hasText: 'Allestimento' }).click(), [60, 180, 300, 420, 560, 760, 1000]);
    await strip('b', () => p.locator('.tablist .tab', { hasText: 'Benvenuto' }).click(), [60, 180, 300, 420, 560, 760, 1000]);
    await strip('c', () => p.locator('.tablist .tab', { hasText: 'Mostra di primavera' }).click(), [60, 180, 300, 420, 560, 760, 1000]);
    await p.click('#cambio [data-v="sfuma"]'); await w(300);
    await strip('s', () => p.locator('.tablist .tab', { hasText: 'Allestimento' }).click(), [60, 300, 560, 1000]);
    console.log('fine:', await ev(() => ({ lev: document.querySelectorAll('[data-lev], .lev-in, .lev-out, .lev-ghost').length, viste: [...document.querySelectorAll('.pane .sheet-view')].map((e) => e.className.replace('sheet-view ', '') + (e.hidden ? ':nascosta' : '')) })));
  },
  /* la barra di scorrimento sul bordo della carta mentre i fogli cambiano larghezza, e il velo delle cartelle che cresce */
  async bordo() {
    await p.click('#passo [data-v="5"]'); await w(200);
    const bar = () => ev(() => [...document.querySelectorAll('.pane')].map((el) => { const a = document.querySelector('#app').getBoundingClientRect(), b = el.querySelector('.pane-bar'), r = b.getBoundingClientRect(), s = el.getBoundingClientRect(); return { foglio: Math.round(s.right - a.left), barra: b.hidden ? 'nascosta' : Math.round(r.right - a.left), h: Math.round(r.height) }; }));
    console.log('fermo:', JSON.stringify(await bar()));
    await p.keyboard.press('Control+\\'); await w(350); await shot(`bordo-nasce-1-${scheme}`); console.log('nasce, a metà:', JSON.stringify(await bar())); await w(600); await shot(`bordo-nasce-2-${scheme}`); await w(2800);
    console.log('due:', JSON.stringify(await bar()));
    await p.keyboard.press('Control+\\'); await w(350); await shot(`bordo-chiude-1-${scheme}`); console.log('chiude, a metà:', JSON.stringify(await bar())); await w(700); await shot(`bordo-chiude-2-${scheme}`); await w(2800);
    await p.click('[data-act="inspector"]'); await w(400); await shot(`bordo-margine-1-${scheme}`); console.log('margine via, a metà:', JSON.stringify(await bar())); await w(3000);
    await p.click('[data-act="inspector"]'); await w(400); await shot(`bordo-margine-2-${scheme}`); await w(3000);
    await p.click('#passo [data-v="1"]'); await w(200);
    /* la barra si trascina */
    const b = await p.locator('.pane .pane-bar > i').boundingBox(); await p.mouse.move(b.x + 2, b.y + 20); await p.mouse.down(); await p.mouse.move(b.x + 2, b.y + 220, { steps: 5 }); await p.mouse.up(); await w(300);
    console.log('trascinata: scorre a', await ev(() => Math.round(document.querySelector('#scroll').scrollTop)));
  },
  async velo() {
    const veil = () => ev(() => { const v = document.querySelector('#tree-veil'), r = v.getBoundingClientRect(), a = document.querySelector('#rows').getBoundingClientRect(); return { acceso: v.hasAttribute('data-on'), x: Math.round(r.left - a.left), y: Math.round(r.top - a.top), w: Math.round(r.width), h: Math.round(r.height) }; });
    await rowOf('Opere').click(); await w(600);
    await rowOf('Le barche').hover(); await w(500); console.log('Opere:', JSON.stringify(await veil())); await clip(`velo-1-${scheme}`, 40, 200, 250, 420);
    await p.click('#passo [data-v="5"]'); await w(100);
    await rowOf('Allestimento').hover(); await w(180); await clip(`velo-2a-${scheme}`, 40, 200, 250, 420); console.log('verso Mostra, a metà:', JSON.stringify(await veil())); await w(1500); console.log('Mostra:', JSON.stringify(await veil())); await clip(`velo-2-${scheme}`, 40, 200, 250, 420);
    await rowOf('Bando 2027').hover(); await w(180); await clip(`velo-3a-${scheme}`, 40, 200, 250, 420); await w(1500); console.log('Progetti:', JSON.stringify(await veil())); await clip(`velo-3-${scheme}`, 40, 200, 250, 420);
    await rowOf('Il ritratto').or(rowOf('Ritratto di S.')).first().hover(); await w(180); await clip(`velo-4a-${scheme}`, 40, 200, 250, 420); await w(1500); console.log('di nuovo Opere:', JSON.stringify(await veil())); await clip(`velo-4-${scheme}`, 40, 200, 250, 420);
    await rowOf('Benvenuto').hover(); await w(1600); console.log('fuori:', JSON.stringify(await veil()));
    await p.click('#passo [data-v="1"]');
  },
  /* il margine: schede, riquadri che si spostano col gesto dei blocchi, altezze con le guide */
  async margine() {
    const st = () => ev(() => { const M = window.__fub.S.margin; return { scheda: M.tabs[M.tab].name, riquadri: M.tabs[M.tab].boxes.map((b) => b.v + ':' + b.h).join(' '), alti: [...document.querySelectorAll('#stack > .box')].map((e) => e.dataset.box + '=' + e.offsetHeight).join(' '), pila: [document.querySelector('#stack').scrollHeight, document.querySelector('#stack-box').clientHeight] }; });
    const head = (v) => p.locator(`#stack > .box[data-box="${v}"] .box-h`);
    console.log('inizio:', JSON.stringify(await st()));
    /* un riquadro preso dalla testata e posato sotto l'altro */
    const h = await head('struttura').boundingBox();
    await p.mouse.move(h.x + 80, h.y + 14); await w(250); await clip(`margine-passa-${scheme}`, 1124, 30, 284, 330);
    await p.mouse.down(); await p.mouse.move(h.x + 84, h.y + 60, { steps: 4 }); await w(350); await clip(`margine-mano-1-${scheme}`, 1040, 30, 368, 700);
    await p.mouse.move(h.x + 90, h.y + 520, { steps: 10 }); await w(450); await clip(`margine-mano-2-${scheme}`, 1040, 30, 368, 700);
    await p.mouse.up(); await w(120); await clip(`margine-posa-${scheme}`, 1040, 30, 368, 700); await w(700);
    console.log('spostato:', JSON.stringify(await st())); await clip(`margine-dopo-${scheme}`, 1124, 30, 284, 700);
    /* l'altezza, con le guide */
    const sz = await p.locator('#stack > .box[data-box="cronologia"] .box-size').boundingBox();
    await p.mouse.move(sz.x + 100, sz.y + 5); await w(300); await p.mouse.down();
    const seen = []; for (let dy = -10; dy >= -330; dy -= 10) { await p.mouse.move(sz.x + 100, sz.y + 5 + dy); await w(30); const g = await ev(() => { const m = document.querySelector('#mguide'); return m.hidden ? '' : m.textContent; }); if (g && seen[seen.length - 1] !== g) { seen.push(g); if (seen.length === 1) await clip(`margine-guida-${scheme}`, 1124, 30, 284, 700); } }
    console.log('guide incontrate salendo:', seen.join(' | ')); await p.mouse.up(); await w(300); console.log('dopo:', JSON.stringify(await st()));
    await p.locator('#stack > .box[data-box="cronologia"] .box-size').dblclick(); await w(700); console.log('doppio clic (contenuto):', JSON.stringify(await st()));
    /* le schede */
    await p.locator('#mtabs .mtab').nth(1).click(); await w(700); await clip(`margine-scheda-2-${scheme}`, 1124, 30, 284, 720); console.log('scheda 2:', JSON.stringify(await st()));
    await p.locator('#mtabs .mtab').nth(2).click(); await w(700); await clip(`margine-scheda-3-${scheme}`, 1124, 30, 284, 720); console.log('scheda 3:', JSON.stringify(await st()));
    await p.locator('#mtabs .mtab').nth(2).click(); await w(300); await p.locator('.mtab-ico').click(); await w(300); await clip(`margine-modifica-${scheme}`, 1060, 30, 348, 330);
    await p.locator('.icon-pick [data-icon="clock"]').click(); await p.keyboard.type('Giornate'); await p.keyboard.press('Enter'); await w(400);
    console.log('rinominata:', await ev(() => window.__fub.S.margin.tabs.map((t) => t.name + '/' + t.icon).join(' ')));
    /* un riquadro portato su un'altra scheda */
    const h2 = await head('etichette').boundingBox(), tb = await p.locator('#mtabs .mtab').nth(0).boundingBox();
    await p.mouse.move(h2.x + 80, h2.y + 14); await p.mouse.down(); await p.mouse.move(h2.x + 70, h2.y - 40, { steps: 4 }); await p.mouse.move(tb.x + 12, tb.y + 12, { steps: 8 }); await w(350); await clip(`margine-su-scheda-${scheme}`, 1040, 30, 368, 400);
    await p.mouse.up(); await w(900); console.log('portato sulla prima scheda:', await ev(() => window.__fub.S.margin.tabs.map((t) => t.name + ': ' + t.boxes.map((b) => b.v).join(',')).join(' · ')));
    /* aggiungere, togliere, una scheda nuova */
    await p.click('[data-act="box-add"]'); await w(300); await clip(`margine-aggiungi-${scheme}`, 1040, 30, 368, 560);
    await p.locator('.context-menu button', { hasText: 'Proprietà del vault' }).click(); await w(500); await p.keyboard.press('Escape'); await w(300); console.log('aggiunto:', JSON.stringify(await st()));
    await p.locator('#mtabs .mtab-add').click(); await w(300); await p.keyboard.type('Prova'); await p.keyboard.press('Enter'); await w(400); await clip(`margine-vuota-${scheme}`, 1124, 30, 284, 330);
    console.log('schede:', await ev(() => window.__fub.S.margin.tabs.map((t) => t.name).join(' · ')));
    await p.locator('#mtabs .mtab').nth(0).click(); await w(600);
    /* da tastiera */
    await p.locator('#stack > .box .box-grip').first().focus(); await p.keyboard.press('Control+Shift+ArrowDown'); await w(500); console.log('Ctrl Maiusc giù:', JSON.stringify(await st()));
    await shot(`margine-fine-${scheme}`);
  },
  /* i preset uno per uno, a grafo fermo, e le frecce sempre in vista: quanto si legge */
  async preset() {
    const untilRest = async (max = 16000) => { const t0 = Date.now(); while (Date.now() - t0 < max) { if (await ev(() => window.__fub.G.asleep)) return ((Date.now() - t0) / 1000).toFixed(1) + ' s'; await w(200); } return 'non si ferma'; };
    await p.click('#views-ribbon [data-panel="grafo"]'); await w(400); await untilRest();
    await p.click('.pane .mode-btn'); await w(250); await p.locator('.context-menu button', { hasText: 'Modifica' }).click(); await w(1200);
    for (const k of ['Lettura pulita', 'Organico', 'Compatto', 'Esplorazione densa', 'Arioso', 'Elastico']) { await p.locator('.pers-c', { hasText: k }).click(); const t = await untilRest(18000); await w(500); console.log(k.padEnd(18), t, await ev(() => { const G = window.__fub.G; return 'k ' + G.cam.k.toFixed(2) + ' · nomi ' + G.lab.size + ' di ' + G.w.n; })); await shot(`preset-${k.split(' ')[0].toLowerCase()}-${scheme}`); }
    await p.locator('.pers-c', { hasText: 'Organico' }).click(); await untilRest();
    await p.click('[data-gact="adv"]'); await w(300); await p.locator('.gsec[data-gsec="archi"] .gsec-h').click(); await w(300);
    await p.locator('[data-arrows] button', { hasText: 'Sempre' }).click(); await w(700); await shot(`preset-frecce-${scheme}`);
  },
  /* il grafo: quiete, il nuovo passaggio del puntatore, la plancia (preset, quattro comandi, avanzate), gli estremi, strumenti, tempo, carico */
  async motore() {
    const g = () => ev(() => { const G = window.__fub.G, w = G.w; return { n: w.n, m: w.m, fermo: G.asleep, alpha: +w.alpha.toFixed(3), vmax: Math.round(w.vmax), ms: +G.ms.toFixed(2), eco: w.eco, k: +G.cam.k.toFixed(2), preset: G.conf.preset, fase: G.phase }; });
    const untilRest = async (max = 16000) => { const t0 = Date.now(); while (Date.now() - t0 < max) { if (await ev(() => window.__fub.G.asleep)) return ((Date.now() - t0) / 1000).toFixed(1) + ' s'; await w(200); } return 'non si ferma in ' + max / 1000 + ' s'; };
    /* il tremore, misurato nella pagina: per un secondo, quante volte un nodo inverte la marcia e a che velocità va */
    const jitter = () => ev(() => new Promise((res) => { const G = window.__fub.G, W = G.w, n = W.n, px = Float32Array.from(W.x), py = Float32Array.from(W.y), dx = new Float32Array(n), dy = new Float32Array(n); let f = 0, c = 0, v = 0, k = 0; const tick = () => { for (let i = 0; i < n; i++) { const ax = W.x[i] - px[i], ay = W.y[i] - py[i]; if (ax * dx[i] + ay * dy[i] < 0 && ax * ax + ay * ay > 1e-4) f++; c++; v += Math.hypot(ax, ay) * 60; dx[i] = ax; dy[i] = ay; px[i] = W.x[i]; py[i] = W.y[i]; } if (++k < 60) requestAnimationFrame(tick); else res(`inversioni ${(100 * f / c).toFixed(0)}% · ${(v / c).toFixed(1)} px/s`); }; requestAnimationFrame(tick); }));
    const knob = async (k, to) => { const el = p.locator(`.knob[data-knob="${k}"] input`); await el.focus(); await p.keyboard.press(to === 'max' ? 'End' : to === 'min' ? 'Home' : to); await w(120); };
    await p.click('#views-ribbon [data-panel="grafo"]'); await w(400);
    console.log('aperto, si ferma dopo', await untilRest(), JSON.stringify(await g())); await shot(`motore-esplora-${scheme}`);
    const pos = () => ev(() => Array.from(window.__fub.G.w.x.slice(0, 12)).map((v) => v.toFixed(2)).join(','));
    const a = await pos(); await w(1200); console.log('a riposo resta ferma:', a === await pos());
    const st = await p.locator('.gstage').boundingBox(), at = (id) => ev((id) => { const G = window.__fub.G, i = G.idx.get(id); return [(G.w.x[i] - G.cam.x) * G.cam.k + G.W / 2, (G.w.y[i] - G.cam.y) * G.cam.k + G.H / 2]; }, id);
    /* il passaggio del puntatore: a fotogrammi, poi acceso; il resto del grafo non si spegne */
    let q = await at('prestiti'); await p.mouse.move(st.x + q[0] + 60, st.y + q[1] + 60); await w(300); await p.mouse.move(st.x + q[0], st.y + q[1]);
    for (const ms of [40, 90, 180]) { await w(ms === 40 ? 40 : ms === 90 ? 50 : 90); await shot(`motore-passa-${ms}-${scheme}`); }
    await w(500); await shot(`motore-passa-${scheme}`); console.log('acceso:', await ev(() => { const G = window.__fub.G; return [G.hl.length, G.hl[0] && +G.hl[0].v.toFixed(2), G.lit]; }));
    q = await at('mostra'); await p.mouse.move(st.x + q[0], st.y + q[1]); await w(90); await shot(`motore-cambio-${scheme}`); await w(600);
    /* un nodo trascinato e lasciato: torna, e il grafo si riferma */
    q = await at('prestiti'); await p.mouse.move(st.x + q[0], st.y + q[1]); await p.mouse.down(); await p.mouse.move(st.x + q[0] + 120, st.y + q[1] - 90, { steps: 6 }); await w(120); await shot(`motore-trascina-${scheme}`); await p.mouse.up();
    console.log('dopo un trascinamento si riferma in', await untilRest());
    await p.fill('#g-filter', 'ri'); await w(500); await shot(`motore-filtro-${scheme}`); await p.fill('#g-filter', ''); await w(300);
    await p.click('.pane .mode-btn'); await w(250); await p.locator('.context-menu button', { hasText: 'Modifica' }).click(); await w(1500); await shot(`motore-plancia-${scheme}`);
    console.log('plancia: avanzate chiuse?', await ev(() => !document.querySelector('.adv-b')), '· preset:', await ev(() => [...document.querySelectorAll('.pers-c b')].map((b) => b.textContent).join(', ')));
    for (const k of ['Lettura pulita', 'Compatto', 'Esplorazione densa', 'Arioso', 'Elastico', 'Organico']) { await p.locator('.pers-c', { hasText: k }).click(); console.log(k.padEnd(18), 'si ferma in', await untilRest(18000)); if (k !== 'Organico') await shot(`motore-preset-${k.split(' ')[0].toLowerCase()}-${scheme}`); }
    /* gli estremi: la rigidità al massimo, da sola e con lo smorzamento al massimo e gli snodi leggeri */
    await knob('springStiffness', 'max'); await w(1500); console.log('rigidità al massimo:', await jitter(), '· si ferma in', await untilRest()); await shot(`motore-rigido-${scheme}`);
    console.log('  personalizzato:', await ev(() => [window.__fub.G.conf.preset, document.querySelector('[data-custom]').textContent.trim()]));
    await p.click('[data-gact="adv"]'); await w(400); await shot(`motore-avanzate-${scheme}`);
    await p.locator('.gsec[data-gsec="legami"] .gsec-h').click(); await w(300); await knob('springDamping', 'max'); await knob('degreeWeight', 'min'); await w(1500); console.log('  con smorzamento al massimo e snodi leggeri:', await jitter(), '· si ferma in', await untilRest()); await shot(`motore-avanzate-legami-${scheme}`);
    await p.locator('.gsec[data-gsec="forze"] .gsec-h').click(); await w(300); await knob('gravity', 'max'); await knob('repulsion', 'min'); await knob('baseLength', 'min'); await w(2500); console.log('  e richiamo al massimo, repulsione e lunghezza al minimo:', await jitter(), '· si ferma in', await untilRest()); await shot(`motore-mucchio-${scheme}`);
    await p.locator('[data-reset]').click(); await w(600); console.log('reimposta:', await ev(() => [window.__fub.G.conf.preset, window.__fub.G.conf.physics.springStiffness, document.querySelector('[data-custom]').hidden]), '· si ferma in', await untilRest());
    /* l'agitazione: salendo, il comportamento cambia da solo */
    for (const [n, label] of [[45, 'poca'], [40, 'media'], [60, 'tanta']]) { const el = p.locator('.knob[data-knob="temperature"] input'); await el.focus(); for (let i = 0; i < n; i++) await p.keyboard.press('ArrowRight'); await w(4200); console.log(`agitazione ${label}:`, await ev(() => [window.__fub.G.conf.physics.temperature, document.querySelector('.knob[data-knob="temperature"] output').textContent, window.__fub.G.phase, window.__fub.G.ema && +window.__fub.G.ema.d.toFixed(2), Math.round(Math.sqrt(window.__fub.G.w.t2)) + ' px/s'])); if (label !== 'media') await shot(`motore-agitato-${label}-${scheme}`); }
    await knob('springStiffness', 'min'); await p.locator('.gsec[data-gsec="moto"] .gsec-h').click(); await w(300); await knob('friction', 'min'); await w(5000); console.log('legami sciolti e attrito al minimo:', await ev(() => [window.__fub.G.phase, window.__fub.G.ema && +window.__fub.G.ema.d.toFixed(2), window.__fub.G.conf.physics.friction])); await shot(`motore-disperso-${scheme}`);
    await p.locator('[data-reset]').click(); await w(500);
    /* uno strumento, il tempo */
    await p.locator('.gsec[data-gsec="strumenti"] .gsec-h').click(); await w(300);
    await p.locator('.tool-c', { hasText: 'Calamita' }).click(); await ev(() => window.scrollTo(0, 0)); await w(200); const s2 = await p.locator('.gstage').boundingBox(); st.x = s2.x; st.y = s2.y; await p.mouse.move(st.x + 260, st.y + 300); await p.mouse.down(); await w(900); console.log('calamita:', await ev(() => window.__fub.G.w.tool && window.__fub.G.w.tool.kind)); await p.mouse.up(); await w(200);
    await p.locator('.tool-c', { hasText: 'Onda' }).click(); await ev(() => window.scrollTo(0, 0)); await w(200); await p.mouse.click(st.x + 300, st.y + 260); await w(150); console.log('onda:', await ev(() => window.__fub.G.ripples.length));
    await p.locator('.tool-c', { hasText: 'Mano' }).click();
    await p.click('[data-gact="pause"]'); await w(300); const b0 = await pos(); await w(600); console.log('in pausa resta ferma:', b0 === await pos()); await p.click('[data-gact="step"]'); await w(200); console.log('un passo la muove:', b0 !== await pos()); await p.click('[data-gact="pause"]');
    /* la prova di carico */
    await p.locator('.gsec[data-gsec="motore"] .gsec-h').click(); await w(300);
    for (const n of ['2 000', '20 000']) { await p.locator('[data-loads] button', { hasText: n }).click(); await w(6000); console.log('organico', n.padStart(6), JSON.stringify(await g())); await shot(`motore-carico-${n.replace(' ', '')}-${scheme}`); }
    await p.locator('[data-loads] button', { hasText: 'Il vault' }).click(); await w(800); console.log('tornato al vault, si ferma in', await untilRest(), JSON.stringify(await g()));
  },
  async dbgpausa() {
    await p.click('#views-ribbon [data-panel="grafo"]'); await w(1500);
    await p.click('.pane .mode-btn'); await w(250); await p.locator('.context-menu button', { hasText: 'Modifica' }).click(); await w(1200);
    await p.locator('.state-c', { hasText: 'Gas' }).click(); await w(800);
    console.log('prima:', await ev(() => [window.__fub.G.paused, document.querySelector('[data-gact="pause"]').getAttribute('aria-pressed'), document.querySelectorAll('[data-gact="pause"]').length]));
    console.log('quante volte cambia:', await ev(() => { const G = window.__fub.G; let c = [], v = G.paused; Object.defineProperty(G, 'paused', { get: () => v, set: (x) => { c.push(String(x) + ' ' + (new Error().stack.split('\n')[2] || '').trim().slice(0, 90)); v = x; }, configurable: true }); document.querySelector('[data-gact="pause"]').click(); return c; }));
    console.log('clic diretto:', await ev(() => { const b = document.querySelector('[data-gact="pause"]'); b.click(); const x = window.__fub.G.paused; return [x, b.isConnected, b.closest('.gbench') !== null]; }));
    await w(300);
    console.log('dopo:', await ev(() => [window.__fub.G.paused, document.querySelector('[data-gact="pause"]').getAttribute('aria-pressed'), document.querySelector('[data-gact="step"]').disabled]));
  },
  async dbgling() {
    const g = () => ev(() => { const q = document.querySelector('.pane'), t = q.querySelector('.tab[aria-selected="true"]').getBoundingClientRect(), tp = q.querySelector('.tab-paper').getBoundingClientRect(); return { tab: [Math.round(t.left), Math.round(t.width)], carta: [Math.round(tp.left), Math.round(tp.width)], stile: q.querySelector('.tab-paper').style.cssText.slice(0, 90) }; });
    await p.click('#views-ribbon [data-panel="scrivania"]'); await w(60); console.log('60ms', JSON.stringify(await g())); await w(1200); console.log('fine', JSON.stringify(await g()));
    await p.click('#views-ribbon [data-panel="grafo"]'); await w(1500); console.log('grafo', JSON.stringify(await g()));
    await p.click('#cambio [data-v="sfuma"]'); await p.locator('.tablist .tab', { hasText: 'Benvenuto' }).click(); await w(900); console.log('sfuma', JSON.stringify(await g()));
  },
  async dbgtab() {
    await p.locator('#mtabs .mtab-add').click(); await w(300); await p.keyboard.type('Prova'); await p.keyboard.press('Enter'); await w(400);
    console.log(await ev(() => ({ tab: window.__fub.S.margin.tab, html: document.querySelector('#mtabs').innerHTML.replace(/<svg.*?<\/svg>/g, '§').slice(0, 900), act: document.activeElement.className })));
    await p.locator('#mtabs .mtab').nth(0).click(); await w(600);
    console.log(await ev(() => ({ tab: window.__fub.S.margin.tab, boxes: document.querySelectorAll('#stack > .box').length, act: document.activeElement.className })));
  },
  /* la Scrivania a due colonne: un riquadro portato nell'altra colonna, l'altezza con le guide, il divisore, togli e rimetti; poi il foglio vuoto */
  async scrivania() {
    await p.click('#views-ribbon [data-panel="scrivania"]'); await w(900); await shot(`scrivania-${scheme}`);
    const order = () => ev(() => window.__fub.DESK.cols.map((c) => c.map((t) => t.id + ':' + t.h).join(' ')).join('  |  ') + '   · sul foglio: ' + [...document.querySelectorAll('.d-col')].map((c) => [...c.querySelectorAll(':scope > .tile')].map((e) => e.dataset.tile + '=' + e.offsetHeight).join(' ')).join(' | '));
    console.log('riquadri:', await order());
    const h = await p.locator('.tile[data-tile="tasks"] .box-h').boundingBox();
    await p.mouse.move(h.x + 90, h.y + 16); await w(250); await shot(`scrivania-passa-${scheme}`);
    await p.mouse.down(); await p.mouse.move(h.x + 110, h.y - 20, { steps: 4 }); await w(300); await shot(`scrivania-mano-1-${scheme}`);
    const r = await p.locator('.tile[data-tile="recent"]').boundingBox();
    await p.mouse.move(r.x + r.width / 2, r.y + 20, { steps: 10 }); await w(450); await shot(`scrivania-mano-2-${scheme}`);
    await p.mouse.up(); await w(800); console.log('compiti nell\'altra colonna:', await order()); await shot(`scrivania-posato-${scheme}`);
    /* l'altezza di «Recenti», con le guide */
    const sz = await p.locator('.tile[data-tile="recent"] .box-size').boundingBox(); await p.mouse.move(sz.x + 120, sz.y + 5); await w(300); await shot(`scrivania-bordo-${scheme}`); await p.mouse.down();
    const seen = []; for (let dy = -8; dy >= -200; dy -= 8) { await p.mouse.move(sz.x + 120, sz.y + 5 + dy); await w(30); const g = await ev(() => { const m = document.querySelector('.dguide'); return m.hidden ? '' : m.textContent; }); if (g && seen[seen.length - 1] !== g) { seen.push(g); if (seen.length === 2) await shot(`scrivania-guida-${scheme}`); } }
    console.log('guide incontrate:', seen.join(' | ')); await p.mouse.up(); await w(300); console.log('dopo:', await order());
    await p.locator('.tile[data-tile="recent"] .box-size').dblclick(); await w(600); console.log('doppio clic:', await order());
    /* il divisore fra le colonne */
    const sp = await p.locator('.d-split').boundingBox(); await p.mouse.move(sp.x + 7, sp.y + 60); await p.mouse.down(); await p.mouse.move(sp.x + 7 + 110, sp.y + 60, { steps: 5 }); await p.mouse.up(); await w(300);
    console.log('colonne:', await ev(() => [window.__fub.DESK.split.toFixed(2), ...[...document.querySelectorAll('.d-col')].map((c) => Math.round(c.getBoundingClientRect().width))])); await shot(`scrivania-colonne-${scheme}`);
    await p.locator('.d-split').dblclick(); await w(900);
    /* dai tasti, dal menu, togli e rimetti */
    await p.locator('.tile[data-tile="base"] .box-grip').focus(); await p.keyboard.press('Control+Shift+ArrowRight'); await w(600); console.log('Ctrl Maiusc →:', await order());
    await p.locator('.tile[data-tile="pinned"] [data-tile-menu]').click({ force: true }); await w(250); await shot(`scrivania-menu-${scheme}`); await p.locator('.context-menu button', { hasText: 'Togli dalla Scrivania' }).click(); await w(700); console.log('senza appuntate:', await order()); await p.mouse.move(700, 300); await w(300); await shot(`scrivania-colonna-vuota-${scheme}`);
    await p.locator('.d-scroll').first().evaluate((e) => { e.scrollTop = e.scrollHeight; }); await w(300);
    await p.locator('[data-desk-show="pinned"]').click(); await w(700); console.log('rimesse:', await order());
    console.log('salvata:', await ev(() => new Promise((r) => setTimeout(() => r(localStorage.getItem('fub-sim-scrivania-1')), 400))));
    await p.locator('.tile[data-tile="tasks"] .d-task').first().click(); await w(400); console.log('compito spuntato:', await ev(() => [...window.__fub.doneTodo].length));
    /* due fogli: la Scrivania stretta mette le colonne una sotto l'altra */
    await rowOf('Allestimento').click({ button: 'right' }); await w(200); await p.locator('.context-menu button', { hasText: 'Apri accanto' }).click(); await w(1300); await shot(`scrivania-due-${scheme}`);
    console.log('stretta:', await ev(() => [...document.querySelectorAll('.d-col')].map((c) => Math.round(c.getBoundingClientRect().left) + '/' + Math.round(c.getBoundingClientRect().width)).join(' ')));
    /* il foglio vuoto: chiuse tutte le linguette di un foglio solo */
    await p.keyboard.press('Control+\\'); await w(1200);
    for (let i = 0; i < 8; i++) { const x = p.locator('.pane .tab[data-nid]').first(); if (!(await x.count())) break; await x.click({ button: 'middle' }); await w(400); }
    await w(500); await shot(`vuoto-${scheme}`); console.log('foglio vuoto:', await ev(() => window.__fub.PANES.map((q) => [q.kind, q.active, q.tabs.length])));
    await p.locator('.desk-view.empty .d-row').first().click(); await w(700); console.log('ripreso:', await ev(() => window.__fub.PANES.map((q) => [q.kind, q.active, q.tabs.length])));
  },
  async appunti() {
    const y = await p.evaluate(() => document.querySelector('#appunti').getBoundingClientRect().top + scrollY);
    await p.evaluate((y) => scrollTo(0, y - 20), y); await w(300);
    await p.screenshot({ path: `${S}/shots/appunti-${scheme}.png` });
  },
  async pagina() {
    await p.screenshot({ path: `${S}/shots/pagina-${scheme}.png`, fullPage: true });
    console.log('pagina:', await ev(() => [document.documentElement.scrollWidth, innerWidth, document.querySelector('#app').offsetWidth]));
  },
  /* l'idioma di oggi: il vassoio della nota e quello del grafo */
  async idioma() {
    await shot(`idioma-nota-${scheme}`);
    await p.click('#views-ribbon [data-panel="grafo"]'); await w(1600); await shot(`idioma-grafo-${scheme}`);
    await p.click('.pane .mode-btn'); await w(250); await p.locator('.context-menu button', { hasText: 'Modifica' }).click(); await w(900); await shot(`idioma-grafo-mod-${scheme}`);
  },
  };
};
