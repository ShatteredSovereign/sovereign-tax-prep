/**
 * Phase 4 synthetic master-return document model.
 * All money is integer US cents. Identity values are ATS-style fixtures, never real PII.
 */
import type { Cents } from '../core/money.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import type { Form1116SourceLine, OilGasLosInput, OilGasLosResult, PayerTemplate } from '../workpapers/types.ts';
import type { Form1116ComputeResult } from '../federal/form-1116.ts';
import type { Form6251Result } from '../federal/form-6251.ts';
import type { Form8995AResult } from '../federal/form-8995-a.ts';
import type { Form8582Result } from '../federal/form-8582.ts';
import type { ScheduleFResult } from '../federal/schedule-f.ts';
import type { QbiActivityInput } from '../federal/form-8995-a.ts';
import type { StateIndividualResult } from '../states/types.ts';

/** K-3 foreign basket row attached to a synthetic K-1. */
export interface Phase4K3Line {
  readonly basket: Form1116SourceLine['basket'];
  readonly countryCode: string;
  readonly foreignGrossIncomeCents: Cents;
  readonly apportionedDeductionsCents: Cents;
  readonly foreignTaxPaidCents: Cents;
  readonly foreignTaxAccruedCents: Cents;
}

/** Box 20 / oil-and-gas footnotes on a synthetic K-1. */
export interface Phase4K1Footnotes {
  readonly qbiW2WagesCents: Cents;
  readonly qbiUbiaCents: Cents;
  readonly isSstb: boolean;
  readonly excessBusinessInterestCents: Cents;
  readonly amtAdjustmentCents: Cents;
  readonly idc263cCents: Cents;
  readonly idc59eCents: Cents;
  readonly percentageDepletionCents: Cents;
  readonly costDepletionCents: Cents;
  readonly royaltyIncomeCents: Cents;
  readonly beginningBasisCents: Cents;
  readonly atRiskCents: Cents;
}

/** One synthetic Schedule K-1 with K-3 and Box 20 footnotes. */
export interface Phase4K1 {
  readonly k1Id: string;
  readonly entityName: string;
  readonly entityEin: string;
  readonly entityType: '1120-S' | '1065' | '1041';
  readonly ordinaryBusinessIncomeCents: Cents;
  readonly netRentalIncomeCents: Cents;
  readonly interestIncomeCents: Cents;
  readonly taxExemptInterestCents: Cents;
  readonly qualifiedDividendsCents: Cents;
  readonly qbiEligibleCents: Cents;
  readonly selfEmploymentEarningsCents: Cents;
  readonly passiveActivity: boolean;
  readonly footnotes: Phase4K1Footnotes;
  readonly k3: readonly Phase4K3Line[];
  readonly allowedOrdinaryCents: Cents;
  readonly suspendedBasisAtRiskCents: Cents;
}

/** Consolidated 1099 kinds covered by the Phase 4 pack. */
export type Phase4Form1099Kind = '1099-B' | '1099-DIV' | '1099-INT' | '1099-MISC' | '1099-NEC' | '1099-R' | '1099-DA';

/** One synthetic consolidated 1099. */
export interface Phase4Form1099 {
  readonly formId: string;
  readonly kind: Phase4Form1099Kind;
  readonly payerName: string;
  readonly taxableInterestCents: Cents;
  readonly taxExemptInterestCents: Cents;
  readonly oidCents: Cents;
  readonly bondPremiumAmortizationCents: Cents;
  readonly accruedInterestPaidCents: Cents;
  readonly ordinaryDividendsCents: Cents;
  readonly qualifiedDividendsCents: Cents;
  readonly capitalGainDistributionsCents: Cents;
  readonly foreignTaxPaidCents: Cents;
  readonly ric: boolean;
  readonly proceedsCents: Cents;
  readonly costBasisCents: Cents;
  readonly washSaleDisallowedCents: Cents;
  readonly marketDiscountCents: Cents;
  readonly section1256GainLossCents: Cents;
  readonly term: 'short' | 'long';
  readonly adjustmentCode: string;
  readonly miscRentsCents: Cents;
  readonly miscRoyaltiesCents: Cents;
  readonly miscOtherCents: Cents;
  readonly necCents: Cents;
  readonly grossDistributionCents: Cents;
  readonly taxableDistributionCents: Cents;
  readonly federalWithheldCents: Cents;
  readonly dateAcquired: string;
  readonly dateSold: string;
  readonly description: string;
}

