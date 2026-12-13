---
name: fub-coder
description: Carry out Fub's implementation work in one session, alone, without an orchestrator, through a queue of areas, defects and audit items (or an approved PLAN.md). It covers picking the next area, implementing and proving it on the cluster, one branch and PR per area, never stopping for CI, draining the queue of ready branches, merging with full CI green and keeping the state on GitHub. Use it when the user types /fub-coder.
disable-model-invocation: true
argument-hint: "[issue con l'elenco delle aree, o percorso del piano]"
---

# /fub-coder

You are the only agent on the work: you implement each area, review it, push
it, open its PR and get it merged once the full CI is green.
`/fub-orchestrator` does the same with several coders.

The work is `$ARGUMENTS`: a GitHub issue with one checkbox per area (simulator
conformity, tester defects, an audit), or a `PLAN.md` on a `piano/*` branch.
`CLAUDE.md` and `CLAUDE_DEVICE.md` apply in full; for one area also "Rules"
and "Closing" of [`coder.md`](../../agents/coder.md). Subagents only while the
maintainer allows them (memory; the latest instruction wins).

The scripts of [`.claude/strumenti/`](../../strumenti/README.md) do every
procedural step below, by the repo's rules; run them from the installed copy.
A machine without them does the same steps by hand.

## Start (also after a compaction)

1. Nobody else on the same work: `ListAgents`, the worktrees, the open PRs.
   Never touch another session's worktree or branch.
2. `stato.sh` (the SessionStart hook already prints its short form): pause,
   guard, PRs, queue, worktrees, cluster, disk. Guard off → start `custode.sh`
   with `run_in_background`, and `sveglia.sh` beside it (it wakes you for the inbox).
3. With 5 or more ready branches waiting for a slot, no new area: drain first.

## One area

1. **Pick** the next unticked area (or the plan's next ready task); what
   unblocks others first, such as a red shared by many PRs.
2. **Verify** every claim of an audit, tester or issue in the code; a false or
   worthless one gets a line in the issue saying why.
3. **UI:** follow the simulator's code (`CLAUDE.md`, "Looking at the UI").
4. **Implement** in `nuovo.sh <branch>` (fresh `origin/main`, never the main
   checkout), and mark the area with `area.sh <issue line> <branch>` (the merge
   ticks it; the Stop hook blocks while an open area has no branch): a failing test first, the fix in the owning layer, the canonical
   `docs/` page in the same branch.
5. **Prove:** `invia.sh` starts `prova.sh <branch> --relativi` on the cluster
   after each push that touches the client, and the guard brings the outcome.
   By hand: `prova.sh <branch> [files]`, `cl.sh` (benches, probes,
   Playwright), `deb.sh` (Debian package). Locally only 1–2 quick test files.
6. **Self-review** the diff against the closing gate; `statici.sh` runs CI's
   light checks.
7. **Send:** `invia.sh <worktree> "<tipo(scope): frase>" [body.md "<title>"]`
   commits, pushes and opens the PR, or queues it at the limit. The body,
   outside the repo, holds the choices made alone with their reasons and any
   test expectation changed only to pass.
8. **Read and approve:** `leggi.sh <pr>`, then `approva.sh <pr> [issue line]`:
   the guard merges when the full CI is green and ticks the line. Next area at
   once. `approva.sh` waits for Gemini's second reading (`rilettura.sh`, started
   by `invia.sh` with the PR body): check each finding in the code, fix the real
   ones, write the discarded ones and why in the PR body. For a branch that
   touches the client or the app it also waits for the real Debian app test
   (`app-vera.sh`): look at every changed photo (before | after | difference)
   and every worse number; an unintended change is a defect. And for the
   simulator comparison (`simulatore.sh`): every `+` line is a new difference
   from the approved prototype, to fix or to justify in the PR body.
9. The area closes only after the try in the Debian app, written in the PR.

## CI: never wait

Never end a turn to wait for CI, the cluster or a build: there is always the
next area, another PR's red, docs, the `.deb`, clean-up. The guard merges,
reruns known flaky tests (`instabili.txt`) and GitHub failures once, prepares
the bot's photos, aligns branches, opens queued PRs, closes PRs already in
`main`, frees disk. What needs judgement (a red, a cluster test red, a
conflict, a PR to read, the bot's photos) goes to its inbox, never a wake-up:
at the end of each step `casella.sh` prints it (the Stop hook blocks while it
is not empty); handle it, then go back to the step's work. It ends, waking
you, only for the urgent (`main` red, disk, npm lock): handle it and start it
again. Before ending a turn start `sveglia.sh` with `run_in_background` (the
Stop hook blocks without it): it wakes you when the inbox fills or the guard
stops, so an idle session does not leave notices waiting all night.

- **A red:** the change → fix, then `invia.sh` and `approva.sh`. A random fail,
  also on `main` → its issue, a line in `instabili.txt`, a fix in its own PR.
  Fixed by another PR → `dipende.sh <pr> <other>`. The runner →
  `rilancia.sh <pr>` once; fix the cause if it repeats.
- **`banco visivo` only:** look at the bot's photos, then `approva.sh <pr>
  --foto`.
- **Pause** asked by the maintainer: `pausa.sh on "<reason>"`; only open PRs
  are fixed until they say otherwise. The Stop hook stays quiet on CI during a
  pause and while the guard runs; outside a pause the rule stands: never idle
  while an area is open.

## State and end

- Areas in the tracking issue (findings and measurements written there); a
  plan's tasks in `PLAN.md` `Stato:` lines and `DECISIONS.md`; queue,
  approvals and the guard's facts in the tools' state (`stato.sh`).
- At the end: every area ticked or tracked, merged worktrees removed
  (`pulisci.sh --via`), the report in Italian per `CLAUDE.md` with the open
  PRs and what each waits for.
