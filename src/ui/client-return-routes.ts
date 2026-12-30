/**
 * Local Web UI routes for computing and inspecting full Federal client returns
 * (Form 1040 w/ Schedules C/D/E + Forms 8582/6781/8949/Wash Sales, Form 1120-S w/ Sch L/M-2/7203,
 * Form 1065 w/ Sch L/Partner Basis, and Form 1120) with explicit Balance Proof tie-out.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { fail } from '../core/errors.ts';
import type { Cents } from '../core/money.ts';
import { computeForm1065, computeForm1120, computeForm1120S } from '../federal/business.ts';
import type { BusinessIncomeInput, BusinessReturnResult } from '../federal/business-types.ts';
import { computeForm1040 } from '../federal/form1040.ts';
import type { Form1040Input, Form1040Result } from '../federal/types.ts';
import { readJsonFileOrNull, writeJsonAtomic } from '../storage/fs-atomic.ts';
import type { CoreRouteDeps } from './compute-routes.ts';
import { returnWorkspaceRoutes } from './return-workspace-routes.ts';

const HTTP_OK = 200;

type RouteHandler = (req: IncomingMessage, res: ServerResponse, dataDir: string) => Promise<void>;

/** One strictly-aligned display row in the CPA Return Tie-Out table. */
export interface ClientReturnDisplayRow {
  readonly section: string;
  readonly line: string;
  readonly label: string;
  readonly amountCents: Cents;
}

/** Explicit balance-sheet proof for the computed return. */
export interface ClientReturnBalanceProof {
  readonly hasScheduleL: boolean;
  readonly assetsCents: Cents;
  readonly liabilitiesAndEquityCents: Cents;
  readonly plugCents: Cents;
  readonly balanced: boolean;
}

/** Uniform CPA tie-out payload rendered by the Client Return & Tax Packet UI tab. */
export interface ClientReturnTieOut {
  readonly form: '1040' | '1120-S' | '1065' | '1120';
  readonly taxYear: number;
  readonly entityName: string;
  readonly rows: readonly ClientReturnDisplayRow[];
  readonly balanceProof: ClientReturnBalanceProof;
  readonly diagnosticCount: number;
}

function row(section: string, line: string, label: string, amountCents: Cents): ClientReturnDisplayRow {
  return { section, line, label, amountCents };
}

function append1040BusinessAndRentalRows(rows: ClientReturnDisplayRow[], res: Form1040Result): void {
  if (res.scheduleCNetProfitCents !== 0 || res.selfEmploymentTaxCents !== 0) {
    rows.push(
      row('Schedule C', '31', 'Net Profit or (Loss)', res.scheduleCNetProfitCents),
      row('Schedule SE', '12', 'Self-Employment Tax', res.selfEmploymentTaxCents),
    );
  }
  if (res.scheduleENetIncomeCents !== 0 || res.form8582DisallowedLossCents !== 0) {
    rows.push(
      row('Schedule E', '26', 'Net Rental & Royalty Income / (Loss)', res.scheduleENetIncomeCents),
      row('Form 8582', 'CF', 'Disallowed Passive Loss Carryforward', res.form8582DisallowedLossCents),
    );
  }
  if (res.form4562TotalDepreciationCents !== 0) {
    rows.push(row('Form 4562', '22', 'Total MACRS Depreciation', res.form4562TotalDepreciationCents));
  }
}

function append1040CapitalRows(rows: ClientReturnDisplayRow[], res: Form1040Result): void {
  if (res.capitalGainOrLossCents !== 0 || res.washSaleDisallowedCents !== 0) {
    rows.push(
      row('Schedule D', '16', 'Capital Gain / (Loss) on Form 1040', res.capitalGainOrLossCents),
      row('Form 8949', 'W', 'Wash Sale Disallowed Loss', res.washSaleDisallowedCents),
      row('Schedule D', 'CF-ST', 'Short-Term Capital Loss Carryover', res.salyCarryforwards.shortTermCapitalLossCents),
      row('Schedule D', 'CF-LT', 'Long-Term Capital Loss Carryover', res.salyCarryforwards.longTermCapitalLossCents),
    );
  }
  if (res.form6781ShortTermCents !== 0 || res.form6781LongTermCents !== 0) {
    rows.push(
      row('Form 6781', '8', 'Section 1256 Short-Term (40%)', res.form6781ShortTermCents),
      row('Form 6781', '9', 'Section 1256 Long-Term (60%)', res.form6781LongTermCents),
    );
  }
}

