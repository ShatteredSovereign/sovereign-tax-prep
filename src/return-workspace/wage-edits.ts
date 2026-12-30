/** Store only documented W-2 withholding and Social Security amounts in the return. */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import type { W2Input } from '../federal/types.ts';

/** A historical editor default of zero or copied wage has no recorded source. */
export interface WorkspaceWage extends Omit<W2Input, 'federalWithheldCents' | 'socialSecurityWagesCents' |
  'federalWithholdingMissing' | 'socialSecurityWagesFromBox1'> {
  readonly federalWithheldCents?: number;
  readonly socialSecurityWagesCents?: number;
  readonly separateWageBoxes?: true;
}

/** W-2 amounts are dollars. Empty optional controls remove the prior value. */
export interface W2Dollars {
  readonly employerName: string;
  readonly wages: unknown;
  readonly federalWithheld?: unknown;
  readonly socialSecurityWages?: unknown;
  readonly socialSecurityTips?: unknown;
  readonly medicareWages?: unknown;
  readonly medicareWithheld?: unknown;
  readonly editIndex?: string;
}

/** Assign a new version only to a corrected source box. The other box keeps its review. */
export function wageEditVersions(
  versions: Readonly<Record<string, number>> | undefined,
  index: number,
  previous: WorkspaceWage | undefined,
  next: WorkspaceWage,
) {
  if (!previous) return versions;
  const payerChanged = previous.employerName !== next.employerName;
  const edits = { ...versions };
  const key = 'w2-' + String(index) + ':Box ';
  if (payerChanged || previous.wagesCents !== next.wagesCents) edits[key + '1'] = (edits[key + '1'] ?? 0) + 1;
  if (payerChanged || previous.federalWithheldCents !== next.federalWithheldCents) edits[key + '2'] = (edits[key + '2'] ?? 0) + 1;
  return edits;
}

function wageAmount(raw: unknown, label: string, previous?: number): number | undefined {
  if (raw === undefined) return previous;
  if (typeof raw === 'string' && !raw.trim()) return undefined;
  if (raw === null || (typeof raw === 'string' && !/\d/.test(raw))) fail('INVALID_INPUT', 'Check W-2 ' + label + '.');
  const amount = parseDollarAmountToCents(raw, 'W-2 ' + label);
  if (amount < 0) fail('INVALID_INPUT', 'W-2 ' + label + ' cannot be negative.');
  return amount;
}

function reviewMedicareWages(row: WorkspaceWage): WorkspaceWage {
  if (row.medicareWagesFromBox1 !== undefined || row.medicareWithheldCents !== undefined) return row;
  if (row.medicareWagesCents !== row.wagesCents) return row;
  return { ...row, medicareWagesFromBox1: true };
}

/** Older manual rows lack an EIN and could not distinguish an empty Box 2 or confirm Box 3. */
export function reviewWageEvidence(row: WorkspaceWage): WorkspaceWage {
  const reviewed = reviewMedicareWages(row);
  if (reviewed.separateWageBoxes || reviewed.employerEin) return reviewed;
  const { federalWithheldCents, socialSecurityWagesCents, ...rest } = reviewed;
  return {
    ...rest,
    ...(federalWithheldCents ? { federalWithheldCents } : {}),
    ...(socialSecurityWagesCents === undefined || socialSecurityWagesCents === row.wagesCents ? {} : { socialSecurityWagesCents }),
  };
}

/** Carry missing-source markers alongside provisional computation values, never back into the workpaper. */
export function wageInput(row: WorkspaceWage): W2Input {
  const reviewed = reviewWageEvidence(row);
  return {
    ...reviewed,
    federalWithheldCents: reviewed.federalWithheldCents ?? 0,
    socialSecurityWagesCents: reviewed.socialSecurityWagesCents ?? reviewed.wagesCents,
    ...(reviewed.federalWithheldCents === undefined ? { federalWithholdingMissing: true } : {}),
    ...(reviewed.socialSecurityWagesCents === undefined ? { socialSecurityWagesFromBox1: true } : {}),
  };
}

function payrollBoxes(input: W2Dollars, previous: Partial<WorkspaceWage>) {
  const box2 = wageAmount(input.federalWithheld, 'Box 2', previous.federalWithheldCents);
  const box3 = wageAmount(input.socialSecurityWages, 'Box 3', previous.socialSecurityWagesCents);
  const box7 = wageAmount(input.socialSecurityTips, 'Box 7', previous.socialSecurityTipsCents);
  return {
    ...(box2 === undefined ? {} : { federalWithheldCents: box2 }),
    ...(box3 === undefined ? {} : { socialSecurityWagesCents: box3 }),
    ...(box7 === undefined ? {} : { socialSecurityTipsCents: box7 }),
  };
}

/** Keep separately documented amounts on partial edits. Explicit blanks remove the evidence. */
export function wageStatement(input: W2Dollars, previous?: WorkspaceWage): WorkspaceWage {
  const reviewed: Partial<WorkspaceWage> = previous ? reviewWageEvidence(previous) : {};
  const { federalWithheldCents, socialSecurityWagesCents, socialSecurityTipsCents, medicareWithheldCents, ...saved } = reviewed;
  const wagesCents = parseDollarAmountToCents(input.wages, 'W-2 wages');
  const box5 = wageAmount(input.medicareWages, 'Box 5', saved.medicareWagesFromBox1 ? undefined : saved.medicareWagesCents);
  const box6 = wageAmount(input.medicareWithheld, 'Box 6', medicareWithheldCents);
  return {
    ...saved,
    employerName: sanitizeText(input.employerName) || 'Employer',
    employerEin: saved.employerEin ?? '',
    wagesCents,
    separateWageBoxes: true,
    ...payrollBoxes(input, { federalWithheldCents, socialSecurityWagesCents, socialSecurityTipsCents }),
    medicareWagesCents: box5 ?? wagesCents,
    medicareWagesFromBox1: box5 === undefined,
    ...(box6 === undefined ? {} : { medicareWithheldCents: box6 }),
  };
}
