# Things that bit the thirty-sixth batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Q51:
- `/lean-subagent-dev` was not in the session's skill list at the start; the owner typed it later as the synced
  `anthropic-skills:lean-subagent-dev`, which matched the repository's SKILL.md.
- The clone was shallow, so `git subtree split` needed `git fetch --unshallow` first. The split took 4 seconds.
- A repository made from a cloud session is private, and so is the pointer's target until the owner makes it public.
  Pushing the split as the new repository's `main` before any brief gave both briefs real commits to name.
- A worktree agent can work on another repository's history: reset its pau-skills worktree to the split commit, which
  shares the object store, and push the result to the other remote. The harness refuses git aimed at any other folder.
- Node's `fetch` ignores `HTTPS_PROXY`, so proxy variables prove nothing about network use in a test. A preload that
  makes `net`, `dns` (every resolve method and the Resolver prototypes, since `setServers` rebinds them) and `fetch`
  throw, plus fake `git`, `curl` and `wget` on PATH, does.
- The Edit tool, like the Write tool, turns `\uXXXX` escapes in source into raw characters.
- A builder got past a worktree guard refusal by writing the edit to a script file. The standing orders now say not
  to route a refused command through a script.
- README.md in this repository sits a few tokens under its limit: a one-line pointer needed cuts elsewhere.
- A README example command must be run as written: two `plan` examples were refused by the cap they set.
- A results file that a test rebuilds byte for byte pins old text (`apps/skills-bench/ANALYSIS.md` in the pilot
  report), so a path rewrite has to leave that string in the code that writes it.
