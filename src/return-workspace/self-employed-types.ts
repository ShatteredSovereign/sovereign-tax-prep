/** Saved annual Schedule 1 source amounts, distinct from the live calculations. */
import type { Cents } from '../core/money.ts';

/** Separate the plan worksheet maximum and Form 7206 line 13 from amounts claimed. */
export interface SelfEmployedPaper {
  readonly year: number;
  readonly planSource: string;
  readonly planLimit?: Cents;
  readonly retirement?: Cents;
  readonly planReviewed: boolean;
  readonly healthSource: string;
  readonly eligiblePremiums?: Cents;
  readonly earnedLimit?: Cents;
  readonly health?: Cents;
  readonly healthReviewed: boolean;
  readonly wagesReviewed: boolean;
}

/** The salary or trade income actually entered for this year. */
export interface IncomeSource {
  readonly key: string;
  readonly label: string;
  readonly earned?: Cents;
  readonly shareholder: boolean;
  readonly wages?: Cents;
}
