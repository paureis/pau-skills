# Things that bit the thirtieth batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Q45:
- Builders that share the orchestrator's scratchpad overwrote each other's files. Give each builder a folder of its
  own under /tmp, and name it in the brief.
- Agents asked to run in the foreground still ran in the background, and one builder's final report was lost in a
  container restart. Its work was on its branch; the orchestrator checked it by hand (tests and two mutations).
- The repository README sits at its size limit; a one-line addition failed the file-size test and was reverted.
- Network secrets cannot be saved for Anthropic's own hosts. The API key went in as an environment variable on a new
  personal environment, and only a new session sees it, so the paid run ran in a child session.
- On macOS the temp folder is behind a symlink (/var to /private/var): compare real paths in tests.
- Newer git on the macOS runner starts background maintenance after a commit; its lock file came and went while a test
  hashed a folder. Test helpers that commit pass `-c maintenance.auto=false -c gc.auto=0`.
- The paid-run session pushed its owner sheet to the batch branch, where the files failed the checks. A child session
  gets its own branch name in its brief.
- A child's `npm test` passed with results that were not yet tracked; the file-size test only checks tracked files.
  Run the checks after `git add`. The generated summary.json (31 KB) is now git-ignored; analyse.mjs rebuilds it.
- The skill-eval step list shows a Skill call as "Skill: <name>", so the judge and the owner sheet could see the arm of
  any run that loaded the skill. Found only after the round; Q46 fixes it first.
- The owner chose a blind Opus reviewer over grading by hand, so judge agreement compares two models.
- A builder copied a file into place with `cp` after the Write tool refused a new `.md` file, and resent a
  `git reset --hard` after the classifier refused it. Both were harmless here; a brief should say that a refusal is
  reported, not worked around.
