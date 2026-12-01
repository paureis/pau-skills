// Skills Bench app UI: the Skills screen, the Run form and the job lists, as pure views: API data in, an HTML string
// out, every value escaped, no DOM use. Skills come in name order by code unit and each row holds one skill; the Skills
// screen draws no figure at all, only text (owner answer 2, decision 39). The shell (shell.js) puts the strings in place.
(function (U) {
  'use strict';
  var V = U.views = U.views || {};
  var e = U.esc;

  /** One skill's own with minus without as text: the paired interval over its tasks, or "no result yet". */
  V.skillLast = function (k) {
    if (!k.last) return 'no result yet';
    return U.intervalText(U.pointOf(k.last.paired), k.last.paired);
  };
  V.startRateText = function (r) {
    if (!r) return 'n/a';
    return r.started + ' of ' + r.runs + ' (' + U.num(r.rate) + ')' + (r.flag ? ': ' + r.flag : '');
  };

  /** The adapter of a last result, as text. */
  var adapterText = function (a) { return a || 'not recorded'; };

  /** The skills table: one row per skill, in name order, text only. */
  V.skillsTable = function (skills, selected) {
    var byName = {};
    skills.forEach(function (k) { byName[k.name] = k; });
    var h = ['<table class="skills-table"><caption class="vh">Skills, one row per skill</caption>',
      '<thead><tr><th scope="col">Skill</th><th scope="col">Source</th><th scope="col" class="num">Tasks</th><th scope="col">With minus without (paired, 95%)</th>',
      '<th scope="col">From</th><th scope="col">Adapter</th><th scope="col">Start rate</th><th scope="col"><span class="vh">Action</span></th></tr></thead><tbody>'];
    U.byName(Object.keys(byName)).forEach(function (name) {
      var k = byName[name];
      var cur = name === selected;
      h.push('<tr' + (cur ? ' class="sel"' : '') + '><td><a class="mono" href="' + e(U.link('skills', name)) + '"' + (cur ? ' aria-current="true"' : '') + '>' + e(name) + '</a></td>' +
        '<td class="mono muted wrap">' + e(k.source) + '</td><td class="num">' + k.tasks.length + '</td>' +
        '<td class="mono">' + e(V.skillLast(k)) + '</td>' +
        '<td class="mono">' + (k.last ? '<a href="' + e(U.link('history', k.last.experiment)) + '">' + e(k.last.experiment) + '</a>' : '<span class="muted">none</span>') + '</td>' +
        '<td class="mono">' + e(k.last ? adapterText(k.last.adapter) : 'n/a') + '</td>' +
        '<td class="mono">' + e(k.last ? V.startRateText(k.last.startRate) : 'n/a') + '</td>' +
        '<td><a class="btn primary" href="' + e(U.link('run', name)) + '">Run</a></td></tr>');
    });
    h.push('</tbody></table>');
    return h.join('');
  };

  /** The tasks of one skill with their last results, as text. Their adapter is the skill's last one: one experiment. */
  V.skillTasks = function (k) {
    if (!k) return '';
    var h = ['<h2 class="sub">Tasks of <code>' + e(k.name) + '</code>, last results</h2>',
      '<table class="tasks-table"><thead><tr><th scope="col">Task</th><th scope="col">Difficulty</th><th scope="col" class="num">Price a run</th>',
      '<th scope="col">Experiment</th><th scope="col">Adapter</th><th scope="col" class="num">With, mean score</th><th scope="col" class="num">Without, mean score</th>',
      '<th scope="col">Score (Welch)</th><th scope="col">Pass rate (Newcombe)</th></tr></thead><tbody>'];
    k.tasks.forEach(function (t) {
      var l = t.last;
      h.push('<tr><td><code>' + e(t.id) + '</code><p class="muted">' + e(t.summary) + '</p></td><td>' + e(t.difficulty) + '</td><td class="num">' + e(U.usd(t.priceMicros)) + '</td>' +
        (l ? '<td class="mono"><a href="' + e(U.link('results', l.experiment, k.name, t.id)) + '">' + e(l.experiment) + '</a></td><td class="mono">' + e(adapterText(k.last && k.last.adapter)) +
          '</td><td class="num">' + e(U.num(l.withMeanScore)) +
          '</td><td class="num">' + e(U.num(l.withoutMeanScore)) + '</td><td class="mono">' + e(U.intervalText(l.score.diff, l.score)) + '</td><td class="mono">' + e(U.intervalText(l.pass.diff, l.pass)) + '</td>'
          : '<td colspan="6" class="muted">no result yet</td>') + '</tr>');
    });
    h.push('</tbody></table>');
    return h.join('');
  };

  /** The Skills screen: the table, the selected skill's tasks, and the registry's problems as text. */
  V.skillsScreen = function (data, selected) {
    var sel = null;
    data.skills.forEach(function (k) { if (k.name === selected) sel = k; });
    var h = [data.skills.length ? V.skillsTable(data.skills, selected) : '<p>The registry lists no skill.</p>'];
    if (data.problems && data.problems.length) h.push('<h2 class="sub">Registry problems</h2><ul>' + data.problems.map(function (p) { return '<li class="mono">' + e(p) + '</li>'; }).join('') + '</ul>');
    h.push(sel ? V.skillTasks(sel) : '<p class="muted">Pick a skill to see its tasks.</p>');
    return h.join('');
  };

  /** Run with no skill: links to each skill's Run form, in name order. */
  V.runChooser = function (skills) {
    var names = U.byName(skills.map(function (k) { return k.name; }));
    if (!names.length) return '<p>The registry lists no skill.</p>';
    return '<p>Pick the skill to run.</p><ul class="pick">' + names.map(function (n) { return '<li><a class="mono" href="' + e(U.link('run', n)) + '">' + e(n) + '</a></li>'; }).join('') + '</ul>';
  };

  /** The Run form of one skill. o: { skill, skills, capUsd, model, auth, nMin, nMax }. */
  V.runForm = function (o) {
    var k = o.skill;
    var names = U.byName(o.skills.map(function (x) { return x.name; }));
    var h = ['<p class="mono skill-pick"><span class="muted">Skill:</span> ' + names.map(function (n) {
      return n === k.name ? '<span aria-current="true" class="cur">' + e(n) + '</span>' : '<a href="' + e(U.link('run', n)) + '">' + e(n) + '</a>';
    }).join(' <span class="muted" aria-hidden="true">|</span> ') + '</p>',
    '<form class="box" id="run-form" novalidate><div class="form-grid"><fieldset><legend>Tasks of ' + e(k.name) + '</legend>'];
    k.tasks.forEach(function (t, i) {
      h.push('<div class="check"><input type="checkbox" name="task" id="rt-' + i + '" value="' + e(t.id) + '" checked><label for="rt-' + i + '">' + e(t.id) +
        ' <span class="muted">' + e(t.difficulty) + ', ' + e(U.usd(t.priceMicros)) + ' a run</span></label></div>');
    });
    if (!k.tasks.length) h.push('<p class="muted">This skill has no task.</p>');
    h.push('</fieldset><div>',
      '<label for="run-n">Runs per task, each arm (' + o.nMin + ' to ' + o.nMax + ')</label><input type="number" id="run-n" name="n" min="' + o.nMin + '" max="' + o.nMax + '" step="1" value="' + o.nMin + '">',
      '<label for="run-cap" class="gap">Cost cap, US dollars</label><input type="text" id="run-cap" name="cap" inputmode="decimal" spellcheck="false" value="' + e(o.capUsd) + '">',
      '<p class="muted">Model <code>' + e(o.model || 'not set') + '</code>, auth ' + e(o.auth === 'api-key' ? 'API key' : 'Claude login') + '. <a href="#/settings">Settings</a></p>',
      '<p data-estimate aria-live="polite" class="mono">Working out the estimate.</p>',
      '<button type="submit" class="btn primary" data-start disabled>Start</button></div></div></form>');
    return h.join('');
  };

  /** The estimate line of a plan from POST /api/plan, as text. */
  V.planLine = function (p) {
    if (p.refused) return 'Refused: ' + p.refused + '.';
    return p.runs + ' runs in ' + p.pairs + ' pairs, estimate ' + U.usd(p.estimateMicros) + ', cap ' + U.usd(p.capMicros) + '.';
  };

  /** A job as one line of text. */
  V.jobText = function (j) {
    return j.id.slice(0, 8) + ' ' + j.skill + ' n ' + j.n + ', ' + j.status + (j.exit !== null && j.exit !== undefined ? ' (exit ' + j.exit + ')' : '') +
      (j.experimentId ? ', experiment ' + j.experimentId : '') + ', ' + j.lines + ' lines';
  };
  var resultsOf = function (j) { return j.experimentId ? U.link('results', j.experimentId, j.skill, j.tasks[0]) : null; };

  /** The background popover: every job of this app, with Open (the terminal) and Results when it has an experiment. */
  V.jobsPopover = function (jobs) {
    if (!jobs.length) return '<p class="muted">No job yet.</p>';
    return '<h2 class="sub">Jobs</h2><ul>' + jobs.map(function (j) {
      var r = resultsOf(j);
      return '<li><p class="mono">' + e(V.jobText(j)) + '</p><button type="button" class="btn small" data-open-job="' + e(j.id) + '">Open</button>' +
        (r ? ' <a class="btn small primary" href="' + e(r) + '" data-close-pop>Results</a>' : '') + '</li>';
    }).join('') + '</ul>';
  };

  /** The rail's runs: each job of this app as a button that shows it in the terminal. */
  V.railJobs = function (jobs) {
    if (!jobs.length) return '<li class="muted">No job started yet.</li>';
    return jobs.map(function (j) {
      return '<li><button type="button" class="linkish mono" data-open-job="' + e(j.id) + '">' + e(j.id.slice(0, 8) + ' ' + j.skill + ' ' + j.status) + '</button></li>';
    }).join('');
  };
})(window.Bench = window.Bench || {});
