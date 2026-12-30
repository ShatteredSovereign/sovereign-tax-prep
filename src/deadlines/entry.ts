/** Parse the local board boundary. Only explicit, scoped amounts may enter an extension worksheet. */
import { randomUUID } from 'node:crypto';
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { createEngagement, type DeadlineEngagement } from './board.ts';
import { assertTaxYear, DEADLINE_RETURN_TYPES, type DeadlineReturnType } from './calendar.ts';
import { generateExtensionDraft, type ExtensionDraftInput } from './extensions.ts';

/** Named, untrusted controls accepted by the deadline editor. Calculated fields are never imported. */
export interface DeadlineFields {
  readonly engagementId?: unknown;
  readonly revision?: unknown;
  readonly clientId?: unknown;
  readonly clientName?: unknown;
  readonly taxYear?: unknown;
  readonly returnType?: unknown;
  readonly signingPartnerId?: unknown;
  readonly preparerId?: unknown;
  readonly reviewerId?: unknown;
  readonly requestedDocuments?: unknown;
  readonly estimatedTaxLiabilityDollars?: unknown;
  readonly paymentsToDateDollars?: unknown;
  readonly includeLouisiana?: unknown;
  readonly louisianaReturnType?: unknown;
  readonly louisianaEstimatedTaxLiabilityDollars?: unknown;
  readonly louisianaPaymentsToDateDollars?: unknown;
}
type Data = DeadlineFields;
type Filing = Pick<DeadlineEngagement, 'returnType' | 'taxYear' | 'clientName'>;
const MAX_FIELD = 200;
const MAX_DOCUMENTS = 200;

/** Reject invisible changes to names, IDs and document labels rather than joining distinct identifiers. */
export function visibleField(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > MAX_FIELD) {
    fail('INVALID_INPUT', 'Enter ' + label + ' using up to ' + String(MAX_FIELD) + ' characters.');
  }
  if (sanitizeText(value) !== value.trim() || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(value)) {
    fail('INVALID_INPUT', 'Remove hidden characters from ' + label + '.');
  }
  return value.trim();
}

function assignee(value: unknown) {
  return value === undefined || value === '' ? 'unassigned' : visibleField(value, 'the assigned staff member');
}

/** An empty assignment remains visibly unassigned and never confers a role. */
export function assignments(body: Data) {
  return {
    signingPartnerId: assignee(body['signingPartnerId']),
    preparerId: assignee(body['preparerId']),
    reviewerId: assignee(body['reviewerId']),
  };
}

function filing(body: Data): Filing {
  const raw = body['returnType'] === '1120-S' ? '1120S' : body['returnType'];
  const returnType = DEADLINE_RETURN_TYPES.find(t => t === raw);
  if (!returnType) fail('INVALID_INPUT', 'Select a supported return type.');
  const year = body['taxYear'];
  if (typeof year !== 'number') fail('INVALID_INPUT', 'Choose a tax year.');
  return { returnType, taxYear: assertTaxYear(year), clientName: visibleField(body['clientName'], 'the client name') };
}

function labels(value: unknown) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_DOCUMENTS) {
    fail('INVALID_INPUT', 'Provide a checklist of up to ' + String(MAX_DOCUMENTS) + ' documents.');
  }
  const names = Array.from(value, (label: unknown) => visibleField(label, 'a document label'));
  if (new Set(names.map(name => name.toLowerCase())).size !== names.length) {
    fail('INVALID_INPUT', 'Remove duplicate document labels.');
  }
  return names;
}

/** Creation cannot import a status, dollars, a filing assertion or a previous audit. */
export function newEngagement(body: Data) {
  const id = body['engagementId'];
  return createEngagement({
    ...filing(body), ...assignments(body),
    engagementId: id === undefined || id === '' ? randomUUID() : visibleField(id, 'the engagement ID'),
    clientId: visibleField(body['clientId'], 'the client ID'),
    requestedDocuments: labels(body['requestedDocuments']),
  });
}

function amount(value: unknown, label: string) {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !/\d/.test(text)) {
    fail('INVALID_INPUT', 'Enter ' + label + ' in dollars, including 0 where confirmed.');
  }
  const cents = parseDollarAmountToCents(text, label);
  if (cents < 0) fail('INVALID_INPUT', 'Use a nonnegative amount for ' + label + '.');
  return cents;
}

function louisiana(body: Data, type: DeadlineReturnType): Partial<Pick<ExtensionDraftInput,
  'includeLouisiana' | 'louisianaReturnType' | 'louisianaEstimatedTaxLiabilityCents' | 'louisianaPaymentsToDateCents'>> {
  const include = body['includeLouisiana'];
  if (include === false || include === undefined) return {};
  if (include !== true || type !== '1040') fail('INVALID_INPUT', 'Choose a separate state return where applicable.');
  const la = body['louisianaReturnType'];
  if (la !== 'IT-540' && la !== 'IT-540B') fail('INVALID_INPUT', 'Choose the Louisiana return type.');
  return {
    includeLouisiana: true, louisianaReturnType: la,
    louisianaEstimatedTaxLiabilityCents: amount(body['louisianaEstimatedTaxLiabilityDollars'], 'Louisiana estimated tax'),
    louisianaPaymentsToDateCents: amount(body['louisianaPaymentsToDateDollars'], 'Louisiana payments'),
  };
}

/** Preview and persisted drafts share one parser. A saved engagement owns the identity and period. */
export function draftEntry(body: Data, row?: DeadlineEngagement) {
  const { clientName, returnType, taxYear } = row ?? filing(body);
  return generateExtensionDraft({
    clientName, returnType, taxYear,
    estimatedTaxLiabilityCents: amount(body['estimatedTaxLiabilityDollars'], 'estimated tax'),
    paymentsToDateCents: amount(body['paymentsToDateDollars'], 'payments'),
    ...louisiana(body, returnType),
  });
}
