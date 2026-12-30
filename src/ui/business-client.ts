/** Form 7203 schedules and their live owner controls. */
import { FIRST_LOSS_LINE } from '../federal/business-types.ts';
import { escapeHtml } from './brand.ts';
import { FORM_7203_LINES } from './irs-form-lines-invest.ts';
import { OFFICER_CLIENT } from './officer-client.ts';

/** Every owner-specific form gets the same selection control. */
export function ownerPicker(): string {
  return '<div class="field"><label>View owner <select data-basis-select></select></label></div>';
}

function lossTable(): string {
  const rows = FORM_7203_LINES.filter(([line]) => Number(line) >= FIRST_LOSS_LINE);
  const body = rows.map(([line, label]) => {
    const cells = ['current', 'prior', 'stock', 'debt', 'carry'].map(col =>
      `<td class="num" style="white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums" data-basis-column="${col}"></td>`).join('');
    return `<tr data-loss-row="${line}"><th scope="row">${line} · ${escapeHtml(label)}</th>${cells}</tr>`;
  });
  return [
    '<div class="irs-sec">Part III · Allowable losses and deductions</div>',
    '<div style="overflow-x:auto"><table class="wp-grid" style="font-size:11px"><thead><tr><th>Loss or deduction</th>',
    '<th>(a) Current</th><th>(b) Prior</th><th>(c) Stock</th><th>(d) Debt</th><th>(e) Carry</th></tr></thead><tbody>',
    ...body,
    '</tbody></table></div>',
  ].join('');
}

/** The two printed pages break after line 20. The line 25 fraction is not money. */
export function basisPages(linesHtml: (form: string, title: string, rows: typeof FORM_7203_LINES) => string): string {
  const index = (id: string) => FORM_7203_LINES.findIndex(([line]) => line === id);
  const range = (from: string, to: string) => FORM_7203_LINES.slice(index(from), index(to) + 1);
  return [
    ownerPicker(),
    '<div data-basis-note role="status"></div>',
    linesHtml('f7203', 'Page 1 · Part I · Shareholder stock basis', range('1', '15')),
    '<div class="sum-row"><span>Capital gain from distributions above stock basis (line 6 less line 5, if positive)</span><strong data-basis-gain style="white-space:nowrap;font-variant-numeric:tabular-nums"></strong></div>',
    linesHtml('f7203', 'Part II · A · Amount of debt', range('16', '20')),
    '<div style="break-before:page;border-top:3px double currentColor;margin-top:1.4rem;padding-top:1rem">',
    linesHtml('f7203', 'Page 2 · Part II · B · Adjustments to debt basis', range('21', '31'))
      .replace('data-box="f7203:25"', 'data-basis-ratio'),
    linesHtml('f7203', 'Part II · C · Gain on loan repayment', range('32', '34')),
    lossTable(),
    '</div>',
  ].join('');
}

