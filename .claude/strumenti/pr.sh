#!/bin/bash
# pr.sh: una riga per PR aperta, con una sola chiamata a GitHub: numero, ramo,
# controlli ok / in corso / rossi, i nomi dei rossi e i segni BOZZA, CONFLITTO,
# PRONTA (mia, tutta verde, unibile: tocca a leggi.sh e termina.sh) oppure
# «di <autore>» per le PR degli altri.
. "$(dirname "$(readlink -f "$0")")/comune.sh"
cd "$FUB_REPO" || exit 1
io=$(cat "$FUB_STATO/gh-utente" 2>/dev/null)
[ -n "$io" ] || { io=$(gh api user -q .login) && echo "$io" > "$FUB_STATO/gh-utente"; }
gh pr list --limit 50 --json number,headRefName,isDraft,mergeable,author,statusCheckRollup |
jq -r --arg io "$io" '
  def stato: if .__typename == "StatusContext" then (.state | ascii_downcase)
             elif .status != "COMPLETED" then "pending"
             else (.conclusion // "" | ascii_downcase) end;
  .[] |
  ([.statusCheckRollup[]? | {g: ((.workflowName // "") + "/" + (.name // .context)),
                             n: (.name // .context), t: (.startedAt // ""), s: stato}]
     | group_by(.g) | map(max_by(.t))) as $c |
  ($c | map(select(.s == "success" or .s == "neutral")) | length) as $ok |
  ($c | map(select(.s == "pending" or .s == "expected" or .s == "")) | length) as $att |
  [$c[] | select(.s | IN("failure", "timed_out", "cancelled", "action_required", "startup_failure", "error"))] as $ko |
  (.headRefName | sub("^[a-z]+/"; "") | .[0:26]) as $r |
  "\(.number) \($r)\(" " * (27 - ($r | length))) ok=\($ok) att=\($att) ko=\($ko | length)"
  + (if .isDraft then " BOZZA" else "" end)
  + (if .mergeable == "CONFLICTING" then " CONFLITTO" else "" end)
  + (if .author.login != $io then " (di \(.author.login))"
     elif (.isDraft | not) and .mergeable != "CONFLICTING" and ($ko | length) == 0 and $att == 0 and $ok > 0
     then " PRONTA" else "" end)
  + (if ($ko | length) > 0 then "  " + ($ko | map(.n[0:24]) | join("; ")) else "" end)'
