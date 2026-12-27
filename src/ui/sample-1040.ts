/**
 * Shared sample Form 1040 builder for local Web UI planning and delivery panels.
 */
import { dollars } from '../core/money.ts';
import type { Form1040Input } from '../federal/types.ts';
import type { FilingStatus, TaxYear } from '../tax-packs/types.ts';

/** Dollar-denominated identity and wage inputs from the local UI forms. */
export interface UiWageReturnInput {
  readonly taxYear: TaxYear;
  readonly filingStatus: FilingStatus;
  readonly wagesDollars: number;
  readonly fedWithheldDollars: number;
  readonly stateWithheldDollars: number;
  readonly taxpayerName: string;
}

function splitName(fullName: string): { readonly firstName: string; readonly lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter((p) => p.length > 0);
  return { firstName: parts[0] ?? 'Local', lastName: parts.length > 1 ? parts.slice(1).join(' ') : 'Taxpayer' };
}

function wholeDollars(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

/** Build a deterministic Form 1040 wage return from UI dollar inputs. */
export function buildUiWageReturn(input: UiWageReturnInput): Form1040Input {
  const wages = dollars(wholeDollars(input.wagesDollars));
  const name = splitName(input.taxpayerName);
  return {
    taxYear: input.taxYear,
    filingStatus: input.filingStatus,
    filingMode: 'cpa',
    taxpayer: {
      firstName: name.firstName,
      lastName: name.lastName,
      ssn: '123-45-6789',
      dob: '1980-01-01',
      streetAddress: '100 Main St',
      city: 'Lake Charles',
      state: 'LA',
      zip: '70601',
    },
    w2s: [{
      employerName: 'Employer',
      employerEin: '12-3456789',
      wagesCents: wages,
      federalWithheldCents: dollars(wholeDollars(input.fedWithheldDollars)),
      socialSecurityWagesCents: wages,
      medicareWagesCents: wages,
      stateWithheldCents: dollars(wholeDollars(input.stateWithheldDollars)),
    }],
    stateWithheldCents: dollars(wholeDollars(input.stateWithheldDollars)),
  };
}
