/**
 * Builders for Client Delivery Package, Accountant Copy, and Government Copy.
 * Enforces strict isolation: internal workpapers, review notes, overrides, and
 * research memos are NEVER included in ClientDeliveryPackage or GovernmentCopyPackage.
 */
import { formatUsd, sumCents, type Cents } from '../core/money.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { Form1040Result } from '../federal/types.ts';
import type { StateIndividualResult } from '../states/types.ts';
import {
  buildAccountantSectionOrder,
  buildActionChecklist,
  buildCarryforwardSummary,
  buildClientSectionOrder,
  buildGovernmentSectionOrder,
} from './collation.ts';
import { buildTwoYearComparison } from './comparison.ts';
import { buildK1OwnerPackets } from './k1-packets.ts';
import { maskBankAccount, maskTin, sanitizeFirmHeader } from './masking.ts';
import type {
  AccountantCopyPackage,
  ClientDeliveryPackage,
  DeliveryPackageInput,
  GovernmentAttachmentItem,
  GovernmentCopyPackage,
  InternalFirmWorkpapers,
  SignatureAndPaymentPacket,
  TransmittalLetter,
} from './types.ts';
import { buildGovernmentMailingSlips, buildSignatureAndPaymentPacket, getFilingDueDate } from './vouchers.ts';

const CLIENT_WATERMARK = 'CLIENT COPY — DO NOT FILE' as const;
const ACCOUNTANT_WATERMARK = 'ACCOUNTANT COPY — INTERNAL FIRM PERMANENT FILE' as const;

function resolveOutcome(federal: Form1040Result): { type: 'refund' | 'balance-due' | 'even'; amountCents: Cents } {
  if (federal.refundCents > 0) return { type: 'refund', amountCents: federal.refundCents };
  if (federal.amountOwedCents > 0) return { type: 'balance-due', amountCents: federal.amountOwedCents };
  return { type: 'even', amountCents: 0 };
}

function buildTransmittalInstructions(
  taxYear: number,
  deliveryMethod: 'e-file' | 'paper-mail',
  dueDate: string,
  outcome: { type: 'refund' | 'balance-due' | 'even'; amountCents: Cents },
): readonly string[] {
  const lead =
    deliveryMethod === 'e-file'
      ? `Your ${taxYear} return is prepared for electronic filing. Sign and return Form 8879 prior to ${dueDate}.`
      : `Your ${taxYear} return is prepared for paper filing. Sign and mail the Government Copy by ${dueDate}.`;
  const lines: string[] = [lead];
  if (outcome.type === 'balance-due') {
    lines.push(`Submit federal payment of ${formatUsd(outcome.amountCents)} by ${dueDate} via IRS Direct Pay or Form 1040-V.`);
  } else if (outcome.type === 'refund') {
    lines.push(`Your federal overpayment of ${formatUsd(outcome.amountCents)} will be refunded per your return election.`);
  }
  return lines;
}

function buildTransmittalLetter(
  input: DeliveryPackageInput,
  packet: SignatureAndPaymentPacket,
  deliveryMethod: 'e-file' | 'paper-mail',
  maskEnabled: boolean,
): TransmittalLetter {
  const firm = sanitizeFirmHeader(input.firm);
  const entityType = input.business?.form ?? '1040';
  const dueDate = getFilingDueDate(input.federal.taxYear, entityType);
  const outcome = resolveOutcome(input.federal);
  const estTotal = sumCents(packet.estimatedTaxVouchers.map((v) => v.amountCents));
  const estimatedTaxSummary =
    packet.estimatedTaxVouchers.length > 0
      ? `${packet.estimatedTaxVouchers.length} quarterly estimated tax vouchers enclosed totaling ${formatUsd(estTotal)}.`
      : 'No quarterly estimated tax vouchers are required for the upcoming tax year.';

  return {
    firm,
    taxYear: input.federal.taxYear,
    taxpayerName: sanitizeText(input.taxpayerName),
    taxpayerTinMasked: maskTin(input.taxpayerTin, maskEnabled),
    filingStatus: input.federal.filingStatus,
    entityType,
    outcomeType: outcome.type,
    outcomeAmountCents: outcome.amountCents,
    filingDueDate: dueDate,
    paymentDueDate: dueDate,
    deliveryMethod,
    instructions: buildTransmittalInstructions(input.federal.taxYear, deliveryMethod, dueDate, outcome),
    bankConfirmation: input.bankAccount ? maskBankAccount(input.bankAccount) : null,
    estimatedTaxSummary,
    closingSignOff: `${firm.preparerName} | ${firm.name} | ${firm.domain}`,
  };
}

