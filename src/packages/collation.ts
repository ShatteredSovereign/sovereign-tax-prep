/**
 * Deterministic Physical Print Collation Manifests, Carryforward Summary, & Action Checklist.
 */
import { assertCents, formatUsd, sumCents, type Cents } from '../core/money.ts';
import type { Form1040Result } from '../federal/types.ts';
import type { StateIndividualResult } from '../states/types.ts';
import type {
  ActionChecklistItem,
  CarryforwardExtraInput,
  CarryforwardItem,
  CarryforwardSummary,
  GovernmentMailingSlip,
  K1OwnerPacket,
  SignatureAndPaymentPacket,
} from './types.ts';

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Build deterministic physical print section order for a Client Delivery Package. */
export function buildClientSectionOrder(params: {
  readonly packet: SignatureAndPaymentPacket;
  readonly hasStateReturn: boolean;
  readonly k1OwnerPackets: readonly K1OwnerPacket[];
  readonly hasFeeInvoice: boolean;
}): readonly string[] {
  const order: string[] = [
    'transmittal-letter',
    'action-checklist',
    'two-year-comparison',
  ];
  for (const sig of params.packet.signatureForms) {
    order.push(`signature-form:${slug(sig.jurisdiction)}:${slug(sig.form)}`);
  }
  for (const v of params.packet.balanceDueVouchers) {
    order.push(`balance-due-voucher:${slug(v.jurisdiction)}:${slug(v.form)}`);
  }
  for (const v of params.packet.estimatedTaxVouchers) {
    order.push(`estimated-voucher:${slug(v.jurisdiction)}:${slug(v.form)}:${slug(v.quarter ?? 'q')}`);
  }
  order.push('federal-return-copy');
  if (params.hasStateReturn) order.push('state-return-copy');
  order.push('carryforward-summary');
  params.k1OwnerPackets.forEach((_k1, idx) => {
    order.push(`k1-owner-packet:${idx}`);
  });
  if (params.hasFeeInvoice) order.push('fee-invoice-summary');
  return order;
}

/** Build deterministic physical print section order for an Accountant Copy. */
export function buildAccountantSectionOrder(clientOrder: readonly string[]): readonly string[] {
  return [
    ...clientOrder,
    'accountant-workpaper-index',
    'accountant-override-audit',
    'accountant-review-tickmarks-notes',
    'accountant-diagnostics-mef-memos',
  ];
}

/** Build deterministic physical print section order for a Government Copy. */
export function buildGovernmentSectionOrder(
  slips: readonly GovernmentMailingSlip[],
  state?: StateIndividualResult,
): readonly string[] {
  const order: string[] = slips.map((s) => `government-mailing-slip:${slug(s.jurisdiction)}`);
  order.push('government-attachment-checklist', 'government-federal-return');
  if (state?.hasIndividualIncomeTax) order.push('government-state-return');
  return order;
}

function pushCarryforward(
  items: CarryforwardItem[],
  entry: Omit<CarryforwardItem, 'amountCents'> & { readonly amountCents?: Cents },
): void {
  if (entry.amountCents === undefined || entry.amountCents <= 0) return;
  assertCents(entry.amountCents, entry.label);
  items.push({ ...entry, amountCents: entry.amountCents });
}

