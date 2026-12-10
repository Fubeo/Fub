#!/bin/bash
# rossi.sh <pr> [righe]: per ogni job rosso, prima le annotazioni di GitHub
# (file:riga e messaggio, le più corte), poi le righe d'errore del suo log,
# senza doppioni, al più [righe] (12). Va anche a corsa ancora in giro: legge
# il log del singolo job, non quello della corsa.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
n=$1; max=${2:-12}
[ -n "$n" ] || { echo "uso: rossi.sh <pr> [righe]"; exit 2; }
cd "$FUB_REPO" || exit 1
gh pr checks "$n" 2>/dev/null | awk -F'\t' '$2 == "fail" {print $1 "\t" $4}' |
while IFS=$'\t' read -r nome url; do
  echo "== $nome"
  case $url in
    */job/*) job=${url##*/job/}; job=${job%%[!0-9]*} ;;
    *) echo "   (non è un job di Actions: $url)"; continue ;;
  esac
  gh api "repos/{owner}/{repo}/check-runs/$job/annotations" 2>/dev/null |
    jq -r '.[] | select(.message | test("Process completed with exit code|operation was canceled") | not)
           | "  ! \(.path):\(.start_line) \(.message | gsub("\\s+"; " ") | .[0:240])"' | head -n 6
  gh api "repos/{owner}/{repo}/actions/jobs/$job/logs" 2>/dev/null |
    sed 's/^[^ ]* //; s/\x1b\[[0-9;]*m//g' |
    grep -aE '##\[error\]|✘|✗|FAIL|×|AssertionError|error(\[| TS|:)|panicked|non può|timed out|Timeout|No space left' |
    grep -avE 'Process completed with exit code|✓|visto:|^ *PASS |_ON_FAILURE' | awk '!visto[$0]++' | cut -c1-260 | head -n "$max"
done
