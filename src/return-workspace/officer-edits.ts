/** Atomic officer workpaper updates, independent of shareholders and limited to the current year. */
import { parseDollarAmountToCents } from '../core/dollars-parse.ts';
import { fail } from '../core/errors.ts';
import { sanitizeText } from '../core/sanitizer.ts';
import { FULL_OWNERSHIP_BPS } from '../federal/business-types.ts';
import { nonnegative } from '../federal/separate-items.ts';
import { officerAmounts } from './officer-compensation.ts';
import type { OfficerRow, OfficerWorksheet } from './officer-types.ts';
import type { ReturnWorkspace } from './types.ts';

type Fields = Readonly<Record<string, unknown>>;

function readString(raw: unknown): string {
  if (raw == null) return '';
  if (typeof raw !== 'string') fail('INVALID_INPUT', 'Enter text on the officer workpaper.');
  return sanitizeText(raw);
}

function officerText(raw: unknown): string {
  const text = readString(raw);
  if (/\d{9}/.test(text.replace(/[\s.-]/g, ''))) {
    fail('INVALID_INPUT', 'Remove identification numbers from officer names and explanations.');
  }
  return text;
}

function suffix(raw: unknown): string | undefined {
  const value = readString(raw);
  if (!value) return undefined;
  if (!/^\d{4}$/.test(value)) fail('INVALID_INPUT', 'Enter only the final four SSN digits or leave them blank.');
  return value;
}

function percent(raw: unknown): number | undefined {
  const value = readString(raw);
  if (!value) return undefined;
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(value)) fail('INVALID_INPUT', 'Use a percentage with up to two decimal places.');
  const bps = Math.round(Number(value) * 100);
  if (bps > FULL_OWNERSHIP_BPS) fail('INVALID_INPUT', 'Officer percentages cannot exceed 100%.');
  return bps;
}

function money(raw: unknown, label: string): number | undefined {
  const value = readString(raw);
  if (!value) return undefined;
  if (value === '-' || value === '$') fail('INVALID_INPUT', 'Enter an amount for ' + label + ' or leave it blank.');
  return nonnegative(parseDollarAmountToCents(value, label), label);
}

function officer(raw: unknown): OfficerRow {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('INVALID_INPUT', 'Check the officer row.');
  const row = raw as Fields;
  const name = officerText(row.name);
  if (!name) fail('INVALID_INPUT', 'Enter each officer’s name or remove the unused row.');
  return {
    name, lastFour: suffix(row.lastFour), timeBps: percent(row.time), commonBps: percent(row.common),
    preferredBps: percent(row.preferred), compensationCents: money(row.compensation, 'Officer compensation'),
  };
}

function officerList(raw: unknown): OfficerRow[] {
  if (!Array.isArray(raw)) fail('INVALID_INPUT', 'Submit the officer list with the workpaper.');
  const rows = raw.map(officer);
  const seen = new Set<string>();
  for (const row of rows) {
    const key = JSON.stringify([row.name.toLowerCase().replace(/\s+/g, ' '), row.lastFour]);
    if (seen.has(key)) fail('INVALID_INPUT', 'Review duplicate officer entries.');
    seen.add(key);
  }
  return rows;
}

/** Replace the complete annual worksheet in one save. Never infer an officer from a shareholder. */
export function saveOfficers(ws: ReturnWorkspace, body: Fields): ReturnWorkspace {
  if (ws.form !== '1120-S') fail('INVALID_INPUT', 'Open an S corporation return to enter compensation of officers.');
  const officers: OfficerWorksheet = {
    rows: officerList(body.rows),
    elsewhereCents: money(body.elsewhere, 'Compensation deducted elsewhere'),
    allocation: officerText(body.allocation),
    rentalReceiptsCents: money(body.rentalReceipts, 'Form 8825 receipts'),
    reviewed: body.reviewed === true,
  };
  officerAmounts(officers);
  const event = { at: new Date().toISOString(), actor: 'preparer', action: 'edit', detail: 'Form 1125-E compensation of officers' };
  return { ...ws, business: { ...ws.business, officers }, audit: [...ws.audit, event] };
}
