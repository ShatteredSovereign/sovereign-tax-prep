/**
 * Input/output models for Forms 1120-S, 1065, and 1120, including Schedule L,
 * Schedule M-2 / AAA, Form 7203, and partner outside-basis workpapers.
 */
import type { Cents } from '../core/money.ts';
import type { TaxYear } from '../tax-packs/types.ts';
import type { TaxDiagnostic } from './types.ts';

/** One hundred percent expressed in the ownership units used on K-1s. */
export const FULL_OWNERSHIP_BPS = 10_000;

/** Form 7203 Part III lists each loss category before a separate total row. */
export const FIRST_LOSS_LINE = 35;
export const TOTAL_LOSS_LINE = 47;

/** Type `OwnerShareInput`. */
export interface OwnerShareInput {
  readonly name: string;
  readonly tin: string;
  readonly ownershipBps: number; // 10000 = 100.00%
  /** The preparer has not confirmed all required opening basis amounts. */
  readonly basisPending?: boolean;
  /** An opening or closing liability share lacks a matching amount for the other period. */
  readonly debtSharesPending?: boolean;
  /** Older partner editors stored a blank as zero in every liability field. */
  readonly explicitLiabilityZeros?: true;
  readonly guaranteedPaymentsCents?: Cents;
  readonly guaranteedCapitalCents?: Cents;
  /** Portion of service payments already included above. */
  readonly partnerMedicalCents?: Cents;
  readonly beginningTaxCapitalCents?: Cents;
  readonly propertyContributionCents?: Cents;
  readonly propertyDistributionCents?: Cents;
  readonly capitalIncreaseCents?: Cents;
  readonly capitalDecreaseCents?: Cents;
  readonly capitalExplanation?: string;
  readonly serviceDistributions?: boolean;
  readonly generalPartner?: boolean;
  /** Actual cash/property distribution for this owner. When any owner supplies this, K-1 uses actuals. */
  readonly distributionsCents?: Cents;
  readonly beginningStockBasisCents?: Cents;
  readonly beginningDebtBasisCents?: Cents;
  /** Principal is distinct from adjusted debt basis. One formal note or one open account. */
  readonly beginningLoanBalanceCents?: Cents;
  readonly openAccountDebt?: boolean;
  readonly oilGasDepletionCents?: Cents;
  readonly businessCreditReductionCents?: Cents;
  readonly stockBasisDecreaseCents?: Cents;
  readonly excessDepletionCents?: Cents;
  readonly creditRecaptureCents?: Cents;
  readonly stockBasisIncreaseCents?: Cents;
  readonly suspendedLossesByLine?: readonly Cents[];
  readonly capitalContributionsCents?: Cents;
  readonly shareholderLoanAdvancesCents?: Cents;
  readonly shareholderLoanRepaymentsCents?: Cents;
  readonly priorYearSuspendedLossCents?: Cents;
  /** Prior partner basis worksheet line 12, column E, separate from disallowed losses. */
  readonly priorNondeductibleCents?: Cents;
  readonly debtBasisReductionCarryforwardCents?: Cents;
  readonly beginningOutsideBasisCents?: Cents;
  readonly recourseLiabilitiesShareCents?: Cents;
  readonly nonrecourseLiabilitiesShareCents?: Cents;
  readonly qualifiedNonrecourseLiabilitiesShareCents?: Cents;
  readonly beginningRecourseLiabilitiesShareCents?: Cents;
  readonly beginningNonrecourseLiabilitiesShareCents?: Cents;
  readonly beginningQualifiedNonrecourseLiabilitiesShareCents?: Cents;
}

/** One Schedule L column (beginning or ending of tax year). */
export interface ScheduleLColumnInput {
  readonly cashCents?: Cents;
  readonly tradeNotesReceivableCents?: Cents;
  readonly badDebtAllowanceCents?: Cents;
  readonly governmentObligationsCents?: Cents;
  readonly taxExemptSecuritiesCents?: Cents;
  readonly mortgageLoansCents?: Cents;
  readonly otherInvestmentsCents?: Cents;
  readonly depletableAssetsCents?: Cents;
  readonly accumulatedDepletionCents?: Cents;
  readonly shortTermDebtCents?: Cents;
  readonly nonrecourseLoansCents?: Cents;
  readonly treasuryStockCents?: Cents;
  readonly inventoriesCents?: Cents;
  readonly otherCurrentAssetsCents?: Cents;
  readonly loansToOwnersCents?: Cents;
  readonly buildingsAndDepreciableAssetsCents?: Cents;
  readonly accumulatedDepreciationCents?: Cents;
  readonly landCents?: Cents;
  readonly intangibleAssetsCents?: Cents;
  readonly accumulatedAmortizationCents?: Cents;
  readonly otherAssetsCents?: Cents;
  readonly totalAssetsCents?: Cents;
  readonly accountsPayableCents?: Cents;
  readonly otherCurrentLiabilitiesCents?: Cents;
  readonly loansFromOwnersCents?: Cents;
  readonly mortgagesNotesBondsCents?: Cents;
  readonly otherLiabilitiesCents?: Cents;
  readonly capitalStockCents?: Cents;
  readonly partnersCapitalCents?: Cents;
  readonly additionalPaidInCapitalCents?: Cents;
  readonly retainedEarningsCents?: Cents;
  readonly otherEquityCents?: Cents;
  readonly totalLiabilitiesCents?: Cents;
  readonly totalEquityCents?: Cents;
  readonly totalLiabilitiesAndEquityCents?: Cents;
}

