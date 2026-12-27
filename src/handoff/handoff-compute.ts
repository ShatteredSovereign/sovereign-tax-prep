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
