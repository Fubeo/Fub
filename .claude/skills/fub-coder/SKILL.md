---
name: fub-coder
description: Carry out Fub's implementation work in one session, alone, through the lines of docs/TODO.md (or an approved PLAN.md). It covers picking the next area, implementing and proving it on the cluster, one branch and PR per area, never stopping for CI, keeping the context small and merging with full CI green. Use it when the user types /fub-coder.
disable-model-invocation: true
argument-hint: "[cosa fare: una sezione di docs/TODO.md, un'issue o il percorso di un piano]"
---

# /fub-coder

You are the only agent on the work: you implement each area, review it, push
it, open its PR and get it merged once the full CI is green.

The work is `$ARGUMENTS`: lines of [`docs/TODO.md`](../../../docs/TODO.md)
(its «In coda» section by default), an issue, or a `PLAN.md` on a `piano/*`
branch. `AGENTS.md` (through `CLAUDE.md`) and `CLAUDE_DEVICE.md` apply in full. **No
subagents, workflows or other models here, whatever the task**: they belong to
[`fub-orchestrator`](../fub-orchestrator/SKILL.md), when the maintainer starts it.

Every procedural step below is a `fub <azione>` (the scripts of
[`.claude/strumenti/`](../../strumenti/README.md)); `fub` alone lists them.
The PreToolUse guard refuses the hand-typed git and gh they replace; a case no
action covers makes the tool wider, never bypassed. A machine without the
tools does the same steps by hand.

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
   worthless one leaves the list with a sentence in the PR saying why.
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
   of `apps/client/bench/conformita/` green (run it for the area before sending:
   CI checks it on `main`, after the merge), each deliberate difference in its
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
   Small fixes of one area travel together: each PR costs a whole CI run. Before
   calling a defect fixed, look for the same mistake in the code beside it
   (sibling commands, the other copy modes, the other language).
6. **Self-review** the diff against the closing gate; `fub statici` runs CI's
   light checks.
7. **Send:** `fub invia [--aggiungi <file>]... <worktree> "<tipo(scope): frase>" [body.md "<title>"]`
   commits, pushes and opens the PR, or queues it at the limit; new files
   enter only when named with `--aggiungi`. The body,
   outside the repo, holds the choices made alone with their reasons and any
   test expectation changed only to pass; `fub corpo <pr> <file>` updates it.
8. **Read and approve at once:** `fub leggi` on the final diff, then
   `fub approva <pr | branch>` when sending, not after CI: the guard merges
   it as one commit, titled as the PR, when the full CI is green and checks
   that the line left the list; a plan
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

- **A red:** `fub rossi <pr>`. The change → fix, `fub invia`, `fub approva`.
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
- Telemetry (passive, hourly): when the inbox says «metodo», read the sheet once
  (`fub telemetria foglio`) and answer with `fub telemetria analisi`: what went
  well, what it cost, what can go, at most one change to try. Apply what is
  yours to decide; limits, re-reads, quality, security and spending go to the
  maintainer. A change of method that no file shows: `fub telemetria cambio
  "<what>" --atteso "<measure> giù"`. A defect found: `fub telemetria difetto`.
  Changes to the tools, «Dove intervenire» lines included, go together in one
  tools PR a week; at once only what stops the work.
- A new session for each area: at its end, with everything sent and approved,
  tell the maintainer the moment is good for `/clear` and `/fub-coder`, and go
  on with the next one meanwhile.
- Reports to the maintainer stay short: what changed for them, what needs
  their choice, the open PRs.
- At the end: every line done or still listed, merged worktrees removed
  (`fub pulisci --via`), the report in Italian per `AGENTS.md` with the open
  PRs and what each waits for.
