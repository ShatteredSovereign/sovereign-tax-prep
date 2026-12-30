/** Schedule C, Schedule E and the individual asset register share one saved workpaper view. */
import { PASSIVE_CLIENT } from './passive-client.ts';
import { RENTAL_FIELDS_CLIENT, rentalDetailFields, rentalIdentityFields, rentalQuestionFields } from './rental-fields.ts';

type Field = (id: string, label: string) => string;

/** Entry forms and their matching saved summaries share the same field identifiers. */
export function incomeSchedules(dollarField: Field, textField: Field): string {
  return [
    '<article class="support-sheet" data-form-sheet="wp-schc" style="display:none"><h2>Schedule C dollar workpaper</h2><div class="form-grid">',
    textField('rw-c-name', 'Business name'), dollarField('rw-c-gross', 'Gross receipts ($)'),
    dollarField('rw-c-returns', 'Returns and allowances ($)'),
    dollarField('rw-c-meals', 'Deductible meals after 50% ($)'), dollarField('rw-c-gifts', 'Deductible gifts ($)'),
    dollarField('rw-c-int', 'Interest expense ($)'), dollarField('rw-c-rent', 'Rent expense ($)'),
    dollarField('rw-c-exp', 'Other operating expenses ($)'),
    dollarField('rw-c-nondeductible', 'Nondeductible expenses ($)'),
    dollarField('rw-c-draws', 'Owner draws and personal charges, excluding estimates ($)'),
    dollarField('rw-c-est', 'Estimated income tax payments ($)'),
    '</div><button id="rw-save-c" type="button" class="btn-accent">Save Schedule C</button><div id="rw-c-error" class="rw-error" role="alert"></div><div id="rw-c-summary"></div></article>',
    '<article class="support-sheet" data-form-sheet="wp-sche" style="display:none"><h2>Schedule E property workpaper</h2>',
    rentalQuestionFields(), '<h3>Rental property</h3>',
    '<div class="field"><label for="rw-e-edit">Edit a property</label><select id="rw-e-edit"><option value="">New property</option></select></div>',
    '<p class="rw-help" id="rw-e-note"></p><input type="hidden" id="rw-e-id" /><div class="form-grid">',
    textField('rw-e-addr', 'Full property address'), rentalIdentityFields(textField), dollarField('rw-e-rents', 'Rents received ($)'),
    dollarField('rw-e-mort', 'Shared bank mortgage interest ($)'), dollarField('rw-e-tax', 'Shared taxes and insurance ($)'),
    dollarField('rw-e-exp', 'Other shared expenses ($)'), dollarField('rw-e-dep', 'Depreciation already computed ($)'),
    dollarField('rw-e-direct', 'Rental-only expenses ($)'),
    dollarField('rw-e-draws', 'Owner draws and personal charges for this property ($)'),
    textField('rw-e-days', 'Days rented at fair value'), textField('rw-e-personal', 'Personal days'),
    textField('rw-e-stays', 'Number of stays, if known'), textField('rw-e-evidence', 'Participation evidence for this year'),
    '<p class="rw-help">Review participation and days of use each year. Enter full shared costs. Only the rental share of shared costs and depreciation is deducted. Leave manual depreciation empty if using the register.</p>',
    '<label><input id="rw-e-active" type="checkbox" /> Eligible for the active participation allowance</label>',
    '<div class="field"><label><input id="rw-e-passive" type="checkbox" checked /> Passive activity</label></div>',
    '<p class="rw-help">Clear Passive activity for a nonpassive year. Stays and days alone do not determine participation. Review the saved classification each year.</p>',
    '<label id="rw-e-confirm" hidden><input id="rw-e-reviewed" type="checkbox" /> I reviewed participation for this year</label>',
    '</div>', rentalDetailFields(),
    '<button id="rw-add-e" type="button" class="btn-accent">Save property</button><div role="alert" class="rw-error" id="rw-e-error"></div><div id="rw-e-list" class="mono"></div>',
    '<h3>Portfolio draws and personal charges</h3><p>Enter the statement total for the year, including amounts assigned above. Leave it blank if unknown. Use zero to confirm none. These amounts do not reduce rental income.</p>',
    '<div class="form-grid">', dollarField('rw-e-total', 'Total across all properties ($)'),
    '<button id="rw-e-save-total" type="button">Save portfolio total</button></div>',
    '<div id="rw-e-total-error" class="rw-error" role="alert"></div><div id="rw-e-summary"></div></article>',
  ].join('');
}

