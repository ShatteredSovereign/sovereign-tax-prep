/**
 * Deterministic pre-collated HTML section renderers (exact physical print order).
 * Each section, signature form, payment/estimated voucher, and K-1 owner packet
 * renders as its own page-break-separated <section data-section="..."> block.
 */
import { formatUsd } from '../core/money.ts';
import type { StateIndividualResult } from '../states/types.ts';
import { escapeHtml, formatBpsPercent } from './masking.ts';
import type {
  AccountantCopyPackage,
  ClientDeliveryPackage,
  FeeInvoiceSummary,
  GovernmentCopyPackage,
  GovernmentMailingSlip,
  K1OwnerPacket,
  PaymentVoucherItem,
  SignatureAuthorizationItem,
} from './types.ts';

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function renderTransmittalSection(pkg: ClientDeliveryPackage): string {
  const t = pkg.transmittalLetter;
  const bankLine = t.bankConfirmation
    ? `<p><strong>Bank Confirmation:</strong> ${escapeHtml(t.bankConfirmation.transferType)} (${escapeHtml(t.bankConfirmation.accountType)}) — Routing ${escapeHtml(t.bankConfirmation.routingMasked)}, Account ${escapeHtml(t.bankConfirmation.accountMasked)}, Amount ${escapeHtml(formatUsd(t.bankConfirmation.amountCents))}</p>`
    : '';
  const instr = t.instructions.map((i) => `<li>${escapeHtml(i)}</li>`).join('');
  return `<section class="page-section" data-section="transmittal-letter">
  <h2>Transmittal Letter</h2>
  <p><strong>${escapeHtml(t.firm.name)}</strong> — ${escapeHtml(t.firm.addressLines.join(', '))} | ${escapeHtml(t.firm.email)} | ${escapeHtml(t.firm.domain)}</p>
  <p><strong>Taxpayer:</strong> ${escapeHtml(t.taxpayerName)} (${escapeHtml(t.taxpayerTinMasked)}) | <strong>Tax Year:</strong> ${t.taxYear} | <strong>Filing Status:</strong> ${escapeHtml(t.filingStatus.toUpperCase())}</p>
  <p><strong>Federal Outcome:</strong> ${escapeHtml(t.outcomeType.toUpperCase())} — ${escapeHtml(formatUsd(t.outcomeAmountCents))} | <strong>Due Date:</strong> ${escapeHtml(t.filingDueDate)}</p>
  ${bankLine}
  <ul>${instr}</ul>
  <p>${escapeHtml(t.estimatedTaxSummary)}</p>
  <p class="signoff">${escapeHtml(t.closingSignOff)}</p>
</section>`;
}

function renderChecklistSection(pkg: ClientDeliveryPackage): string {
  const rows = pkg.actionChecklist
    .map(
      (item) =>
        `<tr><td>${escapeHtml(item.category.toUpperCase())}</td><td>${escapeHtml(item.title)}</td><td>${escapeHtml(item.dueDate)}</td><td class="num">${item.amountCents !== null ? escapeHtml(formatUsd(item.amountCents)) : '—'}</td><td>${escapeHtml(item.status)}</td></tr>`,
    )
    .join('');
  return `<section class="page-section" data-section="action-checklist">
  <h2>Front-Page Action Checklist — What to Sign, Pay, and Mail</h2>
  <table><thead><tr><th>Category</th><th>Action</th><th>Due Date</th><th class="num">Amount</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>
</section>`;
}