/** Build the Carryforward Summary Sheet for amounts rolling into the next tax year. */
export function buildCarryforwardSummary(
  federal: Form1040Result,
  extra?: CarryforwardExtraInput,
): CarryforwardSummary {
  const items: CarryforwardItem[] = [];
  const saly = federal.salyCarryforwards;
  const specs: readonly (Omit<CarryforwardItem, 'amountCents'> & { readonly amountCents?: Cents })[] = [
    { category: 'nol', label: 'Net Operating Loss (NOL) Carryforward', amountCents: extra?.nolCarryforwardCents, irsReference: 'IRC §172 / Form 1045', notes: 'Carries forward indefinitely (limited to 80% of taxable income).' },
    { category: 'capital-loss', label: 'Capital Loss Carryforward', amountCents: saly.shortTermCapitalLossCents + saly.longTermCapitalLossCents, irsReference: 'Schedule D / IRC §1212(b)', notes: 'Carries forward to offset future capital gains and up to $3,000 ordinary income.' },
    { category: 'charitable', label: 'Charitable Contribution Carryforward', amountCents: extra?.charitableCarryforwardCents, irsReference: 'Schedule A / IRC §170(d)', notes: 'Carries forward up to 5 tax years subject to AGI limitations.' },
    { category: 'passive-loss', label: 'Passive Activity Loss Carryforward', amountCents: extra?.passiveActivityLossCents, irsReference: 'Form 8582 / IRC §469', notes: 'Suspended until passive income or full disposition of activity.' },
    { category: 'amt-credit', label: 'Minimum Tax (AMT) Credit Carryforward', amountCents: extra?.amtCreditCarryforwardCents, irsReference: 'Form 8801 / IRC §53', notes: 'Reduces regular tax in future non-AMT years.' },
    { category: 'qbi-loss', label: 'Qualified Business Income (QBI) Loss Carryforward', amountCents: saly.qbiLossCents, irsReference: 'Form 8995 / IRC §199A', notes: 'Offsets positive QBI in the next tax year.' },
    { category: 'ira-basis', label: 'Nondeductible Traditional IRA Basis', amountCents: saly.iraBasisCents, irsReference: 'Form 8606', notes: 'Tracks tax-free basis for future IRA distributions or Roth conversions.' },
    { category: 'depreciation', label: 'Form 4562 Depreciation Summary', amountCents: federal.form4562TotalDepreciationCents, irsReference: 'Form 4562', notes: 'Current-year depreciation claimed; verify asset schedule continuity next year.' },
  ];
  for (const spec of specs) pushCarryforward(items, spec);
  return {
    fromTaxYear: federal.taxYear,
    toTaxYear: federal.taxYear + 1,
    items,
    totalCarryforwardCents: sumCents(items.map((i) => i.amountCents)),
  };
}

function buildChecklistSignAndPay(
  packet: SignatureAndPaymentPacket,
  dueDate: string,
): ActionChecklistItem[] {
  const items: ActionChecklistItem[] = [];
  for (const sig of packet.signatureForms) {
    if (!sig.required) continue;
    items.push({
      id: `sign-${slug(sig.jurisdiction)}`,
      category: 'sign',
      title: `Sign ${sig.form} (${sig.jurisdiction})`,
      description: sig.instructions,
      dueDate,
      amountCents: null,
      status: sig.status === 'signed' ? 'completed' : 'required',
    });
  }
  for (const pay of packet.balanceDueVouchers) {
    items.push({
      id: `pay-${slug(pay.jurisdiction)}`,
      category: 'pay',
      title: `Pay ${pay.jurisdiction} Balance Due (${pay.form})`,
      description: `Pay ${formatUsd(pay.amountCents)} to ${pay.payableTo} by ${pay.dueDate}.`,
      dueDate: pay.dueDate,
      amountCents: pay.amountCents,
      status: 'required',
    });
  }
  return items;
}

/** Build Front-Page Client Action Checklist ("What to Sign, Pay, and Mail"). */
export function buildActionChecklist(
  federal: Form1040Result,
  packet: SignatureAndPaymentPacket,
  deliveryMethod: 'e-file' | 'paper-mail',
  dueDate: string,
): readonly ActionChecklistItem[] {
  const items = buildChecklistSignAndPay(packet, dueDate);
  if (deliveryMethod === 'paper-mail') {
    items.push({
      id: 'mail-paper-return',
      category: 'mail',
      title: 'Sign & Mail Paper Return (Government Copy)',
      description: 'Sign Form 1040, attach W-2 Copy B / 1099-R with withholding, and mail via certified mail.',
      dueDate,
      amountCents: null,
      status: 'required',
    });
  }
  if (packet.estimatedTaxVouchers.length > 0) {
    const firstDue = packet.estimatedTaxVouchers[0]?.dueDate ?? dueDate;
    const totalEst = sumCents(packet.estimatedTaxVouchers.map((v) => v.amountCents));
    items.push({
      id: 'pay-estimated-tax',
      category: 'estimated-tax',
      title: `Schedule ${federal.taxYear + 1} Quarterly Estimated Tax Payments`,
      description: `${packet.estimatedTaxVouchers.length} vouchers totaling ${formatUsd(totalEst)} starting ${firstDue}.`,
      dueDate: firstDue,
      amountCents: totalEst,
      status: 'optional',
    });
  }
  items.push({
    id: 'review-client-copy',
    category: 'review',
    title: 'Review & Retain Client Copy',
    description: 'Review your return and retain this Client Copy with supporting records for at least 7 years.',
    dueDate,
    amountCents: null,
    status: 'required',
  });
  return items;
}