function append1040ScheduleRows(rows: ClientReturnDisplayRow[], res: Form1040Result): void {
  append1040BusinessAndRentalRows(rows, res);
  append1040CapitalRows(rows, res);
}

function build1040TieOut(input: Form1040Input, res: Form1040Result): ClientReturnTieOut {
  const rows: ClientReturnDisplayRow[] = [
    row('Form 1040', '1a', 'Wages, Salaries, Tips', res.wagesCents),
    row('Form 1040', '11', 'Adjusted Gross Income (AGI)', res.agiCents),
    row('Form 1040', '12', 'Deduction (Standard / Itemized)', res.deductionAmountCents),
    row('Form 1040', '15', 'Taxable Income', res.taxableIncomeCents),
    row('Form 1040', '24', 'Total Federal Tax', res.totalTaxCents),
  ];
  append1040ScheduleRows(rows, res);
  const name = `${input.taxpayer.firstName} ${input.taxpayer.lastName}`.trim() || 'Individual Taxpayer';
  return {
    form: '1040',
    taxYear: res.taxYear,
    entityName: name,
    rows,
    balanceProof: { hasScheduleL: false, assetsCents: 0, liabilitiesAndEquityCents: 0, plugCents: 0, balanced: false },
    diagnosticCount: res.diagnostics.length,
  };
}

function appendBasisRows(rows: ClientReturnDisplayRow[], res: BusinessReturnResult): void {
  if (res.scheduleM2 !== null) {
    rows.push(
      row('Schedule M-2', '1', 'Beginning AAA', res.scheduleM2.beginningAaaCents),
      row('Schedule M-2', '8', 'Ending AAA (12/31)', res.scheduleM2.endingAaaCents),
      row('Schedule M-2', 'AE&P', 'Ending Accumulated E&P (12/31)', res.scheduleM2.accumulatedEarningsAndProfitsCents - res.scheduleM2.dividendDistributionsCents),
      row('Schedule M-2', 'DIV', 'Dividend Distributions (1099-DIV)', res.scheduleM2.dividendDistributionsCents),
    );
  }
  for (const f of res.form7203) {
    rows.push(
      row('Form 7203', '15', `Ending Stock Basis (${f.ownerName})`, f.endingStockBasisCents),
      row('Form 7203', '31', `Ending Debt Basis (${f.ownerName})`, f.endingDebtBasisCents),
      row('Form 7203', 'CF', `Suspended Loss Carryforward (${f.ownerName})`, f.suspendedLossCarryforwardCents),
    );
    if (f.excessDistributionGainCents > 0) {
      rows.push(row('Form 7203', '6 less 5', `Excess Distribution Capital Gain (${f.ownerName})`, f.excessDistributionGainCents));
    }
  }
  for (const p of res.partnerBasis) {
    rows.push(
      row('Partner Basis', 'END', `Ending Outside Basis (${p.ownerName})`, p.endingOutsideBasisCents),
      row('Partner Basis', 'CF', `Suspended Loss Carryforward (${p.ownerName})`, p.suspendedLossCarryforwardCents),
    );
  }
}

