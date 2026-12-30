/**
 * Persisted working-return model for ordinary dollar-input preparation.
 * Money is integer cents internally; the UI always shows dollars.
 */
import type { Cents } from '../core/money.ts';
import type { StructuredHandoffAddress } from '../handoff/handoff-identity.ts';
import type { OfficerWorksheet } from './officer-types.ts';
import type { WorkspaceWage } from './wage-edits.ts';
import type { OwnerShareInput, ScheduleLColumnInput, ScheduleM2Input, SeparateItems } from '../federal/business-types.ts';
import type { FilingStatus, TaxYear } from '../tax-packs/types.ts';
import type {
  FilingMode, Form1040Input, Form1040Result,
  Form1099B, Form1099Div, Form1099Int, Form1099Nec,
  Form6781Input, Form8582Input, OpenSecurityLotInput,
  ScheduleAInput, ScheduleCInput, ScheduleEPropertyInput,
  ScheduleK1Input, TaxpayerIdentity,
} from '../federal/types.ts';

export const RETURN_WORKSPACE_SCHEMA = 'sovereign.return-workspace.v1' as const;

export type ReturnFormKind = '1040' | '1120-S' | '1065' | '1120';

/** MACRS / §179 / bonus asset entered on the Form 4562 workpaper. */
export interface WorkspaceAsset {
  readonly originalMidQuarter?: boolean;
  readonly acquisitionDate?: string;
  readonly dateSold?: string;
  readonly deferDepreciation?: boolean;
  readonly assetId: string;
  readonly description: string;
  readonly placedInService: string;
  readonly costCents: Cents;
  readonly recoveryYears: 3 | 5 | 7 | 10 | 15 | 20 | 27.5 | 39;
  readonly section179Cents: Cents;
  readonly electOutOfBonus: boolean;
  readonly activity: 'schedule-c' | 'schedule-e' | 'business';
  readonly propertyId: string;
  readonly priorAccumulatedCents: Cents;
  readonly disposed: boolean;
}

/** Form 4797 disposition of business property. */
export interface WorkspaceDisposition {
  readonly assetId?: string;
  readonly acquisitionDate?: string;
  /** Explicitly pending evidence. Only a holding-period-independent ordinary amount can be reported. */
  readonly acquisitionDateUnavailable?: boolean;
  readonly dispositionId: string;
  readonly description: string;
  readonly dateSold: string;
  readonly proceedsCents: Cents;
  readonly costCents: Cents;
  readonly accumulatedDepreciationCents: Cents;
}

/** One custodial account or wallet used for FIFO lot accounting. */
export interface WorkspaceAccount {
  readonly accountId: string;
  readonly label: string;
  readonly kind: 'taxable' | 'ira' | 'crypto' | 'wallet';
  /** A missing balance is unknown even when a statement reports the close. */
  readonly openingCashCents?: Cents;
}

/** Opening or remaining tax lot. Quantity is a decimal string to preserve crypto units. */
export interface WorkspaceLot {
  readonly lotId: string;
  /** Only the return where a manual opening lot was entered may edit its original terms. */
  readonly manualEntryYear?: number;
  readonly digitalAsset?: boolean;
  readonly accountId: string;
  readonly symbol: string;
  readonly quantity: string;
  readonly dateAcquired: string;
  /** Null only when the retirement account statement omits the security's cost. */
  readonly costCents: Cents | null;
  readonly ira: boolean;
}

/** Normalized activity row imported from a source CSV or typed by the preparer. */
export interface WorkspaceActivity {
  readonly txnId: string;
  /** Distinguish ambiguous transfer rows and blank source fields from a reported net USD amount. */
  readonly cashSource?: 'onchain' | 'usd' | 'unreported';
  readonly digitalAsset?: boolean;
  readonly transferReference?: string;
  readonly marketValueCents?: Cents;
  readonly swapQuote?: 'USDC';
  readonly date: string;
  readonly accountId: string;
  readonly action: string;
  readonly symbol: string;
  readonly quantity: string;
  readonly proceedsCents: Cents;
  readonly costCents: Cents;
  readonly feeCents: Cents;
  readonly ira: boolean;
  readonly sourceFile: string;
}

