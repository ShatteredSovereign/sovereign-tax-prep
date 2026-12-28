/**
 * Deterministic generator for 100 consolidated 1099s covering B/DIV/INT/MISC/NEC/R/DA.
 */
import { dollars, type Cents } from '../core/money.ts';
import type { Phase4Form1099, Phase4Form1099Kind } from './phase4-types.ts';
import { PHASE4_1099_COUNT } from './phase4-seed.ts';
const F1099 = {
  bAdjMod: 8, bDiscountSlot: 4, b1256Mod: 16, b1256SignMod: 32, b1256Gain: 400, b1256Loss: -180,
  bPriorProceeds: 1_200, bCurrentProceeds: 1_500, bProceedsStep: 9, bWashBasis: 1_800, bGainBasis: 1_100,
  bBasisStep: 6, bWashBase: 80, bWashMod: 20, bDiscountBase: 25, bDiscountMod: 11,
  divOrdBase: 180, divOrdStep: 4, divQualBase: 90, divQualStep: 2, divCgMod: 3, divCgAmount: 35, divFtcBase: 12, divFtcMod: 7,
  intBox1Base: 70, intBox1Step: 2, intOidMod: 3, intOidAmount: 18, intPremiumMod: 4, intPremiumAmount: 9,
  intAccruedMod: 5, intAccruedAmount: 6, intTeMod: 6, intTeAmount: 22, intWhMod: 7, intWhAmount: 5,
  miscRentBase: 110, miscRoyaltyBase: 60, miscRoyaltyMod: 15, miscOtherBase: 25, miscOtherMod: 8,
  necBase: 320, necStep: 3, necWhMod: 4, necWhAmount: 20, rGrossBase: 900, rGrossStep: 5, rTaxableBase: 700,
  rTaxableStep: 4, rWhAmount: 40, daProceedsBase: 500, daProceedsStep: 4, daBasisBase: 420, daBasisStep: 3,
  dropToZeroDiv: 4_800, dropToZeroQdiv: 2_400, idPad: 3,
} as const;

const KIND_CYCLE: readonly Phase4Form1099Kind[] = [
  '1099-B', '1099-B', '1099-DIV', '1099-INT', '1099-B',
  '1099-DIV', '1099-INT', '1099-MISC', '1099-NEC', '1099-R',
  '1099-DA', '1099-B', '1099-DIV', '1099-INT', '1099-MISC',
];

function kindFor(index: number): Phase4Form1099Kind {
  return KIND_CYCLE[index % KIND_CYCLE.length] ?? '1099-B';
}

function zeroMoney(): Omit<Phase4Form1099, 'formId' | 'kind' | 'payerName' | 'term' | 'adjustmentCode' | 'ric' | 'dateAcquired' | 'dateSold' | 'description'> {
  return {
    taxableInterestCents: 0, taxExemptInterestCents: 0, oidCents: 0, bondPremiumAmortizationCents: 0,
    accruedInterestPaidCents: 0, ordinaryDividendsCents: 0, qualifiedDividendsCents: 0, capitalGainDistributionsCents: 0,
    foreignTaxPaidCents: 0, proceedsCents: 0, costBasisCents: 0, washSaleDisallowedCents: 0, marketDiscountCents: 0,
    section1256GainLossCents: 0, miscRentsCents: 0, miscRoyaltiesCents: 0, miscOtherCents: 0, necCents: 0,
    grossDistributionCents: 0, taxableDistributionCents: 0, federalWithheldCents: 0,
  };
}

function bAdjustment(index: number): { readonly wash: boolean; readonly discount: boolean; readonly code: string } {
  if (index % F1099.bAdjMod === 0) return { wash: true, discount: false, code: 'W' };
  if (index % F1099.bAdjMod === F1099.bDiscountSlot) return { wash: false, discount: true, code: 'D' };
  return { wash: false, discount: false, code: '' };
}

function section1256For(index: number): number {
  if (index % F1099.b1256Mod !== 1) return 0;
  return dollars(index % F1099.b1256SignMod === 1 ? F1099.b1256Gain : F1099.b1256Loss);
}

function fillB(index: number, priorYear: boolean): Partial<Phase4Form1099> {
  const adj = bAdjustment(index);
  const longTerm = index % 2 === 0;
  const year = priorYear ? '2024' : '2025';
  const term: Phase4Form1099['term'] = longTerm ? 'long' : 'short';
  return {
    proceedsCents: dollars((priorYear ? F1099.bPriorProceeds : F1099.bCurrentProceeds) + index * F1099.bProceedsStep),
    costBasisCents: dollars(adj.wash ? F1099.bWashBasis + index * F1099.bProceedsStep : F1099.bGainBasis + index * F1099.bBasisStep),
    washSaleDisallowedCents: adj.wash ? dollars(F1099.bWashBase + (index % F1099.bWashMod)) : 0,
    marketDiscountCents: adj.discount ? dollars(F1099.bDiscountBase + (index % F1099.bDiscountMod)) : 0,
    section1256GainLossCents: section1256For(index),
    term,
    adjustmentCode: adj.code,
    dateAcquired: longTerm ? '2023-02-14' : `${year}-02-03`,
    dateSold: `${year}-09-18`,
    description: `LOT ${String(index).padStart(F1099.idPad, '0')} ${term.toUpperCase()}`,
  };
}

