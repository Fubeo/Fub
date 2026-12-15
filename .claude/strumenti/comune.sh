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
[ -n "${FUB_PATH:-}" ] && export PATH="$FUB_PATH:$PATH"

# Un fatto in $FUB_STATO/eventi.log, con l'ora come quelli del custode: la
# telemetria ne ricava i tempi delle PR (in coda, letta).
evento() { echo "$(date '+%m-%d %H:%M') $*" >> "$FUB_STATO/eventi.log"; }

# Il worktree che tiene un ramo, se c'è.
worktree_di() {
  git -C "$FUB_REPO" worktree list --porcelain |
    awk -v b="refs/heads/$1" '/^worktree /{w = substr($0, 10)} $0 == "branch " b {print w}'
}

# Ferma lo strumento se questa macchina non ha un cluster.
serve_cluster() {
  [ -n "${FUB_CLUSTER:-}" ] && [ -n "${FUB_CLUSTER_CLONE:-}" ] ||
    { echo "nessun cluster in $FUB_CONF (FUB_CLUSTER, FUB_CLUSTER_CLONE)" >&2; exit 2; }
}

# Il diff di un ramo rispetto a main, senza foto, derivati del tema e file
# generati: imposta SHA, BASE e SEGNO (il patch-id del diff, che un'unione
# pulita di main non cambia; vuoto se resta niente). Lo usano le prove che si
# rifanno solo quando cambia il lavoro del ramo (rilettura.sh, app-vera.sh).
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

# Il login GitHub di chi lavora, letto una volta sola.
gh_utente() {
  local io; io=$(cat "$FUB_STATO/gh-utente" 2>/dev/null)
  [ -n "$io" ] || { io=$(cd "$FUB_REPO" && gh api user -q .login) && echo "$io" > "$FUB_STATO/gh-utente"; }
  echo "$io"
}

# Il primo rigo dei commit di foto che il robot delle baseline mette sulle PR.
FOTO_ROBOT='^test(banco): baseline dal runner'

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
