/** Securities and digital asset statement detail shared by FIFO and wash-sale accounting. */
import type { Cents } from '../core/money.ts';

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
  readonly costBasisCents: Cents;
  readonly quantity?: number;
  readonly ticker?: string;
  readonly cusip?: string;
  readonly isin?: string;
}
