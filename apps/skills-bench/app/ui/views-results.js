// Skills Bench app UI: the Results screen of one task of one skill in one experiment (Output, Changes, Files,
// Preview) and the inspector with that one skill's error bars, as pure views: API data in, an HTML string out, every
// value escaped, no DOM use. Each figure holds one skill on its own axis; arms are told apart by their text labels.
(function (U) {
  'use strict';
  var V = U.views = U.views || {};
  var e = U.esc;
  var ARMS = ['with', 'without'];
  var armLabel = V.armLabel = function (arm, skill) { return arm === 'with' ? 'With ' + skill : 'Without the skill'; };
  var yesNo = function (b) { return b ? 'yes' : 'no'; };

  /** One error bar of one skill as SVG on that skill's own axis. No style attribute: classes only (the CSP). */
  V.errorBar = function (w, axis, label, skill) {
    var W = 300;
    var b = U.bar(w, axis, W);
    var r = function (x) { return Math.round(x * 100) / 100; };
    var s = '<svg class="bar" viewBox="0 0 ' + W + ' 18" role="img" data-skill="' + e(skill) + '" data-axis-max="' + axis.max + '" aria-label="' + e(label) + '">' +
      '<line class="axis" x1="0" x2="' + W + '" y1="9" y2="9"></line><line class="zero" x1="' + r(b.x0) + '" x2="' + r(b.x0) + '" y1="1" y2="17"></line>';
    if (b.hasInterval && !b.noSpread) {
      s += '<line class="ci" x1="' + r(b.xlo) + '" x2="' + r(b.xhi) + '" y1="9" y2="9"></line><line class="ci" x1="' + r(b.xlo) + '" x2="' + r(b.xlo) + '" y1="5" y2="13"></line>' +
        '<line class="ci" x1="' + r(b.xhi) + '" x2="' + r(b.xhi) + '" y1="5" y2="13"></line>';
    }
    if (b.xp !== null) s += '<rect class="pt' + (b.hasInterval ? '' : ' none') + '" x="' + r(b.xp - 4) + '" y="5" width="8" height="8"></rect>';
    return s + '</svg>';
  };
  function figRow(label, w, axis, cls, skill) {
    var text = U.intervalText(U.pointOf(w), w) + (w.df !== null && w.df !== undefined ? ', df ' + U.num(w.df, 2) : '');
    return '<div class="fig-row ' + (cls || '') + '"><div class="lbl"><span>' + e(label) + '</span></div>' + V.errorBar(w, axis, label + ': ' + text, skill) +
      '<div class="txt">' + e(text) + '</div></div>';
  }

  /** The flags of one skill as they occur, as text. */
  V.flagsOf = function (k) {
    var out = [];
    var add = function (where, flag) { if (flag) out.push(where + ': ' + flag); };
    k.tasks.forEach(function (t) { add(t.task + ' score', t.score.flag); add(t.task + ' pass rate', t.pass.flag); });
    add('all tasks score', k.paired.score.flag);
    Object.keys(k.byDifficulty).forEach(function (d) { add(d + ' score', k.byDifficulty[d].score.flag); });
    if (k.startRate) add('start rate', k.startRate.flag);
    return out;
  };

  /** The inspector: one skill's error bars on its own axis, the current task's pass rate, by difficulty, start rate, flags. o: { skill, task, k }. */
  V.inspector = function (o) {
    var k = o.k;
    var axis = U.axisFor(k.tasks.map(function (t) { return t.score; }).concat([k.paired.score]));
    var h = ['<h2>With minus without: <code>' + e(o.skill) + '</code></h2>',
      '<p class="muted">Score, 95% intervals, this skill only, on its own axis from ' + e(U.num(axis.min, 2)) + ' to ' + e(U.num(axis.max, 2)) + '. Above 0: the runs with the skill scored higher.</p>'];
    k.tasks.forEach(function (t) { h.push(figRow(t.task + ' (Welch)', t.score, axis, t.task === o.task ? 'current' : '', o.skill)); });
    h.push(figRow('all ' + k.paired.score.k + ' tasks (paired t)', k.paired.score, axis, 'total', o.skill));
    var cur = null;
    k.tasks.forEach(function (t) { if (t.task === o.task) cur = t; });
    if (cur) h.push('<h3>Pass rate, <code>' + e(cur.task) + '</code> (Newcombe)</h3><p class="mono">' + e(U.intervalText(cur.pass.diff, cur.pass)) + '</p>');
    h.push('<h3>By difficulty</h3><dl class="kv">');
    Object.keys(k.byDifficulty).forEach(function (d) {
      var p = k.byDifficulty[d].score;
      h.push('<dt>' + e(d) + ' (k ' + e(p.k) + ')</dt><dd>' + e(p.welch ? U.intervalText(p.welch.diff, p.welch) + ' (Welch, one task)' : U.intervalText(p.mean, p)) + '</dd>');
    });
    h.push('</dl>');
    var r = k.startRate;
    if (r) h.push('<h3>Start rate</h3><p class="mono">' + e(r.started + ' of ' + r.runs + ' with runs started the skill (' + U.num(r.rate) + ')') + '</p>');
    var flags = V.flagsOf(k);
    h.push('<h3>Flags</h3>' + (flags.length ? '<ul class="flags">' + flags.map(function (f) { return '<li>' + e(f) + '</li>'; }).join('') + '</ul>' : '<p class="muted">None.</p>'));
    return h.join('');
  };

  /** The line under the Results heading. o: { experiment, kind, skill, task, info, adapter }. */
  V.resultsSub = function (o) {
    var i = o.info;
    return '<span class="mono">' + e(o.experiment) + ' / ' + e(o.skill) + ' / ' + e(o.task) + '</span>' + (o.kind === 'pilot' ? ', a pilot round' : '') +
      (o.adapter ? '. Adapter ' + e(o.adapter) : '') + (i ? '. ' + e(i.difficulty) + '. ' + e(i.summary) : '');
  };

  function checks(r) {
    var g = r.grade;
    if (!g) return '<p class="mono">No grade: ' + e(r.gradeError) + '</p>';
    return '<ul class="checks">' + g.checks.map(function (c) {
      return '<li><span class="' + (c.pass ? 'ok' : 'no') + '">' + (c.pass ? 'pass' : 'fail') + '</span><span>' + e(c.name) + (c.required ? ' (required)' : '') + ': ' + e(c.detail) + '</span></li>';
    }).join('') + '</ul>';
  }
  /** One run's facts as a definition list: money with six decimals. */
  V.runFacts = function (r) {
    var g = r.grade;
    var rows = [['grade', g ? (g.pass ? 'pass' : 'fail') + ', score ' + U.num(g.score) + ', outcome ' + U.num(g.outcomeScore) : 'none'],
      ['finished', yesNo(r.finished) + (r.aborted ? ', aborted' : '') + (r.timedOut ? ', timed out' : '')], ['seconds', r.seconds],
      ['cost', U.dollars(r.costMicros)], ['charged', U.dollars(r.chargedMicros)], ['hard stop', U.dollars(r.hardStopMicros)],
      ['turns, tool calls', r.turns + ', ' + r.toolCalls], ['denials', r.denials], ['skill started', yesNo(r.skillStarted)],
      ['adapter', r.adapter || 'not recorded'], ['model', r.model], ['model reported', r.modelReported]];
    return '<dl class="kv">' + rows.map(function (x) { return '<dt>' + e(x[0]) + '</dt><dd>' + e(x[1]) + '</dd>'; }).join('') + '</dl>';
  };
  /** One run: its facts, its grade checks and its final text in a pre. */
  V.runBlock = function (r, kind) {
    var text = kind === 'pilot' ? '<p class="muted">The pilot kept no output of its runs.</p>'
      : r.finalText === null || r.finalText === undefined ? '<p class="muted">This run has no final text.</p>'
        : '<pre class="final">' + e(r.finalText) + '</pre>' + (r.truncated ? '<p class="muted">Cut at 20,000 characters.</p>' : '');
    return '<div class="run-block"><h3>Run ' + e(r.n) + '</h3>' + V.runFacts(r) + checks(r) + '<h4>Final text</h4>' + text + '</div>';
  };
  function armCol(o, arm) {
    var a = o.t ? o.t.arms[arm] : null;
    var runs = o.runs.filter(function (r) { return r.arm === arm; });
    var sum = a ? 'graded ' + a.graded + ' of ' + a.runs + ', pass rate ' + U.num(a.passRate) + ', mean score ' + U.num(a.meanScore) + ', mean outcome ' +
      U.num(a.meanOutcomeScore) + ', charged ' + U.dollars(a.chargedMicros) + ', mean cost ' + U.dollars(a.costMeanMicros) : 'no summary for this arm';
    return '<section class="box arm-col arm-' + arm + '" aria-label="' + e(armLabel(arm, o.skill)) + '"><h2 class="arm-label">' + e(armLabel(arm, o.skill)) + '</h2>' +
      '<p class="mono">' + e(sum) + '</p>' + (runs.length ? runs.map(function (r) { return V.runBlock(r, o.kind); }).join('') : '<p class="muted">No run.</p>') + '</section>';
  }

  /** Output: with and without side by side. o: { experiment, kind, notes, skill, task, t, runs, info }. */
  V.output = function (o) {
    var h = [];
    if (o.kind === 'pilot') h.push('<p class="note">The pilot kept no output, diffs or files of its runs: each run shows its measured facts and checks only.</p>');
    if (o.info && o.info.prompt) h.push('<details class="prompt"><summary>The prompt every run got</summary><pre>' + e(o.info.prompt) + '</pre></details>');
    h.push('<div class="grid2">' + armCol(o, 'with') + armCol(o, 'without') + '</div>');
    return h.join('');
  };

  /** A picker of one run of the task: arm and n, as a labelled select. */
  V.runChoice = function (runs, pick, skill, id) {
    var opts = [];
    ARMS.forEach(function (arm) {
      runs.filter(function (r) { return r.arm === arm; }).forEach(function (r) {
        var v = arm + '/' + r.n;
        opts.push('<option value="' + e(v) + '"' + (pick === v ? ' selected' : '') + '>' + e(armLabel(arm, skill) + ', run ' + r.n) + '</option>');
      });
    });
    return '<p class="pick-run"><label for="' + e(id) + '">Run</label><select id="' + e(id) + '" data-pick-run>' + opts.join('') + '</select></p>';
  };

  /** A unified diff as escaped lines in spans with the classes d-add, d-del, d-hunk, d-head and d-same. */
  V.diffHtml = function (text) {
    var lines = String(text).split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    return '<pre class="diff">' + lines.map(function (l) { return '<span class="d-' + U.diffKind(l) + '">' + e(l) + '</span>'; }).join('\n') + '</pre>';
  };

  /** Changes. o: { kind, skill, runs, pick, diff: { text, truncated } | null, error }. */
  V.changes = function (o) {
    if (o.kind === 'pilot') return '<p class="note">The pilot kept no diffs of its runs, so there is no change to show.</p>';
    if (!o.runs.length) return '<p class="muted">This task has no run.</p>';
    var h = [V.runChoice(o.runs, o.pick, o.skill, 'pick-changes')];
    if (o.error) h.push('<p class="muted">' + e(o.error) + '</p>');
    else if (!o.diff) h.push('<p class="muted">Loading the diff.</p>');
    else h.push(V.diffHtml(o.diff.text) + (o.diff.truncated ? '<p class="muted">Cut at 1 MB.</p>' : ''));
    return h.join('');
  };

  /** Files. o: { kind, skill, runs, pick, files: [path] | null, file: { path, text, truncated } | null, error }. */
  V.files = function (o) {
    if (o.kind === 'pilot') return '<p class="note">The pilot kept no files of its runs, so there is no file to show.</p>';
    if (!o.runs.length) return '<p class="muted">This task has no run.</p>';
    var h = [V.runChoice(o.runs, o.pick, o.skill, 'pick-files')];
    if (o.error) h.push('<p class="muted">' + e(o.error) + '</p>');
    else if (!o.files) h.push('<p class="muted">Loading the files.</p>');
    else if (!o.files.length) h.push('<p class="muted">This run kept no file.</p>');
    else {
      h.push('<div class="grid-files"><ul class="files">' + o.files.map(function (f) {
        var cur = o.file && o.file.path === f;
        return '<li><button type="button" class="linkish mono" data-file="' + e(f) + '" aria-pressed="' + cur + '">' + e(f) + '</button></li>';
      }).join('') + '</ul><div>');
      if (o.file) h.push('<h3><code>' + e(o.file.path) + '</code></h3><pre class="file">' + e(o.file.text) + '</pre>' + (o.file.truncated ? '<p class="muted">Cut at 1 MB.</p>' : ''));
      else h.push('<p class="muted">Pick a file to read it.</p>');
      h.push('</div></div>');
    }
    return h.join('');
  };

  /** Preview: the share report of this task, by src in a sandboxed frame (a srcdoc frame would take the page's CSP). */
  V.preview = function (src) {
    return '<p class="muted">The share report of this task, as Share downloads it.</p><iframe class="preview-frame" sandbox title="Preview of the share report" src="' + e(src) + '"></iframe>';
  };
})(window.Bench = window.Bench || {});
