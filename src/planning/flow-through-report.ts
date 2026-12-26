/**
 * Printable Multi-Owner Entity-to-Owner K-1 Flow-Through Advisory Report.
 * Deterministic, XSS-escaped, zero-external-script print-ready HTML with:
 *  - Executive Entity Scenario Comparison Table (Group-Wide Tax & After-Tax Cash),
 *  - Per-Owner Pro-Forma K-1 Allocation Breakdown with exact-cent reconciliation footer,
 *  - Per-Owner 1040 Impact, Passive NIIT & IRMAA Cliff Alerts,
 *  - Per-Owner Updated Quarterly Estimated Tax Schedule (Q1-Q4 1040-ES + State ES + true-up deltas),
 *  - One-click Print / Save PDF toolbar.
 */
import { formatUsd, type Cents } from '../core/money.ts';
import type {
  EntityFlowThroughResult,
  EntityScenarioOutcome,
  OwnerScenarioOutcome,
} from './flow-through-types.ts';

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
  return cents > 0 ? '+' + formatUsd(cents) : formatUsd(cents);
}

const REPORT_CSS = [
  'body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111827;margin:0;background:#f9fafb;font-size:13px;line-height:1.45;}',
  '.toolbar{position:sticky;top:0;z-index:10;background:#111827;color:#fff;padding:10px 24px;display:flex;justify-content:space-between;align-items:center;}',
  '.toolbar button{background:#2563eb;color:#fff;border:none;border-radius:6px;padding:7px 14px;font-weight:600;cursor:pointer;}',
  '.page{max-width:1080px;margin:20px auto;background:#fff;padding:28px 34px;border-radius:8px;box-shadow:0 1px 3px rgba(0,0,0,.08);}',
  'h1{margin:0 0 4px;font-size:21px;} h2{margin:24px 0 10px;font-size:15px;border-bottom:1px solid #e5e7eb;padding-bottom:4px;}',
  'h3{margin:16px 0 6px;font-size:13.5px;color:#1f2937;} .meta{color:#4b5563;font-size:12px;margin-bottom:14px;}',
  'table{width:100%;border-collapse:collapse;margin:8px 0 14px;} th,td{border:1px solid #e5e7eb;padding:6px 8px;text-align:left;}',
  'th{background:#f3f4f6;font-weight:600;} .num{text-align:right;font-variant-numeric:tabular-nums;}',
  '.hl{background:#eff6ff;font-weight:700;} .foot{background:#f3f4f6;font-weight:700;}',
  '.alert{background:#fef3c7;border-left:4px solid #d97706;padding:6px 10px;margin:6px 0;font-size:12px;}',
  '.scenario-block{margin-top:20px;page-break-inside:avoid;}',
  '@media print{.toolbar{display:none!important;} body{background:#fff;} .page{box-shadow:none;margin:0;padding:12px;}}',
].join('');

function renderExecutiveComparison(result: EntityFlowThroughResult): string {
  const rows = result.allScenarios.map((sc) => {
    const g = sc.groupTotals;
    const delta = sc.isBaseline ? '—' : fmtSignedUsd(g.deltaCombinedTaxVsBaselineCents);
    return '<tr><td><strong>' + esc(sc.name) + '</strong></td>'
      + '<td class="num">' + esc(formatUsd(g.totalIncomeCents)) + '</td>'
      + '<td class="num">' + esc(formatUsd(g.totalFederalTaxCents)) + '</td>'
      + '<td class="num">' + esc(formatUsd(g.totalStateTaxCents)) + '</td>'
      + '<td class="num">' + esc(formatUsd(g.totalNiitCents)) + '</td>'
      + '<td class="num">' + esc(formatUsd(g.totalIrmaaSurchargeCents)) + '</td>'
      + '<td class="num hl">' + esc(formatUsd(g.totalCombinedTaxCents)) + '</td>'
      + '<td class="num">' + esc(delta) + '</td>'
      + '<td class="num hl">' + esc(formatUsd(g.totalNetAfterTaxCashCents)) + '</td></tr>';
  }).join('');
  return '<h2>1. Executive Entity Scenario Comparison (Group-Wide Totals)</h2>'
    + '<table><thead><tr><th>Scenario</th><th class="num">Group Income</th><th class="num">Federal Tax</th>'
    + '<th class="num">Net State Tax</th><th class="num">3.8% NIIT</th><th class="num">IRMAA</th>'
    + '<th class="num">Combined Tax</th><th class="num">Delta vs. Base</th>'
    + '<th class="num">Group After-Tax Cash</th></tr></thead><tbody>' + rows + '</tbody></table>';
}