function buildReturnCopySection(input: DeliveryPackageInput, maskEnabled: boolean): ClientDeliveryPackage['returnCopy'] {
  return {
    watermark: CLIENT_WATERMARK,
    tinMasked: maskEnabled,
    taxpayerName: sanitizeText(input.taxpayerName),
    taxpayerTin: maskTin(input.taxpayerTin, maskEnabled),
    federalForm: input.business?.form ?? 'Form 1040',
    filingStatus: input.federal.filingStatus,
    federalLines: input.federal.trace,
    stateReturn: input.state ?? null,
  };
}

/** Assemble the full Client Delivery Package (strictly excludes all internal firm data). */
export function buildClientDeliveryPackage(input: DeliveryPackageInput): ClientDeliveryPackage {
  const deliveryMethod = input.deliveryMethod ?? 'e-file';
  const maskEnabled = input.maskTin ?? true;
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const dueDate = getFilingDueDate(input.federal.taxYear, input.business?.form ?? '1040');
  const packet = buildSignatureAndPaymentPacket({
    federal: input.federal,
    state: input.state,
    deliveryMethod,
    estimatedTaxQuarterCents: input.estimatedTaxQuarterCents,
  });
  const k1OwnerPackets = buildK1OwnerPackets(input.business, {
    maskTin: maskEnabled,
    basisByOwner: input.k1BasisByOwner,
  });
  const sectionOrder = buildClientSectionOrder({
    packet,
    hasStateReturn: Boolean(input.state?.hasIndividualIncomeTax),
    k1OwnerPackets,
    hasFeeInvoice: Boolean(input.feeInvoice),
  });

  return {
    packageType: 'client-delivery-package',
    copyType: 'client-copy',
    watermark: CLIENT_WATERMARK,
    taxYear: input.federal.taxYear,
    generatedAt,
    sectionOrder,
    transmittalLetter: buildTransmittalLetter(input, packet, deliveryMethod, maskEnabled),
    actionChecklist: buildActionChecklist(input.federal, packet, deliveryMethod, dueDate),
    twoYearComparison: buildTwoYearComparison(input.federal, input.priorYear),
    signatureAndPaymentPacket: packet,
    returnCopy: buildReturnCopySection(input, maskEnabled),
    carryforwardSummary: buildCarryforwardSummary(input.federal, input.carryforwardsExtra),
    k1OwnerPackets,
    feeInvoiceSummary: input.feeInvoice ?? null,
  };
}

const EMPTY_WORKPAPERS: InternalFirmWorkpapers = {
  workpaperIndex: [],
  overrides: [],
  tickmarks: [],
  reviewNotes: [],
  mefReceipt: null,
  researchMemos: [],
};

function normalizeInternalWorkpapers(partial?: Partial<InternalFirmWorkpapers>): InternalFirmWorkpapers {
  if (!partial) return EMPTY_WORKPAPERS;
  return { ...EMPTY_WORKPAPERS, ...partial };
}

function buildCpaReviewChecklist(federal: Form1040Result): readonly string[] {
  return [
    'Tie out W-2 Box 1/2/3/5 and all 1099s to source transcripts and organizer.',
    `Confirm ${federal.deductionUsed} deduction election (${formatUsd(federal.deductionAmountCents)}) vs Schedule A.`,
    'Verify prior-year SALY carryforwards (capital loss, QBI loss, Form 8606 IRA basis).',
    'Confirm all 3-tier review tickmarks (Preparer, In-Charge, Partner) and open review notes are cleared.',
    'Verify signed Form 8879 and MeF transmission acceptance receipt in permanent file.',
  ];
}

