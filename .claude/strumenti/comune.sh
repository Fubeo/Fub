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
  SHA=$(git -C "$FUB_REPO" rev-parse "origin/$1")
  BASE=$(git -C "$FUB_REPO" merge-base origin/main "origin/$1")
  SEGNO=$(git -C "$FUB_REPO" diff "$BASE" "$SHA" -- . "${ESCLUSI_DIFF[@]}" | git -C "$FUB_REPO" patch-id --stable | cut -d' ' -f1)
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
  (cd "$FUB_REPO" &&
    gh api "repos/{owner}/{repo}/check-runs/$1/annotations" 2>/dev/null |
      jq -r '.[] | select(.message | test("Process completed with exit code|operation was canceled") | not)
             | "  ! \(.path):\(.start_line) \(.message | gsub("\\s+"; " ") | .[0:240])"' | head -n 6
    gh api "repos/{owner}/{repo}/actions/jobs/$1/logs" 2>/dev/null |
      sed 's/^[^ ]* //; s/\x1b\[[0-9;]*m//g' |
      grep -aE '##\[error\]|✘|✗|FAIL|×|AssertionError|error(\[| TS|:)|panicked|non può|timed out|Timeout|No space left|ROSSO|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|shutdown signal|lost communication' |
      grep -avE 'Process completed with exit code|✓|visto:|^ *PASS |_ON_FAILURE' |
      # Il banco di accessibilità elenca rientrati di 4 spazi gli «indecisi» di
      # axe e i rilievi del debito dichiarato: non sono errori, il rosso è la
      # riga «✗ <scena>». Senza, un `.kit-form-error[role]` passa per errore.
      grep -avE '^ {4}[^ ]+ \((dark|light)\) \[[a-z0-9-]+\] ' |
      awk '!visto[$0]++' | cut -c1-260 | head -n "${2:-12}")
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
