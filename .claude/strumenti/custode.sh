#!/bin/bash
# custode.sh [--prova]: il custode delle PR, da lanciare in background (uno
# per macchina). Ogni 3 minuti, con una chiamata a GitHub per tutte le PR,
# sbriga da solo quello che ha una regola certa:
# - unisce una PR tutta verde il cui commit è stato letto (approva.sh), anche
#   se dopo la lettura sono arrivate solo unioni pulite di main;
# - rilancia una volta i job rossi che cadono solo per un test instabile
#   noto, scritto con la sua issue in instabili.txt;
# - lascia lavorare il robot delle baseline quando l'unico rosso è il banco
#   visivo, e prepara con foto.sh le foto che ha committato;
# - allinea con main un ramo in conflitto (riesce da solo se il conflitto è
#   nei soli derivati del tema) e i rami che aspettavano un'unione
#   (dipende.sh), così la loro CI riparte;
# - nelle catene (una PR costruita sul ramo di un'altra ancora aperta) porta
#   in quella sopra i commit di quella sotto solo quando questa è verde, e
#   lega da sola le catene che nessuno ha segnato;
# - apre le PR in coda (coda.sh) quando c'è posto e non c'è pausa;
# - porta l'esito delle prove presto sul cluster (invia.sh, prova.sh);
# - chiude una PR che non cambierebbe più niente in main, col suo ramo;
# - dopo un'unione che cambia gli strumenti li reinstalla da main;
# - con FUB_SEGUI_MAIN=1 porta avanti la cartella principale fino a main;
# - butta foto e log vecchi dalla cartella dei log quando il suo disco cala, e
#   i worktree già uniti quando cala quello del repo;
# - una volta al giorno toglie i worktree e i rami che sono già tutti in main
#   (pulisci.sh --via, staccato), qui e su GitHub;
# - una volta l'ora raccoglie la telemetria del flusso di lavoro, staccata e a
#   bassa priorità, e dopo le 7 ne scrive il rapporto del giorno
#   (telemetria.sh giornaliero): non sveglia nessuno. Al più due volte al
#   giorno, se si è lavorato abbastanza e non c'è pausa, ne esce anche il
#   foglio dell'analisi del metodo, con un avviso nella casella;
# - ogni 15 minuti guarda se una corsa della CI è appesa (oltre il triplo della
#   sua mediana) o se main non ha una corsa finita da oltre due ore coi commit
#   nuovi, e lo mette nella casella.
# Quello che chiede un giudizio va nella casella degli avvisi
# ($FUB_STATO/casella, casella.sh la legge): un rosso vero (con le righe
# d'errore già lette), una prova sul cluster rossa, un conflitto vero, una PR
# verde ancora da leggere, foto del robot da guardare. L'agente la apre alla
# fine di ogni passo (il gancio di fine turno gliela ricorda), così un avviso
# non lo strappa a metà lavoro. Si ferma, e così sveglia l'agente che l'ha
# lanciato, solo per l'urgente: main rosso per un test non noto, un disco
# pieno, le dipendenze npm di main cambiate, la cartella principale che non
# segue main, 8 ore passate. Ogni fatto va in $FUB_STATO/eventi.log; lo
# stesso avviso non torna due volte per lo stesso commit. --prova: un giro
# solo, dice cosa farebbe e non fa niente.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
prova=0; [ "${1:-}" = --prova ] && prova=1
cd "$FUB_REPO" || exit 1
S=$FUB_STATO; mkdir -p "$S/approvate" "$S/dipende" "$S/slegate" "$S/coda" "$S/rilanciate"; touch "$S/avvisati"
pidf=$S/custode.pid
if [ $prova = 0 ]; then
  m=$(custode_fermato) && { echo "custode spento apposta: $m; fub custode lo riaccende"; exit 0; }
  if [ -f "$pidf" ] && [ -n "$(processo_vivo custode)" ]; then echo "custode già in giro (pid $(cat "$pidf"))"; exit 0; fi
  echo $$ > "$pidf"; trap 'rm -f "$pidf"' EXIT
