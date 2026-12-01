/* ——— v43: «Esporta» nello spazio PDF chiede prima dove scrivere ———
   Destinazione: export/space.ts (exportNow, options.exportPdf), export/toolbar.ts (il bottone «Esporta»),
   state/document-controller.ts (lo spazio della nota e l'export senza finestra, startHeadlessExport), ui/dialogs.ts
   (la cornice del dialogo, la stessa di v42), ui/path-fields.ts (i campi con «Scegli…»).
   Nell'app di oggi lo spazio della nota non riceve exportPdf: «Esporta» apre la stampa del sistema e l'avviso
   pdf_export.via_print dice di scegliere «Salva come PDF». Qui «Esporta» apre un dialogo di Fub e il PDF lo scrive Fub,
   con lo stesso motore dell'export senza finestra (il PDF chiesto da fuori), come lavoro della campanella.
   Le differenze dall'app, ognuna col suo perché:
   - «Esporta» apre il dialogo «Esporta in PDF» sopra lo spazio, che resta aperto dietro: nome del file, dove (nel
     vault accanto alla nota, o fuori dal vault), la cartella con «Scegli…», e una riga che dice pagine, formato, peso
     a spanne e posto. Nell'app non c'è nessun dialogo: c'è la finestra di stampa del sistema. Perché: la stampa del
     sistema ha un altro aspetto per ogni sistema, chiede di nuovo carta e margini già scelti nello spazio, e il PDF
     che esce non è quello che lo spazio mostra (niente indice coi numeri, niente caratteri del vault).
   - Il nome è già scritto (il titolo della nota e «.pdf») e il fuoco lo seleziona senza l'estensione; se l'estensione
     manca la mette Fub. Perché: il caso comune è un Invio; chi cambia nome non deve ricordarsi «.pdf».
   - «Nel vault» e «Fuori dal vault» sono due schede con la loro frase, come i formati dell'export (v42). Perché: la
     differenza conta (nel vault il PDF viaggia col vault e si apre in Fub; fuori è un file da mandare), e la frase la dice.
   - Fuori dal vault, «Scegli…» offre i posti di v42 (Documenti, Scrivania, i dischi collegati) e il posto è la cartella
     stessa, senza una sottocartella nuova. Nel vault offre le cartelle del vault. Ogni scelta ricorda la sua cartella
     quando si passa all'altra. Perché: un PDF è un file solo; tornare indietro non deve far perdere ciò che si era scelto.
   - Il dialogo ricorda l'ultimo posto (impostazione con un default sicuro: la prima volta Documenti, fuori dal vault).
     Perché: chi esporta spesso esporta sempre nello stesso posto.
   - Se il file c'è già, la riga diventa rossa e dice di quando è («di ieri alle 18.12»), il bottone diventa
     «Sostituisci» (rosso) e accanto compare «Tieni tutti e due», che scrive «… (2).pdf». Perché: sovrascrivere un file
     è il solo danno che questo dialogo può fare; la strada sicura sta accanto, a un clic.
   - Confermato, il dialogo e lo spazio si chiudono (si torna alla nota, il fuoco dov'era prima dello spazio) e il PDF diventa
     un lavoro della campanella, «N di M pagine». Un secondo PDF mentre uno è in corso no: il dialogo lo dice.
     Perché: un PDF di cento pagine con le immagini richiede tempo; nel frattempo si lavora sulla nota.
   - Il file nasce solo alla fine (scritto accanto con un nome provvisorio, poi rinominato): fermato o fallito, non
     resta niente, e un PDF che si stava sostituendo resta quello di prima. Perché: nessun file a metà nel vault o su
     una chiavetta.
   - Alla fine l'avviso «Pronto: <nome>», con sotto il posto, nella forma a scheda della v41 (le azioni in fondo). Nel vault: il PDF compare nell'albero accanto alla nota, «Apri»
     lo apre nel lettore PDF di Fub, poi «Apri accanto» e «Mostra nell'albero». Fuori: «Apri» (l'app del sistema) e
     «Mostra nella cartella». Perché: l'azione che serve subito dopo è guardare il PDF, o trovarlo per mandarlo.
   - Solo nel simulatore: il PDF che si apre è «mostra-di-primavera.pdf», fatto una volta da Chromium con lo spazio
     dell'editor (la scena pxfile di scena-pdfx.mjs), non ricalcolato a ogni export. Perché: il simulatore non ha un
     motore che scrive PDF. Il file però è come quello che Fub deve scrivere: 5 pagine A4 uguali allo spazio, i 7
     segnalibri che la banda annuncia (le sezioni della nota, non i titoli dentro le figure) e il titolo della nota
     come titolo del file.
   - Solo nel simulatore: chiuso lo spazio (Esc, «Indietro» o dopo «Esporta») il fuoco torna dov'era quando lo spazio
     si è aperto, come fa returnFocus in export/space.ts; lo fa questo ponte, perché lo spazio dell'editor lo perde. */

