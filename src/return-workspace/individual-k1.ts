/** Annual individual Schedule K-1 entries. Identity is optional for a draft and never synthesized. */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { reviewShareholder, shareholderReviews } from '../federal/shareholder-distributions.ts';
import type { ShareholderDistribution } from '../federal/investment-types.ts';
import type { IndividualK1, ReturnWorkspace } from './types.ts';

type Entry = Record<string, unknown>;
const MAX_NAME = 120;

function read(body: Entry, field: string): string {
  const raw = body[field];
  if (typeof raw !== 'string') fail('INVALID_INPUT', 'Complete the Schedule K-1 fields before saving.');
  return sanitizeText(raw);
}

function amount(body: Entry, key: string, label: string, signed = false): number {
  const value = read(body, key);
  if (value === '-' || value === '$') fail('INVALID_INPUT', 'Enter a dollar amount for ' + label + '.');
  const cents = parseDollarAmountToCents(value, label);
  if (!signed && cents < 0) fail('INVALID_INPUT', label + ' cannot be negative.');
  return cents;
}

function classification(value: unknown): boolean {
  if (value === 'active') return false;
  if (value === 'passive') return true;
  fail('INVALID_INPUT', 'Choose whether the K-1 activity is passive or nonpassive.');
}

function entityName(body: Entry): string {
  const name = read(body, 'entityName');
  if (!name || name.length > MAX_NAME || /\d{2}-?\d{7}|\d{3}-\d{2}-\d{4}/.test(name)) {
    fail('INVALID_INPUT', 'Enter the issuer name without a tax identifier.');
  }
  return name;
}

function savedEin(body: Entry, prior?: IndividualK1): string {
  const raw = read(body, 'entityEin');
  if (body['clearEin'] === true) {
    if (raw) fail('INVALID_INPUT', 'Choose either to replace or to clear the EIN.');
    return '';
  }
  if (!raw) return prior?.entityEin ?? '';
  if (!/^(?!00)\d{2}-?\d{7}$/.test(raw)) fail('INVALID_INPUT', 'Enter a nine-digit EIN or leave it blank.');
  const digits = raw.replace('-', '');
  return digits.slice(0, 2) + '-' + digits.slice(2);
}

function portfolio(body: Entry) {
  const ordinaryDividendsCents = amount(body, 'dividends', 'Ordinary dividends');
  const qualifiedDividendsCents = amount(body, 'qualified', 'Qualified dividends');
  if (qualifiedDividendsCents > ordinaryDividendsCents) {
    fail('INVALID_INPUT', 'Include the qualified amount in total ordinary dividends.');
  }
  return {
    ordinaryDividendsCents, qualifiedDividendsCents,
    shortTermGainCents: amount(body, 'shortTerm', 'Net short-term gain', true),
    longTermGainCents: amount(body, 'longTerm', 'Net long-term gain', true),
    interestIncomeCents: amount(body, 'interest', 'Taxable interest'),
    taxExemptInterestCents: amount(body, 'exempt', 'Tax-exempt interest'),
    exemptInterestDividendsCents: amount(body, 'exemptDividends', 'Exempt-interest dividends'),
  };
}

function optionalAmount(body: Entry, key: string, label: string) {
  return read(body, key) ? amount(body, key, label) : undefined;
}

function distribution(body: Entry, prior?: IndividualK1): ShareholderDistribution | undefined {
  if (body['removeOwner'] === true && body['entityType'] !== '1120-S') return;
  if (body['box16D'] === undefined) {
    if (prior?.shareholderDistribution) fail('INVALID_INPUT', 'Review the saved shareholder distribution before changing this K-1.');
    return;
  }
  return {
    stockBasisCents: optionalAmount(body, 'stockBefore', 'Form 7203 line 5'),
    distributionCents: optionalAmount(body, 'box16D', 'Box 16D'),
    nondeductibleCents: optionalAmount(body, 'box16C', 'Box 16C'),
    notePrincipalCents: optionalAmount(body, 'ownerNote', 'Direct shareholder note principal'),
    holdingPeriod: ownerTerm(body), evidence: distributionEvidence(body), reviewed: body['ownerReviewed'] === true,
  };
}