fi
io=$(gh_utente)
fatti=(); avvisi=()
ora() { date '+%m-%d %H:%M'; }
fatto() { fatti+=("$*"); if [ $prova = 1 ]; then echo "farebbe: $*"; else echo "$(ora) $*" >> "$S/eventi.log"; fi; }
avviso() { # <chiave> <testo>: una volta sola per chiave
  local k=$1; shift
  grep -qxF "$k" "$S/avvisati" && return 0
  if [ $prova = 1 ]; then echo "avviserebbe: $*"; return 0; fi
  echo "$k" >> "$S/avvisati"; echo "$(ora) DA VEDERE ${*%%$'\n'*}" >> "$S/eventi.log"
  # L'urgente sveglia; va anche nella casella, perché ciò che stampa un custode
  # staccato non lo legge nessuno e il registro ne tiene solo la prima riga.
  urgente "$k" && avvisi+=("$*")
  # La casella aspetta l'agente: un avviso, poi una riga «--».
  { echo "$(ora) $*"; echo "--"; } >> "$S/casella"
}
# Sveglia l'agente solo ciò che non può aspettare la fine del suo passo.
urgente() { case $1 in main-*|disco-*|lock-*|segui-main-*) return 0 ;; *) return 1 ;; esac; }
# Un instabile noto che cade spesso nasconde un difetto vero: dalla terza
# caduta in 24 ore (PR e main insieme) l'avviso chiede la causa, non un altro
# rilancio. <issues>: «#633 #588».
ricorre() {
  local i n ora_s; ora_s=$(date +%s)
  for i in $(tr ' #' '\n\n' <<<"$1" | sort -u); do
    [ "$i" = infra ] && continue
    [ $prova = 1 ] || echo "$ora_s $i" >> "$S/instabili.log"
    n=$(awk -v t=$((ora_s - 86400)) -v i="$i" '$1 >= t && $2 == i' "$S/instabili.log" 2>/dev/null | wc -l)
    [ "$n" -ge 3 ] && avviso "ricorrente-$i-$(date +%F)" "l'instabile #$i è caduto $n volte in 24 ore: va cercata la causa, non solo rilanciato (gh issue view $i)"
  done
  return 0
}
# Le letture di main fallite di fila: $S/main-letture tiene quante e da quando
# riprovare (5 minuti, poi il doppio, al più un'ora).
main_da_leggere() { local n t; read -r n t 2>/dev/null < "$S/main-letture"; [ "$(date +%s)" -ge "${t:-0}" ]; }
main_illeggibile() {  # <chiave> <avviso>
  local n=0 _; [ $prova = 1 ] && { echo "main: lettura fallita"; return 0; }
  [ -f "$S/main-letture" ] && read -r n _ < "$S/main-letture"
  n=$((n + 1)); local a=$((n > 4 ? 3600 : 300 * (1 << (n - 1))))
  echo "$n $(($(date +%s) + a))" > "$S/main-letture"
  [ $n -lt 3 ] || avviso "$1" "$2"
}
segna() { [ $prova = 1 ] || echo "$1" >> "$S/avvisati"; }   # visto, senza svegliare
liberi_mb() { df -Pm "$1" | awk 'NR == 2 {print $4}'; }

# Il commit in testa è stato letto, o ne differisce solo per unioni pulite di
# main: ogni commit dopo il segno ha due genitori, il secondo già in main, e
# l'albero che git ricava da solo da quei due genitori.
approvata() { # <pr> <ramo> <sha>
  local f=$S/approvate/$1 a c p
  [ -f "$f" ] || return 1
  read -r a _ < "$f"
  [ "$a" = "$3" ] && return 0
  git fetch -q origin main "+refs/heads/$2:refs/remotes/origin/$2" 2>/dev/null || return 1
  innesta
  git merge-base --is-ancestor "$a" "$3" 2>/dev/null || return 1
  for c in $(git rev-list --first-parent "$a..$3"); do
    read -r -a p <<<"$(git rev-list --parents -n 1 "$c")"
    [ ${#p[@]} -eq 3 ] || return 1
    git merge-base --is-ancestor "${p[2]}" origin/main || return 1
    [ "$(git merge-tree --write-tree "${p[1]}" "${p[2]}" 2>/dev/null | head -n 1)" = "$(git rev-parse "$c^{tree}")" ] || return 1
  done
}

# Le PR (fra quelle in dipende/<pr>) ancora aperte.
attese_di() { [ -f "$S/dipende/$1" ] && grep -xF -f <(printf '%s\n' $aperte) "$S/dipende/$1" | tr '\n' ' '; }
ramo_di() { jq -r --argjson n "$1" '.[] | select(.number == $n) | .headRefName' <<<"$dati"; }
testa_di() { jq -r --argjson n "$1" '.[] | select(.number == $n) | .headRefOid' <<<"$dati"; }
# Esito 0: il ramo $1 porta commit del ramo $2 che main non ha (è costruito
# sopra, o ne ha preso i commit).
porta_ramo() {
  local mb
  mb=$(git merge-base "origin/$1" "origin/$2" 2>/dev/null) || return 1
  ! git merge-base --is-ancestor "$mb" origin/main
}

# Catene di PR. Una correzione spinta sulla PR sotto non va a mano in quelle
# sopra: ognuna ripartirebbe con la CI, annullata alla correzione successiva
# (25 corse annullate in un giorno nella catena dell'editor dei documenti,
# 2026-12-16). Il custode porta sopra la testa della PR sotto solo quando è
# tutta verde, e una volta sola per testa. Le attese che la PR sopra non
# porta (un rosso che un'altra PR corregge) restano come prima: si aspetta
# l'unione.
catena() { # <pr> <attese aperte>
  local n=$1 r d rd sha porta="" out
  r=$(ramo_di "$n"); [ -n "$r" ] || return 0
  for d in $2; do
    rd=$(ramo_di "$d"); [ -n "$rd" ] || continue
    porta_ramo "$r" "$rd" || continue
    sha=$(testa_di "$d")
    git merge-base --is-ancestor "$sha" "origin/$r" 2>/dev/null && continue
    # Una PR sotto non ancora verde ferma tutta la catena: la sopra la
    # prenderà insieme alle altre quando lo sarà.
    case " $verdi " in *" $d "*) porta="$porta $sha" ;; *) return 0 ;; esac
  done
  [ -n "$porta" ] || return 0
  if [ $prova = 1 ]; then echo "farebbe: allinea.sh --da$porta $r (catena verde)"; return 0; fi
  for sha in $porta; do
    out=$("$FUB_DIR/allinea.sh" --da "$sha" "$r" 2>&1 | tail -n 1)
    grep -qE ': (allineato|già allineato)' <<<"$out" ||
      { avviso "catena-$n-${sha:0:9}" "#$n: la PR sotto è verde (${sha:0:9}) ma il suo ramo non entra in $r: $out"; return 0; }
  done
  fatto "#$n: presi i commit verdi delle PR sotto ($2), ${out#*: }"
}

