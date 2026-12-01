/* ——— le scorciatoie: l'elenco dei comandi, la grammatica, il confronto coi tasti premuti ———
   In Fub ogni comando ha un'impostazione `keys.<id>` che ne tiene la combinazione, scritta come testo: si cambia dalla
   scheda Scorciatoie (panels/settings.ts, renderShortcuts) e vale anche per i comandi della finestra (ui/commands.ts:
   `overrides.get(keybindingKey(id)) ?? SHELL_KEYS[id]`). Qui c'è lo stesso modello:
     KB_SHELL   i comandi della finestra che in Fub nascono con una combinazione (ui/shell-keys.generated.ts), coi
                titoli del catalogo italiano; `live` segna quelli che questo simulatore esegue davvero
     kbParse    la grammatica: `Mod-Shift-f`, uno spazio fra due tasti premuti uno dopo l'altro, `||` fra alternative
     kbWhich    dato un tasto premuto, il comando a cui tocca (lo chiama menus.js)
     kbIssues   ciò che non torna in una combinazione, con le parole di Fub
   I valori stanno fra le impostazioni (settings.js: voci di tipo 'key'), così «Azzera», «Solo modificate» e i profili
   valgono anche per loro. */
const KB_SHELL = [
  ['shell.switcher', 'Vai alla nota', 'Mod-o', 'Apri una nota cercandola per nome. Nel simulatore apre il lanciatore, che cerca anche comandi e impostazioni.', 1],
  ['shell.palette', 'Apri la palette dei comandi', 'Mod-Shift-p'],
  ['shell.note.new', 'Nuova nota', 'Mod-n'],
  ['shell.vault.open', 'Apri un vault…', 'Mod-Shift-o'],
  ['shell.settings', 'Apri le impostazioni', 'Mod-,', '', 1],
  ['shell.doc.save', 'Salva adesso', 'Mod-s', 'Scrive subito le modifiche in coda; dopo un salvataggio fallito riprova.', 1],
  ['shell.doc.search', 'Cerca nel documento', 'Mod-f', 'Nel simulatore vale nei PDF, nei documenti e nelle note.', 1],
  /* proposta (v44): nell'app non ci sono. Ctrl H e Ctrl G sono liberi in Fub (shell-keys.generated.ts); F3 e Ctrl G sono già di searchKeymap di CodeMirror, ma solo col cursore nella nota */
  ['shell.doc.replace', 'Trova e sostituisci', 'Mod-h', 'Apre la ricerca con la riga «Sostituisci con». Dove non si scrive (Lettura, una versione di prima) apre solo la ricerca.', 1, 1],
  ['shell.doc.find.next', 'Risultato successivo', 'F3 || Mod-g', 'Il risultato dopo, anche col cursore nella nota; se la ricerca è chiusa la apre.', 1, 1],
  ['shell.doc.find.prev', 'Risultato precedente', 'Shift-F3 || Mod-Shift-g', 'Il risultato prima.', 1, 1],
  ['shell.doc.present', 'Presenta come slide', 'F5', 'Le slide della nota aperta, a tutta finestra: si dividono alle righe --- o ai titoli. Nel foglio di calcolo F5 resta «Vai a»; nel visore web ricarica la pagina.', 1, 1],
  ['shell.doc.present.here', 'Presenta da questa slide', 'Shift-F5', 'Parte dalla slide dove sei arrivato nella nota.', 1, 1],
  ['shell.web.address', 'Indirizzo della pagina web', 'Mod-l', 'Porta il fuoco al campo dell\'indirizzo del visore web.', 1, 1],
  ['shell.web.reload', 'Ricarica la pagina web', 'Mod-r', 'Ricarica la pagina aperta nel visore web.', 1, 1],
  ['shell.mode.reading', 'Alterna Lettura e scrittura', 'Mod-e', 'Mostra il documento reso, senza l\'editor; di nuovo, torna alla modalità di scrittura di prima.', 1],
  ['shell.mode.blocks', 'Passa a Scrittura (era Blocchi)', 'Mod-Shift-b'],
  ['shell.panel.files', 'Mostra i file', 'Mod-Shift-e'],
  ['shell.panel.search', 'Mostra la ricerca', 'Mod-Shift-f'],
  ['shell.sidebar.toggle', 'Mostra o nascondi la barra laterale', 'Mod-Alt-b'],
  ['shell.inspector.toggle', 'Mostra o nascondi l\'ispettore', 'Mod-Alt-i'],
  ['shell.recorder.toggle', 'Registra audio', 'Mod-Alt-r', 'Apre il registratore nel pannello a fuoco; di nuovo, ferma e salva.', 1],
  ['shell.pane.split.right', 'Dividi il riquadro a destra', 'Mod-\\', 'Apre la stessa nota in un riquadro accanto, per guardarne due insieme.', 1],
  ['shell.pane.close', 'Chiudi il riquadro', 'Mod-Shift-w'],
  ['shell.pane.back', 'Indietro nel riquadro', 'Alt-ArrowLeft', '', 1],
  ['shell.pane.forward', 'Avanti nel riquadro', 'Alt-ArrowRight', '', 1],
  ['shell.tab.close', 'Chiudi la scheda', 'Mod-w'],
  ['shell.tab.reopen', 'Riapri la scheda chiusa', 'Mod-Shift-t'],
  ['shell.tab.next', 'Scheda successiva', 'Mod-PageDown'],
  ['shell.tab.previous', 'Scheda precedente', 'Mod-PageUp'],
  ['shell.tab.recent', 'Scheda usata prima', 'Ctrl-Tab', 'Passa alla scheda usata prima di questa; tenendo premuto il modificatore si va più indietro.'],
  ['shell.tab.recent.back', 'Scheda usata dopo', 'Ctrl-Shift-Tab', 'Ripercorre all\'indietro l\'ordine d\'uso delle schede.'],
  ['shell.tab.move.left', 'Sposta la scheda a sinistra', 'Mod-Shift-PageUp'],
  ['shell.tab.move.right', 'Sposta la scheda a destra', 'Mod-Shift-PageDown'],
  ['shell.tab.move.pane.previous', 'Sposta la scheda nel riquadro precedente', 'Mod-Alt-PageUp'],
  ['shell.tab.move.pane.next', 'Sposta la scheda nel riquadro successivo', 'Mod-Alt-PageDown'],
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`shell.tab.go.${n}`, `Vai alla scheda ${n}`, `Mod-${n}`]),
  ['shell.tab.go.last', 'Vai all\'ultima scheda', 'Mod-9', 'Passa all\'ultima scheda del riquadro.'],
  ['shell.zoom.in', 'Ingrandisci', 'Mod-='],
  ['shell.zoom.out', 'Riduci', 'Mod--'],
  ['shell.zoom.reset', 'Dimensione reale', 'Mod-0'],
  ['shell.zone.next', 'Zona seguente', 'F6'],
  ['shell.zone.prev', 'Zona precedente', 'Shift-F6'],
  /* proposta (v23): nell'app non c'è. Alt J non lo usano né Fub né l'editor né i browser (Chrome e Firefox, nemmeno nei menu in italiano) né il sistema */
  ['shell.jump', 'Salta a ciò che vedi', 'Alt-j', 'Tieni premuto: accanto a ogni controllo e collegamento in vista compare una lettera, e battendola ci arrivi. Lasciato il tasto le lettere spariscono; con un tocco breve restano finché non scegli o premi Esc.', 1, 1],
].map(([id, t, def, d, live, prop]) => ({ id, k: `keys.${id}`, t, def, d: d || '', live: !!live, prop: !!prop }));
const KB_IX = Object.fromEntries(KB_SHELL.map((c) => [c.id, c]));