/** RSU vest used to correct broker basis on a later sale. */
export interface WorkspaceRsuVest {
  readonly accountId?: string;
  readonly grossShares?: string;
  readonly vestId: string;
  readonly symbol: string;
  readonly vestDate: string;
  readonly shares: string;
  readonly fmvPerShareCents: Cents;
  readonly wagesIncludedInW2: boolean;
}

/** Staking or other ordinary digital-asset income. */
export interface WorkspaceStakingReward {
  readonly rewardId: string;
  readonly date: string;
  readonly symbol: string;
  readonly quantity: string;
  readonly fmvCents: Cents;
  readonly accountId: string;
}

/** A saved pass-through entry keeps the two sources of exempt interest separate for editing. */
export interface IndividualK1 extends ScheduleK1Input {
  readonly entryId: string;
  readonly exemptInterestDividendsCents: Cents;
}

/** Individual Form 1040 working papers. */
export interface IndividualReturnPapers {
  readonly scheduleEQuestions?: NonNullable<Form1040Input['scheduleEQuestions']>;
  readonly personalHeader?: NonNullable<Form1040Input['personalHeader']>;
  /** Unused net Section 1231 losses at the start of this year. Blank years remain unknown. */
  readonly section1231Losses?: readonly { readonly year: number; readonly amountCents: Cents }[];
  readonly selfEmployed?: import('./self-employed-types.ts').SelfEmployedPaper;
  readonly filing4952?: boolean;
  readonly filingStatus: FilingStatus;
  readonly filingMode: FilingMode;
  readonly taxpayer: TaxpayerIdentity;
  readonly spouse?: TaxpayerIdentity;
  readonly w2s: readonly WorkspaceWage[];
  /** Local counters prevent stale reviews after a rapid correction and reversal of a W-2 box. */
  readonly wageEdits?: Readonly<Record<string, number>>;
  readonly forms1099Int: readonly Form1099Int[];
  readonly forms1099Div: readonly Form1099Div[];
  readonly forms1099Nec: readonly Form1099Nec[];
  readonly forms1099B: readonly Form1099B[];
  readonly openSecurityLots: readonly OpenSecurityLotInput[];
  readonly scheduleA?: ScheduleAInput;
  readonly scheduleC: readonly ScheduleCInput[];
  readonly scheduleEProperties: readonly ScheduleEPropertyInput[];
  readonly rentalDrawsTotalCents?: Cents;
  readonly scheduleK1s?: readonly IndividualK1[];
  readonly qbiLossCarryforwardCents?: Cents;
  readonly form8582?: Form8582Input;
  readonly specialGains?: Form1040Input['specialGains'];
  readonly form6781?: Form6781Input;
  readonly investmentAdjustments?: NonNullable<Form1040Input['investmentAdjustments']>;
  readonly otherIncomeCents: Cents;
  readonly estimatedTaxPaymentsCents: Cents;
  readonly shortTermCapitalLossCarryforwardCents: Cents;
  readonly longTermCapitalLossCarryforwardCents: Cents;
  readonly passiveActivityLossCarryforwardCents: Cents;
  readonly rsuVests: readonly WorkspaceRsuVest[];
  readonly stakingRewards: readonly WorkspaceStakingReward[];
  readonly applyCryptoWashSales: boolean;
}

