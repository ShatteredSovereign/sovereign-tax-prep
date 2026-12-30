/** Resolve a proposed disclosure on the workstation. Inputs never choose a network endpoint or override the clock. */
import { fail } from '../../core/errors.ts';
import { DEFAULT_CLOUD_AI_INFORMATION, DEFAULT_CLOUD_AI_PURPOSE } from '../documents/generate-consent.ts';
import { MAX_ID_LENGTH, MAX_NAME_LENGTH, requireIsoDate, requireText } from '../documents/input-guards.ts';
import type { Consent7216Input, ConsentKind, TaxpayerKind } from '../documents/types.ts';
import { sha256Hex } from '../documents/verbatim.ts';
import type { GateRequest } from './consent-gate.ts';
import type { ConsentSigner } from './consent-record.ts';
import { lookupProvider, REVIEW_HOSTS } from './providers.ts';

/** Untyped requests from the offline panel are validated at the action boundary. */
export type ReviewBody = Readonly<Record<string, unknown>>;

const YEARS = new Set(['2024', '2025', '2026']);
const CATEGORIES = new Set(['form1040', 'entity', 'fiduciary', 'exempt']);
const MAX_PURPOSE_ID = 100;

function identifier(value: unknown, label: string): string {
  const text = requireText(value, label, MAX_ID_LENGTH);
  if (!/^[\p{L}\p{N}_.-]+$/u.test(text)) fail('INVALID_INPUT', 'Use letters, numbers, underscores, dots or dashes for ' + label + '.');
  return text;
}

/** Lookups always have an explicit firm, client, taxpayer category and selected year. */
export function reviewIdentity(body: ReviewBody) {
  const category = requireText(body['category'], 'Taxpayer type');
  if (!CATEGORIES.has(category)) fail('INVALID_INPUT', 'Choose a supported taxpayer type.');
  const year = body['year'];
  if (typeof year !== 'string' || !YEARS.has(year)) fail('INVALID_INPUT', 'Choose a tax year.');
  return {
    firmId: identifier(body['firm'], 'Firm ID'), clientId: identifier(body['client'], 'Client ID'),
    taxpayerKind: category as TaxpayerKind, taxYear: Number(year),
  };
}

function manualRecipient(body: ReviewBody) {
  const recipient = requireText(body['recipient'], 'Recipient name', MAX_NAME_LENGTH);
  const location = body['location'];
  if (location !== 'domestic' && location !== 'possible') fail('INVALID_INPUT', 'Confirm where the recipient can access this information.');
  return { recipients: [recipient], cloudAi: false, offshorePossible: location === 'possible' };
}

function target(body: ReviewBody, provider: string) {
  if (provider === 'use') return { recipients: [], cloudAi: false, offshorePossible: false };
  if (provider === 'named-recipient') return manualRecipient(body);
  const entry = lookupProvider(provider);
  if (entry?.locality !== 'cloud') fail('INVALID_INPUT', 'Choose a named recipient or cloud service for a disclosure.');
  const recipients = [...entry.recipientNames];
  if (entry.id === 'openrouter') {
    const downstream = requireText(body['downstream'], 'Downstream recipient', MAX_NAME_LENGTH);
    if (recipients.some(name => name.toLowerCase() === downstream.toLowerCase())) fail('INVALID_INPUT', 'Identify the separate downstream recipient.');
    recipients.push(downstream);
  }
  return { recipients, cloudAi: true, offshorePossible: entry.offshorePossible };
}

function standardCloudScope(body: ReviewBody) {
  return !body['purpose'] && !body['information'] && (!body['purposeCode'] || body['purposeCode'] === 'cloud-ai-assist');
}

function scopeDetails(body: ReviewBody, cloud: boolean) {
  if (cloud && standardCloudScope(body)) {
    return { purposeCode: 'cloud-ai-assist', purposeDescription: DEFAULT_CLOUD_AI_PURPOSE, informationDescription: DEFAULT_CLOUD_AI_INFORMATION };
  }
  const purposeCode = identifier(body['purposeCode'], 'Purpose ID');
  if (purposeCode.length > MAX_PURPOSE_ID) fail('INVALID_INPUT', 'Use a shorter purpose ID.');
  const purposeDescription = requireText(body['purpose'], 'Specific purpose');
  const informationDescription = requireText(body['information'], 'Information covered');
  return { purposeCode, purposeDescription, informationDescription };
}

function scope(body: ReviewBody, provider: string) {
  const destination = target(body, provider);
  const terms = { ...destination, ...scopeDetails(body, destination.cloudAi) };
  const reviewScope = sha256Hex(JSON.stringify([provider, terms]));
  return { terms, reviewScope };
}