const KB_MODS = ['Mod', 'Ctrl', 'Alt', 'Shift'];
const KB_NAMED = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Enter', 'Tab', 'Space', 'Escape', 'Backspace', 'Delete', 'Insert', ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`)];
const KB_SAY = { Mod: 'Ctrl', Shift: 'Maiusc', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', PageUp: 'Pag ↑', PageDown: 'Pag ↓', Enter: '↵', Space: 'Spazio', Escape: 'Esc', Backspace: '⌫', Delete: 'Canc', Home: 'Inizio', End: 'Fine', Insert: 'Ins' };
/* ciò che il sistema si prende prima dell'app (ui/commands.ts, RESERVED, per Linux e Windows) */
const KB_RESERVED = ['Alt-Tab', 'Alt-Shift-Tab', 'Alt-F4', 'Alt-Space', 'Mod-Alt-Delete', 'Mod-Alt-ArrowLeft', 'Mod-Alt-ArrowRight', 'Mod-Alt-t', 'Mod-Alt-l'];
const KB_WHY = { many: 'troppe alternative', empty: 'un\'alternativa è vuota', chord: 'combinazione non riconosciuta', twice: 'alternativa ripetuta' };

/* un accordo nei suoi pezzi: i modificatori e, per ultimo, il tasto (che può essere proprio «-») */
function kbBits(s) { if (s === '-') return ['-']; if (s.endsWith('--')) return [...s.slice(0, -2).split('-'), '-']; return s.split('-'); }
/* un accordo scritto → la sua forma ordinata, o null se non è un accordo. Senza Mod né Alt una lettera sarebbe rubata
   a chi scrive: da soli valgono soltanto i tasti funzione, e il secondo tasto di una sequenza. `Ctrl` scritto a mano
   non viene onorato: lo portano soltanto le combinazioni dichiarate (`declared`). */
function kbChord(s, first, declared) {
  const bits = kbBits(s), mods = bits.slice(0, -1); let key = bits[bits.length - 1];
  if (!key || new Set(mods).size !== mods.length || mods.some((m) => !KB_MODS.includes(m) || (m === 'Ctrl' && !declared))) return null;
  if ([...key].length === 1) key = key.toLowerCase(); else if (!KB_NAMED.includes(key)) return null;
  if (first && !declared && !mods.includes('Mod') && !mods.includes('Alt') && !/^F\d+$/.test(key)) return null;
  return [...KB_MODS.filter((m) => mods.includes(m)), key].join('-');
}
/* una combinazione scritta → { ok, alts: [[accordo, …], …], norm } oppure { ok: false, why }. Vuota è «nessuna». */
function kbParse(text, def) {
  const t = String(text || '').trim(); if (!t) return { ok: true, alts: [], norm: '' };
  const declared = def !== undefined && t === def, parts = t.split('||').map((x) => x.trim()), alts = [];
  if (parts.length > 8) return { ok: false, why: KB_WHY.many };
  if (parts.some((x) => !x)) return { ok: false, why: KB_WHY.empty };
  for (const part of parts) {
    const seq = part.split(/\s+/).map((c, i) => kbChord(c, i === 0, declared));
    if (seq.includes(null)) return { ok: false, why: KB_WHY.chord };
    if (alts.some((a) => a.join(' ') === seq.join(' '))) return { ok: false, why: KB_WHY.twice };
    alts.push(seq);
  }
  return { ok: true, alts, norm: alts.map((a) => a.join(' ')).join(' || ') };
}
const kbBind = (id) => setGet(KB_IX[id].k);
/* per il confronto, qui Ctrl e Mod sono lo stesso tasto */
const kbSame = (c) => c.replace(/(^|-)Ctrl-/, '$1Mod-');
/* come si legge: i tasti di un accordo, e una combinazione intera in parole (per i suggerimenti) o in tasti (per le righe) */
const kbCaps = (chord) => kbBits(chord).map((x) => KB_SAY[x] || ([...x].length === 1 ? x.toUpperCase() : x));
const kbText = (seq) => seq.map((c) => kbCaps(c).join(' ')).join(', ');
function kbTip(id) { const p = kbParse(kbBind(id), KB_IX[id].def); return p.ok && p.alts.length ? kbText(p.alts[0]) : ''; }
function kbHTML(text, def) {
  const p = kbParse(text, def); if (!p.ok || !p.alts.length) return '';
  return p.alts.map((seq) => seq.map((c) => kbCaps(c).map((x) => `<kbd>${esc(x)}</kbd>`).join('')).join('<i>poi</i>')).join('<i>o</i>');
}

/* il tasto premuto, scritto come un accordo. Per i segni, Maiusc e AltGr servono solo a batterli: non contano. */
function kbEvent(e) {
  let k = e.key; if (!k || ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'Dead', 'Unidentified', 'Process'].includes(k)) return null;
  if (k === ' ') k = 'Space'; else if ([...k].length === 1) k = k.toLowerCase();
  const sign = [...k].length === 1 && !/[a-z0-9]/.test(k), gr = !!e.getModifierState && e.getModifierState('AltGraph'), mods = [];
  if (e.ctrlKey || e.metaKey) mods.push('Mod'); if (e.altKey && !(sign && gr)) mods.push('Alt'); if (e.shiftKey && !sign) mods.push('Shift');
  return [...mods, k].join('-');
}
/* la tavola dei comandi: si rifà solo quando una combinazione è cambiata */
const KB = { pend: null, sig: null, tab: [] };
function kbTable() {
  const sig = KB_SHELL.map((c) => setGet(c.k)).join('\n');
  if (sig !== KB.sig) { KB.sig = sig; KB.tab = KB_SHELL.map((c) => { const p = kbParse(setGet(c.k), c.def); return [c.id, p.ok ? p.alts.map((a) => a.map(kbSame)) : []]; }); }
  return KB.tab;
}
/* a quale comando tocca questo tasto: il suo id, '~' se è il primo tasto di una sequenza (si aspetta il secondo), o null.
   Fra due comandi con la stessa combinazione vince il primo dell'elenco; una combinazione corta copre le sequenze che
   cominciano come lei, ed è ciò che la scheda Scorciatoie dice. */