/** Bind ordinary business dollar fields and display the current owner's schedules. */
export const BUSINESS_CLIENT = OFFICER_CLIENT + `
  function rwOpeningMessage(ws) {
    var alerts = [ws.openingReviewWarning];
    var warnings = ws.businessOpening && ws.businessOpening.warnings;
    if (warnings && warnings.length) {
      alerts.push('Review the prior close before relying on these opening balances. ' + warnings.join(' '));
    }
    return alerts.filter(Boolean).join(' ');
  }
  function rwReadFields(sheet, body) {
    document.querySelectorAll('[data-form-sheet="' + sheet + '"] input[data-dollar]').forEach(function (field) {
      if (!field.disabled) body[field.name] = field.value;
    });
    document.querySelectorAll('[data-form-sheet="' + sheet + '"] input[data-review-check]').forEach(function (field) {
      if (!field.disabled && !field.parentNode.hidden && field.checked) body[field.name] = Number(field.value);
    });
    return body;
  }
  function rwWriteFields(sheet, values) {
    document.querySelectorAll('[data-form-sheet="' + sheet + '"] input[data-dollar]').forEach(function (field) {
      var key = field.dataset.dollar;
      var value = Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null;
      var showZero = sheet === 'wp-schl' || (key === 'depreciationForm4562Cents' && values.depreciationOverride) ||
        (key === 'distributionsCents' && sheet === 'wp-owner') ||
        key.endsWith('LiabilitiesShareCents') || key.endsWith('AllocableDebtCents') ||
        (key === 'officerCompensationCents' && values.officerCompensationEntered) ||
        (key === 'bookIncomeCents' && values.bookIncomeEntered) ||
        ['beginningStockBasisCents','beginningDebtBasisCents','beginningOutsideBasisCents','beginningLoanBalanceCents','beginningTaxCapitalCents'].includes(key);
      field.value = value == null || (value === 0 && !showZero) ? '' : gfMoney(value).replace('$', '');
    });
  }
  function rwBusinessAction(body, error) {
    return rwPost('/api/return-workspace/action', body).then(function (data) {
      if (data && data.error) { rwError(error, data.error); return; }
      rwRefresh(data, error);
      if (data && data.result === null && data.tieOut) rwError(error, data.tieOut.checks[0].detail);
    }).catch(function (err) { rwError(error, err.message); });
  }
  function rwPartnerDefaults(owner, values) {
    var confirmation = document.getElementById('rw-o-confirm-distribution');
    confirmation.checked = false;
    confirmation.parentNode.hidden = !owner.reviewDistribution;
    if (owner.reviewDistribution) values.distributionsCents = undefined;
    if (!owner.explicitLiabilityZeros) {
      Object.keys(values).forEach(function (key) {
        if (key.endsWith('LiabilitiesShareCents') && values[key] === 0) values[key] = undefined;
      });
    }
  }
  function rwPaintOwnerEditor(ws) {
    var index = rwVal('rw-edit-owner');
    var owner = index === '' ? {} : ws.business.owners[Number(index)] || {};
    document.getElementById('rw-o-name').value = owner.name || '';
    document.getElementById('rw-o-tin').value = owner.tin || '';
    document.getElementById('rw-o-pct').value = owner.ownershipBps ? String(owner.ownershipBps / 100) : '';
    document.getElementById('rw-o-open').checked = !!owner.openAccountDebt;
    var service = document.getElementById('rw-o-service');
    service.checked = ws.taxYear >= 2025 && !!owner.serviceDistributions;
    service.parentNode.hidden = ws.taxYear < 2025;
    document.getElementById('rw-o-capital-note').value = owner.capitalExplanation || '';
    document.getElementById('rw-add-owner').textContent = index === '' ? 'Add owner' : 'Save owner';
    var values = Object.assign({}, owner);
    rwPartnerDefaults(owner, values);
    if (values.beginningLoanBalanceCents == null && values.debtBasisReductionCarryforwardCents) {
      values.beginningLoanBalanceCents = (values.beginningDebtBasisCents || 0) + values.debtBasisReductionCarryforwardCents;
    }
    (owner.suspendedLossesByLine || [owner.priorYearSuspendedLossCents]).forEach(function (value, i) {
      values['carry' + (${FIRST_LOSS_LINE} + i)] = value;
    });
    rwWriteFields('wp-owner', values);
  }
  function rwPaintOwnerPickers(ws) {
    var options = ws.business.owners.map(function (owner, index) {
      return '<option value="' + index + '">' + esc(owner.name) + ' · ' + (owner.ownershipBps / 100) + '%' +
        (owner.basisPending ? ' · Opening basis needed' : '') + (owner.debtSharesPending ? ' · Check debt shares' : '') +
        (owner.reviewDistribution ? ' · Check distribution' : '') + '</option>';
    }).join('');
    document.querySelectorAll('[data-basis-select]').forEach(function (select) {
      select.innerHTML = options || '<option>Add an owner on the basis workpaper</option>';
      select.disabled = !options;
      if (options) select.value = String(ws.business.selectedOwner || 0);
      select.onchange = function () {
        rwBusinessAction({ action: 'select-owner', index: select.value }, 'rw-owner-error');
      };
    });
    var edit = document.getElementById('rw-edit-owner');
    if (!edit) return;
    var selected = edit.value;
    edit.innerHTML = '<option value="">New owner</option>' + options;
    edit.value = selected;
    edit.onchange = function () { rwPaintOwnerEditor(ws); };
    rwPaintOwnerEditor(ws);
  }
  function rwPaintBasis() {
    var gain = document.querySelector('[data-basis-gain]');
    var before = gfFindBox('f7203:5');
    var distributed = gfFindBox('f7203:6');
    if (gain) gain.textContent = before && distributed && !before.unsupported && !distributed.unsupported
      ? (before.estimate ? 'Est. ' : '') + gfMoney(Math.max(0, distributed.columns.finalCents - before.columns.finalCents)) : '—';
    var principal = gfFindBox('f7203:18');
    var basis = gfFindBox('f7203:24');
    var ratio = document.querySelector('[data-basis-ratio]');
    var note = document.querySelector('[data-basis-note]');
    var complete = principal && basis && !principal.unsupported && !basis.unsupported;
    if (note) note.textContent = complete ? '' : 'Enter basis for the selected owner and verify total ownership is 100%.';
    var skipped = gfFindBox('f7203:11');
    if (note && skipped && skipped.notApplicable) note.textContent = skipped.irsCitation;
    if (ratio) ratio.textContent = complete && principal.columns.finalCents
      ? (basis.estimate ? 'Est. ' : '') + (basis.columns.finalCents / principal.columns.finalCents).toFixed(6) : '—';
    document.querySelectorAll('[data-loss-row]').forEach(function (row) {
      var box = gfFindBox('f7203:' + row.dataset.lossRow);
      row.querySelectorAll('[data-basis-column]').forEach(function (cell) {
        if (skipped && skipped.notApplicable && cell.dataset.basisColumn === 'stock') { cell.textContent = ''; return; }
        var value = box && box.lossColumns && box.lossColumns[cell.dataset.basisColumn];
        cell.textContent = (box && box.estimate && value != null ? 'Est. ' : '') + gfMoney(value);
      });
    });
  }
  function rwPaintAccounts(ws) {
    var business = ws.business;
    document.getElementById('rw-book-reviewed').checked = !!business.bookAdjustmentsReviewed;
    document.getElementById('rw-tax-basis').checked = !!business.taxBasisBalanceSheet;
    document.getElementById('rw-book-detail').value = business.bookAdjustmentDetails || '';
    document.getElementById('rw-b-beginningDebtExplanation').value = business.beginningDebtExplanation || '';
    document.getElementById('rw-b-endingDebtExplanation').value = business.endingDebtExplanation || '';
    document.getElementById('rw-equity-reason').value = business.retainedEarningsExplanation || '';
    document.querySelectorAll('#gf-boxes [data-equity-reason]').forEach(function (el) {
      el.textContent = business.retainedEarningsAdjustmentCents ? business.retainedEarningsExplanation || '' : '';
    });
    var owner = business.owners[business.selectedOwner || 0] || {};
    document.querySelectorAll('#gf-boxes [data-book-explanation]').forEach(function (el) { el.textContent = business.bookAdjustmentDetails || ''; });
    var capital = document.querySelector('#gf-boxes [data-capital-explanation]');
    if (capital) capital.textContent = owner.capitalExplanation || '';
    ['19D', '19F', '19G'].forEach(function (line) {
      var row = document.querySelector('#gf-boxes [data-box-row="f1065K1:' + line + '"]');
      if (row) row.style.display = ws.taxYear < 2025 ? 'none' : '';
    });
    var tie = gfState.data && gfState.data.tieOut;
    var checks = (tie && tie.checks) || [];
    document.querySelectorAll('input[data-review-check]').forEach(function (field) {
      var item = checks.find(function (c) { return c.checkId === field.dataset.reviewCheck; });
      field.checked = false;
      field.parentNode.hidden = !item || item.passed !== false || !business[field.dataset.reviewNote];
      field.value = field.parentNode.hidden ? '' : String(item.differenceCents);
    });
    document.querySelectorAll('[data-account-check]').forEach(function (el) {
      if (el.closest('#gf-compare')) return;
      var item = checks.find(function (c) { return c.checkId === el.dataset.accountCheck; });
      if (!item && ws.form === '1120-S' && el.dataset.accountCheck === 'officer-compensation') {
        item = checks.find(function (c) { return c.checkId === 'draft'; });
      }
      if (!item && el.dataset.accountCheck === 'depreciation-register') {
        item = checks.find(function (c) { return c.checkId === 'draft' && /depreciation override/i.test(c.detail); });
      }
      if (!item && el.dataset.accountCheck === 'owner-draws') {
        item = checks.find(function (c) { return c.checkId === 'draft' && /older distribution zero/i.test(c.detail); });
      }
      var status = item && item.applies ? (item.passed ? 'Agrees. ' : 'Review. ') : '';
      el.textContent = item ? item.label + ' · ' + status + item.detail : '';
    });
  }
  function rwPaintBusiness(ws) {
    rwPaintOfficers(ws);
    if (!ws.business || ws.form === '1040') return;
    document.querySelectorAll('[data-for-return]').forEach(function (el) {
      var hide = el.dataset.forReturn !== ws.form;
      el.style.display = hide ? 'none' : '';
      el.querySelectorAll('input').forEach(function (field) { field.disabled = hide; });
    });
    rwWriteFields('wp-biz', Object.assign({}, ws.business, ws.business.scheduleM2));
    var column = document.getElementById('rw-l-col');
    if (column) {
      column.onchange = function () {
        rwWriteFields('wp-schl', (column.value === 'beginning' ? ws.business.scheduleLBeginning : ws.business.scheduleLEnding) || {});
      };
      column.onchange();
    }
    rwPaintOwnerPickers(ws);
    if (typeof gfFindBox === 'function') { rwPaintBasis(); rwPaintAccounts(ws); }
  }
  function rwBindBusiness() {
    rwBindOfficers();
    rwBind('rw-save-biz', function () {
      rwBusinessAction(rwReadFields('wp-biz', {
        action: 'business', bookReviewed: rwChecked('rw-book-reviewed'),
        beginningDebtExplanation: rwVal('rw-b-beginningDebtExplanation'), endingDebtExplanation: rwVal('rw-b-endingDebtExplanation'),
        taxBasis: rwChecked('rw-tax-basis'), bookDetails: rwVal('rw-book-detail'), equityReason: rwVal('rw-equity-reason')
      }), 'rw-biz-error');
    });
    rwBind('rw-save-l', function () {
      rwBusinessAction(rwReadFields('wp-schl', { action: 'schedule-l', column: rwVal('rw-l-col') }), 'rw-l-error');
    });
    rwBind('rw-add-owner', function () {
      var body = rwReadFields('wp-owner', {
        action: 'owner', name: rwVal('rw-o-name'), tin: rwVal('rw-o-tin'), ownershipPercent: rwVal('rw-o-pct'),
        openAccount: rwChecked('rw-o-open'), serviceDistributions: rwChecked('rw-o-service'),
        capitalExplanation: rwVal('rw-o-capital-note'), confirmDistribution: rwChecked('rw-o-confirm-distribution')
      });
      if (rwVal('rw-edit-owner') !== '') body.index = rwVal('rw-edit-owner');
      rwBusinessAction(body, 'rw-owner-error');
    });
  }
`;
