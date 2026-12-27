/**
 * Local License & Updates panel. The raw SOV1 key is never echoed back into HTML.
 */
import type { ActiveLicenseStatus } from '../support/license-store.ts';
import { escapeHtml } from './brand.ts';

export type { ActiveLicenseStatus } from '../support/license-store.ts';
export { LICENSE_PERPETUAL_NOTICE } from '../support/license-store.ts';

export const LICENSE_PANEL_ID = 'panel-license';

function row(label: string, value: string): string {
  return `<div class="mono">${escapeHtml(label)}: ${escapeHtml(value)}</div>`;
}

/** Renders PII-free license status plus a CSRF-protected activation form. */
export function renderLicensePanelHtml(status: ActiveLicenseStatus, csrf: string): string {
  return [
    `<section id="${LICENSE_PANEL_ID}" class="card hidden">`,
    '<h2>License &amp; Updates</h2>',
    '<p class="mono">Offline Ed25519 SOV1 activation. This panel never phones home and never prints the raw key or email.</p>',
    '<div id="license-status">',
    row('Status', status.status),
    row('Tier', status.tier),
    row('License type', status.licenseType),
    row('Entitled through', status.entitledThrough ?? 'null'),
    row('SKU', status.productSku ?? 'null'),
    row('Key fingerprint', status.keyFingerprint ?? 'null'),
    `<p class="mono">${escapeHtml(status.notice)}</p>`,
    '</div>',
    `<form id="license-activate-form" method="post" action="/api/license">`,
    `<input type="hidden" name="csrf" id="license-csrf" value="${escapeHtml(csrf)}" />`,
    '<div class="field"><label for="license-key">SOV1 license key</label>',
    '<input id="license-key" name="licenseKey" type="password" autocomplete="off" maxlength="4096" required /></div>',
    '<button type="submit" class="btn-accent">Activate license</button></form>',
    '<pre id="license-out" class="out" style="margin-top:12px;">Paste a SOV1 key to activate this install offline.</pre>',
    '</section>',
  ].join('');
}

/** Browser script that posts the activation form to `/api/license` with the CSRF header. */
export const LICENSE_CLIENT_SCRIPT = `
  function licenseCsrf() {
    var meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? (meta.getAttribute('content') || '') : '';
  }
  function renderLicenseStatus(status) {
    var box = document.getElementById('license-status');
    if (!box || !status) return;
    box.innerHTML = '<div class="mono">Status: ' + esc(status.status || 'community') + '</div>'
      + '<div class="mono">Tier: ' + esc(status.tier || 'free') + '</div>'
      + '<div class="mono">License type: ' + esc(status.licenseType || 'community') + '</div>'
      + '<div class="mono">Entitled through: ' + esc(status.entitledThrough == null ? 'null' : status.entitledThrough) + '</div>'
      + '<div class="mono">SKU: ' + esc(status.productSku == null ? 'null' : status.productSku) + '</div>'
      + '<div class="mono">Key fingerprint: ' + esc(status.keyFingerprint == null ? 'null' : status.keyFingerprint) + '</div>'
      + '<p class="mono">' + esc(status.notice || '') + '</p>';
  }
  var licenseForm = document.getElementById('license-activate-form');
  if (licenseForm) {
    licenseForm.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var input = document.getElementById('license-key');
      var out = document.getElementById('license-out');
      var key = input && input.value ? input.value : '';
      try {
        var res = await fetch('/api/license', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-sovereign-csrf': licenseCsrf() },
          body: JSON.stringify({ licenseKey: key })
        });
        var data = await res.json();
        if (input) input.value = '';
        if (!res.ok) {
          if (out) out.textContent = data && data.error ? data.error : 'License activation failed.';
          return;
        }
        renderLicenseStatus(data);
        if (out) out.textContent = 'License activated. Fingerprint ' + (data.keyFingerprint || '');
      } catch (err) {
        if (out) out.textContent = err instanceof Error ? err.message : 'License activation failed.';
      }
    });
  }
`;
