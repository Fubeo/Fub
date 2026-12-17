#!/usr/bin/env bash
# Stop hook (Fub): non si chiude il turno per aspettare la CI.
# 1. Un worktree con un ramo spinto ha commit non spinti → blocca: si spinge
#    subito, mai tenere fermo un push per «risparmiare» una corsa o aspettare
#    che un'altra PR entri in main. Vale anche in pausa.
# 1b. La casella degli avvisi del custode (casella.sh) non è vuota → blocca:
#    il custode non sveglia per ciò che può aspettare, l'agente lo legge alla
#    fine di ogni passo. Vale anche in pausa.
# 1c. Il custode gira e nessuna sveglia (sveglia.sh) aspetta la casella →
#    blocca: senza, un turno chiuso resta fermo finché il manutentore non
#    scrive, anche con PR verdi da leggere o rossi da rilanciare (la notte
#    del 2026-12-12). Vale anche in pausa.
# 2. Una CI gira sui rami delle PR aperte → blocca, senza la via d'uscita
#    «i passi restanti hanno bisogno della CI»: c'è sempre un'area aperta.
#    Niente subagent (vietati dal manutentore fino a nuovo avviso).
#    Tace in due casi (il manutentore, 2026-12-10): durante la pausa del lavoro
#    nuovo (pausa.sh), perché non c'è altro da prendere; col custode acceso,
#    perché è lui ad aspettare la CI e a svegliare la sessione.
# 3. Fuori dalla pausa, una riga di «In coda» in docs/TODO.md di main senza il
#    suo ramo (area.sh) → blocca, anche col custode acceso: il manutentore non
#    vuole che il lavoro si fermi da solo fra un'area e l'altra (2026-12-11).
#    In pausa, o con ogni riga in coda già su un ramo, si chiude.
# Al più un blocco per turno, con un messaggio corto.
input=$(cat)
conf=${FUB_STRUMENTI_CONF:-$HOME/.config/fub-strumenti.conf}
# shellcheck disable=SC1090
[ -f "$conf" ] && . "$conf"
[ -d "${FUB_REPO:-}/.git" ] || exit 0   # macchina senza strumenti: niente controllo
stato=${FUB_STATO:-$HOME/.local/state/fub-strumenti}

# Il processo `<nome>.sh` del file `<nome>.pid` dello stato gira.
vivo() { local p; p=$(cat "$stato/$1.pid" 2>/dev/null); [ -n "$p" ] && tr '\0' '\n' <"/proc/$p/cmdline" 2>/dev/null | grep -q "$1\.sh\$"; }
manca_sveglia() { vivo custode && ! vivo sveglia; }
SVEGLIA="No waiter on the guard's inbox: start sveglia.sh with run_in_background before ending the turn, so its notices wake you."

sid=$(jq -r '.session_id // "x"' <<<"$input")
active=$(jq -r '.stop_hook_active // false' <<<"$input")
count_file="${TMPDIR:-/tmp}/fub-ci-stop-$sid"
if [ "$active" != true ]; then echo 0 >"$count_file"; fi
count=$(cat "$count_file" 2>/dev/null || echo 0)
# Una volta per turno: il messaggio costa contesto. Fa eccezione la sveglia
# (1c): senza, il turno resta fermo, quindi si chiede anche dopo un altro
# blocco, al più una seconda volta.
if [ "$count" -ge 1 ]; then
  [ "$count" -ge 2 ] && exit 0
  if manca_sveglia; then
    echo 2 >"$count_file"
    jq -n --arg r "$SVEGLIA" '{decision:"block", reason:$r}'
  fi
  exit 0
fi

block() {
  echo $((count + 1)) >"$count_file"
  jq -n --arg r "$1" '{decision:"block", reason:$r}'
  exit 0
}

# 1. push trattenuti (solo i rami che hanno già un upstream: i worktree dei
#    coder senza upstream non contano)
ahead=""
for wt in "$FUB_REPO"/.claude/worktrees/*/; do
  [ -d "$wt" ] || continue
  n=$(git -C "$wt" rev-list --count '@{upstream}..HEAD' 2>/dev/null) || continue
  [ "${n:-0}" -gt 0 ] && ahead="$ahead $(basename "$wt")($n)"
done
if [ -n "$ahead" ]; then
  block "Unpushed:$ahead. Push now, then keep working."
fi

# 1b. la casella degli avvisi del custode: si apre alla fine di ogni passo,
#     anche in pausa (sono correzioni di PR già aperte, non lavoro nuovo).
if [ -s "$stato/casella" ]; then
  k=$(grep -cx -- '--' "$stato/casella")
  block "$k warning(s) in the guard's inbox: run casella.sh, handle them, then go back to your work."
fi

# 1c. il custode senza una sveglia che aspetti i suoi avvisi: dopo gli altri
#     controlli, perché un blocco per turno basta a zittirli (la sveglia ha la
#     sua seconda occasione in cima).
if [ -f "$stato/pausa" ]; then
  manca_sveglia && { count=1; block "$SVEGLIA"; }
  exit 0
fi
cd "$FUB_REPO" || exit 0

# 3. righe di «In coda» in docs/TODO.md di main senza un ramo (area.sh)
libere=$(git show origin/main:docs/TODO.md 2>/dev/null | awk '/^## /{s = ($0 == "## In coda"); next} s && /^- /' |
  grep -vxcFf <(cat "$stato"/aree/* 2>/dev/null))
if [ "${libere:-0}" -gt 0 ]; then
  block "$libere line(s) of «In coda» in docs/TODO.md without a branch (fub area lists them). Don't stop: start the next one now and mark it with fub area \"<line text>\" <branch>."
fi

manca_sveglia && { count=1; block "$SVEGLIA"; }

# 2. CI in corso: non col custode acceso
pid=$(cat "$stato/custode.pid" 2>/dev/null)
[ -n "$pid" ] && tr '\0' '\n' <"/proc/$pid/cmdline" 2>/dev/null | grep -q 'custode\.sh$' && exit 0
branches=$(timeout 15 gh pr list --author @me --state open --json headRefName -q '.[].headRefName' 2>/dev/null) || exit 0
[ -z "$branches" ] && exit 0
runs=$( { timeout 15 gh run list --status in_progress -L 50 --json headBranch,databaseId -q '.[]|"\(.headBranch) \(.databaseId)"'
          timeout 15 gh run list --status queued -L 50 --json headBranch,databaseId -q '.[]|"\(.headBranch) \(.databaseId)"'; } 2>/dev/null)
busy=$(awk 'NR==FNR{b[$1]=1;next} ($1 in b){print $1" (run "$2")"}' <(printf '%s\n' "$branches") <(printf '%s\n' "$runs") | sort -u | head -8 | paste -sd, -)
[ -z "$busy" ] && exit 0

n=$(tr ',' '\n' <<<"$busy" | grep -c .)
block "CI running on $n PR. Don't wait: continue unblocked work (no subagents)."
