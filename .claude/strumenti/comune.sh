# comune.sh: letto da ogni strumento con `. comune.sh`. Le cose di una
# macchina (dov'è il repo, il cluster, le cartelle) stanno in
# ~/.config/fub-strumenti.conf, fuori dal repo: installa.sh lo prepara.
FUB_CONF=${FUB_STRUMENTI_CONF:-$HOME/.config/fub-strumenti.conf}
# shellcheck disable=SC1090
[ -f "$FUB_CONF" ] && . "$FUB_CONF"
[ -d "${FUB_REPO:-}/.git" ] || { echo "FUB_REPO non indica il repo di Fub: correggi $FUB_CONF" >&2; exit 2; }
FUB_DIR=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
FUB_LOG=${FUB_LOG:-${TMPDIR:-/tmp}/fub-strumenti}
FUB_STATO=${FUB_STATO:-$HOME/.local/state/fub-strumenti}
FUB_MAX_PR=${FUB_MAX_PR:-8}
mkdir -p "$FUB_LOG" "$FUB_STATO"
# Il modo del lavoro pesante, scelto con `fub modo` e scritto in
# $FUB_STATO/modo: «cluster» (di serie) manda le corsie di cl.sh, le prove,
# il .deb, l'app vera e i giri a tempo al PC delle prove via ssh; «local» li
# fa girare su questa macchina, con i valori di $FUB_CONF_LOCAL (accanto a
# $FUB_CONF, `-local.conf`) sopra quelli del cluster: cloni, ambiente,
# tetti di memoria delle corsie. Gli strumenti vedono FUB_CLUSTER=local.
FUB_CONF_LOCAL=${FUB_CONF%.conf}-local.conf
# Senza il file (modo «cluster») `cat` fallisce: con `|| true` non ferma chi
# legge queste righe con `set -e` (env.sh, corpo.sh, installa.sh).
FUB_MODO=$(cat "$FUB_STATO/modo" 2>/dev/null || true); [ "$FUB_MODO" = local ] || FUB_MODO=cluster
if [ "$FUB_MODO" = local ]; then
  # shellcheck disable=SC1090
  [ -f "$FUB_CONF_LOCAL" ] && . "$FUB_CONF_LOCAL"
  FUB_CLUSTER=local
fi
[ -n "${FUB_PATH:-}" ] && export PATH="$FUB_PATH:$PATH"

# Un fatto in $FUB_STATO/eventi.log, con l'ora come quelli del custode: la
# telemetria ne ricava i tempi delle PR (in coda, letta).
evento() { echo "$(date '+%m-%d %H:%M') $*" >> "$FUB_STATO/eventi.log"; }

# Il worktree che tiene un ramo, se c'è.
worktree_di() {
  git -C "$FUB_REPO" worktree list --porcelain |
    awk -v b="refs/heads/$1" '/^worktree /{w = substr($0, 10)} $0 == "branch " b {print w}'
}

# Esito 0 nel local mode. Si legge ogni volta dal file, non dalla variabile:
# il custode e l'avviso del lavoro fermo girano per ore, e un cambio di modo
# deve valere anche per loro senza riaccenderli.
cluster_qui() { [ "$(cat "$FUB_STATO/modo" 2>/dev/null)" = local ]; }

# sul_cluster <comando>: una riga di shell sul cluster (ssh), o qui nel
# local mode, dalla casa come la fa ssh; lo stdin passa.
sul_cluster() {
  if cluster_qui; then (cd ~ && bash -c "$1"); else ssh "$FUB_CLUSTER" "$1"; fi
}
# al_cluster <file> <percorso>: copia un file sul cluster; il percorso è
# relativo alla casa o assoluto, come per scp.
al_cluster() {
  if cluster_qui; then (cd ~ && cp -f -- "$1" "$2"); else scp -q "$1" "$FUB_CLUSTER:$2"; fi
}
# dal_cluster <percorso, anche con *> <cartella>: il contrario.
dal_cluster() {
  # shellcheck disable=SC2086 # il percorso può essere un glob, come per scp
  if cluster_qui; then (cd ~ && cp -f -- $1 "$2"); else scp -q "$FUB_CLUSTER:$1" "$2"; fi
}

