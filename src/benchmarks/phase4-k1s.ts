/**
 * Deterministic generator for 100 Schedule K-1s with K-3 baskets and Box 20 footnotes.
 */
import { dollars, type Cents } from '../core/money.ts';
import type { Phase4K1, Phase4K1Footnotes, Phase4K3Line } from './phase4-types.ts';
import { PHASE4_K1_COUNT, limitK1Ordinary, seedBasket, seedCountry, seedEin } from './phase4-seed.ts';
const K1 = {
  slotMod: 20, partnershipSlots: 8, sCorpSlots: 15, priorOrdinaryBase: 1_800, currentOrdinaryBase: 2_400,
  lossMod: 11, lossStep: 7, incomeStep: 11, qbiW2Base: 400, qbiW2Step: 3, ubiaBase: 8_000, ubiaStep: 40,
  sstbMod: 9, ebiMod: 6, ebiBase: 120, amtMod: 5, amtBase: 80, idc263Mod: 7, idc263Base: 350, idc59Mod: 8,
  idc59Base: 200, pctDeplMod: 4, pctDeplBase: 90, costDeplSlot: 1, costDeplBase: 70, royaltyMod: 3, royaltyBase: 150,
  lossBasisBase: 900, gainBasisBase: 25_000, lossAtRiskBase: 700, basisStep: 20, rentalMod: 5, rentalBase: 300,
  interestBase: 20, interestMod: 9, teMod: 10, teAmount: 15, qdivMod: 6, qdivBase: 40, passiveMod: 4, idPad: 3,
} as const;
const K3 = {
  grossBase: 600, grossStep: 5, dedBase: 40, dedMod: 17, taxBase: 30, taxMod: 13, accrued: 12,
  secondGrossBase: 220, secondGrossStep: 2, secondDed: 15, secondTaxBase: 8, secondTaxMod: 5, countryShift: 3,
} as const;

function entityTypeFor(index: number): Phase4K1['entityType'] {
  const slot = index % K1.slotMod;
  if (slot < K1.partnershipSlots) return '1065';
  if (slot < K1.sCorpSlots) return '1120-S';
  return '1041';
}

function ordinaryFor(index: number, priorYear: boolean): Cents {
  const base = priorYear ? K1.priorOrdinaryBase : K1.currentOrdinaryBase;
  const signed = index % K1.lossMod === 0 ? -(base + index * K1.lossStep) : base + index * K1.incomeStep;
  return dollars(signed);
}

function flaggedDollars(index: number, modulus: number, base: number): Cents {
  return dollars(index % modulus === 0 ? base + index : 0);
}

function footnotesFor(index: number, ordinaryCents: Cents): Phase4K1Footnotes {
  const lossYear = ordinaryCents < 0;
  return {
    qbiW2WagesCents: dollars(K1.qbiW2Base + index * K1.qbiW2Step),
    qbiUbiaCents: dollars(K1.ubiaBase + index * K1.ubiaStep),
    isSstb: index % K1.sstbMod === 0,
    excessBusinessInterestCents: flaggedDollars(index, K1.ebiMod, K1.ebiBase),
    amtAdjustmentCents: flaggedDollars(index, K1.amtMod, K1.amtBase),
    idc263cCents: flaggedDollars(index, K1.idc263Mod, K1.idc263Base),
    idc59eCents: flaggedDollars(index, K1.idc59Mod, K1.idc59Base),
    percentageDepletionCents: flaggedDollars(index, K1.pctDeplMod, K1.pctDeplBase),
    costDepletionCents: dollars(index % K1.pctDeplMod === K1.costDeplSlot ? K1.costDeplBase + index : 0),
    royaltyIncomeCents: flaggedDollars(index, K1.royaltyMod, K1.royaltyBase),
    beginningBasisCents: dollars(lossYear ? K1.lossBasisBase + index : K1.gainBasisBase + index * K1.basisStep),
    atRiskCents: dollars(lossYear ? K1.lossAtRiskBase + index : K1.gainBasisBase + index * K1.basisStep),
  };
}

function k3For(index: number): readonly Phase4K3Line[] {
  if (index % 2 !== 0) return [];
  return [{
    basket: seedBasket(index),
    countryCode: seedCountry(index),
    foreignGrossIncomeCents: dollars(K3.grossBase + index * K3.grossStep),
    apportionedDeductionsCents: dollars(K3.dedBase + (index % K3.dedMod)),
    foreignTaxPaidCents: dollars(K3.taxBase + (index % K3.taxMod)),
    foreignTaxAccruedCents: dollars(index % K1.royaltyMod === 0 ? K3.accrued : 0),
  }, {
    basket: seedBasket(index + 1),
    countryCode: seedCountry(index + K3.countryShift),
    foreignGrossIncomeCents: dollars(K3.secondGrossBase + index * K3.secondGrossStep),
    apportionedDeductionsCents: dollars(K3.secondDed),
    foreignTaxPaidCents: dollars(K3.secondTaxBase + (index % K3.secondTaxMod)),
    foreignTaxAccruedCents: 0,
  }];
}

function buildK1(index: number, priorYear: boolean): Phase4K1 {
  const entityType = entityTypeFor(index);
  const ordinaryBusinessIncomeCents = ordinaryFor(index, priorYear);
  const footnotes = footnotesFor(index, ordinaryBusinessIncomeCents);
  const limited = limitK1Ordinary(ordinaryBusinessIncomeCents, footnotes.beginningBasisCents, footnotes.atRiskCents);
  const passiveActivity = index % K1.passiveMod === 0;
  return {
    k1Id: `k1-${String(index).padStart(K1.idPad, '0')}`,
    entityName: `${entityType} Entity ${String(index).padStart(K1.idPad, '0')}`,
    entityEin: seedEin(index),
    entityType,
    ordinaryBusinessIncomeCents,
    netRentalIncomeCents: dollars(index % K1.rentalMod === 0 ? K1.rentalBase + index : 0),
    interestIncomeCents: dollars(K1.interestBase + (index % K1.interestMod)),
    taxExemptInterestCents: dollars(index % K1.teMod === 0 ? K1.teAmount : 0),
    qualifiedDividendsCents: dollars(index % K1.qdivMod === 0 ? K1.qdivBase + index : 0),
    qbiEligibleCents: footnotes.isSstb ? 0 : Math.max(0, limited.allowedOrdinaryCents),
    selfEmploymentEarningsCents: entityType === '1065' && !passiveActivity ? Math.max(0, limited.allowedOrdinaryCents) : 0,
    passiveActivity,
    footnotes,
    k3: k3For(index),
    allowedOrdinaryCents: limited.allowedOrdinaryCents,
    suspendedBasisAtRiskCents: limited.suspendedBasisAtRiskCents,
  };
}

/** Generate the 100-K-1 Phase 4 packet for 2024 or 2025. */
export function generatePhase4K1s(priorYear: boolean): readonly Phase4K1[] {
  const rows: Phase4K1[] = [];
  for (let i = 0; i < PHASE4_K1_COUNT; i += 1) rows.push(buildK1(i, priorYear));
  return rows;
}
