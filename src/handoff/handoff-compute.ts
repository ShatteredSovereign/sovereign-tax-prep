/**
 * Compute the federal return routed from a verified tax handoff and emit workspace JSON.
 */
import { fail } from '../core/errors.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import { getStatePlugin } from '../states/catalog.ts';
import { importTaxHandoff } from './import-tax-handoff.ts';
import type {
  ImportedTaxHandoff,
  TaxHandoff1040Bundle,
  TaxHandoffBusinessBundle,
  TaxHandoffImportOptions,
  TaxHandoffReturnBundle,
} from './handoff-types.ts';

export type { TaxHandoffReturnBundle } from './handoff-types.ts';

function compute1040Bundle(handoff: ImportedTaxHandoff, options: TaxHandoffImportOptions): TaxHandoff1040Bundle {
  const input = handoff.form1040Input;
  if (input === undefined) fail('INVALID_INPUT', 'Form 1040 handoff import is missing Form 1040 input');
  const federal = computeForm1040(input, { allowIncompleteIdentity: true });
  const stateCode = options.stateCode?.trim().toUpperCase();
  const state = stateCode
    ? getStatePlugin(stateCode).computeIndividual({
        taxYear: handoff.taxYear,
        filingStatus: input.filingStatus,
        federal,
        ...(options.stateWithheldCents !== undefined ? { stateWithheldCents: options.stateWithheldCents } : {}),
      })
    : null;
  return {
    form: '1040',
    entityType: handoff.entityType,
    missingFields: handoff.missingFields,
    warnings: handoff.warnings,
    selfEmploymentTaxCents: federal.selfEmploymentTaxCents,
    handoff,
    federal,
    state,
    input,
  };
}

function computeBusinessBundle(handoff: ImportedTaxHandoff): TaxHandoffBusinessBundle {
  const business = handoff.business;
  if (business === undefined) fail('INVALID_INPUT', 'Entity handoff import is missing the business return computation');
  return {
    form: business.form,
    entityType: handoff.entityType,
    missingFields: handoff.missingFields,
    warnings: handoff.warnings,
    selfEmploymentTaxCents: 0,
    handoff,
    federal: business.result,
    state: null,
    input: business.input,
    scheduleL: business.scheduleL,
    scheduleK: business.scheduleK,
  };
}

/** Verifies a sealed `sovereign.tax-handoff.v1` packet and computes the matching Federal return. */
export function computeReturnFromTaxHandoff(
  payload: unknown,
  options: TaxHandoffImportOptions = {},
): TaxHandoffReturnBundle {
  const handoff = importTaxHandoff(payload, options);
  if (handoff.form === '1040') return compute1040Bundle(handoff, options);
  return computeBusinessBundle(handoff);
}

/** Workspace / return JSON that `stax ui` and `stax 1120-s` can reload. */
export function buildHandoffWorkspaceDocument(bundle: TaxHandoffReturnBundle): Record<string, unknown> {
  return {
    schemaVersion: 'sovereign.tax-return.v1',
    form: bundle.form,
    entityType: bundle.entityType,
    missingFields: bundle.missingFields,
    warnings: bundle.warnings,
    selfEmploymentTaxCents: bundle.selfEmploymentTaxCents,
    input: bundle.input,
    result: bundle.federal,
    ...(bundle.form !== '1040' ? { scheduleL: bundle.scheduleL, scheduleK: bundle.scheduleK } : {}),
  };
}

import { emptyReturnWorkspace } from '../return-workspace/empty.ts';
import type { ReturnFormKind, ReturnWorkspace } from '../return-workspace/types.ts';

function asForm(form: string): ReturnFormKind {
  if (form === '1120-S' || form === '1065' || form === '1120' || form === '1040') return form;
  return '1040';
}

function listOrEmpty<T>(value: readonly T[] | undefined): readonly T[] {
  return value ?? [];
}