# Ferma lo strumento se questa macchina non ha un cluster.
serve_cluster() {
  [ -n "${FUB_CLUSTER:-}" ] && [ -n "${FUB_CLUSTER_CLONE:-}" ] ||
    { echo "nessun cluster in $FUB_CONF (FUB_CLUSTER, FUB_CLUSTER_CLONE)" >&2; exit 2; }
}

# Il diff di un ramo rispetto a main, senza foto, derivati del tema e file
# generati: imposta SHA, BASE e SEGNO (il patch-id del diff, che un'unione
# pulita di main non cambia; vuoto se resta niente). Lo usano le prove che si
# rifanno solo quando cambia il lavoro del ramo (app-vera.sh).
ESCLUSI_DIFF=(':!apps/client/bench/baseline' ':!apps/client/theme/author' ':!**/*.generated.*'
  ':!**/skin.css' ':!**/sheet-dark.css' ':!**/sheet-light.css' ':!**/package-lock.json')
segno_diff() {
  git -C "$FUB_REPO" fetch -q origin main "+refs/heads/$1:refs/remotes/origin/$1" || { echo "$1: ramo non spinto" >&2; return 1; }
  innesta
  SHA=$(git -C "$FUB_REPO" rev-parse "origin/$1")
  BASE=$(git -C "$FUB_REPO" merge-base origin/main "origin/$1")
  SEGNO=$(git -C "$FUB_REPO" diff "$BASE" "$SHA" -- . "${ESCLUSI_DIFF[@]}" | git -C "$FUB_REPO" patch-id --stable | cut -d' ' -f1)
}

# --- Le PR unite in un commit solo ------------------------------------------
# Dal 2026-12-23 unisci.sh fa di ogni PR un commit solo su main: il ramo non ne
# è più antenato, e da solo git direbbe che il suo lavoro manca. Il commit
# porta la riga «Testa del ramo: <commit>»; innesta() ne ricava, solo in questo
# repo, il commit d'unione che sarebbe stato (gli stessi dati, con la testa del
# ramo come secondo genitore) e lo mette in refs/fub/innesti/<commit>, dove git
# lo legge al posto di quello vero (`git replace`, con una base sua). Così ogni
# domanda degli strumenti («è già in main?», la base di un diff, l'unione di
# main in un ramo costruito su un altro) ha la risposta giusta sia per le unioni
# di prima sia per quelle di adesso, e i commit del ramo restano nel repo.
# Vale solo per gli strumenti: `git` a mano, `fub env` e GitHub vedono la
# storia com'è. git_vero la vede così anche da qui.
export GIT_REPLACE_REF_BASE=refs/fub/innesti/
git_vero() { GIT_NO_REPLACE_OBJECTS=1 git -C "$FUB_REPO" "$@"; }
# unita_in_main <ref>: l'albero di origin/main con dentro <ref>, come lo unisce
# GitHub: senza il driver di docs/TODO.md, che lascia cadere uno spostamento o
# una riga di prosa e farebbe sembrare «già in main» una PR che non lo è.
# Esito 1 con un conflitto.
unita_in_main() {
  local t
  t=$(git -C "$FUB_REPO" -c merge.fub-todo.driver='git merge-file -q %A %O %B' merge-tree --write-tree origin/main "$1" 2>/dev/null) || return 1
  echo "${t%%$'\n'*}"
}
# Le firme che non entrano mai in un commit di main.
FIRME='co-authored-by|generated with|claude-session|claude\.ai/code'

