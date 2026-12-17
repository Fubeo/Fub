#!/bin/bash
# compatta.sh: il gancio PreCompact di Claude Code (in .claude/settings.local.json
# della macchina, dritto da ~/.cache/fub-strumenti/). Quello che stampa diventa
# l'istruzione per il riassunto della compattazione: tenere il lavoro aperto e
# quello che non sta scritto altrove, lasciare quello che docs/TODO.md, le PR,
# git e gli strumenti tengono già (il gancio d'inizio sessione ristampa lo
# stato). Un riassunto corto è meno contesto riletto a ogni chiamata.
cat <<'EOF'
Write a short summary for resuming the work. Everything durable already lives outside the conversation: docs/TODO.md, docs/project/decisioni.md, the PR bodies, git, and `fub stato`, which the session-start hook prints again.
Keep, in this order:
1. The maintainer's latest request, verbatim, and what of it is still to do.
2. Instructions the maintainer gave in this conversation that still hold and are not yet in docs/project/decisioni.md or AGENTS.md, verbatim.
3. Work in progress: branch, worktree, what is done, what is missing, the next command; anything staged, uncommitted or unpushed.
4. Commands the maintainer or a classifier refused: they are never retried, not even through a workaround.
5. Facts found and not yet written anywhere (a cause, a measurement), with file:line.
Leave out: finished work already in a PR or merged, code that is in the branches, command output, file contents, how things were found, tables of open PRs (`fub pr` prints them).
EOF
