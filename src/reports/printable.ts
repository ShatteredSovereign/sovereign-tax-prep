/**
 * Print-Ready HTML/PDF-Ready Paper File Generator for Form 1040 & State Returns (e.g. LA IT-540).
 */
import { formatUsd } from '../core/money.ts';
import type { Form1040Result } from '../federal/types.ts';
import { escapeXml } from '../mef/generator.ts';
import type { StateIndividualResult } from '../states/types.ts';

/** Operation `renderPrintableReturnHtml`. */
export function renderPrintableReturnHtml(params: {
  readonly taxpayerName: string;
  readonly federal: Form1040Result;
  readonly state?: StateIndividualResult;
  readonly copyLabel: 'CLIENT COPY' | 'ACCOUNTANT / PREPARER COPY' | 'PAPER FILE COPY';
}): string {
  const rows = params.federal.trace
    .map(
      (t) =>
        `<tr><td>${escapeXml(t.form)}</td><td>${escapeXml(t.line)}</td><td>${escapeXml(t.label)}</td><td class="num">${escapeXml(formatUsd(t.amountCents))}</td><td>${escapeXml(t.irsCitation)}</td></tr>`,
    )
    .join('\n');

  const stateSection = params.state
    ? `<h2>State Return — ${escapeXml(params.state.stateCode)} ${escapeXml(params.state.formId)} (${params.state.packStatus})</h2>
<table>
  <tr><th>State AGI</th><th>Deduction</th><th>Taxable</th><th>State Tax</th><th>Payments</th><th>Refund / Due</th></tr>
  <tr>
    <td class="num">${escapeXml(formatUsd(params.state.stateAgiCents))}</td>
    <td class="num">${escapeXml(formatUsd(params.state.stateDeductionCents))}</td>
    <td class="num">${escapeXml(formatUsd(params.state.stateTaxableIncomeCents))}</td>
    <td class="num">${escapeXml(formatUsd(params.state.stateTaxCents))}</td>
    <td class="num">${escapeXml(formatUsd(params.state.stateWithholdingAndPaymentsCents))}</td>
    <td class="num">${escapeXml(params.state.refundCents > 0 ? `Refund ${formatUsd(params.state.refundCents)}` : `Due ${formatUsd(params.state.amountOwedCents)}`)}</td>
  </tr>
</table>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${params.federal.taxYear} Form 1040 — ${escapeXml(params.taxpayerName)} (${escapeXml(params.copyLabel)})</title>
<style>
  body { font-family: system-ui, sans-serif; color: #111; margin: 24px; line-height: 1.4; }
  h1 { font-size: 20px; border-bottom: 2px solid #222; padding-bottom: 6px; }
  h2 { font-size: 16px; margin-top: 24px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; }
  th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; }
  th { background: #f4f4f6; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .badge { display: inline-block; padding: 2px 8px; border: 1px solid #333; font-size: 11px; font-weight: 700; }
  @media print { body { margin: 12mm; } }
</style>
</head>
<body>
  <span class="badge">${escapeXml(params.copyLabel)}</span>
  <h1>${params.federal.taxYear} U.S. Individual Income Tax Return — Form 1040 (${escapeXml(params.federal.packMeta.status)})</h1>
  <p><strong>Taxpayer:</strong> ${escapeXml(params.taxpayerName)} | <strong>Filing Status:</strong> ${escapeXml(params.federal.filingStatus.toUpperCase())} | <strong>Mode:</strong> ${escapeXml(params.federal.filingMode.toUpperCase())}</p>
  <table>
    <thead><tr><th>Form</th><th>Line</th><th>Description</th><th class="num">Amount</th><th>IRS Citation</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  ${stateSection}
  <p style="margin-top:24px;font-size:11px;color:#555;">Generated locally by Sovereign Tax Prep (Infinite Systems LLC) — Zero telemetry, Infinite Systems Source-Available License 1.0. Review every line before filing.</p>
</body>
</html>`;
}