# innesta: da chiamare dopo ogni fetch di main, prima di chiedere che cosa c'è
# in main. Guarda solo i commit nuovi. Un innesto si fa solo se l'albero del
# commit è quello che git ricava unendo la testa del ramo al suo genitore: se
# no la riga non prova niente, il commit va in $FUB_STATO/innesti-no e il ramo
# conta come NON unito. Esito 1 se manca una testa e GitHub non la dà: si
# riprova alla chiamata dopo.
innesta() {
  local punta visto s t h n a guasto=0 f=$FUB_STATO/innesti-visto
  punta=$(git_vero rev-parse -q --verify origin/main) || return 0
  visto=$(cat "$f" 2>/dev/null)
  [ "$punta" = "$visto" ] && return 0
  [ -n "$visto" ] && git_vero merge-base --is-ancestor "$visto" "$punta" 2>/dev/null || visto=""
  while read -r s t; do
    git_vero rev-parse -q --verify "refs/fub/innesti/$s" > /dev/null && continue
    h=$(git_vero log -1 --format=%b "$s" | sed -nE 's/^Testa del ramo: ([0-9a-f]{40})\r?$/\1/p' | tail -n 1)
    [ -n "$h" ] || continue
    if ! git_vero cat-file -e "$h^{commit}" 2>/dev/null; then
      # Unita da un'altra macchina: GitHub tiene la testa di ogni PR.
      n=$(sed -nE 's/.*\(#([0-9]+)\)$/\1/p' <<<"$t")
      git_vero fetch -q origin "refs/pull/${n:-0}/head" < /dev/null 2>/dev/null
      git_vero cat-file -e "$h^{commit}" 2>/dev/null || { guasto=1; continue; }
    fi
    # Come unisce GitHub: senza innesti e senza il driver di docs/TODO.md.
    a=$(git_vero -c merge.fub-todo.driver='git merge-file -q %A %O %B' merge-tree --write-tree "$s^1" "$h" 2>/dev/null | head -n 1)
    if [ "$a" != "$(git_vero rev-parse "$s^{tree}")" ]; then
      grep -qxF "$s $h" "$FUB_STATO/innesti-no" 2>/dev/null ||
        { echo "$s $h" >> "$FUB_STATO/innesti-no"; evento "unione ${s:0:9}: l'albero non è quello del ramo ${h:0:9}, il ramo conta come non unito"; }
      continue
    fi
    a=$(git_vero cat-file commit "$s" | LC_ALL=C awk -v h="$h" '{print} !f && /^parent /{print "parent " h; f = 1}' |
      git_vero hash-object -t commit -w --stdin) && git_vero update-ref "refs/fub/innesti/$s" "$a" || guasto=1
  done < <(git_vero log --first-parent --reverse --max-parents=1 --grep='^Testa del ramo: ' --format='%H %s' "${visto:+$visto..}$punta")
  [ $guasto = 0 ] && echo "$punta" > "$f.$$" && mv -f "$f.$$" "$f"
  return $guasto
}

# da_riallineare <commit>: esito 0, col motivo, se il commit porta lavoro di
# una PR già unita in un commit solo che non ha ancora preso da main (un ramo
# costruito su un altro, o andato avanti dopo la sua unione). GitHub, che non
# ha gli innesti, lo unirebbe da una base troppo vecchia: una riga che la PR
# sotto ha messo e questa toglie tornerebbe in main senza un conflitto. Dopo
# allinea.sh main è davvero fra i suoi antenati e il motivo cade.
da_riallineare() {
  unione_dubbia "$1" && return 0
  [ "$(git -C "$FUB_REPO" merge-base --all origin/main "$1" | sort)" != "$(git_vero merge-base --all origin/main "$1" | sort)" ] &&
    echo "porta i commit di una PR già unita: prima allinea.sh"
}
# unione_dubbia <commit>: come sopra, per un'unione senza innesto (innesti-no):
# lì nemmeno allinea.sh sa la base giusta, e main si unisce a mano.
unione_dubbia() {
  local s h mb
  [ -f "$FUB_STATO/innesti-no" ] || return 1
  while read -r s h; do
    git_vero merge-base --is-ancestor "$s" "$1" && continue
    mb=$(git_vero merge-base "$h" "$1") || continue
    git_vero merge-base --is-ancestor "$mb" origin/main ||
      { echo "porta i commit di ${h:0:9}, unito in ${s:0:9} con un albero diverso: main va unito a mano"; return 0; }
  done < "$FUB_STATO/innesti-no"
  return 1
}

