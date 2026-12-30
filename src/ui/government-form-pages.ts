/**
 * Pop-out HTML pages for multi-monitor Government Form / Workpaper / Source sync.
 */
import { escapeHtml } from './brand.ts';
import { renderStylesheet } from './styles.ts';

/** The opener refreshes only its own verified detached windows, always from the current display. */
export const DETACHED_CLIENT = `
  var gfDetached = new Map();
  var gfDetachedBusy = false;
  function gfPauseDetached(busy) {
    gfDetachedBusy = busy;
    gfSyncDetached();
  }
  function gfDetachedSheet(root) {
    var pages = Array.from(document.querySelectorAll('#gf-boxes .irs-sheet[data-form-sheet]')).filter(function (sheet) {
      return sheet.getAttribute('data-form-sheet') === gfState.formId && sheet.style.display !== 'none';
    });
    if (!pages.length) {
      root.textContent = 'Open a numbered form or schedule in the workstation.';
      return;
    }
    pages.forEach(function (sheet) {
      var copy = root.ownerDocument.importNode(sheet, true);
      var fields = sheet.querySelectorAll('select');
      copy.querySelectorAll('select').forEach(function (select, index) {
        var selected = fields[index].selectedOptions[0];
        select.replaceWith(selected ? selected.textContent : '');
      });
      copy.querySelectorAll('template,script,button,input,textarea').forEach(function (control) { control.remove(); });
      root.appendChild(copy);
    });
  }
  function gfDetachedPaper(root, box, data) {
    var wp = (data.workpapers || []).find(function (paper) {
      return paper.workpaperId === gfState.workpaperId && paper.formId === box.formId && paper.line === box.line;
    });
    if (!wp) {
      root.textContent = 'Select an amount with a workpaper on the current form.';
      return;
    }
    var values = wp.totals;
    var old = data.comparison && data.comparison[box.boxId];
    var prior = data.liveReturn ? (old && old.amount) : values.pyCents;
    var amounts = [
      ['Prior year', gfDisplayAmount({ columns: { pyCents: prior }, priorEstimate: old && old.estimate }, true, gfMoney)],
      ['Calculated', gfDisplayAmount({ columns: { finalCents: values.autoFlowCents }, estimate: box.estimate }, false, gfMoney)],
      ['Override', gfMoney(values.overrideCents)], ['Change', gfMoney(values.deltaCents)],
      [data.liveReturn ? 'Proposed' : 'Final', gfMoney(values.finalCents)]
    ];
    if (data.liveReturn) amounts.push(['Return', gfDisplayAmount(box, false, gfMoney)]);
    root.innerHTML = '<h3>' + esc(wp.title) + '</h3><table><tbody>' + amounts.map(function (row) {
      return '<tr><th>' + row[0] + '</th><td class="num">' + esc(row[1]) + '</td></tr>';
    }).join('') + '</tbody></table>';
  }
  function gfDetachedDetail(root, view, data) {
    var box = gfFindBox(gfState.boxId);
    if (!box || box.formId !== gfState.formId || box.unsupported || box.notApplicable) {
      root.textContent = 'Select a supported amount on the current form.';
      return;
    }
    if (view === 'workpaper') return gfDetachedPaper(root, box, data);
    var links = (box.drillDown && box.drillDown.sources) || [];
    var docs = (data.sources || []).filter(function (doc) {
      return links.some(function (link) { return link.sourceId === doc.sourceId; });
    });
    if (!docs.length) {
      root.textContent = 'Direct entry or calculation. No separate document is linked to this amount.';
      return;
    }
    if (!gfState.sourceId || !docs.some(function (doc) { return doc.sourceId === gfState.sourceId; })) {
      root.textContent = 'Select a source document on the current workpaper.';
      return;
    }
    root.innerHTML = gfRenderSource(gfState.sourceId);
  }
  function gfPaintDetached(target, view) {
    var child = target.child;
    if (child.closed) { gfDetached.delete(view); return; }
    if (!target.ready) return;
    var root;
    try {
      if (child.opener !== window || child.location.origin !== window.location.origin ||
          child.location.pathname !== '/gov/popout' || child.document.body.getAttribute('data-view') !== view) return;
      root = child.document.getElementById('pop-root');
      root.replaceChildren();
      var data = gfState.data;
      if (gfDetachedBusy || !data) {
        root.textContent = 'Waiting for the active workstation…';
        return;
      }
      var allowed = Array.from(document.querySelectorAll('.gov-nav-item')).some(function (button) {
        return button.getAttribute('data-form') === gfState.formId && gfNavAllowed(button);
      });
      if (!allowed || !data.boxes.length) {
        root.textContent = 'Review the current return before opening a detached view.';
        return;
      }
      if (view === 'form') gfDetachedSheet(root);
      else gfDetachedDetail(root, view, data);
    } catch (_) {
      if (root) root.textContent = 'Unable to verify the selected view. Reopen it from the workstation.';
      gfSetText('gf-action-status', 'Unable to sync this window. Reopen it from the workstation.');
    }
  }
  function gfSyncDetached() {
    gfDetached.forEach(gfPaintDetached);
  }
  function gfDetachedReady(event) {
    if (event.origin !== window.location.origin || !event.data || event.data.type !== 'govform-ready') return;
    var target = gfDetached.get(event.data.view);
    if (!target || event.source !== target.child) return;
    target.ready = true;
    gfPaintDetached(target, event.data.view);
  }
`;

// The detached window never requests a return of its own. Its opener owns the exact
// rendered sheet and selection. No return data travels over the shared channel.
const POPOUT_SCRIPT = `
(function () {
  var root = document.getElementById('pop-root');
  function clear() {
    root.textContent = 'Open this view from the active Government Form workstation.';
  }
  function connected() {
    try {
      return window.opener && !window.opener.closed && window.opener.location.origin === location.origin;
    } catch (_) {
      return false;
    }
  }
  function ready() {
    clear();
    if (connected()) window.opener.postMessage({
      type: 'govform-ready', view: document.body.getAttribute('data-view')
    }, location.origin);
  }
  window.addEventListener('pagehide', clear);
  window.addEventListener('pageshow', ready);
  window.setInterval(function () { if (!connected()) clear(); }, 1000);
})();
`;

/** Render a pop-out Government Form / Workpaper / Source window. */
export function renderGovernmentFormPopoutHtml(view: string): string {
  const safeView = view === 'workpaper' || view === 'source' ? view : 'form';
  const title = safeView === 'workpaper' ? 'Glass-Box Workpaper' : safeView === 'source' ? 'Source Document' : 'Government Form';
  const className = safeView === 'form' ? 'gov-desk' : 'gov-form-paper';
  const body = `<div id="pop-root" class="${className}" role="region" aria-label="${escapeHtml(title)}">Waiting for the active workstation…</div>`;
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
