// Skills Bench design prototypes: reading window.BENCH (written by build-data.mjs) the same way in every direction.
// Skills come in name order by code unit, never in an order that depends on the results (decision 39), and every
// figure belongs to one skill. Also the fixed sample texts (the side chat reply), each marked as sample.
(function (U) {
  'use strict';
  var B = function () { return window.BENCH; };
  var byCodeUnit = function (a, b) { return a < b ? -1 : a > b ? 1 : 0; };
  U.byCodeUnit = byCodeUnit;
  U.ARMS = ['with', 'without'];
  U.DIFFICULTIES = ['simple', 'medium', 'complex'];

  U.experiment = function () { return B().summary.experiment; };
  U.meta = function () { return B().meta; };
  /** Skill names in name order (code units, as report.mjs sorts them). */
  U.skillNames = function () { return Object.keys(B().summary.skills).sort(byCodeUnit); };
  U.skill = function (name) { return Object.prototype.hasOwnProperty.call(B().summary.skills, name) ? B().summary.skills[name] : null; };
  /** A skill's tasks in the summary's order (the experiment's plan order, fixed before any result). */
  U.tasksOf = function (name) { var k = U.skill(name); return k ? k.tasks : []; };
  U.task = function (skill, task) {
    var list = U.tasksOf(skill);
    for (var i = 0; i < list.length; i++) if (list[i].task === task) return list[i];
    return null;
  };
  U.taskInfo = function (skill, task) { var t = B().tasks; var key = skill + '/' + task; return Object.prototype.hasOwnProperty.call(t, key) ? t[key] : null; };
  U.hardStopOf = function (skill, task) {
    var list = B().experiment.tasks;
    for (var i = 0; i < list.length; i++) if (list[i].skill === skill && list[i].task === task) return list[i].hardStopMicros;
    return null;
  };
  U.priceOf = function (difficulty) { return B().experiment.priceMicros[difficulty]; };
  /** The runs of one task and arm, in n order. */
  U.runsOf = function (skill, task, arm) {
    var all = B().runs[skill + '/' + task] || [];
    return all.filter(function (r) { return r.arm === arm; }).sort(function (a, b) { return a.n - b.n; });
  };
  U.runKey = function (r) { return [r.skill, r.task, r.arm, r.n].join('/'); };
  /** Every run, by skill name, then the plan order of tasks, then arm and n: never by result. */
  U.allRuns = function () {
    var out = [];
    U.skillNames().forEach(function (s) {
      U.tasksOf(s).forEach(function (t) { U.ARMS.forEach(function (a) { out = out.concat(U.runsOf(s, t.task, a)); }); });
    });
    return out;
  };
  U.runByKey = function (key) {
    var p = String(key).split('/');
    var list = U.runsOf(p[0], p[1], p[2]);
    for (var i = 0; i < list.length; i++) if (String(list[i].n) === p[3]) return list[i];
    return null;
  };
  U.diffOf = function (skill, task) { var d = B().diffs; var key = skill + '/' + task; return Object.prototype.hasOwnProperty.call(d, key) ? d[key] : null; };
  /** The task of a skill that has a sample diff, so a click path can open Changes with something in it. */
  U.taskWithDiff = function (skill) {
    var list = U.tasksOf(skill);
    for (var i = 0; i < list.length; i++) if (U.diffOf(skill, list[i].task)) return list[i].task;
    return list.length ? list[0].task : null;
  };

  /** The flags of one skill as they occur, as text: per task, per difficulty, the start rate. */
  U.flagsOf = function (name) {
    var k = U.skill(name);
    var out = [];
    var add = function (where, flag) { if (flag) out.push({ where: where, text: flag }); };
    k.tasks.forEach(function (t) {
      add(t.task + ' score', t.score.flag);
      add(t.task + ' pass rate', t.pass.flag);
    });
    add('all tasks score', k.paired.score.flag);
    U.DIFFICULTIES.forEach(function (d) { add(d + ' score', k.byDifficulty[d].score.flag); });
    add('start rate', k.startRate.flag);
    return out;
  };

  /** One skill's with minus without for its tasks, as one line: the paired mean over its tasks. */
  U.headline = function (name) {
    var p = U.skill(name).paired.score;
    return U.intervalText(p.mean, p);
  };

  /** The fixed sample reply of the side chat. Q48 asks Claude; this text never changes and is marked sample. */
  U.sampleChat = function (skill, task) {
    var t = U.task(skill, task);
    var w = t.arms['with'];
    var wo = t.arms.without;
    return {
      sample: true,
      label: 'sample reply: fixed text, no model was asked',
      question: 'What does the score difference for ' + task + ' say?',
      reply: 'With ' + skill + ' the mean score was ' + U.num(w.meanScore) + ' over ' + w.graded + ' graded runs, and ' +
        U.num(wo.meanScore) + ' over ' + wo.graded + ' without it. ' +
        (t.score.flag === 'no spread' ? 'Every run in both arms had the same score, so the Welch interval is the point itself (no spread). '
          : 'The Welch interval is ' + U.intervalText(t.score.diff, t.score) + ' on ' + U.num(t.score.df, 2) + ' df. ') +
        'With ' + w.graded + ' runs per arm the interval says little; the plan for a full round lists the runs per arm needed.',
    };
  };
})(window.BenchUI = window.BenchUI || {});