/** Schedule M-2 beginning balances and other AAA / OAA / PTI items. */
export interface ScheduleM2Input {
  readonly beginningAaaCents?: Cents;
  readonly beginningOaaCents?: Cents;
  readonly beginningPtiCents?: Cents;
  readonly otherAdditionsCents?: Cents;
  readonly otherReductionsCents?: Cents;
  readonly taxExemptIncomeCents?: Cents;
  readonly taxExemptExpensesCents?: Cents;
  readonly accumulatedEarningsAndProfitsCents?: Cents;
}

/** Separately stated amounts. Losses are signed, deductions positive. */
export interface SeparateItems {
  readonly rentalRealEstateCents?: Cents;
  readonly otherRentalIncomeCents?: Cents;
  readonly otherRentalExpensesCents?: Cents;
  readonly royaltiesCents?: Cents;
  readonly shortTermGainCents?: Cents;
  readonly longTermGainCents?: Cents;
  readonly section1231Cents?: Cents;
  readonly separateOtherIncomeCents?: Cents;
  readonly otherTaxExemptCents?: Cents;
  readonly section179DeductionCents?: Cents;
  readonly charitableCashCents?: Cents;
  readonly charitableNoncashCents?: Cents;
  readonly investmentInterestCents?: Cents;
  readonly section59eCents?: Cents;
  readonly separateOtherDeductionsCents?: Cents;
  readonly foreignTaxesCents?: Cents;
}

/** Type `BusinessIncomeInput`. */
export interface BusinessIncomeInput extends SeparateItems {
  readonly taxYear: TaxYear;
  readonly entityName: string;
  readonly ein: string;
  readonly grossReceiptsCents: Cents;
  readonly ordinaryDispositionCents?: Cents;
  readonly businessOtherIncomeCents?: Cents;
  readonly returnsAndAllowancesCents?: Cents;
  readonly costOfGoodsSoldCents?: Cents;
  readonly officerCompensationCents?: Cents;
  readonly salariesAndWagesCents?: Cents;
  readonly rentExpenseCents?: Cents;
  readonly depreciationForm4562Cents?: Cents;
  readonly otherDeductionsCents?: Cents;
  readonly separatelyStatedInterestCents?: Cents;
  readonly separatelyStatedDividendsCents?: Cents;
  readonly separatelyStatedTaxExemptInterestCents?: Cents;
  readonly distributionsCents?: Cents;
  readonly owners?: readonly OwnerShareInput[];
  readonly bookIncomeCents?: Cents;
  readonly nondeductibleExpensesCents?: Cents;
  readonly estimatedPaymentsCents?: Cents;
  readonly scheduleLBeginning?: ScheduleLColumnInput;
  readonly scheduleLEnding?: ScheduleLColumnInput;
  readonly scheduleM2?: ScheduleM2Input;
}

/** Schedule K-1 (1065) item L, distinct from the partner's outside basis. */
export interface TaxCapitalAccount {
  readonly beginningCents?: Cents;
  readonly cashContributedCents: Cents;
  readonly propertyContributedCents: Cents;
  readonly netIncomeCents: Cents;
  readonly increaseCents: Cents;
  readonly decreaseCents: Cents;
  readonly propertyDistributedCents: Cents;
  readonly endingCents?: Cents;
}

/** Type `GeneratedK1`. */
export interface GeneratedK1 extends SeparateItems {
  readonly ownerName: string;
  readonly ownerTin: string;
  readonly ownershipBps: number;
  readonly ordinaryBusinessIncomeCents: Cents;
  readonly interestIncomeCents: Cents;
  readonly dividendsCents: Cents;
  readonly taxExemptInterestCents: Cents;
  readonly guaranteedPaymentsCents: Cents;
  readonly guaranteedCapitalCents?: Cents;
  readonly partnerMedicalCents?: Cents;
  readonly nondeductibleExpensesCents?: Cents;
  readonly shareholderLoanRepaymentsCents?: Cents;
  readonly taxCapital?: TaxCapitalAccount;
  readonly serviceDistributions?: boolean;
  readonly deemedDistributionCents?: Cents;
  readonly selfEmploymentEarningsCents: Cents;
  readonly distributionsCents: Cents;
}

/** Computed Schedule L column with explicit Assets = Liabilities + Equity tie-out. */
export interface ScheduleLColumnResult {
  readonly cashCents: Cents;
  readonly totalAssetsCents: Cents;
  readonly totalLiabilitiesCents: Cents;
  readonly totalEquityCents: Cents;
  readonly totalLiabilitiesAndEquityCents: Cents;
  readonly balanced: boolean;
  readonly imbalanceCents: Cents;
}

