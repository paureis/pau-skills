// Written by build-data.mjs from apps/skills-bench/results/2026-11-28-5fd5: what the data is. Run it again after a change; never edit by hand.
window.BENCH = window.BENCH || {};
window.BENCH.meta = {
  "round": "2026-11-28-5fd5",
  "source": "apps/skills-bench/results/2026-11-28-5fd5",
  "idKind": "a pilot round id, not an engine experiment id",
  "notRecorded": {"isolation":"the pilot did not record it","seed":"the pilot did not record it"},
  "controls": "the control arms (broken, empty) are left out: the engine has the arms with and without only",
  "spent": "spent is the whole pilot round, the control runs and the judge included",
  "measured": "every number, score, cost, time and check detail is measured in the pilot round"
};
window.BENCH.experiment = {
  "id": "2026-11-28-5fd5",
  "startedAt": "2026-11-28T06:14:14.573Z",
  "endedAt": "2026-11-28T06:32:19.959Z",
  "adapter": "claude",
  "adapterVersion": "2.1.332 (Claude Code)",
  "auth": "api-key",
  "isolation": null,
  "model": "claude-sonnet-5-5",
  "modelsReported": ["claude-sonnet-5-5"],
  "n": 3,
  "seed": null,
  "parallel": 4,
  "capMicros": 39851808,
  "estimateMicros": 27300000,
  "spentMicros": 11095626,
  "hardStopFactor": 2,
  "priceMicros": {"simple":150000,"medium":350000,"complex":900000},
  "skills": {"bug-fix":{"source":"skills/verification/bug-fix at 928b5f51a81b","tasksDir":"apps/skills-bench/tasks/bug-fix"},"tdd":{"source":"skills/verification/tdd at 928b5f51a81b","tasksDir":"apps/skills-bench/tasks/tdd"}},
  "tasks": [{"skill":"tdd","task":"booking-cancel","difficulty":"complex","status":"done","runsPlanned":6,"runsMade":6,"hardStopMicros":1800000},{"skill":"bug-fix","task":"checkout-night-charged","difficulty":"complex","status":"done","runsPlanned":6,"runsMade":6,"hardStopMicros":1800000},{"skill":"tdd","task":"discount-codes","difficulty":"medium","status":"done","runsPlanned":6,"runsMade":6,"hardStopMicros":700000},{"skill":"tdd","task":"duration-parse","difficulty":"simple","status":"done","runsPlanned":6,"runsMade":6,"hardStopMicros":300000},{"skill":"tdd","task":"version-ranges","difficulty":"medium","status":"done","runsPlanned":6,"runsMade":6,"hardStopMicros":700000},{"skill":"bug-fix","task":"region-price-cache","difficulty":"medium","status":"done","runsPlanned":6,"runsMade":6,"hardStopMicros":700000},{"skill":"bug-fix","task":"tax-cent-off","difficulty":"medium","status":"done","runsPlanned":6,"runsMade":6,"hardStopMicros":700000},{"skill":"tdd","task":"page-slice","difficulty":"simple","status":"done","runsPlanned":6,"runsMade":6,"hardStopMicros":306716},{"skill":"bug-fix","task":"last-page-missing","difficulty":"simple","status":"done","runsPlanned":6,"runsMade":6,"hardStopMicros":306716},{"skill":"bug-fix","task":"month-end-renewal","difficulty":"simple","status":"done","runsPlanned":6,"runsMade":6,"hardStopMicros":306716}]
};
