/** Form-specific Identity workpapers. Annual 1040 boxes never enter a business payload. */
import { escapeHtml } from './brand.ts';

function textField(id: string, label: string, businessOnly = false): string {
  const scope = businessOnly ? ' data-identity="entity"' : '';
  return `<div class="field"${scope}><label for="${id}">${label}</label><input id="${id}" autocomplete="off" /></div>`;
}

const PERSONAL = {
  spouseFirst: 'Spouse first name and middle initial', spouseLast: 'Spouse last name', spouseSsn: 'Spouse SSN',
  removeSpouse: 'Remove the saved spouse record after clearing the name and SSN',
  apartment: 'Apartment number', country: 'Foreign country', province: 'Foreign province, state or county',
  postalCode: 'Foreign postal code', digitalAssets: 'Digital assets · Receipt or disposition this year',
  authorized: 'You', spouseAuthorized: 'Spouse, if filing jointly',
  campaign: 'Campaign fund · You', spouseCampaign: 'Campaign fund · Spouse (joint only)',
  childName: 'Qualifying child who is not your dependent (head of household or surviving spouse)',
  residentSpouse: 'Name of spouse elected to be treated as a U.S. resident for the year (joint only)',
  homeUS: 'Main home in the U.S. for over half the year (both spouses if joint)',
  separated: 'Separate or head of household · lived apart for the last six months or meet the legal separation conditions',
  lateElection: 'Filed under section 301.9100-2', combatZone: 'Combat zone designation',
  deceased: 'Date of death · You', spouseDeceased: 'Date of death · Spouse on joint return', other: 'Other filing notation',
};
const CHECKS = ['campaign', 'spouseCampaign', 'homeUS', 'separated', 'lateElection', 'removeSpouse'];
const ANSWERS = ['authorized', 'spouseAuthorized', 'digitalAssets'];

function control(key: keyof typeof PERSONAL): string {
  const id = 'rw-id-' + key;
  const label = escapeHtml(PERSONAL[key]);
  if (CHECKS.includes(key)) return `<label><input id="${id}" type="checkbox"> ${label}</label>`;
  if (ANSWERS.includes(key)) {
    return `<div class="field"><label for="${id}">${label}</label><select id="${id}"><option value="">Awaiting answer</option><option value="yes">Yes</option><option value="no">No</option></select></div>`;
  }
  if (key === 'deceased' || key === 'spouseDeceased') {
    return `<div class="field"><label for="${id}">${label}</label><input type="date" id="${id}"></div>`;
  }
  return textField(id, label);
}

function fields(...keys: (keyof typeof PERSONAL)[]): string {
  return `<div class="form-grid">${keys.map(control).join('')}</div>`;
}

function personalPaper(): string {
  return [
    '<section data-identity="personal">',
    fields('apartment', 'country', 'province', 'postalCode'),
    '<h3>Spouse and filing status</h3>',
    '<p>Enter spouse details for a joint or separate return. Leave missing SSNs blank. Only SSNs are supported.</p>',
    fields('spouseFirst', 'spouseLast', 'spouseSsn'),
    '<div id="rw-remove-spouse">', fields('removeSpouse'), '</div>',
    fields('childName', 'residentSpouse'), fields('campaign', 'spouseCampaign'),
    '<div id="rw-annual-filing">', fields('homeUS', 'separated'), '</div>',
    '<h3>Digital assets</h3><p>Include rewards, awards, payment for goods or services, sales, exchanges and other dispositions. Holding or buying with cash alone does not establish a Yes.</p>',
    fields('digitalAssets'), '<p id="rw-digital-source"></p>',
    '<div id="rw-authorization"><h3>At filing · U.S. citizen, national or alien lawfully authorized to work in the U.S.</h3>',
    fields('authorized', 'spouseAuthorized'), '</div>',
    '<h3>Dependents</h3><p>Enter each dependent and the boxes supported by this year’s records. These entries do not establish eligibility. Estimates exclude child, other dependent and earned income credits when this list is used.</p>',
    '<div id="rw-dependent-list"></div><button id="rw-add-dependent" type="button">Add dependent</button>',
    '<details id="rw-special-filing"><summary>Special filing instructions</summary>',
    fields('lateElection', 'combatZone', 'other'), fields('deceased', 'spouseDeceased'), '</details>',
    '<p>Check status and answers each year. Only the filing status changes the tax calculation directly. Review elections, statements and any special deductions separately.</p></section>',
  ].join('');
}