for (const t of ['Apri accanto', 'Mostra nell\'albero']) TOAST_NAV.add(t);
/* il posto ricordato: dove l'ultima volta, e la cartella di ciascuna scelta */
const PDFX = { where: 'out', out: '~/Documenti', seq: 0 };
/* i PDF che ci sono già fuori dal vault: uno di ieri in Documenti, per vedere la sostituzione */
const PDFX_HAS = { '~/Documenti/Mostra di primavera.pdf': 'di ieri alle 18.12' };
const PDFX_SRC = 'mostra-di-primavera.pdf';

/* il ponte con lo spazio dell'editor: legge ciò che lo spazio scrive (titolo, banda in basso, profilo) e preme i suoi bottoni */
const pxInfo = () => {
  const band = $('#px-info'), b = band && $('b', band), sp = band ? $$('span', band) : [];
  return { title: ($('#px-title') || {}).textContent || N[LIVE_ID].t, pages: b ? parseInt(b.textContent, 10) || 1 : 1,
    paper: sp[0] ? sp[0].textContent.split(' ')[0] : 'A4', prof: ($('#px-prof-n') || {}).textContent || 'Di serie' };
};
document.addEventListener('click', (e) => {
  if (!e.target.closest || !e.target.closest('#px-go')) return;
  e.stopPropagation(); e.preventDefault(); pdfDlg();
}, true);

/* chiuso lo spazio, il fuoco torna dov'era: l'ultimo elemento a fuoco fuori dallo spazio, dai dialoghi, dai menu e dalla ricerca */
let pxFrom = null;
document.addEventListener('focusin', (e) => { const t = e.target; if (t.closest && !t.closest('#px, .modale, .context-menu, [role="dialog"]')) pxFrom = t; });
function pdfListen() {
  const px = $('#px'); if (!px) return;
  new MutationObserver(() => { if (!px.hidden) return; requestAnimationFrame(() => {
    const a = document.activeElement; if (a && a !== document.body && a.offsetParent !== null) return;
    const to = pxFrom && pxFrom.isConnected && pxFrom.offsetParent !== null ? pxFrom : $('#ptitle'); if (to) to.focus({ preventScroll: true });
  }); }).observe(px, { attributes: true, attributeFilter: ['hidden'] });
}

/* a spanne: il PDF vero della mostra (5 pagine, con le immagini e i diagrammi) pesa 573 KB */
const pdfMb = (pages) => Math.max(0.1, pages * 0.115).toLocaleString('it-IT', { maximumFractionDigits: 1 });
const pdfOutName = (v) => { const p = DLG_PLACES.find((x) => x.path === v.replace(/\/+$/, '')); return p ? p.t : dlgBase(v); };
const pdfVaultName = (k) => (k ? dlgDirName(k) : 'la radice del vault');
/* un file con quel nome in quella cartella: nel vault dall'albero, fuori dall'elenco finto */
function pdfHas(r) {
  if (!r.vault) return PDFX_HAS[`${r.dir.replace(/\/+$/, '')}/${r.name}`] || null;
  const id = Object.keys(N).find((x) => !N[x].gone && N[x].t === r.name && (N[x].path || []).join('/') === r.dir);
  return id ? (N[id].made || 'già nel vault') : null;
}
/* «… (2).pdf», «… (3).pdf»: il primo nome libero */
function pdfFree(r) {
  const base = r.name.replace(/\.pdf$/i, '').replace(/ \(\d+\)$/, '');
  for (let k = 2; ; k++) { const name = `${base} (${k}).pdf`; if (!pdfHas({ ...r, name })) return name; }
}