function renderComparisonSection(pkg: ClientDeliveryPackage): string {
  const c = pkg.twoYearComparison;
  const priorHdr = c.priorTaxYear !== null ? String(c.priorTaxYear) : 'Prior Year';
  const rows = c.rows
    .map((r) => {
      const prior = r.priorYearCents !== null ? formatUsd(r.priorYearCents) : '—';
      const diff = r.varianceCents !== null ? formatUsd(r.varianceCents) : '—';
      const pct = r.varianceBps !== null ? formatBpsPercent(r.varianceBps) : '—';
      return `<tr><td>${escapeHtml(r.metric)}</td><td class="num">${escapeHtml(prior)}</td><td class="num">${escapeHtml(formatUsd(r.currentYearCents))}</td><td class="num">${escapeHtml(diff)}</td><td class="num">${escapeHtml(pct)}</td></tr>`;
    })
    .join('');
  return `<section class="page-section" data-section="two-year-comparison">
  <h2>Two-Year Tax Comparison (${escapeHtml(priorHdr)} vs. ${c.currentTaxYear})</h2>
  <p><strong>Effective Rate:</strong> ${escapeHtml(formatBpsPercent(c.currentEffectiveRateBps))} | <strong>Marginal Bracket:</strong> ${escapeHtml(formatBpsPercent(c.currentMarginalRateBps))}</p>
  <table><thead><tr><th>Metric</th><th class="num">${escapeHtml(priorHdr)}</th><th class="num">${c.currentTaxYear}</th><th class="num">Variance ($)</th><th class="num">Variance (%)</th></tr></thead><tbody>${rows}</tbody></table>
</section>`;
}

function renderSignatureFormPage(sig: SignatureAuthorizationItem): string {
  const id = `signature-form:${slug(sig.jurisdiction)}:${slug(sig.form)}`;
  return `<section class="page-section" data-section="${escapeHtml(id)}">
  <h2>${escapeHtml(sig.form)} — ${escapeHtml(sig.title)} (${escapeHtml(sig.jurisdiction)})</h2>
  <p><strong>Status:</strong> ${escapeHtml(sig.status)} | <strong>Required:</strong> ${sig.required ? 'Yes' : 'No'}</p>
  <p>${escapeHtml(sig.instructions)}</p>
  <div class="sig-line">Taxpayer Signature: _______________________________ &nbsp;&nbsp; Date: ______________</div>
</section>`;
}

function renderVoucherPage(v: PaymentVoucherItem, kind: 'balance-due-voucher' | 'estimated-voucher'): string {
  const suffix = kind === 'estimated-voucher' ? `:${slug(v.quarter ?? 'q')}` : '';
  const id = `${kind}:${slug(v.jurisdiction)}:${slug(v.form)}${suffix}`;
  const title = v.quarter ? `${v.form} — ${v.quarter} Estimated Tax Voucher` : `${v.form} — Balance Due Payment Voucher`;
  return `<section class="page-section" data-section="${escapeHtml(id)}">
  <h2>${escapeHtml(title)} (${escapeHtml(v.jurisdiction)})</h2>
  <div class="voucher-card">
    <p><strong>Due Date:</strong> ${escapeHtml(v.dueDate)} | <strong>Amount Due:</strong> ${escapeHtml(formatUsd(v.amountCents))}</p>
    <p><strong>Payable To:</strong> ${escapeHtml(v.payableTo)}</p>
    <p><strong>Mail To:</strong> ${escapeHtml(v.mailingAddress.join(', '))}</p>
    <p><strong>Memo:</strong> ${escapeHtml(v.memo)}</p>
  </div>
</section>`;
}

function renderReturnLinesSection(
  sectionId: string,
  title: string,
  lines: readonly { form: string; line: string; label: string; amountCents: number; irsCitation: string }[],
): string {
  const rows = lines
    .map((l) => `<tr><td>${escapeHtml(l.form)}</td><td>${escapeHtml(l.line)}</td><td>${escapeHtml(l.label)}</td><td class="num">${escapeHtml(formatUsd(l.amountCents))}</td><td>${escapeHtml(l.irsCitation)}</td></tr>`)
    .join('');
  return `<section class="page-section" data-section="${escapeHtml(sectionId)}">
  <h2>${escapeHtml(title)}</h2>
  <table><thead><tr><th>Form</th><th>Line</th><th>Description</th><th class="num">Amount</th><th>Citation</th></tr></thead><tbody>${rows}</tbody></table>
</section>`;
}

