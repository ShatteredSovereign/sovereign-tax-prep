/**
 * Printable Client Tax Planning Advisory Report (deterministic, zero external scripts).
 * Produces a self-contained print-ready HTML document with executive summary, side-by-side
 * scenario comparison table (tabular-nums), IRMAA/NIIT/QBI callouts, quarterly estimated
 * payment schedule, plain-English CPA advisory takeaways, and one-click Print / Save PDF toolbar.
 */
import { formatUsd, type Cents } from '../core/money.ts';
import type {
  PlanningReportInput, QuarterlyEstimatesResult, ScenarioComparisonMatrix, ScenarioComparisonRow,
} from './types.ts';

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtPct(bps: number): string {
  return (bps / 100).toFixed(2) + '%';
}

function fmtSignedUsd(cents: Cents): string {
  if (cents > 0) return '+' + formatUsd(cents);
  return formatUsd(cents);
}

interface MetricSpec {
  readonly label: string;
  readonly highlight?: boolean;
  readonly render: (row: ScenarioComparisonRow) => string;
}

const MATRIX_ROWS: readonly MetricSpec[] = [
  { label: 'Total Income', render: (r) => formatUsd(r.totalIncomeCents) },
  { label: 'Adjusted Gross Income (AGI)', render: (r) => formatUsd(r.agiCents) },
  { label: 'Standard / Itemized Deduction', render: (r) => formatUsd(r.deductionAmountCents) },
  { label: 'QBI (§199A) Deduction', render: (r) => formatUsd(r.qbiDeductionCents) },
  { label: 'QBI Phase-Out Impact', render: (r) => formatUsd(r.qbiPhaseoutImpactCents) },
  { label: 'Taxable Income', render: (r) => formatUsd(r.taxableIncomeCents) },
  { label: 'Regular Federal Income Tax', render: (r) => formatUsd(r.regularFederalTaxCents) },
  { label: 'Preferential LTCG / QD Tax', render: (r) => formatUsd(r.preferentialLtcgTaxCents) },
  { label: '3.8% NIIT (Form 8960)', render: (r) => formatUsd(r.niitCents) },
  { label: '0.9% Additional Medicare Tax', render: (r) => formatUsd(r.additionalMedicareTaxCents) },
  { label: 'Self-Employment Tax', render: (r) => formatUsd(r.selfEmploymentTaxCents) },
  { label: 'State Income Tax', render: (r) => formatUsd(r.stateTaxCents) },
  { label: 'Total Combined Tax', highlight: true, render: (r) => formatUsd(r.totalCombinedTaxCents) },
  { label: 'Effective Tax Rate', render: (r) => fmtPct(r.effectiveRateBps) },
  { label: 'Marginal Ordinary Bracket', render: (r) => fmtPct(r.marginalBracketBps) },
  { label: 'Delta vs. Baseline ($)', render: (r) => (r.isBaseline ? '—' : fmtSignedUsd(r.deltaTaxVsBaselineCents)) },
  { label: 'Net After-Tax Cash in Pocket', highlight: true, render: (r) => formatUsd(r.netAfterTaxCashInPocketCents) },
];

function renderExecutiveCards(matrix: ScenarioComparisonMatrix): string {
  const bestCash = matrix.allRows.reduce(
    (best, row) => (row.netAfterTaxCashInPocketCents > best.netAfterTaxCashInPocketCents ? row : best),
    matrix.baseline,
  );
  const lowestTax = matrix.allRows.reduce(
    (best, row) => (row.totalCombinedTaxCents < best.totalCombinedTaxCents ? row : best),
    matrix.baseline,
  );
  const cards = [
    { label: 'Baseline Combined Tax', value: formatUsd(matrix.baseline.totalCombinedTaxCents), sub: fmtPct(matrix.baseline.effectiveRateBps) + ' effective' },
    { label: 'Lowest-Tax Option', value: formatUsd(lowestTax.totalCombinedTaxCents), sub: lowestTax.name },
    { label: 'Highest Net Cash in Pocket', value: formatUsd(bestCash.netAfterTaxCashInPocketCents), sub: bestCash.name },
    { label: 'Scenarios Modeled', value: String(matrix.allRows.length), sub: 'TY ' + String(matrix.taxYear) + ' · ' + matrix.filingStatus.toUpperCase() },
  ];
  return '<section class="kpi-grid">' + cards.map((c) => (
    '<div class="kpi"><div class="kpi-label">' + esc(c.label) + '</div>'
    + '<div class="kpi-val num">' + esc(c.value) + '</div>'
    + '<div class="kpi-sub">' + esc(c.sub) + '</div></div>'
  )).join('') + '</section>';
}

