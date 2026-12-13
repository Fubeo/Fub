# Agent tools

Small Bash scripts that wrap the steps an agent repeats on every task (open a
branch, commit and push, read CI reds, wait for CI, merge, align, try on the
cluster), so none is forgotten and none is retyped. Each prints only what can
change the next decision; full logs go to `$FUB_LOG`. Comments and output are
in Italian, like the rest of the code.

## Install

```bash
.claude/strumenti/installa.sh              # from this checkout
.claude/strumenti/installa.sh origin/main  # from a commit, without checkout
```

It copies the scripts to `${FUB_STRUMENTI_DIR:-~/.cache/fub-strumenti}` and,
only if missing, writes `~/.config/fub-strumenti.conf`. Machine facts live
there, never in the repo: `FUB_REPO` (required), `FUB_LOG`, `FUB_PATH`,
`FUB_MAX_PR` (8), `FUB_ISSUE_AREE`, and for a build cluster `FUB_CLUSTER`
(ssh name), `FUB_CLUSTER_CLONE`, `FUB_CLUSTER_ENV`, `FUB_DEB_DIR`,
`FUB_DEB_NOME`, and the switches `FUB_PROVA_AUTO` (1: `invia.sh` starts an
early cluster test) and `FUB_SEGUI_MAIN` (0: see the guard). Rerun the install
after changing a script here; the guard reinstalls from `main` by itself after
merging a PR that changes them. Each file is replaced with a rename, so a
running script (the guard) keeps reading its own version.

The `hook-*.sh` files are copies of the maintainer's Claude Code hooks,
installed as `~/.claude/hooks/fub-<name>.sh` and wired in
`.claude/settings.local.json`. The install never overwrites them; it only says
whether each pair differs.

- `hook-mai-aspettare-ci.sh` (Stop): blocks a turn that ends with commits not
  pushed, with warnings in the guard's inbox (`casella.sh`, also during a
  pause), or while CI is running on one's PRs; the CI part stays quiet during
  a pause (`pausa.sh`) and while the guard (`custode.sh`) runs, since the guard
  waits for CI and wakes the session. Outside the pause it also blocks while
  an open area of the areas issue has no branch marked by `area.sh`, guard or
  not: work does not stop between one area and the next. While the guard
  runs it also blocks until a `sveglia.sh` waits in background (also during a
  pause): a guard started detached wakes nobody, and its inbox notices would
  wait until the maintainer writes.
- `hook-guardia.sh` (PreToolUse on Bash): stops before it runs a commit, PR,
  issue or comment carrying an agent trailer or signature (also inside the
  body file passed with `-F`, `--body-file` or `body=@`), and `npm install`.
- `stato.sh --breve` as a SessionStart hook: after a start or a compaction the
  agent sees pause, guard, PRs and worktrees with something to say, without
  asking.

The project `.claude/settings.json` turns the harness attribution off
(`attribution` with empty strings): no trailer or signature is ever proposed.

## The scripts

