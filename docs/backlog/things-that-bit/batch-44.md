# Things that bit the forty-fourth batch

[Back to the backlog index](../../BACKLOG.md)

Things that bit Order item 50 (the flaky browser test "voice during a running job", in paureis/skills-bench):

**Measuring**
- The natural failure did not reproduce. The test passed 20 of 20 alone at main, 12 of 12 alone at batch 42's base,
  24 of 24 with four copies at once, and in a full suite run. The backlog said "3 of 4 runs at batch 42's base" but
  not how those runs were made (alone, in the full suite, or on a loaded machine), so the rate could not be compared.
  Record the mode with every failure count.
- What settled it was a forced condition, not more repeats: the real `getUserMedia` delayed by 600 ms failed 3 of 3
  with the exact signature, and the same wrapper at 0 ms passed 3 of 3. A small timing probe then showed which step
  was slow (the microphone, 34 to 93 ms, against 7 to 35 ms for the worklet).
- Each full suite takes about six minutes here. Run it in the background and wait on the `# fail` line.

**Tools**
- `/lean-subagent-dev` sets `disable-model-invocation`, so the orchestrator cannot start it, and a slash command sent
  in the middle of a turn arrives as plain text. The owner has to type it as a message of its own.
- The builder's harness worktree has a long path. The builder ran the full suite there and it passed, but the
  orchestrator still ran it again from the short main checkout, as batch 42 advises.
