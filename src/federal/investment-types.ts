/** Investment statement detail for individual returns, including pass-through income. */
import type { Cents } from '../core/money.ts';

/** Annual amounts from the shareholder's own K-1 and Form 7203. Unknown amounts remain absent. */
export interface ShareholderDistribution {
  readonly stockBasisCents?: Cents;
  readonly distributionCents?: Cents;
  readonly nondeductibleCents?: Cents;
  readonly notePrincipalCents?: Cents;
  readonly holdingPeriod?: 'short' | 'long' | 'mixed';
  readonly evidence?: string;
  readonly reviewed: boolean;
}

/** Schedule K-1 activity distinct from separately reported portfolio income. */
export interface ScheduleK1Input {
  readonly entityName: string;
  readonly entityEin: string;
  readonly entityType: '1120-S' | '1065' | '1041';
  readonly shareholderDistribution?: ShareholderDistribution;
  /** Older records mapped blank fields to zero. Only an explicit entry confirms zero. */
  readonly ordinaryReported?: boolean;
  readonly rentalReported?: boolean;
  readonly ordinaryBusinessIncomeCents: Cents;
  readonly netRentalIncomeCents?: Cents;
  readonly shortTermGainCents?: Cents;
  readonly longTermGainCents?: Cents;
  readonly interestIncomeCents?: Cents;
  readonly taxExemptInterestCents?: Cents;
  /** Total ordinary dividends including the qualified portion. */
  readonly ordinaryDividendsCents?: Cents;
  readonly qualifiedDividendsCents?: Cents;
  readonly qbiEligibleCents?: Cents;
  readonly selfEmploymentEarningsCents?: Cents;
  /** Farm partnership earnings use Schedule SE line 1a instead of line 2. */
  readonly farmSelfEmployment?: boolean;
  /** When true, the K-1 is a passive activity subject to Form 8582. */
  readonly passiveActivity?: boolean;
  /** May differ from the business activity. Legacy entries use passiveActivity for both. */
  readonly rentalPassiveActivity?: boolean;
}

/** Type `Form1099B`. */
export interface Form1099B {
  readonly statement?: '1099-B' | '1099-DA' | 'none';
  readonly saleTxnId?: string;
  readonly digitalAsset?: boolean;
  readonly description: string;
  readonly dateAcquired: string;
  readonly dateSold: string;
  readonly proceedsCents: Cents;
  readonly costBasisCents: Cents;
  readonly adjustmentCents?: Cents;
  /** IRS Form 8949 column (f) code, such as `W` (wash sale) or `D` (market discount). */
  readonly adjustmentCode?: string;
  /** Form 1099-B Box 1g wash-sale loss disallowed. When present, §1091 is not recomputed on this lot. */
  readonly washSaleDisallowedCents?: Cents;
  /** Form 1099-B Box 1f accrued market discount (IRS adjustment code `D`). */
  readonly marketDiscountCents?: Cents;
  readonly term: 'short' | 'long';
  readonly basisReportedToIrs: boolean;
  readonly quantity?: number;
  readonly ticker?: string;
  readonly cusip?: string;
  readonly isin?: string;
}

/** Unsold replacement lot used for IRC §1091 wash-sale basis adjustments. */
export interface OpenSecurityLotInput {
  readonly lotId?: string;
  readonly ira?: boolean;
  readonly digitalAsset?: boolean;
  readonly description: string;
  readonly dateAcquired: string;
  /** A retirement holding can identify replacement shares without reporting their cost. */
  readonly costBasisCents: Cents | null;
  readonly quantity?: number;
  readonly ticker?: string;
  readonly cusip?: string;
  readonly isin?: string;
}

/** A retirement disposition can document an earlier replacement purchase.
 * It never supplies taxable proceeds or an open position. */
export interface RetirementSale extends OpenSecurityLotInput {
  readonly ira: true;
  readonly lotId: string;
  readonly saleTxnId: string;
  readonly dateSold: string;
  readonly quantity: number;
}

/** Distinct evidence for taxable proceeds, remaining shares and closed retirement shares. */
export interface SecurityPositions {
  readonly forms1099B?: readonly Form1099B[];
  readonly openSecurityLots?: readonly OpenSecurityLotInput[];
  readonly retirementSales?: readonly RetirementSale[];
}

export type { InvestmentAdjustments } from './investment-adjustments.ts';