function adapt1040(bundle: TaxHandoff1040Bundle): ReturnWorkspace {
  const base = emptyReturnWorkspace('1040', bundle.handoff.taxYear);
  const input = bundle.input;
  return {
    ...base,
    individual: {
      ...base.individual,
      filingStatus: input.filingStatus,
      filingMode: input.filingMode,
      taxpayer: input.taxpayer,
      ...(input.spouse !== undefined ? { spouse: input.spouse } : {}),
      w2s: listOrEmpty(input.w2s),
      forms1099Int: listOrEmpty(input.forms1099Int),
      forms1099Div: listOrEmpty(input.forms1099Div),
      forms1099Nec: listOrEmpty(input.forms1099Nec),
      forms1099B: listOrEmpty(input.forms1099B),
      scheduleC: listOrEmpty(input.scheduleC),
      scheduleEProperties: listOrEmpty(input.scheduleEProperties),
    },
    handoffSealSha256: bundle.handoff.verifiedSealSha256,
    audit: [{ at: new Date().toISOString(), actor: 'handoff-adapter', action: 'import', detail: 'Imported Accounting tax handoff into Form 1040.' }],
  };
}

function centsOrZero(value: number | undefined): number {
  return value ?? 0;
}

function businessPapersFromInput(biz: NonNullable<TaxHandoffBusinessBundle['handoff']['business']>['input']): ReturnWorkspace['business'] {
  return {
    entityName: biz.entityName,
    ein: biz.ein,
    grossReceiptsCents: biz.grossReceiptsCents,
    returnsAndAllowancesCents: centsOrZero(biz.returnsAndAllowancesCents),
    costOfGoodsSoldCents: centsOrZero(biz.costOfGoodsSoldCents),
    officerCompensationCents: centsOrZero(biz.officerCompensationCents),
    salariesAndWagesCents: centsOrZero(biz.salariesAndWagesCents),
    rentExpenseCents: centsOrZero(biz.rentExpenseCents),
    depreciationForm4562Cents: centsOrZero(biz.depreciationForm4562Cents),
    otherDeductionsCents: centsOrZero(biz.otherDeductionsCents),
    separatelyStatedInterestCents: centsOrZero(biz.separatelyStatedInterestCents),
    separatelyStatedDividendsCents: centsOrZero(biz.separatelyStatedDividendsCents),
    distributionsCents: centsOrZero(biz.distributionsCents),
    bookIncomeCents: centsOrZero(biz.bookIncomeCents),
    nondeductibleExpensesCents: centsOrZero(biz.nondeductibleExpensesCents),
    owners: biz.owners ?? [],
    ...(biz.scheduleLBeginning !== undefined ? { scheduleLBeginning: biz.scheduleLBeginning } : {}),
    ...(biz.scheduleLEnding !== undefined ? { scheduleLEnding: biz.scheduleLEnding } : {}),
    ...(biz.scheduleM2 !== undefined ? { scheduleM2: biz.scheduleM2 } : {}),
  };
}

function adaptBusiness(bundle: TaxHandoffBusinessBundle): ReturnWorkspace {
  const form = asForm(bundle.form);
  const base = emptyReturnWorkspace(form, bundle.handoff.taxYear);
  const biz = bundle.handoff.business?.input;
  if (biz === undefined) return { ...base, handoffSealSha256: bundle.handoff.verifiedSealSha256 };
  return {
    ...base,
    business: businessPapersFromInput(biz),
    handoffSealSha256: bundle.handoff.verifiedSealSha256,
    audit: [{ at: new Date().toISOString(), actor: 'handoff-adapter', action: 'import', detail: `Imported Accounting tax handoff into Form ${form}.` }],
  };
}

/** Import a tax handoff into a working return the CPA can edit on the forms. */
export function adaptHandoffToWorkspace(rawHandoff: unknown, options: TaxHandoffImportOptions = {}): ReturnWorkspace {
  const bundle = computeReturnFromTaxHandoff(rawHandoff, options);
  if (bundle.form === '1040') return adapt1040(bundle);
  return adaptBusiness(bundle);
}
