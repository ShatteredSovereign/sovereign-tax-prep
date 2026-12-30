/** Annual Form 1040 identity and decisions · IRS Forms 1040 (2024, 2025 and 2026), page 1. */
function identityGrid(): string {
  return [
    '<table class="irs-id" style="table-layout:fixed;overflow-wrap:anywhere"><tbody>',
    '<tr><td style="width:42%"><span class="cap">Your first name and middle initial</span><span class="val" id="irs-first-name"></span></td>',
    '<td style="width:32%"><span class="cap">Last name</span><span class="val" id="irs-last-name"></span></td>',
    '<td><span class="cap">Your social security number</span><span class="val" id="irs-ssn"></span></td></tr>',
    '<tr><td><span class="cap">If joint return, spouse\'s first name and middle initial</span><span class="val" id="irs-spouse-first"></span></td>',
    '<td><span class="cap">Last name</span><span class="val" id="irs-spouse-last"></span></td>',
    '<td><span class="cap">Spouse\'s social security number</span><span class="val" id="irs-spouse-ssn"></span></td></tr>',
    '<tr><td><span class="cap">Home address (number and street). If you have a P.O. box, see instructions.</span><span class="val" id="irs-street"></span></td>',
    '<td><span class="cap">Apt. no.</span><span class="val" id="irs-apt"></span></td>',
    `<td><span class="cap">Presidential Election Campaign. Check here if you, or your spouse if filing jointly, want $3 to go to this fund. Checking a box below will not change your tax or refund.</span><span class="val" id="irs-pec-you"></span> <span class="val" id="irs-pec-spouse"></span></td></tr>`,
    '<tr><td><span class="cap">City, town, or post office. If you have a foreign address, also complete spaces below.</span><span class="val" id="irs-city"></span></td>',
    '<td><span class="cap">State</span><span class="val" id="irs-state"></span></td>',
    '<td><span class="cap">ZIP code</span><span class="val" id="irs-zip"></span></td></tr>',
    '<tr><td><span class="cap">Foreign country name</span><span class="val" id="irs-country"></span></td>',
    '<td><span class="cap">Foreign province/state/county</span><span class="val" id="irs-province"></span></td>',
    '<td><span class="cap">Foreign postal code</span><span class="val" id="irs-foreign-postal"></span></td></tr>',
    '</tbody></table>',
  ].join('');
}

/** Retain the print order. The same fields are copied to the detached form without editor controls. */
export function personalHeaderGrid(): string {
  return [
    '<div class="irs-q" id="irs-annual-status" hidden><span id="irs-election"></span> <span id="irs-combat"></span> <span id="irs-deceased"></span> <span id="irs-spouse-deceased"></span> <span id="irs-other"></span></div>',
    identityGrid(),
    '<div id="irs-home-us" class="irs-q" hidden></div>',
    '<div class="irs-status"><strong>Filing Status</strong> Check only one box.',
    '<span id="irs-fs-single"></span><span id="irs-fs-mfj"></span><span id="irs-fs-mfs"></span><span id="irs-fs-hoh"></span><span id="irs-fs-qss"></span>',
    '<strong id="irs-filing-review"></strong><button type="button" id="irs-edit-identity">Edit identity and dependents</button></div>',
    '<div class="irs-q" style="overflow-wrap:anywhere">Spouse name if filing separately <strong id="irs-mfs-name"></strong> · Qualifying child outside the dependent list (HOH or QSS) <strong id="irs-child"></strong>',
    '<br><span id="irs-resident"></span> <strong id="irs-resident-name"></strong></div>',
    '<div class="irs-q"><strong>Digital Assets.</strong> At any time during 2025, did you receive a digital asset as a reward, award or payment for property or services, or sell, exchange or otherwise dispose of one or a financial interest in one? <span id="irs-digital-yes"></span> <span id="irs-digital-no"></span> <strong id="irs-digital-review"></strong></div>',
    '<div class="irs-q" id="irs-authorized" hidden>At filing, are you and your spouse if filing jointly a U.S. citizen, national or alien lawfully authorized to work in the U.S.? You <span id="irs-authorized-you"></span> Spouse <span id="irs-authorized-spouse"></span></div>',
    '<div class="irs-q"><strong>Dependents</strong> <span id="irs-more-dependents"></span> <strong id="irs-dependent-review"></strong></div>',
    '<div id="irs-deps-body"></div>',
    '<div class="irs-q" id="irs-separation" hidden></div>',
  ].join('');
}