function kbWhich(e) {
  const c = kbEvent(e); if (!c) return null;
  const pend = KB.pend && e.timeStamp - KB.pend.at < 1600 ? KB.pend.c : null; KB.pend = null;
  let one = null, wait = false;
  for (const [id, alts] of kbTable()) for (const a of alts) {
    if (pend && a.length === 2 && a[0] === pend && a[1] === c) return id;
    if (a.length === 1 && a[0] === c && !one) one = id;
    if (a.length === 2 && a[0] === c) wait = true;
  }
  if (one) return one;
  if (wait) { KB.pend = { c, at: e.timeStamp }; return '~'; }
  return null;
}
/* ciò che non torna nella combinazione `text` del comando `id`; '' se va tutto bene */
function kbIssues(id, text) {
  const me = KB_IX[id], p = kbParse(text, me.def);
  if (!p.ok) return `Scorciatoia non valida: ${p.why}. Non è stato salvato niente.`;
  const others = KB_SHELL.filter((c) => c.id !== id).map((c) => [c, kbParse(setGet(c.k), c.def)]).filter((x) => x[1].ok), out = [];
  const names = (l) => l.map(([c]) => c.t).join(', '), key = (a) => a.map(kbSame).join(' ');
  for (const a of p.alts) {
    if (KB_RESERVED.includes(kbSame(a[0]))) out.unshift(`${kbText([a[0]])} lo prende il sistema, e qui non arriva all'app`);
    const same = others.filter(([, q]) => q.alts.some((b) => key(b) === key(a)));
    if (same.length) out.push(`${kbText(a)} è assegnata anche a ${names(same)}`);
    const long = a.length === 1 ? others.filter(([, q]) => q.alts.some((b) => b.length > 1 && kbSame(b[0]) === kbSame(a[0]))) : [];
    if (long.length) out.push(`${me.t} copre ${names(long)}`);
    const short = a.length > 1 ? others.filter(([, q]) => q.alts.some((b) => b.length === 1 && kbSame(b[0]) === kbSame(a[0]))) : [];
    if (short.length) out.push(`${names(short)} copre ${me.t}`);
  }
  return out.join('; ');
}
