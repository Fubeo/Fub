// Le scene del foglio di calcolo (versione 13).
export default ({ p, app, shot, clip, w, S, scheme }) => {
  const F = (fn, ...a) => p.evaluate(fn, ...a);
  const ID = 'xlsx-conti';
  const open = async () => { await F((id) => window.__fub.show(id), ID); await w(1000); };
  const sec = async (id) => { await p.locator(`.pane[data-focus] .of-tab[data-sec="${id}"]`).click(); await w(450); };
  const more = async (name) => { await p.locator('.pane[data-focus] .xl [data-more]').click(); await w(350); await p.locator('.context-menu').getByText(name, { exact: true }).click(); await w(400); };
  // un comando del vassoio: se a questa larghezza è finito in «Altro», lo si prende da lì
  const run = async (id) => { const b = cmd(id); if (await b.isVisible()) { await b.click(); } else { await more(await b.getAttribute('aria-label')); } };
  const cmd = (id) => p.locator(`.pane[data-focus] .xl [data-c="${id}"]:not([data-arrow])`).first();
  // il centro di una cella, in coordinate della pagina
  const at = (a1) => F(([id, a1]) => { const x = window.__fub.XL[id], m = /^([A-Z])(\d+)$/.exec(a1), c = m[1].charCodeAt(0) - 65, r = Number(m[2]) - 1, b = x.body.getBoundingClientRect(); const fx = c < x.fc ? 0 : x.sx, fy = r < x.fr ? 0 : x.sy; return { x: b.left + x.hw + (x.cx[c] + x.cx[c + 1]) / 2 - fx, y: b.top + x.hh + (x.ry[r] + x.ry[r + 1]) / 2 - fy }; }, [ID, a1]);
  const click = async (a1, o = {}) => { const q = await at(a1); await p.mouse.click(q.x, q.y, o); await w(o.wait || 220); };
  const st = (extra = '') => F(([id, extra]) => { const x = window.__fub.XL[id], sh = x.wb.sheets[x.wb.active], s = x.sel; const k = (r, c) => r * 32 + c, v = x.wb.vals[x.wb.active].get(k(s.ar, s.ac)); const o = { sheet: sh.name, sel: `${String.fromCharCode(65 + Math.min(s.c, s.c2))}${Math.min(s.r, s.r2) + 1}:${String.fromCharCode(65 + Math.max(s.c, s.c2))}${Math.max(s.r, s.r2) + 1}`, act: `${String.fromCharCode(65 + s.ac)}${s.ar + 1}`, v: v === undefined ? null : v, fx: x.fin.value, ed: x.ed ? x.ed.kind : '', hi: x.hi, n: x.hist.length, hid: x.hid.size, focus: document.activeElement === x.inp ? 'cella' : document.activeElement === x.fin ? 'barra' : (document.activeElement && document.activeElement.className) || '?' }; if (extra) o.extra = eval(extra); return o; }, [ID, extra]);
  const log = async (t, extra) => console.log(t, JSON.stringify(await st(extra)));
  return {
    async xl() {
      await open(); await log('aperto', '({ W: x.W, H: x.H, bar: x.bar.el.offsetHeight, fx: x.el.querySelector(".xl-fx").offsetHeight, foot: x.el.querySelector(".xl-foot").offsetHeight, tabs: x.tabs.children.length, words: document.querySelector(".status-words").textContent, kind: window.__fub.PANES ? "" : "" })');
      await shot(`xl-${scheme}`);
    },
    async xlsez() { await open(); for (const s of ['home', 'insert', 'formulas', 'data', 'review', 'view', 'table']) { await sec(s); await clip(`xl-sez-${s}-${scheme}`, 250, 40, 1180, 40); } },
    /* la selezione, la tastiera, la scrittura di una formula */
    async xlscrivi() {
      await open(); await click('E8'); await log('clic E8');
      await p.keyboard.press('ArrowDown'); await p.keyboard.press('Shift+ArrowDown'); await p.keyboard.press('Shift+ArrowRight'); await w(400); await log('estesa'); await shot(`xl-sel-${scheme}`);
      await click('B16'); await p.keyboard.type('=SOM'); await w(350); await shot(`xl-completa-${scheme}`); await p.keyboard.press('Tab'); await w(200); await log('completata');
      const a = await at('E5'), b = await at('E9'); await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(b.x, b.y, { steps: 6 }); await p.mouse.up(); await w(300); await log('puntato'); await shot(`xl-formula-${scheme}`);
      await p.keyboard.type(')*2'); await p.keyboard.press('Enter'); await w(500); await log('confermata'); await click('B16'); await log('B16'); await shot(`xl-scritta-${scheme}`);
      await p.keyboard.press('Control+z'); await w(400); await log('annullata'); await p.keyboard.press('Control+y'); await w(400); await log('ripetuta');
      await click('B17'); await p.keyboard.type('=1/0'); await p.keyboard.press('Enter'); await w(300); await click('B17'); await log('errore'); await click('B18'); await p.keyboard.type('=SOMMA(1;'); await p.keyboard.press('Enter'); await w(300); await log('formula rotta'); await shot(`xl-errore-${scheme}`); await p.keyboard.press('Escape'); await w(200);
    },

    /* il formato: grassetto, valuta, decimali, colori, bordi */
    async xlformato() {
      await open(); await click('D16'); await p.keyboard.down('Shift'); await click('E20'); await p.keyboard.up('Shift'); await log('D16:E20', 'x.stats.textContent');
      await p.keyboard.press('Control+b'); await w(200); await run('fill'); await w(300); await log('grassetto+riempimento', 'JSON.stringify(sh.cells[k(15,3)].s)');
      if (await p.locator('.pane[data-focus] .xl [data-c="ink"][data-arrow]').isVisible()) { await p.locator('.pane[data-focus] .xl [data-c="ink"][data-arrow]').click(); await w(350); await shot(`xl-colori-${scheme}`); await p.locator('.of-sw').nth(5).click(); await w(300); } await log('inchiostro', 'JSON.stringify(sh.cells[k(15,3)].s)');
      await p.locator('.pane[data-focus] .xl [data-more]').click(); await w(400); await shot(`xl-altro-${scheme}`); await p.keyboard.press('Escape'); await w(250); await p.keyboard.press('Control+Shift+7'); await w(300); await log('bordi', 'JSON.stringify(sh.cells[k(15,3)].s.bd)');
      await click('C5'); await run('fmt'); await w(350); await shot(`xl-formati-${scheme}`); await p.locator('.of-opt').filter({ hasText: 'Valuta' }).click(); await w(300); await log('valuta', 'JSON.stringify(sh.cells[k(4,2)].s)');
      await p.keyboard.press('Control+z'); await w(300); await p.keyboard.press('Control+Shift+5'); await w(300); await log('percento', 'JSON.stringify(sh.cells[k(4,2)].s)'); await p.keyboard.press('Control+z'); await w(300);
      await click('A16'); await shot(`xl-formato-${scheme}`);
    },
    /* ordinare, filtrare, i doppi */
    async xldati() {
      await open(); await click('E7'); await sec('data'); await run('d-za'); await w(140); await shot(`xl-ordina-corsa-${scheme}`); await w(700); await log('ordinato', '[5,6,7,8,9,10,11,12,13,14].map((r) => x.wb.vals[0].get(k(r-1,4))).join(" ") + " | " + sh.cells[k(4,4)].f');
      await shot(`xl-ordinato-${scheme}`); await p.keyboard.press('Control+z'); await w(500); await log('annullato', 'sh.cells[k(4,0)].v');
      const q = await at('B4'); await p.mouse.click(q.x + 40, q.y); await w(450); await shot(`xl-filtro-${scheme}`);
      await p.locator('.xl-fo[data-v="Grafica"]').click(); await w(200); await p.locator('.xl-fo[data-v="Trasporti"]').click(); await w(400); await log('filtrato', 'JSON.stringify(sh.filter.off) + " " + x.stats.textContent'); await shot(`xl-filtrato-${scheme}`);
      await p.keyboard.press('Escape'); await w(400); await log('chiuso il filtro'); await click('E16'); await log('imponibile');
      await p.keyboard.press('Control+z'); await w(400); await log('filtro annullato');
      await click('A16'); await p.keyboard.type('Casse su misura'); await p.keyboard.press('Enter'); await click('A6'); await run('d-dup'); await w(500); await log('doppi'); 
    },
    /* tabelle, formattazione condizionale, riga totale */
    async xltabella() {
      await open(); await sec('home'); await click('C8'); await more('Formattazione condizionale'); await shot(`xl-cond-${scheme}`); await p.keyboard.press('Escape'); await w(200);
      await sec('table'); await run('t-total'); await w(600); await log('riga totale', 'JSON.stringify(sh.tables[0]) + " " + JSON.stringify(sh.cells[k(14,4)]) + " " + x.wb.vals[0].get(k(14,4)) + " imp=" + sh.cells[k(16,4)].f');
      await run('t-style'); await w(400); await shot(`xl-stili-${scheme}`); await p.locator('.xl-gt').nth(3).click(); await w(500); await shot(`xl-tabella-${scheme}`);
      await run('t-band'); await w(300); await run('t-total'); await w(400); await log('tolta', 'JSON.stringify(sh.tables[0]) + " imp=" + sh.cells[k(15,4)].f + " r15=" + JSON.stringify(sh.cells[k(14,0)] || null)');
    },

    /* commenti: il cartellino al passaggio, il filo, uno nuovo */
    async xlcommenti() {
      await open(); const q = await at('D11'); await p.mouse.move(q.x, q.y); await w(700); await shot(`xl-nota-${scheme}`);
      await click('D11'); await p.keyboard.press('Shift+F2'); await w(500); await p.keyboard.type('Sì, confermate.'); await shot(`xl-filo-${scheme}`); await p.keyboard.press('Enter'); await w(600); await log('risposta', 'JSON.stringify(sh.cells[k(10,3)].cm.replies)');
      await p.keyboard.press('Escape'); await w(300); await click('E18'); await sec('review'); await run('r-new'); await w(300); await p.keyboard.type('Da far vedere a Marta.'); await p.keyboard.press('Enter'); await w(700); await log('nuovo', 'Object.keys(sh.cells).filter((q) => sh.cells[q].cm).length + " " + document.querySelectorAll(".dx-card").length');
      await run('r-next'); await w(600); await log('successivo'); await shot(`xl-commenti-${scheme}`); await p.keyboard.press('Escape'); await w(300); await log('dopo esc');
    },
    /* trova e sostituisci */
    async xltrova() {
      await open(); await click('A1'); await p.keyboard.press('Control+f'); await w(350); await p.keyboard.type('graf'); await w(500); await log('trova', 'x.find.hits.length + " " + x.find.i'); await shot(`xl-trova-${scheme}`);
      await p.keyboard.press('Enter'); await w(250); await log('successivo', 'x.find.i'); await p.keyboard.press('Control+h'); await w(350); await p.keyboard.type('Stampa'); await shot(`xl-sostituisci-${scheme}`); await p.locator('.of-find [data-f="all"]').click(); await w(600); await log('sostituite', 'sh.cells[k(9,1)].v + " " + (x.find ? x.find.hits.length : "chiuso")');
      await p.keyboard.press('Escape'); await w(300); await log('chiuso', '!!x.find');
    },
    /* i fogli: cambiare, rinominare, aggiungere, il menu */
    async xlfogli() {
      await open(); await p.locator('.xl-st[data-si="1"]').click(); await w(700); await log('prestiti'); await shot(`xl-prestiti-${scheme}`);
      await p.locator('.xl-st[data-si="2"]').click(); await w(700); await log('riepilogo', 'JSON.stringify([...x.wb.vals[2]].slice(0, 12))'); await shot(`xl-riepilogo-${scheme}`);
      await p.locator('.xl-st[data-si="0"]').dblclick(); await w(300); await p.keyboard.type('Conti mostra'); await shot(`xl-rinomina-${scheme}`); await p.keyboard.press('Enter'); await w(500); await log('rinominato', 'x.wb.sheets.map((q) => q.name).join("|") + " " + x.wb.sheets[2].cells[k(3,1)].f');
      await p.locator('.xl-add').click(); await w(600); await log('aggiunto', 'x.wb.sheets.map((q) => q.name).join("|")');
      await p.locator('.xl-st[data-si="1"]').click({ button: 'right' }); await w(400); await shot(`xl-menu-foglio-${scheme}`); await p.keyboard.press('Escape'); await w(200);
      await p.keyboard.press('Control+z'); await w(500); await log('annullato', 'x.wb.sheets.map((q) => q.name).join("|")');
    },
    /* tasto destro, maniglia di riempimento, somma automatica, blocco dei riquadri */
    async xlvarie() {
      await open(); await click('A8', { button: 'right' }); await w(400); await shot(`xl-ctx-${scheme}`); await p.keyboard.press('Escape'); await w(200);
      const h = await F(([id]) => { const x = window.__fub.XL[id], b = x.body.getBoundingClientRect(); return { x: b.left + x.hw + x.cx[1] - x.sx - 1, y: b.top + x.hh + x.ry[8] - x.sy - 1 }; }, [ID]); await click('A8'); 
      await click('A16'); await p.keyboard.type('lunedì'); await p.keyboard.press('Enter'); await click('A16'); const f = await F(([id]) => { const x = window.__fub.XL[id], b = x.body.getBoundingClientRect(); return { x: b.left + x.hw + x.cx[1] - x.sx - 1, y: b.top + x.hh + x.ry[16] - x.sy - 1 }; }, [ID]);
      const t = await at('A20'); await p.mouse.move(f.x, f.y); await p.mouse.down(); await p.mouse.move(t.x, t.y, { steps: 5 }); await w(200); await shot(`xl-riempi-corsa-${scheme}`); await p.mouse.up(); await w(500); await log('serie', '[15,16,17,18,19].map((r) => sh.cells[k(r,0)] && sh.cells[k(r,0)].v).join(" ")');
      await click('E15'); await p.keyboard.press('Alt+='); await w(400); await log('somma automatica'); await shot(`xl-somma-${scheme}`); await p.keyboard.press('Enter'); await w(400); await click('E15'); await log('E15');
      await click('B6'); await sec('view'); await run('v-freeze'); await w(350); await shot(`xl-blocca-menu-${scheme}`); await p.locator('.context-menu [role="menuitem"]').first().click(); await w(400); await F(([id]) => { const x = window.__fub.XL[id]; x.scroll.scrollTop = 220; x.scroll.scrollLeft = 150; }, [ID]); await w(500); await log('bloccato', 'sh.fr + " " + sh.fc + " " + x.sy + " " + x.sx'); await shot(`xl-bloccato-${scheme}`);
      void h;
    },
    /* lo zoom, la Visualizzazione */
    async xlvista() {
      await open(); await p.locator('.pane[data-focus] .xl [data-c="zoom"]').click(); await w(400); await shot(`xl-zoom-${scheme}`); await p.keyboard.press('Escape'); await w(200);
      await F(([id]) => { const x = window.__fub.XL[id]; xlZoomSet(x, 1.4); }, [ID]).catch(() => {}); await F(([id]) => { const f = window.__fub; f.setMode && f.setMode(f.focus(), 'visualizzazione'); }, [ID]); await w(600); await log('visualizzazione', 'x.mode'); await click('C6'); await p.keyboard.type('9'); await w(500); await log('scrivere in visualizzazione', 'sh.cells[k(5,2)].v'); await shot(`xl-visualizzazione-${scheme}`);
    },

    /* la miniatura nel selettore dei file, e il foglio accanto al documento */
    async xlsw() { await open(); await F(() => window.__fub.show('docx-lettera')); await w(700); await F(() => window.__fub.openSwitcher()); await w(700); await shot(`xl-sw-${scheme}`); await p.keyboard.press('Escape'); await w(300); },
    async xldue() { await open(); await F(() => window.__fub.openBeside('docx-lettera')); await w(1200); await shot(`xl-due-${scheme}`); },

    async xlnote() { const el = p.locator('#appunti .regola').first(); await el.scrollIntoViewIfNeeded(); await w(300); await el.screenshot({ path: `${S}/shots/xl-note-${scheme}.png` }); },

    /* «Aiuti dei tasti»: minimale di serie, la riga torna dalle Impostazioni */
    async tasti() {
      const foot = () => F(() => { const f = document.querySelector('.sw-foot'), k = document.querySelector('.win-k .k-foot'); return { keys: document.documentElement.dataset.keys, sw: f ? getComputedStyle(f).display : null, k: k ? getComputedStyle(k).display : null }; });
      await F(() => window.__fub.show('mostra')); await w(500); await F(() => window.__fub.openSwitcher()); await w(600); console.log('minimale', JSON.stringify(await foot())); await shot(`tasti-min-${scheme}`); await p.keyboard.press('Escape'); await w(300);
      await F(() => window.__fub.show('impostazioni')); await w(700); await F(() => window.__fub.setGo('finestra')); await w(700);
      const it = p.locator('.set-item[data-k="chrome.keys"]'); await it.scrollIntoViewIfNeeded(); await w(300); await shot(`tasti-voce-${scheme}`);
      await it.locator('[data-v="show"]').click(); await w(400); await shot(`tasti-voce2-${scheme}`);
      await F(() => window.__fub.openSwitcher()); await w(600); console.log('in vista', JSON.stringify(await foot())); await shot(`tasti-vista-${scheme}`); await p.keyboard.press('Escape'); await w(300);
      await it.locator('[data-set-undo]').click().catch(() => {}); await w(300); console.log('azzerata', JSON.stringify(await foot()));
    },

    async tastik() { await F(() => window.__fub.show('mostra')); await w(500); await p.keyboard.press('Control+o'); await w(600); console.log('lanciatore', JSON.stringify(await F(() => { const k = document.querySelector('.k-foot'); return k ? [getComputedStyle(k).display, k.closest('[class*="win-k"]') ? 'win-k' : 'altro'] : null; }))); await shot(`tasti-k-${scheme}`); await p.keyboard.press('Escape'); },

    /* la riga sotto al foglio: non c'è; torna coi suggerimenti di tasti; le statistiche stanno nel menu del pannello */
    async stato() {
      const fit = () => F(() => { const s = document.querySelector('#pane-status'); return [s.dataset.fit, getComputedStyle(s).display, Math.round(s.getBoundingClientRect().height)]; });
      await F(() => window.__fub.show('mostra')); await w(600); console.log('nota', JSON.stringify(await fit()));
      await p.locator('.pane[data-focus] [data-act="pane-menu"]').click(); await w(400); await shot(`stato-menu-${scheme}`); await p.keyboard.press('Escape'); await w(200);
      await F(() => { document.querySelector('#win').dataset.hints = 'on'; }); await w(400); console.log('suggerimenti', JSON.stringify(await fit())); await shot(`stato-tasti-${scheme}`);
      await F(() => { document.querySelector('#win').dataset.hints = 'off'; }); await w(300); console.log('spenti', JSON.stringify(await fit()));
      await F(() => window.__fub.show('xlsx-conti')); await w(700); await p.locator('.pane[data-focus] [data-act="pane-menu"]').click(); await w(400); await shot(`stato-menu-xl-${scheme}`); await p.keyboard.press('Escape');
    },
  };
};
