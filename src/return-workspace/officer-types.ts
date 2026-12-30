/** Annual Form 1125-E workpapers. Last four digits are sufficient under the column (b) election. */
import type { Cents } from '../core/money.ts';

/** Form 8825 income references for the receipts test changed with the December 2025 revision. */
export const RENTAL_RECEIPT_LINES = { year: 2025, prior: '2, 19 and 20a', current: '2, 21 and 22a' } as const;

/** One officer. Absent evidence and a confirmed zero remain distinct. */
export interface OfficerRow {
  readonly name: string;
  readonly lastFour?: string;
  readonly timeBps?: number;
  readonly commonBps?: number;
  readonly preferredBps?: number;
  readonly compensationCents?: Cents;
}

/** Source amounts used to allocate compensation and establish the receipts threshold. */
export interface OfficerWorksheet {
  readonly rows: readonly OfficerRow[];
  readonly elsewhereCents?: Cents;
  readonly allocation?: string;
  readonly rentalReceiptsCents?: Cents;
  readonly reviewed: boolean;
}
