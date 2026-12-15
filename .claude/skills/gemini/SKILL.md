---
name: gemini
description: How to delegate reading, search, comparison or a review of Claude's code to Gemini through the Antigravity CLI (`agy`), with Claude as the only coder. Use only when the maintainer allowed Gemini for the task.
---

# Gemini as a helper

Claude decides, designs, writes **all** the code, runs every check, commits,
opens and merges PRs. Gemini works only on a precise brief, one step at a time:
it reads, searches, compares and reviews; it **never** edits files, commits,
pushes, opens or merges a PR (the maintainer's rule since 2026-12-08).

Every brief also asks Gemini to batch independent reads and searches in one step and never poll in a loop.

Good uses: comparing the small files of a split prototype (`/tmp/sim-src/`) with the app's (exact list of missing icons, CSS/DOM diff table); mapping where something lives; reading an area of a prototype in full
and extracting its HTML/CSS; comparing two versions of a file; bisecting;
reviewing Claude's diff (always for back-end changes, for front-end when it
helps): bugs, missed cases, broken rules, each with file and line.
Never a vague brief ("fix the graphics").

## Launch

Always `--model gemini-4-neon-high --effort high`, from a worktree of yours,
never the main checkout. One Gemini at a time per worktree; run long ones in
the background.

```bash
# reading, search, review: the brief says it must not modify files
agy -p "$(command cat "$BRIEF")" --model gemini-4-neon-high --effort high \
  --output-format json --print-timeout 900s > "$OUT"

# next step in the same conversation
agy -p "<precise follow-up>" -r <conversation_id> \
  --model gemini-4-neon-high --effort high --output-format json
```

Read only `jq -r .response` of the JSON, then your own `git diff`. The JSON gives `conversation_id`, `status`, `response` and maybe
`denied_actions`. Claude runs tests, builds and cluster jobs itself; if Gemini
really needs one command, allow only it with
`--settings '{"permissions":{"allow":["command(<cmd>)"]}}'`.
`--dangerously-skip-permissions` only in a throwaway worktree.

## The brief (one file in the scratchpad)

1. minimal context: repo, area, why;
2. the files to read (with `file:line` where it matters) and the searches to
   run;
3. the expected, checkable result (for UI: "compare this block of the
   prototype, lines X–Y, with the app's component; list each difference in
   markup, CSS and computed style"; for a review: "list bugs, missed cases and
   broken rules of this diff, each with file, line and why");
4. prohibitions: no file edits, commit, push, PR, `npm install`, `sudo`,
   `git reset`, `git clean`;
5. answer format: findings, what it could not check, doubts.

## After each answer

Check `git status` (it must not have changed anything) and verify every claim
that would change a decision in the code yourself, at least by sample; a claim
of "absent" needs your own searches. Then Claude writes the fix, runs the
checks and commits.
