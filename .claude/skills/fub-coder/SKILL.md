---
name: fub-coder
description: Carry out Fub's implementation work in one session, alone, without an orchestrator, through a queue of areas, defects and audit items (or an approved PLAN.md). It covers picking the next area, implementing and proving it on the cluster, one branch and PR per area, never stopping for CI, draining the queue of ready branches, merging with full CI green and keeping the state on GitHub. Use it when the user types /fub-coder.
disable-model-invocation: true
argument-hint: "[cosa fare: una sezione di docs/TODO.md, un'issue o il percorso di un piano]"
---

# /fub-coder

You are the only agent on the work: you implement each area, review it, push
it, open its PR and get it merged once the full CI is green.
`/fub-orchestrator` does the same with several coders.

The work is `$ARGUMENTS`: lines of [`docs/TODO.md`](../../../docs/TODO.md)
(its «In coda» section by default; one line per area: simulator conformity,
tester defects, an audit), an issue, or a `PLAN.md` on a `piano/*` branch.
`CLAUDE.md` and `CLAUDE_DEVICE.md` apply in full; for one area also "Rules"
and "Closing" of [`coder.md`](../../agents/coder.md). Subagents only while the
maintainer allows them (memory; the latest instruction wins).

The scripts of [`.claude/strumenti/`](../../strumenti/README.md) do every
procedural step below, by the repo's rules; run them from the installed copy.
A machine without them does the same steps by hand.

## Start (also after a compaction)

0. The tools: `fub` alone lists every action (a branch's worktree, `main`
   into a branch, reruns, merges, the to-do list); the short `stato.sh` ends
   with their names. Use them instead of typing git or gh by hand: the
   PreToolUse guard refuses the hand-typed ones and names the action. A case
   no action covers makes the tool wider, not bypassed.
1. Nobody else on the same work: `ListAgents`, the worktrees, the open PRs.
   Never touch another session's worktree or branch.
2. `stato.sh` (the SessionStart hook already prints its short form): pause,
   guard, PRs, queue, worktrees, cluster, disk. Guard off → start `custode.sh`
   with `run_in_background`, and `sveglia.sh` beside it (it wakes you for the inbox).
3. With 3 branches in flight not yet approved (open non-draft PRs plus the
   queue, minus those marked by `approva.sh`; `FUB_MAX_AREE`), no new area: drain first (`nuovo.sh` refuses). Never a
   chain of branches stacked on unmerged ones.

## One area

1. **Pick** the next line of «In coda» in `docs/TODO.md` (or the plan's next
   ready task); what unblocks others first, such as a red shared by many PRs.
   New work that arrives gets its line at once: `fub area aggiungi "<text>"`.
2. **Verify** every claim of an audit, tester or issue in the code; a false or
   worthless one leaves `docs/TODO.md` with a sentence in the PR saying why.
3. **UI:** follow the simulator's code (`CLAUDE.md`, "Looking at the UI").
4. **Implement** in `nuovo.sh <branch>` (fresh `origin/main`, never the main
   checkout), and mark the area with `fub area "<line text>" <branch>`: it
   removes the line from the branch's `docs/TODO.md`, so the PR that finishes
   the work takes it off the list (the Stop hook blocks while a line of «In
   coda» has no branch): a failing test first, the fix in the owning layer, the canonical
   `docs/` page in the same branch.
5. **Prove narrowly on the cluster, widely in CI.** `invia.sh` starts
   `prova.sh <branch> --relativi` on the cluster's light lane after each push
   that touches the client, and the guard brings the outcome. By hand:
   `prova.sh <branch> [files]` and `cl.sh --leggero` for one conformity map
   or a few tests; `cl.sh` (heavy lane) only for app builds, wide Playwright
   and the `.deb`. The simulator comparison and the a11y or timing benches
   run only on the map or scenes the area touches; the full suites are CI's.
   Locally only 1–2 quick test files.
   **Push once per area**, when the branch is ready, not after each fix: a
   new push cancels the CI running on the old one (at most about three CI
   runs per PR). Bring `main` in only on a conflict or right before merging.
6. **Self-review** the diff against the closing gate; `statici.sh` runs CI's
   light checks.
7. **Send:** `invia.sh <worktree> "<tipo(scope): frase>" [body.md "<title>"]`
   commits, pushes and opens the PR, or queues it at the limit. The body,
   outside the repo, holds the choices made alone with their reasons and any
   test expectation changed only to pass.
8. **Read and approve at once:** `leggi.sh` on the final diff, then
   `approva.sh <pr | branch>` when sending, not after CI: the guard merges
   when the full CI is green and checks that the area's line left the list. Next area at
   once. The plan's `Stato:` line changes in the same PR that closes the task.
9. **The PR that closes a UI area:** `approva.sh --app-vera` waits for the
   real Debian app test (`app-vera.sh`), once per area: look at every changed
   photo (before | after | difference) and every worse number; an unintended
   change is a defect. The area closes only after that try, written in the PR.
   The per-PR second reading and full simulator comparison are off by default
   (`approva.sh` says why); the narrow comparison of the area by numbers
   (`cmp-area.mjs --diff`) stays part of every UI area.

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

- What is left in `docs/TODO.md`; findings and measurements in the PR body, or,
  for work that outlives a session, in an issue linked from its line, written
  as they come out; the maintainer's decisions in `docs/project/decisioni.md`; a
  plan's tasks in `PLAN.md` `Stato:` lines and `DECISIONS.md`; queue,
  approvals and the guard's facts in the tools' state (`stato.sh`).
- Telemetry (`telemetria.sh`, passive, collected hourly by the guard): read
  the day's report in `$FUB_LOG/telemetria-<date>.md` when it appears in the
  events, and act on its «Dove intervenire» lines in a tools PR.
- Reports to the maintainer stay short: what changed for them, what needs
  their choice, the open PRs.
- At the end: every area ticked or tracked, merged worktrees removed
  (`pulisci.sh --via`), the report in Italian per `CLAUDE.md` with the open
  PRs and what each waits for.