/** Beginning and ending Schedule L with diagnostics. */
export interface ScheduleLResult {
  readonly beginning: ScheduleLColumnResult | null;
  readonly ending: ScheduleLColumnResult | null;
  readonly balanced: boolean;
}

/** Schedule M-2 AAA / OAA / PTI rollforward. */
export interface ScheduleM2Result {
  readonly beginningAaaCents: Cents;
  readonly ordinaryIncomeCents: Cents;
  readonly separatelyStatedIncomeCents: Cents;
  readonly otherAdditionsCents: Cents;
  readonly ordinaryLossCents: Cents;
  readonly separatelyStatedLossCents: Cents;
  readonly nondeductibleExpensesCents: Cents;
  readonly otherReductionsCents: Cents;
  readonly aaaBeforeDistributionsCents: Cents;
  readonly distributionsFromAaaCents: Cents;
  readonly endingAaaCents: Cents;
  readonly beginningOaaCents: Cents;
  readonly taxExemptIncomeCents: Cents;
  readonly taxExemptExpensesCents: Cents;
  readonly endingOaaCents: Cents;
  readonly beginningPtiCents: Cents;
  readonly distributionsFromPtiCents: Cents;
  readonly endingPtiCents: Cents;
  readonly dividendDistributionsCents: Cents;
  readonly accumulatedEarningsAndProfitsCents: Cents;
}

/** The columns of a single Part III row, including line 47. */
export interface BasisLossRow {
  readonly current: Cents;
  readonly prior: Cents;
  readonly stock: Cents;
  readonly debt: Cents;
  readonly carry: Cents;
}

/** Form 7203 shareholder stock and debt basis. */
export interface Form7203Result {
  readonly increases: readonly Cents[];
  readonly reductions: readonly Cents[];
  readonly losses: readonly BasisLossRow[];
  readonly beginningLoanBalanceCents: Cents;
  readonly advancesCents: Cents;
  readonly repaymentsCents: Cents;
  readonly endingLoanBalanceCents: Cents;
  readonly nontaxableRepaymentCents: Cents;
  readonly nondeductibleDebtCents: Cents;
  readonly stockBasisDecreaseCents: Cents;
  readonly ownerName: string;
  readonly ownerTin: string;
  readonly beginningStockBasisCents: Cents;
  readonly capitalContributionsCents: Cents;
  readonly incomeIncreasesCents: Cents;
  readonly stockBasisBeforeDistributionsCents: Cents;
  readonly nontaxableDistributionsCents: Cents;
  readonly dividendDistributionsCents: Cents;
  readonly excessDistributionGainCents: Cents;
  readonly nondeductibleExpensesCents: Cents;
  readonly allowableLossCents: Cents;
  readonly endingStockBasisCents: Cents;
  readonly beginningDebtBasisCents: Cents;
  readonly debtBasisRestorationCents: Cents;
  readonly debtBasisAfterLossesCents: Cents;
  readonly endingDebtBasisCents: Cents;
  readonly suspendedLossCarryforwardCents: Cents;
}

/** IRC §705 / §752 partner outside basis. */
export interface PartnerBasisResult {
  readonly ownerName: string;
  readonly ownerTin: string;
  readonly beginningOutsideBasisCents: Cents;
  readonly capitalContributionsCents: Cents;
  readonly liabilityShareIncreaseCents: Cents;
  readonly liabilityShareDecreaseCents: Cents;
  readonly recourseLiabilitiesShareCents: Cents;
  readonly nonrecourseLiabilitiesShareCents: Cents;
  readonly qualifiedNonrecourseLiabilitiesShareCents: Cents;
  readonly incomeIncreasesCents: Cents;
  readonly distributionsCents: Cents;
  readonly excessDistributionGainCents: Cents;
  /** Portion of current and carried nondeductible expenses that reduced outside basis. */
  readonly nondeductibleExpensesCents: Cents;
  readonly suspendedNondeductibleCents: Cents;
  readonly allowableLossCents: Cents;
  readonly endingOutsideBasisCents: Cents;
  readonly suspendedLossCarryforwardCents: Cents;
}

/** Type `BusinessReturnResult`. */
export interface BusinessReturnResult {
  readonly form: '1120-S' | '1065' | '1120';
  readonly taxYear: TaxYear;
  readonly entityName: string;
  readonly ein: string;
  readonly grossProfitCents: Cents;
  readonly totalDeductionsCents: Cents;
  readonly ordinaryBusinessIncomeCents: Cents;
  readonly corporateTaxCents: Cents;
  readonly balanceDueCents: Cents;
  readonly refundCents: Cents;
  readonly scheduleM1BookToTaxDiffCents: Cents;
  readonly analysisIncomeCents?: Cents;
  readonly k1s: readonly GeneratedK1[];
  readonly scheduleL: ScheduleLResult | null;
  readonly scheduleM2: ScheduleM2Result | null;
  readonly form7203: readonly Form7203Result[];
  readonly partnerBasis: readonly PartnerBasisResult[];
  readonly diagnostics: readonly TaxDiagnostic[];
}
