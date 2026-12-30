/** These labels are static. Personal and entity controls never share an identity payload. */
function textField(id: string, label: string, businessOnly = false): string {
  const scope = businessOnly ? ' data-identity="entity"' : '';
  return `<div class="field"${scope}><label for="${id}">${label}</label><input id="${id}" /></div>`;
}

/** Show one address grid, with extra mailing fields for business returns. */
export function identityPaper(): string {
  return [
    '<article class="support-sheet" data-form-sheet="wp-identity" style="display:none"><h2 id="rw-identity-heading">Identity</h2>',
    '<div class="form-grid" data-identity="personal">',
    textField('rw-first', 'First name'), textField('rw-last', 'Last name'), textField('rw-ssn', 'SSN'),
    '<div class="field"><label for="rw-fs">Filing status</label><select id="rw-fs"><option value="single">Single</option><option value="mfj">Married filing jointly</option><option value="mfs">Married filing separately</option><option value="hoh">Head of household</option><option value="qss">Qualifying surviving spouse</option></select></div>',
    '</div><div class="form-grid" data-identity="entity">',
    textField('rw-entity', 'Entity name'), textField('rw-ein', 'EIN'),
    '</div><div class="form-grid">',
    textField('rw-street', 'Street'), textField('rw-unit', 'Address line 2', true), textField('rw-city', 'City'),
    textField('rw-state', 'State'), textField('rw-zip', 'ZIP or postal code'), textField('rw-country', 'Country', true),
    '</div><button id="rw-save-identity" type="button" class="btn-accent">Save identity</button><div class="rw-error" id="rw-identity-error" role="status"></div></article>',
  ].join('');
}

/** Keep entity addresses separate from individual taxpayer details, even when switching years. */
export const IDENTITY_CLIENT = `
  function rwShowIdentity(ws) {
    var personal = ws.form === '1040';
    var person = ws.individual.taxpayer;
    var employer = ws.business;
    var addr = employer.address || {};
    var values = personal
      ? {first:person.firstName, last:person.lastName, ssn:person.ssn, street:person.streetAddress, city:person.city,
        state:person.state, zip:person.zip, fs:ws.individual.filingStatus}
      : {entity:employer.entityName, ein:employer.ein, street:addr.line1, unit:addr.line2,
        city:addr.city, state:addr.state, zip:addr.postalCode, country:addr.country};
    document.querySelectorAll('[data-identity]').forEach(function (block) {
      var active = block.dataset.identity === (personal ? 'personal' : 'entity');
      block.style.display = active ? '' : 'none';
      block.querySelectorAll('input,select').forEach(function (field) { field.disabled = !active; });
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
        'individual.taxpayer.zip':rwVal('rw-zip'), 'individual.filingStatus':rwVal('rw-fs')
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
    rwPost('/api/return-workspace/action', rwIdentityBody(ws), scope).then(function (data) {
      if (scope !== gfContext(gfState.data)) return;
      rwRefresh(data, 'rw-identity-error');
      if (data && data.workspace && !data.error) {
        message.setAttribute('data-saved', 'true');
        message.textContent = 'Identity saved.';
      }
    });
  }
`;
