/**
 * Linked Entity-to-Owner K-1 Flow-Through Planning & Multi-Owner Quarterly Estimates Types.
 * All monetary amounts are integer US cents (FM-023, FM-029). Ownership shares are basis points
 * summing strictly to 10,000 (100.00%).
 */
import type { Cents } from '../core/money.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import type { TaxYear } from '../tax-packs/types.ts';
import type {
  IrmaaAssessment,
  MidYearActualPayments,
  QuarterlyEstimatesResult,
} from './types.ts';

/** Supported pass-through entity return types. */
export type LinkedEntityType = '1120-S' | '1065';

/** Entity-level tax inputs for Baseline or a resolved What-If scenario. */
export interface EntityTaxInputs {
  /** Ordinary business income BEFORE § 179, officer salary/guaranteed payments, and PTET deduction. */
  readonly ordinaryBusinessIncomeCents: Cents;
  /** Entity-level IRC § 179 expense deduction allocated to owners on K-1. */
  readonly section179Cents?: Cents;
  /** Net § 1231 / long-term capital gain (or loss) allocated to owners on K-1. */
  readonly netLtcg1231Cents?: Cents;
  /** Total entity W-2 wages for IRC § 199A QBI wage limitation. */
  readonly qbiW2WagesCents?: Cents;
  /** Unadjusted Basis Immediately after Acquisition (UBIA) of qualified property for § 199A. */
  readonly qbiUbiaCents?: Cents;
  /** Optional state Pass-Through Entity Tax (PTET) election paid by entity (Notice 2020-75). */
  readonly ptetElectionCents?: Cents;
  /** Optional gross entity sale proceeds (e.g., $1M/$5M/$10M exit) for after-tax cash modeling. */
  readonly saleProceedsCents?: Cents;
}

/** Linked pass-through business entity profile. */
export interface LinkedEntityProfile {
  readonly entityId: string;
  readonly entityName: string;
  readonly entityEin?: string;
  readonly entityType: LinkedEntityType;
  readonly taxYear: TaxYear;
  readonly stateCode?: string;
  readonly baseline: EntityTaxInputs;
}

/** Per-owner quarterly estimated tax safe-harbor & mid-year payment profile. */
export interface OwnerEstimateProfile {
  readonly priorYearAgiCents: Cents;
  readonly priorYearTaxCents: Cents;
  readonly projectedWithholdingCents?: Cents;
  readonly priorYearOverpaymentAppliedCents?: Cents;
  readonly actualPaymentsMade?: MidYearActualPayments;
  readonly completedQuarters?: 0 | 1 | 2 | 3;
  readonly statePriorYearTaxCents?: Cents;
  readonly stateProjectedWithholdingCents?: Cents;
  readonly statePriorYearOverpaymentAppliedCents?: Cents;
}

/** Linked individual owner (shareholder or partner) tied to the pass-through entity. */
export interface LinkedOwnerProfile {
  readonly ownerId: string;
  readonly ownerName: string;
  /** Ownership share in basis points (1..10,000); all owners must sum strictly to 10,000. */
  readonly ownershipBps: number;
  /** True if owner materially participates (active); false subjects K-1 Box 1 to 3.8% NIIT. */
  readonly isActiveMaterialParticipant: boolean;
  /** S-Corp officer W-2 salary (used when entityType is 1120-S). */
  readonly officerSalaryCents?: Cents;
  /** Optional federal W-2 withholding on officer salary (1120-S). */
  readonly officerSalaryFedWithholdingCents?: Cents;
  /** Optional state W-2 withholding on officer salary (1120-S). */
  readonly officerSalaryStateWithholdingCents?: Cents;
  /** Guaranteed payments for services (partnership Box 4a). */
  readonly guaranteedPaymentCents?: Cents;
  /** Owner's state of residence (falls back to entity stateCode when omitted). */
  readonly stateCode?: string;
  /** Number of Medicare-enrolled individuals in owner's household (0, 1, or 2) for IRMAA alerts. */
  readonly medicareEnrolledCount?: 0 | 1 | 2;
  /** Owner's personal Form 1040 baseline (spouse W-2, other income, filing status, deductions). */
  readonly individualBaseline: Form1040Input;
  /** Owner's safe-harbor and mid-year payment inputs for 1040-ES & State ES recalculation. */
  readonly estimateProfile: OwnerEstimateProfile;
}

/** Business-level What-If scenario applied to the linked entity and flowed to all owners. */
export interface EntityWhatIfScenario {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly ordinaryBusinessIncomeCents?: Cents;
  readonly ordinaryBusinessIncomeDeltaCents?: Cents;
  readonly section179Cents?: Cents;
  readonly section179DeltaCents?: Cents;
  readonly netLtcg1231Cents?: Cents;
  readonly netLtcg1231DeltaCents?: Cents;
  readonly qbiW2WagesCents?: Cents;
  readonly qbiW2WagesDeltaCents?: Cents;
  readonly qbiUbiaCents?: Cents;
  readonly qbiUbiaDeltaCents?: Cents;
  readonly ptetElectionCents?: Cents;
  readonly saleProceedsCents?: Cents;
  /** Optional per-owner override of officerSalaryCents (1120-S) or guaranteedPaymentCents (1065). */
  readonly ownerCompensationOverrides?: Readonly<Record<string, Cents>>;
}

/** Top-level input to runEntityFlowThroughPlanning. */
export interface EntityFlowThroughInput {
  readonly entity: LinkedEntityProfile;
  readonly owners: readonly LinkedOwnerProfile[];
  readonly scenarios: readonly EntityWhatIfScenario[];
}

