// I casi del banco `cursore-fermo.mjs`: un elemento della Scrittura per riga.
//
// - `nome`, e `testo`: il Markdown dell'elemento, fra due paragrafi;
// - `ago`: la parola su cui si clicca, sul suo carattere `k` (di serie 2). Sta
//   una volta sola nel testo e, a riposo, si legge com'è scritta;
// - `nascosto`: il testo che a riposo non si legge e che, aperto, sta prima
//   della parola: scorre di tanto, come per i segni;
// - `clic`: quanti clic aprono l'elemento (un'immagine, un diagramma: il primo li sceglie);
// - `cella`: la parola sta in una cella (clic la sceglie, doppio clic ci scrive);
//   `inFondo`: il campo si apre col cursore in fondo, con la ragione in `perche`;
// - `capo`: l'elemento sta in cima alla nota (le proprietà); `campo`: un clic apre un campo di testo al suo posto;
// - `cornice`: il riquadro dell'elemento a riposo e aperto (due selettori),
//   che deve restare lo stesso: bordi a sinistra e a destra, fondo, e in alto;
// - `sorgente`: la ragione per cui, aperto, l'elemento mostra per forza la sua
//   sorgente al posto della resa. Si guarda allora che la sorgente cominci
//   dove cominciava la resa, allineata a sinistra col testo, e che il cursore
//   sia dentro l'elemento;
// - `resta`: la resa che a elemento aperto rimane accanto alla sorgente: non si
//   sposta di lato, e lo spazio sotto di lei cambia al massimo di `vuoto`;
// - `sotto`: quanto può spostarsi il testo sotto, con la ragione in `perche`.

const LUNGO = "Una frase lunga quanto basta per andare a capo anche nella colonna larga del foglio, dove si legge ancora la parola funivia e poi altre parole in coda.";
const RIQUADRO = { cornice: [".callout, .cm-fub-callout-line", ".cm-fub-callout-line"] };

