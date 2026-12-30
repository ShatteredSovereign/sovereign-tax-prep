import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { adaptHandoffToWorkspace } from '../src/handoff/return-adapter.ts';
import { runFifoLots } from '../src/activity/fifo.ts';
import { formBelongsToReturn, defaultFormForReturn, governmentFormLoadScript } from '../src/ui/government-form-load-client.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { addOwner, saveScheduleL, saveSupportAmounts } from '../src/return-workspace/more-edits.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { summarizeActivityImport } from '../src/activity/import-summary.ts';
import { workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import { formatImportStatus, hasImportSummary, importErrorSlot, missingImportFile, returnWorkspaceClientScript } from '../src/ui/return-workspace-client.ts';
import { csvCell, csvHasHeaders, parseCsvTable } from '../src/activity/csv.ts';
import { bonusRateBps, currentYearMacrsCents } from '../src/federal/macrs.ts';
import type { WorkspaceActivity } from '../src/return-workspace/types.ts';

function activity(partial: Partial<WorkspaceActivity> & Pick<WorkspaceActivity, 'txnId' | 'action' | 'symbol'>): WorkspaceActivity {
  return {
    date: '2025-06-01',
    accountId: '*5501',
    quantity: '1',
    proceedsCents: 1000,
    costCents: 1000,
    feeCents: 0,
    ira: false,
    sourceFile: 'synthetic.csv',
    ...partial,
  };
}

function canon(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return '[' + value.map(canon).join(',') + ']';
  const rec = value as Record<string, unknown>;
  return '{' + Object.keys(rec).filter((k) => rec[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canon(rec[k])).join(',') + '}';
}

function sealedHandoff(form: string, entityType: string): Record<string, unknown> {
  const body = {
    schemaVersion: 'sovereign.tax-handoff.v1',
    tier: form === '1040' ? 'individual' : 'business',
    entityType,
    form,
    returnType: form,
    entity: { name: 'Sample Entity' },
    taxIds: { ein: '12-3456789' },
    address: { line1: '1 Main', city: 'Seattle', state: 'WA', postalCode: '98101' },
    taxYear: 2025,
    generatedAt: '2025-12-31T23:59:59Z',
    booksHeadHash: 'b'.repeat(64),
    sixColumnTrialBalance: {
      asOf: '2025-12-31',
      unadjustedBalanced: true,
      adjustedBalanced: true,
      taxBalanced: true,
      rows: [
        { account: '1010', name: 'Cash', class: 'A', unadjusted: '1000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '1000.00', tax: '1000.00' },
        { account: '3000', name: 'Equity', class: 'Q', unadjusted: '-1000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '-1000.00', tax: '-1000.00' },
        { account: '4000', name: 'Revenue', class: 'R', unadjusted: '-5000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '-5000.00', tax: '-5000.00' },
        { account: '6000', name: 'Expense', class: 'X', unadjusted: '5000.00', aje: '0.00', rje: '0.00', tje: '0.00', adjusted: '5000.00', tax: '5000.00' },
      ],
    },
    taxLineMappings: [],
  };
  const payloadSha256 = createHash('sha256').update(canon(body), 'utf8').digest('hex');
  return { ...body, integrity: { algorithm: 'rfc8785-sha256', payloadSha256 } };
}

describe('csv, MACRS, and import-status branches', () => {
  it('parses quoted CSV cells and rejects bad tables', () => {
    const table = parseCsvTable('Date,Symbol\r\n2025-01-02,"ACME, INC"\n');
    assert.equal(csvCell(table, table.rows[0] ?? [], 'symbol'), 'ACME, INC');
    assert.equal(csvHasHeaders(table, ['date', 'symbol']), true);
    assert.equal(csvHasHeaders(table, ['missing']), false);
    assert.throws(() => csvCell(table, table.rows[0] ?? [], 'missing'));
    assert.throws(() => parseCsvTable('only-header'));
    assert.throws(() => parseCsvTable(`h\n${'a,'.repeat(41)}a`));
  });

  it('covers bonus-rate and real-property MACRS branches', () => {
    assert.equal(bonusRateBps(2022, '2022-06-01', false), 10_000);
    assert.equal(bonusRateBps(2023, '2023-06-01', false), 8_000);
    assert.equal(bonusRateBps(2024, '2024-06-01', false), 6_000);
    assert.equal(bonusRateBps(2025, '2025-01-10', false), 4_000);
    assert.equal(bonusRateBps(2025, '2025-02-01', false), 10_000);
    assert.equal(bonusRateBps(2026, '2026-02-01', false), 10_000);
    assert.equal(bonusRateBps(2026, '2026-02-01', true), 0);
    const building = currentYearMacrsCents({
      taxYear: 2026,
      placedInService: '2025-03-15',
      costCents: 100_000_00,
      recoveryYears: 39,
      section179Cents: 0,
      electOutOfBonus: true,
      midQuarter: false,
    });
    assert.equal(building.macrsCents > 0, true);
  });
});

describe('handoff adapter and FIFO branches', () => {
  it('maps sealed 1040 and business handoffs into working returns', () => {
    const individual = adaptHandoffToWorkspace(sealedHandoff('1040', 'sole_prop'));
    assert.equal(individual.form, '1040');
    const business = adaptHandoffToWorkspace(sealedHandoff('1120-S', 's_corp'));
    assert.equal(business.form, '1120-S');
    assert.equal(business.business.entityName, 'Sample Entity');
    const partnership = adaptHandoffToWorkspace(sealedHandoff('1065', 'partnership'));
    assert.equal(partnership.form, '1065');
    const cCorp = adaptHandoffToWorkspace(sealedHandoff('1120', 'c_corp'));
    assert.equal(cCorp.form, '1120');
    const forced = adaptHandoffToWorkspace(sealedHandoff('1120-S', 's_corp'), { form: '1120' });
    assert.equal(forced.form, '1120');
  });

  it('carries transfer basis and ignores section 1256 rows in equity FIFO', () => {
    const rows = [
      activity({ txnId: 'b1', action: 'BUY', symbol: 'ETH', quantity: '2', proceedsCents: -2000, accountId: '*CB01' }),
      activity({ txnId: 'w1', action: 'CRYPTO_WITHDRAWAL', symbol: 'ETH', quantity: '1', accountId: '*CB01' }),
      activity({ txnId: 'd1', action: 'SELF_CUSTODY_DEPOSIT', symbol: 'ETH', quantity: '1', accountId: '*LDG1', proceedsCents: 0 }),
      activity({ txnId: 's1', action: 'SELL', symbol: 'ETH', quantity: '1', accountId: '*LDG1', proceedsCents: 1500 }),
      activity({ txnId: 'x1', action: 'SELL_TO_CLOSE_1256', symbol: 'SPX', quantity: '1', proceedsCents: 500 }),
    ];
    const fifo = runFifoLots([], rows);
    assert.equal(fifo.dispositions.length, 1);
    assert.equal(fifo.dispositions[0]?.costBasisCents, 1000);
  });

  it('scopes navigator forms and formats import status', () => {
    assert.equal(defaultFormForReturn('1120-S'), 'f1120s');
    assert.equal(formBelongsToReturn('f7203', '1120-S'), true);
    assert.equal(formBelongsToReturn('f7203', '1040'), false);
    assert.equal(formBelongsToReturn('f1065L', '1065'), true);
    assert.equal(formatImportStatus(3, 1, 'a.csv').includes('Rejected 1'), true);
    assert.equal(hasImportSummary({ importedCount: 2, rejectedCount: 0 }), true);
    assert.equal(returnWorkspaceClientScript().includes('rw-import-csv'), true);
    assert.equal(missingImportFile(''), true);
    assert.equal(missingImportFile('trades.csv'), false);
    assert.equal(importErrorSlot('trades.csv'), 'rw-invest-error');
    assert.equal(formatImportStatus(-1, -2, '  ').includes('the selected file'), true);
    assert.equal(hasImportSummary(null), false);
    assert.equal(hasImportSummary('rows'), false);
    assert.equal(hasImportSummary({ importedCount: 1 }), false);
    assert.equal(defaultFormForReturn('1065'), 'f1065');
    assert.equal(defaultFormForReturn('1040'), '1040');
    assert.equal(formBelongsToReturn('schC', '1040'), true);
    assert.equal(formBelongsToReturn('f1065', '1040'), false);
    assert.equal(formBelongsToReturn('partnerBasis', '1065'), true);
    assert.equal(governmentFormLoadScript().includes('gfPaint'), true);
  });

  it('fills live 1120-S, 1065, and 1040 form boxes and summarizes rejected rows', () => {
    let sCorp = emptyReturnWorkspace('1120-S', 2025);
    sCorp = {
      ...sCorp,
      business: {
        ...sCorp.business,
        entityName: 'Sample S Corp',
        ein: '12-3456789',
        grossReceiptsCents: 80_000_00,
        returnsAndAllowancesCents: 1_000_00,
        officerCompensationCents: 20_000_00,
        salariesAndWagesCents: 10_000_00,
        rentExpenseCents: 2_000_00,
        repairsCents: 500_00,
        mealsCents: 100_00,
        otherDeductionsCents: 3_000_00,
        depreciationForm4562Cents: 1_500_00,
        distributionsCents: 4_000_00,
        nondeductibleExpensesCents: 200_00,
        bookIncomeCents: 40_000_00,
      },
    };
    sCorp = addOwner(sCorp, { name: 'Maya', tin: '111-11-1111', ownershipPercent: '100', stockBasis: '18500', debtBasis: '0' });
    sCorp = saveScheduleL(sCorp, 'beginning', { cash: '20940', capitalStock: '10000', retainedEarnings: '10940' });
    sCorp = saveScheduleL(sCorp, 'ending', { cash: '25000', capitalStock: '10000', retainedEarnings: '15000' });
    sCorp = saveSupportAmounts(sCorp, { beginningAaa: '8500', aep: '0', distributions: '4000', nondeductible: '200', section1256: '0', magi: '0', suspendedPal: '0' });
    const sBoxes = buildLiveGovernmentFormWorkstation(sCorp);
    assert.equal(sBoxes.boxes.some((box) => box.boxId === 'f1120s:22' && box.unsupported !== true), true);
    assert.equal(sBoxes.boxes.some((box) => box.boxId === 'f7203:15'), true);

    let partnership = emptyReturnWorkspace('1065', 2025);
    partnership = {
      ...partnership,
      business: { ...partnership.business, entityName: 'Sample LLC', ein: '98-7654321', grossReceiptsCents: 90_000_00, salariesAndWagesCents: 12_000_00 },
    };
    partnership = addOwner(partnership, { name: 'Elena', tin: '222-22-2222', ownershipPercent: '60', outsideBasis: '10000', guaranteedPayments: '66000' });
    partnership = addOwner(partnership, { name: 'Devon', tin: '333-33-3333', ownershipPercent: '40', outsideBasis: '8000' });
    partnership = saveScheduleL(partnership, 'ending', { cash: '15000', partnersCapital: '15000', retainedEarnings: '0' });
    const pBoxes = buildLiveGovernmentFormWorkstation(partnership);
    assert.equal(pBoxes.boxes.some((box) => box.boxId === 'f1065:23'), true);

    let individual = emptyReturnWorkspace('1040', 2025);
    individual = {
      ...individual,
      individual: {
        ...individual.individual,
        taxpayer: { ...individual.individual.taxpayer, firstName: 'Alex', lastName: 'Rivera', ssn: '412-55-9081', streetAddress: '1 Pine', city: 'Seattle', state: 'WA', zip: '98101', dob: '1990-01-01' },
        form6781: { section1256GainLossCents: -1_365_450 },
        form8582: { magiCents: 240_000_00, priorYearSuspendedLossCents: 0 },
      },
      activity: [
        activity({ txnId: 'i1', action: 'INTEREST_CREDIT', symbol: 'USD', proceedsCents: 1250 }),
        activity({ txnId: 'd1', action: 'CASH_DIVIDEND', symbol: 'MSFT', proceedsCents: 800 }),
        activity({ txnId: 'b1', action: 'BUY', symbol: 'MSFT', quantity: '1', proceedsCents: -10000 }),
        activity({ txnId: 's1', action: 'SELL', symbol: 'MSFT', quantity: '1', proceedsCents: 12000 }),
      ],
      dispositions: [{ dispositionId: 'x', description: 'Van', dateSold: '2025-06-01', proceedsCents: 1000, costCents: 2000, accumulatedDepreciationCents: 500 }],
    };
    assert.throws(() => workspaceToForm1040Input(individual), /acquisition date is required/);
    individual = {
      ...individual, dispositions: individual.dispositions.map(row => ({...row, acquisitionDate:'2023-04-28'})),
    };
    const mapped = workspaceToForm1040Input(individual);
    assert.equal(mapped.form4797OrdinaryGainLossCents, -500);
    assert.equal((mapped.forms1099Int ?? []).length, 1);
    assert.equal((mapped.forms1099Div ?? []).length, 1);
    const iBoxes = buildLiveGovernmentFormWorkstation(individual);
    assert.equal(iBoxes.boxes.some((box) => box.boxId === 'f6781:8'), true);

    const summary = summarizeActivityImport('bad.csv', {
      kind: 'broker-activity',
      lots: [{ description: 'MSFT', ticker: 'MSFT', dateAcquired: '2024-01-01', dateSold: '2025-06-01', proceedsCents: 12000, costBasisCents: 10000, washSaleDisallowedCents: 50, term: 'long', basisReportedToIrs: false }],
      activity: [activity({ txnId: 'bad', action: 'BUY', symbol: '', date: '', proceedsCents: 0 })],
    });
    assert.equal(summary.rejectedCount, 1);
    assert.equal(summary.costBasis, '100.00');
  });
});
