#!/bin/bash
# pr.sh: una riga per PR aperta, con una sola chiamata a GitHub: numero, ramo,
# controlli ok / in corso / rossi, i nomi dei rossi e i segni BOZZA, CONFLITTO,
# PRONTA (mia, tutta verde, unibile: tocca a leggi.sh e approva.sh) oppure
# «di <autore>» per le PR degli altri; LETTA (approva.sh; LETTA+ se dopo la
# lettura sono arrivati commit), «aspetta #n» e «aspetta il manutentore»
# (dipende.sh).
. "$(dirname "$(readlink -f "$0")")/comune.sh"
cd "$FUB_REPO" || exit 1
io=$(gh_utente)
segni() { for f in "$FUB_STATO/$1"/*; do [ -f "$f" ] && printf '%s\t%s\n' "${f##*/}" "$(head -n "$2" "$f" | cut -d' ' -f1 | tr '\n' ' ')"; done; }
lette=$(segni approvate 1 | jq -Rn '[inputs | split("\t") | {(.[0]): (.[1] | rtrimstr(" "))}] | add // {}')
attese=$(segni dipende 99 | jq -Rn '[inputs | split("\t") | {(.[0]): (.[1] | rtrimstr(" "))}] | add // {}')
scelte=$(segni manutentore 1 | jq -Rn '[inputs | split("\t") | {(.[0]): true}] | add // {}')
dati=$(elenco_pr number,headRefName,headRefOid,isDraft,mergeable,author,statusCheckRollup) || { echo "non leggo le PR da GitHub: riprova"; exit 1; }
# L'elenco può dire «in conflitto» con un main già vecchio: prima di
# scriverlo si richiede quella PR da sola.
for n in $(jq -r '.[] | select(.mergeable == "CONFLICTING") | .number' <<<"$dati"); do
  m=$(gh pr view "$n" --json mergeable -q .mergeable 2>/dev/null)
  [ -n "$m" ] && dati=$(jq --argjson n "$n" --arg m "$m" 'map(if .number == $n then .mergeable = $m else . end)' <<<"$dati")
done
printf '%s\n' "$dati" |
jq -r --arg io "$io" --argjson lette "$lette" --argjson attese "$attese" --argjson scelte "$scelte" '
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
  + (($lette[.number | tostring]) as $l | if $l == null then "" elif $l == .headRefOid then " LETTA" else " LETTA+" end)
  + (($attese[.number | tostring]) as $a | if $a == null then "" else " aspetta #" + ($a | gsub(" "; " #")) end)
  + (if $scelte[.number | tostring] then " aspetta il manutentore" else "" end)
  + (if ($ko | length) > 0 then "  " + ($ko | map(.n[0:24]) | join("; ")) else "" end)'