function fillDiv(index: number): Partial<Phase4Form1099> {
  return {
    ordinaryDividendsCents: dollars(F1099.divOrdBase + index * F1099.divOrdStep),
    qualifiedDividendsCents: dollars(F1099.divQualBase + index * F1099.divQualStep),
    capitalGainDistributionsCents: dollars(index % F1099.divCgMod === 0 ? F1099.divCgAmount : 0),
    foreignTaxPaidCents: dollars(F1099.divFtcBase + (index % F1099.divFtcMod)),
    ric: index % 2 === 0,
  };
}

function fillInt(index: number): Partial<Phase4Form1099> {
  const box1 = dollars(F1099.intBox1Base + index * F1099.intBox1Step);
  const oid = dollars(index % F1099.intOidMod === 0 ? F1099.intOidAmount : 0);
  const premium = dollars(index % F1099.intPremiumMod === 0 ? F1099.intPremiumAmount : 0);
  const accrued = dollars(index % F1099.intAccruedMod === 0 ? F1099.intAccruedAmount : 0);
  const taxableInterestCents: Cents = box1 + oid - premium - accrued;
  return {
    taxableInterestCents: Math.max(0, taxableInterestCents),
    taxExemptInterestCents: dollars(index % F1099.intTeMod === 0 ? F1099.intTeAmount : 0),
    oidCents: oid,
    bondPremiumAmortizationCents: premium,
    accruedInterestPaidCents: accrued,
    federalWithheldCents: dollars(index % F1099.intWhMod === 0 ? F1099.intWhAmount : 0),
  };
}

function fillMisc(index: number): Partial<Phase4Form1099> {
  return {
    miscRentsCents: dollars(F1099.miscRentBase + index),
    miscRoyaltiesCents: dollars(F1099.miscRoyaltyBase + (index % F1099.miscRoyaltyMod)),
    miscOtherCents: dollars(F1099.miscOtherBase + (index % F1099.miscOtherMod)),
  };
}

function fillNec(index: number): Partial<Phase4Form1099> {
  return { necCents: dollars(F1099.necBase + index * F1099.necStep), federalWithheldCents: dollars(index % F1099.necWhMod === 0 ? F1099.necWhAmount : 0) };
}

function fillR(index: number): Partial<Phase4Form1099> {
  return {
    grossDistributionCents: dollars(F1099.rGrossBase + index * F1099.rGrossStep),
    taxableDistributionCents: dollars(F1099.rTaxableBase + index * F1099.rTaxableStep),
    federalWithheldCents: dollars(F1099.rWhAmount),
  };
}

function fillDa(index: number, priorYear: boolean): Partial<Phase4Form1099> {
  const year = priorYear ? '2024' : '2025';
  return {
    proceedsCents: dollars(F1099.daProceedsBase + index * F1099.daProceedsStep),
    costBasisCents: dollars(F1099.daBasisBase + index * F1099.daBasisStep),
    term: index % 2 === 0 ? 'long' : 'short',
    dateAcquired: index % 2 === 0 ? '2022-11-01' : `${year}-03-12`,
    dateSold: `${year}-10-02`,
    description: `DA ${String(index).padStart(F1099.idPad, '0')}`,
  };
}

function fillKind(kind: Phase4Form1099Kind, index: number, priorYear: boolean): Partial<Phase4Form1099> {
  if (kind === '1099-B') return fillB(index, priorYear);
  if (kind === '1099-DIV') return fillDiv(index);
  if (kind === '1099-INT') return fillInt(index);
  if (kind === '1099-MISC') return fillMisc(index);
  if (kind === '1099-NEC') return fillNec(index);
  if (kind === '1099-R') return fillR(index);
  return fillDa(index, priorYear);
}

function build1099(index: number, priorYear: boolean): Phase4Form1099 {
  const kind = kindFor(index);
  return {
    formId: `f1099-${String(index).padStart(F1099.idPad, '0')}`,
    kind,
    payerName: `${kind} Payer ${String(index).padStart(F1099.idPad, '0')}`,
    ric: false,
    term: 'long',
    adjustmentCode: '',
    dateAcquired: '2023-01-15',
    dateSold: `${priorYear ? '2024' : '2025'}-06-01`,
    description: `${kind} ${String(index).padStart(F1099.idPad, '0')}`,
    ...zeroMoney(),
    ...fillKind(kind, index, priorYear),
  };
}

/** Generate 100 consolidated 1099s. Prior year includes a drop-to-zero payer omitted from 2025. */
export function generatePhase4Forms1099(priorYear: boolean): readonly Phase4Form1099[] {
  const rows: Phase4Form1099[] = [];
  for (let i = 0; i < PHASE4_1099_COUNT; i += 1) rows.push(build1099(i, priorYear));
  if (priorYear) {
    const first = rows[0];
    if (first !== undefined) {
      rows[0] = {
        ...first, kind: '1099-DIV', payerName: 'DROP-TO-ZERO CUSTODY',
        ordinaryDividendsCents: dollars(F1099.dropToZeroDiv), qualifiedDividendsCents: dollars(F1099.dropToZeroQdiv),
        proceedsCents: 0, costBasisCents: 0,
      };
    }
  }
  return rows;
}