# Quante PR aperte ho.
mie_pr() { (cd "$FUB_REPO" && gh pr list --author @me --json number -q length); }

# La pausa del lavoro nuovo (pausa.sh): stampa il motivo, se c'è.
in_pausa() { [ -f "$FUB_STATO/pausa" ] && cat "$FUB_STATO/pausa"; }

# processo_vivo <nome>: il pid di <nome>.sh, quello del suo file .pid, se gira
# davvero (un pid riusato da un altro programma non conta).
processo_vivo() {
  local p; p=$(cat "$FUB_STATO/$1.pid" 2>/dev/null)
  [ -n "$p" ] && { tr '\0' '\n' < "/proc/$p/cmdline"; } 2>/dev/null | grep -q "$1\.sh\$" && echo "$p"
}

# Il custode spento apposta (fub custode ferma): stampa il motivo, se è così.
# Finché c'è questo segno nessuno lo riaccende da solo, nemmeno l'inizio di
# una sessione: solo `fub custode`.
custode_fermato() { [ -f "$FUB_STATO/custode-fermo" ] && cat "$FUB_STATO/custode-fermo"; }

# Accende il custode staccato dalla shell dello strumento, che altrimenti lo
# porta con sé, e con lui l'avviso del lavoro fermo (stallo.sh).
accendi_custode() {
  setsid nohup "$FUB_DIR/custode.sh" > "$FUB_LOG/custode.out" 2>&1 < /dev/null &
  "$FUB_DIR/stallo.sh" --avvia
  sleep 1
}

# Il login GitHub di chi lavora, letto una volta sola.
gh_utente() {
  local io; io=$(cat "$FUB_STATO/gh-utente" 2>/dev/null)
  [ -n "$io" ] || { io=$(cd "$FUB_REPO" && gh api user -q .login) && echo "$io" > "$FUB_STATO/gh-utente"; }
  echo "$io"
}

# Quanti secondi si aspetta GitHub per una lettura della CI: il giro del custode
# non resta appeso a una connessione morta.
FUB_GH_TEMPO=${FUB_GH_TEMPO:-60}
# corsa_main [finita]: l'ultima corsa della CI di main che dice qualcosa: id,
# esito (vuoto: «-»), commit, e il commit dell'ultima verde prima di lei. Su
# main gira una corsa alla volta: quella in attesa non ha ancora job, e quella
# che una più nuova ha sostituito è `cancelled`. Con `finita`, solo le finite.
# Una annullata conta solo se dei job erano partiti (un job oltre il suo
# `timeout-minutes` risulta «cancelled»): quella sostituita in coda da una più
# nuova non ne ha nessuno. Il conto di una corsa finita non cambia, e si tiene.
# Se GitHub non si legge, o non si leggono i job di un'annullata, esito 1 e
# nessuna corsa: quella prima sarebbe la risposta sbagliata.
corsa_main() {
  local lista c s e h n visti=$FUB_STATO/main-annullate
  lista=$(timeout "$FUB_GH_TEMPO" gh run list --workflow ci.yml --branch main --limit 30 --json databaseId,headSha,status,conclusion \
    -q '.[] | "\(.databaseId) \(.status) \(if .conclusion == "" then "-" else .conclusion end) \(.headSha)"' < /dev/null 2>/dev/null) || return 1
  while read -r c s e h; do
    case $s in completed) ;; in_progress) [ -z "${1:-}" ] || continue ;; *) continue ;; esac
    if [ "$e" = cancelled ]; then
      n=$(awk -v c="$c" '$1 == c {print $2; exit}' "$visti" 2>/dev/null)
      if [ -z "$n" ]; then
        n=$(set -o pipefail; job_caduti "$c" | wc -l) || return 1
        echo "$c $n" >> "$visti"
      fi
      [ "$n" -gt 0 ] || continue
    fi
    echo "$c $e $h $(awk -v c="$c" 'dopo && $3 == "success" {print $4; exit} $1 == c {dopo = 1}' <<<"$lista")"
    return
  done <<<"$lista"
}
# job_caduti <corsa>: i job rossi, annullati o scaduti di una corsa: id, nome,
# esito e minuti che è durato. È il criterio di rosso di custode, rossi e rilancia. Esito diverso
# da 0 se non si leggono: allora «nessun job» non vuol dire niente.
job_caduti() {
  timeout "$FUB_GH_TEMPO" gh api "repos/{owner}/{repo}/actions/runs/$1/jobs?per_page=100" < /dev/null 2>/dev/null \
    -q '.jobs[] | select(.conclusion | IN("failure", "cancelled", "timed_out"))
        | "\(.id)\t\(.name)\t\(.conclusion)\t\((((.completed_at // .started_at) | fromdate) - (.started_at | fromdate)) / 60 | floor)"'
}
# corsa_main_dopo: esito 0 se su main una corsa gira o aspetta. Allora una
# finita non si rilancia: entrerebbe nella stessa fila e toglierebbe quella in
# attesa, cioè la prova del main di adesso.
corsa_main_dopo() {
  local n
  n=$(timeout "$FUB_GH_TEMPO" gh run list --workflow ci.yml --branch main --event push --limit 10 --json status -q '[.[] | select(.status != "completed")] | length' 2>/dev/null)
  [ "${n:-0}" -gt 0 ]
}

