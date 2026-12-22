# CLAUDE.md

The project's rules for every agent live in [`AGENTS.md`](AGENTS.md), imported here whole; this file adds only what is specific to Claude Code.

@AGENTS.md

@CLAUDE_DEVICE.md

## Claude Code

- **Where the instructions come from.** Claude Code reads this file, `AGENTS.md`, the skills and `.claude/settings.json` from the folder it starts in: the main checkout, which follows `main` on its own (the guard fast-forwards it), never a work branch. When it falls behind, the session-start state says «ISTRUZIONI VECCHIE»: tell the maintainer. The copies in the work folders (`.claude/worktrees/`) are kept out of loading by the machine's `claudeMdExcludes`.
- **Skills:** `/fub-coder` carries the work of `docs/TODO.md`; `/fub-orchestrator` does it by directing up to 3 subagents that write the code (a change to a shared rule goes in both); [`banco`](.claude/skills/banco/SKILL.md) for looking at the UI; a machine can add its own untracked skills for its local tools (`CLAUDE_DEVICE.md` names them). A skill keeps its most important rules at the top: after a compaction a long skill is cut from the bottom.
- **Hooks** (the machine's `.claude/settings.local.json`, scripts of `.claude/strumenti/`): SessionStart prints the state, also after a compaction; PreCompact (`compatta.sh`) tells the summary what to keep; PreToolUse guards Bash (agent signatures, hand-typed commands that have a `fub` action); Stop keeps the turn going while work that doesn't wait for CI remains.
- **`.claude/settings.json`:** deny rules for the commands that are never allowed (installing npm packages outside `npm ci`, `git reset --hard`, `git clean`, a bare `git stash`, a force push, `gh pr merge --admin`), quiet cargo and nextest, no built-in git instructions (the rules of `AGENTS.md` replace them), empty attribution.
- **Context.** Every call rereads the whole conversation, and after a compaction it starts again from the summary. A new session (`/clear`, then the same skill) at the end of each area costs least: the state lives in `docs/TODO.md`, the PRs and the tools, not in the conversation. The «Contesto» section of `fub telemetria rapporto` measures it.