function buildBusinessTieOut(res: BusinessReturnResult): ClientReturnTieOut {
  const rows: ClientReturnDisplayRow[] = [
    row(`Form ${res.form}`, '3', 'Gross Profit / Total Income', res.grossProfitCents),
    row(`Form ${res.form}`, '20', 'Total Deductions', res.totalDeductionsCents),
    row(`Form ${res.form}`, '21', 'Ordinary Business Income / (Loss)', res.ordinaryBusinessIncomeCents),
  ];
  let balanceProof: ClientReturnBalanceProof = {
    hasScheduleL: false,
    assetsCents: 0,
    liabilitiesAndEquityCents: 0,
    plugCents: 0,
    balanced: false,
  };
  const end = res.scheduleL?.ending ?? null;
  if (end !== null) {
    const plug = end.totalAssetsCents - end.totalLiabilitiesAndEquityCents;
    balanceProof = {
      hasScheduleL: true,
      assetsCents: end.totalAssetsCents,
      liabilitiesAndEquityCents: end.totalLiabilitiesAndEquityCents,
      plugCents: plug,
      balanced: plug === 0,
    };
    rows.push(
      row('Schedule L', '15', 'Total Assets (12/31)', end.totalAssetsCents),
      row('Schedule L', '27', 'Total Liabilities & Equity (12/31)', end.totalLiabilitiesAndEquityCents),
      row('Schedule L', 'PLUG', 'Balance Sheet Plug (Assets - L&E)', plug),
    );
  }
  appendBasisRows(rows, res);
  return {
    form: res.form,
    taxYear: res.taxYear,
    entityName: res.entityName,
    rows,
    balanceProof,
    diagnosticCount: res.diagnostics.length,
  };
}

function computeClientReturn(form: string, rawInput: unknown): { readonly tieOut: ClientReturnTieOut; readonly result: unknown } {
  if (rawInput === null || typeof rawInput !== 'object') {
    fail('INVALID_INPUT', 'Return compute payload must include an input object.');
  }
  if (form === '1040') {
    const input = rawInput as Form1040Input;
    const result = computeForm1040(input, { allowIncompleteIdentity: true });
    return { tieOut: build1040TieOut(input, result), result };
  }
  const bizInput = businessInputFromPayload(rawInput);
  if (form === '1120-S') {
    const result = computeForm1120S(bizInput);
    return { tieOut: buildBusinessTieOut(result), result };
  }
  if (form === '1065') {
    const result = computeForm1065(bizInput);
    return { tieOut: buildBusinessTieOut(result), result };
  }
  if (form === '1120') {
    const result = computeForm1120(bizInput);
    return { tieOut: buildBusinessTieOut(result), result };
  }
  fail('INVALID_INPUT', `Unsupported return form: ${form}`);
}

function businessInputFromPayload(rawInput: object): BusinessIncomeInput {
  const rec = rawInput as BusinessIncomeInput & { readonly scheduleL?: { readonly beginning?: BusinessIncomeInput['scheduleLBeginning']; readonly ending?: BusinessIncomeInput['scheduleLEnding'] } };
  return {
    ...rec,
    ...(rec.scheduleL?.beginning !== undefined ? { scheduleLBeginning: rec.scheduleL.beginning } : {}),
    ...(rec.scheduleL?.ending !== undefined ? { scheduleLEnding: rec.scheduleL.ending } : {}),
  };
}

async function handleComputeClientReturn(
  req: IncomingMessage,
  res: ServerResponse,
  dataDir: string,
  deps: CoreRouteDeps,
): Promise<void> {
  const body = await deps.readBodyJson(req);
  const form = typeof body['form'] === 'string' ? body['form'].trim().toUpperCase() : '1040';
  const normalizedForm = form === '1120S' ? '1120-S' : form;
  const computed = computeClientReturn(normalizedForm, body['input'] ?? body);
  writeJsonAtomic(join(dataDir, 'client-return.json'), {
    loaded: true,
    ...computed,
  });
  deps.sendJson(res, HTTP_OK, computed);
}

function handleGetClientReturn(
  _req: IncomingMessage,
  res: ServerResponse,
  dataDir: string,
  deps: CoreRouteDeps,
): Promise<void> {
  const stored = readJsonFileOrNull(join(dataDir, 'client-return.json'));
  deps.sendJson(res, HTTP_OK, stored ?? { loaded: false });
  return Promise.resolve();
}

/** Client Return & Tax Packet compute/reload API routes. */
export function clientReturnRoutes(deps: CoreRouteDeps): readonly (readonly [string, RouteHandler])[] {
  return [
    ['POST /api/client-return/compute', (req, res, dir) => handleComputeClientReturn(req, res, dir, deps)],
    ['GET /api/client-return', (req, res, dir) => handleGetClientReturn(req, res, dir, deps)],
    ...returnWorkspaceRoutes(deps),
  ];
}
