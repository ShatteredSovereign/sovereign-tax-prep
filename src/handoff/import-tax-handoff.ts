/**
 * Sealed sovereign.tax-handoff.v1 Importer for sovereign-tax-prep.
 *
 * Maps verified 6-column trial balance rows and entity metadata from
 * sovereign-accounting into Form 1040 Schedule C or entity Forms 1120-S / 1065 / 1120.
 * Never fabricates SSNs, EINs, or addresses.
 */
import type { Form1040Input } from '../federal/types.ts';
import { computeBusinessReturnFromHandoff } from './handoff-business.ts';
import {
  missingForm1040IdentityFields,
  resolveHandoffIdentity,
  taxpayerFromHandoffIdentity,
} from './handoff-identity.ts';
import { entityTypeForForm, resolveHandoffReturnForm } from './handoff-route.ts';
import type { ImportedTaxHandoff, TaxHandoffImportOptions } from './handoff-types.ts';
import {
  buildScheduleCInput,
  buildScheduleCSummary,
  prepareVerifiedV1,
  validateHandoffStructure,
} from './handoff-validate.ts';
import {
  importLegacyTaxSummary,
  isLegacyTaxSummary,
  unwrapAccountingEnvelope,
} from './normalize-handoff.ts';
import { decodeHandoffObject, TAX_HANDOFF_SCHEMA_VERSION, verifyTaxHandoffSeal } from './seal.ts';

export { TAX_HANDOFF_SCHEMA_VERSION, verifyTaxHandoffSeal };
export type {
  HandoffReturnForm,
  ImportedTaxHandoff,
  SealedTaxHandoffContract,
  TaxHandoff1040Bundle,
  TaxHandoffBusinessBundle,
  TaxHandoffImportOptions,
  TaxHandoffLineMapping,
  TaxHandoffReturnBundle,
  TaxHandoffScheduleCSummary,
  TaxHandoffTrialBalanceRow,
} from './handoff-types.ts';

function uniqueFields(fields: readonly string[]): readonly string[] {
  return [...new Set(fields)];
}

function centsToMoney(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(cents));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${String(whole)}.${frac}`;
}

function importedFromLegacy(payload: unknown, options: TaxHandoffImportOptions): ImportedTaxHandoff {
  const form = resolveHandoffReturnForm(payload, options.form, options.entityProfile);
  const identity = resolveHandoffIdentity(payload, options.entityProfile, form !== '1040');
  const taxpayer = taxpayerFromHandoffIdentity(identity, options.entityProfile, options.taxpayer);
  const legacy = importLegacyTaxSummary(payload, { ...options, taxpayer });
  const missingFields = uniqueFields([
    ...identity.missingFields,
    ...(form === '1040' ? missingForm1040IdentityFields(taxpayer) : []),
  ]);
  return {
    schemaVersion: TAX_HANDOFF_SCHEMA_VERSION,
    verifiedSealSha256: legacy.verifiedSealSha256,
    booksHeadHash: legacy.booksHeadHash,
    taxYear: legacy.taxYear,
    entityName: identity.legalName !== '' ? identity.legalName : legacy.entityName,
    form,
    entityType: entityTypeForForm(form),
    identity,
    missingFields,
    warnings: identity.warnings,
    scheduleCSummary: legacy.scheduleCSummary,
    form1040Input: form === '1040' ? legacy.form1040Input : undefined,
    ...(form !== '1040'
      ? {
          business: computeBusinessReturnFromHandoff({
            form,
            taxYear: legacy.taxYear,
            identity,
            rows: [
              { account: '4000', name: 'Gross Receipts', class: 'R', tax: centsToMoney(legacy.scheduleCSummary.grossReceiptsCents) },
              { account: '6000', name: 'Operating Expenses', class: 'X', tax: centsToMoney(legacy.scheduleCSummary.operatingExpensesCents) },
            ],
            profile: options.entityProfile,
          }),
        }
      : {}),
  };
}

function importVerifiedV1(obj: Record<string, unknown>, payloadSha256: string, options: TaxHandoffImportOptions): ImportedTaxHandoff {
  const contract = validateHandoffStructure(obj, payloadSha256);
  const form = resolveHandoffReturnForm(obj, options.form, options.entityProfile);
  const identity = resolveHandoffIdentity(obj, options.entityProfile, form !== '1040');
  const scheduleCSummary = buildScheduleCSummary(contract);
  const taxpayer = taxpayerFromHandoffIdentity(identity, options.entityProfile, options.taxpayer);
  const missingFields = uniqueFields([
    ...identity.missingFields,
    ...(form === '1040' ? missingForm1040IdentityFields(taxpayer) : []),
  ]);
  const base = {
    schemaVersion: TAX_HANDOFF_SCHEMA_VERSION,
    verifiedSealSha256: contract.integrity.payloadSha256,
    booksHeadHash: contract.booksHeadHash,
    taxYear: contract.taxYear,
    entityName: identity.legalName !== '' ? identity.legalName : contract.entity.name,
    form,
    entityType: entityTypeForForm(form, typeof obj['entityType'] === 'string' ? obj['entityType'] : undefined),
    identity,
    missingFields,
    warnings: identity.warnings,
    scheduleCSummary,
  };
  if (form !== '1040') {
    return {
      ...base,
      business: computeBusinessReturnFromHandoff({
        form,
        taxYear: contract.taxYear,
        identity,
        rows: contract.sixColumnTrialBalance.rows,
        profile: options.entityProfile,
      }),
    };
  }
  const form1040Input: Form1040Input = {
    taxYear: contract.taxYear,
    filingStatus: options.filingStatus ?? 'single',
    filingMode: options.filingMode ?? 'diy',
    taxpayer,
    ...(options.w2s !== undefined ? { w2s: options.w2s } : {}),
    scheduleC: [buildScheduleCInput(scheduleCSummary, options)],
  };
  return { ...base, form1040Input };
}

/** Verifies a sealed `sovereign.tax-handoff.v1` JSON packet and maps it into the matching return input. */
export function importTaxHandoff(payload: unknown, options: TaxHandoffImportOptions = {}): ImportedTaxHandoff {
  const decoded = unwrapAccountingEnvelope(decodeHandoffObject(payload));
  if (isLegacyTaxSummary(decoded)) return importedFromLegacy(decoded, options);
  const prepared = prepareVerifiedV1(decoded);
  return importVerifiedV1(prepared.obj, prepared.payloadSha256, options);
}
