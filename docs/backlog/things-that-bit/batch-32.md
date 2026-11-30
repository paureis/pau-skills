# Things that bit the thirty-second batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Q47:
- The plan check found ten false assumptions in the brief, among them a `problems` argument `summarizeExperiment`
  needs, a planned shape test that the real pilot data would fail (an optional `welch` key), absolute paths from the
  registry loaders that the scrub rejects, and a "generated" marker that would have exempted the data from the size
  check.
- The pilot export keeps scores only: no diffs, outputs, transcripts or files. The prototypes show that content as
  sample, built from each task's own start and reference folders, and label it on screen.
- Chromium blocks fetch and module scripts on file:// pages, so the prototypes load their data as classic scripts that
  set one global.
- The file-size guard did not stop a 23.7 KB Write; only the repository test caught it. The builder split the files.
- My own control mutation (removing the skill-name sort) survived the first build, because the generated data was
  already in name order. The fix round made the test feed the data out of order.
- The reviewer found test gaps (screens matched inside HTML comments, unquoted attributes, srcset and WebSocket loads,
  nested summary keys, per-run money) that no mutation in the build had tried. Asking the reviewer for mutations of its
  own aimed at weak spots found them.
- The worktree guard refused chained commands and heredocs that name git in the builder, as in batch 31; the builder
  wrote scripts with the Write tool and ran each command on its own.