function renderK1AllocationTable(sc: EntityScenarioOutcome): string {
  const compLabel = sc.k1Batch.ownerK1s[0]?.entityType === '1120-S' ? 'Officer W-2' : 'Guar. Pmts';
  const rows = sc.k1Batch.ownerK1s.map((k) => {
    const comp = k.entityType === '1120-S' ? k.officerSalaryCents : k.guaranteedPaymentsCents;
    return '<tr><td>' + esc(k.ownerName) + '</td>'
      + '<td class="num">' + esc(fmtPct(k.ownershipBps)) + '</td>'
      + '<td>' + (k.isActiveMaterialParticipant ? 'Active' : 'Passive (NIIT)') + '</td>'
      + '<td class="num">' + esc(formatUsd(k.box1OrdinaryIncomeCents)) + '</td>'
      + '<td class="num">' + esc(formatUsd(k.section179Cents)) + '</td>'
      + '<td class="num">' + esc(formatUsd(comp)) + '</td>'
      + '<td class="num">' + esc(formatUsd(k.ltcg1231Cents)) + '</td>'
      + '<td class="num">' + esc(formatUsd(k.qbiW2WagesCents)) + '</td>'
      + '<td class="num">' + esc(formatUsd(k.ptetCreditCents)) + '</td></tr>';
  }).join('');
  const r = sc.k1Batch.reconciliation;
  const totalComp = r.officerSalaryCents + r.guaranteedPaymentsCents;
  const footer = '<tr class="foot"><td colspan="3">Exact-Cent Reconciliation (Sum of K-1s === Entity Total)</td>'
    + '<td class="num">' + esc(formatUsd(r.box1OrdinaryIncomeCents)) + '</td>'
    + '<td class="num">' + esc(formatUsd(r.section179Cents)) + '</td>'
    + '<td class="num">' + esc(formatUsd(totalComp)) + '</td>'
    + '<td class="num">' + esc(formatUsd(r.ltcg1231Cents)) + '</td>'
    + '<td class="num">' + esc(formatUsd(r.qbiW2WagesCents)) + '</td>'
    + '<td class="num">' + esc(formatUsd(r.ptetCreditCents)) + '</td></tr>';
  return '<h3>Pro-Forma Schedule K-1 Allocation — ' + esc(sc.name) + '</h3>'
    + '<table><thead><tr><th>Owner</th><th class="num">Share</th><th>Role</th><th class="num">Box 1 Ord.</th>'
    + '<th class="num">§179 Ded.</th><th class="num">' + esc(compLabel) + '</th><th class="num">§1231 / LTCG</th>'
    + '<th class="num">QBI W-2</th><th class="num">PTET Credit</th></tr></thead>'
    + '<tbody>' + rows + footer + '</tbody></table>';
}

function renderOwner1040Row(o: OwnerScenarioOutcome, isBaseline: boolean): string {
  const delta = isBaseline ? '—' : fmtSignedUsd(o.deltaTaxVsBaselineCents);
  const irmaaNote = o.irmaaCliffCrossed
    ? 'CLIFF (' + o.irmaa.tierLabel + ': ' + formatUsd(o.irmaaHouseholdAnnualCents) + ')'
    : formatUsd(o.irmaaHouseholdAnnualCents);
  return '<tr><td><strong>' + esc(o.ownerName) + '</strong></td>'
    + '<td class="num">' + esc(formatUsd(o.federal.agiCents)) + '</td>'
    + '<td class="num">' + esc(formatUsd(o.federal.qbiDeductionCents)) + '</td>'
    + '<td class="num">' + esc(formatUsd(o.effectiveNiitCents)) + '</td>'
    + '<td class="num">' + esc(formatUsd(o.effectiveFederalTaxCents)) + '</td>'
    + '<td class="num">' + esc(formatUsd(o.netStateTaxCents)) + '</td>'
    + '<td class="num hl">' + esc(formatUsd(o.totalCombinedTaxCents)) + '</td>'
    + '<td class="num">' + esc(delta) + '</td>'
    + '<td class="num">' + esc(fmtPct(o.effectiveRateBps)) + '</td>'
    + '<td>' + esc(irmaaNote) + '</td></tr>';
}