# Le catene che nessuno ha segnato: fra due PR mie aperte, quella che porta
# commit del ramo dell'altra (fuori da main) aspetta l'altra, la più vecchia
# sotto. Un legame tolto con dipende.sh --via non torna.
lega() { # <sopra> <sotto> <ramo sotto>
  if [ $prova = 1 ]; then echo "legherebbe: #$1 aspetta #$2 (ne porta il ramo)"; return; fi
  echo "$2" >> "$S/dipende/$1"; sort -un -o "$S/dipende/$1" "$S/dipende/$1"
  fatto "catena vista: #$1 porta il ramo di #$2 ($3) e la aspetta (dipende.sh $1 --via per slegarla)"
}
lega_catene() {
  local -a nr; local i j a b ra rb
  mapfile -t nr < <(jq -r --arg io "$io" '[.[] | select(.author.login == $io)] | sort_by(.number) | .[] | "\(.number) \(.headRefName)"' <<<"$dati")
  for ((i = 0; i < ${#nr[@]}; i++)); do
    for ((j = i + 1; j < ${#nr[@]}; j++)); do
      read -r a ra <<<"${nr[i]}"; read -r b rb <<<"${nr[j]}"
      cat "$S/dipende/$b" "$S/slegate/$b" 2>/dev/null | grep -qxF "$a" && continue
      cat "$S/dipende/$a" "$S/slegate/$a" 2>/dev/null | grep -qxF "$b" && continue
      porta_ramo "$rb" "$ra" || continue
      # Il numero non dice chi sta sotto: se la testa di quella nata dopo è
      # dentro quella nata prima, è la prima che aspetta.
      if [ "$(git rev-parse "origin/$ra")" != "$(git rev-parse "origin/$rb")" ] &&
         git merge-base --is-ancestor "origin/$rb" "origin/$ra" 2>/dev/null; then
        lega "$a" "$b" "$rb"; else lega "$b" "$a" "$ra"
      fi
    done
  done
}

# La CI di una PR prova la PR sopra il main di quel momento: se dopo la sua
# corsa in main sono entrate foto del banco e la PR stessa ne cambia, quelle
# foto insieme non le ha provate nessuno (le foto di Excalidraw fatte prima
# della riga in fondo hanno reso rossa main, 2026-12-11). Esito 0 = da
# riallineare prima di unire.
foto_stantie() { # $1 ramo, $2 testa della PR
  local base inizio
  base=$(git merge-base origin/main "$2" 2>/dev/null) || return 1
  git diff --quiet "$base" "$2" -- apps/client/bench/baseline 2>/dev/null && return 1
  # GitHub non risponde: non si sa, e nel dubbio si riallinea.
  inizio=$(gh run list --workflow ci.yml --branch "$1" --commit "$2" --event pull_request --limit 1 --json createdAt -q '.[0].createdAt' 2>/dev/null) || return 0
  [ -n "$inizio" ] || return 1
  [ -n "$(git log origin/main --first-parent --since="$inizio" --format=%h -- apps/client/bench/baseline 2>/dev/null | head -n 1)" ]
}

giro() {
  local perche dati p n r sha bozza m ok att ko fine etich breve attese out nome url job corsa e i issues corse solo_banco tutti_inst rossi c t tocca w g f ramo h vecchio out cad verdi=""
  dati=$(elenco_pr number,headRefName,headRefOid,isDraft,mergeable,author,labels,statusCheckRollup) || return 0
  aperte=$(jq -r '.[].number' <<<"$dati")
  mie=$(jq --arg io "$io" '[.[] | select(.author.login == $io)] | length' <<<"$dati")
  while read -r p <&3; do
    custode_fermato > /dev/null && return 0   # spento apposta a metà giro: non si comincia un'altra PR
    # Separatore non bianco: due campi vuoti di fila non si fondono.
    IFS=$'\x1f' read -r n r sha bozza m ok att ko fine etich < <(jq -r '[.n, .r, .sha, .bozza, .m, .ok, .att, (.ko | length), .fine, (.et | join(","))] | map(tostring) | join("\u001f")' <<<"$p")
    [ "$att" -eq 0 ] && [ "$ko" -eq 0 ] && [ "$ok" -gt 0 ] && verdi="$verdi $n"
    [ "$bozza" = true ] && continue
    breve=${r#*/}; attese=$(attese_di "$n")
    if [ "$m" = CONFLICTING ]; then
      [ -n "$attese" ] && continue
      grep -qxF "conflitto-$n-$sha" "$S/avvisati" && continue
      if [ $prova = 1 ]; then echo "farebbe: allinea.sh $r (conflitto)"; continue; fi
      out=$("$FUB_DIR/allinea.sh" "$r" 2>&1 | tail -n 1)
      if grep -q ': allineato' <<<"$out"; then fatto "#$n in conflitto, allineata: ${out#*: }"
      else avviso "conflitto-$n-$sha" "#$n ($breve) in conflitto con main: $out"; fi
      continue
    fi
    [ "$att" -gt 0 ] && continue
    [ $((ok + ko)) -eq 0 ] && continue
    if [ "$ko" -eq 0 ]; then
      # Verde vuol dire la CI intera, non i controlli comparsi finora.
      out=$(ci_intera "$n" "$sha"); e=$?
      [ $e = 2 ] && avviso "intera-$n-$sha" "#$n ($breve) senza controlli rossi, ma $out: va capito (pr.sh, rossi.sh $n)"
      [ $e = 0 ] || continue
      if approvata "$n" "$r" "$sha"; then
        { read -r _ foto; read -r riga; } < "$S/approvate/$n"
        git fetch -q origin main 2>/dev/null; innesta
        # Costruita su una PR nel frattempo unita in un commit solo: prima main.
        if perche=$(da_riallineare "$sha"); then
          if [ $prova = 1 ]; then echo "farebbe: allinea.sh $r ($perche)"; continue; fi
          out=$("$FUB_DIR/allinea.sh" "$r" 2>&1 | tail -n 1)
          if grep -q ': allineato' <<<"$out"; then fatto "#$n verde ma costruita su una PR già unita: riallineata, ${out#*: }"
          else avviso "base-$n-$sha" "#$n ($breve) verde ma $perche; non si riallinea: $out"; fi
          continue
        fi
        if foto_stantie "$r" "$sha"; then
          if [ $prova = 1 ]; then echo "farebbe: allinea.sh $r (foto entrate in main dopo la corsa)"; continue; fi
          out=$("$FUB_DIR/allinea.sh" "$r" 2>&1 | tail -n 1)
          if grep -q ': allineato' <<<"$out"; then fatto "#$n verde ma provata prima di foto nuove entrate in main: riallineata, ${out#*: }"
          else avviso "stantia-$n-$sha" "#$n ($breve) verde ma provata prima di foto nuove entrate in main, e non si riallinea: $out"; fi
          continue
        fi
        if [ $prova = 1 ]; then echo "farebbe: unisci.sh $n"; continue; fi
        tocca=$(git diff --name-only "$(git merge-base origin/main "$sha")" "$sha" -- .claude/strumenti 2>/dev/null | head -n 1)
        out=$(FUB_CUSTODE=1 SHA_LETTO=$sha FOTO_VISTE=$foto "$FUB_DIR/unisci.sh" "$n" "$riga" 2>&1)
        if grep -q '^unita' <<<"$out"; then fatto "unita #$n ($breve)$(grep -m1 spuntata <<<"$out" | sed 's/^/, /')"; rm -f "$S/approvate/$n" "$S/manutentore/$n"
          grep -q '^ATTENZIONE' <<<"$out" && avviso "unita-$n" "#$n ($breve) unita, ma: $(sed -n 's/^ATTENZIONE: //p' <<<"$out" | paste -sd';')"
          # Gli strumenti cambiati in main si reinstallano subito (installa.sh
          # sostituisce i file senza toccare quelli in uso: questo giro finisce
          # col custode vecchio, il prossimo avvio prende il nuovo).
          if [ -n "$tocca" ] && git fetch -q origin main && "$FUB_DIR/installa.sh" origin/main > /dev/null 2>&1; then
            fatto "strumenti reinstallati da main dopo #$n: il custode nuovo parte alla prossima accensione"
          fi
        else avviso "unione-$n-$sha" "#$n ($breve) verde e letta, ma non unita: $(tail -n 2 <<<"$out" | tr '\n' ' ')"; fi
        continue
      fi
      git fetch -q origin main "+refs/heads/$r:refs/remotes/origin/$r" 2>/dev/null; innesta
      if [ -f "$S/approvate/$n" ]; then read -r c _ < "$S/approvate/$n"; else c=origin/main; fi
      # Le foto del robot arrivate dopo la lettura (o tutte, senza lettura),
      # non quelle di altre PR entrate con main.
      if git log --format=%s "$sha" "^$c" ^origin/main 2>/dev/null | grep -q "$FOTO_ROBOT"; then
        grep -qxF "foto-$n-$sha" "$S/avvisati" && continue
        [ $prova = 1 ] && { echo "avviserebbe: #$n foto del robot da guardare"; continue; }
        out=$("$FUB_DIR/foto.sh" "$n" 2>&1 | tail -n 14)
        avviso "foto-$n-$sha" "#$n ($breve) verde, il robot ha committato foto: guardale, poi approva.sh $n --foto"$'\n'"$out"
      else
        avviso "verde-$n-$sha" "#$n ($breve) tutta verde, da leggere: leggi.sh $n, poi approva.sh $n"
      fi
      continue
    fi
    [ -n "$attese" ] && continue
    solo_banco=1; tutti_inst=1; issues=""; corse=""; rossi=""
    while IFS=$'\t' read -r nome url <&4; do
      job=${url##*/job/}; job=${job%%[!0-9]*}; corsa=$(sed -n 's#.*/runs/\([0-9]*\)/job.*#\1#p' <<<"$url")
      case $nome in "banco visivo"*) [[ ,$etich, == *,baseline-a-mano,* ]] || continue ;; esac
      solo_banco=0
      [ -n "$job" ] && e=$(errori_job "$job" 10) || e="(non è un job di Actions: $url)"
      if i=$(instabile "$e"); then issues="$issues #$i"; corse="$corse $corsa"
      else tutti_inst=0; rossi+="== $nome"$'\n'"$e"$'\n'; fi
    done 4< <(jq -r '.ko[] | [.n, .u] | @tsv' <<<"$p")
    if [ $solo_banco = 1 ]; then
      # Il robot delle baseline parte alla fine della CI: se dopo 40 minuti
      # la testa è la stessa, non è partito o non ha potuto.
      t=$(date -d "$fine" +%s 2>/dev/null || echo 0)
      [ $(( $(date +%s) - t )) -gt 2400 ] &&
        avviso "banco-$n-$sha" "#$n ($breve) rossa solo sul banco visivo e il robot non ha committato foto: foto.sh $n ultima"
      continue
    fi
    if [ $tutti_inst = 1 ]; then
      for c in $(tr ' ' '\n' <<<"$corse" | sort -u); do
        t=$(gh api "repos/{owner}/{repo}/actions/runs/$c" -q .run_attempt 2>/dev/null)
        if [ "${t:-9}" -ge 2 ] || [ -f "$S/rilanciate/$c" ]; then
          avviso "instabile-$n-$sha-$c" "#$n ($breve) cade ancora per un test instabile noto ($issues) dopo un rilancio: va capito (rossi.sh $n)"
        elif [ $prova = 1 ]; then echo "farebbe: rilancio della corsa $c di #$n (instabile noto$issues)"
        elif gh run rerun "$c" --failed > /dev/null 2>&1; then touch "$S/rilanciate/$c"; fatto "rilanciati i rossi di #$n ($breve): instabile noto$issues"; ricorre "$issues"
        else avviso "rilancio-$n-$c" "#$n ($breve): rilancio della corsa $c rifiutato"; fi
      done
    else
      avviso "rosso-$n-$sha" "#$n ($breve) rossa:"$'\n'"${rossi%$'\n'}"
    fi
  done 3< <(jq -c '
    def stato: if .__typename == "StatusContext" then (.state | ascii_downcase)
               elif .status != "COMPLETED" then "pending"
               else (.conclusion // "" | ascii_downcase) end;
    .[] |
    ([.statusCheckRollup[]? | {g: ((.workflowName // "") + "/" + (.name // .context)), n: (.name // .context),
       t: (.startedAt // ""), f: (.completedAt // ""), s: stato, u: (.detailsUrl // .targetUrl // "")}]
       | group_by(.g) | map(max_by(.t))) as $c |
    {n: .number, r: .headRefName, sha: .headRefOid, bozza: .isDraft, m: .mergeable, et: [.labels[]?.name],
     ok: ($c | map(select(.s | IN("success", "neutral", "skipped"))) | length),
     att: ($c | map(select(.s | IN("pending", "expected", "queued", "in_progress", ""))) | length),
     ko: [$c[] | select(.s | IN("failure", "timed_out", "cancelled", "action_required", "startup_failure", "error")) | {n, u}],
     fine: ($c | map(.f) | max // "")}' <<<"$dati")

  # Le PR che aspettano un'altra: le catene, poi quelle le cui attese sono
  # tutte chiuse.
  custode_fermato > /dev/null && return 0
  git fetch -q origin 2>/dev/null; innesta
  lega_catene
  for f in "$S"/dipende/*; do
    [ -f "$f" ] || continue; n=${f##*/}
    attese=$(attese_di "$n")
    if [ -n "$attese" ]; then catena "$n" "$attese"; continue; fi
    r=$(ramo_di "$n")
    [ -n "$r" ] || { [ $prova = 1 ] || rm -f "$f"; continue; }
    c=""; e=""
    for d in $(cat "$f"); do
      t=$(gh pr view "$d" --json state -q .state 2>/dev/null) && [ -n "$t" ] || { e=1; break; }
      [ "$t" = MERGED ] || c="$c #$d"
    done
    [ -n "$e" ] && continue   # GitHub non risponde: si riguarda al giro dopo
    if [ -n "$c" ]; then avviso "dipende-$n" "#$n aspettava$c, chiusa senza unione: dipende.sh $n --via"; continue; fi
    # Una PR sopra che ha già preso l'ultima testa delle PR sotto non si
    # riallinea quando queste entrano: la sua CI ha già provato quei commit, e
    # un'altra corsa non proverebbe niente di nuovo (un conflitto con main la
    # allinea comunque, più sopra). Vale solo per le unioni a due genitori: di
    # una PR unita in un commit solo la sopra non ha l'unione, e la prende ora.
    t=""; da_riallineare "origin/$r" > /dev/null && t=1
    for d in $(cat "$f"); do
      sha=$(gh pr view "$d" --json headRefOid -q .headRefOid 2>/dev/null)
      [ -n "$sha" ] && git merge-base --is-ancestor "$sha" "origin/$r" 2>/dev/null || t=1
    done
    if [ -z "$t" ]; then [ $prova = 1 ] || { rm -f "$f"; fatto "#$n: unite le PR che aspettava, ne aveva già i commit"; }; continue; fi
    if [ $prova = 1 ]; then echo "farebbe: allinea.sh $r (attese unite)"; continue; fi
    out=$("$FUB_DIR/allinea.sh" "$r" 2>&1 | tail -n 1)
    if grep -qE ': (allineato|già allineato)' <<<"$out"; then fatto "#$n: unite le PR che aspettava, ${out#*: }"; rm -f "$f"
    else avviso "dipende-$n-$(date +%F)" "#$n: unite le PR che aspettava, ma $out"; fi
  done

  # La coda, in ordine d'arrivo, finché c'è posto.
  for f in $(ls -tr "$S"/coda/*.conf 2>/dev/null); do
    [ "$mie" -lt "$FUB_MAX_PR" ] || break
    unset RAMO TITOLO PAUSA LETTO RIGA; . "$f"
    in_pausa > /dev/null && [ "${PAUSA:-0}" != 1 ] && continue
    if [ $prova = 1 ]; then echo "farebbe: apre la PR di $RAMO"; mie=$((mie + 1)); continue; fi
    out=$(gh pr create --head "$RAMO" --base main -t "$TITOLO" -F "${f%.conf}.md" 2>&1 | tail -n 1)
    n=${out##*/}
    if [[ $n =~ ^[0-9]+$ ]]; then
      [ -n "${LETTO:-}" ] && printf '%s 0\n%s\n' "$LETTO" "${RIGA:-}" > "$S/approvate/$n"
      rm -f "$f" "${f%.conf}.md"; mie=$((mie + 1)); fatto "aperta #$n dalla coda: $TITOLO"
    else avviso "coda-$RAMO-$(date +%F)" "PR in coda per $RAMO non aperta: $out"; fi
  done

  # Le prove presto sul cluster (invia.sh → prova.sh --relativi): un rosso
  # sveglia, un verde si annota; l'esito di un commit già superato si butta.
  for f in "$S"/prove/*; do
    [ -f "$f" ] || continue
    read -r c e ramo < "$f"
    # Senza risposta l'esito resta per il giro dopo; un ramo tolto dà una
    # risposta vuota, e il suo esito si butta.
    h=$(git ls-remote origin "refs/heads/$ramo" 2>/dev/null) || continue
    h=${h%%$'\t'*}
    if [ "$h" != "$c" ]; then :
    elif [ "$e" = verde ]; then fatto "prova sul cluster verde: $ramo (${c:0:9})"
    else avviso "prova-$ramo-$c" "prova sul cluster ROSSA su $ramo (${c:0:9}), prima della CI:"$'\n'"$(tail -n +2 "$f")"; fi
    [ $prova = 1 ] || rm -f "$f"
  done

  # Gli allarmi del PC delle prove (la guardia della reattività di
  # aggiorna-pc.sh): un peggioramento di main nell'app vera. Letti e svuotati
  # ogni 20 minuti; un cluster spento non è un errore.
  if [ -n "${FUB_CLUSTER:-}" ] && [ $(( $(date +%s) - $(stat -c %Y "$S/allarmi-visti" 2>/dev/null || echo 0) )) -ge 1200 ]; then
    # Il file si sposta prima di leggerlo: una riga scritta nel mezzo resta per
    # la volta dopo. Uno già spostato e mai letto fino in fondo si rilegge.
    leggi='f=$HOME/.local/opt/fub/allarmi; [ -s "$f" ] && cat "$f"'
    [ $prova = 1 ] || { touch "$S/allarmi-visti"; leggi='f=$HOME/.local/opt/fub/allarmi; [ -s "$f.letti" ] || { [ -s "$f" ] && mv -f "$f" "$f.letti"; }; [ -s "$f.letti" ] && cat "$f.letti" && rm -f "$f.letti"'; }
    while IFS= read -r riga; do
      [ -n "$riga" ] && avviso "allarme-$(md5sum <<<"$riga" | cut -c1-12)" "PC delle prove: $riga"
    done < <(if cluster_qui; then bash -c "$leggi"; else timeout 30 ssh -o ConnectTimeout=5 -o BatchMode=yes "$FUB_CLUSTER" "$leggi"; fi 2>/dev/null)
  fi

  # Una PR mia che non cambierebbe più niente in main (tutto il suo contenuto
  # è entrato con un'altra) si chiude col suo ramo; il worktree, se pulito, va
  # via. Si guarda solo quando main si è mosso.
  git fetch -q origin main 2>/dev/null; innesta
  c=$(git rev-parse origin/main 2>/dev/null)
  if [ -n "$c" ] && [ "$c" != "$(cat "$S/main-visto" 2>/dev/null)" ]; then
    while IFS=$'\t' read -r n r <&5; do
      git fetch -q origin "+refs/heads/$r:refs/remotes/origin/$r" 2>/dev/null || continue
      t=$(unita_in_main "origin/$r") || continue
      [ "$t" = "$(git rev-parse 'origin/main^{tree}')" ] || continue
      if [ $prova = 1 ]; then echo "farebbe: chiude #$n ($r), già tutta in main"; continue; fi
      # Senza --delete-branch, che toglierebbe anche il ramo locale alla cieca.
      h=$(git rev-parse "origin/$r")
      gh pr close "$n" -c "Tutto quello che questa PR porta è già in \`main\`: unirla non cambierebbe niente. Chiusa dal custode degli strumenti." > /dev/null 2>&1 || continue
      rm -f "$S/approvate/$n" "$S/dipende/$n" "$S/manutentore/$n"; g=""
      [ "$(git ls-remote origin "refs/heads/$r" 2>/dev/null | cut -f1)" = "$h" ] && git push -q origin --delete "$r" 2>/dev/null
      w=$(worktree_di "$r")
      if [ -n "$w" ] && [ -z "$(git -C "$w" status --porcelain | grep -vx '?? apps/client/node_modules')" ] &&
         git merge-base --is-ancestor "refs/heads/$r" "$h"; then
        rm -f "$w/apps/client/node_modules"
        git worktree remove "$w" 2>/dev/null && git branch -D -q "$r" 2>/dev/null && g=", worktree tolto"
      fi
      fatto "chiusa #$n ($r): già tutta in main$g"
    done 5< <(jq -r --arg io "$io" '.[] | select(.author.login == $io and (.isDraft | not) and .mergeable != "CONFLICTING") | "\(.number)\t\(.headRefName)"' <<<"$dati")
    [ $prova = 1 ] || echo "$c" > "$S/main-visto"
  fi

  # La cartella principale segue main, se la macchina lo chiede
  # (FUB_SEGUI_MAIN=1): da lì Claude Code legge CLAUDE.md, AGENTS.md, le
  # skill e le impostazioni del progetto (l'anteprima sta in una cartella sua). Solo avanti veloce, solo da main senza modifiche
  # tracciate; dipendenze npm cambiate → avviso (npm ci e la 1432 da riavviare).
  if [ "${FUB_SEGUI_MAIN:-0}" = 1 ] && [ "$(git branch --show-current)" = main ] &&
     [ -z "$(git status --porcelain --untracked-files=no)" ] &&
     [ "$(git rev-parse HEAD)" != "$c" ] && git merge-base --is-ancestor HEAD origin/main; then
    vecchio=$(git rev-parse HEAD)
    if [ $prova = 1 ]; then echo "farebbe: cartella principale avanti fino a main"
    elif git merge --ff-only -q origin/main > /dev/null 2>&1; then
      fatto "cartella principale avanti: ${vecchio:0:9} → $(git rev-parse --short HEAD)"
      git diff --quiet "$vecchio" HEAD -- apps/client/package-lock.json package-lock.json ||
        avviso "lock-${c:0:9}" "main ha cambiato le dipendenze npm: npm ci in apps/client della cartella principale (le cartelle di lavoro usano i suoi node_modules)"
    else avviso "segui-main-${c:0:9}" "la cartella principale non va avanti da sola fino a main (un file non tracciato sulla strada?)"; fi
  fi

  # main: un rosso dopo un'unione si vede appena la corsa finisce. Ne gira una
  # alla volta, quindi può provare più unioni: l'avviso le elenca.
  # Ciò che GitHub non fa leggere non è né verde né un instabile: si riprova, ma
  # non a ogni giro, e alla terza volta si dice (main_illeggibile).
  c=""; e=""; h=""; verde=""; cad=""
  if main_da_leggere; then
    if out=$(corsa_main finita); then read -r c e h verde <<<"$out"
    else main_illeggibile "main-illeggibile-$(date +%F)" "le corse della CI di main non si leggono da GitHub: un rosso adesso non si vedrebbe"; fi
  fi
  esito=$e
  # Una corsa rilanciata tiene il suo numero: ogni tentativo ha il suo avviso,
  # o un rosso vero dopo il rilancio non lo direbbe nessuno.
  k="main-$c"; a=""
  if [[ "$esito" =~ ^(failure|cancelled|timed_out)$ ]]; then
    a=$(gh api "repos/{owner}/{repo}/actions/runs/$c" -q .run_attempt 2>/dev/null)
    [[ "$a" =~ ^[0-9]+$ ]] && [ "$a" -gt 1 ] && k="main-$c-$a"
  fi
  if [[ "$esito" =~ ^(failure|cancelled|timed_out)$ ]] && ! grep -qxF "$k" "$S/avvisati" &&
    { ! cad=$(job_caduti "$c") || [ -z "$cad" ]; }; then
    cad=""
    main_illeggibile "$k" "main rosso (corsa $c), job non leggibili: guardala con fub rossi main"
  elif [ -n "$c" ]; then rm -f "$S/main-letture"; fi
  if [ -n "$cad" ] && [[ "$esito" =~ ^(failure|cancelled|timed_out)$ ]] && ! grep -qxF "$k" "$S/avvisati"; then
    rossi=""; issues=""; tutti_inst=1
    while IFS=$'\t' read -r job nome come durato <&4; do
      # Un job annullato o scaduto non ha un errore suo: si dice quanto è durato.
      if [ "$come" != failure ]; then tutti_inst=0; rossi+="== $nome: annullato o scaduto dopo $durato min"$'\n'; continue; fi
      e=$(errori_job "$job" 8)
      if i=$(instabile "$e"); then issues="$issues #$i"; else tutti_inst=0; rossi+="== $nome"$'\n'"$e"$'\n'; fi
    done 4<<<"$cad"
    if [ $tutti_inst = 1 ]; then
      segna "$k"; ricorre "$issues"
      if corsa_main_dopo; then
        fatto "main rosso solo per test instabili noti ($issues), corsa $c: li rifà la corsa già partita o in attesa"
      elif [ "${a:-9}" -lt 2 ] && [ $prova = 0 ] && gh run rerun "$c" --failed > /dev/null 2>&1; then
        fatto "main rosso solo per test instabili noti ($issues): rilanciata la corsa $c"
      else fatto "main rosso solo per test instabili noti ($issues), corsa $c"; fi
    else
      unite=""
      [ -n "$verde" ] && unite=$(git log --first-parent --format=%s "$verde..$h" 2>/dev/null |
        sed -nE 's/^Merge pull request #([0-9]+) from [^/]+\/(.*)/#\1 (\2)/p; s/^(.*) \(#([0-9]+)\)$/#\2 (\1)/p' | paste -sd' ')
      unite=${unite:+", unite dopo l'ultima corsa verde: $unite"}
      avviso "$k" "main rosso (corsa $c$([ "$esito" = failure ] || echo ", fermata a metà"))$unite:"$'\n'"${rossi%$'\n'}"
    fi
  fi

  # Disco: la cartella dei log si svuota da sola di foto e log vecchi.
  if [ "$(liberi_mb "$FUB_LOG")" -lt "${FUB_LOG_MIN_MB:-3000}" ]; then
    if [ $prova = 1 ]; then echo "farebbe: pulizia di $FUB_LOG"
    else
      find "$FUB_LOG" -mindepth 1 -maxdepth 1 -type d -name 'foto-*' -mmin +360 -exec rm -rf {} +
      find "$FUB_LOG" -mindepth 1 -maxdepth 1 -type f \( -name '*.log' -o -name '*.zip' \) -mtime +2 -delete
      fatto "tolte foto e log vecchi da $FUB_LOG ($(liberi_mb "$FUB_LOG") MB liberi)"
    fi
    [ "$(liberi_mb "$FUB_LOG")" -lt "${FUB_LOG_MIN_MB:-3000}" ] &&
      avviso "disco-log-$(date +%F)" "disco dei log quasi pieno: $(liberi_mb "$FUB_LOG") MB liberi in $FUB_LOG"
  fi
  # Disco del repo: via i worktree già uniti (pulisci.sh --via), al più una
  # volta l'ora; se non basta, sveglia.
  if [ "$(liberi_mb "$FUB_REPO")" -lt 20000 ]; then
    if [ $prova = 1 ]; then echo "farebbe: pulisci.sh --via"
    elif [ -z "$(find "$S/pulito" -mmin -60 2>/dev/null)" ]; then
      touch "$S/pulito"
      out=$("$FUB_DIR/pulisci.sh" --via 2>&1 | grep -E '^(tolto|disco)' | tr '\n' ' ')
      [ -n "$out" ] && fatto "disco del repo basso, pulizia: $out"
    fi
    [ "$(liberi_mb "$FUB_REPO")" -lt 20000 ] && avviso "disco-repo-$(date +%F)" "disco del repo sotto 20 GB anche dopo pulisci.sh --via: $(liberi_mb "$FUB_REPO") MB liberi"
  fi
  [ "$(liberi_mb /tmp)" -lt 800 ] && avviso "disco-tmp-$(date +%F-%H)" "/tmp quasi pieno: $(liberi_mb /tmp) MB liberi (cache di Vitest?)"
  # La telemetria, una volta l'ora: staccata, così un GitHub lento non ferma
  # il giro. FUB_TELEMETRIA=0 la spegne.
  # E ogni 15 minuti le corse della CI appese (telemetria_ci.py), con un tempo
  # massimo: il 2026-12-22 main è rimasto 5 ore su un job senza che si vedesse.
  if [ "${FUB_TELEMETRIA:-1}" != 0 ] && { [ $prova = 1 ] || [ -z "$(find "$S/appese-guardate" -mmin -15 2>/dev/null)" ]; }; then
    [ $prova = 1 ] || touch "$S/appese-guardate"
    while IFS=$'\t' read -r k testo; do
      [ -n "$testo" ] && avviso "$k" "$testo"
    done < <(timeout 60 "$FUB_DIR/telemetria.sh" appese 2>/dev/null)
  fi
  if [ $prova = 0 ] && [ "${FUB_TELEMETRIA:-1}" != 0 ] && [ -z "$(find "$S/telemetria/raccolta" -mmin -60 2>/dev/null)" ]; then
    mkdir -p "$S/telemetria"; touch "$S/telemetria/raccolta"
    setsid nohup nice -n 10 "$FUB_DIR/telemetria.sh" giornaliero > "$FUB_LOG/telemetria.out" 2>&1 < /dev/null &
    # Il simulatore della notte su main (notte.sh), se il manutentore l'ha cambiato.
    [ "${FUB_NOTTE:-1}" != 0 ] && setsid nohup "$FUB_DIR/notte.sh" --sincronizza > "$FUB_LOG/notte-sincronizza.out" 2>&1 < /dev/null &
  fi
  # La pulizia dei worktree e dei rami che non servono più, una volta al
  # giorno, staccata: toglie solo ciò che è già in main (pulisci.sh) e mette
  # il resto fra le cose da decidere, senza svegliare. FUB_PULIZIA=0 la spegne.
  if [ $prova = 0 ] && [ "${FUB_PULIZIA:-1}" != 0 ] && [ -z "$(find "$S/pulizia-giorno" -mmin -1440 2>/dev/null)" ]; then
    touch "$S/pulizia-giorno"
    setsid nohup nice -n 10 "$FUB_DIR/pulisci.sh" --via > "$FUB_LOG/pulizia.out" 2>&1 < /dev/null &
  fi
  return 0
}

rapporto() {
  [ ${#fatti[@]} -gt 0 ] && { echo "fatto da solo:"; printf '  %s\n' "${fatti[@]}"; }
  [ ${#avvisi[@]} -gt 0 ] && { echo "urgente:"; printf '%s\n' "${avvisi[@]}"; }
  [ -s "$S/casella" ] && echo "nella casella: $(grep -cx -- '--' "$S/casella") avvisi (casella.sh)"
  echo "---"; "$FUB_DIR/pr.sh"
}
if [ $prova = 1 ]; then giro; exit 0; fi
fine=$(( $(date +%s) + ${FUB_CUSTODE_MAX:-28800} ))
# Solo un avviso urgente sveglia, e non subito: per FUB_CUSTODE_RACCOLTA
# secondi (10 minuti di serie) il custode fa ancora i suoi giri e raccoglie gli
# altri, così l'agente si sveglia una volta per più fatti. Ogni risveglio
# rilegge tutto il contesto dell'agente: è il costo che si risparmia. Gli
# avvisi che possono aspettare stanno nella casella e non svegliano.
primo=0
while [ "$(date +%s)" -lt "$fine" ]; do
  giro
  m=$(custode_fermato) && { echo "custode spento apposta: $m"; rapporto; exit 0; }
  if [ ${#avvisi[@]} -gt 0 ]; then
    [ $primo = 0 ] && primo=$(date +%s)
    [ $(( $(date +%s) - primo )) -ge "${FUB_CUSTODE_RACCOLTA:-600}" ] && { rapporto; exit 0; }
  fi
  sleep "${FUB_CUSTODE_PASSO:-180}"
done
echo "custode: 8 ore senza bisogno di te"; rapporto
