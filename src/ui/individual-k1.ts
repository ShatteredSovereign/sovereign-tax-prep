/** Individual Schedule K-1 workpaper. Keep saved entity identifiers out of editable controls. */
const DOLLARS = [
  ['ordinary', 'Ordinary business income or loss', 'ordinaryBusinessIncomeCents'],
  ['rents', 'Net rental income or loss', 'netRentalIncomeCents'],
  ['interest', 'Taxable interest', 'interestIncomeCents'],
  ['exempt', 'Tax-exempt interest', 'taxExemptInterestCents'],
  ['dividends', 'Ordinary dividends including qualified', 'ordinaryDividendsCents'],
  ['qualified', 'Qualified dividends', 'qualifiedDividendsCents'],
  ['exemptDividends', 'Exempt-interest dividends', 'exemptInterestDividendsCents'],
  ['shortTerm', 'Net short-term gain or loss · Schedule D line 5', 'shortTermGainCents'],
  ['longTerm', 'Net long-term gain or loss · Schedule D line 12', 'longTermGainCents'],
  ['se', 'Net self-employment earnings · 1065 only', 'selfEmploymentEarningsCents'],
  ['qbi', 'Eligible QBI after loss limits', 'qbiEligibleCents'],
] as const;

function dollarInputs() {
  return DOLLARS.map(([id, label, field]) =>
    '<div class="field"><label for="rw-k1-' + id + '">' + label + '</label>' +
    '<input id="rw-k1-' + id + '" data-k1-key="' + id + '" data-k1-value="' + field + '" inputmode="decimal"></div>').join('');
}

const OWNER_AMOUNTS = [
  ['stockBefore', 'Form 7203 line 5 · Stock basis before distributions', 'stockBasisCents'],
  ['box16D', 'Box 16D · Nondividend distributions · Form 7203 line 6', 'distributionCents'],
  ['box16C', 'Box 16C · Nondeductible expenses', 'nondeductibleCents'],
  ['ownerNote', 'Direct shareholder note principal', 'notePrincipalCents'],
] as const;

function shareholderPaper() {
  return [
    '<div id="rw-k1-owner" hidden><h3>Shareholder distributions · Form 7203</h3>',
    '<p>Use the issuer above as payer. Enter annual dollars for this shareholder once, from the reviewed K-1 and Form 7203. Enter 0 for a confirmed zero. Leave unknown amounts blank.</p>',
    '<div class="form-grid">',
    ...OWNER_AMOUNTS.map(([id, label]) => '<div class="field"><label for="rw-k1-' + id + '">' + label +
      '</label><input id="rw-k1-' + id + '" inputmode="decimal"></div>'),
    '<div class="field"><label for="rw-k1-holdingPeriod">Stock holding period at distribution</label>',
    '<select id="rw-k1-holdingPeriod"><option value="">Pending</option><option value="short">One year or less</option>',
    '<option value="long">More than one year</option><option value="mixed">Mixed or multiple basis blocks · review separately</option></select></div>',
    '<div class="field"><label for="rw-k1-ownerEvidence">Distribution and stock basis records reviewed</label>',
    '<input id="rw-k1-ownerEvidence" maxlength="300" placeholder="Source reference without tax identifiers"></div></div>',
    '<p>Line 6 above line 5 goes to Form 8949 and Schedule D. Box 16C and the direct note are for reference only. Exclude dividends, loan payments and guarantees. Keep the excess out of the portfolio gains above.</p>',
    '<p>Leave unresolved classifications and mixed stock blocks pending. Pending gains are excluded from this draft.</p>',
    '<label><input id="rw-k1-ownerReviewed" type="checkbox"> I verified nondividend treatment and the stock basis and holding period for a single stock block.</label></div>',
    '<div id="rw-k1-ownerRemove" hidden><label><input id="rw-k1-removeOwner" type="checkbox"> Remove the existing Form 7203 entry when correcting the form type.</label></div>',
  ].join('');
}

