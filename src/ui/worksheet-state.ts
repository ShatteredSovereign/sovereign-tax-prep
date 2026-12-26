/**
 * Atomic state persistence and request parsing helpers for Glass-Box Worksheet UI routes.
 */
import { resolve } from 'node:path';
import { fail } from '../core/errors.ts';
import { dollars, type Cents } from '../core/money.ts';
import { assertSafeJsonObject } from '../core/sanitizer.ts';
import type { Form1040Input } from '../federal/types.ts';
import { readJsonFileOrNull, writeJsonAtomic } from '../storage/fs-atomic.ts';
import type { FilingStatus, TaxYear } from '../tax-packs/types.ts';
import {
  buildForm1040Worksheets,
  buildReviewSummary,
  isPartnerRole,
  type CellReviewNote,
  type GovernedOverride,
  type PreparerRole,
  type ReviewSummary,
  type ReviewTier,
  type ReviewTickmark,
  type WorksheetBundle,
} from '../worksheets/index.ts';

const DEFAULT_TAX_YEAR = 2025;
const DEFAULT_WAGES_DOLLARS = 90_000;
const DEFAULT_FED_WITHHELD_DOLLARS = 13_000;
const DEFAULT_STATE_WITHHELD_DOLLARS = 2_500;
const STATE_FILENAME = 'worksheets-state.json';

/** Persisted per-workspace overrides, tickmarks, notes, and tooltip preference. */
/** Typed JSON request payload for Glass-Box Worksheet HTTP routes. */
export interface WorksheetRoutePayload {
  readonly input?: Form1040Input;
  readonly taxYear?: number;
  readonly filingStatus?: string;
  readonly filingMode?: string;
  readonly stateCode?: string;
  readonly wagesDollars?: number;
  readonly fedWithheldDollars?: number;
  readonly stateWithheldDollars?: number;
  readonly schedCGrossDollars?: number;
  readonly schedCExpensesDollars?: number;
}

/** Persisted per-workspace overrides, tickmarks, notes, and tooltip preference. */
export interface PersistedWorksheetState {
  readonly overrides: readonly GovernedOverride[];
  readonly tickmarks: readonly ReviewTickmark[];
  readonly notes: readonly CellReviewNote[];
  readonly showTooltips: boolean;
}

const EMPTY_WS_STATE: PersistedWorksheetState = {
  overrides: [],
  tickmarks: [],
  notes: [],
  showTooltips: true,
};

/** Read string property from a JSON body object with fallback. */
function readBodyStr(body: Record<string, unknown>, key: string, fallback = ''): string {
  const v = body[key];
  return typeof v === 'string' ? v : fallback;
}

/** Read finite integer property from a JSON body object with fallback. */
function readBodyInt(body: Record<string, unknown>, key: string, fallback = 0): number {
  const v = Number(body[key] ?? fallback);
  return Number.isFinite(v) ? Math.round(v) : fallback;
}

/** Load persisted worksheet overrides, tickmarks, notes, and tooltip settings. */
export function loadWorksheetState(dataDir: string): PersistedWorksheetState {
  const raw = readJsonFileOrNull(resolve(dataDir, STATE_FILENAME));
  if (!raw || typeof raw !== 'object') return EMPTY_WS_STATE;
  assertSafeJsonObject(raw);
  const rec = raw as Record<string, unknown>;
  return {
    overrides: Array.isArray(rec['overrides']) ? (rec['overrides'] as readonly GovernedOverride[]) : [],
    tickmarks: Array.isArray(rec['tickmarks']) ? (rec['tickmarks'] as readonly ReviewTickmark[]) : [],
    notes: Array.isArray(rec['notes']) ? (rec['notes'] as readonly CellReviewNote[]) : [],
    showTooltips: typeof rec['showTooltips'] === 'boolean' ? rec['showTooltips'] : true,
  };
}

/** Atomically save worksheet state to disk. */
export function saveWorksheetState(dataDir: string, state: PersistedWorksheetState): void {
  writeJsonAtomic(resolve(dataDir, STATE_FILENAME), state);
}