/** Talent / NIL / IP royalty recap mapped through a payer template. */
export interface Phase4Statement {
  readonly statementId: string;
  readonly payerName: string;
  readonly statementKind: PayerTemplate['statementKind'];
  readonly text: string;
  readonly grossReceiptsCents: Cents;
  readonly commissionsCents: Cents;
  readonly netPayableCents: Cents;
}

/** Multi-state nonresident apportionment row. */
export interface Phase4StateApportionment {
  readonly stateCode: string;
  readonly sourceIncomeCents: Cents;
  readonly ratio: number;
  readonly catalogTopRate: string;
  readonly taxCents: Cents;
  readonly method: 'plugin' | 'catalog-apportionment';
}

/** Prior-year / current-year YoY flag counts. */
export interface Phase4YoySummary {
  readonly dropToZeroCount: number;
  readonly yoyVarianceCount: number;
  readonly newThisYearCount: number;
  readonly palCarryforwardInCents: Cents;
  readonly palCarryforwardOutCents: Cents;
  readonly ftcCarryforwardInCents: Cents;
  readonly ftcCarryforwardOutCents: Cents;
}

/** Zero-cent tie-out assertion. */
export interface Phase4TieOut {
  readonly name: string;
  readonly leftCents: Cents;
  readonly rightCents: Cents;
  readonly deltaCents: Cents;
  readonly ok: boolean;
}

/** Generated synthetic source packet before mapping onto Form 1040. */
export interface Phase4SourcePacket {
  readonly taxYear: 2024 | 2025;
  readonly k1s: readonly Phase4K1[];
  readonly forms1099: readonly Phase4Form1099[];
  readonly oilGasLos: readonly OilGasLosInput[];
  readonly statements: readonly Phase4Statement[];
  readonly dropToZeroPayer: boolean;
}

/** Fully mapped Phase 4 master return ready for the engine. */
export interface Phase4MappedReturn {
  readonly source: Phase4SourcePacket;
  readonly form1040: Form1040Input;
  readonly form1116Lines: readonly Form1116SourceLine[];
  readonly oilGasResults: readonly OilGasLosResult[];
  readonly payerTemplates: readonly PayerTemplate[];
  readonly scheduleF: ScheduleFResult;
  readonly qbiActivities: readonly QbiActivityInput[];
  readonly amtPreferenceCents: number;
}

/** Deterministic computation snapshot used for tie-out and repeatability. */
export interface Phase4Computation {
  readonly prior: Form1040Result;
  readonly current: Form1040Result;
  readonly form1116: Form1116ComputeResult;
  readonly form6251: Form6251Result;
  readonly form8995A: Form8995AResult;
  readonly form8582: Form8582Result | null;
  readonly scheduleF: ScheduleFResult;
  readonly louisiana: StateIndividualResult;
  readonly texas: StateIndividualResult;
  readonly apportionment: readonly Phase4StateApportionment[];
  readonly yoy: Phase4YoySummary;
  readonly tieOuts: readonly Phase4TieOut[];
  readonly counts: Phase4Counts;
  readonly workstationFormCount: number;
  readonly workstationBoxCount: number;
  readonly oilGasNetScheduleCCents: Cents;
  readonly oilGasNetScheduleECents: Cents;
}

/** Document and line counts for the stress pack. */
export interface Phase4Counts {
  readonly k1Count: number;
  readonly k1PartnershipCount: number;
  readonly k1SCorpCount: number;
  readonly k1TrustCount: number;
  readonly form1099Count: number;
  readonly form1099BCount: number;
  readonly form1099DivCount: number;
  readonly form1099IntCount: number;
  readonly form1099MiscCount: number;
  readonly form1099NecCount: number;
  readonly form1099RCount: number;
  readonly form1099DaCount: number;
  readonly oilGasLosCount: number;
  readonly statementCount: number;
  readonly form1116LineCount: number;
  readonly documentCount: number;
  readonly traceLineCount: number;
}

