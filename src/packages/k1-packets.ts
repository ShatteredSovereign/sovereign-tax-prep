/**
 * Strictly Isolated Schedule K-1 Owner Distribution Packets (1120-S & 1065).
 * Each owner packet is built solely from that owner's GeneratedK1 so Partner A
 * never sees Partner B's name, TIN, basis, or income allocations.
 */
import { assertCents } from '../core/money.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { BusinessReturnResult, GeneratedK1 } from '../federal/business.ts';
import { formatBpsPercent, maskTin } from './masking.ts';
import type { K1OwnerPacket, OwnerBasisInput } from './types.ts';

function validateBasis(basis: OwnerBasisInput | undefined): OwnerBasisInput | null {
  if (!basis) return null;
  assertCents(basis.beginningBasisCents, 'basis.beginningBasisCents');
  assertCents(basis.endingBasisCents, 'basis.endingBasisCents');
  assertCents(basis.atRiskAmountCents, 'basis.atRiskAmountCents');
  return {
    beginningBasisCents: basis.beginningBasisCents,
    endingBasisCents: basis.endingBasisCents,
    atRiskAmountCents: basis.atRiskAmountCents,
  };
}

function buildOwnerInstructions(entityForm: '1120-S' | '1065', taxYear: number): readonly string[] {
  const scheduleLabel = entityForm === '1120-S' ? 'Schedule K-1 (Form 1120-S)' : 'Schedule K-1 (Form 1065)';
  const base: string[] = [
    `Report your ${taxYear} ${scheduleLabel} amounts on Schedule E (Form 1040), Part II.`,
    'Retain your basis and at-risk tracking worksheet (Form 7203 / Form 6198) with your permanent tax records.',
  ];
  if (entityForm === '1065') {
    base.push('Include Box 4 guaranteed payments and Box 14 self-employment earnings on Schedule SE as applicable.');
  }
  return base;
}

function buildSingleK1Packet(params: {
  readonly business: BusinessReturnResult;
  readonly k1: GeneratedK1;
  readonly entityForm: '1120-S' | '1065';
  readonly maskEnabled: boolean;
  readonly basis?: OwnerBasisInput;
}): K1OwnerPacket {
  const { business, k1, entityForm, maskEnabled, basis } = params;
  assertCents(k1.ordinaryBusinessIncomeCents, 'k1.ordinaryBusinessIncomeCents');
  assertCents(k1.interestIncomeCents, 'k1.interestIncomeCents');
  assertCents(k1.dividendsCents, 'k1.dividendsCents');
  assertCents(k1.guaranteedPaymentsCents, 'k1.guaranteedPaymentsCents');
  assertCents(k1.selfEmploymentEarningsCents, 'k1.selfEmploymentEarningsCents');
  assertCents(k1.distributionsCents, 'k1.distributionsCents');

  return {
    packetType: 'k1-owner-packet',
    taxYear: business.taxYear,
    entityForm,
    entityName: sanitizeText(business.entityName),
    entityEinMasked: maskTin(business.ein, maskEnabled),
    ownerName: sanitizeText(k1.ownerName),
    ownerTinMasked: maskTin(k1.ownerTin, maskEnabled),
    ownershipBps: k1.ownershipBps,
    ownershipPercentLabel: formatBpsPercent(k1.ownershipBps),
    ordinaryBusinessIncomeCents: k1.ordinaryBusinessIncomeCents,
    interestIncomeCents: k1.interestIncomeCents,
    dividendsCents: k1.dividendsCents,
    guaranteedPaymentsCents: k1.guaranteedPaymentsCents,
    selfEmploymentEarningsCents: k1.selfEmploymentEarningsCents,
    distributionsCents: k1.distributionsCents,
    basisAndAtRisk: validateBasis(basis),
    ownerFilingInstructions: buildOwnerInstructions(entityForm, business.taxYear),
  };
}

/** Build strictly isolated K-1 distribution packets for every 1120-S / 1065 owner. */
export function buildK1OwnerPackets(
  business: BusinessReturnResult | undefined,
  options: { readonly maskTin: boolean; readonly basisByOwner?: ReadonlyMap<string, OwnerBasisInput> },
): readonly K1OwnerPacket[] {
  if (!business || business.form === '1120') return [];
  const entityForm = business.form;
  return business.k1s.map((k1) =>
    buildSingleK1Packet({
      business,
      k1,
      entityForm,
      maskEnabled: options.maskTin,
      basis: options.basisByOwner?.get(k1.ownerName),
    }),
  );
}