/** Assemble the Accountant Copy (Firm Permanent File) with internal workpapers & audit trails. */
export function buildAccountantCopyPackage(input: DeliveryPackageInput): AccountantCopyPackage {
  const clientPackage = buildClientDeliveryPackage(input);
  return {
    packageType: 'accountant-copy-package',
    copyType: 'accountant-preparer-copy',
    watermark: ACCOUNTANT_WATERMARK,
    taxYear: input.federal.taxYear,
    generatedAt: clientPackage.generatedAt,
    sectionOrder: buildAccountantSectionOrder(clientPackage.sectionOrder),
    clientPackage,
    internalWorkpapers: normalizeInternalWorkpapers(input.internalWorkpapers),
    diagnostics: input.federal.diagnostics,
    cpaReviewChecklist: buildCpaReviewChecklist(input.federal),
    packStatus: input.federal.packMeta.status,
    sourceAuthority: input.federal.packMeta.sourceAuthority,
  };
}

function buildGovernmentAttachments(federal: Form1040Result, state?: StateIndividualResult): readonly GovernmentAttachmentItem[] {
  const items: GovernmentAttachmentItem[] = [
    {
      form: 'Form W-2 (Copy B)',
      description: 'Attach Copy B of all Forms W-2 to the front of Form 1040.',
      required: federal.wagesCents > 0,
      condition: 'Required whenever wage income is reported.',
    },
    {
      form: 'Form 1099-R / W-2G',
      description: 'Attach Forms 1099-R and W-2G only if federal income tax was withheld.',
      required: federal.iraDistributionsTaxableCents > 0 && federal.federalWithholdingCents > 0,
      condition: 'Required when federal tax withholding is shown in Box 4.',
    },
    {
      form: 'Form 1040-V & Check/Money Order',
      description: 'Enclose Form 1040-V payment voucher with check payable to United States Treasury (do not staple).',
      required: federal.amountOwedCents > 0,
      condition: 'Required only when enclosing paper balance-due payment.',
    },
  ];
  if (state?.hasIndividualIncomeTax) {
    items.push({
      form: `${state.stateCode} W-2 State Copy`,
      description: `Attach state copy of W-2 and required federal pages to ${state.formId}.`,
      required: true,
      condition: `Required for ${state.stateCode} paper filing.`,
    });
  }
  return items;
}

function collectFilingOrderForms(federal: Form1040Result, state?: StateIndividualResult): readonly string[] {
  const seen = new Set<string>(['Form 1040']);
  for (const entry of federal.trace) {
    if (entry.form) seen.add(entry.form);
  }
  if (state?.hasIndividualIncomeTax) seen.add(`${state.stateCode} ${state.formId}`);
  return [...seen];
}

/** Assemble the clean Government Copy (Paper-Filing Set) with zero watermarks or internal data. */
export function buildGovernmentCopyPackage(input: DeliveryPackageInput): GovernmentCopyPackage {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const mailingSlips = buildGovernmentMailingSlips(input.federal, input.state);
  return {
    packageType: 'government-copy-package',
    copyType: 'government-copy',
    watermark: null,
    taxYear: input.federal.taxYear,
    generatedAt,
    sectionOrder: buildGovernmentSectionOrder(mailingSlips, input.state),
    taxpayerName: sanitizeText(input.taxpayerName),
    taxpayerTin: sanitizeText(input.taxpayerTin),
    filingStatus: input.federal.filingStatus,
    filingOrderForms: collectFilingOrderForms(input.federal, input.state),
    returnLines: input.federal.trace,
    stateReturn: input.state ?? null,
    requiredAttachments: buildGovernmentAttachments(input.federal, input.state),
    mailingSlips,
  };
}

export { buildCarryforwardSummary } from './collation.ts';
