/**
 * Standalone Local Web UI HTML (Obsidian / Deep-Purple / Gold / Emerald palette + 4-pointed Sovereign Crown).
 */
import { PACKAGE_VERSION } from '../cli/update-notice.ts';
import { BUNDLED_TERMS_TEXT, TERMS_VERSION } from '../compliance/terms.ts';
import { escapeXml } from '../mef/generator.ts';

const UI_CSS = [
  ':root { --bg:#0b0a10; --surface:#141221; --surface-2:#1d1930; --border:#2f284d; --purple:#7c3aed; --gold:#d4af37; --emerald:#10b981; --text:#f3f1f8; --muted:#a69ec0; }',
  '* { box-sizing:border-box; }',
  'body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--text); }',
  'header { display:flex; align-items:center; justify-content:space-between; padding:14px 24px; background:var(--surface); border-bottom:1px solid var(--border); }',
  '.brand { display:flex; align-items:center; gap:12px; } .brand img { width:32px; height:32px; border-radius:6px; }',
  '.brand h1 { margin:0; font-size:18px; color:var(--gold); letter-spacing:0.4px; }',
  '.badge { font-size:11px; padding:3px 8px; border-radius:999px; background:rgba(16,185,129,0.15); color:var(--emerald); border:1px solid rgba(16,185,129,0.35); }',
  'main { max-width:1120px; margin:24px auto; padding:0 20px; display:grid; gap:20px; }',
  '.card { background:var(--surface); border:1px solid var(--border); border-radius:10px; padding:18px 20px; }',
  '.card h2 { margin:0 0 12px 0; font-size:15px; color:var(--gold); }',
  '.grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:12px; }',
  'label { display:flex; flex-direction:column; gap:4px; font-size:12px; color:var(--muted); }',
  'input,select { background:var(--surface-2); border:1px solid var(--border); color:var(--text); padding:8px 10px; border-radius:6px; font-size:14px; }',
  'button { background:linear-gradient(135deg,var(--purple),#5b21b6); color:#fff; border:1px solid var(--gold); padding:9px 16px; border-radius:6px; font-weight:600; cursor:pointer; }',
  'pre { background:#09080f; border:1px solid var(--border); padding:12px; border-radius:6px; overflow-x:auto; font-size:12px; color:#d8d2ec; }',
  '.muted { color:var(--muted); font-size:12px; }',
].join('\n');

const UI_SCRIPT = `
document.getElementById('acceptTermsBtn').addEventListener('click', async () => {
  const acceptedBy = document.getElementById('acceptedBy').value || 'Local User';
  const res = await fetch('/api/terms/accept', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ acceptedBy, accepted: true }) });
  const data = await res.json();
  document.getElementById('termsStatus').textContent = res.ok ? 'Accepted (' + data.termsVersion + ')' : data.error;
});
document.getElementById('computeBtn').addEventListener('click', async () => {
  const payload = {
    taxYear: Number(document.getElementById('taxYear').value),
    filingMode: document.getElementById('filingMode').value,
    filingStatus: document.getElementById('filingStatus').value,
    stateCode: document.getElementById('stateCode').value,
    wagesDollars: Number(document.getElementById('wages').value),
    fedWithheldDollars: Number(document.getElementById('fedWithheld').value),
    stateWithheldDollars: Number(document.getElementById('stateWithheld').value),
  };
  const res = await fetch('/api/quick-compute', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  document.getElementById('output').textContent = JSON.stringify(await res.json(), null, 2);
});
`;

/** Operation `renderWebUiHtml`. */
export function renderWebUiHtml(): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Sovereign Tax Prep — Standalone &amp; Suite Module</title><style>${UI_CSS}</style></head>
<body>
<header>
  <div class="brand">
    <img src="/icon.png" alt="Sovereign 4-pointed Crown Emblem" />
    <div><h1>Sovereign Tax Prep</h1><div class="muted">v${PACKAGE_VERSION} · Standalone &amp; sovereign.module.v1 · Zero Telemetry</div></div>
  </div>
  <span class="badge">Phase 1 IRS Software Developer (Local Only)</span>
