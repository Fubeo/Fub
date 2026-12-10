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
`FUB_DEB_NOME`. Rerun the install after changing a script here.

`hook-mai-aspettare-ci.sh` is a copy of the maintainer's Stop hook (installed
as `~/.claude/hooks/fub-mai-aspettare-ci.sh` and wired in
`.claude/settings.local.json`): it blocks a turn that ends with commits not
pushed or while CI is running on one's PRs. The install never overwrites it;
it only says whether the two copies differ.

## The scripts

| Script | What it does |
|---|---|
| `stato.sh` | Whole picture: pause, guard on or off and its last facts, PRs and queue, worktrees (unsaved, unpushed, merged), cluster busy or free, disk. Start of a session or after a compaction. |
| `nuovo.sh <branch> [dir]` | New worktree from fresh `origin/main`, no upstream, `node_modules` linked. Refuses an existing branch and, during a pause, any new branch. |
| `statici.sh [worktree]` | CI's light Node checks (list read from `ci.yml`), in parallel, plus `rustfmt` on changed `.rs` and the theme check when the theme changed. Only reds. |
| `invia.sh <wt> "<msg>" [body.md "<title>"]` | Commit and push with the repo's rules (message form, no trailers or signatures, no stray files, statics green); opens the PR below `FUB_MAX_PR`. |
| `pr.sh` | One line per open PR: ok / pending / red counts, red names, draft, conflict, `PRONTA` when mine and all green, `LETTA` when approved, `aspetta #n` when it depends on another PR. |
| `custode.sh [--prova]` | The guard, run in background (one per machine). Every 3 minutes, one GitHub call for all PRs; handles alone what has a sure rule (below) and ends, waking the agent, only when judgement is needed. `--prova`: one round, prints what it would do. |
| `approva.sh <pr \| branch> [--foto] [issue line]` | Marks the head commit as read (after `leggi.sh`, and `foto.sh` with `--foto`): the guard merges it once all green, also after clean merges of `main`. On a queued branch the mark passes to the PR the guard opens. |
| `dipende.sh <pr> <from-pr>...` | The PR waits for others (a red another PR fixes): the guard keeps quiet about it, then aligns it with `main` once they are merged. |
| `coda.sh <branch> "<title>" <body.md> [--anche-in-pausa]` | Queues the PR of a pushed branch; the guard opens queued PRs in order when there is room (not during a pause unless flagged). `invia.sh` queues by itself at the limit. |
| `aspetta.sh <pr>...` | Run in background: ends when the CI of one of the PRs finishes, then prints `pr.sh`. |
| `rossi.sh <pr> [lines]` | For each red job: GitHub annotations, then the log's error lines, deduplicated, and the issue when it is a known flaky test. |
| `rilancia.sh <pr>` | Reruns the failed jobs of a finished run, once: a run already rerun must be understood instead. |
| `prova.sh <branch> [vitest files]` | On the cluster: `tsc` and the Vitest files; warns when a requested file did not run. |
| `cl.sh <name> <script> [lines]` | Runs a script on the cluster under one lock, so heavy jobs queue instead of overlapping. |
| `deb.sh [branch]` | Debian package of a pushed branch, built on the cluster. |
| `allinea.sh <branch>...` | Merges `origin/main` into each branch's worktree, regenerates theme derivatives, pushes; stops on a real conflict. |
| `foto.sh <pr> [ultima \| <run>]` | Downloads the visual-bench artifact behind the bot's baseline commit (or, with `ultima` or no bot commit, of the PR's last run) and photographs only the scenes that differ from the baseline, to look at before merging. |
| `leggi.sh <pr> [lines]` | The diff to read before merging, photos and generated files counted, not shown. |
| `unisci.sh <pr> [issue line]` | Merges only a ready PR on the checked commit; with bot photos only after `FOTO_VISTE=1`; ticks the area line; removes worktree and local branch. |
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
  derives by itself);
- reruns the failed jobs once when every red line belongs to a known flaky
  test listed in `instabili.txt` (`<issue><TAB><regex>`, see CLAUDE.md on
  flaky tests); a second fall wakes the agent;
- leaves the baseline robot alone when the visual bench is the only red, and
  prepares with `foto.sh` the photos it commits;
- aligns with `main` (`allinea.sh`) a branch in conflict, and the branches
  whose awaited PRs (`dipende.sh`) were merged, so their CI restarts;
- opens queued PRs (`coda.sh`) when there is room and no pause;
- deletes old photos and logs from `$FUB_LOG` when its disk runs low.

It ends, waking the agent, on: a real red (with its error lines), a real
conflict, a green PR still to read, bot photos to look at, `main` red for a
test that is not a known flaky one, a full disk, or after 8 hours. Every fact
goes to `$FUB_STATO/eventi.log` (`~/.local/state/fub-strumenti`); the same
warning never comes twice for the same commit. Variables:
`FUB_CUSTODE_PASSO` (180 s), `FUB_CUSTODE_MAX` (8 h), `FUB_LOG_MIN_MB` (3000).
