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
| `stato.sh` | Whole picture: pause, PRs, worktrees (unsaved, unpushed, merged), cluster busy or free, disk. Start of a session or after a compaction. |
| `nuovo.sh <branch> [dir]` | New worktree from fresh `origin/main`, no upstream, `node_modules` linked. Refuses an existing branch and, during a pause, any new branch. |
| `statici.sh [worktree]` | CI's light Node checks (list read from `ci.yml`), in parallel, plus `rustfmt` on changed `.rs` and the theme check when the theme changed. Only reds. |
| `invia.sh <wt> "<msg>" [body.md "<title>"]` | Commit and push with the repo's rules (message form, no trailers or signatures, no stray files, statics green); opens the PR below `FUB_MAX_PR`. |
| `pr.sh` | One line per open PR: ok / pending / red counts, red names, draft, conflict, `PRONTA` when mine and all green. |
| `aspetta.sh <pr>...` | Run in background: ends when the CI of one of the PRs finishes, then prints `pr.sh`. |
| `rossi.sh <pr> [lines]` | For each red job: GitHub annotations, then the log's error lines, deduplicated. |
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

A typical task: `nuovo.sh` → work → `invia.sh` (with the PR body) →
`aspetta.sh` in background → `rossi.sh` and a fix, or `leggi.sh` →
`termina.sh`.
