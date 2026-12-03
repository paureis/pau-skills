# Skills Bench issue 8: app polish

[Back to the backlog index](../BACKLOG.md)

**Skills Bench app polish** (`done` in paureis/skills-bench, pull requests 9, 10 and 11;
[paureis/skills-bench issue 8](https://github.com/paureis/skills-bench/issues/8), the owner's request of 2026-12-02). The
thirty-eighth batch. No pau-skills plugin changed, so there is no release here.

Done on 2026-12-03 in paureis/skills-bench. The owner chose the Workbench layout with a command bar after
prototypes: panels that move, resize and close, shortcuts the person can change (keyboard, keypad and mouse buttons),
a terminal with steps, a first-run guide, a Reduce motion switch, and a logo and favicon (pull requests 9 and 10).
At the owner's request eight testers then drove main as a new user, by keyboard, at phone and 4K sizes, with 2,000
experiments, many tabs, races, hostile input and a dying server; they found about 70 distinct bugs, 41 high or
medium. Five fix slices closed them (pull request 11): the server and engine survive the app's death, reads are cached
(list routes 1.3 s to about 0.1 s at 2,000 experiments, a 1,000-task History 77 s to 2.3 s), tabs stay in sync, the
page reconnects and says when the app is not answering, and focus is kept on purpose across redraws. 1,131 tests there.

- Worked: the stress testers wrote repro scripts that the builders and reviewers reran against each fix; read-only
  plan checks built rough versions and corrected every brief before its builder started; fresh reviewers with their
  own mutations found regressions in every slice (a chat budget stop turned into a 502, focus left on the page body
  by another tab's change, a Close button found again only by id).
- Did not: a merge of two slices was pushed before its tests ran, and one test was red until a small follow-up; the
  last slice needed four review rounds, each finding one smaller focus case; remote branches could not be deleted
  from the session, so the owner deleted them.
- Left for the owner: uppercase names that the engine accepts and the app refuses (tests pin it on purpose); about
  265 MB of heap for the read cache at 2,000 experiments; importing a keymap now replaces rather than merges.
