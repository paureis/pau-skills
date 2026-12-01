// Skills Bench app UI: the plug-ins, as pure views. The Settings list (title, version, description, problem, the on
// and off switch, and the fields of a plug-in that is on) and the Results panels (title, text and one export button
// per scope). API data in (GET /api/plugins), an HTML string out, every value escaped, no DOM use. plugins.js wires them.
(function (U) {
  'use strict';
  var V = U.views = U.views || {};
  var e = U.esc;

  /** The id of a setting's field: plug-in names hold no capital and setting ids no -, so it is unique. */
  V.pluginField = function (name, id) { return 'plugin-' + name + '-' + id; };

  function fields(p) {
    if (!p.enabled || !p.settings.length) return '';
    return '<div class="plugin-fields">' + p.settings.map(function (s) {
      var id = V.pluginField(p.name, s.id);
      return '<div class="field"><label for="' + e(id) + '">' + e(s.label) + '</label>' +
        '<input type="text" id="' + e(id) + '" value="' + e(s.value || '') + '" spellcheck="false" autocomplete="off" aria-describedby="' + e(id) + '-help">' +
        '<p class="muted" id="' + e(id) + '-help">' + e(s.help || (s.type === 'folder' ? 'An absolute folder path.' : '')) + ' Empty clears it.</p></div>';
    }).join('') + '<p class="row-btns"><button type="button" class="btn" data-plugin-save="' + e(p.name) + '">Save</button></p></div>';
  }

  /** Settings: one box per plug-in in the order the API gives (name order). */
  V.pluginSettings = function (list) {
    return '<ul class="plugin-list">' + list.map(function (p) {
      var broken = p.title === null;
      var name = broken ? p.name : p.title;
      return '<li class="box plugin"><div class="plugin-head"><h3>' + e(name) + (p.version ? ' <span class="muted mono">' + e(p.version) + '</span>' : '') + '</h3>' +
        '<button type="button" class="switch" data-plugin-toggle="' + e(p.name) + '" aria-pressed="' + (p.enabled ? 'true' : 'false') + '" aria-label="' + e(name) + '"' + (broken ? ' disabled' : '') + '>' +
        '<span class="knob" aria-hidden="true"></span><span>' + (p.enabled ? 'On' : 'Off') + '</span></button></div>' +
        '<p class="muted mono">' + e(p.name) + '</p>' +
        (p.description ? '<p>' + e(p.description) + '</p>' : '') +
        (p.problem ? '<p class="error">' + e(p.problem) + '</p>' : '') + fields(p) + '</li>';
    }).join('') + '</ul>';
  };

  /** Results: the panel of each plug-in given (on and loaded), with its export buttons, then the answer line. */
  V.pluginPanels = function (list, note) {
    return list.map(function (p) {
      var x = p.export;
      var button = function (scope, what) {
        return x && x.scopes.indexOf(scope) >= 0 ? '<button type="button" class="btn small" data-plugin-export="' + e(p.name) + '" data-scope="' + scope + '">' + e(x.label + ': ' + what) + '</button> ' : '';
      };
      return '<div class="plugin-panel box"><h2>' + e(p.panel ? p.panel.title : p.title) + '</h2>' +
        (p.panel && p.panel.text ? '<p class="muted">' + e(p.panel.text) + '</p>' : '') +
        '<p class="row-btns">' + button('task', 'this task') + button('experiment', 'the whole experiment') + '</p></div>';
    }).join('') + '<p class="muted" id="plugin-panel-note" role="status" aria-live="polite">' + e(note) + '</p>';
  };
})(window.Bench = window.Bench || {});
