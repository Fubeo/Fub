#!/bin/bash
# invia.sh [--aggiungi <file>]... <worktree> "<messaggio>" [corpo.md "<titolo PR>"]:
# salva e spinge, con le regole del repo. Rifiuta: un messaggio fuori dalla
# forma `tipo(ambito): frase`, una firma o un trailer di coautore o di
# sessione, file nuovi non nominati (ognuno con --aggiungi, il percorso
# relativo al worktree: così non entra niente per sbaglio), controlli statici
# rossi. Salva le modifiche tracciate
# (add -u) più quelle già in stage, mai node_modules; spinge. Con corpo.md, se
# il ramo non ha PR, la apre pronta sotto FUB_MAX_PR PR aperte, altrimenti la
# mette in coda (coda.sh; ANCHE_IN_PAUSA=1 per aprirla anche in pausa); toglie
# dal corpo ogni riga di firma. Se il ramo tocca il client, lancia in
# background prova.sh --relativi sul cluster: il custode ne porta l'esito.
# Non annulla una CI che gira ancora verde sulla PR del ramo: le modifiche
# restano in stage e una copia staccata di invia.sh le salva e le spinge a fine
# corsa (RIMANDATO=<corsa>); SUBITO=1, o un job già rosso, spinge subito. Per
# ramo ne aspetta una sola: un invio nuovo prende il posto di quella di prima
# (lo stage tiene le modifiche di tutte e due). Se intanto lo stage cambia
# rifà i controlli statici; se si ferma, lo dice nella casella.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
aggiungi=()
while [ "${1:-}" = --aggiungi ]; do
  [ -n "${2:-}" ] || { echo "--aggiungi vuole un file"; exit 2; }
  aggiungi+=("$2"); shift 2
