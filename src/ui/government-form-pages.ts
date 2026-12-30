/**
 * Pop-out HTML pages for multi-monitor Government Form / Workpaper / Source sync.
 */
import { escapeHtml } from './brand.ts';
import { FORM_YEAR_CLIENT, renderIrsForm1040Html } from './irs-form-1040-html.ts';
import { renderStylesheet } from './styles.ts';

const POPOUT_SCRIPT = `
(function () {
  ${FORM_YEAR_CLIENT}
  var view = document.body.getAttribute('data-view') || 'form';
  var channel = null;
  try { channel = new BroadcastChannel('sovereign-govform'); } catch (_) {}
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function money(cents) {
    if (cents === null || cents === undefined) return '—';
    var n = Number(cents);
    var neg = n < 0;
    var abs = Math.abs(n);
    var whole = String(Math.floor(abs / 100)).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ',');
    var frac = String(abs % 100);
    if (frac.length < 2) frac = '0' + frac;
    return (neg ? '-$' : '$') + whole + '.' + frac;
  }
  function fillForm(data) {
    var face = data.returnFace || {};
    document.querySelectorAll('.irs-sheet').forEach(function (sheet) {
      sheet.classList.toggle('gov-nopy', !data.showPyColumn || !(data.boxes || []).some(function (b) { return b.formId === '1040' && b.columns.pyCents != null; }));
    });
    gfApplyFormYear(face, data.boxes);
    var t = face.taxpayer || {};
    var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v || ''; };
    set('irs-first-name', t.firstName); set('irs-last-name', t.lastName); set('irs-ssn', t.ssn);
    set('irs-street', t.streetAddress); set('irs-city', t.city); set('irs-state', t.state); set('irs-zip', t.zip);
    document.querySelectorAll('.irs-amt[data-box]').forEach(function (el) {
      var box = (data.boxes || []).filter(function (b) { return b.boxId === el.getAttribute('data-box'); })[0];
      el.textContent = box ? (box.unsupported ? 'Unsupported' : money(box.columns.finalCents)) : '';
    });
    document.querySelectorAll('.irs-py[data-py]').forEach(function (el) {
      var box = (data.boxes || []).filter(function (b) { return b.boxId === el.getAttribute('data-py'); })[0];
      el.textContent = box && box.columns.pyCents != null ? money(box.columns.pyCents) : '';
    });
  }
  function paint(data, sel) {
    var root = document.getElementById('pop-root');
    if (!root || !data) return;
    if (view === 'form') {
      fillForm(data);
    } else if (view === 'workpaper') {
      var wp = (data.workpapers || []).filter(function (w) { return !sel.workpaperId || w.workpaperId === sel.workpaperId; })[0];
      if (!wp) { root.textContent = 'Open a workpaper from the Government Form.'; return; }
      var values = wp.totals;
      var amounts = [['Prior year', values.pyCents], ['Calculated', values.autoFlowCents], ['Override', values.overrideCents],
        ['Change', values.deltaCents], ['Final', values.finalCents]];
      root.innerHTML = '<h3>' + esc(wp.title) + '</h3><table><tbody>' + amounts.map(function (row) {
        return '<tr><th>' + row[0] + '</th><td class="num">' + esc(money(row[1])) + '</td></tr>';
      }).join('') + '</tbody></table>';
    } else {
      var src = (data.sources || []).filter(function (s) { return !sel.sourceId || s.sourceId === sel.sourceId; })[0];
      root.innerHTML = src ? ('<h3>' + esc(src.title) + '</h3>' + (src.fields || []).map(function (f) { return '<div>' + esc(f.label) + ': ' + esc(f.value) + '</div>'; }).join('')) : 'Open a source document.';
    }
  }
  var selected = {};
  fetch('/api/govform/workstation', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    .then(function (r) { return r.json(); })
    .then(function (data) { window.__gf = data; paint(data, selected); });
  if (channel) channel.onmessage = function (ev) {
    selected = ev.data || {};
    paint(window.__gf, selected);
  };
})();
`;

/** Render a pop-out Government Form / Workpaper / Source window. */
export function renderGovernmentFormPopoutHtml(view: string): string {
  const safeView = view === 'workpaper' || view === 'source' ? view : 'form';
  const title = safeView === 'workpaper' ? 'Glass-Box Workpaper' : safeView === 'source' ? 'Source Document' : 'Government Form';
  const body = safeView === 'form'
    ? `<div id="pop-root" class="gov-desk">${renderIrsForm1040Html()}</div>`
    : '<div id="pop-root" class="gov-form-paper">Loading…</div>';
  return [
    '<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="utf-8" />',
    `<title>${escapeHtml(title)} — Sovereign Tax Prep</title>`,
    `<style>${renderStylesheet()}</style></head>`,
    `<body data-view="${escapeHtml(safeView)}"><div class="shell"><h2>${escapeHtml(title)}</h2>`,
    body,
    '</div>',
    `<script>${POPOUT_SCRIPT}</script></body></html>`,
  ].join('');
}