/** Construct a gate request independently of caller-supplied flags or hostnames. */
export function disclosureRequest(body: ReviewBody, today: string): GateRequest {
  const id = reviewIdentity(body);
  const provider = requireText(body['provider'], 'Processing method');
  const endpointHost = REVIEW_HOSTS.get(provider);
  if (!endpointHost) fail('INVALID_INPUT', 'Choose a listed recipient or on-computer method.');
  const base = { ...id, provider, endpointHost, now: today, containsTaxpayerReturnInfo: true, includesUnmaskedSsn: false };
  if (provider === 'deterministic' || provider === 'ollama-local') {
    return { ...base, purposeCode: 'on-computer', deterministicOnly: provider === 'deterministic' };
  }
  const { reviewScope, terms } = scope(body, provider);
  return {
    ...base, purposeCode: terms.purposeCode, reviewScope,
    namedRecipient: provider === 'named-recipient' ? terms.recipients[0] : undefined,
    downstreamRecipients: terms.recipients.slice(1),
  };
}

function signerDetails(body: ReviewBody, category: TaxpayerKind) {
  if (category !== 'form1040') {
    if (body['joint'] === true) fail('INVALID_INPUT', 'Only an individual return can use the spouse field.');
    return { authorizedSignerTitle: requireText(body['title'], 'Authorized signer title', MAX_ID_LENGTH) };
  }
  if (typeof body['joint'] !== 'boolean') fail('INVALID_INPUT', 'Select whether this is a joint return.');
  return body['joint'] ? { spouseName: requireText(body['spouse'], 'Spouse name', MAX_NAME_LENGTH) } : {};
}

/** Use the existing paper templates. This operation cannot authorize unmasked identifiers. */
export function paperConsent(body: ReviewBody, kind: ConsentKind) {
  const id = reviewIdentity(body);
  const { terms, reviewScope } = scope(body, kind === 'use' ? 'use' : requireText(body['provider'], 'Recipient'));
  const firm = {
    firmId: id.firmId, firmName: requireText(body['firmName'], 'Firm name', MAX_NAME_LENGTH),
    firmEmail: requireText(body['email'], 'Firm email', MAX_NAME_LENGTH), sharesBeyondExceptions: false,
  };
  const consent: Consent7216Input = {
    ...terms, firm, kind, clientId: id.clientId, taxpayerKind: id.taxpayerKind, taxYears: [id.taxYear],
    taxpayerName: requireText(body['taxpayer'], 'Taxpayer or entity name', MAX_NAME_LENGTH),
    ...signerDetails(body, id.taxpayerKind),
    entireReturn: false, includesUnmaskedSsn: false, medium: 'paper',
    durationEndDate: body['expires'] ? requireIsoDate(body['expires'], 'End date') : undefined,
  };
  return { consent, reviewScope };
}

function signer(body: ReviewBody, role: ConsentSigner['role'], today: string, expected?: string): ConsentSigner {
  const second = role === 'spouse';
  const name = requireText(second ? body['secondSigner'] : body['signer'], 'Name on signed copy', MAX_NAME_LENGTH);
  const signedDate = requireIsoDate(second ? body['secondDate'] : body['signedDate'], 'Signature date');
  const affirmed = second ? body['secondAffirmed'] : body['affirmed'];
  if (affirmed !== true) fail('INVALID_INPUT', 'Verify each signature and affirmative selection on the signed paper.');
  if (signedDate > today) fail('INVALID_INPUT', 'A signature date cannot be in the future.');
  if (expected && expected !== name) fail('INVALID_INPUT', 'Check that each signer name matches the paper consent.');
  return { role, name, signedDate, capturedAt: today, signatureMethod: 'handwritten', affirmativeSelections: ['primary'] };
}

/** Record evidence only for signatures already on the reviewed paper. */
export function evidence(body: ReviewBody, input: Consent7216Input, today: string) {
  const primary = input.taxpayerKind === 'form1040' ? signer(body, 'taxpayer', today, input.taxpayerName) :
    signer(body, 'authorized-signer', today);
  const signers = [primary];
  if (input.spouseName) signers.push(signer(body, 'spouse', today, input.spouseName));
  if (body['copyProvided'] !== true) fail('INVALID_INPUT', 'Confirm that a copy was provided at signing.');
  const end = input.durationEndDate;
  if (end && signers.some(s => s.signedDate > end)) fail('INVALID_INPUT', 'A signature date follows the consent end date.');
  return { consent: input, signers, copyProvidedToTaxpayer: true, recordedAt: today };
}