done
w=$1; msg=$2; corpo=${3:-}; titolo=${4:-}
[ -z "$corpo" ] || [ -s "$corpo" ] || { echo "il corpo della PR non c'è o è vuoto: $corpo"; exit 1; }
[ -d "$w" ] && [ -n "$msg" ] || { echo "uso: invia.sh <worktree> \"<messaggio>\" [corpo.md \"titolo\"]"; exit 2; }
grep -qiE 'co-authored|claude-session|generated with|claude\.ai/code' <<<"$msg" && { echo "messaggio con firma o trailer: no"; exit 1; }
grep -qE '^[a-z]+(\([^)]+\))?!?: .+' <<<"$msg" || { echo "il messaggio va nella forma tipo(ambito): frase"; exit 1; }
for f in "${aggiungi[@]}"; do
  case $f in /*|*..*|*node_modules*) echo "--aggiungi $f: solo un percorso dentro il worktree, mai node_modules"; exit 1 ;; esac
  [ -e "$w/$f" ] || { echo "--aggiungi $f: non c'è in $w"; exit 1; }
  git -C "$w" add -- "$f" || exit 1
  echo "aggiunto $f"
done
nuovi=$(git -C "$w" ls-files --others --exclude-standard | grep -v 'node_modules')
[ -n "$nuovi" ] && { echo "file nuovi non nominati (--aggiungi <file>, oppure ignorali):"; echo "$nuovi"; exit 1; }
b=$(git -C "$w" branch --show-current); rim=$FUB_STATO/rimandati/${b//\//_}
# Un invio alla volta per ramo, fino al push.
lucchetto() { mkdir -p "$FUB_STATO/invii"; exec 9> "$FUB_STATO/invii/${b//\//_}"; flock -w 300 9 || { echo "un altro invio di $b non finisce: riprova"; return 1; }; }
if [ -z "${RIMANDATO:-}" ]; then
  lucchetto || exit 1
  "$FUB_DIR/statici.sh" "$w" || { echo "statici rossi: niente commit"; exit 1; }
  git -C "$w" add -u
  git -C "$w" diff --cached --name-only | grep -q node_modules && { git -C "$w" reset -q -- '*node_modules*'; echo "tolto node_modules dallo stage"; }
  # Il 46% delle corse sulle PR finiva annullato da un invio nuovo (telemetria
  # del 2026-12-17): una CI in corso e senza rossi finisce prima del push.
  if [ -z "${SUBITO:-}" ] && ! git -C "$w" diff --cached --quiet &&
     git -C "$w" rev-parse -q --verify '@{upstream}' > /dev/null 2>&1; then
    read -r run st < <(cd "$FUB_REPO" && gh run list --workflow ci.yml --branch "$b" --limit 1 \
      --json databaseId,status -q '.[0] | "\(.databaseId) \(.status)"' 2>/dev/null)
    if [ -n "${run:-}" ] && [ "${st:-completed}" != completed ] &&
       [ "$(cd "$FUB_REPO" && gh run view "$run" --json jobs -q '[.jobs[] | select(.conclusion == "failure")] | length' 2>/dev/null)" = 0 ]; then
      mkdir -p "$FUB_STATO/rimandati"; printf '%s %s\n' "$run-$$" "$msg" > "$rim"
      albero=$(git -C "$w" write-tree) || exit 1
      setsid nohup env RIMANDATO="$run" RIMANDATO_SEGNO="$run-$$" RIMANDATO_ALBERO="$albero" "$0" "$@" \
        > "$FUB_LOG/invia-dopo-${b//\//_}.$$.out" 2>&1 < /dev/null 9>&- &
      echo "CI in corso e verde finora su $b: le modifiche restano in stage e partono a fine corsa (SUBITO=1 per spingerle ora)"
      exit 0
    fi
  fi
else
  # La copia staccata: aspetta la fine della corsa, poi salva quello che è in
  # stage (anche gli invii rimandati dopo il primo) e va avanti come sempre.
  # `gh run watch` esce anche per un errore di rete: conta lo stato della corsa.
  ferma() { echo "$*"; { echo "$(date '+%m-%d %H:%M') invio rimandato di $b fermo: $* (le modifiche restano in $w)"; echo "--"; } >> "$FUB_STATO/casella"; rm -f "$rim"; exit 1; }
  mio() { [ "$(cut -d' ' -f1 "$rim" 2>/dev/null)" = "$RIMANDATO_SEGNO" ] || { echo "un invio più nuovo ha preso il posto di questo"; exit 0; }; }
  fine=$((SECONDS + ${FUB_RIMANDO_MAX:-14400}))
  while :; do
    (cd "$FUB_REPO" && gh run watch "$RIMANDATO" -i 60 > /dev/null 2>&1)
    mio
    [ "$(cd "$FUB_REPO" && gh run view "$RIMANDATO" --json status -q .status 2>/dev/null)" = completed ] && break
    [ "$SECONDS" -lt "$fine" ] || ferma "la corsa $RIMANDATO non risulta finita"
    sleep "${FUB_RIMANDO_PASSO:-60}"
  done
  lucchetto || ferma "un altro invio non finisce"
  mio
  [ "$(git -C "$w" branch --show-current)" = "$b" ] || ferma "la cartella è passata a un altro ramo"
  if [ "$(git -C "$w" write-tree)" != "$RIMANDATO_ALBERO" ]; then
    "$FUB_DIR/statici.sh" "$w" || ferma "stage cambiato durante l'attesa e controlli statici rossi"
  fi
fi
rm -f "$rim"
if git -C "$w" diff --cached --quiet; then echo "niente da salvare"; else git -C "$w" commit -q -m "$msg" || { [ -z "${RIMANDATO:-}" ] || ferma "il commit non riesce"; exit 1; }; fi
prima=$(git -C "$w" rev-parse -q --verify '@{upstream}' 2>/dev/null)
# L'esito è quello del push, non del filtro: uno rifiutato (il robot delle foto
# ha spinto sul ramo, rete giù) ferma qui, prima della prova e della PR.
uscita=$(git -C "$w" push -q -u origin HEAD 2>&1); esito=$?
grep -v '^remote:' <<<"$uscita" | grep .
[ $esito = 0 ] || { perche="NON spinto $b: il commit $(git -C "$w" rev-parse --short HEAD) è solo qui"
  [ -z "${RIMANDATO:-}" ] || ferma "$perche"
  echo "$perche"; exit 1; }
echo "spinto $b $(git -C "$w" rev-parse --short HEAD)"
exec 9>&-
# La telemetria ne ricava le tappe del lavoro (primo invio, correzioni).
[ "$prima" != "$(git -C "$w" rev-parse HEAD)" ] && [ "$(git -C "$w" rev-parse -q --verify '@{upstream}' 2>/dev/null)" = "$(git -C "$w" rev-parse HEAD)" ] &&
  evento "inviato $b $(git -C "$w" rev-parse --short HEAD)"
# Una prova presto sul cluster, in background: tsc e i Vitest legati ai file
# del client toccati. L'esito lo porta il custode, prima della CI.
# FUB_PROVA_AUTO=0 la spegne.
if [ -n "${FUB_CLUSTER:-}" ] && [ "${FUB_PROVA_AUTO:-1}" != 0 ] && [ "$prima" != "$(git -C "$w" rev-parse HEAD)" ] &&
   git -C "$w" diff --name-only origin/main...HEAD -- apps/client | grep -q .; then
  setsid nohup env PROVA_STATO=1 "$FUB_DIR/prova.sh" "$b" --relativi > "$FUB_LOG/prova-auto-${b//\//_}.out" 2>&1 < /dev/null &
  echo "prova sul cluster partita (tsc e Vitest legati ai file toccati): l'esito arriva dal custode"
fi
# Con un corpo il ramo è pronto per la PR: partono i controlli che la
# macchina accende (spenti di serie: approva.sh dice perché), così sono finiti
# quando si approva. La prova nell'app vera di una PR che chiude un'area
# dell'interfaccia la chiede approva.sh --app-vera.
[ -n "$corpo" ] && [ "${FUB_APP_VERA:-0}" != 0 ] && [ -n "${FUB_CLUSTER:-}" ] && "$FUB_DIR/app-vera.sh" "$b" 2>&1 | tail -n 1
[ -n "$corpo" ] && [ "${FUB_SIMULATORE:-0}" != 0 ] && [ -n "${FUB_CLUSTER:-}" ] && "$FUB_DIR/simulatore.sh" "$b" 2>&1 | tail -n 1
[ -z "$corpo" ] && exit 0
cd "$FUB_REPO" || exit 1
n=$(gh pr list --head "$b" --json number -q '.[0].number')
[ -n "$n" ] && { echo "PR già aperta: #$n"; exit 0; }
mie=$(mie_pr) && [[ $mie =~ ^[0-9]+$ ]] || { echo "GitHub non dice quante PR sono aperte: spinto, ma la PR non è aperta; riprova lo stesso comando"; exit 1; }
if [ "$mie" -ge "$FUB_MAX_PR" ]; then
  echo "già $mie PR aperte: la mette in coda"
  "$FUB_DIR/coda.sh" "$b" "${titolo:-$msg}" "$corpo" ${ANCHE_IN_PAUSA:+--anche-in-pausa}; exit 0
fi
pulito=$FUB_LOG/corpo-${b//\//_}.md
grep -viE 'generated with|co-authored|claude-session|claude\.ai/code' "$corpo" > "$pulito"
gh pr create --head "$b" --base main -t "${titolo:-$msg}" -F "$pulito" 2>&1 | tail -n 1