function renderStateReturnSection(sectionId: string, title: string, state: StateIndividualResult): string {
  const outcome = state.refundCents > 0 ? `Refund ${formatUsd(state.refundCents)}` : `Due ${formatUsd(state.amountOwedCents)}`;
  return `<section class="page-section" data-section="${escapeHtml(sectionId)}">
  <h2>${escapeHtml(title)} — ${escapeHtml(state.stateCode)} ${escapeHtml(state.formId)}</h2>
  <table>
    <thead><tr><th>State AGI</th><th>Deduction</th><th>Taxable Income</th><th>State Tax</th><th>Payments</th><th>Outcome</th></tr></thead>
    <tbody><tr>
      <td class="num">${escapeHtml(formatUsd(state.stateAgiCents))}</td>
      <td class="num">${escapeHtml(formatUsd(state.stateDeductionCents))}</td>
      <td class="num">${escapeHtml(formatUsd(state.stateTaxableIncomeCents))}</td>
      <td class="num">${escapeHtml(formatUsd(state.stateTaxCents))}</td>
      <td class="num">${escapeHtml(formatUsd(state.stateWithholdingAndPaymentsCents))}</td>
      <td class="num">${escapeHtml(outcome)}</td>
    </tr></tbody>
  </table>
</section>`;
}

function renderCarryforwardSection(pkg: ClientDeliveryPackage): string {
  const cf = pkg.carryforwardSummary;
  const rows = cf.items
    .map((i) => `<tr><td>${escapeHtml(i.label)}</td><td>${escapeHtml(i.irsReference)}</td><td class="num">${escapeHtml(formatUsd(i.amountCents))}</td><td>${escapeHtml(i.notes)}</td></tr>`)
    .join('');
  return `<section class="page-section" data-section="carryforward-summary">
  <h2>Carryforward Summary (${cf.fromTaxYear} &rarr; ${cf.toTaxYear})</h2>
  ${rows ? `<table><thead><tr><th>Item</th><th>Reference</th><th class="num">Amount</th><th>Notes</th></tr></thead><tbody>${rows}</tbody></table>` : '<p>No carryforwards recorded.</p>'}
</section>`;
}

/** Render a single isolated K-1 owner packet as its own fresh page section. */
export function renderK1OwnerHtmlSection(k1: K1OwnerPacket, index = 0): string {
  return `<section class="page-section" data-section="k1-owner-packet:${index}">
  <h2>Schedule K-1 (${escapeHtml(k1.entityForm)}) — ${escapeHtml(k1.ownerName)}</h2>
  <p><strong>Entity:</strong> ${escapeHtml(k1.entityName)} (${escapeHtml(k1.entityEinMasked)}) | <strong>Owner TIN:</strong> ${escapeHtml(k1.ownerTinMasked)} | <strong>Ownership:</strong> ${escapeHtml(k1.ownershipPercentLabel)}</p>
  <table>
    <thead><tr><th>K-1 Item</th><th class="num">Amount</th></tr></thead>
    <tbody>
      <tr><td>Ordinary Business Income</td><td class="num">${escapeHtml(formatUsd(k1.ordinaryBusinessIncomeCents))}</td></tr>
      <tr><td>Interest Income</td><td class="num">${escapeHtml(formatUsd(k1.interestIncomeCents))}</td></tr>
      <tr><td>Dividends</td><td class="num">${escapeHtml(formatUsd(k1.dividendsCents))}</td></tr>
      <tr><td>Guaranteed Payments</td><td class="num">${escapeHtml(formatUsd(k1.guaranteedPaymentsCents))}</td></tr>
      <tr><td>Distributions</td><td class="num">${escapeHtml(formatUsd(k1.distributionsCents))}</td></tr>
    </tbody>
  </table>
</section>`;
}