function renderOwner1040Table(sc: EntityScenarioOutcome): string {
  const rows = sc.owners.map((o) => renderOwner1040Row(o, sc.isBaseline)).join('');
  const alerts = sc.owners
    .filter((o) => o.irmaaCliffCrossed || o.passiveK1NiitDeltaCents > 0)
    .map((o) => {
      const notes: string[] = [];
      if (o.irmaaCliffCrossed) notes.push('Crossed Medicare IRMAA cliff (' + o.irmaa.tierLabel + ', ' + formatUsd(o.irmaaHouseholdAnnualCents) + '/yr)');
      if (o.passiveK1NiitDeltaCents > 0) notes.push('Passive K-1 Box 1 triggered ' + formatUsd(o.passiveK1NiitDeltaCents) + ' additional 3.8% NIIT');
      return '<div class="alert"><strong>' + esc(o.ownerName) + ':</strong> ' + esc(notes.join(' · ')) + '</div>';
    }).join('');
  return '<h3>Per-Owner Form 1040 Tax &amp; IRMAA Impact — ' + esc(sc.name) + '</h3>'
    + '<table><thead><tr><th>Owner</th><th class="num">AGI</th><th class="num">QBI Ded.</th>'
    + '<th class="num">3.8% NIIT</th><th class="num">Fed Tax</th><th class="num">Net State</th>'
    + '<th class="num">Combined</th><th class="num">Delta vs. Base</th><th class="num">Eff. Rate</th>'
    + '<th>IRMAA</th></tr></thead><tbody>' + rows + '</tbody></table>' + alerts;
}

function renderOwnerEstimateRow(o: OwnerScenarioOutcome, isBaseline: boolean): string {
  const q = o.quarterlyEstimates.installments;
  const qCells = q.map((inst) => '<td class="num">' + esc(formatUsd(inst.remainingDueCents)) + '</td>').join('');
  const stateRem = o.quarterlyEstimates.stateSchedule?.installments.reduce((a, i) => a + i.remainingDueCents, 0) ?? 0;
  const fedDelta = isBaseline ? '—' : fmtSignedUsd(o.federalRemainingEsDeltaCents);
  const stDelta = isBaseline ? '—' : fmtSignedUsd(o.stateRemainingEsDeltaCents);
  return '<tr><td><strong>' + esc(o.ownerName) + '</strong></td>'
    + '<td>' + esc(o.quarterlyEstimates.selectedMethod) + '</td>'
    + qCells
    + '<td class="num hl">' + esc(formatUsd(o.quarterlyEstimates.remainingRequiredCents)) + '</td>'
    + '<td class="num">' + esc(fedDelta) + '</td>'
    + '<td class="num">' + esc(formatUsd(stateRem)) + '</td>'
    + '<td class="num">' + esc(stDelta) + '</td></tr>';
}

function renderEstimatesTable(sc: EntityScenarioOutcome): string {
  const rows = sc.owners.map((o) => renderOwnerEstimateRow(o, sc.isBaseline)).join('');
  return '<h3>Per-Owner Updated Quarterly Estimated Tax (1040-ES &amp; State ES) — ' + esc(sc.name) + '</h3>'
    + '<table><thead><tr><th>Owner</th><th>Safe Harbor Method</th>'
    + '<th class="num">Q1 Due</th><th class="num">Q2 Due</th><th class="num">Q3 Due</th><th class="num">Q4 Due</th>'
    + '<th class="num">Fed Rem.</th><th class="num">Fed True-Up Δ</th>'
    + '<th class="num">State Rem.</th><th class="num">State True-Up Δ</th></tr></thead>'
    + '<tbody>' + rows + '</tbody></table>';
}

/** Render a deterministic, XSS-escaped, print-ready Multi-Owner Flow-Through Advisory HTML report. */
export function renderFlowThroughReportHtml(result: EntityFlowThroughResult): string {
  const subtitle = 'Entity: ' + result.entityName + ' (Form ' + result.entityType + ') · Tax Year '
    + String(result.taxYear) + ' · ' + String(result.ownerCount) + ' Linked Owner(s)'
    + (result.stateCode ? ' · State: ' + result.stateCode : '');
  const scenarioBlocks = result.allScenarios.map((sc) => (
    '<section class="scenario-block">'
    + renderK1AllocationTable(sc)
    + renderOwner1040Table(sc)
    + renderEstimatesTable(sc)
    + '</section>'
  )).join('');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    + '<title>Entity-to-Owner K-1 Flow-Through Advisory — ' + esc(result.entityName) + '</title>'
    + '<style>' + REPORT_CSS + '</style></head><body>'
    + '<div class="toolbar"><span><strong>Sovereign Tax Prep</strong> · Entity-to-Owner K-1 Flow-Through Advisory</span>'
    + '<button type="button" onclick="window.print()">Print / Save PDF</button></div>'
    + '<main class="page">'
    + '<h1>Entity-to-Owner K-1 Flow-Through &amp; Multi-Owner Estimates</h1>'
    + '<div class="meta">' + esc(subtitle) + '</div>'
    + renderExecutiveComparison(result)
    + '<h2>2. Scenario-by-Scenario K-1, Form 1040 &amp; Quarterly Estimate Schedules</h2>'
    + scenarioBlocks
    + '</main></body></html>';
}