/** Resolved entity totals for a scenario after applying overrides/deltas. */
export interface ResolvedEntityScenarioTotals {
  readonly ordinaryBusinessIncomeCents: Cents;
  readonly totalOwnerCompensationCents: Cents;
  readonly ptetElectionCents: Cents;
  readonly entityBox1OrdinaryCents: Cents;
  readonly section179Cents: Cents;
  readonly netLtcg1231Cents: Cents;
  readonly qbiW2WagesCents: Cents;
  readonly qbiUbiaCents: Cents;
  readonly saleProceedsCents: Cents;
}

/** Pro-forma Schedule K-1 allocated to a single owner with exact-cent reconciliation. */
export interface ProFormaOwnerK1 {
  readonly ownerId: string;
  readonly ownerName: string;
  readonly ownershipBps: number;
  readonly entityType: LinkedEntityType;
  readonly isActiveMaterialParticipant: boolean;
  readonly box1OrdinaryIncomeCents: Cents;
  readonly section179Cents: Cents;
  readonly netOrdinaryAfter179Cents: Cents;
  readonly officerSalaryCents: Cents;
  readonly guaranteedPaymentsCents: Cents;
  readonly ltcg1231Cents: Cents;
  readonly qbiW2WagesCents: Cents;
  readonly qbiUbiaCents: Cents;
  readonly ptetCreditCents: Cents;
  readonly allocatedSaleProceedsCents: Cents;
}

/** Exact-cent reconciliation proof verifying sum(owner K-1s) === entity totals. */
export interface K1ReconciliationTotals {
  readonly box1OrdinaryIncomeCents: Cents;
  readonly section179Cents: Cents;
  readonly officerSalaryCents: Cents;
  readonly guaranteedPaymentsCents: Cents;
  readonly ltcg1231Cents: Cents;
  readonly qbiW2WagesCents: Cents;
  readonly qbiUbiaCents: Cents;
  readonly ptetCreditCents: Cents;
  readonly saleProceedsCents: Cents;
}

/** Complete K-1 allocation bundle for an entity scenario. */
export interface ProFormaK1Batch {
  readonly entityTotals: ResolvedEntityScenarioTotals;
  readonly ownerK1s: readonly ProFormaOwnerK1[];
  readonly reconciliation: K1ReconciliationTotals;
}

/** Per-owner Form 1040, state, IRMAA, and Quarterly Estimated Tax result for one scenario. */
export interface OwnerScenarioOutcome {
  readonly ownerId: string;
  readonly ownerName: string;
  readonly ownershipBps: number;
  readonly isActiveMaterialParticipant: boolean;
  readonly stateCode: string | null;
  readonly k1: ProFormaOwnerK1;
  readonly federal: Form1040Result;
  /** Additional NIIT attributable to passive ordinary profit, already reflected in the federal return. */
  readonly passiveK1NiitDeltaCents: Cents;
  readonly effectiveNiitCents: Cents;
  readonly effectiveFederalTaxCents: Cents;
  readonly grossStateTaxCents: Cents;
  readonly ptetCreditAppliedCents: Cents;
  readonly netStateTaxCents: Cents;
  readonly totalCombinedTaxCents: Cents;
  readonly deltaTaxVsBaselineCents: Cents;
  readonly effectiveRateBps: number;
  readonly marginalBracketBps: number;
  readonly qbiW2UbiaLimitCents: Cents;
  readonly irmaa: IrmaaAssessment;
  readonly irmaaHouseholdAnnualCents: Cents;
  readonly irmaaCliffCrossed: boolean;
  readonly quarterlyEstimates: QuarterlyEstimatesResult;
  readonly federalRemainingEsDeltaCents: Cents;
  readonly stateRemainingEsDeltaCents: Cents;
  readonly netAfterTaxCashCents: Cents;
}

/** Group-wide aggregate totals across all linked owners for one scenario. */
export interface GroupScenarioTotals {
  readonly totalIncomeCents: Cents;
  readonly totalFederalTaxCents: Cents;
  readonly totalStateTaxCents: Cents;
  readonly totalSelfEmploymentTaxCents: Cents;
  readonly totalNiitCents: Cents;
  readonly totalIrmaaSurchargeCents: Cents;
  readonly totalCombinedTaxCents: Cents;
  readonly deltaCombinedTaxVsBaselineCents: Cents;
  readonly totalNetAfterTaxCashCents: Cents;
  readonly totalRemainingFederalEsCents: Cents;
  readonly totalRemainingStateEsCents: Cents;
}

/** Evaluated Baseline or Business What-If scenario across the entity and all owners. */
export interface EntityScenarioOutcome {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly isBaseline: boolean;
  readonly k1Batch: ProFormaK1Batch;
  readonly owners: readonly OwnerScenarioOutcome[];
  readonly groupTotals: GroupScenarioTotals;
}

/** Complete output of runEntityFlowThroughPlanning. */
export interface EntityFlowThroughResult {
  readonly entityId: string;
  readonly entityName: string;
  readonly entityType: LinkedEntityType;
  readonly taxYear: TaxYear;
  readonly stateCode: string | null;
  readonly ownerCount: number;
  readonly baseline: EntityScenarioOutcome;
  readonly scenarios: readonly EntityScenarioOutcome[];
  readonly allScenarios: readonly EntityScenarioOutcome[];
}

/** Re-exported Form 1040 result alias for flow-through module coupling hygiene. */
export type FlowThroughForm1040Result = Form1040Result;
/** Re-exported quarterly estimates input alias for flow-through module coupling hygiene. */
export type FlowThroughEstimatesInput = import('./types.ts').QuarterlyEstimatesInput;
/** Re-exported quarterly estimates result alias for flow-through module coupling hygiene. */
export type FlowThroughEstimatesResult = QuarterlyEstimatesResult;