| Script | What it does |
|---|---|
| `stato.sh [--breve]` | Whole picture: pause, guard on or off and its last facts, PRs and queue, worktrees (unsaved, unpushed, merged), cluster busy or free, disk. Start of a session or after a compaction. `--breve`: restarts the guard if it is off; no cluster, only worktrees with something to say, and other sessions' clean `agent-*` worktrees as one count (the SessionStart hook). |
| `nuovo.sh <branch> [dir]` | New worktree from fresh `origin/main`, no upstream, `node_modules` linked. Refuses an existing branch and, during a pause, any new branch. |
| `statici.sh [worktree]` | CI's light Node checks (list read from `ci.yml`), in parallel, plus `rustfmt` on changed `.rs` and the theme check when the theme changed. Only reds. |
| `invia.sh <wt> "<msg>" [body.md "<title>"]` | Commit and push with the repo's rules (message form, no trailers or signatures, no stray files, statics green); opens the PR below `FUB_MAX_PR`. When the push brings a new commit that touches the client, starts `prova.sh --relativi` on the cluster in background; the guard reports its outcome. With a PR body it also starts `rilettura.sh`. |
| `pr.sh` | One line per open PR: ok / pending / red counts, red names, draft, conflict, `PRONTA` when mine and all green, `LETTA` when approved, `aspetta #n` when it depends on another PR. |
| `custode.sh [--prova]` | The guard, run in background (one per machine). Every 3 minutes, one GitHub call for all PRs; handles alone what has a sure rule (below); what needs judgement goes to the inbox (`casella.sh`) without waking the agent; it ends, waking the agent, only for the urgent (`main` red, disk, npm lock, main checkout stuck), and the urgent warnings of 10 minutes (`FUB_CUSTODE_RACCOLTA`) come out together. `--prova`: one round, prints what it would do. |
| `casella.sh [--conta]` | The guard's inbox: the warnings that need judgement but can wait for the end of the agent's step (a real red with its error lines, a cluster test red, a real conflict, a green PR to read, the bot's photos). Prints them and moves them to `casella.letta`; `--conta` only counts. |
| `approva.sh <pr \| branch> [--foto] [issue line]` | Marks the head commit as read (after `leggi.sh`, and `foto.sh` with `--foto`): the guard merges it once all green, also after clean merges of `main`. On a queued branch the mark passes to the PR the guard opens. Both a PR and a queued branch are refused until Gemini's second reading of the current diff is done (`rilettura.sh`; starts it if missing); `SENZA_RILETTURA=1` skips it, said in the report. |
| `rilettura.sh [--stato] <branch>` | Gemini's second reading of the branch diff (no photos or theme derivatives), as a reviewer only: closed questions, findings with `file:line`, in background in a throwaway worktree; the outcome goes to the inbox. Each finding is checked in the code before fixing or discarding it. Keyed by the diff's patch-id, so clean merges of `main` keep it. `FUB_RILETTURA=0` turns it off. |
| `app-vera.sh [--stato] <branch>` | For a branch that touches `apps/client/src` or `crates/fub-app`: on the cluster, in background, the release app of the branch and of its base on `main` (cached per commit), each with the real-app tour and the S1, S2, S6 scenarios; then the photos that change (before \| after \| difference, copied to `$FUB_LOG/app-vera-<branch>/`), lost tour steps, new page errors and numbers more than 1.25× worse. Outcome to the inbox. `approva.sh` waits for it (`SENZA_APP_VERA=1` with the cluster off, said in the report); `invia.sh` with a PR body starts it. `FUB_APP_VERA=0` turns it off. |
| `simulatore.sh [--stato] <branch>` | For a branch that touches the client: on the cluster, in background, the Vite bench of the branch and of its base on `main` go through the same simulator comparison (the maintainer's script and simulator, outside the repo: `FUB_SIM`, `FUB_SIM_CMP`, optional `FUB_SIM_AREE` in the machine config), area by area in both lights; only the lines that differ between the two are reported (`+` a difference from the simulator the branch adds, `-` one it removes). Outcome to the inbox. `approva.sh` waits for it (`SENZA_SIMULATORE=1` to skip, said in the report); `invia.sh` starts it. Not configured → «non serve». |
| `dipende.sh <pr> <from-pr>...` | The PR waits for others (a red another PR fixes): the guard keeps quiet about it, then aligns it with `main` once they are merged. |
| `coda.sh <branch> "<title>" <body.md> [--anche-in-pausa]` | Queues the PR of a pushed branch; the guard opens queued PRs in order when there is room (not during a pause unless flagged). `invia.sh` queues by itself at the limit. `coda.sh <branch> --primo` moves it to the front (a fix that unblocks other PRs). |
| `aspetta.sh <pr>...` | Run in background: ends when the CI of one of the PRs finishes, then prints `pr.sh`. |
| `sveglia.sh` | Run in background before ending a turn: ends, waking the agent, when the guard's inbox has notices (after collecting for `FUB_CUSTODE_RACCOLTA`, 10 min), when the guard stops, or after 8 hours. Local files only, one check a minute. The Stop hook blocks the end of a turn while the guard runs without a waiter. |
| `rossi.sh <pr> [lines]` | For each red job: GitHub annotations, then the log's error lines, deduplicated, and the issue when it is a known flaky test. |
| `rilancia.sh <pr>` | Reruns the failed jobs of a finished run, once: a run already rerun must be understood instead. |
| `prova.sh <branch> [--relativi \| vitest files]` | On the cluster: `tsc` and the Vitest files (all if none); `--relativi` runs the tests related to the client files the branch changes (`vitest related`), only `tsc` past 80 files. Warns when a requested file did not run. With `PROVA_STATO=1` it leaves the outcome to the guard. |
| `cl.sh <name> <script> [lines]` | Runs a script on the cluster under one lock, so heavy jobs queue instead of overlapping. |
| `deb.sh [branch]` | Debian package of a pushed branch, built on the cluster. |
| `aggiorna-pc.sh --installa` / `--stato` / `--spegni` | Keeps the Fub app on the cluster (the maintainer's Debian PC) on `main`: a user systemd timer builds and installs it into `~/.local` when `main` changes, under the same lock as `cl.sh`; no sudo. After each install the reactivity guard runs the real-app tour (`bench/webview/giro.mjs`) and the S1, S2, S6 WebView scenarios, compares them with the median of the last five `main` versions, measures again once when worse, and writes what stays worse (or a tour step lost, a new page error) to `~/.local/opt/fub/allarmi`, which the guard of this machine reads every 20 minutes; `FUB_GUARDIA=0` turns it off. |
| `allinea.sh <branch>...` | Merges `origin/main` into each branch's worktree, regenerates theme derivatives (skin, sample sheets, `theme/author/README.md` and `contract.json`), pushes; a conflict only on bench baseline photos takes `main`'s (the robot reshoots them, the agent looks); stops on a real conflict. |
| `foto.sh <pr> [ultima \| <run>]` | Downloads the visual-bench artifact behind the bot's baseline commit (or, with `ultima` or no bot commit, of the PR's last run) and photographs only the scenes that differ from the baseline, to look at before merging. |
| `leggi.sh <pr> [lines]` | The diff to read before merging, photos and generated files counted, not shown. |
| `unisci.sh <pr> [issue line]` | Merges only a ready PR on the checked commit; with bot photos, or photos the visual bench flags under the threshold (an annotation), only after `FOTO_VISTE=1`; ticks the area line (given, or the one `area.sh` marked with the PR's branch); removes worktree and local branch. |
| `area.sh [<issue line> <branch>]` | Marks an open area of the areas issue with its branch (`⏳ \`branch\``); without arguments lists the open areas with no branch. The Stop hook blocks while one is left, outside the pause. |
| `termina.sh <pr> [issue line]` | `unisci.sh`, then open PRs and free disk for the report. |
| `pulisci.sh [--via]` | Worktrees already merged and with their remote branch gone; lists them, removes them only with `--via`. |
| `pausa.sh [on "reason" \| off]` | The maintainer paused new work: `nuovo.sh` refuses, `stato.sh` shows it. |

A typical task: `nuovo.sh` → work → `invia.sh` (with the PR body; queued at
the limit) → `leggi.sh` on the final diff → `approva.sh` → next task. The guard,
started once in background, does the waiting; when it wakes the agent, the
output already holds the red job's error lines or the photos to look at:
`rossi.sh` is rarely needed, a fix goes back through `invia.sh` and
`approva.sh`.

## The guard

`custode.sh` replaces polling and the chores around CI. Each round it:

- merges, through `unisci.sh`, an all-green PR whose head was read with
  `approva.sh`, also when the only commits after the read are clean merges of
  `main` (two parents, the second in `main`, the tree that `git merge-tree`
  derives by itself); before merging, a PR that changes visual baselines and
  was tested before other baselines entered `main` (first-parent commits on
  `apps/client/bench/baseline` after its CI run started) is aligned first,
  so the two sets of photos are tested together;
- reruns the failed jobs once when every red line belongs to a known flaky
  test listed in `instabili.txt` (`<issue><TAB><regex>`, see CLAUDE.md on
  flaky tests) or to a GitHub infrastructure failure (the `infra` line: a
  runner shut down, a 5xx, a network reset); a second fall wakes the agent;
  a known flaky test that falls three times in 24 hours (PRs and `main`
  together) wakes it too, to find the cause instead of rerunning; `main` red
  only for known flaky tests is rerun once;
- leaves the baseline robot alone when the visual bench is the only red, and
  prepares with `foto.sh` the photos it commits;
- aligns with `main` (`allinea.sh`) a branch in conflict, and the branches
  whose awaited PRs (`dipende.sh`) were merged, so their CI restarts;
- opens queued PRs (`coda.sh`) when there is room and no pause;
- reports the early cluster tests that `invia.sh` started: a red wakes the
  agent before CI does, an outcome for a superseded commit is dropped;
- closes, with its branch and clean worktree, one of its own PRs that would no
  longer change `main` (all its content came in with another PR);
- after merging a PR that changes `.claude/strumenti`, reinstalls the tools
  from `main` (the next start of the guard runs the new one);
- with `FUB_SEGUI_MAIN=1`, fast-forwards the main checkout to `main` when it
  is on `main` and has no tracked change (the 1432, CLAUDE.md, skills and
  project settings are read from there), and warns when the npm lockfile
  changed;
- deletes old photos and logs from `$FUB_LOG` when its disk runs low, and
  removes merged worktrees (`pulisci.sh --via`, at most hourly) when the
  repo's disk does.

It ends, waking the agent, on: a real red (with its error lines), a red early
cluster test, a real conflict, a green PR still to read, bot photos to look at, `main` red for a
test that is not a known flaky one, a full disk, or after 8 hours. Every fact
goes to `$FUB_STATO/eventi.log` (`~/.local/state/fub-strumenti`); the same
warning never comes twice for the same commit. Variables:
`FUB_CUSTODE_PASSO` (180 s), `FUB_CUSTODE_MAX` (8 h), `FUB_LOG_MIN_MB` (3000).
