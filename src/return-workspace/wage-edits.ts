/** Separate W-2 Medicare evidence from federal withholding and ordinary wages. */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { W2Input } from '../federal/types.ts';

/** W-2 amounts are dollars as entered by the preparer. Blank Medicare boxes are unknown. */
export interface W2Dollars {
  readonly employerName: string;
  readonly wages: unknown;
  readonly federalWithheld: unknown;
  readonly medicareWages?: unknown;
  readonly medicareWithheld?: unknown;
  readonly editIndex?: string;
}

function medicareAmount(raw: unknown, previous?: number): number | undefined {
  if (raw === undefined) return previous;
  if (typeof raw === 'string' && !raw.trim()) return undefined;
  if (raw === null || (typeof raw === 'string' && !/\d/.test(raw))) fail('INVALID_INPUT', 'Check the W-2 Medicare amount.');
  const amount = parseDollarAmountToCents(raw, 'W-2 Medicare amount');
  if (amount < 0) fail('INVALID_INPUT', 'W-2 Medicare amounts cannot be negative.');
  return amount;
}

function socialSecurityWages(previous: W2Input | undefined, wagesCents: number) {
  return previous && previous.socialSecurityWagesCents !== previous.wagesCents ? previous.socialSecurityWagesCents : wagesCents;
}

/** Older workpapers copied Box 1 to Box 5 without recording the source. Require confirmation on edit. */
export function reviewMedicareWages(row: W2Input): W2Input {
  if (row.medicareWagesFromBox1 !== undefined || row.medicareWithheldCents !== undefined) return row;
  if (row.medicareWagesCents !== row.wagesCents) return row;
  return { ...row, medicareWagesFromBox1: true };
}

/** Keep separately documented amounts on partial edits. Explicit blanks remove the evidence. */
export function wageStatement(input: W2Dollars, previous?: W2Input): W2Input {
  const { medicareWithheldCents, ...saved }: Partial<W2Input> = previous ? reviewMedicareWages(previous) : {};
  const wagesCents = parseDollarAmountToCents(input.wages, 'W-2 wages');
  const box5 = medicareAmount(input.medicareWages, saved.medicareWagesFromBox1 ? undefined : saved.medicareWagesCents);
  const box6 = medicareAmount(input.medicareWithheld, medicareWithheldCents);
  return {
    ...saved,
    employerName: sanitizeText(input.employerName) || 'Employer',
    employerEin: saved.employerEin ?? '',
    wagesCents,
    federalWithheldCents: parseDollarAmountToCents(input.federalWithheld, 'W-2 withholding'),
    socialSecurityWagesCents: socialSecurityWages(previous, wagesCents),
    medicareWagesCents: box5 ?? wagesCents,
    medicareWagesFromBox1: box5 === undefined,
    ...(box6 === undefined ? {} : { medicareWithheldCents: box6 }),
  };
}