function renderComparisonTable(matrix: ScenarioComparisonMatrix): string {
  const headerCells = matrix.allRows.map((r) => '<th class="num">' + esc(r.name) + '</th>').join('');
  const bodyRows = MATRIX_ROWS.map((spec) => {
    const cls = spec.highlight ? ' class="row-hi"' : '';
    const cells = matrix.allRows.map((r) => '<td class="num">' + esc(spec.render(r)) + '</td>').join('');
    return '<tr' + cls + '><td>' + esc(spec.label) + '</td>' + cells + '</tr>';
  }).join('\n');
  return '<h2>Side-by-Side Scenario Comparison</h2><table><thead><tr><th>Tax Metric</th>'
    + headerCells + '</tr></thead><tbody>' + bodyRows + '</tbody></table>';
}

function collectRowCallouts(row: ScenarioComparisonRow): readonly string[] {
  const out: string[] = row.advisories.map((adv) => row.name + ': ' + adv);
  if (row.niitCents > 0) out.push(row.name + ': 3.8% Net Investment Income Tax (Form 8960) triggered (' + formatUsd(row.niitCents) + ').');
  if (row.qbiPhaseoutImpactCents > 0) out.push(row.name + ': §199A QBI deduction reduced by ' + formatUsd(row.qbiPhaseoutImpactCents) + ' due to income phase-out.');
  return out;
}

function renderCallouts(matrix: ScenarioComparisonMatrix, extraWarnings?: readonly string[]): string {
  const collected = [...(extraWarnings ?? []), ...matrix.allRows.flatMap(collectRowCallouts)];
  if (collected.length === 0) return '';
  const items = collected.map((w) => '<li>' + esc(w) + '</li>').join('');
  return '<section class="callout"><h2>IRMAA, NIIT &amp; Planning Callouts</h2><ul>' + items + '</ul></section>';
}

function renderEstimatesSection(estimates?: QuarterlyEstimatesResult): string {
  if (!estimates) return '';
  const fedRows = estimates.installments.map((q) => (
    '<tr><td>Q' + String(q.quarter) + '</td><td>' + esc(q.dueDate) + '</td><td>' + esc(q.formLabel) + '</td>'
    + '<td class="num">' + esc(formatUsd(q.scheduledAmountCents)) + '</td>'
    + '<td class="num">' + esc(formatUsd(q.actualPaidCents)) + '</td>'
    + '<td class="num">' + esc(formatUsd(q.remainingDueCents)) + '</td>'
    + '<td>' + esc(q.status.toUpperCase()) + '</td></tr>'
  )).join('');
  const stateRows = estimates.stateSchedule
    ? estimates.stateSchedule.installments.map((q) => (
      '<tr><td>Q' + String(q.quarter) + '</td><td>' + esc(q.dueDate) + '</td><td>' + esc(q.formLabel) + '</td>'
      + '<td class="num">' + esc(formatUsd(q.scheduledAmountCents)) + '</td>'
      + '<td class="num">' + esc(formatUsd(q.actualPaidCents)) + '</td>'
      + '<td class="num">' + esc(formatUsd(q.remainingDueCents)) + '</td>'
      + '<td>' + esc(q.status.toUpperCase()) + '</td></tr>'
    )).join('')
    : '';
  return '<h2>Quarterly Estimated Tax Payment Schedule (' + esc(estimates.selectedMethod) + ')</h2>'
    + '<p>Required Annual Payment: <strong>' + esc(formatUsd(estimates.requiredAnnualPaymentCents)) + '</strong>'
    + ' · Net Remaining Required: <strong>' + esc(formatUsd(estimates.remainingRequiredCents)) + '</strong></p>'
    + '<table><thead><tr><th>Qtr</th><th>Due Date</th><th>Form</th><th class="num">Scheduled</th><th class="num">Paid</th><th class="num">Remaining Due</th><th>Status</th></tr></thead>'
    + '<tbody>' + fedRows + stateRows + '</tbody></table>';
}