/** Build a Form1040Input + state parameters from an HTTP JSON body. */
export function parseWorksheetComputeBody(body: WorksheetRoutePayload): {
  readonly input: Form1040Input;
  readonly stateCode: string;
  readonly stateWithheldCents: Cents;
} {
  const rec = body as Record<string, unknown>;
  if (body.input && typeof body.input === 'object') {
    return {
      input: body.input,
      stateCode: readBodyStr(rec, 'stateCode', 'LA').toUpperCase(),
      stateWithheldCents: dollars(readBodyInt(rec, 'stateWithheldDollars', 0)),
    };
  }
  const taxYear = readBodyInt(rec, 'taxYear', DEFAULT_TAX_YEAR) as TaxYear;
  const filingStatus = readBodyStr(rec, 'filingStatus', 'single') as FilingStatus;
  const filingMode = body.filingMode === 'diy' ? 'diy' : 'cpa';
  const wages = dollars(readBodyInt(rec, 'wagesDollars', DEFAULT_WAGES_DOLLARS));
  const schedCGross = dollars(readBodyInt(rec, 'schedCGrossDollars', 0));
  const schedCExp = dollars(readBodyInt(rec, 'schedCExpensesDollars', 0));
  const input: Form1040Input = {
    taxYear,
    filingStatus,
    filingMode,
    taxpayer: { firstName: 'Local', lastName: 'Taxpayer', ssn: '123-45-6789', dob: '1990-01-01', streetAddress: '100 Main St', city: 'Lake Charles', state: 'LA', zip: '70601' },
    w2s: [{ employerName: 'Employer', employerEin: '12-3456789', wagesCents: wages, federalWithheldCents: dollars(readBodyInt(rec, 'fedWithheldDollars', DEFAULT_FED_WITHHELD_DOLLARS)), socialSecurityWagesCents: wages, medicareWagesCents: wages }],
    ...(schedCGross > 0 ? { scheduleC: [{ businessName: 'Consulting Practice', principalBusinessCode: '541211', grossReceiptsCents: schedCGross, operatingExpensesCents: schedCExp }] } : {}),
  };
  return {
    input,
    stateCode: readBodyStr(rec, 'stateCode', 'LA').toUpperCase(),
    stateWithheldCents: dollars(readBodyInt(rec, 'stateWithheldDollars', DEFAULT_STATE_WITHHELD_DOLLARS)),
  };
}

/** Serialize WorksheetBundle cleanly for JSON HTTP responses. */
export function serializeWorksheetBundle(bundle: WorksheetBundle): { readonly returnType: string; readonly taxYear: TaxYear; readonly taxPackVersion: string; readonly worksheets: WorksheetBundle['worksheets']; readonly overrideHistory: WorksheetBundle['overrideHistory']; readonly overrideReport: WorksheetBundle['overrideReport']; readonly preFileDiagnostics: WorksheetBundle['preFileDiagnostics'] } {
  return {
    returnType: bundle.returnType,
    taxYear: bundle.taxYear,
    taxPackVersion: bundle.taxPackVersion,
    worksheets: bundle.worksheets,
    overrideHistory: bundle.overrideHistory,
    overrideReport: bundle.overrideReport,
    preFileDiagnostics: bundle.preFileDiagnostics,
  };
}

/** Compute WorksheetBundle and ReviewSummary against persisted state. */
export function computeWorksheetsWithState(
  body: WorksheetRoutePayload,
  state: PersistedWorksheetState,
): { readonly input: Form1040Input; readonly bundle: WorksheetBundle; readonly reviewSummary: ReviewSummary } {
  const { input, stateCode, stateWithheldCents } = parseWorksheetComputeBody(body);
  const bundle = buildForm1040Worksheets(input, { overrides: state.overrides, stateCode, stateWithheldCents });
  return { input, bundle, reviewSummary: buildReviewSummary(bundle.worksheets, state.tickmarks, state.notes) };
}

/** Enforce role gating on 3-tier review tickmarks. */
export function assertTickmarkTierPermission(tier: ReviewTier, role: PreparerRole): void {
  if (tier === 'partner' && !isPartnerRole(role)) {
    fail('INVALID_INPUT', `Role "${role}" cannot toggle partner tickmarks; partner or owner role required.`);
  }
  if (tier === 'in_charge' && role === 'staff') {
    fail('INVALID_INPUT', 'Staff role cannot toggle In-Charge tickmarks; senior, manager, partner, or owner role required.');
  }
}