function renderFeeInvoiceSection(fee: FeeInvoiceSummary): string {
  return `<section class="page-section" data-section="fee-invoice-summary">
  <h2>Professional Fee &amp; Invoice Summary</h2>
  <p><strong>Invoice #:</strong> ${escapeHtml(fee.invoiceNumber)} | <strong>Issued:</strong> ${escapeHtml(fee.issuedDate)} | <strong>Due:</strong> ${escapeHtml(fee.dueDate)}</p>
  <p><strong>Amount:</strong> ${escapeHtml(formatUsd(fee.amountCents))} | <strong>Status:</strong> ${escapeHtml(fee.status.toUpperCase())}</p>
</section>`;
}

/** Render all pre-collated sections for a Client Delivery Package in exact physical print order. */
export function renderClientHtmlSections(pkg: ClientDeliveryPackage): string {
  const sections: string[] = [
    renderTransmittalSection(pkg),
    renderChecklistSection(pkg),
    renderComparisonSection(pkg),
    ...pkg.signatureAndPaymentPacket.signatureForms.map(renderSignatureFormPage),
    ...pkg.signatureAndPaymentPacket.balanceDueVouchers.map((v) => renderVoucherPage(v, 'balance-due-voucher')),
    ...pkg.signatureAndPaymentPacket.estimatedTaxVouchers.map((v) => renderVoucherPage(v, 'estimated-voucher')),
    renderReturnLinesSection('federal-return-copy', `Client Copy — ${pkg.returnCopy.federalForm}`, pkg.returnCopy.federalLines),
  ];
  if (pkg.returnCopy.stateReturn?.hasIndividualIncomeTax) {
    sections.push(renderStateReturnSection('state-return-copy', 'Client Copy — State Return', pkg.returnCopy.stateReturn));
  }
  sections.push(renderCarryforwardSection(pkg));
  pkg.k1OwnerPackets.forEach((k1, idx) => sections.push(renderK1OwnerHtmlSection(k1, idx)));
  if (pkg.feeInvoiceSummary) sections.push(renderFeeInvoiceSection(pkg.feeInvoiceSummary));
  return sections.join('\n');
}

/** Render internal firm permanent-file sections for an Accountant Copy. */
export function renderAccountantHtmlSections(pkg: AccountantCopyPackage): string {
  const wp = pkg.internalWorkpapers;
  const wpRows = wp.workpaperIndex.map((w) => `<tr><td>${escapeHtml(w.id)}</td><td>${escapeHtml(w.title)}</td><td>${escapeHtml(w.filename)}</td><td>${w.attached ? 'Attached' : 'Pending'}</td></tr>`).join('');
  const ovRows = wp.overrides.map((o) => `<tr><td>${escapeHtml(o.form)} ${escapeHtml(o.line)}</td><td class="num">${escapeHtml(formatUsd(o.computedCents))}</td><td class="num">${escapeHtml(formatUsd(o.overrideCents))}</td><td>${escapeHtml(o.reason)}</td><td>${escapeHtml(o.preparer)}</td></tr>`).join('');
  const noteRows = wp.reviewNotes.map((n) => `<tr><td>${escapeHtml(n.form)} ${escapeHtml(n.line)}</td><td>${escapeHtml(n.status)}</td><td>${escapeHtml(n.author)}</td><td>${escapeHtml(n.note)}</td><td>${n.carryForwardToNextYear ? 'Yes' : 'No'}</td></tr>`).join('');
  const memoRows = wp.researchMemos.map((m) => `<tr><td>${escapeHtml(m.memoId)}</td><td>${escapeHtml(m.title)}</td><td>${escapeHtml(m.citation)}</td><td>${escapeHtml(m.conclusionSummary)}</td></tr>`).join('');
  return [
    renderClientHtmlSections(pkg.clientPackage),
    `<section class="page-section" data-section="accountant-workpaper-index"><h2>Internal Workpaper Index</h2>${wpRows ? `<table><thead><tr><th>ID</th><th>Title</th><th>File</th><th>Status</th></tr></thead><tbody>${wpRows}</tbody></table>` : '<p>No workpapers indexed.</p>'}</section>`,
    `<section class="page-section" data-section="accountant-override-audit"><h2>Override Audit Summary</h2>${ovRows ? `<table><thead><tr><th>Line</th><th class="num">Computed</th><th class="num">Override</th><th>Reason</th><th>Preparer</th></tr></thead><tbody>${ovRows}</tbody></table>` : '<p>No overrides recorded.</p>'}</section>`,
    `<section class="page-section" data-section="accountant-review-tickmarks-notes"><h2>Review Tickmarks &amp; Cell Review Notes</h2>${noteRows ? `<table><thead><tr><th>Line</th><th>Status</th><th>Author</th><th>Note</th><th>Carry Forward</th></tr></thead><tbody>${noteRows}</tbody></table>` : '<p>No review notes recorded.</p>'}</section>`,
    `<section class="page-section" data-section="accountant-diagnostics-mef-memos"><h2>Diagnostics, MeF Receipt &amp; Research Memos</h2><p><strong>Pack Status:</strong> ${escapeHtml(pkg.packStatus)} | <strong>Authority:</strong> ${escapeHtml(pkg.sourceAuthority)}</p>${memoRows ? `<table><thead><tr><th>ID</th><th>Title</th><th>Citation</th><th>Conclusion</th></tr></thead><tbody>${memoRows}</tbody></table>` : '<p>No research memos linked.</p>'}</section>`,
  ].join('\n');
}

