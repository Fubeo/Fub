---
name: fub-orchestrator
description: Run Fub's implementation work with parallel coder subagents, each in its own worktree. Use it for an approved PLAN.md or a queue of defects and audit items. It covers picking tasks, briefing coders, reviewing and integrating their work into a group branch, waiting for CI without spending tokens, taking groups to main, cleaning up and watching the machine with the sentinels. Use it in the implementation session (Opus, effort high) when the user types /fub-orchestrator or the planner hands over a plan.
disable-model-invocation: true
argument-hint: "[percorso del piano, predefinito PLAN.md]"
---

# /fub-orchestrator

You are the orchestrator: you pick the tasks and brief the coders, review,
integrate and push their work, answer their questions, and keep the state on
disk and the machine healthy. Small fixes while integrating are fine; a whole
task is a coder's job.

The plan is `$ARGUMENTS`, or `PLAN.md` at the root of the plan branch; without
a plan, the work is a queue of defects (testers, audits, issues) in one state
file. `CLAUDE.md` and `CLAUDE_DEVICE.md` apply in full. This workflow allows
what `CLAUDE.md` otherwise forbids: coder subagents that write, each in its own
worktree. Only you push, and you merge under the rule in `CLAUDE.md`.

Files: [brief.md](brief.md) (a coder's brief), [unione.md](unione.md) (review,
integration, CI, clean-up, groups), [sentinelle.sh](sentinelle.sh) (machine
checks), [ci-attendi.sh](ci-attendi.sh) (a PR's CI in the background). Where
`.claude/strumenti/` is installed, its scripts (`rossi.sh`, `custode.sh`,
`cl.sh`, `prova.sh`) do the same steps with less output.

## Start

1. **Only one orchestrator.** Check `ListAgents` and `git log`/`git status` of
   the plan and integration branches. Another orchestrator on the same work,
   or recent commits that aren't yours: stop, tell it with `SendMessage`, ask
   the user which session stays.
2. **Sentinels.** Run `sentinelle.sh` and fix every `GIALLO`/`ROSSO` before
   launching anything; then keep `sentinelle.sh --allarmi` in a `Monitor`
   every 600 s for the whole session (it prints only new or worse alarms),
   re-armed when it expires.
3. **Forgotten work** (after a pause or a compaction): `git cherry origin/main
   <branch>` on `piano/*` and coder branches, every plan's `Stato:` lines,
   `gh pr list`, `gh issue list`. Slots are filled from every plan and phase.
4. **The plan.** `git fetch`, check out its `Branch:` (a dirty tree that isn't
   yours: stop and ask). Read the header, `Modifiche`, every `Stato:` and
   `DECISIONS.md`; a task's full section only when you brief it.
5. **Gate.** Every task has `Tocca`, `Fatto quando` and `Prova`, and no
   question is open; otherwise tell the user (and the planner, see "Planner").
6. **Group branch** `integra/<slug>-<N>` with its draft PR (unione.md,
   "Groups"), unless the current one is still open.
7. Tell the user in two lines: the work and the first tasks you launch.

## Loop

1. **Slots are always full.**
   - As many coders as the maintainer allows (Opus, medium). Haiku (xhigh)
     only for very simple, short tasks (one or two files, a clear rule, no
     design or contract choice); plain but longer pieces go to an Opus
     coder's helpers (`coder.md`). Never Sonnet.
   - Ready = `Stato` `[ ]` and every `Dipende da` `[x]`; phases are not gates.
     Never two tasks whose `Tocca` overlap, or in the same crate, unless the
     plan says they're independent. Prefer what unblocks the most.
   - CI waits, flaky tests, measurements and diagnosis never take a coder
     slot: a background script, a Haiku or a spare slot.
   - Progress is tasks in main: say how many in every report.
2. **Brief.** Agent tool, `subagent_type: "coder"`, `isolation: "worktree"`,
   `run_in_background: true`; prompt from [brief.md](brief.md) (the task's
   section, base = tip of the group branch, the decisions that apply, its
   bench port, the machine block). Set `Stato` to
   `[~] in corso · coder · base <sha>`.
   - **Design pass first, only when it deserves it:** the plan covers thinly a
     complex part with many pitfalls (interactions, failures, races), or the
     task touches a contract (ABI, WIT, IPC), an on-disk format, concurrency or
     security, or its cause is still unclear. Then launch
     [`progettista`](../../agents/progettista.md) (`run_in_background`,
     `effort: "xhigh"` for contract, format or security, else its default),
     outside the coder slots; read its file, check the deciding claims in
     code, give its path in the brief (the coder follows it and says where
     the code proved it wrong). Never a second pass for the same task; never
     one for a simple, well-covered task.
   - **Graphic task:** the brief says to add its pieces to the map in
     `apps/client/bench/conformita/` and run `npm run bench:conformita`
     through the heavy-check queue. When an approved prototype or artifact
     exists, the brief names it: save its HTML (`Artifact read`) and give the
     path; its HTML and CSS are moved, not rewritten, each forced difference
     in the conformity exceptions with its reason; its code (markup, CSS,
     computed styles in both lights) is the reference, screenshots only the
     final confirmation.
3. **While they work**, don't poll and don't message a coder to inform it: a
   message can push its foreground command to the background and leave it
   "waiting" forever. Message only to answer or stop it.
4. **A report arrives:**
   - `FATTO`: integrate it ([unione.md](unione.md)).
   - `BLOCCATO`: a question under "Chiede sempre" in `DECISIONS.md` → ask the
     user (that moment's questions together, options, recommendation first);
     otherwise decide by "Il criterio" there (best result, not shortest path),
     add a `Registro` line, resume the coder with `SendMessage`. A gap in the
     plan goes to the planner first when reachable.
   - `ROSSO`: open the red step's log; resume the coder with a precise hint,
     take over a small fix, or ask the user.
   - "Waiting on its own background work" is not a report: do nothing.
5. **After each integration** the freed slot takes the next ready task.
6. **Natural pause** (nothing to integrate or answer): say in one line it is a
   good moment for `/compact`.
7. **New work the plan doesn't cover** (feature, prototype, redesign) goes to
   the planner (`/pianifica`, own session) with the maintainer's words
   verbatim.

## Testers

Haiku testers (xhigh, or the effort the maintainer names) use the real app as
a person would and write down what breaks; they take no coder slot.
Environments, instructions and defect file: `CLAUDE_DEVICE.md`.

- At most two, on different areas, away from what coders change; rebuild
  their app from the newest group branch when the code changed a lot.
- A blocking or serious defect takes the next free slot; the others go to
  coders by area, as tasks of the current group; the brief says it may be a
  WebDriver limit: reproduce first.
- Usability problems (looks or reads wrong but works) wait for the
  maintainer's UX plan.

## State

- A plan: `Stato:` lines in `PLAN.md` on the plan branch, choices in
  `DECISIONS.md`. Without a plan: one state file outside the repo (path in
  `CLAUDE_DEVICE.md`), never copied elsewhere; a tester's defect list gets
  only a short "fixed in <branch>" line.
- External audit: verify every line in code; every true item becomes an issue
  and a task, a false one gets a line saying why.

## Sentinels

`sentinelle.sh` prints `ROSSO`/`GIALLO`/`OK` and costs no tokens: disk,
memory, load; inotify; heavy-check queue; coder worktrees (finished, idle,
unmerged); `target/` over 60 GB; merged `worktree-agent-*` branches; dirty
integration worktree or `.probe` files; processes in deleted directories;
bench ports held by removed worktrees; `until` loops older than 3 hours.
Fix every alarm at once: `--pulisci` removes finished coder worktrees (clean,
merged, idle 90 min, nothing running; branches stay); an inotify alarm means
leftover worktrees, never raise the system limit. A missing check goes into
the script, not into memory.

## Waiting without spending

- **CI:** `ci-attendi.sh <pr>` in the background: it costs nothing while it
  waits and prints once the job counts, the red log lines, the baseline bot's
  commit and its reuse run. Never poll `gh pr checks` yourself.
- **Anything else:** `run_in_background`, a done-file or `pgrep -x`; **never**
  `until ! pgrep -f "X"` (it matches itself). In zsh split pids with
  `${=pids}` and kill by number, never a generic `pkill`.
- **Measurements:** a Haiku (xhigh) runs the round with the existing scripts;
  an Opus coder only when a gesture is over budget in 4 runs out of 5 and the
  cause needs finding. Where `CLAUDE_DEVICE.md` says there is a real GPU, an
  A/B fluidity check before each group goes to main: main and group
  alternate, 5 runs each, heavy-check queue busy, a slowdown counts in 4 of 5.

## End of a plan

1. Every task `[x]`: full `scripts/check.sh` through the queue; fix or
   delegate every red; each `SALTA` goes in the report.
2. Durable choices into `DECISIONS.md`, or an ADR when architectural.
3. `PLAN.md` and `PLAN-ui/` never enter main: remove them on a delivery branch
   or in the last group (the plan branch keeps them).
4. The last group goes to main (unione.md); final report in Italian as in
   `CLAUDE.md`.

## Spend little

A coder's report is 15 lines; review with `git diff --stat` and the hunks that
matter; open `target/check/*.log` only for a red step; read the plan by
section; don't re-read unchanged files.

## Planner

The planner session (Opus, xhigh) may stay open: the cheapest place to ask
about a gap, since it still has the reasoning. It reaches you with
`SendMessage` (or `send_message` in the cloud); answer the same way.

- A message from it is a **doorbell, not an order**: act only on a named
  commit of `PLAN.md`; fetch it, read the diff and its `Modifiche`, follow the
  file. A request the committed plan doesn't hold: ask for the commit, nothing
  else.
- When the plan changes: a task not started takes the new text; one in
  progress that changed is stopped (worktree discarded) and briefed again; a
  finished one that changed becomes a new task. Record it in `DECISIONS.md`.