export const CASI = [
  // ── In riga ──
  { nome: "grassetto", testo: "Il **treno veloce** parte.", ago: "veloce" },
  { nome: "corsivo", testo: "Il *treno lento* parte.", ago: "lento" },
  { nome: "barrato", testo: "Il ~~treno perso~~ parte.", ago: "perso" },
  { nome: "evidenziato", testo: "Il ==treno giallo== parte.", ago: "giallo" },
  { nome: "codice in riga", testo: "Il `treno_blu` parte.", ago: "treno_blu" },
  { nome: "link", testo: "Vedi [la guida](https://esempio.it) qui.", ago: "guida" },
  { nome: "wikilink con alias", testo: "Vedi [[Itinerario dettagliato|il giro]] qui.", ago: "giro", nascosto: "Itinerario dettagliato" },
  { nome: "tag HTML", testo: "Il <u>treno sotto</u> parte.", ago: "sotto" },
  { nome: "commento", testo: "Il {==treno segnato==}{>>una nota<<} parte.", ago: "segnato" },
  { nome: "annidati", testo: "Il **treno *molto rapido* veloce** parte.", ago: "rapido" },
  { nome: "frase lunga col grassetto", testo: `${LUNGO.replace("funivia", "**funivia**")}`, ago: "funivia", sotto: 30, perche: "i quattro `*` possono mandare a capo l'ultima parola: una riga in più" },
  { nome: "titolo", testo: "## Il viaggio", ago: "viaggio" },
  { nome: "titolo grande", testo: "# Il viaggio", ago: "viaggio" },
  { nome: "titolo sottolineato", testo: "Il viaggio\n===", ago: "viaggio", sotto: 40, perche: "la riga di `=` torna a vista sotto il titolo" },
  // ── Elenchi ──
  { nome: "voce", testo: "- pane\n- latte\n- burro", ago: "latte" },
  { nome: "voce, clic sulla prima lettera", testo: "- pane\n- latte\n- burro", ago: "latte", k: 0 },
  { nome: "voce annidata", testo: "- pane\n  - farina\n    - semola\n- latte", ago: "semola", k: 0 },
  { nome: "voce numerata", testo: "9. nove\n10. dieci\n11. undici", ago: "dieci", k: 0 },
  { nome: "voce con numero lungo", testo: "998. nove\n999. fine\n1000. mille", ago: "mille", k: 0 },
  { nome: "voce che va a capo", testo: `- pane\n- ${LUNGO}`, ago: "funivia" },
  { nome: "attività", testo: "- [ ] comprare\n- [x] spedire", ago: "comprare", k: 0 },
  { nome: "attività fatta", testo: "- [ ] comprare\n- [x] spedire", ago: "spedire", k: 0 },
  { nome: "attività annidata", testo: "- [ ] comprare\n  - [ ] scegliere", ago: "scegliere", k: 0 },
  // ── Citazioni e riquadri ──
  { nome: "citazione", testo: "> Una città\n> guardata dall'alto", ago: "guardata" },
  { nome: "citazione che va a capo", testo: `> ${LUNGO}`, ago: "funivia" },
  { nome: "citazione annidata", testo: "> fuori\n> > dentro", ago: "dentro" },
  { nome: "citazione con elenco", testo: "> Porta:\n> - pane\n> - latte", ago: "latte" },
  { nome: "citazione con codice", testo: "> Prova:\n> ```\n> riga uno\n> riga due\n> ```", ago: "due" },
  { nome: "riquadro, il corpo", testo: "> [!tip] Un titolo\n> Il corpo del riquadro\n> su due righe", ago: "corpo", ...RIQUADRO },
  { nome: "riquadro, l'ultima riga", testo: "> [!warning] Un titolo\n> Il corpo del riquadro\n> su due righe", ago: "due", ...RIQUADRO },
  { nome: "riquadro, il titolo", testo: "> [!tip] Un titolo\n> Il corpo del riquadro", ago: "titolo", ...RIQUADRO },
  { nome: "riquadro senza titolo", testo: "> [!note]\n> Il corpo del riquadro", ago: "corpo", ...RIQUADRO },
  { nome: "riquadro ripiegabile", testo: "> [!tip]+ Un titolo\n> Il corpo del riquadro", ago: "corpo", ...RIQUADRO },
  { nome: "riquadro lungo", testo: `> [!tip] Un titolo\n> ${LUNGO}`, ago: "funivia", ...RIQUADRO },
  { nome: "riquadro ripiegabile su due righe", testo: "> [!tip]+ Un titolo\n> Il corpo del riquadro\n> su due righe", ago: "due", ...RIQUADRO },
  { nome: "riquadro con due paragrafi", testo: "> [!tip] Un titolo\n> Il primo paragrafo\n>\n> Il secondo paragrafo", ago: "secondo", ...RIQUADRO },
  { nome: "riquadro con elenco", testo: "> [!tip] Un titolo\n> - pane\n> - latte", ago: "latte", ...RIQUADRO },
  { nome: "riquadro con codice in mezzo", testo: "> [!tip] Un titolo\n> Prima\n> ```js\n> let uno = 1;\n> ```\n> Il testo dopo", ago: "dopo", ...RIQUADRO },
  { nome: "riquadro con tabella", testo: "> [!tip] Un titolo\n> Il corpo del riquadro\n>\n> | a | b |\n> | --- | --- |\n> | c | d |", ago: "corpo", ...RIQUADRO, sotto: 60, perche: "la tabella in un riquadro aperto è la sua sorgente: la griglia vive nei blocchi di primo livello" },
  { nome: "riquadro con grassetto", testo: "> [!tip] Un titolo\n> Il **corpo** del riquadro", ago: "riquadro", ...RIQUADRO },
  { nome: "riquadro con codice", testo: "> [!tip] Un titolo\n> ```\n> riga uno\n> riga due\n> ```", ago: "due", ...RIQUADRO },
  // ── Blocchi ──
  { nome: "codice", testo: "```js\nlet uno = 1;\nlet due = 2;\n```", ago: "due", cornice: [".cm-fub-codeblock", ".cm-fub-codeblock"] },
  { nome: "codice rientrato", testo: "    let uno = 1;\n    let due = 2;", ago: "due" },
  { nome: "tabella", testo: "| Voce | Costo |\n| --- | --- |\n| Pane | tre |\n| Latte | due |", ago: "Latte", cella: true, inFondo: true, perche: "difetto noto: la griglia dei fogli apre la cella col cursore in fondo al testo, non sulla lettera cliccata (editors/grid, _doubleClick)" },
  { nome: "proprietà", testo: "---\nautore: Giovanna Russo\n---", ago: "Giovanna", capo: true, campo: true },
  { nome: "dettagli", testo: "<details>\n<summary>Il riassunto</summary>\n\nIl contenuto nascosto\n\n</details>", ago: "riassunto", sorgente: "i dettagli aperti si scrivono come HTML" },
  { nome: "nota a piè di pagina", testo: "Il treno[^1] parte.\n\n[^1]: La spiegazione breve", ago: "spiegazione" },
  { nome: "riga orizzontale", testo: "---", clicSu: ".cm-fub-hr, hr", sorgente: "la riga è fatta dei suoi tre trattini" },
  { nome: "immagine", testo: "![Schema del giro](../Risorse/schema.png)", clicSu: ".cm-content img:not(.cm-widgetBuffer)", clic: 2, sorgente: "l'indirizzo dell'immagine non ha altro posto", aspetta: ".cm-content img:not(.cm-widgetBuffer)", resta: ".cm-content img:not(.cm-widgetBuffer)" },
  { nome: "formula a blocco", testo: "$$\nx^2 + y^2 = z^2\n$$", clicSu: ".cm-content .math-block", sorgente: "la formula si scrive in LaTeX", aspetta: ".cm-content .math-block", resta: ".cm-content .math-block" },
  { nome: "diagramma", testo: "```mermaid\ngraph LR\nA-->B\n```", clicSu: ".cm-content .cm-markdown-block", clic: 2, sorgente: "il diagramma si scrive in Mermaid", aspetta: ".cm-content .cm-markdown-block", resta: ".cm-content .mermaid-diagram", vuoto: 40, perche: "sotto il disegno aperto c'è il campo del suo titolo" },
  // ── In fila e uno dentro l'altro ──
  { nome: "riquadro dentro un riquadro", testo: "> [!tip] Un titolo\n> Il corpo\n>\n> > [!note] Interno\n> > Il testo interno", ago: "testo", sorgente: "il riquadro di dentro, aperto, è testo del riquadro di fuori" },
  { nome: "citazione che chiude con un riquadro in fila", testo: "> Una frase\n\n> [!tip] Un titolo\n> Il corpo del riquadro", ago: "corpo", ...RIQUADRO },
  { nome: "grassetto in un elenco", testo: "- pane\n- il **latte fresco** di casa", ago: "fresco" },
  { nome: "codice in una voce", testo: "- pane\n\n  ```\n  riga uno\n  riga due\n  ```", ago: "due" },
  { nome: "grassetto in un titolo", testo: "## Il **grande viaggio** breve", ago: "viaggio" },
  { nome: "titolo in una citazione", testo: "> ## Il viaggio\n> continua", ago: "viaggio" },
  { nome: "formula in riga", testo: "Vale $x^2$ sempre.", ago: "sempre" },
  { nome: "nota incorporata", testo: "![[Itinerario dettagliato]]", clicSu: ".cm-content .embed, .cm-content [data-embed]", sorgente: "la nota incorporata è scritta altrove", resta: ".cm-content .embed" },
];
