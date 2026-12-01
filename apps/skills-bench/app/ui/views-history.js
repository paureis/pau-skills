// Skills Bench app UI: History (every experiment newest first, one experiment's runs in one table per skill, one run's
// detail), the side chat's messages, the rail's experiments and the status bar, as pure views: API data in, an HTML
// string out, every value escaped, no DOM use. Skills in code-unit order; experiments by start time, never by a result.
(function (U) {
  'use strict';
  var V = U.views = U.views || {};
  var e = U.esc;
  var kindText = V.kindText = function (kind) { return kind === 'pilot' ? 'pilot round' : 'engine experiment'; };

  /** A word for a POSIX shell: in single quotes, each single quote inside written as '\''. */
  var shellWord = function (s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; };
  /** The engine's own resume command for a stopped engine experiment, as text, its folder quoted for the shell. */
  V.resumeCommand = function (runsDir, id) {
    return 'node apps/skills-bench/engine.mjs run --resume ' + shellWord(runsDir + '/' + id) + ' --max-usd <x>';
  };

  /** One experiment of GET /api/experiments as a definition list. */
  function facts(x, runsDir) {
    var rows = [['kind', kindText(x.kind)], ['started', x.startedAt || 'n/a'], ['model', x.model || 'n/a'], ['adapter', x.adapter || 'not recorded'], ['auth', x.auth || 'n/a'],
      ['isolation', x.isolation || 'not recorded'], ['spent of cap', U.dollars(x.spentMicros) + ' of ' + U.dollars(x.capMicros)],
      ['runs', x.runs === null ? 'n/a' : x.runs], ['skills', (x.skills || []).join(', ') || 'none']];
    if (x.running) rows.push(['state', 'running now']);
    var h = '<dl class="kv">' + rows.map(function (r) { return '<dt>' + e(r[0]) + '</dt><dd>' + e(r[1]) + '</dd>'; }).join('') + '</dl>';
    if (x.readError) h += '<p class="error">Cannot be read: ' + e(x.readError) + '</p>';
    if (x.problems && x.problems.length) h += '<ul class="problems">' + x.problems.map(function (p) { return '<li class="mono">' + e(p) + '</li>'; }).join('') + '</ul>';
    if (x.stopped && x.kind === 'engine') {
      h += '<p>Stopped. To go on, run the engine with a cap for the rest:</p><pre class="cmd">' + e(V.resumeCommand(runsDir, x.id)) + '</pre>';
    }
    return h;
  }

  /** History: every experiment, newest first, as the API lists them. */
  V.historyList = function (list, runsDir) {
    if (!list.length) return '<p>No experiment yet. Start one from <a href="#/run">Run</a>.</p>';
    return '<ul class="experiments">' + list.map(function (x) {
      return '<li class="box"><h2><a class="mono" href="' + e(U.link('history', x.id)) + '">' + e(x.id) + '</a> <span class="muted">' + e(kindText(x.kind)) + '</span></h2>' +
        facts(x, runsDir) + (x.readError ? '' : '<p><a class="btn small" href="' + e(U.link('share', x.id)) + '">Share</a></p>') + '</li>';
    }).join('') + '</ul>';
  };

  var runPath = function (id, r) { return U.link('history', id, 'run', r.skill, r.task, r.arm, String(r.n)); };

  /**
   * One experiment: its facts, its notes, then one table per skill in code-unit order, listing its runs.
   * o: { entry (from the list), detail (GET /api/experiments/<id>), runs: { "<skill>/<task>": [run] }, runsDir }.
   */
  V.experimentRuns = function (o) {
    var d = o.detail;
    var x = o.entry || { id: d.id, kind: d.kind, stopped: d.stopped };
    var h = ['<div class="box"><h2 class="mono">' + e(d.id) + '</h2>' + facts(x, o.runsDir)];
    if (d.notes && d.notes.length) h.push('<ul class="notes">' + d.notes.map(function (n) { return '<li>' + e(n) + '</li>'; }).join('') + '</ul>');
    h.push('<p><a class="btn small" href="' + e(U.link('share', d.id)) + '">Share this experiment</a></p></div>');
    U.byName(Object.keys(d.summary.skills)).forEach(function (s) {
      var k = d.summary.skills[s];
      h.push('<table class="runs-table"><caption><code>' + e(s) + '</code></caption><thead><tr><th scope="col">Task</th><th scope="col">Arm</th>' +
        '<th scope="col" class="num">n</th><th scope="col">Grade</th><th scope="col" class="num">Charged</th><th scope="col" class="num">Seconds</th><th scope="col"><span class="vh">Open</span></th></tr></thead><tbody>');
      var any = false;
      k.tasks.forEach(function (t) {
        (o.runs[s + '/' + t.task] || []).forEach(function (r) {
          any = true;
          var g = r.grade;
          h.push('<tr><td class="mono">' + e(r.task) + '</td><td>' + e(V.armLabel(r.arm, s)) + '</td><td class="num">' + e(r.n) + '</td><td class="mono">' +
            e(g ? (g.pass ? 'pass ' : 'fail ') + U.num(g.score) : 'no grade') + (r.aborted ? ', aborted' : '') + '</td><td class="num">' + e(U.dollars(r.chargedMicros)) +
            '</td><td class="num">' + e(r.seconds) + '</td><td><a href="' + e(runPath(d.id, r)) + '">Open run</a></td></tr>');
        });
      });
      if (!any) h.push('<tr><td colspan="7" class="muted">No run recorded.</td></tr>');
      h.push('</tbody></table>');
    });
    return h.join('');
  };

  /** One run's detail, with links to its Results and its share report. o: { experiment, kind, run }. */
  V.runDetail = function (o) {
    var r = o.run;
    return '<div class="box run-detail"><h2 class="mono">' + e([o.experiment, r.skill, r.task, r.arm, r.n].join(' / ')) + '</h2>' +
      '<p>' + e(V.armLabel(r.arm, r.skill)) + ', run ' + e(r.n) + ' of task <code>' + e(r.task) + '</code>.</p>' + V.runBlock(r, o.kind) +
      '<p><a class="btn primary" href="' + e(U.link('results', o.experiment, r.skill, r.task)) + '">Open in Results</a> ' +
      '<a class="btn" href="' + e(U.link('share', o.experiment, r.skill, r.task, r.arm, String(r.n))) + '">Share this run</a></p></div>';
  };

  /**
   * The side chat's messages. Each: { question } from you, then { reply, costMicros, modelReported, finished }, or
   * { error }, or { waiting: true }.
   */
  V.chatLog = function (messages) {
    if (!messages.length) return '<p class="muted">No question yet.</p>';
    return messages.map(function (m) {
      if (m.question !== undefined) return '<div class="msg you"><p class="who">You</p><p class="pre">' + e(m.question) + '</p></div>';
      if (m.waiting) return '<div class="msg"><p class="who">Claude</p><p class="muted">Waiting for the reply.</p></div>';
      if (m.error !== undefined) return '<div class="msg error"><p class="who">Error</p><p>' + e(m.error) + '</p></div>';
      return '<div class="msg"><p class="who">Claude, model ' + e(m.modelReported || 'not reported') + ', cost ' + e(U.dollars(m.costMicros)) +
        (m.finished ? '' : ', did not finish') + '</p><p class="pre">' + e(m.reply) + '</p></div>';
    }).join('');
  };

  /** The rail's experiments, newest first; the current one opens to its skills and tasks. o: { list, current, detail, skill, task }. */
  V.railExperiments = function (o) {
    if (!o.list.length) return '<p class="muted">None yet.</p>';
    return '<ul class="tree">' + o.list.map(function (x) {
      var cur = x.id === o.current;
      var h = '<li><a href="' + e(U.link('history', x.id)) + '"' + (cur ? ' aria-current="true"' : '') + '>' + e(x.id) + (x.kind === 'pilot' ? ' (pilot)' : '') + (x.running ? ' (running)' : '') + '</a>';
      if (cur && o.detail && o.detail.id === x.id) {
        h += '<ul>' + U.byName(Object.keys(o.detail.summary.skills)).map(function (s) {
          return '<li><span class="mono">' + e(s) + '</span><ul>' + o.detail.summary.skills[s].tasks.map(function (t) {
            var here = s === o.skill && t.task === o.task;
            return '<li><a href="' + e(U.link('results', x.id, s, t.task)) + '"' + (here ? ' aria-current="true"' : '') + '>' + e(t.task) + '</a></li>';
          }).join('') + '</ul></li>';
        }).join('') + '</ul>';
      }
      return h + '</li>';
    }).join('') + '</ul>';
  };

  /** The status bar. o: { session, settings, running }. */
  V.statusBar = function (o) {
    var s = o.session;
    var parts = ['runs ' + (s ? s.runsDir : 'n/a'), 'model ' + (o.settings.model || 'not set'), 'auth ' + o.settings.auth, 'jobs running ' + o.running];
    return parts.map(function (p) { return '<span>' + e(p) + '</span>'; }).join('');
  };
})(window.Bench = window.Bench || {});