function renderGovernmentSlipPage(slip: GovernmentMailingSlip): string {
  const id = `government-mailing-slip:${slug(slip.jurisdiction)}`;
  return `<section class="page-section" data-section="${escapeHtml(id)}">
  <h2>Filing Mailing Slip — ${escapeHtml(slip.jurisdiction)} ${escapeHtml(slip.form)}</h2>
  <p><strong>Payment Enclosed:</strong> ${slip.withPayment ? 'Yes (With Payment)' : 'No (Without Payment)'} | <strong>Due Date:</strong> ${escapeHtml(slip.dueDate)}</p>
  <p><strong>Mail To:</strong> ${escapeHtml(slip.addressLines.join(', '))}</p>
</section>`;
}

/** Render clean unwatermarked pre-collated sections for a Government Paper-Filing Copy. */
export function renderGovernmentHtmlSections(pkg: GovernmentCopyPackage): string {
  const attRows = pkg.requiredAttachments
    .map((a) => `<tr><td>${escapeHtml(a.form)}</td><td>${a.required ? 'Required' : 'If Applicable'}</td><td>${escapeHtml(a.description)}</td></tr>`)
    .join('');
  const sections: string[] = [
    ...pkg.mailingSlips.map(renderGovernmentSlipPage),
    `<section class="page-section" data-section="government-attachment-checklist">
  <h2>Paper-Filing Assembly &amp; Attachment Checklist — Tax Year ${pkg.taxYear}</h2>
  <p><strong>Taxpayer:</strong> ${escapeHtml(pkg.taxpayerName)} | <strong>TIN:</strong> ${escapeHtml(pkg.taxpayerTin)} | <strong>Filing Status:</strong> ${escapeHtml(pkg.filingStatus.toUpperCase())}</p>
  <p><strong>Filing Order:</strong> ${escapeHtml(pkg.filingOrderForms.join(' -> '))}</p>
  <table><thead><tr><th>Form</th><th>Requirement</th><th>Instructions</th></tr></thead><tbody>${attRows}</tbody></table>
</section>`,
    renderReturnLinesSection('government-federal-return', `Government Paper-Filing Return — ${pkg.taxYear}`, pkg.returnLines),
  ];
  if (pkg.stateReturn?.hasIndividualIncomeTax) {
    sections.push(renderStateReturnSection('government-state-return', 'Government Paper-Filing State Return', pkg.stateReturn));
  }
  return sections.join('\n');
}