</header>
<main>
  <section class="card" id="terms-card">
    <h2>Terms of Use Clickwrap (Version ${escapeXml(TERMS_VERSION)})</h2>
    <pre>${escapeXml(BUNDLED_TERMS_TEXT)}</pre>
    <div style="display:flex;gap:10px;align-items:center;margin-top:10px;">
      <input id="acceptedBy" placeholder="Your Full Name / CPA Name" />
      <button id="acceptTermsBtn" type="button">I Accept Terms &amp; Unlock</button>
      <span id="termsStatus" class="muted"></span>
    </div>
  </section>
  <section class="card">
    <h2>Quick Federal Form 1040 + Wave 1 State Calculator</h2>
    <div class="grid">
      <label>Tax Year<select id="taxYear"><option value="2025">2025 (FINAL)</option><option value="2024">2024 (FINAL)</option><option value="2026">2026 (DRAFT)</option></select></label>
      <label>Filing Mode<select id="filingMode"><option value="diy">DIY / Self-Prepared (Self-Select PIN)</option><option value="cpa">CPA / Paid Preparer (PTIN + EFIN + 8879)</option></select></label>
      <label>Filing Status<select id="filingStatus"><option value="single">Single</option><option value="mfj">Married Filing Jointly</option><option value="hoh">Head of Household</option><option value="mfs">Married Filing Separately</option></select></label>
      <label>State<select id="stateCode"><option value="LA">LA — Louisiana (IT-540)</option><option value="TX">TX — Texas</option><option value="WA">WA — Washington</option><option value="FL">FL — Florida</option><option value="TN">TN — Tennessee</option></select></label>
      <label>W-2 Wages ($)<input id="wages" type="number" value="95000" /></label>
      <label>Federal Withheld ($)<input id="fedWithheld" type="number" value="14500" /></label>
      <label>State Withheld ($)<input id="stateWithheld" type="number" value="2800" /></label>
    </div>
    <div style="margin-top:14px;"><button id="computeBtn" type="button">Compute Return + MeF Preview</button></div>
    <pre id="output" style="margin-top:12px;">Click "Compute Return + MeF Preview" to run local deterministic calculation.</pre>
  </section>
