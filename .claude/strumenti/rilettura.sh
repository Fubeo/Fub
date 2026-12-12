#!/bin/bash
# rilettura.sh <ramo>: la seconda lettura del ramo da Gemini, che fa solo da
# controllore (agy, mai una patch né un file scritto): il diff rispetto a
# main, senza foto e derivati del tema, con domande chiuse (difetti, casi
# persi, smontaggio, gare, contratti, sicurezza, test che non provano, docs
# rese false) e risposte con file:riga. Gira in background in un worktree usa
# e getta al commit del ramo; l'esito va in $FUB_LOG/rilettura-<ramo>.md e un
# avviso nella casella: l'agente verifica ogni rilievo nel codice prima di
# correggere o scartare. Il segno del diff riletto (il suo patch-id, che le
# unioni pulite di main non cambiano) sta in $FUB_STATO/riletture/<ramo>, e
# approva.sh lo chiede. FUB_RILETTURA=0 la spegne.
# rilettura.sh --stato <ramo>: «fatta <esito>», «in corso» o «da fare».
. "$(dirname "$(readlink -f "$0")")/comune.sh"
R=$FUB_STATO/riletture; mkdir -p "$R"
stato=0; [ "${1:-}" = --stato ] && { stato=1; shift; }
b=$1; [ -n "$b" ] || { echo "uso: rilettura.sh [--stato] <ramo>"; exit 2; }
k=${b//\//_}
git -C "$FUB_REPO" fetch -q origin main "+refs/heads/$b:refs/remotes/origin/$b" || { echo "$b: ramo non spinto"; exit 1; }
sha=$(git -C "$FUB_REPO" rev-parse "origin/$b")
base=$(git -C "$FUB_REPO" merge-base origin/main "origin/$b")
# Le foto, i derivati del tema e i file generati non si rileggono: li
# controllano il banco e theme:verify.
escludi=(':!apps/client/bench/baseline' ':!apps/client/theme/author' ':!**/*.generated.*'
  ':!**/skin.css' ':!**/sheet-dark.css' ':!**/sheet-light.css' ':!**/package-lock.json')
segno=$(git -C "$FUB_REPO" diff "$base" "$sha" -- . "${escludi[@]}" | git -C "$FUB_REPO" patch-id --stable | cut -d' ' -f1)
if [ $stato = 1 ]; then
  if [ -z "$segno" ]; then echo "fatta: niente da rileggere"
  elif [ -f "$R/$k" ] && [ "$(head -n 1 "$R/$k")" = "$segno" ]; then echo "fatta $(sed -n 2p "$R/$k")"
  elif [ -f "$R/$k.corre" ] && kill -0 "$(command cat "$R/$k.corre")" 2>/dev/null; then echo "in corso"
  else echo "da fare"; fi
  exit 0
fi
[ -n "$segno" ] || { echo "$b: niente da rileggere (solo foto o derivati)"; exit 0; }
[ -f "$R/$k" ] && [ "$(head -n 1 "$R/$k")" = "$segno" ] && { echo "$b: già riletto ($(sed -n 2p "$R/$k"))"; exit 0; }
[ -f "$R/$k.corre" ] && kill -0 "$(command cat "$R/$k.corre")" 2>/dev/null && { echo "$b: rilettura già in corso"; exit 0; }
command -v agy > /dev/null || { echo "agy non c'è: niente seconda lettura"; exit 1; }

d=$FUB_LOG/rilettura-$k; rm -rf "$d"; mkdir -p "$d"
wt=$FUB_LOG/rilettura-wt-$k
git -C "$FUB_REPO" worktree remove --force "$wt" > /dev/null 2>&1
git -C "$FUB_REPO" worktree add -q --detach "$wt" "$sha" || { echo "worktree non creato"; exit 1; }
# Il diff dentro il worktree usa e getta: agy legge la sua cartella di lavoro.
git -C "$FUB_REPO" diff "$base" "$sha" -- . "${escludi[@]}" > "$wt/.rilettura.patch"
cp "$wt/.rilettura.patch" "$d/diff.patch"
command cat > "$d/brief.md" <<BRIEF
Sei il secondo lettore di una modifica a Fub, un'applicazione local-first per
note e documenti (core Rust in crates/, client Tauri + TypeScript in
apps/client/). La cartella di lavoro è il repo al commit della modifica; le
regole del progetto sono in CLAUDE.md. Il diff rispetto a main è in
.rilettura.patch, nella cartella di lavoro ($(wc -l < "$d/diff.patch") righe).

NON modificare nessun file, non scrivere file, non eseguire comandi che
cambiano qualcosa, niente commit né push. Raggruppa le letture e le ricerche
indipendenti in un passo solo; niente attese in un ciclo.

Leggi tutto il diff e, dove serve per capirlo, i file interi e i loro
chiamanti. Cerca soltanto problemi reali, ciascuno verificato nel codice
(prima di scriverlo, controlla che non sia già gestito altrove):

1. correttezza: logica, condizioni al contorno, valori nulli, await mancanti,
   errori non gestiti, uno scarto di uno;
2. casi persi: input vuoti o enormi, errori, tempi scaduti, permessi negati;
3. ciclo di vita: ascoltatori, timer od osservatori senza smontaggio; gare in
   cui un risultato vecchio sovrascrive uno nuovo;
4. contratti: IPC, formati su disco, WIT, compatibilità, perdita di dati;
5. sicurezza: input non fidato, HTML non ripulito, permessi;
6. test che passerebbero anche senza la modifica, o che non provano ciò che
   il loro nome dice;
7. pagine di docs/ che la modifica rende false.

Non segnalare stile, nomi o preferenze.

Formato della risposta, nient'altro:
- una riga per rilievo:
  \`- [alta|media|bassa] percorso:riga — il problema — lo scenario concreto che lo fa vedere\`
- se non trovi niente di reale, solo la riga \`NESSUN RILIEVO\`;
- per ultima, la riga \`Letti: <i file che hai letto>\`.
BRIEF
pr=$(cd "$FUB_REPO" && gh pr list --head "$b" --json number -q '.[0].number' 2>/dev/null)
(
  cd "$wt" || exit 1
  timeout 2400 agy -p "$(command cat "$d/brief.md")" --model gemini-4-neon-high --effort high \
    --output-format json --print-timeout 2100s > "$d/risposta.json" 2> "$d/errori.log"
  jq -r '.response // empty' "$d/risposta.json" > "$d/esito.md" 2>/dev/null
  n=$(grep -c '^- \[' "$d/esito.md")
  if [ -s "$d/esito.md" ] && { [ "$n" -gt 0 ] || grep -q 'NESSUN RILIEVO' "$d/esito.md"; }; then
    printf '%s\n%s rilievi, %s\n' "$segno" "$n" "$d/esito.md" > "$R/$k"
    if [ "$n" -gt 0 ]; then
      { echo "$(date '+%m-%d %H:%M') seconda lettura di $b${pr:+ (#$pr)}: $n rilievi da verificare nel codice (command cat $d/esito.md)"
        grep '^- \[' "$d/esito.md" | cut -c1-220; echo "--"; } >> "$FUB_STATO/casella"
    else
      echo "$(date '+%m-%d %H:%M') seconda lettura di $b: nessun rilievo" >> "$FUB_STATO/eventi.log"
    fi
  else
    { echo "$(date '+%m-%d %H:%M') seconda lettura di $b non riuscita (agy: $(tail -n 2 "$d/errori.log" | tr '\n' ' ' | cut -c1-160)): rilettura.sh $b"; echo "--"; } >> "$FUB_STATO/casella"
  fi
  git -C "$FUB_REPO" worktree remove --force "$wt" > /dev/null 2>&1
  rm -f "$R/$k.corre"
) > /dev/null 2>&1 < /dev/null &
echo $! > "$R/$k.corre"
echo "$b: seconda lettura partita (Gemini, in background): l'esito arriva nella casella"
