// Skills Bench design prototypes: behaviour that every direction wires to its own markup through data attributes.
// The Run form (tasks, runs per task, cost cap, the estimate and the refusal), the Settings form, the Share dialog,
// and diff lines. The markup and its look stay in each direction.
(function (U) {
  'use strict';

  /** The plan of a Run form: data-skill on the form, checkboxes name="task", name="n" and name="cap". */
  U.planFromForm = function (form) {
    var tasks = Array.prototype.slice.call(form.querySelectorAll('input[name="task"]:checked')).map(function (i) { return i.value; });
    var n = Math.max(1, Math.min(3, parseInt(form.elements.n.value, 10) || 1));
    return U.planRun({ skill: form.getAttribute('data-skill'), tasks: tasks, n: n, capMicros: U.parseUsdMicros(form.elements.cap.value), auth: U.settings().auth });
  };

  /** Fills the form's [data-estimate] line and enables its Start button only when the engine would start. */
  U.bindRunForm = function (form, onStart) {
    var out = form.querySelector('[data-estimate]');
    var start = form.querySelector('[data-start]');
    var update = function () {
      var p = U.planFromForm(form);
      var none = !p.tasks.length;
      out.textContent = none ? 'Pick at least one task.' : p.refused ? 'Refused: ' + p.refused + '.'
        : p.runs + ' runs in ' + p.pairs.length + ' pairs, estimate ' + U.usd(p.estimate) + ', cap ' + U.usd(p.capMicros) + '.';
      out.setAttribute('data-refused', String(none || !!p.refused));
      start.disabled = none || !!p.refused;
      return p;
    };
    form.addEventListener('input', update);
    form.addEventListener('change', update);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var p = update();
      if (!start.disabled) onStart(U.startRun(p));
    });
    update();
  };

  /**
   * Settings: a [data-setting="auth"] toggle (pressed means API key) that shows [data-key-field], a name="model"
   * field and a name="cap" field. The API key field is never saved or filled.
   */
  U.bindSettings = function (root) {
    var s = U.settings();
    var toggle = root.querySelector('[data-setting="auth"]');
    var keyField = root.querySelector('[data-key-field]');
    var model = root.querySelector('[name="model"]');
    var cap = root.querySelector('[name="cap"]');
    var capOut = root.querySelector('[data-cap-out]');
    var show = function () {
      var api = U.settings().auth === 'api-key';
      toggle.setAttribute('aria-pressed', String(api));
      root.querySelectorAll('[data-auth-label]').forEach(function (el) { el.textContent = api ? 'API key' : 'Claude login'; });
      keyField.hidden = !api;
      var micros = U.parseUsdMicros(cap.value);
      capOut.textContent = micros === null ? 'US dollars with at most 6 decimals, such as 15 or 0.35.' : U.dollars(micros) + ' (' + U.groups(micros) + ' micro-dollars)';
      cap.setAttribute('aria-invalid', String(micros === null));
    };
    model.value = s.model;
    cap.value = s.capUsd;
    toggle.addEventListener('click', function () { U.saveSettings({ auth: U.settings().auth === 'api-key' ? 'login' : 'api-key' }); show(); });
    model.addEventListener('input', function () { U.saveSettings({ model: model.value.trim().slice(0, 200) }); });
    cap.addEventListener('input', function () { if (U.parseUsdMicros(cap.value) !== null) U.saveSettings({ capUsd: cap.value.trim() }); show(); });
    show();
  };

  /** Opens a <dialog> with an iframe (the report preview) and a [data-share-download] button for the scope. */
  U.openShare = function (dialog, scope, onClose) {
    var frame = dialog.querySelector('iframe');
    var html = U.buildReport(scope);
    frame.srcdoc = html;
    var name = dialog.querySelector('[data-share-name]');
    if (name) name.textContent = U.reportName(scope);
    var dl = dialog.querySelector('[data-share-download]');
    dl.onclick = function () { U.download(U.reportName(scope), html); };
    dialog.querySelectorAll('[data-share-close]').forEach(function (b) { b.onclick = function () { dialog.close(); }; });
    dialog.onclose = function () { if (onClose) onClose(); };
    if (!dialog.open) { if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', ''); }
  };

  /** The kind of a unified diff line, for its class: head, hunk, add, del or same. */
  U.diffKind = function (line) {
    if (/^(---|\+\+\+) /.test(line)) return 'head';
    if (line.indexOf('@@') === 0) return 'hunk';
    if (line[0] === '+') return 'add';
    if (line[0] === '-') return 'del';
    return 'same';
  };
  /** A diff file as lines of escaped HTML in spans with class "d-<kind>". */
  U.diffHtml = function (file) {
    return file.lines.map(function (l) { return '<span class="d-' + U.diffKind(l) + '">' + U.esc(l) + '</span>'; }).join('\n');
  };
})(window.BenchUI = window.BenchUI || {});
