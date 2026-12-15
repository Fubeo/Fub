#!/bin/bash
# Hook PreToolUse (Bash) della macchina del manutentore, installato come
# ~/.claude/hooks/fub-guardia.sh: ferma, prima che parta, un comando che
# romperebbe una regola del repo senza rimedio facile.
# - Un commit, una PR, un'issue o un commento con una firma o un trailer di
#   agente (Co-Authored-By, Claude-Session, «Generated with Claude Code»),
#   anche dentro il file del corpo (-F, --body-file, body=@).
# - `npm install`, che riscrive il lockfile: si usa `npm ci`.
# Esce 2 col motivo su stderr: Claude Code non lancia il comando e mostra il
# motivo all'agente. Gli altri comandi passano senza costo (un jq e due grep).
in=$(cat)
c=$(jq -r '.tool_input.command // ""' <<<"$in" 2>/dev/null)
cd "$(jq -r '.cwd // "."' <<<"$in")" 2>/dev/null || true
if grep -qE '(^|[;&|(]|[[:space:]])npm +(install|i|add)([[:space:]]|$)' <<<"$c"; then
  echo "npm install riscrive il lockfile: usa npm ci (CLAUDE.md)." >&2; exit 2
fi
grep -qE 'git( +-C +[^ ]+)? +commit|gh +(pr|issue) +(create|edit|comment|review)|gh +api' <<<"$c" || exit 0
testo=$c
while read -r f; do
  f=${f#*=@}
  [ -f "$f" ] && testo+=$'\n'"$(head -c 200000 "$f")"
done < <(grep -oE '(-F|--body-file|--file)[= ]+[^ ;&|"'\'']+' <<<"$c" | sed -E 's/^(-F|--body-file|--file)[= ]+//')
if grep -qiE 'co-authored-by|claude-session|generated with \[?claude code|claude\.ai/code/session' <<<"$testo"; then
  echo "Firma o trailer di agente in un commit, una PR, un'issue o un commento: vietati (CLAUDE.md). Toglili dal messaggio o dal file del corpo." >&2
  exit 2
fi
exit 0