${COMPLIANCE_PANEL_HTML}
</main>
<script>${UI_SCRIPT}
${COMPLIANCE_PANEL_SCRIPT}</script>
</body></html>`;
}

// Compliance panel markup + browser script: generate engagement letters, section 7216 consents,
// and GLBA notices, list consent status, and check the consent gate. The panel never signs a consent.

/** HTML for the compliance documents & consents panel. */
export const COMPLIANCE_PANEL_HTML = `
  <section class="card" id="compliance-card">
    <h2>Compliance Documents &amp; IRC &sect;7216 Consents</h2>
    <p class="muted">Generates draft engagement letters (AICPA SSTS 2024, Circular 230), separate IRC &sect;7216 consents with the mandatory Rev. Proc. 2013-14 language, and the GLBA privacy notice. Signing an engagement letter is never &sect;7216 consent. Cloud AI calls carrying client return information are blocked unless a valid signed consent is on file.</p>
    <div class="grid">
      <label>Document<select id="cmpDoc"><option value="engagement">Engagement letter</option><option value="consent">IRC &sect;7216 consent (cloud AI disclosure)</option><option value="glba">GLBA privacy notice</option></select></label>
      <label>Engagement type<select id="cmpKind"><option value="individual-1040">Individual Form 1040</option><option value="business-entity">Business / Entity</option><option value="cas-payroll">Bookkeeping / CAS + Payroll</option></select></label>
      <label>Format<select id="cmpFormat"><option value="markdown">Markdown</option><option value="html">Printable HTML</option><option value="text">Plain text</option></select></label>
      <label>Firm name<input id="cmpFirm" value="Example CPA Firm" /></label>
      <label>Firm email<input id="cmpFirmEmail" value="office@example.com" /></label>
      <label>Client / taxpayer name<input id="cmpClient" value="Jane Doe" /></label>
      <label>Tax year<input id="cmpYear" type="number" value="2026" /></label>
      <label>Cloud AI recipients (;-separated)<input id="cmpRecipients" value="OpenAI, L.L.C." /></label>
    </div>
    <div style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap;">
      <button id="cmpGenerateBtn" type="button">Generate Document</button>
      <button id="cmpStatusBtn" type="button">List Consent Status</button>
      <button id="cmpGateBtn" type="button">Check Cloud AI Consent Gate</button>
    </div>
    <pre id="cmpOutput" style="margin-top:12px;white-space:pre-wrap;">Generated documents and consent status appear here.</pre>
  </section>`;

/** Browser script for the compliance panel. */
export const COMPLIANCE_PANEL_SCRIPT = `
(function () {
  const val = (id) => document.getElementById(id).value;
  const out = (text) => { document.getElementById('cmpOutput').textContent = text; };
  const firm = () => ({ firmId: 'local-firm', firmName: val('cmpFirm'), firmEmail: val('cmpFirmEmail'), sharesBeyondExceptions: false });
  function payload() {
    const doc = val('cmpDoc');
    const year = Number(val('cmpYear'));
    if (doc === 'glba') return { noticeYear: year, annual: true, cloudAiUsed: true, firm: firm() };
    if (doc === 'consent') return {
      kind: 'disclose', disclosureContext: 'other', taxpayerKind: 'form1040', firm: firm(), clientId: val('cmpClient'),
      taxpayerName: val('cmpClient'), taxYears: [year], recipients: val('cmpRecipients').split(';').map((s) => s.trim()).filter(Boolean),
      purposeCode: 'cloud-ai-assist', entireReturn: false, includesUnmaskedSsn: false, offshorePossible: true, medium: 'electronic', cloudAi: true,
    };
    const kind = val('cmpKind');
    const base = {
      kind, firm: firm(), signerName: 'Preparer', signerTitle: 'CPA', engagementDate: new Date().toISOString().slice(0, 10),
      taxYear: year, stateReturns: ['Louisiana Form IT-540'], feeStructure: 'our standard hourly rates', paymentTerms: 'Payment is due upon receipt.',
      documentDueDate: (year + 1) + '-03-01', retentionYears: 7, portalName: 'the secure client portal', cloudAiEnabled: true,
    };
    if (kind === 'business-entity') return Object.assign(base, { client: { clientId: val('cmpClient'), clientName: val('cmpClient'), entityName: val('cmpClient'), entityType: 'LLC', authorizedSignerName: val('cmpClient'), authorizedSignerTitle: 'Member' }, scope: { forms: ['1065'] } });
    if (kind === 'cas-payroll') return Object.assign(base, { client: { clientId: val('cmpClient'), clientName: val('cmpClient') }, periodDescription: 'the ' + year + ' calendar year', bookkeepingScope: 'monthly bookkeeping', payrollScope: 'payroll processing', scope: { bookkeeping: true, payroll: true } });
    return Object.assign(base, { client: { clientId: val('cmpClient'), clientName: val('cmpClient') } });
  }
  document.getElementById('cmpGenerateBtn').addEventListener('click', async () => {
    const res = await fetch('/api/compliance/' + val('cmpDoc'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: payload(), format: val('cmpFormat') }) });
    const data = await res.json();
    if (!res.ok) { out('Error: ' + data.error); return; }
    if (data.format === 'html') { const w = window.open('', '_blank'); if (w) { w.document.write(data.content); w.document.close(); } }
    out(data.format === 'html' ? 'Opened printable HTML in a new tab. SHA-256: ' + data.canonicalTextSha256 : data.content);
  });
  document.getElementById('cmpStatusBtn').addEventListener('click', async () => {
    const res = await fetch('/api/compliance/consents?firmId=local-firm');
    const data = await res.json();
    if (!data.integrityOk) { out('Consent ledger integrity failure: records cannot be trusted.'); return; }
    out(data.rows.length === 0 ? 'Missing: no signed section 7216 consents on file.' : data.rows.map((r) => r.consentId + ' | ' + r.kind + ' | ' + r.purposeCode + ' | TY ' + r.taxYears.join(',') + ' | ' + r.recipients.join('; ') + ' | expires ' + r.expiresOn + ' | ' + r.status).join('\n'));
  });
  document.getElementById('cmpGateBtn').addEventListener('click', async () => {
    const req = { firmId: 'local-firm', clientId: val('cmpClient'), taxpayerKind: 'form1040', taxYear: Number(val('cmpYear')), provider: 'openai', purposeCode: 'cloud-ai-assist', endpointHost: 'api.openai.com', now: new Date().toISOString() };
    const res = await fetch('/api/compliance/gate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) });
    const data = await res.json();
    out('Cloud AI (OpenAI) gate for ' + req.clientId + ': ' + (data.allowed ? 'ALLOWED (' + data.reason + ')' : 'BLOCKED (' + data.reason + ')'));
  });
})();
`;