/** Reopen the actual dollar workpapers. Summary rows always reflect the last saved inputs. */
export const RENTAL_CLIENT = PASSIVE_CLIENT + RENTAL_FIELDS_CLIENT + `
  function rwFillDollars(prefix, fields) {
    Object.entries(fields).forEach(function (pair) {
      var el = document.getElementById('rw-' + prefix + pair[0]);
      if (el) el.value = pair[1] == null ? '' : gfMoney(pair[1]).replace(/[$,]/g, '');
    });
  }
  function rwLoadIndividualPapers(ws) {
    var data = ws.individual;
    var business = data.scheduleC[0] || {};
    var costs = business.expenseDetail || {};
    var name = document.getElementById('rw-c-name');
    if (name) name.value = business.businessName || '';
    rwFillDollars('c-', {
      gross: business.grossReceiptsCents, returns: business.returnsAndAllowancesCents,
      meals: costs.mealsCents, gifts: costs.giftsCents, int: costs.interestCents, rent: costs.rentCents,
      exp: business.expenseDetail ? costs.otherCents : business.operatingExpensesCents,
      nondeductible: costs.nondeductibleCents, draws: costs.drawsCents, est: data.estimatedTaxPaymentsCents
    });
    rwFillDollars('', { magi: data.form8582 && data.form8582.magiCents, pal: data.passiveActivityLossCarryforwardCents });
    var pal = document.getElementById('rw-pal');
    if (pal) pal.dataset.saved = String(data.passiveActivityLossCarryforwardCents);
    rwPassiveRows(ws, true);
    rwRentalQuestions(ws);
    rwFillDollars('e-', { total: data.rentalDrawsTotalCents });
    rwError('rw-e-total-error', '');
    var picker = document.getElementById('rw-e-edit');
    if (picker) {
      picker.value = '';
      picker.dataset.count = String(data.scheduleEProperties.length);
      rwLoadProperty(ws, '');
    }
  }
  function rwLoadProperty(ws, address) {
    var property = ws.individual.scheduleEProperties.find(function (p) { return p.propertyAddress === address; }) || {};
    var costs = property.cashExpenses || {};
    var summary = ws.individualSummary;
    var row = summary && summary.properties.find(function (p) { return p.address === address; });
    var legacy = !property.cashExpenses && row && row.cashDeductionCents;
    var paper = property.cashExpenses && property.rentalPaper && property.rentalPaper.year === ws.taxYear ? property.rentalPaper : null;
    var totals = paper && paper.totals || costs;
    rwERentalFields(ws.taxYear, paper || {});
    document.getElementById('rw-e-note').textContent = legacy
      ? 'Only a deductible total was saved. The rental-only field holds this amount. Replace it with the original costs before changing use.' : '';
    document.getElementById('rw-e-addr').value = property.propertyAddress || '';
    document.getElementById('rw-e-id').value = property.rentalId || '';
    document.getElementById('rw-e-stays').value = property.stayCount == null ? '' : String(property.stayCount);
    document.getElementById('rw-e-evidence').value = property.participationEvidence || '';
    document.getElementById('rw-e-confirm').hidden = !property.participationReviewPending;
    document.getElementById('rw-e-reviewed').checked = false;
    function annual(value) { return paper || value ? value : undefined; }
    document.getElementById('rw-e-days').value = String(annual(property.rentalDays) ?? '');
    document.getElementById('rw-e-personal').value = String(annual(property.personalDays) ?? '');
    var passive = document.getElementById('rw-e-passive');
    var active = document.getElementById('rw-e-active');
    passive.checked = property.passiveActivity !== false;
    active.checked = !!property.activeParticipation;
    passive.onchange = function () {
      active.disabled = !passive.checked;
      if (active.disabled) active.checked = false;
    };
    passive.onchange();
    rwFillDollars('e-', {
      rents: paper ? paper.rentsCents : annual(property.rentsReceivedCents),
      mort: annual(totals.mortgageInterestCents), tax: annual(totals.taxesInsuranceCents),
      exp: annual(totals.sharedCents), direct: legacy || annual(totals.directCents),
      draws: rwAssignedDraws(costs), dep: annual(property.manualDepreciationCents)
    });
  }
  function rwPropertyOptions(ws) {
    var picker = document.getElementById('rw-e-edit');
    if (!picker) return;
    var rows = ws.individual.scheduleEProperties;
    var previous = picker.value;
    var added = Number(picker.dataset.count) < rows.length;
    picker.dataset.count = String(rows.length);
    picker.replaceChildren(new Option('New property', ''));
    rows.forEach(function (row) { picker.add(new Option(row.propertyAddress, row.propertyAddress)); });
    picker.value = previous;
    var selected = rows.find(function (row) { return row.propertyAddress === previous; });
    document.getElementById('rw-e-confirm').hidden = !selected || !selected.participationReviewPending;
    if (added || previous !== picker.value) {
      picker.value = '';
      rwLoadProperty(ws, '');
    }
    picker.onchange = function () {
      rwError('rw-e-error', '');
      rwLoadProperty(ws, picker.value);
    };
  }
  function rwSavedAmount(label, cents) {
    return '<div class="sum-row"><span>' + esc(label) + '</span><strong>' + gfMoney(cents) + '</strong></div>';
  }
  function rwBusinessCosts(ws, summary) {
    var entry = ws.individual.scheduleC[0];
    if (!entry) return '';
    var costs = entry.expenseDetail;
    var breakdown = costs ? [
      rwSavedAmount('Deductible meals', costs.mealsCents), rwSavedAmount('Deductible gifts', costs.giftsCents),
      rwSavedAmount('Interest', costs.interestCents), rwSavedAmount('Rent', costs.rentCents),
      rwSavedAmount('Other operating expenses', costs.otherCents),
      rwSavedAmount('Nondeductible expenses', costs.nondeductibleCents), rwSavedAmount('Owner draws and personal charges', costs.drawsCents)
    ].join('') : entry.operatingExpensesCents ? '<p>Only a total was saved. Split other operating expenses into categories before saving.</p>' : '';
    return '<h3>' + esc(entry.businessName) + '</h3>' + breakdown +
      rwSavedAmount('Estimated income tax payments', ws.individual.estimatedTaxPaymentsCents) +
      rwSavedAmount('Net profit before depreciation', summary.beforeDepreciationCents);
  }
  function rwAssignedDraws(costs) {
    return costs && (costs.drawsEntered || costs.drawsCents) ? costs.drawsCents : null;
  }
  function rwDrawRow(label, amount) {
    if (amount != null) return rwSavedAmount(label, amount);
    return '<div class="sum-row"><span>' + esc(label) + '</span><strong>Not entered</strong></div>';
  }
  function rwPortfolioTotals(draws) {
    if (!draws) return '';
    var rows = rwDrawRow('Statement total', draws.total) + rwSavedAmount('Assigned to properties', draws.assigned);
    if (draws.unassigned == null) return rows;
    if (draws.unassigned < 0) return rows + rwSavedAmount('Difference to review', draws.unassigned) +
      '<p class="rw-error">Check signed transfers and amounts already assigned to properties.</p>';
    return rows + rwSavedAmount('Unassigned to a property', draws.unassigned);
  }
  function rwRentalCash(cash) {
    if (!cash) return '<p>Separate cash expense categories are unavailable for this saved total.</p>';
    return [
      rwSavedAmount('Rental share of mortgage interest', cash.mortgageInterestCents),
      rwSavedAmount('Rental share of taxes and insurance', cash.taxesInsuranceCents),
      rwSavedAmount('Other shared deductions and all rental-only costs', cash.otherCents),
      rwSavedAmount('Personal share of cash expenses', cash.personalUseCents)
    ].join('');
  }
  function rwRentalResults(ws, summary) {
    var portfolio = rwPortfolioTotals(summary.rentalDraws);
    if (!summary.properties.length) return portfolio;
    var details = summary.properties.map(function (row, i) {
      var p = ws.individual.scheduleEProperties[i];
      var usage = (p.passiveActivity ? 'Passive' : 'Nonpassive') +
        (p.activeParticipation ? ' · Active participation' : '') +
        (p.stayCount != null ? ' · ' + p.stayCount + ' stays' : '') +
        (p.rentalDays != null ? ' · ' + p.rentalDays + ' rental days' : ' · Rental days unconfirmed') +
        (p.personalDays != null ? ' · ' + p.personalDays + ' personal days' : ' · Personal days unconfirmed');
      var cash = row.cash || row.cashDeductionCents ? rwRentalCash(row.cash) : '<p>Review annual rents, expenses and participation.</p>';
      var provisional = !p.rentalPaper || !p.rentalPaper.reviewed || p.rentalPaper.rentsCents == null || p.rentalDays == null || p.personalDays == null;
      return '<h3>' + esc(row.address) + '</h3><p>' + esc(usage) + '</p>' +
        (provisional ? '<p>Provisional totals include only saved amounts. Review blank entries, days of use and the expense lines.</p>' : '') +
        (p.participationReviewPending ? '<p class="rw-error">Select this property, confirm this year’s participation and save.</p>' : '') +
        (p.participationEvidence ? '<p>Participation evidence · ' + esc(p.participationEvidence) + '</p>' : '') +
        rwDrawRow('Rents received', p.rentalPaper ? p.rentalPaper.rentsCents : row.rentsCents || undefined) + cash +
        rwDrawRow('Owner draws and personal charges', rwAssignedDraws(p.cashExpenses)) +
        rwSavedAmount('Deductible cash expenses', row.cashDeductionCents) +
        rwSavedAmount('Deductible depreciation', row.depreciationCents) +
        rwSavedAmount('Net income or loss before passive loss limits', row.netCents);
    }).join('');
    return portfolio + '<h3>All rental properties</h3>' + rwRentalCash(summary.cashTotals) + details;
  }
  function rwRegisterResults(ws, register) {
    if (!register.assets.length) return '';
    return '<h3>Asset register</h3>' + rwSavedAmount('Cost of assets on hand', register.costCents) +
      rwSavedAmount('Current deduction from register', register.deductionCents) +
      register.assets.map(function (row, i) {
        var asset = ws.assets[i];
        var name = asset.description + ' · ' + asset.placedInService + ' · ' + asset.recoveryYears + ' years';
        return '<h4>' + esc(name) + '</h4>' + rwSavedAmount('Prior accumulated depreciation', asset.priorAccumulatedCents) +
          rwSavedAmount('Current deduction', row.deductionCents);
      }).join('');
  }
  function rwPaintIndividualSummary(ws) {
    rwPropertyOptions(ws);
    rwPassiveRows(ws, false);
    var pal = document.getElementById('rw-pal');
    var prior = ws.individual.passiveActivityLossCarryforwardCents;
    if (pal && pal.dataset.saved !== String(prior)) {
      rwFillDollars('', { pal: prior });
      pal.dataset.saved = String(prior);
    }
    var data = ws.individualSummary;
    var outputs = {
      c: data ? rwBusinessCosts(ws, data) : '',
      e: data ? rwRentalResults(ws, data) : '',
      asset: data ? rwRegisterResults(ws, data.register) : ''
    };
    Object.entries(outputs).forEach(function (pair) {
      var el = document.getElementById('rw-' + pair[0] + '-summary');
      if (el) el.innerHTML = pair[1];
    });
  }
`;
