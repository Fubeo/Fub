---
name: fub-coder
description: Carry out Fub's implementation work in one session, alone, without an orchestrator, through a queue of areas, defects and audit items (or an approved PLAN.md). It covers picking the next area, implementing and proving it on the cluster, one branch and PR per area, never stopping for CI, draining the queue of ready branches, merging with full CI green and keeping the state on GitHub. Use it when the user types /fub-coder.
disable-model-invocation: true
argument-hint: "[issue con l'elenco delle aree, o percorso del piano]"
---

# /fub-coder

You are the only agent on the work. You implement each area yourself, review
your own work, push it, open its PR and merge it when the full CI is green. The
orchestrator workflow (`/fub-orchestrator`) does the same with several coders
in parallel; use this skill when one session carries the work.

The work is `$ARGUMENTS`: a GitHub issue with one checkbox per area (the usual
case: simulator conformity, tester defects, an audit), or a `PLAN.md` on a
`piano/*` branch.

`CLAUDE.md` and `CLAUDE_DEVICE.md` apply in full: priorities, the maintainer's
calls, the cluster, PR and merge rules, how to talk to the maintainer. For the
work on one area the rules of [`coder.md`](../../agents/coder.md) apply too:
"Rules" (you own the branch and the push) and "Closing".

**Subagents:** only when the maintainer currently allows them (check the
memory; the latest instruction wins). Without that permission you read,
search, design and measure yourself; the cluster scripts do the heavy work.

## Start (also after a compaction or a long pause)

1. **Nobody else on the same work:** `ListAgents`, `git worktree list`, the
   open PRs. Never touch another session's worktree or branch.
2. **Where things stand:** the open PRs and their CI in one line each
   (`pr.sh`, see `CLAUDE_DEVICE.md`), the tracking issue's unticked areas, the
   ready branches without a PR (`git branch -r --no-merged origin/main`), the
   background jobs still running.
3. **Drain before building.** With 5 or more ready branches waiting for a PR
   slot, don't start a new area: merge, fix the reds, open the next PR.

## One area

1. **Pick** the next unticked area of the issue (or the next ready task of the
   plan). Prefer what unblocks others: a fix that clears a red shared by many
   PRs comes first.
2. **Verify before fixing.** Every claim from an audit, a tester or the issue is
   checked in the code; a false one gets a line in the issue saying why, a
   minor one with little value gets a line saying it is left as is.
3. **Prototype first.** A UI area follows the simulator: split it once, read
   its code, compare by numbers (`cmp-area.mjs --diff`), move its HTML and CSS
   into the app, and log each forced difference with its reason (`CLAUDE.md`,
   "Looking at the UI").
4. **Implement** in a worktree of a new branch from `origin/main`
   (`.claude/worktrees/<name>`), never in the main checkout (it serves the live
   preview): reproduce with a failing test, fix in the owning layer, update the
   canonical `docs/` page in the same branch.
5. **Prove on the cluster**, in the background (the scripts are listed in
   `CLAUDE_DEVICE.md`; a machine without them runs the same steps by hand): `prova.sh <branch> <paths>`
   (tsc + Vitest), `cl.sh` for benches, probes and Playwright, `deb.sh` for the
   Debian package. Locally only one or two quick test files. One heavy job at
   a time on the cluster; chain jobs in one command instead of a waiter loop.
6. **Self-review** the final diff against the closing gate of `CLAUDE.md`.
7. **Commit and push** (`tipo(scope): frase in italiano`, no co-author or
   session lines). Write the PR body in a file outside the repo now, with the choices made alone and their reasons, and any test
   expectation changed only to pass.
8. **Open the PR** if fewer than 8 are open; otherwise the branch waits in the
   queue with its body ready, and you go on to the next area.
9. **Close the area** only after the try in the Debian app, written in the PR;
   the merge ticks its line in the issue.

## CI: never wait

- **Never end a turn to wait for CI**, a cluster job or a build. Start one
  background watcher on the open PRs (one command, notified when it ends) and
  go on with unblocked work: the next area, other PRs' reds, the queue,
  simulator differences, docs, the `.deb`, clean-up.
- **A red:** `rossi.sh <pr>` prints only the error lines. Decide whether it is
  the change, a flaky test or the runner (disk, timeout):
  - the change: fix it with a new commit;
  - a test that fails at random, also on `main`: reproduce it on the cluster
    under load and fix it in its own PR; meanwhile rerun once;
  - the runner: rerun once, and fix the cause in CI if it repeats.
- **`banco visivo` only:** the baseline bot commits the runner's photos and
  reruns CI; look at its contact sheet before merging.
- **Merge** with `unisci.sh <pr>` after reading the final diff: it merges only
  a ready PR with nothing red or pending, ticks the issue line and removes the
  worktree and branch. Then open the next queued PR in the freed slot, and
  bring the new `main` into the queued branches (merge, never a rebase of
  pushed work; regenerate theme files rather than hand-resolving them).

## Waiting without spending

- `run_in_background` on the command itself; never poll its output, never
  `sleep` loops, never `until ! pgrep -f "X"` (it matches itself).
- Long commands write to a log with a unique name and print only the outcome;
  open the log only on failure.
- `git -C` and absolute paths instead of `cd` into worktrees.

## State

- Areas: the tracking issue (one checkbox per area, ticked by the PR that
  closes it; findings and measurements written there, so nothing is lost).
- A plan's tasks: `Stato:` lines in `PLAN.md` on the plan branch, choices in
  `DECISIONS.md`.
- Ready branches on GitHub; their PR bodies in files outside the repo.

## End

1. Every area ticked or tracked; the queue empty or listed with what each
   branch waits for.
2. Remove your merged worktrees and branches; watch disk space.
3. The final report in Italian, in the format of `CLAUDE.md`, with the open PRs
   and what each one waits for.
