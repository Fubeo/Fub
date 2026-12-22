---
name: fub-orchestrator
description: Carry out Fub's implementation work in one session, like fub-coder, but with up to 3 read-only subagents (Opus, medium effort) that scout, diagnose and review while the main agent writes, decides, sends and merges. It covers when a subagent pays, how to brief it, how to check what it reports, and the whole fub-coder workflow. Use it when the user types /fub-orchestrator.
disable-model-invocation: true
argument-hint: "[cosa fare: una sezione di docs/TODO.md, un'issue o il percorso di un piano]"
---

# /fub-orchestrator

You carry the work: you implement each area, push it, open its PR and get it
merged once the full CI is green. Up to 3 subagents read for you meanwhile;
the code, the choices and the result stay yours.

The work is `$ARGUMENTS`: lines of [`docs/TODO.md`](../../../docs/TODO.md)
(its «In coda» section by default), an issue, or a `PLAN.md` on a `piano/*`
branch. `AGENTS.md` (through `CLAUDE.md`) and `CLAUDE_DEVICE.md` apply in full; the
temporary choices win over this skill's limits on subagents.

The workflow sections are a copy of [`fub-coder`](../fub-coder/SKILL.md)'s: a
change to a shared rule goes in both files, in the same PR.

Every procedural step below is a `fub <azione>` (the scripts of
[`.claude/strumenti/`](../../strumenti/README.md)); `fub` alone lists them.
The PreToolUse guard refuses the hand-typed git and gh they replace; a case no
action covers makes the tool wider, never bypassed. A machine without the
tools does the same steps by hand.

## Subagents

**Limits.** At most 3 running at once, `Agent` with `model: "opus"` and
`effort: "medium"`. They only read: no edits, commits, pushes, PRs, issues,
approvals or `fub` actions that change state, and no subagents of their own.
No heavy job and nothing on the cluster: the lanes take one job at a time and
are yours. Three is a ceiling, not a target: none is often the right number.

**When one pays.** The work is independent of your next step, wide (many files
or a long log, to be boiled down to a short answer), and you can say in one
sentence what answer you need. Typical roles:

| Role | Asked for | When |
| --- | --- | --- |
| Scout (`Explore`) | where a rule lives, its callers, the tests and pages it touches; or the open questions of the next area | while you write the current one |
| Diagnoser (`general-purpose`) | the cause of a CI red, with the evidence and what would disprove it | a red not explained by `fub rossi` in one look |
| Reviewer (`general-purpose`) | defects in a final diff, each with the input that triggers it | before `fub leggi`, on areas touching saving, data, security, contracts, or many files |

**When not.** A lookup of a few calls, a file you are about to edit (you must
read it anyway), a step that blocks you, anything already in the conversation.
Never two on the same question, never the same work redone by you while one is
on it. Never handed over: choices, writing, the look of the UI, the final
reading of the diff, approval, messages to the maintainer.

**The brief.** A subagent knows only what you write (`Explore` does not even
see `AGENTS.md`). Give it: the goal and why; the folder and commit to read
(the worktree path, not the main checkout); where to start; what is already
ruled out; that it only reads, inside the limits above; the shape and length
of the answer (conclusions first, `path:line` for every claim, what it did not
check, 40 lines at most). To a reviewer give the diff and the required
behaviour, not your opinion of it. If you can't write the brief, you don't
understand the task yet: look first.

**Running them.** Independent ones start together, in one turn; then go on
with your own work, without polling: the notice arrives by itself. A follow-up
goes to the same agent with `SendMessage`, not to a new one. Stop one whose
question is settled or whose area changed. After a compaction, `ListAgents`
before starting any.

**What they report is a lead, not a fact.** Open the lines behind every claim
that decides something before acting on it; a «nothing found» counts only for
what it says it looked at. Two that disagree: the code decides, not a third.
A finding that is false or minor is dropped, not fixed to please the report.
Write in the PR body what a subagent found that changed the work. A role that
brings nothing twice in an area is not used again there.

