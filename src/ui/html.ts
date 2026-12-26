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
</main>
<script>${UI_SCRIPT}</script>
</body></html>`;
}