/** Paper boxes have no implicit default. The server reconciles the saved answer with current activity. */
export const PERSONAL_FACE_CLIENT = `
  function gfHeaderHtml(id, markup) {
    var node = document.getElementById(id);
    if (node) node.innerHTML = markup;
  }
  function gfHeaderVisible(id, visible) {
    var node = document.getElementById(id);
    if (node) node.hidden = !visible;
  }
  function gfFillNames(face) {
    var t = face.taxpayer || {};
    var s = face.spouse || {};
    var address = t.mailing || {};
    var joint = face.filingStatus === 'mfj';
    var separate = face.filingStatus === 'mfs';
    gfSetText('irs-first-name', t.firstName);
    gfSetText('irs-last-name', t.lastName);
    gfSetText('irs-ssn', t.ssn);
    gfSetText('irs-spouse-first', joint ? s.firstName : '');
    gfSetText('irs-spouse-last', joint ? s.lastName : '');
    gfSetText('irs-spouse-ssn', joint || separate ? s.ssn : '');
    gfSetText('irs-mfs-name', separate ? [s.firstName, s.lastName].filter(Boolean).join(' ') : '');
    gfSetText('irs-street', t.streetAddress);
    gfSetText('irs-apt', address.apartment);
    gfSetText('irs-city', t.city);
    gfSetText('irs-state', t.state);
    gfSetText('irs-zip', t.zip);
    gfSetText('irs-country', address.country);
    gfSetText('irs-province', address.province);
    gfSetText('irs-foreign-postal', address.postalCode);
  }
  function gfHeaderDate(text) {
    return text ? text.slice(5,7) + '/' + text.slice(8) + '/' + text.slice(0,4) : '';
  }
  function gfFilingBoxes(face, header) {
    var modern = face.taxYear >= 2025;
    gfHeaderVisible('irs-annual-status', modern);
    gfHeaderVisible('irs-home-us', modern);
    gfHeaderVisible('irs-separation', modern);
    gfHeaderHtml('irs-election', gfCheckHtml(header.lateElection, 'Filed under section 301.9100-2'));
    gfHeaderHtml('irs-combat', gfCheckHtml(!!header.combatZone, 'Combat zone ' + (header.combatZone || '')));
    gfHeaderHtml('irs-deceased', gfCheckHtml(!!header.deceased, 'Deceased ' + gfHeaderDate(header.deceased)));
    gfHeaderHtml('irs-spouse-deceased', gfCheckHtml(!!header.spouseDeceased, 'Spouse ' + gfHeaderDate(header.spouseDeceased)));
    gfHeaderHtml('irs-other', gfCheckHtml(!!header.other, 'Other ' + (header.other || '')));
    gfHeaderHtml('irs-home-us', gfCheckHtml(header.homeUS, 'Main home in the U.S. for more than half of ' + face.taxYear + ' (both spouses if filing jointly)'));
    gfHeaderHtml('irs-separation', gfCheckHtml(header.separated, 'MFS or HOH · Lived apart from spouse for the last six months or meet legal separation conditions.'));
    gfSetText('irs-child', header.childName);
    gfHeaderHtml('irs-resident', gfCheckHtml(!!header.residentSpouse, 'Treat nonresident or dual-status spouse as a U.S. resident for the full year'));
    gfSetText('irs-resident-name', header.residentSpouse);
  }
  function gfHeaderAnswer(value) {
    return gfCheckHtml(value === 'yes', 'Yes') + ' ' + gfCheckHtml(value === 'no', 'No');
  }
  function gfFillStatus(face) {
    var h = face.annual || {};
    var fs = face.filingStatus;
    var labels = {single:'Single', mfj:'Married filing jointly', mfs:'Married filing separately (MFS)', hoh:'Head of household (HOH)', qss:'Qualifying surviving spouse (QSS)'};
    var needsStatus = gfState.data.liveReturn && h.reviewedStatus !== fs;
    Object.keys(labels).forEach(function (k) {
      gfHeaderHtml('irs-fs-' + k, gfCheckHtml(!needsStatus && fs === k, labels[k]));
    });
    var assumed = Object.hasOwn(labels, fs) ? labels[fs] : 'an unverified status';
    gfSetText('irs-filing-review', needsStatus ? 'Choose this year’s filing status on Identity. Current estimates use ' + assumed + '.' : '');
    gfFilingBoxes(face, h);
    gfHeaderHtml('irs-digital-yes', gfCheckHtml(face.digitalAssetsYes, 'Yes'));
    gfHeaderHtml('irs-digital-no', gfCheckHtml(face.digitalAssetsNo, 'No'));
    gfSetText('irs-digital-review', face.digitalAssetNote);
    gfSetText('rw-digital-source', face.digitalAssetNote);
    gfHeaderHtml('irs-pec-you', gfCheckHtml(face.presidentialCampaignYou, 'You'));
    gfHeaderHtml('irs-pec-spouse', gfCheckHtml(face.presidentialCampaignSpouse, 'Spouse'));
    gfHeaderVisible('irs-authorized', face.taxYear === 2026);
    gfHeaderHtml('irs-authorized-you', gfHeaderAnswer(h.authorized));
    gfHeaderHtml('irs-authorized-spouse', gfHeaderAnswer(h.spouseAuthorized));
    var button = document.getElementById('irs-edit-identity');
    if (button) {
      button.hidden = !gfState.data.liveReturn;
      button.onclick = function () { gfShowForm('wp-identity'); document.getElementById('rw-identity-heading').scrollIntoView(); };
    }
  }
  function gfDependentCredit(row) {
    return gfCheckHtml(row.childTaxCredit, 'Child tax credit') + '<br>' + gfCheckHtml(row.otherDependentCredit, 'Credit for other dependents');
  }
  function gfLegacyDependentTable(rows) {
    var head = '<tr><th>(1) First name / Last name</th><th>(2) Social security number</th><th>(3) Relationship to you</th><th>(4) Credits</th></tr>';
    return head + rows.map(function (row) {
      var name = [row.firstName, row.lastName].filter(Boolean).join(' ');
      return '<tr><td>' + esc(name) + '</td><td>' + esc(row.ssn || '') + '</td><td>' + esc(row.relationship || '') + '</td><td>' + gfDependentCredit(row) + '</td></tr>';
    }).join('');
  }
  function gfDependentTable(rows, offset, year) {
    function line(title, value) {
      return '<tr><th scope="row">' + title + '</th>' + rows.map(function (d, i) {
        return '<td>' + value(d, i) + '</td>';
      }).join('') + '</tr>';
    }
    return line('Dependents', function (d, i) { return '<strong>Dependent ' + (offset + i + 1) + '</strong>'; })
      + line('(1) First name', function (d) { return esc(d.firstName || ''); })
      + line('(2) Last name', function (d) { return esc(d.lastName || ''); })
      + line('(3) SSN', function (d) { return esc(d.ssn || ''); })
      + line('(4) Relationship', function (d) { return esc(d.relationship || ''); })
      + line('(5) Lived with you over half of ' + year, function (d) {
        return gfCheckHtml(d.livedWith, 'Yes') + '<br>' + gfCheckHtml(d.inUS, 'And in the U.S.');
      })
      + line('(6) Check if', function (d) {
        return gfCheckHtml(d.student, 'Full-time student') + '<br>' + gfCheckHtml(d.disabled, 'Permanently and totally disabled');
      })
      + line('(7) Credits', gfDependentCredit);
  }
  function gfFillDependents(face) {
    var deps = face.dependents || [];
    var tables = [];
    for (var i = 0; i < Math.max(1, deps.length); i += 4) {
      var rows = deps.slice(i, i + 4);
      while (rows.length < 4) rows.push({});
      var lines = face.taxYear < 2025 ? gfLegacyDependentTable(rows) : gfDependentTable(rows, i, face.taxYear);
      tables.push('<table class="irs-deps" style="table-layout:fixed;overflow-wrap:anywhere">' +
        (i ? '<caption>Dependents continued</caption>' : '') + '<tbody>' + lines + '</tbody></table>');
    }
    gfHeaderHtml('irs-deps-body', tables.join(''));
    gfHeaderHtml('irs-more-dependents', gfCheckHtml(deps.length > 4, 'More than four dependents'));
    var note = face.dependentCreditsPending ? 'Estimates exclude child, other dependent and earned income credits. Review Schedule 8812 and EIC separately.' : '';
    gfSetText('irs-dependent-review', note);
    gfSetText('irs-credit-review', note);
    gfHeaderVisible('irs-credit-review', !!note);
  }
  function gfFillChecksAndDeps(face) {
    var t = face.taxpayer || {};
    var std = document.getElementById('irs-std-checks');
    if (std) std.innerHTML = '<strong>Standard Deduction</strong> Someone can claim: '
      + gfCheckHtml(!!face.claimedAsDependent, 'You as a dependent') + ' '
      + gfCheckHtml(!!face.spouseClaimedAsDependent, 'Your spouse as a dependent')
      + '. Age/Blindness: ' + gfCheckHtml(!!t.bornBeforeJan2Cutoff, 'You were born before January 2, ' + face.seniorCutoff)
      + ' ' + gfCheckHtml(!!t.blind, 'Are blind')
      + (!face.spouse ? '' : ' ' + gfCheckHtml(face.spouse.bornBeforeJan2Cutoff, 'Spouse was born before January 2, ' + face.seniorCutoff)
        + ' ' + gfCheckHtml(face.spouse.blind, 'Spouse is blind'));
    gfFillDependents(face);
  }
`;