/** The first seven personal controls retain their existing action field names. */
export function identityPaper(): string {
  return [
    '<article id="rw-identity-paper" class="support-sheet" data-form-sheet="wp-identity" style="display:none"><h2 id="rw-identity-heading">Identity</h2>',
    '<div class="form-grid" data-identity="personal">',
    textField('rw-first', 'First name and middle initial'), textField('rw-last', 'Last name'), textField('rw-ssn', 'SSN'),
    '<div class="field"><label for="rw-fs">Filing status</label><select id="rw-fs"><option value="">Choose for this year</option><option value="single">Single</option><option value="mfj">Married filing jointly</option><option value="mfs">Married filing separately</option><option value="hoh">Head of household</option><option value="qss">Qualifying surviving spouse</option></select></div>',
    '</div><div class="form-grid" data-identity="entity">',
    textField('rw-entity', 'Entity name'), textField('rw-ein', 'EIN'),
    '</div><div class="form-grid">',
    textField('rw-street', 'Street'), textField('rw-unit', 'Address line 2', true), textField('rw-city', 'City'),
    textField('rw-state', 'State'), textField('rw-zip', 'ZIP or postal code'), textField('rw-country', 'Country', true),
    '</div>', personalPaper(),
    '<button id="rw-save-identity" type="button" class="btn-accent">Save identity</button><div class="rw-error" id="rw-identity-error" role="status"></div></article>',
  ].join('');
}