/** Dedicated input for a received K-1. The entity return has a separate issued K-1 sheet. */
export function individualK1Workpaper() {
  return [
    '<article class="support-sheet" data-form-sheet="wp-k1" style="display:none">',
    '<h2>Schedule K-1 · Individual return</h2>',
    '<div class="field"><label for="rw-k1-choice">Received K-1s</label><select id="rw-k1-choice"><option value="">Add a K-1</option></select></div>',
    '<div class="form-grid">',
    '<div class="field"><label for="rw-k1-name">Issuer name</label><input id="rw-k1-name" maxlength="120"></div>',
    '<div class="field"><label for="rw-k1-type">Form</label><select id="rw-k1-type"><option value="1065">1065 · Partnership</option><option value="1120-S">1120-S · S corporation</option><option value="1041">1041 · Estate or trust</option></select></div>',
    '<div class="field"><label for="rw-k1-ein">EIN · optional for draft</label><input id="rw-k1-ein" type="password" autocomplete="new-password" maxlength="10" inputmode="numeric"></div>',
    '<label><input type="checkbox" id="rw-k1-clear"> Clear saved EIN</label>',
    '<div class="field"><label for="rw-k1-business">Business activity</label><select id="rw-k1-business"><option value="">Choose activity</option><option value="active">Nonpassive</option><option value="passive">Passive</option></select></div>',
    '<div class="field"><label for="rw-k1-rental">Rental activity</label><select id="rw-k1-rental"><option value="passive">Passive</option><option value="active">Nonpassive</option></select></div>',
    '</div>',
    '<p>Enter dollars for this year after basis and at-risk limits. Use a minus sign for losses. Leave unused amounts blank. Exclude suspended losses from QBI. Blank QBI counts as zero.</p>',
    '<p id="rw-k1-prior"></p>',
    '<div class="form-grid">', dollarInputs(), '</div>',
    '<label><input type="checkbox" id="rw-k1-farm"> Farm partnership earnings on Schedule SE line 1a</label>',
    '<p>Enter exempt-interest dividends separately only if excluded from the tax-exempt interest amount above. Review nonpassive rental exclusions on Form 8960 line 4b.</p>',
    shareholderPaper(),
    '<label><input type="checkbox" id="rw-k1-separate"> This is a separate K-1 or activity from the same issuer.</label>',
    '<div><button type="button" id="rw-save-k1" class="btn-sm">Add K-1</button></div>',
    '<div id="rw-k1-error" class="rw-error" role="alert"></div><div id="rw-k1-status" role="status"></div>',
    '<div id="rw-k1-list"></div></article>',
  ].join('');
}

