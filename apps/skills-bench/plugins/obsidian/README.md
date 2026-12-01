# Obsidian export

A Skills Bench plug-in that writes one experiment, or one task of one skill, into an Obsidian vault as plain Markdown
notes and copies of the run files. It needs only Node, the same Node the app runs on. Obsidian does not have to be
installed or open. The plug-in itself touches no file: it turns the data the app gives it into a list of files, and
the app writes them. The app reads no file content in the vault; it only checks what is in the way of a write.

The contract it follows is [PLUGINS.md](../../app/PLUGINS.md).

## What it writes

Everything goes into `<vault>/skills-bench/`, for example `/path/to/vault/skills-bench/`:

```
wiki/<skill>/<skill>--<experiment>.md                       one note per skill in the experiment
wiki/<skill>/<skill>--<experiment>--<task>.md               one note per task of that skill
outputs/<skill>/<skill>--<experiment>--<task>--<arm>-<n>.md   one note per run: what it handed back
raw/<skill>/<experiment>/<task>/<arm>/<n>/result.json       the run record, copied byte for byte
raw/<skill>/<experiment>/<task>/<arm>/<n>/transcript.jsonl  the transcript, when the run kept one
raw/<skill>/<experiment>/<task>/<arm>/<n>/changes.diff      the diff, when the run kept one
```

- The skill note has the paired score difference over the skill's tasks with its interval and flag, the same by
  difficulty, the start rate, and a table with a row per task: the task's name, its difficulty, the mean score with and
  without the skill, the score difference with its Welch interval and the pass rate difference. The table names each
  task in plain text, with no link, so a one-task export never links to a note it did not write.
- The task note has the prompt, each arm's numbers, the differences, and a line per run (score, pass, finished, cost
  in dollars, seconds, whether the skill started) with a link to its outputs note and the paths its raw files are
  copied to. The app copies a file when it can; the export's skipped list names any it could not copy.
- The outputs note of the without arm is headed "Without the skill (before)", the with arm's "With <skill> (after)".
  It holds the final text, the diff and each kept file, and says when the bench cut one of them or left files out.
- Every note starts with front matter: `skill`, `experiment`, `kind`, `model`, `startedAt`, `endedAt`, `auth`,
  `isolation` and `tags: ["skills-bench"]`, plus `task` on a task note and `task`, `arm` and `n` on an outputs note.

An export of one task writes the skill note (the same file as a whole export writes), that task's note, its outputs
notes and its raw copies.

## Turn it on

1. Start the app (`node apps/skills-bench/app.mjs`). The plug-in sits in the default plug-ins folder,
   `apps/skills-bench/plugins/`.
2. In Settings, under Plug-ins, turn on Obsidian export. A plug-in runs inside the app with your rights, so turn on
   only what you trust.
3. Set Vault folder to the vault's absolute path, such as `/path/to/vault`, and save.
4. On Results, open an experiment and press "Export to Obsidian: the whole experiment", or open a task and press
   "Export to Obsidian: this task".

## The vault rules the core applies

- The vault folder must be an absolute path to an existing folder, not a link, and outside the repository, the runs
  folder and the results folder.
- The bench writes only inside `<vault>/skills-bench/`. It makes that folder on the first export, with a marker file
  `.skills-bench-export`, and refuses a `skills-bench` folder that exists without the marker.
- It never follows a link and never writes through one; every file goes to a temp file first and is renamed over its
  target.

## A re-export overwrites

A re-export overwrites the bench's own files in `<vault>/skills-bench/` and deletes nothing. An edit you make to one of
those files is lost on the next export, so keep your own notes elsewhere in the vault and link to the bench's notes. A
file the bench did not write, or wrote in an earlier export and not this one, stays as it is.

## A pilot export

The pilot round kept scores only: no final text, transcripts, diffs or files. A pilot export writes the wiki notes
only, each with the pilot's notes in a callout, and the answer says that `raw/` and `outputs/` get nothing.

## One skill at a time (decision 39)

Results show a task's outcome with a skill against without it, with error bars, never one skill against another. No
note, table or file holds two skills, nothing ranks them, and a link goes only to a note of the same skill. Each
skill's numbers come from that skill's own summary. The experiment's total spend is over every skill at once, so no
note shows it.

## Safety of the notes

Text from a run, a prompt or a file goes inside a code fence one backtick longer than its longest run of backticks,
so it shows as text and never as Markdown or HTML. Values such as the model and the times go in the front matter as
JSON-quoted strings. Paths and headings use only checked names: the experiment id, skill and task names that pass the
registry name rule, the arm and the run number. A name that fails is left out and named in the answer's skipped lines.
A note stops taking run text at 4 MB and an export at 128 MB, fixed text included; what is cut says so in the note and
in the answer. Once the export's budget is spent, each further run's files are one line saying so.

## Hidden files in Obsidian

Obsidian lists only the file types it knows, such as Markdown, images, PDFs and canvas files. The `.json`, `.jsonl`
and `.diff` files under `raw/` are not among them: they show in its file list only when "Detect all file extensions"
is on (Settings, Files and links). They are on disk either way.
