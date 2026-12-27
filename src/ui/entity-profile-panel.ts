/**
 * Entity profile panel: load shared entity-profile.json and autofill metadata
 * so preparers do not re-type legal name, address, or state.
 */
import { escapeHtml } from './brand.ts';
import type { EntityProfileAutofill, MaskedEntityProfile } from '../profile/entity-profile-types.ts';

function fieldValue(value: string | undefined): string {
  return value === undefined || value === '' ? '' : escapeHtml(value);
}

function profileField(profile: MaskedEntityProfile | null, key: 'legalName' | 'dbaName' | 'einMasked' | 'entityType'): string {
  if (profile === null) return '';
  return fieldValue(profile[key]);
}

function autofillField(autofill: EntityProfileAutofill | null, key: 'streetAddress' | 'city' | 'state' | 'postalCode'): string {
  if (autofill === null) return '';
  return fieldValue(autofill[key]);
}

function statusLine(profile: MaskedEntityProfile | null): string {
  if (profile === null) return 'Not loaded: No entity-profile.json loaded';
  return `Loaded: ${escapeHtml(profile.legalName)}`;
}

function inputField(id: string, label: string, value: string, extra = ''): string {
  return `<div class="field"><label for="${id}">${label}</label><input id="${id}" value="${value}"${extra} /></div>`;
}

/** Render the Entity Profile tab. Values are HTML-escaped; TINs arrive pre-masked. */
export function renderEntityProfilePanelHtml(
  profile: MaskedEntityProfile | null = null,
  autofill: EntityProfileAutofill | null = null,
): string {
  const ein = profileField(profile, 'einMasked') || '**-***XXXX';
  return [
    '<section id="panel-entity" class="card hidden">',
    '<h2>Shared Entity Profile <span class="mono">sovereign.entity-profile.v1</span></h2>',
    '<p class="mono">Load entity-profile.json to autofill legal name, address, and state without re-typing. EIN values stay masked.</p>',
    `<div id="entity-profile-status" class="mono">${statusLine(profile)}</div>`,
    '<div class="form-grid" style="margin-top:12px;">',
    inputField('ep-legal', 'Legal Name', profileField(profile, 'legalName')),
    inputField('ep-dba', 'DBA Name', profileField(profile, 'dbaName')),
    inputField('ep-ein', 'EIN (masked)', ein, ' readonly'),
    inputField('ep-type', 'Entity Type', profileField(profile, 'entityType')),
    inputField('ep-street', 'Street', autofillField(autofill, 'streetAddress')),
    inputField('ep-city', 'City', autofillField(autofill, 'city')),
    inputField('ep-state', 'State', autofillField(autofill, 'state'), ' maxlength="2"'),
    inputField('ep-zip', 'Postal Code', autofillField(autofill, 'postalCode')),
    '</div>',
    '<button id="entity-profile-reload" class="btn-accent" type="button">Reload entity-profile.json</button>',
    '</section>',
  ].join('');
}

/** Browser script that fetches the masked profile and autofills compute + entity fields. */
export const ENTITY_PROFILE_CLIENT_SCRIPT = `
  function setVal(id, value) {
    var el = document.getElementById(id);
    if (el && value) el.value = value;
  }
  function applyEntityAutofill(data) {
    var fill = data && data.autofill ? data.autofill : null;
    var profile = data && data.profile ? data.profile : null;
    var status = document.getElementById('entity-profile-status');
    if (!data || !data.loaded || !profile) {
      if (status) status.textContent = 'Not loaded: place entity-profile.json in the data directory or start stax ui --entity-profile <path>.';
      return;
    }
    if (status) status.textContent = 'Loaded: ' + String(profile.legalName || '');
    setVal('ep-legal', profile.legalName);
    setVal('ep-dba', profile.dbaName);
    setVal('ep-ein', profile.einMasked || '**-***XXXX');
    setVal('ep-type', profile.entityType);
    if (fill) {
      setVal('ep-street', fill.streetAddress);
      setVal('ep-city', fill.city);
      setVal('ep-state', fill.state);
      setVal('ep-zip', fill.postalCode);
      setVal('qc-state', fill.state);
    }
  }
  async function loadEntityProfile() {
    try {
      var res = await fetch('/api/entity-profile');
      applyEntityAutofill(await res.json());
    } catch (_) {
      applyEntityAutofill(null);
    }
  }
  var entityReload = document.getElementById('entity-profile-reload');
  if (entityReload) entityReload.addEventListener('click', function () { void loadEntityProfile(); });
  void loadEntityProfile();
`;