/** Client behavior shares the return context checks and response refresh used by the other workpapers. */
export const INDIVIDUAL_K1_CLIENT = `
  function rwK1Element(key) { return document.getElementById('rw-k1-' + key); }
  function rwK1Masked(row) { return row.entityEin ? '••-•••' + row.entityEin.slice(-4) : ''; }
  function rwK1Label(row) {
    return row.entityName + ' · ' + row.entityType + (row.entityEin ? ' · ' + rwK1Masked(row) : '');
  }
  function rwK1OwnerFill(entry) {
    var d = entry.shareholderDistribution || {};
    var type = rwK1Element('type');
    var reviewed = rwK1Element('ownerReviewed');
    function reset() { reviewed.checked = false; }
    function toggle() {
      var other = type.value !== '1120-S';
      rwK1Element('owner').hidden = other;
      rwK1Element('ownerRemove').hidden = !other || !entry.shareholderDistribution;
      rwK1Element('removeOwner').checked = false;
    }
    type.onchange = function () { toggle(); reset(); };
    toggle();
    ${JSON.stringify(OWNER_AMOUNTS)}.forEach(function (field) {
      var cents = d[field[2]];
      rwK1Element(field[0]).value = cents == null ? '' : (cents / 100).toFixed(2);
      rwK1Element(field[0]).oninput = reset;
    });
    rwK1Element('ownerEvidence').value = d.evidence || '';
    rwK1Element('holdingPeriod').value = d.holdingPeriod || '';
    rwK1Element('holdingPeriod').onchange = reset;
    ['ownerEvidence', 'name', 'ein', 'clear'].forEach(function (id) { rwK1Element(id).oninput = reset; });
    reviewed.checked = !!d.reviewed;
  }
  function rwK1OwnerInput(body) {
    if (body.entityType !== '1120-S') {
      body.removeOwner = rwK1Element('removeOwner').checked;
      return;
    }
    ${JSON.stringify(OWNER_AMOUNTS)}.forEach(function (field) { body[field[0]] = rwK1Element(field[0]).value; });
    body.holdingPeriod = rwK1Element('holdingPeriod').value;
    body.ownerEvidence = rwK1Element('ownerEvidence').value;
    body.ownerReviewed = rwK1Element('ownerReviewed').checked;
  }
  function rwK1OwnerStatus(review) {
    if (!review) return '';
    if (review.row) {
      var target = review.row.term === 'short' ? 'C · Schedule D line 3' : 'F · Schedule D line 10';
      return ' · Nondividend gain ' + gfMoney(review.row.gainOrLossCents) + ' · Form 8949 box ' + target;
    }
    if (!review.issue) return ' · No distribution gain';
    var amount = review.excessCents == null ? '' : ' · Line 6 excess ' + gfMoney(review.excessCents);
    return amount + ' · Pending · ' + review.issue + ' No distribution gain included.';
  }
  function rwK1Fill(row) {
    var entry = row || {};
    rwK1Element('name').value = entry.entityName || '';
    rwK1Element('type').value = entry.entityType || '1065';
    rwK1OwnerFill(entry);
    rwK1Element('ein').value = '';
    rwK1Element('ein').placeholder = entry.entityEin ? 'Keep ' + rwK1Masked(entry) : '';
    rwK1Element('clear').checked = false;
    rwK1Element('clear').disabled = !entry.entityEin;
    rwK1Element('separate').checked = false;
    rwK1Element('farm').checked = !!entry.farmSelfEmployment;
    rwK1Element('business').value = row ? (row.passiveActivity ? 'passive' : 'active') : '';
    rwK1Element('rental').value = entry.rentalPassiveActivity === false ? 'active' : 'passive';
    document.querySelectorAll('[id^="rw-k1-"][data-k1-key]').forEach(function (el) {
      var cents = Object.hasOwn(entry, el.dataset.k1Value) ? entry[el.dataset.k1Value] : undefined;
      var entered = el.dataset.k1Key === 'ordinary' ? entry.ordinaryReported : el.dataset.k1Key === 'rents' && entry.rentalReported;
      el.value = cents || (cents === 0 && entered === true) ? (cents / 100).toFixed(2) : '';
    });
    document.getElementById('rw-save-k1').textContent = row ? 'Save K-1' : 'Add K-1';
    rwError('rw-k1-error', '');
    rwError('rw-k1-status', '');
  }
  function rwPaintK1(ws) {
    var choice = rwK1Element('choice');
    if (!choice) return;
    var previous = choice.value;
    var rows = ws.individual.scheduleK1s || [];
    var prior = ws.individual.qbiLossCarryforwardCents;
    rwK1Element('prior').textContent = prior ? 'Prior qualified business loss carried in · ' + gfMoney(prior) : '';
    var list = rwK1Element('list');
    list.replaceChildren();
    choice.replaceChildren(new Option('Add a K-1', ''));
    rows.forEach(function (r, i) {
      var label = (i + 1) + '. ' + rwK1Label(r);
      choice.add(new Option(label, r.entryId));
      var line = document.createElement('p');
      line.textContent = label + ' · ' + (r.passiveActivity ? 'Passive' : 'Nonpassive') +
        ' business ' + gfMoney(r.ordinaryBusinessIncomeCents) + ' · ' +
        (r.rentalPassiveActivity ? 'Passive' : 'Nonpassive') + ' rental ' + gfMoney(r.netRentalIncomeCents) +
        rwK1OwnerStatus(r.distributionReview);
      list.appendChild(line);
    });
    choice.value = previous;
    choice.onchange = function () {
      rwK1Fill(rows.find(function (r) { return r.entryId === choice.value; }));
    };
    if (choice.dataset.year !== rwOpenFile || choice.selectedIndex < 0) {
      choice.dataset.year = rwOpenFile;
      choice.value = '';
      choice.onchange();
    }
  }
  function rwSaveK1() {
    var button = document.getElementById('rw-save-k1');
    if (button.disabled) return;
    var body = { action: 'individual-k1', entryId: rwK1Element('choice').value, entityName: rwK1Element('name').value,
      entityType: rwK1Element('type').value, entityEin: rwK1Element('ein').value, clearEin: rwK1Element('clear').checked,
      businessActivity: rwK1Element('business').value, rentalActivity: rwK1Element('rental').value,
      farm: rwK1Element('farm').checked, separateEntry: rwK1Element('separate').checked };
    document.querySelectorAll('[id^="rw-k1-"][data-k1-key]').forEach(function (el) { body[el.dataset.k1Key] = el.value; });
    rwK1OwnerInput(body);
    button.disabled = true;
    rwError('rw-k1-status', '');
    return rwPost('/api/return-workspace/action', body).then(function (data) {
      rwRefresh(data, 'rw-k1-error');
      if (!data || !data.workspace) return;
      var rows = data.workspace.individual.scheduleK1s;
      var choice = rwK1Element('choice');
      choice.value = body.entryId || rows[rows.length - 1].entryId;
      choice.onchange();
      rwError('rw-k1-status', 'K-1 saved for ' + data.workspace.taxYear + '. Choose Add a K-1 to enter another.');
    }).catch(function () {
      rwError('rw-k1-error', 'Could not confirm the save. Check the saved K-1s before retrying.');
    }).finally(function () { button.disabled = false; });
  }
`;
