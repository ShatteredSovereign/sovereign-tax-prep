/** Review the origin of prior passive losses separately from current-year participation. */
export function passiveWorkpaper(dollarField: (id: string, label: string) => string): string {
  return [
    '<article class="support-sheet" data-form-sheet="wp-8582" style="display:none"><h2>Form 8582</h2>',
    '<p class="rw-help">Leave MAGI blank to calculate before limiting losses. Enter signed dollars for an override. Line 6 cannot be negative.</p>',
    '<p class="rw-help">Enter losses as positive amounts. Blank loss fields keep the saved amounts. Enter zero to clear them.</p><div class="form-grid">',
    dollarField('rw-magi', 'MAGI override ($)'), dollarField('rw-pal', 'Total prior suspended losses ($)'),
    dollarField('rw-pal-k1', 'K-1 losses included in total ($)'),
    '<label><input type="checkbox" id="rw-pal-apart" /> Married filing separately and lived apart all year</label></div>',
    '<h3>Prior suspended losses by rental property</h3>',
    '<p class="rw-help">Assign each loss included in the total above once. Use the participation status in the loss year. Confirm this year’s status on Schedule E. Unassigned losses stay in Part V pending review.</p>',
    '<div id="rw-pal-rentals" class="form-grid"></div><button id="rw-save-8582" type="button" class="btn-accent">Save Form 8582</button>',
    '<div class="rw-error" id="rw-8582-error" role="alert"></div><div id="rw-pal-review" role="status"></div>',
    '<div id="rw-pal-result" class="sum-row"></div><div id="rw-pal-allocations"></div></article>',
  ].join('');
}

/** Populate the review from saved properties, preserving edits while other workpapers refresh. */
export const PASSIVE_CLIENT = `
  function rwPriorRentalField(address, label, cents) {
    var amount = cents ? gfMoney(cents).replace(/[$,]/g, '') : '';
    return '<label>' + esc(address) + ' · ' + label + ' ($)<input inputmode="decimal" value="' + amount + '" /></label>';
  }
  function rwAssignedLoss(p) {
    return (p.priorActiveRentalLossCents || 0) + (p.priorOtherRentalLossCents || 0);
  }
  function rwPassiveRows(ws, force) {
    var root = document.getElementById('rw-pal-rentals');
    if (!root) return;
    var data = ws.individual;
    var form = data.form8582 || {};
    var apart = document.getElementById('rw-pal-apart');
    var mfs = data.filingStatus === 'mfs';
    apart.disabled = !mfs;
    if (force || !mfs) apart.checked = mfs && !!form.marriedFilingSeparatelyLivedApart;
    var properties = data.scheduleEProperties;
    var key = JSON.stringify(properties.map(function (p) {
      return [p.propertyAddress, p.rentalId, p.priorActiveRentalLossCents, p.priorOtherRentalLossCents];
    }));
    if (force || root.dataset.rows !== key) {
      root.dataset.rows = key;
      root.innerHTML = properties.map(function (p) {
        return rwPriorRentalField(p.propertyAddress, 'Active participation in loss year', p.priorActiveRentalLossCents) +
          rwPriorRentalField(p.propertyAddress, 'Other prior loss', p.priorOtherRentalLossCents);
      }).join('');
    }
    var k1 = form.priorK1LossCents || 0;
    var field = document.getElementById('rw-pal-k1');
    if (force || field.dataset.saved !== String(k1)) {
      rwFillDollars('', { 'pal-k1': k1 });
      field.dataset.saved = String(k1);
    }
    var assigned = properties.reduce(function (total, p) { return total + rwAssignedLoss(p); }, 0);
    var remainder = data.passiveActivityLossCarryforwardCents - assigned - k1;
    var prompt = remainder < 0 ? 'Assigned amounts exceed the saved total. Review the opening balances.' :
      'Unassigned prior losses in Part V · ' + gfMoney(remainder);
    var detail = properties.filter(rwAssignedLoss).map(function (p) {
      var eligible = p.passiveActivity && p.activeParticipation !== false && (!mfs || form.marriedFilingSeparatelyLivedApart);
      var active = eligible ? p.priorActiveRentalLossCents || 0 : 0;
      var other = rwAssignedLoss(p) - active;
      return '<p>' + esc(p.propertyAddress) +
        (active ? ' · ' + gfMoney(active) + ' · Part IV' : '') +
        (other ? ' · ' + gfMoney(other) + ' · Part V before any former activity offset. Review current participation on Schedule E.' : '') + '</p>';
    });
    document.getElementById('rw-pal-review').innerHTML = '<h3>Saved prior losses</h3>' + detail.join('') +
      '<p>' + esc(prompt) + '</p><p>Prior K-1 losses in Part V · ' + gfMoney(k1) + '</p>';
  }
  function rwPassiveInput() {
    var root = document.getElementById('rw-pal-rentals');
    var properties = JSON.parse(root.dataset.rows || '[]');
    var fields = root.querySelectorAll('input');
    return {
      action: 'support', magi: rwVal('rw-magi'), suspendedPal: rwVal('rw-pal'),
      priorK1Pal: rwVal('rw-pal-k1'), livedApart: rwChecked('rw-pal-apart'),
      priorActiveRentals: properties.map(function (property, index) {
        return {propertyAddress:property[0], rentalId:property[1] || undefined, savedActive:property[2] || 0, savedOther:property[3] || 0,
          amount:fields[index * 2].value, otherAmount:fields[index * 2 + 1].value};
      })
    };
  }
  function rwRentalAllocations(tie) {
    var rows = tie && tie.rentalAllocations || [];
    var html = rows.length ? '<h3>Form 8582 rental detail</h3>' : '';
    html += rows.map(function (r) {
      return '<h4>' + esc(r.propertyAddress) + (r.eligible ? ' · Part IV' : ' · Part V') + '</h4>' +
        (r.formerReleaseCents ? rwSavedAmount('Prior loss used against this property’s nonpassive income', r.formerReleaseCents) : '') +
        rwSavedAmount('Current passive income or loss', r.currentCents) +
        rwSavedAmount('Prior loss entering this part', r.priorCents) +
        (r.eligible ? rwSavedAmount('Part VI allowance applied', r.allowanceCents) : '') +
        rwSavedAmount('Part VII suspended loss', r.suspendedCents);
    }).join('');
    ['gf-8582-rentals', 'rw-pal-allocations'].forEach(function (id) {
      var block = document.getElementById(id);
      if (block) block.innerHTML = html;
    });
  }
  function gfPassiveSkips() {
    var line3 = gfFindBox('f8582:3');
    var result = document.getElementById('rw-pal-result');
    var tie = gfState.data && gfState.data.tieOut;
    rwRentalAllocations(tie);
    var carry = (tie && tie.rows || []).find(function (r) { return r.section === 'Form 8582' && r.line === 'CF'; });
    if (result) result.textContent = carry ? 'Suspended losses carried forward · ' + gfMoney(carry.amountCents) : '';
    if (!line3 || line3.unsupported) return;
    ['4','5','6','7','8','9','10','11'].forEach(function (line) {
      var id = 'f8582:' + line;
      var box = gfFindBox(id);
      var cell = document.querySelector('[data-box="' + id + '"]');
      if (box && box.unsupported && cell) {
        cell.textContent = 'Skip';
        cell.classList.remove('unsupported');
      }
    });
  }
`;