# Il primo rigo dei commit di foto che il robot delle baseline mette sulle PR.
FOTO_ROBOT='^test(banco): baseline dal runner'

# ci_intera <pr> <commit>: esito 0 solo se la corsa più recente di ci.yml su
# quel commit è finita verde; 1 = non c'è ancora, gira, o non si legge; 2 =
# finita non verde. Ne stampa il motivo. I controlli elencati sulla PR non
# bastano: nei primi minuti dopo una spinta c'è solo quello di npm, verde, e
# la CI non è ancora comparsa (così #844 è entrata senza che girasse,
# 2026-12-18). Le corse `action_required` non contano: GitHub le apre sulle
# spinte del robot delle baseline e non le esegue, la prova è la corsa con
# `riuso_di`. Una corsa partita prima che la PR fosse segnata pronta è quella
# corta della bozza.
ci_intera() {
  local corse pronta
  corse=$(cd "$FUB_REPO" && gh run list --workflow ci.yml --commit "$2" --limit 30 --json status,conclusion,createdAt 2>/dev/null) &&
    pronta=$(cd "$FUB_REPO" && gh api graphql -F owner='{owner}' -F name='{repo}' -F n="$1" -f query='
      query($owner: String!, $name: String!, $n: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $n) {
        timelineItems(last: 1, itemTypes: [READY_FOR_REVIEW_EVENT]) { nodes { ... on ReadyForReviewEvent { createdAt } } } } } }' \
      -q '.data.repository.pullRequest.timelineItems.nodes[0].createdAt // ""' 2>/dev/null) ||
    { echo "non leggo le corse della CI di ${2:0:9}"; return 1; }
  ci_esito "$pronta" <<<"$corse"
}
# La regola di ci_intera sulle corse (JSON di `gh run list` in ingresso).
ci_esito() { # $1 quando la PR è stata segnata pronta, o vuoto
  local esito
  esito=$(jq -r --arg pronta "${1:-}" '
    [.[] | select(.conclusion != "action_required" and .createdAt >= $pronta)] | sort_by(.createdAt) |
    if length == 0 then "manca" elif any(.status != "completed") then "gira" else last.conclusion end' 2>/dev/null)
  case $esito in
    success) return 0 ;;
    manca) echo "la CI intera non è ancora partita su questo commit"; return 1 ;;
    gira) echo "la CI intera gira ancora su questo commit"; return 1 ;;
    "") echo "non leggo le corse della CI"; return 1 ;;
    *) echo "l'ultima CI intera su questo commit è finita «$esito»"; return 2 ;;
  esac
}