/** Entity Form 1120-S / 1065 / 1120 working papers. */
export interface BusinessReturnPapers extends SeparateItems {
  readonly businessOtherIncomeCents?: Cents;
  readonly otherPartnershipIncomeCents?: Cents;
  readonly farmProfitCents?: Cents;
  readonly depreciationElsewhereCents?: Cents;
  readonly depletionCents?: Cents;
  readonly energyBuildingsCents?: Cents;
  readonly separatelyStatedTaxExemptInterestCents?: Cents;
  readonly selectedOwner?: number;
  /** Local review namespaces. Never part of a tax input, handoff, or opening balance. */
  readonly ownerReviewIds?: Readonly<Record<number, string>>;
  readonly entityName: string;
  readonly ein: string;
  readonly address?: StructuredHandoffAddress;
  readonly grossReceiptsCents: Cents;
  readonly returnsAndAllowancesCents: Cents;
  readonly costOfGoodsSoldCents: Cents;
  readonly officerCompensationCents: Cents;
  readonly officerCompensationEntered?: boolean;
  readonly officers?: OfficerWorksheet;
  readonly salariesAndWagesCents: Cents;
  readonly rentExpenseCents: Cents;
  readonly repairsCents?: Cents;
  readonly badDebtsCents?: Cents;
  readonly taxesAndLicensesCents?: Cents;
  readonly interestExpenseCents?: Cents;
  readonly advertisingCents?: Cents;
  readonly pensionCents?: Cents;
  readonly employeeBenefitsCents?: Cents;
  readonly mealsCents?: Cents;
  readonly depreciationForm4562Cents: Cents;
  readonly depreciationOverride?: boolean;
  readonly otherDeductionsCents: Cents;
  readonly separatelyStatedInterestCents: Cents;
  readonly separatelyStatedDividendsCents: Cents;
  readonly distributionsCents: Cents;
  readonly bookIncomeCents: Cents;
  readonly bookIncomeEntered?: boolean;
  /** Signed direct book entries to Schedule L retained earnings, outside income and distributions. */
  readonly retainedEarningsAdjustmentCents?: Cents;
  readonly retainedEarningsExplanation?: string;
  readonly bookAdjustmentsReviewed?: boolean;
  readonly bookAdjustmentDetails?: string;
  readonly taxBasisBalanceSheet?: boolean;
  readonly beginningAllocableDebtCents?: Cents;
  readonly endingAllocableDebtCents?: Cents;
  readonly beginningDebtExplanation?: string;
  readonly endingDebtExplanation?: string;
  /** Scope each explanation to the exact book-to-tax difference the preparer saw. */
  readonly beginningDebtDifferenceCents?: Cents;
  readonly endingDebtDifferenceCents?: Cents;
  readonly taxOnlyIncomeCents?: Cents;
  readonly bookOnlyDepreciationCents?: Cents;
  readonly bookOnlyTravelCents?: Cents;
  readonly bookOnlyGiftsCents?: Cents;
  readonly bookOnlyExpensesCents?: Cents;
  readonly bookExemptInterestCents?: Cents;
  readonly bookOnlyIncomeCents?: Cents;
  readonly taxOnlyDepreciationCents?: Cents;
  readonly taxOnlyDeductionsCents?: Cents;
  readonly nondeductibleExpensesCents: Cents;
  readonly owners: readonly OwnerShareInput[];
  readonly scheduleLBeginning?: ScheduleLColumnInput;
  readonly scheduleLEnding?: ScheduleLColumnInput;
  readonly scheduleM2?: ScheduleM2Input;
}

/** Prior-year takeover balances keyed in dollars from a retiring preparer's return. */
export interface PriorYearTakeover {
  readonly sourceYear: number;
  readonly notes: string;
  readonly scheduleL?: ScheduleLColumnInput;
  readonly scheduleM2?: ScheduleM2Input;
  readonly owners: readonly OwnerShareInput[];
  readonly assets: readonly WorkspaceAsset[];
  readonly shortTermCapitalLossCarryforwardCents: Cents;
  readonly longTermCapitalLossCarryforwardCents: Cents;
  readonly passiveActivityLossCarryforwardCents: Cents;
}

/** One append-only workspace audit event. */
export interface WorkspaceAuditEvent {
  readonly reversedDisposition?: WorkspaceDisposition;
  readonly at: string;
  readonly actor: string;
  readonly action: string;
  readonly detail: string;
}

/** Fingerprints of amounts first carried in, separate from the preparer's later-year edits. */
export interface InvestmentOpening {
  readonly section1231Losses?: IndividualReturnPapers['section1231Losses'];
  readonly sourceYear: number;
  readonly otherBalances: string;
  readonly shortTermCents: Cents;
  readonly longTermCents: Cents;
  readonly rows: readonly (readonly [string, string])[];
  /** Later-year originals that also appeared in a corrected prior-year source file. */
  readonly retainedRows?: readonly string[];
}

