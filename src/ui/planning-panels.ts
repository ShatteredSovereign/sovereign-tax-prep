/**
 * Delivery Package, What-If Tax Planning, and Quarterly Estimates HTML panels.
 */

const PACKAGE_PANEL_HTML = [
  '<section id="panel-package" class="card hidden"><h2>Delivery Package — Client / Accountant / Government</h2>',
  '<p class="mono">Builds a pre-collated print-ready binder in exact physical print order, with a dedicated page break per section and voucher.</p>',
  '<div class="form-grid">',
  '<div class="field"><label for="pkg-type">Package Type</label><select id="pkg-type"><option value="client">Client Delivery Package</option><option value="accountant">Accountant Permanent File</option><option value="government">Government Paper-Filing Copy</option></select></div>',
  '<div class="field"><label for="pkg-year">Tax Year</label><select id="pkg-year"><option value="2025">2025</option><option value="2024">2024</option><option value="2026">2026</option></select></div>',
  '<div class="field"><label for="pkg-status">Filing Status</label><select id="pkg-status"><option value="single">Single</option><option value="mfj">MFJ</option><option value="hoh">HOH</option></select></div>',
  '<div class="field"><label for="pkg-state">State</label><input id="pkg-state" value="LA" maxlength="2" /></div>',
  '<div class="field"><label for="pkg-wages">W-2 Wages ($)</label><input id="pkg-wages" type="number" value="90000" /></div>',
  '<div class="field"><label for="pkg-fed">Fed Withheld ($)</label><input id="pkg-fed" type="number" value="13000" /></div>',
  '<div class="field"><label for="pkg-st">State Withheld ($)</label><input id="pkg-st" type="number" value="2500" /></div>',
  '<div class="field"><label for="pkg-name">Taxpayer Name</label><input id="pkg-name" value="Jordan Mercer" /></div>',
  '</div>',
  '<div class="actions"><button id="pkg-generate-btn" class="btn-accent" type="button">Generate Delivery Package</button>',
  '<button id="pkg-print-btn" type="button">One-Click Print / Save PDF</button></div>',
  '<div id="pkg-preview" class="pkg-preview"><div class="mono">Generate a package to preview the collated binder.</div></div>',
  '</section>',
].join('');

const WHATIF_PANEL_HTML = [
  '<section id="panel-whatif" class="card hidden"><h2>What-If Tax Planning — Side-by-Side Scenarios</h2>',
  '<p class="mono">Compare business exit, Roth conversion (IRMAA cliff), S-Corp reasonable compensation, and K-1 flow-through against a baseline return.</p>',
  '<div class="form-grid">',
  '<div class="field"><label for="wi-kind">Planner</label><select id="wi-kind"><option value="exit">Business Exit / Sale</option><option value="roth">Roth IRA Conversion Ladder</option><option value="entity">S-Corp Reasonable Compensation</option><option value="flow-through">Pass-Through K-1 Flow-Through</option></select></div>',
  '<div class="field"><label for="wi-year">Tax Year</label><select id="wi-year"><option value="2025">2025</option><option value="2026">2026</option></select></div>',
  '<div class="field"><label for="wi-status">Filing Status</label><select id="wi-status"><option value="mfj">MFJ</option><option value="single">Single</option><option value="hoh">HOH</option></select></div>',
  '<div class="field"><label for="wi-state">State</label><input id="wi-state" value="LA" maxlength="2" /></div>',
  '<div class="field"><label for="wi-wages">Baseline W-2 Wages ($)</label><input id="wi-wages" type="number" value="180000" /></div>',
  '<div class="field"><label for="wi-sale">Exit Sale Price ($)</label><input id="wi-sale" type="number" value="1000000" /></div>',
  '<div class="field"><label for="wi-basis">Stock / Asset Basis ($)</label><input id="wi-basis" type="number" value="500000" /></div>',
  '<div class="field"><label for="wi-ira">Traditional IRA Balance ($)</label><input id="wi-ira" type="number" value="250000" /></div>',
  '<div class="field"><label for="wi-profit">Business Profit ($)</label><input id="wi-profit" type="number" value="200000" /></div>',
  '<div class="field"><label for="wi-salary">S-Corp Officer Salary ($)</label><input id="wi-salary" type="number" value="80000" /></div>',
  '</div>',
  '<button id="wi-run-btn" class="btn-accent" type="button">Run What-If Comparison</button>',
  '<div id="wi-cards" class="cmp-grid" style="margin-top:12px;"><div class="mono">Run a planner to see formatted comparison cards and tax deltas.</div></div>',
  '</section>',
].join('');

const ESTIMATES_PANEL_HTML = [
  '<section id="panel-estimates" class="card hidden"><h2>Quarterly Estimated Tax — 1040-ES + State ES</h2>',
  '<p class="mono">100%/110% prior-year safe harbor, 90% current-year, Form 2210 Schedule AI annualized income, and mid-year true-up.</p>',
  '<div class="form-grid">',
  '<div class="field"><label for="es-year">Tax Year</label><select id="es-year"><option value="2025">2025</option><option value="2026">2026</option><option value="2024">2024</option></select></div>',
  '<div class="field"><label for="es-status">Filing Status</label><select id="es-status"><option value="single">Single</option><option value="mfj">MFJ</option><option value="hoh">HOH</option></select></div>',
  '<div class="field"><label for="es-state">State</label><input id="es-state" value="LA" maxlength="2" /></div>',
  '<div class="field"><label for="es-py-agi">Prior-Year AGI ($)</label><input id="es-py-agi" type="number" value="120000" /></div>',
  '<div class="field"><label for="es-py-tax">Prior-Year Tax ($)</label><input id="es-py-tax" type="number" value="18000" /></div>',
  '<div class="field"><label for="es-cy-tax">Current-Year Projected Tax ($)</label><input id="es-cy-tax" type="number" value="22000" /></div>',
  '<div class="field"><label for="es-wh">Projected Withholding ($)</label><input id="es-wh" type="number" value="8000" /></div>',
  '<div class="field"><label for="es-st-py">State Prior-Year Tax ($)</label><input id="es-st-py" type="number" value="3200" /></div>',
  '<div class="field"><label for="es-st-cy">State Current-Year Tax ($)</label><input id="es-st-cy" type="number" value="3600" /></div>',
  '<div class="field"><label for="es-q1">Q1 Paid ($)</label><input id="es-q1" type="number" value="0" /></div>',
  '<div class="field"><label for="es-q2">Q2 Paid ($)</label><input id="es-q2" type="number" value="0" /></div>',
  '<div class="field"><label for="es-ai">Annualize Q1 Income ($)</label><input id="es-ai" type="number" value="0" /></div>',
  '</div>',
  '<button id="es-run-btn" class="btn-accent" type="button">Calculate Quarterly Estimates</button>',
  '<div id="es-summary" class="mono" style="margin-top:12px;">Calculate to see safe-harbor method, required annual payment, and Q1–Q4 vouchers.</div>',
  '<div id="es-vouchers" class="cmp-grid" style="margin-top:12px;"></div>',
  '</section>',
].join('');

/** Render Delivery Package, What-If, and Quarterly Estimates panels. */
export function renderPlanningPanelsHtml(): string {
  return PACKAGE_PANEL_HTML + WHATIF_PANEL_HTML + ESTIMATES_PANEL_HTML;
}