function ownerTerm(body: Entry) {
  const holdingPeriod = read(body, 'holdingPeriod') || undefined;
  if (holdingPeriod !== undefined && holdingPeriod !== 'short' && holdingPeriod !== 'long' && holdingPeriod !== 'mixed') {
    fail('INVALID_INPUT', 'Choose the stock holding period or leave it pending.');
  }
  return holdingPeriod;
}

function distributionEvidence(body: Entry) {
  const evidence = read(body, 'ownerEvidence');
  const maxLength = 300;
  if (evidence.length > maxLength || /(?:\d[ -]?){8}\d/.test(evidence)) {
    fail('INVALID_INPUT', 'Enter a brief reference to the source records without tax identifiers.');
  }
  return evidence || undefined;
}

function k1Record(body: Entry, entryId: string, prior?: IndividualK1): IndividualK1 {
  const entityType = body['entityType'];
  if (entityType !== '1065' && entityType !== '1120-S' && entityType !== '1041') fail('INVALID_INPUT', 'Select the K-1 form type.');
  const selfEmploymentEarningsCents = amount(body, 'se', 'Self-employment earnings', true);
  if (entityType !== '1065' && selfEmploymentEarningsCents !== 0) {
    fail('INVALID_INPUT', 'Only partnership K-1s can include self-employment earnings.');
  }
  return {
    entryId, entityType, entityName: entityName(body), entityEin: savedEin(body, prior),
    shareholderDistribution: distribution(body, prior),
    passiveActivity: classification(body['businessActivity']),
    rentalPassiveActivity: classification(body['rentalActivity']),
    ordinaryReported: read(body, 'ordinary').length > 0,
    rentalReported: read(body, 'rents').length > 0,
    ordinaryBusinessIncomeCents: amount(body, 'ordinary', 'Ordinary business income', true),
    netRentalIncomeCents: amount(body, 'rents', 'Net rental income', true),
    qbiEligibleCents: amount(body, 'qbi', 'Qualified business income', true),
    selfEmploymentEarningsCents, farmSelfEmployment: entityType === '1065' && body['farm'] === true,
    ...portfolio(body),
  };
}

function sameIssuer(left: IndividualK1, right: IndividualK1) {
  if (left.entityType !== right.entityType) return false;
  if (left.entityEin && right.entityEin) return left.entityEin === right.entityEin;
  return left.entityName.toUpperCase() === right.entityName.toUpperCase();
}

function validateIssuer(rows: IndividualK1[], index: number, row: IndividualK1): void {
  const prior = rows[index];
  if (prior && sameIssuer(row, prior)) return;
  if (rows.some(old => sameIssuer(row, old))) {
    fail('INVALID_INPUT', 'A K-1 from this issuer already exists. Edit it or confirm a separate entry.');
  }
}

function validateOwner(rows: IndividualK1[], row: IndividualK1) {
  const issue = reviewShareholder(row)?.issue;
  if (issue && row.shareholderDistribution?.reviewed) fail('INVALID_INPUT', issue);
  shareholderReviews(rows);
}

/** Select an existing entry by its stable key. A duplicate issuer requires a deliberate second entry. */
export function saveIndividualK1(workspace: ReturnWorkspace, body: Entry): ReturnWorkspace {
  if (workspace.form !== '1040') fail('INVALID_INPUT', 'Open an individual return to enter Schedule K-1.');
  const rows = [...(workspace.individual.scheduleK1s ?? [])];
  const id = read(body, 'entryId');
  const index = id ? rows.findIndex(row => row.entryId === id) : rows.length;
  if (index < 0) fail('INVALID_INPUT', 'Select the saved Schedule K-1 again.');
  const row = k1Record(body, id || 'k1-' + String(index + 1), rows[index]);
  if (body['separateEntry'] !== true) validateIssuer(rows, index, row);
  rows[index] = row;
  validateOwner(rows, row);
  return {
    ...workspace, individual: { ...workspace.individual, scheduleK1s: rows },
    audit: [...workspace.audit, { at: new Date().toISOString(), actor: 'preparer', action: 'edit', detail: 'Schedule K-1 ' + row.entryId }],
  };
}