function pdfDlg() {
  const px = pxInfo(), noteDir = (N[LIVE_ID].path || []).join('/');
  dlgOpen({ kind: 'pdf', title: 'Esporta in PDF', desc: `Il PDF è quello che vedi, col profilo «${esc(px.prof)}».`, focus: 'input[name="file"]', build: (d) => {
    const fid = `dlg-form-${DLG.n}`, nid = `dlg-file-${DLG.n}`;
    d.box.insertAdjacentHTML('beforeend', `<form class="palette-form pdf-export" id="${fid}" novalidate>
      <div class="dlg-field"><label class="palette-label" for="${nid}">Nome del file</label><input type="text" id="${nid}" name="file" maxlength="200" value="${esc(px.title)}.pdf" spellcheck="false" autocomplete="off"></div>
      <fieldset class="dlg-choices is-grid"><legend class="palette-label">Dove</legend>
        <label class="dlg-choice"><input type="radio" name="where" value="vault"${PDFX.where === 'vault' ? ' checked' : ''}><span><b>Nel vault</b><small>Accanto alla nota: viaggia col vault e si apre in Fub.</small></span></label>
        <label class="dlg-choice"><input type="radio" name="where" value="out"${PDFX.where === 'out' ? ' checked' : ''}><span><b>Fuori dal vault</b><small>Un file da mandare o da stampare: il vault non cambia.</small></span></label>
      </fieldset>
      <div class="pdf-dir" data-where="vault">${dlgPath('vdir', 'Cartella del vault', noteDir, { ph: 'Vuoto: la radice del vault' })}</div>
      <div class="pdf-dir" data-where="out">${dlgPath('odir', 'Cartella', PDFX.out)}</div>
      ${dlgErr()}
    </form>
    <p class="palette-summary" aria-live="polite"></p>
    <div class="palette-actions"><button type="submit" class="primary" data-dlg="ok" form="${fid}">Esporta</button><button type="button" data-dlg="both" hidden>Tieni tutti e due</button><button type="button" data-dlg="cancel">Annulla</button></div>`);
    const f = dlgBind(d, run), pri = $('[data-dlg="ok"]', d.box), both = $('[data-dlg="both"]', d.box), sum = $('.palette-summary', d.box);
    const req = () => {
      const vault = f.where.value === 'vault', raw = f.file.value.trim();
      return { vault, dir: (vault ? f.vdir : f.odir).value.trim(), name: raw && !/\.pdf$/i.test(raw) ? `${raw}.pdf` : raw, title: px.title, pages: px.pages, noteDir };
    };
    const check = () => {
      $$('.pdf-dir', f).forEach((x) => { x.hidden = x.dataset.where !== f.where.value; });
      const r = req(), place = r.vault ? `in ${esc(pdfVaultName(r.dir))}${r.dir === noteDir ? ', accanto alla nota' : ''}` : `in ${esc(pdfOutName(r.dir))}`;
      const had = r.name && (r.vault ? !r.dir || findDir(r.dir) : r.dir) ? pdfHas(r) : null;
      pri.className = had ? 'danger' : 'primary'; pri.textContent = had ? 'Sostituisci' : 'Esporta'; both.hidden = !had;
      sum.innerHTML = !r.name ? '' : had ? `C'è già «${esc(r.name)}» ${place}, ${esc(had)}. «Sostituisci» lo cambia con questo.`
        : `${atN(r.pages)} ${r.pages === 1 ? 'pagina' : 'pagine'} ${esc(px.paper)}, circa ${pdfMb(r.pages)} MB, ${place}.`;
      return r;
    };
    /* il nome senza l'estensione è già scelto: si riscrive il nome e «.pdf» resta */
    const sel = () => { const v = f.file.value, k = v.toLowerCase().endsWith('.pdf') ? v.length - 4 : v.length; f.file.setSelectionRange(0, k); };
    sel(); check();
    f.addEventListener('change', (e) => { if (e.target.name === 'where') { check(); dlgSay(d, ''); } });
    f.addEventListener('input', () => { check(); dlgSay(d, ''); });
    f.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-dlg]'); if (!b) return;
      if (b.dataset.dlg === 'browse-vdir') dlgDirsMenu(b, f.vdir, 'La radice del vault');
      else if (b.dataset.dlg === 'browse-odir') dlgPlacesMenu(b, f.odir, '');
    });
    both.addEventListener('click', () => { f.file.value = pdfFree(req()); check(); f.file.focus(); sel(); });
    function run() {
      const r = check();
      if (!r.name) { dlgSay(d, 'Scrivi il nome del file.'); f.file.focus(); return; }
      if (/[/\\]/.test(r.name)) { dlgSay(d, 'Il nome non può contenere «/» o «\\».'); f.file.focus(); sel(); return; }
      if (r.vault && r.dir && !findDir(r.dir)) { dlgSay(d, `Nel vault non c'è la cartella «${esc(r.dir)}».`); f.vdir.focus(); return; }
      if (!r.vault && !r.dir) { dlgSay(d, 'Scegli dove scrivere il PDF.'); f.odir.focus(); return; }
      if (atLive().some((j) => j.kind === 'pdf')) { dlgSay(d, 'Un altro PDF è in preparazione: aspetta che finisca, o fermalo dalla campanella.'); return; }
      r.replace = !!pdfHas(r);
      PDFX.where = r.vault ? 'vault' : 'out'; if (!r.vault) PDFX.out = r.dir;
      dlgClose(false, 'ok');
      const back = $('#px-back'); if (back) back.click();   /* lo spazio si chiude come col suo «Indietro»; il fuoco lo rimette pdfListen */
      pdfRun(r);
    }
  } });
}
function pdfRun(r) {
  const where = r.vault ? pdfVaultName(r.dir) : `«${pdfOutName(r.dir)}»`;
  atStart('pdf', { label: `Esportazione di «${r.title}» come PDF`, total: r.pages,
    end: () => {
      if (r.vault) {
        const path = r.dir ? r.dir.split('/') : [];
        let id = Object.keys(N).find((x) => !N[x].gone && N[x].t === r.name && (N[x].path || []).join('/') === r.dir);
        if (!id) {
          id = `pdf-esp${++PDFX.seq}`;
          N[id] = { t: r.name, view: 'pdf', ico: 'pdf', src: PDFX_SRC, path, dir: path[0] || '' };
          const dd = path.length && findDir(r.dir); if (dd) dd[2].push(id); else ROOT.push(id);
        }
        N[id].made = `di oggi alle ${DLG_STAMP.slice(-5)}`;
        renderSide(true);
        toast(`Pronto: <b>${esc(r.name)}</b>`, { icon: 'pdf', sub: `In ${esc(where)}${r.dir === r.noteDir ? ', accanto alla nota' : ''}.`, ms: 9000, action: 'Apri', run: () => show(id), valid: () => !!N[id] && !N[id].gone,
          more: [['Apri accanto', () => openBeside(id)], ['Mostra nell\'albero', () => reveal(id)]] });
      } else {
        PDFX_HAS[`${r.dir.replace(/\/+$/, '')}/${r.name}`] = `di oggi alle ${DLG_STAMP.slice(-5)}`;
        toast(`Pronto: <b>${esc(r.name)}</b>`, { icon: 'pdf', sub: `In ${esc(where)}, fuori dal vault.`, ms: 9000, action: 'Apri', run: () => toast('Si apre nel lettore di PDF del sistema.', { log: false }),
          more: [['Mostra nella cartella', () => toast(`Si apre ${esc(where)} nel gestore dei file.`, { log: false })]] });
      }
    },
    stopSay: () => (r.replace ? `Esportazione fermata: nessun file scritto, «${esc(r.name)}» è rimasto quello di prima.` : 'Esportazione fermata: nessun file scritto.'),
    restart: () => pdfRun(r) });
}
const pdfApi = () => ({ open: pdfDlg, PDFX, PDFX_HAS });