/** Keep entity addresses separate from individual taxpayer details, even when switching years. */
export const IDENTITY_CLIENT = `
  var rwAnnualControls = ${JSON.stringify(Object.keys(PERSONAL))};
  var rwAnnualChecks = ${JSON.stringify(CHECKS)};
  function rwIdentityChanged() {
    var message = document.getElementById('rw-identity-error');
    message.removeAttribute('data-saved');
    message.textContent = 'Unsaved changes to identity.';
  }
  function rwDependentNumbering(list) {
    Array.from(list.children).forEach(function (card, i) {
      card.querySelector('legend').textContent = 'Dependent ' + (i + 1);
    });
  }
  function rwDependentEditor(list, row, year) {
    var card = document.createElement('fieldset');
    card.style.minWidth = '0';
    card.innerHTML = '<legend></legend><div class="form-grid">'
      + '<label class="field">First name<input name="firstName" autocomplete="off"></label>'
      + '<label class="field">Last name<input name="lastName" autocomplete="off"></label>'
      + '<label class="field">SSN<input name="ssn" autocomplete="off"></label>'
      + '<label class="field">Relationship<input name="relationship"></label></div>'
      + '<div class="form-grid"><label><input type="checkbox" name="livedWith"> Lived with you over half the year</label>'
      + '<label><input type="checkbox" name="inUS"> And in the U.S.</label>'
      + '<label><input type="checkbox" name="student"> Full-time student</label>'
      + '<label><input type="checkbox" name="disabled"> Permanently and totally disabled</label></div>'
      + '<div class="form-grid"><label class="field">Credit box<select name="credit"><option value="">Awaiting review</option>'
      + '<option value="child">Child tax credit</option><option value="other">Credit for other dependents</option>'
      + '<option value="none">Neither</option></select></label><button type="button">Remove dependent</button></div>';
    card.querySelectorAll('input,select').forEach(function (input) {
      if (input.type === 'checkbox') {
        input.checked = row[input.name] === true;
        if (year < 2025) input.parentElement.style.display = 'none';
      } else input.value = row[input.name] || '';
    });
    card.querySelector('button').onclick = function () { card.remove(); rwDependentNumbering(list); rwIdentityChanged(); };
    list.appendChild(card);
    card.querySelector('legend').textContent = 'Dependent ' + list.children.length;
  }
  function rwAnnualBody(year) {
    var fields = Object.create(null);
    fields.taxYear = year;
    rwAnnualControls.forEach(function (key) {
      var input = document.getElementById('rw-id-' + key);
      fields[key] = rwAnnualChecks.includes(key) ? !!input.checked : input.value;
    });
    var list = document.getElementById('rw-dependent-list');
    fields.dependents = Array.from(list.children || []).map(function (card) {
      var row = Object.create(null);
      card.querySelectorAll('input,select').forEach(function (input) {
        row[input.name] = input.type === 'checkbox' ? input.checked : input.value;
      });
      return row;
    });
    return fields;
  }
  function rwIdentityDetails(ws, personal) {
    var year = ws.taxYear;
    var papers = personal ? ws.individual : {};
    var spouse = papers.spouse || {};
    var header = papers.personalHeader && papers.personalHeader.taxYear === year ? papers.personalHeader : {};
    var values = Object.assign(Object.create(null), (papers.taxpayer || {}).mailing, header, {
      spouseFirst:spouse.firstName, spouseLast:spouse.lastName, spouseSsn:spouse.ssn
    });
    rwAnnualControls.forEach(function (key) {
      var input = document.getElementById('rw-id-' + key);
      if (rwAnnualChecks.includes(key)) input.checked = values[key] === true;
      else input.value = values[key] || '';
    });
    document.getElementById('rw-remove-spouse').hidden = !papers.spouse;
    document.getElementById('rw-annual-filing').hidden = year < 2025;
    document.getElementById('rw-authorization').hidden = year < 2026;
    var special = document.getElementById('rw-special-filing');
    special.hidden = year < 2025;
    special.open = !!(values.lateElection || values.combatZone || values.deceased || values.spouseDeceased || values.other);
    var list = document.getElementById('rw-dependent-list');
    list.textContent = '';
    (header.dependents || []).forEach(function (row) { rwDependentEditor(list, row, year); });
    document.getElementById('rw-add-dependent').onclick = function () { rwDependentEditor(list, {}, year); rwIdentityChanged(); };
    document.getElementById('rw-identity-paper').oninput = rwIdentityChanged;
    return header.reviewedStatus === papers.filingStatus ? papers.filingStatus : '';
  }
  function rwShowIdentity(ws) {
    var personal = ws.form === '1040';
    var person = ws.individual.taxpayer;
    var employer = ws.business;
    var addr = employer.address || {};
    var status = rwIdentityDetails(ws, personal);
    var values = personal
      ? {first:person.firstName, last:person.lastName, ssn:person.ssn, street:person.streetAddress, city:person.city,
        state:person.state, zip:person.zip, fs:status}
      : {entity:employer.entityName, ein:employer.ein, street:addr.line1, unit:addr.line2,
        city:addr.city, state:addr.state, zip:addr.postalCode, country:addr.country};
    document.querySelectorAll('[data-identity]').forEach(function (block) {
      var active = block.dataset.identity === (personal ? 'personal' : 'entity');
      block.style.display = active ? '' : 'none';
      block.querySelectorAll('input,select').forEach(function (field) {
        field.disabled = !active;
        if (!active) { field.checked = false; field.value = ''; }
      });
    });
    Object.keys(values).forEach(function (id) {
      var field = document.getElementById('rw-' + id);
      if (field) field.value = values[id] || '';
    });
    var title = document.getElementById('rw-identity-heading');
    if (title) title.textContent = (personal ? 'Taxpayer' : 'Entity') + ' identity · Form ' + ws.form + ' · ' + ws.taxYear;
  }
  function rwIdentityBody(ws) {
    if (ws.form === '1040') {
      return {
        action:'identity', 'individual.taxpayer.firstName':rwVal('rw-first'), 'individual.taxpayer.lastName':rwVal('rw-last'),
        'individual.taxpayer.ssn':rwVal('rw-ssn'), 'individual.taxpayer.streetAddress':rwVal('rw-street'),
        'individual.taxpayer.city':rwVal('rw-city'), 'individual.taxpayer.state':rwVal('rw-state'),
        'individual.taxpayer.zip':rwVal('rw-zip'), 'individual.filingStatus':rwVal('rw-fs'),
        details:rwAnnualBody(ws.taxYear)
      };
    }
    return {
      action:'identity', 'business.entityName':rwVal('rw-entity'), 'business.ein':rwVal('rw-ein'),
      'business.address.line1':rwVal('rw-street'), 'business.address.line2':rwVal('rw-unit'),
      'business.address.city':rwVal('rw-city'), 'business.address.state':rwVal('rw-state'),
      'business.address.postalCode':rwVal('rw-zip'), 'business.address.country':rwVal('rw-country')
    };
  }
  function rwSaveIdentity() {
    var message = document.getElementById('rw-identity-error');
    var ws = gfState.data && gfState.data.workspace;
    if (!message || !ws) return;
    var scope = gfContext(gfState.data);
    message.removeAttribute('data-saved');
    message.textContent = '';
    var submitted = rwIdentityBody(ws);
    var button = document.getElementById('rw-save-identity');
    button.disabled = true;
    rwPost('/api/return-workspace/action', submitted, scope).then(function (data) {
      if (scope !== gfContext(gfState.data)) return;
      rwRefresh(data, 'rw-identity-error');
      if (data && data.workspace && !data.error) {
        if (JSON.stringify(submitted) !== JSON.stringify(rwIdentityBody(ws))) {
          message.textContent = 'Earlier entries saved. Save the latest changes too.';
          return;
        }
        rwShowIdentity(data.workspace);
        var face = gfState.data.returnFace;
        if (submitted.details && submitted.details.digitalAssets === 'no' && face && face.digitalActivityRecorded) {
          message.textContent = 'Identity saved for review. Check the No answer against this year’s digital asset activity.';
          return;
        }
        message.setAttribute('data-saved', 'true');
        message.textContent = submitted.details && !submitted.details.digitalAssets
          ? 'Identity saved. Confirm the digital asset answer for this year.' : 'Identity saved.';
      }
    }).finally(function () { button.disabled = false; });
  }
`;
