/** Keep the toggle and its compare action associated with the current government form. */
export function yearControls(): string {
  return [
    '<label class="mono" style="display:inline-flex;align-items:center;gap:5px;color:#d7deea;">',
    '<input id="gf-py-toggle" type="checkbox" checked /> PY Column</label>',
    '<button id="gf-compare-btn" type="button" class="btn-sm" aria-controls="gf-compare" aria-pressed="false">Side-by-Side PY Compare</button>',
  ].join('');
}

/** Announce the selected years when swapping out the single-form pane. */
export function yearComparisonPane(): string {
  return [
    '<div id="gf-compare" class="gov-compare hidden" role="region"',
    ' aria-label="Annual form comparison" aria-live="polite"></div>',
  ].join('');
}

/** Dollar comparisons use calculated lines, never a cloned current-year return. */
export const COMPARISON_CLIENT = `
  function gfCompareValue(amount, skipped, unsupported, estimate, pending) {
    if (skipped) return 'Not applicable';
    if (unsupported) return pending ? esc(pending) : 'Unsupported';
    return (estimate ? 'Est. ' : '') + gfMoney(amount);
  }
  function gfDroppedAmount(box) {
    return !!box && !box.unsupported && !box.notApplicable &&
      !['f1065L','f1120sL'].includes(box.formId) && (box.pyFlags || []).includes('drop_to_zero');
  }
  function gfComparisonRow(box, data) {
    var old = data.comparison && data.comparison[box.boxId];
    if (!old && !data.liveReturn) old = { line: box.line, amount: box.columns.pyCents };
    var before = old ? gfCompareValue(old.amount, old.skipped, old.unsupported, old.estimate, old.pending) : '—';
    var after = gfCompareValue(box.columns.finalCents, box.notApplicable, box.unsupported, box.estimate, box.pending);
    if (gfDroppedAmount(box)) after += '<span class="gf-zero">Dropped to zero</span>';
    var changed = old && old.line && old.line !== box.line;
    var ref = changed ? old.line + ' → ' + box.line : box.line;
    return '<tr><th scope="row">' + esc(ref) + '</th><td>' + esc(box.label) + '</td><td class="num gf-prior">'
      + before + '</td><td class="num">' + after + '</td></tr>';
  }
  function gfComparisonHtml(data, id) {
    if (data.comparisonWarning) return '<p role="status">' + esc(data.comparisonWarning) + '</p>';
    var rows = data.boxes.filter(function (box) { return box.formId === id; });
    if (!rows.length) return '<p role="status">Choose a numbered form or schedule to compare its amounts.</p>';
    if (data.ownerLinked === false && ['f1065K1','f1120sK1','partnerBasis','f7203'].indexOf(id) >= 0) {
      return '<p role="status">No unique prior-year match for this owner. Check both years before comparing.</p>';
    }
    var note = id === 'f1120sL' || id === 'f1065L' ? 'Ending balances. ' : '';
    return '<table><caption>' + esc(GF_TITLES[id] || 'Tax worksheet') + ' · Annual amounts</caption>'
      + '<thead><tr><th>Line</th><th>Item</th><th class="num">' + esc(String(data.priorTaxYear))
      + '</th><th class="num">' + esc(String(data.taxYear)) + '</th></tr></thead><tbody>'
      + rows.map(function (box) { return gfComparisonRow(box, data); }).join('')
      + '</tbody></table><p>' + note + 'Draft amounts only. A dash means no matching amount. Changed line numbers run from prior to current.</p>';
  }
  function gfRenderCompare() {
    var pane = document.getElementById('gf-compare');
    if (!pane || !gfState.data) return;
    pane.innerHTML = gfComparisonHtml(gfState.data, gfState.formId);
  }
  function gfComparisonMode(on) {
    var button = document.getElementById('gf-compare-btn');
    if (button) {
      button.setAttribute('aria-pressed', String(on));
      button.textContent = on ? 'Return to form' : 'Side-by-Side PY Compare';
    }
    var shell = document.getElementById('gf-shell');
    if (shell) shell.classList.toggle('gov-comparing', on);
  }
  function gfSourceAmount(wp, total) {
    if (!gfState.data || !gfState.data.liveReturn) return total;
    var box = gfFindBox(wp.formId + ':' + wp.line);
    var prior = box && gfState.data.comparison && gfState.data.comparison[box.boxId];
    return prior ? prior.amount : null;
  }
`;