# elenco_pr <campi>: `gh pr list` in JSON. Sulle spinte del robot delle
# baseline GitHub può lasciare vuoto statusCheckRollup anche se i controlli
# ci sono: in quel caso si leggono dal commit, se no la PR resta ferma senza
# che nessuno lo dica (#828, 2026-12-18).
elenco_pr() {
  local dati sha c
  dati=$(gh pr list --limit 50 --json "$1" 2>/dev/null) || return 1
  for sha in $(jq -r '.[] | select((.statusCheckRollup | length) == 0) | .headRefOid' <<<"$dati"); do
    c=$(gh api "repos/{owner}/{repo}/commits/$sha/check-runs?per_page=100" 2>/dev/null) || continue
    dati=$(jq --arg sha "$sha" --slurpfile c <(printf '%s' "$c") '
      map(if .headRefOid == $sha then .statusCheckRollup = [$c[0].check_runs[]? | {__typename: "CheckRun", name,
        status: (.status | ascii_upcase), conclusion: (.conclusion // "" | ascii_upcase),
        startedAt: .started_at, completedAt: .completed_at, detailsUrl: .details_url}] else . end)' <<<"$dati")
  done
  printf '%s\n' "$dati"
}

# errori_job <job> [righe]: le annotazioni di GitHub (file:riga e messaggio,
# senza quelle generiche), poi le righe d'errore del log del job, senza
# doppioni, al più [righe] (12). Va anche a corsa ancora in giro.
errori_job() {
  [ -n "${1:-}" ] || return 0
  local log; log=$(mktemp "$FUB_LOG/job.XXXXXX")
  (cd "$FUB_REPO" &&
    gh api "repos/{owner}/{repo}/check-runs/$1/annotations" 2>/dev/null |
      jq -r '.[] | select(.message | test("Process completed with exit code|operation was canceled") | not)
             | "  ! \(.path):\(.start_line) \(.message | gsub("\\s+"; " ") | .[0:240])"' | head -n 6
    gh api "repos/{owner}/{repo}/actions/jobs/$1/logs" 2>/dev/null |
      sed 's/^[^ ]* //; s/\x1b\[[0-9;]*m//g' > "$log"
    righe=$(grep -aE '##\[error\]|✘|✗|FAIL|×|AssertionError|error(\[| TS|:)|error during build|RollupError|Could not resolve|is not exported by|panicked|non può|timed out|Timeout|No space left|ROSSO|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|shutdown signal|lost communication' "$log" |
      grep -avE 'Process completed with exit code|✓|visto:|^ *PASS |_ON_FAILURE' |
      # Il banco di accessibilità elenca rientrati di 4 spazi gli «indecisi» di
      # axe e i rilievi del debito dichiarato: non sono errori, il rosso è la
      # riga «✗ <scena>». Senza, un `.kit-form-error[role]` passa per errore.
      grep -avE '^ {4}[^ ]+ \((dark|light)\) \[[a-z0-9-]+\] ' |
      awk '!visto[$0]++' | cut -c1-260 | head -n "${2:-12}")
    if [ -n "$righe" ]; then printf '%s\n' "$righe"
    else
      # Nessuna parola d'errore nota: le righe subito prima della caduta.
      grep -a -B 8 -m1 'Process completed with exit code' "$log" | grep -avE '^\s*$|exit code' |
        sed 's/^/  ? /' | cut -c1-260
    fi)
  rm -f "$log"
}

# instabile "<righe d'errore>": stampa l'issue se ogni riga è di un test
# instabile noto (instabili.txt) o rumore generico; altrimenti fallisce.
instabile() {
  local testo=$1 issue re resto
  [ -n "$testo" ] && [ -f "$FUB_DIR/instabili.txt" ] || return 1
  while IFS=$'\t' read -r issue re; do
    case $issue in '' | '#'*) continue ;; esac
    grep -qE -- "$re" <<<"$testo" || continue
    # Le righe di riepilogo («<passo>: ROSSO», «test run failed») non dicono
    # quale test: non contano.
    resto=$(grep -vE -- "$re" <<<"$testo" |
      grep -vE '^\s*$|exit code [0-9]|npm (ERR|error)!? *$|##\[error\]\s*$|: ROSSO\s*$|^error: test run failed|test result: FAILED|Write-Output "::error::')
    [ -z "$resto" ] && { echo "$issue"; return 0; }
  done < "$FUB_DIR/instabili.txt"
  return 1
}
