/**
 * Pop-out HTML pages for multi-monitor Government Form / Workpaper / Source sync.
 */
import { escapeHtml } from './brand.ts';
import { renderStylesheet } from './styles.ts';

const POPOUT_SCRIPT = `
(function () {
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
  function paint(data, sel) {
    var root = document.getElementById('pop-root');
    if (!root || !data) return;
    if (view === 'form') {
      var head = '<div class="gov-head gov-pop"><span>LINE</span><span>DESCRIPTION</span><span class="num py-col">PRIOR YEAR</span><span class="num">CURRENT YEAR</span><span class="gov-flag-slot">FLAG</span></div>';
      root.innerHTML = head + (data.boxes || []).map(function (b) {
        var flags = (b.pyFlags || []).map(function (f) { return '<span class="gov-flag">' + esc(f) + '</span>'; }).join('');
        return '<div class="gov-box gov-pop"><span class="mono">' + esc(b.formId + ' ' + b.line) + '</span><span>' + esc(b.label) + '</span><span class="py-col">' + money(b.columns.pyCents) + '</span><span class="amt">' + money(b.columns.finalCents) + '</span><span class="gov-flag-slot">' + flags + '</span></div>';
      }).join('');
    } else if (view === 'workpaper') {
      var wp = (data.workpapers || []).filter(function (w) { return !sel.workpaperId || w.workpaperId === sel.workpaperId; })[0];
      root.innerHTML = wp ? ('<h3>' + esc(wp.title) + '</h3><pre>' + esc(JSON.stringify(wp.totals, null, 2)) + '</pre>') : 'Open a workpaper from the Government Form.';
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
  return [
    '<!DOCTYPE html><html lang="en" data-theme="dark"><head><meta charset="utf-8" />',
    `<title>${escapeHtml(title)} — Sovereign Tax Prep</title>`,
    `<style>${renderStylesheet()}</style></head>`,
    `<body data-view="${escapeHtml(safeView)}"><div class="shell"><h2>${escapeHtml(title)}</h2>`,
    '<div id="pop-root" class="gov-form-paper">Loading…</div></div>',
    `<script>${POPOUT_SCRIPT}</script></body></html>`,
  ].join('');
}