function renderTakeaways(takeaways?: readonly string[]): string {
  if (!takeaways || takeaways.length === 0) return '';
  return '<section class="takeaways"><h2>CPA Advisory Takeaways</h2><ul>'
    + takeaways.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></section>';
}

const REPORT_CSS = [
  'body{font-family:system-ui,-apple-system,sans-serif;color:#111827;margin:28px;line-height:1.45;font-size:13px;}',
  '.toolbar{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;background:#0f172a;color:#fff;border-radius:6px;margin-bottom:20px;}',
  '.toolbar button{background:#2563eb;color:#fff;border:0;padding:8px 14px;border-radius:4px;font-weight:600;cursor:pointer;}',
  'h1{font-size:21px;margin:0 0 6px 0;border-bottom:2px solid #0f172a;padding-bottom:6px;}',
  'h2{font-size:15px;margin:22px 0 8px 0;color:#0f172a;}',
  '.meta{color:#4b5563;margin:0 0 16px 0;}',
  '.kpi-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:14px 0;}',
  '.kpi{border:1px solid #d1d5db;border-radius:6px;padding:10px;background:#f9fafb;}',
  '.kpi-label{font-size:11px;text-transform:uppercase;color:#6b7280;}',
  '.kpi-val{font-size:17px;font-weight:700;margin-top:4px;}',
  '.kpi-sub{font-size:11px;color:#4b5563;margin-top:2px;}',
  'table{width:100%;border-collapse:collapse;margin-top:6px;font-size:12px;}',
  'th,td{border:1px solid #d1d5db;padding:6px 8px;text-align:left;}',
  'th{background:#f3f4f6;font-weight:600;}',
  '.num{text-align:right;font-variant-numeric:tabular-nums;}',
  '.row-hi{background:#eff6ff;font-weight:700;}',
  '.callout{border-left:4px solid #d97706;background:#fffbeb;padding:10px 14px;margin-top:16px;}',
  '.takeaways{border-left:4px solid #2563eb;background:#f8fafc;padding:10px 14px;margin-top:16px;}',
  '.footer{margin-top:24px;font-size:11px;color:#6b7280;border-top:1px solid #e5e7eb;padding-top:8px;}',
  '@media print{.no-print{display:none!important;}body{margin:10mm;}}',
].join('\n');

/** Render a deterministic, zero-external-script, print-ready HTML Client Tax Planning Advisory Report. */
export function renderPlanningReportHtml(input: PlanningReportInput): string {
  const firm = input.firmName ? esc(input.firmName) : 'Sovereign Tax Prep Advisory';
  const preparer = input.preparerName ? ' | Preparer: ' + esc(input.preparerName) : '';
  const datePart = input.preparedDate ? ' | Prepared: ' + esc(input.preparedDate) : '';
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8" />',
    '<title>' + esc(input.title) + ' — ' + esc(input.clientName) + '</title>',
    '<style>',
    REPORT_CSS,
    '</style>',
    '</head>',
    '<body>',
    '<div class="toolbar no-print"><span>' + firm + ' — Client Tax Planning Advisory Report</span><button type="button" onclick="window.print()">Print / Save PDF</button></div>',
    '<h1>' + esc(input.title) + '</h1>',
    '<p class="meta"><strong>Client:</strong> ' + esc(input.clientName)
      + ' | <strong>Tax Year:</strong> ' + String(input.matrix.taxYear)
      + ' | <strong>Filing Status:</strong> ' + esc(input.matrix.filingStatus.toUpperCase())
      + (input.matrix.stateCode ? ' | <strong>State:</strong> ' + esc(input.matrix.stateCode) : '')
      + preparer + datePart + '</p>',
    renderExecutiveCards(input.matrix),
    renderComparisonTable(input.matrix),
    renderCallouts(input.matrix, input.warnings),
    renderEstimatesSection(input.estimates),
    renderTakeaways(input.takeaways),
    '<p class="footer">Generated locally by Sovereign Tax Prep (Infinite Systems LLC) — Zero telemetry, deterministic planning projection. Not legal advice; review assumptions with your CPA before executing transactions.</p>',
    '</body>',
    '</html>',
  ].join('\n') + '\n';
}