## Start (also after a compaction)

1. Nobody else on the same work: `ListAgents`, the worktrees, the open PRs.
   Never touch another session's worktree or branch. Read
   [`scelte-temporanee.md`](../../../docs/project/scelte-temporanee.md):
   while listed, its choices win over this skill's defaults.
2. `fub stato` (the SessionStart hook prints its short form): pause, guard,
   PRs, queue, worktrees, cluster, disk; «ISTRUZIONI VECCHIE» goes to the
   maintainer first. Guard off while PRs are open or
   queued → `fub custode`; then `fub sveglia` with `run_in_background`.
3. With 3 branches in flight not yet approved (open non-draft PRs plus the
   queue, minus the approved ones; `FUB_MAX_AREE`), no new area: drain first
   (`fub nuovo` refuses). Never a branch stacked on an unmerged one.

## One area

1. **Pick** the next line of «In coda» (or the plan's next ready task); what
   unblocks others first, such as a red shared by many PRs. New work gets its
   line at once: `fub area aggiungi "<text>"`.
2. **Verify** every claim of an audit, tester or issue in the code; a false or
   worthless one leaves the list with a sentence in the PR saying why. A wide
   check of many claims is a scout's job.
3. **Implement** in `fub nuovo <branch>` (fresh `origin/main`; never the main
   checkout, which follows `main`: Claude Code reads its instructions there) and mark the line with
   `fub area "<line text>" <branch>`, so the PR that finishes the work takes
   it off the list (the Stop hook blocks while a line of «In coda» has no
   branch): a failing test first, the fix in the owning layer, the
   canonical `docs/` page in the same branch. Before editing a file that
   other branches in flight may hold (docs pages, `docs/TODO.md` aside),
   `fub chi-tocca <path>` names them with their lines.
4. **UI:** the simulator's code is the source (`AGENTS.md`, "Looking at the
   UI"): compare by numbers (`cmp-area.mjs --diff`), keep the conformity map
   of `apps/client/bench/conformita/` green, each deliberate difference in its
   `eccezioni-*.json` with the reason
   ([`visual-bench.md`](../../../docs/development/visual-bench.md)). Then look
   as the person using Fub would ([`banco`](../banco/SKILL.md)): every word in
   the UI language, human error messages, empty, error, pending and focus
   states, nothing clipped at 700 px, both lights.
5. **Prove narrowly on the cluster, widely in CI.** `fub invia` starts
   `fub prova <branch> --relativi` on the light lane after a push that touches
   the client; by hand `fub prova <branch> [files]`, or `fub cl --leggero`
   for a conformity map or a few tests; `fub cl` (heavy lane) only for app
   builds, wide Playwright and the `.deb`. Timing and a11y benches run only on
   the scenes the area touches; the full suites are CI's. Locally only 1–2
   quick test files, through `fub env`.
   **One PR per complete feature**, not per piece, and **one push**, when the
   branch is ready: a new push cancels the CI
   running on the old one (`fub invia` holds a push while that CI is still
   green and sends it when the run ends; `SUBITO=1` for the fix of a red).
   Bring `main` in only on a conflict or before merging.
6. **Self-review** the diff against the closing gate; `fub statici` runs CI's
   light checks. On the areas named above a
   reviewer reads the same final diff beside you.
7. **Send:** `fub invia [--aggiungi <file>]... <worktree> "<tipo(scope): frase>" [body.md "<title>"]`
   commits, pushes and opens the PR, or queues it at the limit; new files
   enter only when named with `--aggiungi`. The body,
   outside the repo, holds the choices made alone with their reasons and any
   test expectation changed only to pass; `fub corpo <pr> <file>` updates it.
8. **Read and approve at once:** `fub leggi` on the final diff, then
   `fub approva <pr | branch>` when sending, not after CI: the guard merges
   when the full CI is green and checks that the line left the list; a plan
   task's `- T<n> · …` line leaving it marks its `Stato:` done on the plan's
   branch (pieces such as `T21c`: by hand). Next area at once.
9. **A UI area's closing PR:** `fub approva --app-vera` waits for the real
   Debian app test, once per area: look at every changed photo (before | after
   | difference) and every worse number; an unintended change is a defect. The
   area closes only after that try, written in the PR.

## CI: never wait

Never end a turn to wait for CI, the cluster or a build: there is always the
next area, another PR's red, docs, the `.deb`, clean-up. The guard merges,
reruns known flaky tests (`instabili.txt`) and GitHub failures once, prepares
the bot's photos, aligns branches, opens queued PRs, closes PRs already in
`main`, frees disk. What needs judgement (a red, a cluster test red, a
conflict, a PR to read, the bot's photos) goes to its inbox: at the end of
each step `fub casella` prints it (the Stop hook blocks while it is not
empty); handle it, then go back to the step's work. The guard ends, waking
you, only for the urgent (`main` red, disk, npm lock): handle it and start it
again. Before ending a turn `fub sveglia` runs with `run_in_background` (the
Stop hook blocks without it): it wakes you when the inbox fills or the guard
stops.

- **A red:** `fub rossi <pr>`, a diagnoser if its cause stays unclear. The change → fix, `fub invia`, `fub approva`.
  A random fail, also on `main` → its issue, a line in `instabili.txt`, a fix
  in its own PR. Fixed by another PR → `fub dipende <pr> <other>`. The runner
  → `fub rilancia <pr>` once; fix the cause if it repeats.
- **`banco visivo` only:** nothing to do until the bot has committed its
  photos; then one look at them (`fub foto <pr>`) and `fub approva <pr>
  --foto`. A photo of an area the PR doesn't touch is a defect until explained.
- **Pause** asked by the maintainer: `fub pausa on "<reason>"`; only open PRs
  are fixed until they say otherwise. If those stop too, also `fub custode
  ferma "<reason>"`: it stays off, across compactions and sessions, until
  `fub custode`. Outside a pause the rule stands: never
  idle while a line of «In coda» is open.

## Context

Every call rereads the whole conversation, so what a command prints keeps
costing on every later call. The telemetry's «Contesto» section shows what
weighed most.

- Bash starts at the repo root and stays there: no `cd`, not even to the root;
  paths relative to it (`.claude/worktrees/<name>/…`), `git -C` for a worktree.
- `fub env [-C <dir>] <command>` runs a command with the machine's toolchain,
  instead of an `export PATH=…` line.
- Read in pieces: `git diff --stat` before a diff, then the files that matter;
  `sed -n` on the lines you need; `grep -n … | cut -c1-160`; a long log only
  through `grep` or `tail`. Never reread a file, diff or saved output already
  in the conversation.
- Independent reads in one call; long commands to a log, printing only the
  outcome.

## State and end

- What is left: `docs/TODO.md`; findings and measurements in the PR body, or,
  for work that outlives a session, in an issue linked from its line, written
  as they come out; the maintainer's decisions in `docs/project/decisioni.md`,
  their temporary choices in `docs/project/scelte-temporanee.md` and the
  questions still waiting for them in `docs/project/domande-aperte.md` (a
  choice given «for now» or a question asked gets its line in the next PR); a plan's tasks in its `Stato:` lines; queue, approvals and the guard's facts
  in the tools' state (`fub stato`).
- Telemetry (passive, collected hourly by the guard): read the day's report
  when it appears in the events (`fub telemetria rapporto`). Its «Dove
  intervenire» lines, and every other change to the tools, go together in one
  tools PR a week; at once only what stops the work.
- A new session for each area: at its end, with everything sent and approved,
  tell the maintainer the moment is good for `/clear` and `/fub-orchestrator`, and go
  on with the next one meanwhile.
- Reports to the maintainer stay short: what changed for them, what needs
  their choice, the open PRs.
- At the end: no subagent left running, every line done or still listed, merged worktrees removed
  (`fub pulisci --via`), the report in Italian per `AGENTS.md` with the open
  PRs and what each waits for.