/** Prior business openings retained for review before later-year correction. */
export interface BusinessOpening {
  readonly sourceYear: number;
  /** Per-field digests for reviewing entity corrections without duplicating identifiers. */
  readonly identity?: { readonly entityName: string; readonly ein: string; readonly address?: string };
  /** Unresolved book or shareholder differences at the prior close, retained until refreshed. */
  readonly warnings?: readonly string[];
  readonly pendingOfficerBasis?: true;
  readonly owners: readonly { readonly key: string; readonly values: object }[];
  readonly scheduleL: ScheduleLColumnInput | undefined;
  readonly m2: object;
  readonly assets: readonly WorkspaceAsset[];
}

/** Complete persisted working return. */
export interface ReturnWorkspace {
  readonly investmentOpening?: InvestmentOpening;
  readonly businessOpening?: BusinessOpening;
  /** A later year opened for corrections must not report stale totals. */
  readonly openingReviewWarning?: string;
  readonly returnId?: string;
  readonly returnLabel?: string;
  readonly otherReturns?: readonly {
    readonly id: string;
    readonly label: string;
    readonly form: ReturnFormKind;
    readonly taxYear: TaxYear;
  }[];
  readonly savedYears?: readonly { readonly taxYear: TaxYear; readonly snapshotId: string }[];
  /** Deferred security losses attached to next January's actual purchases by transaction ID. */
  readonly replacementBasis?: readonly { readonly txnId: string; readonly extraCents: Cents }[];
  readonly schemaVersion: typeof RETURN_WORKSPACE_SCHEMA;
  readonly form: ReturnFormKind;
  readonly taxYear: TaxYear;
  readonly live: boolean;
  readonly individual: IndividualReturnPapers;
  readonly business: BusinessReturnPapers;
  readonly assets: readonly WorkspaceAsset[];
  readonly dispositions: readonly WorkspaceDisposition[];
  readonly accounts: readonly WorkspaceAccount[];
  /** Statement evidence belongs to the current year, separate from carried account openings. */
  readonly cashStatements?: readonly { readonly accountId: string; readonly closingCents: Cents }[];
  readonly lots: readonly WorkspaceLot[];
  readonly activity: readonly WorkspaceActivity[];
  readonly takeover: PriorYearTakeover | null;
  readonly handoffSealSha256: string | null;
  readonly audit: readonly WorkspaceAuditEvent[];
}

type Kind = 'deposit' | 'withdrawal' | 'staking';

/** Wallet activity awaiting clarification, with a null amount when valuation is still missing. */
export interface WalletQuestion {
  readonly kind: Kind;
  readonly txnId: string;
  readonly date: string;
  readonly accountId: string;
  readonly symbol: string;
  readonly quantity: string;
  readonly amountCents: Cents | null;
  readonly question: string;
}

/** Honest internal check. Never a hardcoded pass. */
export interface InternalTieOut {
  readonly rentalAllocations?: NonNullable<Form1040Result['form8582']>['rentalAllocations'];
  readonly wallet?: {
    readonly suspenseCents: Cents | null;
    readonly stakingCents: Cents;
    readonly questions: readonly WalletQuestion[];
  };
  readonly form: ReturnFormKind;
  readonly taxYear: number;
  readonly entityName: string;
  readonly rows: readonly { readonly section: string; readonly line: string; readonly label: string; readonly amountCents: Cents; readonly pending?: string }[];
  readonly checks: readonly InternalCheck[];
}

/** One labeled internal check. `applies` is false when the form has no such schedule. */
export interface InternalCheck {
  readonly checkId: string;
  readonly label: string;
  readonly applies: boolean;
  readonly passed: boolean | null;
  readonly detail: string;
  readonly leftCents: Cents | null;
  readonly rightCents: Cents | null;
  readonly differenceCents: Cents | null;
}
